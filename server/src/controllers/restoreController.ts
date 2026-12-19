import { Response } from 'express'
import type { Model } from 'mongoose'
import { AuthRequest } from '../middleware/auth'
import FitnessPlanEntry from '../models/FitnessPlanEntry'
import FitnessPlanNote from '../models/FitnessPlanNote'
import MealPlanEntry from '../models/MealPlanEntry'
import Event from '../models/Event'
import Timebox from '../models/Timebox'
import Todo from '../models/Todo'
import TotalRow from '../models/TotalRow'
import TotalValue from '../models/TotalValue'
import { parseRestoreItems, prepareDoc, type RestoreKind } from '../lib/restore'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const MODELS: Record<RestoreKind, Model<any>> = {
    fitnessPlanEntry: FitnessPlanEntry,
    fitnessPlanNote: FitnessPlanNote,
    mealPlanEntry: MealPlanEntry,
    event: Event,
    timebox: Timebox,
    todo: Todo,
    totalRow: TotalRow,
    totalValue: TotalValue,
}

/** Mongo's duplicate-key error: the document (or one in its unique slot) already exists. */
function isDuplicate(err: unknown): boolean {
    const e = err as { code?: number; writeErrors?: { code?: number }[] }
    if (e?.code === 11000) return true
    return !!e?.writeErrors?.length && e.writeErrors.every((w) => w.code === 11000)
}

/**
 * POST /api/restore — undo a delete.
 * Body { items: [{ kind, docs }] | [{ kind, unskip: { id, date } }] }.
 * Re-inserts each deleted document with its original `_id` (so links to it keep
 * working), or takes a skipped day back off a repeating series. A document that
 * already exists again — undo pressed twice, or a new flag in the same slot —
 * is left as it is. Items are applied in order, so a parent goes in before the
 * documents that point at it.
 */
export async function restoreDeleted(req: AuthRequest, res: Response) {
    const items = parseRestoreItems(req.body?.items)
    if (!items) {
        res.status(400).json({ message: 'items must be a list of deleted documents to restore' })
        return
    }
    const userId = req.userId!
    let restored = 0
    for (const item of items) {
        if ('unskip' in item) {
            const { id, date } = item.unskip
            const result =
                item.kind === 'event'
                    ? await Event.updateOne({ _id: id, user: userId }, { $pull: { exdates: date } })
                    : await Timebox.updateOne(
                          { _id: id, user: userId },
                          { $pull: { exceptions: date } }
                      )
            restored += result.modifiedCount
            continue
        }
        if (item.docs.length === 0) continue
        const docs = item.docs.map((d) => prepareDoc(item.kind, d, userId))
        try {
            const inserted = await MODELS[item.kind].insertMany(docs, { ordered: false })
            restored += inserted.length
        } catch (err) {
            if (!isDuplicate(err)) throw err
            const e = err as { insertedDocs?: unknown[]; result?: { insertedCount?: number } }
            restored += e.insertedDocs?.length ?? e.result?.insertedCount ?? 0
        }
    }
    res.json({ message: 'Restored', data: { restored } })
}
