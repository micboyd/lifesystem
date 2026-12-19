/**
 * Undo-delete support. A planner's delete returns the documents it removed;
 * the client keeps them on an in-memory undo stack and, on undo, sends them
 * back here to be re-inserted as they were: same `_id`, same order, parent and
 * date. Re-creating rather than soft-deleting keeps every reader of these
 * collections (lists, exports, stats, totals) unaware that undo exists.
 *
 * Two shapes of undo:
 *  - `docs`: whole documents that were deleted, re-inserted verbatim.
 *  - `unskip`: one day of a repeating event / timebox that was skipped — the
 *    date is taken back off the series' exception list.
 */

/** The collections whose deletes can be undone. */
export const RESTORE_KINDS = [
    'fitnessPlanEntry',
    'fitnessPlanNote',
    'mealPlanEntry',
    'event',
    'timebox',
    'todo',
    'totalRow',
    'totalValue',
] as const
export type RestoreKind = (typeof RESTORE_KINDS)[number]

/** Kinds that support taking a skipped day back off a repeating series. */
export const UNSKIP_KINDS = ['event', 'timebox'] as const
export type UnskipKind = (typeof UNSKIP_KINDS)[number]

export type RestoreItem =
    | { kind: RestoreKind; docs: Record<string, unknown>[] }
    | { kind: UnskipKind; unskip: { id: string; date: string } }

/** Cap on documents per request — a todo subtree or a totals row's values. */
export const MAX_RESTORE_DOCS = 2000

const ID = /^[a-f0-9]{24}$/i
const DATE = /^\d{4}-\d{2}-\d{2}$/

function isObject(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/**
 * Validate a request body's `items`. Returns null when anything is malformed,
 * so a bad request restores nothing rather than half of it.
 */
export function parseRestoreItems(raw: unknown): RestoreItem[] | null {
    if (!Array.isArray(raw) || raw.length === 0) return null
    const items: RestoreItem[] = []
    let total = 0
    for (const it of raw) {
        if (!isObject(it)) return null
        if ('unskip' in it) {
            const u = it.unskip
            if (!UNSKIP_KINDS.includes(it.kind as UnskipKind)) return null
            if (!isObject(u) || typeof u.id !== 'string' || !ID.test(u.id)) return null
            if (typeof u.date !== 'string' || !DATE.test(u.date)) return null
            items.push({ kind: it.kind as UnskipKind, unskip: { id: u.id, date: u.date } })
            continue
        }
        if (!RESTORE_KINDS.includes(it.kind as RestoreKind)) return null
        if (!Array.isArray(it.docs)) return null
        for (const d of it.docs) {
            if (!isObject(d) || typeof d._id !== 'string' || !ID.test(d._id)) return null
        }
        total += it.docs.length
        if (total > MAX_RESTORE_DOCS) return null
        items.push({ kind: it.kind as RestoreKind, docs: it.docs as Record<string, unknown>[] })
    }
    return items
}

/**
 * Ready one deleted document for re-insertion: owned by the caller whatever the
 * payload says, without Mongoose's version key, and with any state that the
 * delete itself undid outside the database cleared.
 */
export function prepareDoc(
    kind: RestoreKind,
    doc: Record<string, unknown>,
    userId: string
): Record<string, unknown> {
    const { __v: _v, ...rest } = doc
    void _v
    const out: Record<string, unknown> = { ...rest, user: userId }
    // Deleting a planned session takes its placement off the Garmin calendar,
    // so the restored entry is no longer on the watch: it can be sent again.
    if (kind === 'fitnessPlanEntry') out.garmin = null
    return out
}
