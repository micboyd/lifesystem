import type { Types } from 'mongoose'
import { MAX_PLANNER_ADDS, type ApplyError, type Change, type PlannerAddT } from '@adminlife/shared'
import FitnessPlanEntry from '../models/FitnessPlanEntry'
import { usualLocations } from '../lib/entryLocations'
import { originKey } from '../lib/planScheduleSync'
import { resolveRef, type Named } from './refs'

/**
 * Putting workouts and sessions on the fitness planner, shared by
 * edit_fitness_planner (add) and save_training_plan (sessions): repeats are
 * expanded, every item is resolved, and a placement already made is left out.
 */

export type Part = 'morning' | 'afternoon' | 'evening'
type Item = Named & { _id: Types.ObjectId }
type Plan = Item & { planStart: string; planEnd: string }

const sid = (v: unknown) => String(v)
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const weekday = (date: string) => {
    const [y, m, d] = date.split('-').map(Number)
    return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
}
export const addDays = (date: string, n: number) => {
    const [y, m, d] = date.split('-').map(Number)
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}
export const isRealDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && addDays(v, 0) === v

export interface Placement {
    /** Which row of the input it came from. */
    i: number
    date: string
    part: Part
    workout?: string
    session?: string
    plan?: string
    location?: string
}

/**
 * Repeats, expanded to their days, so the limit and every check see each
 * entry. Null (with an error) when that comes to too many.
 */
export function expandAdds(adds: PlannerAddT[], path: string, errors: ApplyError[], warnings: string[]): Placement[] | null {
    const placements: Placement[] = []
    adds.forEach((a, i) => {
        const at = `${path}.${i}`
        const on = (date: string) => placements.push({ i, date, part: a.part, workout: a.workout, session: a.session, plan: a.plan, location: a.location })
        if (!isRealDate(a.date)) return errors.push({ path: `${at}.date`, message: `${a.date} is not a real date.` })
        if (!a.repeat) return on(a.date)
        const r = a.repeat
        if (!isRealDate(r.until)) return errors.push({ path: `${at}.repeat.until`, message: `${r.until} is not a real date.` })
        if (r.until < a.date) return errors.push({ path: `${at}.repeat.until`, message: `until (${r.until}) is before the first day (${a.date}).` })
        const series: string[] = []
        for (let d = a.date; d <= r.until && series.length <= MAX_PLANNER_ADDS; d = addDays(d, 7 * r.every_weeks)) series.push(d)
        const except = new Set(r.except ?? [])
        for (const x of except) {
            if (!isRealDate(x)) errors.push({ path: `${at}.repeat.except`, message: `${x} is not a real date.` })
            else if (!series.includes(x)) warnings.push(`${x} isn’t one of the days ${at} repeats on, so leaving it out changes nothing.`)
        }
        for (const d of series) if (!except.has(d)) on(d)
    })
    if (placements.length <= MAX_PLANNER_ADDS) return placements
    errors.splice(0, errors.length, { path, message: `That adds ${placements.length} entries; send at most ${MAX_PLANNER_ADDS} a call.` })
    return null
}

/** Hands out the next free `order` in each day and slot. */
export function orderTaker(onDates: { date: string; part: string; order: number }[]) {
    const next = new Map<string, number>()
    for (const e of onDates) {
        const k = `${e.date}|${e.part}`
        next.set(k, Math.max(next.get(k) ?? 0, e.order + 1))
    }
    return (date: string, part: Part) => {
        const k = `${date}|${part}`
        const n = next.get(k) ?? 0
        next.set(k, n + 1)
        return n
    }
}

