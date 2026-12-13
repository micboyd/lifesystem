import { Types } from 'mongoose'

/** Most items one bulk delete takes — a whole library page and then some. */
export const MAX_BULK_IDS = 1000

/**
 * The ids a library's bulk delete (`POST /…/bulk-delete`, body `{ ids }`) was
 * sent: valid ObjectIds only, each once. Null when the body isn't a list or
 * holds nothing usable, so the handler can answer 400.
 */
export function readBulkIds(body: unknown): Types.ObjectId[] | null {
    const raw = (body as { ids?: unknown } | null)?.ids
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_BULK_IDS) return null
    const seen = new Set<string>()
    const out: Types.ObjectId[] = []
    for (const id of raw) {
        if (typeof id !== 'string' || !Types.ObjectId.isValid(id) || seen.has(id)) continue
        seen.add(id)
        out.push(new Types.ObjectId(id))
    }
    return out.length ? out : null
}
