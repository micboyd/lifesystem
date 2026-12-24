import { Types, type ClientSession, type FilterQuery } from 'mongoose'
import FitnessPlanEntry, { type IFitnessPlanEntry, type FitnessPlanKind, type FitnessPlanPart } from '../models/FitnessPlanEntry'
import TrainingPlan, { type IPlanScheduleEntry, type PlanRole } from '../models/TrainingPlan'
import Workout from '../models/Workout'
import ConditioningSession from '../models/ConditioningSession'

/**
 * A training plan's schedule is what applying it puts on the planner, so a
 * change made on the planner to an entry the plan placed has to reach the
 * schedule too, or the next apply undoes it. Every planner edit (the app's
 * and the MCP's) wraps itself in `trackPlanEntries`: it notes the plan
 * entries it may touch, makes the change, then `sync` writes the difference
 * into each plan's schedule.
 */

interface Slot {
    id: string
    plan: string
    date: string
    part: FitnessPlanPart
    kind: FitnessPlanKind
    item: string
    originKey?: string
}

type Lean = Pick<IFitnessPlanEntry, 'date' | 'part' | 'kind' | 'originKey'> & {
    _id: Types.ObjectId
    plan: Types.ObjectId | null
    workout: Types.ObjectId | null
    session: Types.ObjectId | null
}

const slotOf = (e: Lean): Slot | null => {
    const item = e.kind === 'workout' ? e.workout : e.session
    if (!e.plan || !item) return null
    return { id: String(e._id), plan: String(e.plan), date: e.date, part: e.part, kind: e.kind, item: String(item), ...(e.originKey ? { originKey: e.originKey } : {}) }
}

const same = (a: Slot, b: Slot) => a.plan === b.plan && a.date === b.date && a.part === b.part && a.kind === b.kind && a.item === b.item

async function snapshot(userId: string, filter: FilterQuery<IFitnessPlanEntry>, session?: ClientSession | null): Promise<Slot[]> {
    const docs = await FitnessPlanEntry.find({ ...filter, user: userId, plan: { $ne: null } })
        .select('date part kind workout session plan originKey')
        .session(session ?? null)
        .lean<Lean[]>()
    return docs.map(slotOf).filter((s): s is Slot => !!s)
}

export interface ScheduleEdit {
    plan: string
    before?: Slot
    after?: Slot
}

/** What changed between two snapshots, as edits to plan schedules. */
export function diffSlots(before: Slot[], after: Slot[]): ScheduleEdit[] {
    const edits: ScheduleEdit[] = []
    const afterById = new Map(after.map((s) => [s.id, s]))
    const gone: Slot[] = []
    for (const b of before) {
        const a = afterById.get(b.id)
        if (!a) gone.push(b)
        else {
            afterById.delete(b.id)
            if (same(a, b)) continue
            if (a.plan === b.plan) edits.push({ plan: b.plan, before: b, after: a })
            else edits.push({ plan: b.plan, before: b }, { plan: a.plan, after: a })
        }
    }
    // An entry deleted and put back (a week restored) is the same placement.
    const added = [...afterById.values()]
    for (const g of gone) {
        const i = added.findIndex((a) => same(a, g))
        if (i >= 0) added.splice(i, 1)
        else edits.push({ plan: g.plan, before: g })
    }
    for (const a of added) edits.push({ plan: a.plan, after: a })
    return edits
}

const PART_RANK: Record<FitnessPlanPart, number> = { morning: 0, afternoon: 1, evening: 2 }

/** Write schedule edits into their plans. Plans the user doesn't own are left alone. */
export async function applyScheduleEdits(userId: string, edits: ScheduleEdit[], session?: ClientSession | null): Promise<number> {
    if (!edits.length) return 0
    const planIds = [...new Set(edits.map((e) => e.plan))]
    const plans = await TrainingPlan.find({ user: userId, _id: { $in: planIds } })
        .select('schedule items')
        .session(session ?? null)
        .lean()
    const itemIds = (kind: FitnessPlanKind) => [...new Set(edits.flatMap((e) => (e.after?.kind === kind ? [e.after.item] : [])))]
    const [workouts, sessions] = await Promise.all([
        itemIds('workout').length ? Workout.find({ user: userId, _id: { $in: itemIds('workout') } }).select('name').session(session ?? null).lean() : [],
        itemIds('conditioning').length ? ConditioningSession.find({ user: userId, _id: { $in: itemIds('conditioning') } }).select('name').session(session ?? null).lean() : [],
    ])
    const names = new Map<string, string>([...workouts, ...sessions].map((d) => [String(d._id), d.name as string]))
    let changed = 0
    for (const plan of plans) {
        const mine = edits.filter((e) => e.plan === String(plan._id))
        const schedule: IPlanScheduleEntry[] = [...(plan.schedule ?? [])]
        const items = [...(plan.items ?? [])]
        for (const e of mine) {
            let kept: IPlanScheduleEntry | undefined
            if (e.before) {
                const b = e.before
                const byOrigin = b.originKey ? schedule.findIndex((s) => s.originKey === b.originKey) : -1
                const at = byOrigin >= 0 ? byOrigin : schedule.findIndex((s) => s.date === b.date && s.part === b.part && s.kind === b.kind && String(s.item) === b.item)
                if (at >= 0) [kept] = schedule.splice(at, 1)
            }
            if (e.after) {
                const a = e.after
                const role: PlanRole = items.find((i) => String(i.item) === a.item)?.role ?? kept?.role ?? (a.kind === 'workout' ? 'strength' : 'conditioning')
                const sameItem = kept && String(kept.item) === a.item
                const label = sameItem ? kept!.label : (names.get(a.item) ?? kept?.label ?? 'Session')
                schedule.push({
                    date: a.date,
                    part: a.part,
                    kind: a.kind,
                    role,
                    item: new Types.ObjectId(a.item),
                    label,
                    ...(sameItem && kept?.notes ? { notes: kept.notes } : {}),
                    ...(a.originKey ? { originKey: a.originKey } : {}),
                })
                if (!items.some((i) => String(i.item) === a.item)) items.push({ kind: a.kind, role, item: new Types.ObjectId(a.item), label, created: false })
            }
        }
        schedule.sort((x, y) => x.date.localeCompare(y.date) || PART_RANK[x.part] - PART_RANK[y.part])
        await TrainingPlan.updateOne({ _id: plan._id, user: userId }, { $set: { schedule, items } }, { session: session ?? undefined })
        changed += mine.length
    }
    return changed
}

/**
 * Note the plan entries a planner edit may touch (matched by `filter`, before
 * and after), so `sync` can carry the edit into their plans' schedules.
 */
export async function trackPlanEntries(userId: string, filter: FilterQuery<IFitnessPlanEntry>, session?: ClientSession | null) {
    const before = await snapshot(userId, filter, session)
    return {
        async sync(more?: FilterQuery<IFitnessPlanEntry>) {
            const ids = before.map((b) => new Types.ObjectId(b.id))
            const after = await snapshot(userId, { $or: [filter, ...(more ? [more] : []), ...(ids.length ? [{ _id: { $in: ids } }] : [])] }, session)
            return applyScheduleEdits(userId, diffSlots(before, after), session)
        },
    }
}

/** The origin key a placement is known by: plan, item, slot and day. */
export function originKey(p: { plan?: string | null; kind: FitnessPlanKind; item: string; part: FitnessPlanPart; date: string }): string {
    return `${p.plan ?? '-'}|${p.kind}:${p.item}|${p.part}|${p.date}`
}