/** The planner entries to create, and the change each one reads as. */
export async function placeAdds(o: {
    userId: string
    placements: Placement[]
    path: string
    workouts: Item[]
    sessions: Item[]
    plans: Plan[]
    /** Where the user trains, for the places named and an item's usual one. */
    locations: Item[]
    /** What is on the planner on the placements' days. */
    onDates: { date: string; part: string; kind: string; workout?: unknown; session?: unknown; plan?: unknown }[]
    takeOrder: ReturnType<typeof orderTaker>
    today: string
    errors: ApplyError[]
    warnings: string[]
}): Promise<{ docs: Record<string, unknown>[]; changes: Change[] }> {
    const { userId, errors, warnings } = o
    const resolved: { p: Placement; kind: 'workout' | 'conditioning'; item: Item; plan: Plan | null; location: Item | null; key: string }[] = []
    const failed = new Set<number>()
    const fail = (i: number, path: string, message: string) => {
        failed.add(i)
        errors.push({ path, message })
    }
    for (const p of o.placements) {
        if (failed.has(p.i)) continue
        const at = `${o.path}.${p.i}`
        if (!!p.workout === !!p.session) {
            fail(p.i, at, 'Give either "workout" or "session".')
            continue
        }
        const kind = p.workout ? 'workout' : 'conditioning'
        const found = p.workout ? resolveRef(o.workouts, p.workout, 'workout') : resolveRef(o.sessions, p.session!, 'session')
        if (!found.item) {
            fail(p.i, `${at}.${p.workout ? 'workout' : 'session'}`, found.error!)
            continue
        }
        let plan: Plan | null = null
        if (p.plan) {
            const fp = resolveRef(o.plans, p.plan, 'training plan')
            if (!fp.item) {
                fail(p.i, `${at}.plan`, fp.error!)
                continue
            }
            plan = fp.item
        }
        let location: Item | null = null
        if (p.location) {
            const fl = resolveRef(o.locations, p.location, 'location')
            if (!fl.item) {
                fail(p.i, `${at}.location`, fl.error!)
                continue
            }
            location = fl.item
        }
        resolved.push({ p, kind, item: found.item, plan, location, key: originKey({ plan: plan && sid(plan._id), kind, item: sid(found.item._id), part: p.part, date: p.date }) })
    }

    // A placement already made (by origin, so one since moved or swapped still
    // counts, or for older entries by day, slot and item) isn't made again.
    const held = new Set<string>()
    const seenKeys = new Set<string>()
    if (resolved.length) {
        for (const e of await FitnessPlanEntry.find({ user: userId, originKey: { $in: resolved.map((r) => r.key) } }).select('originKey').lean()) seenKeys.add(e.originKey!)
        for (const e of o.onDates) held.add(`${e.date}|${e.part}|${e.kind}|${sid(e.kind === 'workout' ? e.workout : e.session)}|${e.plan ? sid(e.plan) : '-'}`)
    }
    const usual = await usualLocations(userId, resolved.filter((r) => !r.location).map((r) => r.item._id))
    const docs: Record<string, unknown>[] = []
    const changes: Change[] = []
    let already = 0
    const outside = new Map<string, number>()
    for (const { p, kind, item, plan, key, ...r } of resolved) {
        if (seenKeys.has(key) || held.has(`${p.date}|${p.part}|${kind}|${sid(item._id)}|${plan ? sid(plan._id) : '-'}`)) {
            already++
            continue
        }
        seenKeys.add(key)
        // Looked up in the list, so one being deleted in the same call isn't used.
        const location = r.location ?? o.locations.find((l) => sid(l._id) === sid(usual(p.date, item._id)))
        docs.push({
            user: userId,
            date: p.date,
            part: p.part,
            kind,
            workout: kind === 'workout' ? item._id : null,
            session: kind === 'conditioning' ? item._id : null,
            plan: plan ? sid(plan._id) : null,
            location: location?._id ?? null,
            originKey: key,
            order: o.takeOrder(p.date, p.part),
        })
        changes.push({
            op: 'place',
            entity: 'FitnessPlanEntry',
            key: `${weekday(p.date).slice(0, 3)} ${p.date} ${p.part}: ${item.name}${plan ? ` (${plan.name})` : ''}`,
            after: { date: p.date, part: p.part, kind, name: item.name, ...(plan ? { plan: plan.name } : {}), ...(location ? { location: location.name } : {}) },
        })
        if (p.date < o.today) warnings.push(`${p.date} is in the past; “${item.name}” goes on as planned, not done.`)
        if (plan && (p.date < plan.planStart || p.date > plan.planEnd)) outside.set(plan.name, (outside.get(plan.name) ?? 0) + 1)
    }
    if (already) warnings.push(`${already} ${already === 1 ? 'entry is' : 'entries are'} already on the planner (or were placed and since moved or swapped), so ${already === 1 ? 'it isn’t' : 'they aren’t'} added again.`)
    for (const [name, n] of outside) warnings.push(`${n} ${n === 1 ? 'entry falls' : 'entries fall'} outside “${name}”’s dates.`)
    return { docs, changes }
}
