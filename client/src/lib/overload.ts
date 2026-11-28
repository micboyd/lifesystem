import { FITNESS_PLAN_PARTS } from '../types'
import type { FitnessPlanKind, FitnessPlanPart } from '../types'

/**
 * Overloading: three or more hard sessions asked of the same slot of the same
 * day — any mix of strength and conditioning. Two in one sitting is fine; it's a
 * third that tips it over. Recovery sessions are light work and never count.
 *
 * It isn't a diary conflict like a calendar clash; the slot is free, it's the
 * training load in one sitting that's the problem. Both the weekly planner and
 * the plans tab flag it, over different shapes of data — placed planner entries
 * on one side, a plan's materialised schedule on the other — so the rule lives
 * here once and both read it the same way.
 */

/** All a planned thing needs for its load to be worked out: when it falls, and what it is. */
export interface SlotItem {
    date: string
    /** Legacy planner entries carry no slot; they're read as morning. */
    part?: FitnessPlanPart
    kind: FitnessPlanKind
}

/**
 * Tells whether an item is a recovery session, which doesn't add to a slot's
 * load. Callers know their own data's shape, so they say how to read it.
 */
export type IsRecovery<T> = (item: T) => boolean

/** A slot of one day carrying more hard sessions than it should. */
export interface Overload<T extends SlotItem> {
    date: string
    part: FitnessPlanPart
    /** The hard sessions sharing the slot, in the order they were given. */
    entries: T[]
    /** How many hard sessions it took to flag this slot — `OVERLOAD_AT` unless a caller lowered it. */
    limit: number
}

/** Whether a kind counts towards a slot's load — strength and conditioning both do. */
export function isHardSession(kind: FitnessPlanKind): boolean {
    return kind === 'workout' || kind === 'conditioning'
}

/** The slot an item sits in, defaulting ones with no slot recorded to morning. */
export function slotOf(item: SlotItem): FitnessPlanPart {
    return item.part ?? 'morning'
}

/** Whether an item adds to its slot's load: a hard session that isn't recovery. */
function addsLoad<T extends SlotItem>(item: T, isRecovery: IsRecovery<T>): boolean {
    return isHardSession(item.kind) && !isRecovery(item)
}

/** A slot carrying this many load-bearing sessions is overloaded. */
export const OVERLOAD_AT = 3

/**
 * How many hard sessions flag a given slot of a given day. Callers lower it for
 * slots with less room than usual — the planner flags a work day's afternoon at
 * two. Defaults to `OVERLOAD_AT` everywhere.
 */
export type SlotLimit = (date: string, part: FitnessPlanPart) => number

const DEFAULT_LIMIT: SlotLimit = () => OVERLOAD_AT

/** At most this many planned sessions share one slot — the planner's own limit. */
const SLOT_CAPACITY = 2

/**
 * Every overloaded slot across `items`, day by day and slot by slot, in date
 * then slot order. Items may span any stretch of time: one day, a week, or a
 * whole training block.
 */
export function findOverloads<T extends SlotItem>(
    items: T[],
    isRecovery: IsRecovery<T> = () => false,
    limitFor: SlotLimit = DEFAULT_LIMIT
): Overload<T>[] {
    const byDate = new Map<string, T[]>()
    for (const item of items) {
        const list = byDate.get(item.date)
        if (list) list.push(item)
        else byDate.set(item.date, [item])
    }

    const found: Overload<T>[] = []
    for (const date of [...byDate.keys()].sort()) {
        const dayItems = byDate.get(date)!
        for (const part of FITNESS_PLAN_PARTS) {
            const hard = dayItems.filter((e) => slotOf(e) === part && addsLoad(e, isRecovery))
            const limit = limitFor(date, part)
            if (hard.length >= limit) found.push({ date, part, entries: hard, limit })
        }
    }
    return found
}

/**
 * The nearest slot on the item's own day it could move to, to break up an
 * overloaded one: a slot without a full complement of items already, and that
 * `blocked` doesn't rule out. A slot holding no hard session is preferred over
 * one that does, so the load spreads as thin as the day allows. Within that,
 * slots are tried by distance from the current one, the later of two equals
 * winning, so an afternoon session drifts to the evening rather than back to the
 * morning.
 *
 * `dayItems` is everything planned that day, `item` included; it's matched by
 * identity, so pass the very object that came out of the list. `blocked` is how
 * a caller rules out slots for its own reasons — the planner uses it to keep a
 * session out of a slot a calendar event already covers. Returns null when the
 * day has nowhere free to put it.
 */
export function findFreeSlot<T extends SlotItem>(
    item: T,
    dayItems: T[],
    blocked: (part: FitnessPlanPart) => boolean = () => false,
    isRecovery: IsRecovery<T> = () => false,
    limitFor: SlotLimit = DEFAULT_LIMIT
): FitnessPlanPart | null {
    const current = slotOf(item)
    const currentIndex = FITNESS_PLAN_PARTS.indexOf(current)
    const candidates = FITNESS_PLAN_PARTS.filter((p) => p !== current).sort((a, b) => {
        const da = Math.abs(FITNESS_PLAN_PARTS.indexOf(a) - currentIndex)
        const db = Math.abs(FITNESS_PLAN_PARTS.indexOf(b) - currentIndex)
        if (da !== db) return da - db
        return FITNESS_PLAN_PARTS.indexOf(b) - FITNESS_PLAN_PARTS.indexOf(a)
    })

    let fallback: FitnessPlanPart | null = null
    for (const part of candidates) {
        const inSlot = dayItems.filter((e) => e !== item && slotOf(e) === part)
        if (inSlot.length >= SLOT_CAPACITY) continue
        if (blocked(part)) continue
        const load = inSlot.filter((e) => addsLoad(e, isRecovery)).length
        // Landing here mustn't just move the overload along.
        if (load + 1 >= limitFor(item.date, part)) continue
        if (load === 0) return part
        fallback ??= part
    }
    return fallback
}
