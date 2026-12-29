import { Types } from 'mongoose'
import {
    ApiError,
    GetTrainingPlansInput,
    DeleteTrainingPlanInput,
    SaveTrainingPlanInput,
    judging,
    type ApplyError,
    type ApplyResult,
    type Change,
    type TrainingPlanView,
    type TrainingPlansView,
} from '@adminlife/shared'
import TrainingPlan, { type IPlanLoad, type IPlanPhase } from '../models/TrainingPlan'
import FitnessPlanEntry from '../models/FitnessPlanEntry'
import Exercise from '../models/Exercise'
import FitnessLocation from '../models/FitnessLocation'
import Workout from '../models/Workout'
import ConditioningSession from '../models/ConditioningSession'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import { newAuditId, runWrite, type WriteDeps } from './apply'
import { ukToday } from './nutrition'
import { applyResult, nameKey, plain, resolveRef, sameValue, zodErrors } from './refs'
import FitnessGoal from '../models/FitnessGoal'
import Goal from '../models/Goal'
import { completedEntryIds } from '../controllers/trainingPlanController'
import { trackPlanEntries } from '../lib/planScheduleSync'
import { expandAdds, orderTaker, placeAdds } from './placements'

/**
 * get_training_plans and save_training_plan. A plan's own fields (dates,
 * goal, phases, loads, rules) are edited here, and sessions can be placed in the
 * same call; edit_fitness_planner moves or removes them. delete_training_plan
 * does what the app's delete does, leaving the library alone.
 */

const defaultDeps: WriteDeps = { audit: recordAuditFor, newAuditId, today: () => ukToday() }
const sid = (v: unknown) => String(v)
const PART_RANK = { morning: 0, afternoon: 1, evening: 2 } as const

type PlanDoc = {
    _id: Types.ObjectId
    name: string
    planStart: string
    planEnd: string
    goal?: unknown
    phases?: IPlanPhase[]
    loads?: IPlanLoad[]
    readinessRules?: string[]
    weeklyTemplate?: { day: string; strength?: string; conditioning?: string }[]
    items?: { kind: 'workout' | 'conditioning'; role: string; item: Types.ObjectId; label: string }[]
    schedule?: { date: string; part: 'morning' | 'afternoon' | 'evening'; kind: 'workout' | 'conditioning'; role: string; item: Types.ObjectId; label: string; notes?: string }[]
    warnings?: { message: string }[]
    appliedAt?: Date | null
    order?: number
}

// ---------------------------------------------------------------- reading

export async function readTrainingPlans(userId: string, q: { plan?: string; schedule?: boolean; today?: string }): Promise<TrainingPlansView> {
    const parsed = GetTrainingPlansInput.parse({ plan: q.plan, schedule: q.schedule ?? false })
    const today = q.today ?? ukToday()
    let plans = await TrainingPlan.find({ user: userId }).sort({ order: 1, createdAt: 1 }).lean<PlanDoc[]>()
    if (parsed.plan) {
        const hit = resolveRef(plans, parsed.plan, 'training plan')
        if (!hit.item) throw new ApiError(404, hit.error!)
        plans = [hit.item]
    }
    const onPlanner = new Map(
        (
            await FitnessPlanEntry.aggregate<{ _id: Types.ObjectId; n: number }>([
                { $match: { user: new Types.ObjectId(userId), plan: { $in: plans.map((p) => p._id) } } },
                { $group: { _id: '$plan', n: { $sum: 1 } } },
            ])
        ).map((r) => [sid(r._id), r.n])
    )
    // Item names now, not as imported, so a renamed workout reads as it is.
    const ids = (kind: 'workout' | 'conditioning') => plans.flatMap((p) => (p.items ?? []).filter((i) => i.kind === kind).map((i) => i.item))
    const [workouts, sessions] = await Promise.all([
        Workout.find({ user: userId, _id: { $in: ids('workout') } }).select('name').lean(),
        ConditioningSession.find({ user: userId, _id: { $in: ids('conditioning') } }).select('name').lean(),
    ])
    const names = new Map<string, string>([...workouts, ...sessions].map((d) => [sid(d._id), d.name as string]))
    return { today, plans: plans.map((p) => planView(p, today, names, onPlanner.get(sid(p._id)) ?? 0, parsed.schedule)) }
}

