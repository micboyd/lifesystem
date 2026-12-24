import type { IGoalMeasure, IMeasureEntry } from '../models/Goal'

/**
 * The rules for a life goal's number and milestone dates, shared by the app's
 * routes (controllers/goalController) and the goal tools (imports/goals).
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** A measure from a request: unit, start and target are needed; entries are kept if valid. Null to clear; undefined when unusable. */
export function readMeasure(raw: unknown, held?: IGoalMeasure | null): IGoalMeasure | null | undefined {
    if (raw === null) return null
    if (!raw || typeof raw !== 'object') return undefined
    const r = raw as Record<string, unknown>
    const unit = typeof r.unit === 'string' ? r.unit.trim() : held?.unit
    const start = finite(r.start) ? r.start : (held?.start ?? 0)
    const target = finite(r.target) ? r.target : held?.target
    if (!unit || target === undefined) return undefined
    const entries = Array.isArray(r.entries) ? readEntries(r.entries) : (held?.entries ?? [])
    return { unit: unit.slice(0, 40), start, target, entries }
}

function readEntries(raw: unknown[]): IMeasureEntry[] {
    let out: IMeasureEntry[] = []
    for (const e of raw) {
        if (!e || typeof e !== 'object') continue
        const x = e as Record<string, unknown>
        if (typeof x.date === 'string' && DATE.test(x.date) && finite(x.value))
            out = putEntry(out, { date: x.date, value: x.value, ...(typeof x.note === 'string' && x.note.trim() ? { note: x.note.trim().slice(0, 400) } : {}) })
    }
    return out
}

/**
 * Add an entry, one per day: a second for the same day replaces the first,
 * because `value` is that day's running total. Kept in date order.
 */
export function putEntry(entries: IMeasureEntry[], entry: IMeasureEntry): IMeasureEntry[] {
    const held = entries.find((e) => e.date === entry.date)
    // The same day keeps its entry's id, so re-sending an entry changes nothing.
    const kept = held?._id ? { _id: held._id, ...entry } : entry
    return [...entries.filter((e) => e.date !== entry.date), kept].sort((a, b) => a.date.localeCompare(b.date))
}

/** A milestone's due date: a date, null to clear, or undefined when not given. */
export function readDue(raw: unknown): string | null | undefined {
    if (raw === null || raw === '') return null
    return typeof raw === 'string' && DATE.test(raw) ? raw : undefined
}

/** A milestone's target value: a number, null to clear, or undefined when not given. */
export function readTargetValue(raw: unknown): number | null | undefined {
    if (raw === null || raw === '') return null
    return finite(raw) ? raw : undefined
}