function planView(p: PlanDoc, today: string, names: Map<string, string>, onPlanner: number, withSchedule: boolean): TrainingPlanView {
    const phases = p.phases ?? []
    const current = judging.trainingPlans.phaseOn(phases, today)
    return {
        id: sid(p._id),
        name: p.name,
        start: p.planStart,
        end: p.planEnd,
        ...(p.appliedAt ? { applied_at: new Date(p.appliedAt).toISOString().slice(0, 10) } : {}),
        ...(p.goal !== undefined && p.goal !== null ? { goal: p.goal } : {}),
        ...(current ? { current_phase: current.name } : {}),
        phases: phases.map((ph) => ({
            name: ph.name,
            ...(ph.start ? { start: ph.start } : {}),
            ...(ph.end ? { end: ph.end } : {}),
            ...(ph.dates && !ph.start ? { dates: ph.dates } : {}),
            ...(ph.focus ? { focus: ph.focus } : {}),
            ...(ph.strength ? { strength: ph.strength } : {}),
            ...(ph.conditioning ? { conditioning: ph.conditioning } : {}),
            ...(ph.recoveryPriority ? { recovery_priority: ph.recoveryPriority } : {}),
            ...(current && current.name === ph.name ? { current: true } : {}),
        })),
        loads: (p.loads ?? []).map((l) => ({
            exercise: l.label,
            exercise_id: sid(l.exercise),
            from: l.from,
            ...(l.to ? { to: l.to } : {}),
            ...(l.weightKg !== undefined ? { weight_kg: l.weightKg } : {}),
            ...(l.sets !== undefined ? { sets: l.sets } : {}),
            ...(l.reps !== undefined ? { reps: l.reps } : {}),
            ...(l.notes ? { notes: l.notes } : {}),
        })),
        readiness_rules: p.readinessRules ?? [],
        weekly_template: (p.weeklyTemplate ?? []).map((d) => ({ day: d.day, ...(d.strength ? { strength: d.strength } : {}), ...(d.conditioning ? { conditioning: d.conditioning } : {}) })),
        items: (p.items ?? []).map((i) => ({ kind: i.kind, role: i.role, id: sid(i.item), name: names.get(sid(i.item)) ?? i.label })),
        scheduled: p.schedule?.length ?? 0,
        on_planner: onPlanner,
        ...(withSchedule
            ? {
                  schedule: [...(p.schedule ?? [])]
                      .sort((a, b) => a.date.localeCompare(b.date) || PART_RANK[a.part] - PART_RANK[b.part])
                      .map((s) => ({ date: s.date, part: s.part, kind: s.kind, name: names.get(sid(s.item)) ?? s.label, role: s.role, ...(s.notes ? { notes: s.notes } : {}) })),
              }
            : {}),
        warnings: (p.warnings ?? []).map((w) => w.message),
    }
}

// ---------------------------------------------------------------- save_training_plan

type PhaseState = Pick<IPlanPhase, 'name' | 'start' | 'end' | 'dates' | 'focus' | 'strength' | 'conditioning' | 'recoveryPriority'>
type LoadState = { exercise: string; label: string; from: string; to?: string; weightKg?: number; sets?: number; reps?: number; notes?: string }

const PHASE_TEXT = [
    ['focus', 'focus'],
    ['strength', 'strength'],
    ['conditioning', 'conditioning'],
    ['recovery_priority', 'recoveryPriority'],
] as const

export async function applySaveTrainingPlan(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: WriteDeps = defaultDeps): Promise<ApplyResult<Record<string, unknown>>> {
    const parsed = SaveTrainingPlanInput.safeParse(payload)
    if (!parsed.success) return applyResult({ errors: zodErrors(parsed.error), warnings: [], changes: [] }, opts)
    const input = parsed.data
    const userId = ctx.userId
    const errors: ApplyError[] = []
    const warnings: string[] = []
    const ref = input.plan ?? input.name
    if (!ref) return applyResult({ errors: [{ path: 'plan', message: 'Name the plan to edit (plan), or give a new plan a name.' }], warnings, changes: [] }, opts)

    const plans = await TrainingPlan.find({ user: userId }).select('-schedule -items -createdExercises -sourceOverrides').lean<PlanDoc[]>()
    const hit = resolveRef(plans, ref, 'training plan')
    if (hit.error && !hit.error.startsWith('No training plan is called')) return applyResult({ errors: [{ path: input.plan ? 'plan' : 'name', message: hit.error }], warnings, changes: [] }, opts)
    const held = hit.item ?? null
    const name = (input.plan && input.name ? input.name : (held?.name ?? ref)).trim()
    if (held && input.name && nameKey(input.name) !== nameKey(held.name) && plans.some((p) => p !== held && nameKey(p.name) === nameKey(input.name!)))
        errors.push({ path: 'name', message: `Another plan is already called “${input.name}”.` })
    const start = input.start ?? held?.planStart
    const end = input.end ?? held?.planEnd
    if (!start || !end) return applyResult({ errors: [{ path: !start ? 'start' : 'end', message: 'A new plan needs a start and an end.' }], warnings, changes: [] }, opts)

    // Phases: merged by name.
    const phases: PhaseState[] = (held?.phases ?? []).map((p) => ({ ...p }))
    input.phases?.forEach((p, i) => {
        const at = phases.findIndex((x) => nameKey(x.name) === nameKey(p.name))
        if (p.remove) {
            if (at < 0) return errors.push({ path: `phases.${i}`, message: `The plan has no phase called “${p.name}”.` })
            phases.splice(at, 1)
            return
        }
        const next: PhaseState = at >= 0 ? { ...phases[at] } : { name: p.name.trim() }
        if (p.start) next.start = p.start
        if (p.end) next.end = p.end
        for (const [from, to] of PHASE_TEXT) if (p[from] !== undefined) next[to] = p[from]!.trim() || undefined
        if (at >= 0) phases[at] = next
        else phases.push(next)
    })
    phases.sort((a, b) => (a.start ?? '9999').localeCompare(b.start ?? '9999'))

    // Loads: merged by exercise and start day.
    const exercises = input.loads?.length ? await Exercise.find({ user: userId }).select('name').lean<{ _id: Types.ObjectId; name: string }[]>() : []
    const loads: LoadState[] = (held?.loads ?? []).map((l) => ({ ...l, exercise: sid(l.exercise) }))
    input.loads?.forEach((l, i) => {
        const path = `loads.${i}`
        const ex = resolveRef(exercises, l.exercise, 'exercise')
        if (!ex.item) return errors.push({ path: `${path}.exercise`, message: ex.error! })
        let from = l.from
        let to = l.to
        if (l.phase) {
            if (l.from) return errors.push({ path, message: 'Give from or phase, not both.' })
            const ph = phases.find((p) => nameKey(p.name) === nameKey(l.phase!))
            if (!ph) return errors.push({ path: `${path}.phase`, message: `The plan has no phase called “${l.phase}”.` })
            if (!ph.start || !ph.end) return errors.push({ path: `${path}.phase`, message: `“${ph.name}” has no dates yet; give the phase a start and an end first.` })
            from = ph.start
            to = to ?? ph.end
        }
        if (!from) return errors.push({ path, message: 'Give the day the load starts (from), or a phase.' })
        const exercise = sid(ex.item._id)
        const at = loads.findIndex((x) => x.exercise === exercise && x.from === from)
        if (l.remove) {
            if (at < 0) return errors.push({ path, message: `There’s no ${ex.item.name} load from ${from} to remove.` })
            loads.splice(at, 1)
            return
        }
        const next: LoadState = at >= 0 ? { ...loads[at] } : { exercise, label: ex.item.name, from }
        next.label = ex.item.name
        if (to !== undefined) next.to = to
        const put = <K extends 'weightKg' | 'sets' | 'reps' | 'notes'>(k: K, v: LoadState[K] | null | undefined) => {
            if (v === undefined) return
            if (v === null || v === '') delete next[k]
            else next[k] = v
        }
        put('weightKg', l.weight_kg)
        put('sets', l.sets)
        put('reps', l.reps)
        put('notes', l.notes === undefined || l.notes === null ? l.notes : l.notes.trim())
        if (next.weightKg === undefined && next.sets === undefined && next.reps === undefined) return errors.push({ path, message: `The ${ex.item.name} load needs a weight, sets or reps.` })
        if (at >= 0) loads[at] = next
        else loads.push(next)
    })
    loads.sort((a, b) => a.label.localeCompare(b.label) || a.from.localeCompare(b.from))

    for (const p of judging.trainingPlans.checkPlanShape({ start, end, phases, loads })) errors.push(p)

    const goal = input.goal === undefined ? held?.goal : input.goal === null ? undefined : input.goal.trim() || undefined
    const readinessRules = input.readiness_rules ?? held?.readinessRules ?? []
    const nextState = {
        name,
        planStart: start,
        planEnd: end,
        goal,
        phases,
        loads,
        readinessRules,
    }

    const changes: Change[] = []
    if (!held) {
        changes.push({ op: 'create', entity: 'TrainingPlan', key: name, after: plain(nextState) })
    } else {
        const before: Record<string, unknown> = {}
        const after: Record<string, unknown> = {}
        const current: Record<string, unknown> = {
            name: held.name,
            planStart: held.planStart,
            planEnd: held.planEnd,
            goal: held.goal,
            phases: held.phases ?? [],
            loads: (held.loads ?? []).map((l) => ({ ...l, exercise: sid(l.exercise) })),
            readinessRules: held.readinessRules ?? [],
        }
        for (const [k, v] of Object.entries(nextState)) {
            if (sameValue(current[k] ?? null, v ?? null)) continue
            before[k] = current[k] ?? null
            after[k] = v ?? null
        }
        if (Object.keys(after).length) changes.push({ op: 'update', entity: 'TrainingPlan', id: sid(held._id), key: held.name, before: plain(before), after: plain(after) })
        else if (!input.sessions?.length) warnings.push(`“${held.name}” is already like that.`)
        // Sessions already scheduled outside new dates stay; say so.
        if (input.start || input.end) {
            const outside = await TrainingPlan.aggregate<{ n: number }>([
                { $match: { _id: held._id } },
                { $unwind: '$schedule' },
                { $match: { $or: [{ 'schedule.date': { $lt: start } }, { 'schedule.date': { $gt: end } }] } },
                { $count: 'n' },
            ])
            if (outside[0]?.n) warnings.push(`${outside[0].n} scheduled session(s) fall outside the new dates; they stay until moved or removed.`)
        }
    }
    // Sessions: placed on the planner, and through it on the plan's schedule.
    const planId = held?._id ?? new Types.ObjectId()
    let entries: Record<string, unknown>[] = []
    if (input.sessions?.length) {
        const placements = expandAdds(input.sessions.map((s) => ({ ...s, plan: sid(planId) })), 'sessions', errors, warnings)
        if (!placements) return applyResult({ errors, warnings, changes: [] }, opts)
        const [locations, workouts, sessions, onDates] = await Promise.all([
            FitnessLocation.find({ user: userId }).select('name').lean<{ _id: Types.ObjectId; name: string }[]>(),
            Workout.find({ user: userId }).select('name').lean<{ _id: Types.ObjectId; name: string }[]>(),
            ConditioningSession.find({ user: userId }).select('name').lean<{ _id: Types.ObjectId; name: string }[]>(),
            FitnessPlanEntry.find({ user: userId, date: { $in: [...new Set(placements.map((p) => p.date))] } }).select('date part order kind workout session plan').lean(),
        ])
        const plan = { _id: planId, name, planStart: start, planEnd: end }
        const placed = await placeAdds({ userId, placements, path: 'sessions', workouts, sessions, plans: [plan], locations, onDates, takeOrder: orderTaker(onDates), today: deps.today(), errors, warnings })
        entries = placed.docs
        changes.push(...placed.changes)
    }

    const toDoc = () => ({
        name,
        planStart: start,
        planEnd: end,
        ...(goal !== undefined ? { goal } : {}),
        phases,
        loads: loads.map((l) => ({ ...l, exercise: new Types.ObjectId(l.exercise) })),
        readinessRules,
    })

    return runWrite(ctx, 'fitness.save_training_plan', { errors, warnings, changes }, opts, deps, async (session) => {
        if (!held) {
            const last = await TrainingPlan.findOne({ user: userId }).sort({ order: -1 }).select('order').session(session).lean()
            await TrainingPlan.create([{ _id: planId, user: userId, ...toDoc(), order: last ? (last.order ?? 0) + 1 : 0 }], { session })
        } else {
            const doc = toDoc()
            await TrainingPlan.updateOne({ _id: held._id, user: userId }, { $set: doc, ...(goal === undefined ? { $unset: { goal: 1 } } : {}) }, { session })
        }
        if (entries.length) {
            const track = await trackPlanEntries(userId, { _id: { $in: [] } }, session)
            const created = await FitnessPlanEntry.insertMany(entries, { session })
            await track.sync({ _id: { $in: created.map((d) => d._id) } })
        }
        return new Map()
    })
}

// ---------------------------------------------------------------- delete_training_plan

/** Delete a plan and the planner entries it placed, keeping the done ones unless told otherwise. */
export async function applyDeleteTrainingPlan(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: WriteDeps = defaultDeps): Promise<ApplyResult<Record<string, unknown>>> {
    const parsed = DeleteTrainingPlanInput.safeParse(payload)
    if (!parsed.success) return applyResult({ errors: zodErrors(parsed.error), warnings: [], changes: [] }, opts)
    const input = parsed.data
    const userId = ctx.userId
    const hit = resolveRef(await TrainingPlan.find({ user: userId }).lean<PlanDoc[]>(), input.plan, 'training plan')
    if (!hit.item) return applyResult({ errors: [{ path: 'plan', message: hit.error! }], warnings: [], changes: [] }, opts)
    const plan = hit.item

    const placed = await FitnessPlanEntry.find({ user: userId, plan: plan._id }).populate('workout', 'name').populate('session', 'name').sort({ date: 1, order: 1 }).lean()
    // Matched to logs by item id, so the populated names are put back to ids.
    const refs = placed.map((e) => ({ _id: e._id, kind: e.kind, date: e.date, workout: sid(e.workout?._id), session: sid(e.session?._id) }))
    const done = new Set((await completedEntryIds(userId, refs)).map(sid))
    const kept = input.keep_completed ? placed.filter((e) => done.has(sid(e._id))) : []
    const going = placed.filter((e) => !kept.includes(e))
    const label = (e: (typeof placed)[number]) => `${e.date} ${e.part}: ${((e.kind === 'workout' ? e.workout : e.session) as unknown as { name: string } | null)?.name ?? '(deleted item)'}`

    const changes: Change[] = [
        { op: 'delete', entity: 'TrainingPlan', id: sid(plan._id), key: plan.name, before: plain(plan) },
        ...going.map((e): Change => ({ op: 'delete', entity: 'FitnessPlanEntry', id: sid(e._id), key: `${label(e)}${done.has(sid(e._id)) ? ' (done)' : ''}`, before: plain(e) })),
        ...kept.map((e): Change => ({ op: 'update', entity: 'FitnessPlanEntry', id: sid(e._id), key: `${label(e)} (done)`, before: { plan: plan.name }, after: { plan: null } })),
    ]
    const warnings: string[] = []
    const onGarmin = going.filter((e) => e.garmin).length
    if (onGarmin) warnings.push(`${onGarmin} of the removed ${onGarmin === 1 ? 'entry is' : 'entries are'} on the Garmin calendar and will come off the watch too.`)
    const served = { user: userId, 'servedBy.trainingPlans': plan._id }
    const goals = [...(await FitnessGoal.find(served).select('title').lean()), ...(await Goal.find(served).select('title').lean())]
    if (goals.length) warnings.push(`${goals.length} ${goals.length === 1 ? 'goal names' : 'goals name'} this plan and will show it as deleted.`)

    const extra = { plan: plan.name, entriesRemoved: going.length, entriesKept: kept.length }
    return runWrite(ctx, 'fitness.delete_training_plan', { errors: [], warnings, changes, extra }, opts, deps, async (session) => {
        const goingIds = going.map((e) => e._id)
        const removed = new Map<string, Record<string, unknown>>([[sid(plan._id), plain(plan)]])
        for (const d of await FitnessPlanEntry.find({ user: userId, _id: { $in: goingIds } }).session(session).lean()) removed.set(sid(d._id), plain(d))
        await TrainingPlan.deleteOne({ _id: plan._id, user: userId }, { session })
        if (kept.length) await FitnessPlanEntry.updateMany({ user: userId, _id: { $in: kept.map((e) => e._id) } }, { $set: { plan: null } }, { session })
        // Last: it can reach Garmin, which a rollback can't undo.
        if (goingIds.length) await FitnessPlanEntry.deleteMany({ user: userId, _id: { $in: goingIds } }, { session })
        return removed
    })
}
