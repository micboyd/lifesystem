import { readDayRole, readLevel, toDayRole, toLevel } from '../lib/workoutLevel'
import { Response } from 'express'
import { AuthRequest } from '../middleware/auth'
import { readBulkIds } from '../lib/bulkIds'
import ConditioningSession, {
    CONDITIONING_CATEGORIES,
    ConditioningCategory,
} from '../models/ConditioningSession'
import { unlinkSessionLogs } from '../lib/unlinkSessionLogs'
import { newBatchId, makeLastImportHandler, makeUndoImportHandler } from '../lib/importBatch'
import { nameKey, extractList, extractOverwrite } from '../lib/importReconcile'
import { parsePlacements, placeOnPlan, PlanEntrySpec } from '../lib/planPlacement'
import { toSessionParts } from '../lib/sessionParts'
import { mapPhases, readPhased, sentPhases } from '../lib/phases'
import { missingWindows } from '../lib/timeWindow'
import { readHelpers } from '../lib/helpers'
import { readWatchSteps } from '../lib/watchSteps'
import { readGroup } from './conditioningGroupController'
import ConditioningGroup from '../models/ConditioningGroup'

/** The warm-up, main and cool-down parts of a request body or imported item. */
export function toPhasedParts(doc: Record<string, unknown>) {
    return mapPhases(readPhased(doc, 'parts'), toSessionParts)
}

/** GET /api/conditioning/import/last — summarise the most recent import batch. */
export const lastImport = makeLastImportHandler(ConditioningSession)
/** DELETE /api/conditioning/import/last — revert the most recent import batch. */
export const undoImport = makeUndoImportHandler(ConditioningSession)

/** Coerce a request value to a non-negative number, or a fallback if invalid. */
export function toAmount(raw: unknown, fallback = 0): number {
    const n =
        typeof raw === 'number'
            ? raw
            : typeof raw === 'string' && raw.trim() !== ''
              ? Number(raw)
              : NaN
    return Number.isFinite(n) && n >= 0 ? n : fallback
}

/** Keep the category if recognised, else fall back to the first option. */
export function toCategory(raw: unknown): ConditioningCategory {
    return CONDITIONING_CATEGORIES.includes(raw as ConditioningCategory)
        ? (raw as ConditioningCategory)
        : CONDITIONING_CATEGORIES[0]
}

/** GET /api/conditioning — list the user's sessions in library order. */
export async function listSessions(req: AuthRequest, res: Response) {
    const sessions = await ConditioningSession.find({ user: req.userId }).sort({
        order: 1,
        createdAt: 1,
    })
    res.json({ message: 'OK', data: sessions })
}

/** POST /api/conditioning — create a session, appended to the end of the library. */
export async function createSession(req: AuthRequest, res: Response) {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : ''
    if (!name) {
        res.status(400).json({ message: 'name is required' })
        return
    }

    const last = await ConditioningSession.findOne({ user: req.userId }).sort({ order: -1 })
    const order = last ? last.order + 1 : 0

    const session = await ConditioningSession.create({
        user: req.userId,
        name,
        duration: toAmount(req.body.duration),
        category: toCategory(req.body.category),
        group: (await readGroup(req.userId, req.body.group)) ?? null,
        level: toLevel(req.body.level) ?? null,
        ...(toDayRole(req.body.dayRole) ? { dayRole: toDayRole(req.body.dayRole) } : {}),
        purpose:
            typeof req.body.purpose === 'string' ? req.body.purpose.trim() || undefined : undefined,
        ...toPhasedParts(req.body),
        howToUse:
            typeof req.body.howToUse === 'string'
                ? req.body.howToUse.trim() || undefined
                : undefined,
        helpers: readHelpers(req.body ?? {}),
        order,
    })
    res.status(201).json({ message: 'Created', data: session })
}

/** PUT /api/conditioning/:id — update fields and/or reorder. */
export async function updateSession(req: AuthRequest, res: Response) {
    const b = req.body
    const fields: Record<string, unknown> = {}
    const unset: Record<string, 1> = {}
    if (typeof b.name === 'string' && b.name.trim()) fields.name = b.name.trim()
    if (b.duration !== undefined) fields.duration = toAmount(b.duration)
    if (b.category !== undefined) fields.category = toCategory(b.category)
    if (b.group !== undefined) {
        const group = await readGroup(req.userId, b.group)
        if (group !== undefined) fields.group = group
    }
    // Emptied text is removed: setting it to undefined would leave the old text.
    for (const key of ['purpose', 'howToUse'] as const) {
        if (typeof b[key] !== 'string') continue
        const text = b[key].trim()
        if (text) fields[key] = text
        else unset[key] = 1
    }
    if (toLevel(b.level) !== undefined) fields.level = toLevel(b.level)
    if (toDayRole(b.dayRole) !== undefined) fields.dayRole = toDayRole(b.dayRole)
    const phases = sentPhases(b, 'parts')
    if (phases.length) {
        const parts = toPhasedParts(b)
        for (const p of phases) fields[p] = parts[p]
        // Watch steps written for the old sections would send the old session.
        unset.watchSteps = 1
    }
    if (b.helpers !== undefined) fields.helpers = readHelpers(b)
    if (typeof b.order === 'number') fields.order = b.order

    const session = await ConditioningSession.findOneAndUpdate(
        { _id: req.params.id, user: req.userId },
        { $set: fields, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
        { new: true }
    )
    if (!session) {
        res.status(404).json({ message: 'Session not found' })
        return
    }
    res.json({ message: 'Saved', data: session })
}

/**
 * POST /api/conditioning/import — bulk-create sessions from a pasted JSON document.
 *
 * Accepts either a bare array of session objects or an object with a `sessions`
 * array. Validation is all-or-nothing: if any item is malformed the whole import
 * is rejected with a per-item reason.
 */
export async function importSessions(req: AuthRequest, res: Response) {
    const body = req.body as unknown
    const rawList = extractList(body, 'sessions')
    const overwrite = extractOverwrite(body)

    if (!rawList) {
        res.status(400).json({
            message: 'Expected a JSON array of sessions, or an object with a "sessions" array.',
        })
        return
    }
    if (rawList.length === 0) {
        res.status(400).json({ message: 'No sessions found to import.' })
        return
    }

    // A session may name one of the user's categories ("group": "Rugby").
    const groupIds = new Map(
        (await ConditioningGroup.find({ user: req.userId })).map((g) => [nameKey(g.name), g._id])
    )

    const errors: string[] = []
    // Placements run parallel to `normalised` by index, so we can pin each item
    // onto the planner once we know the id it resolved to.
    const placements = rawList.map(() => [] as ReturnType<typeof parsePlacements>)
    const normalised = rawList.map((raw_item, i) => {
        if (!raw_item || typeof raw_item !== 'object') {
            errors.push(`Session ${i + 1}: must be an object`)
            return null
        }
        const item = raw_item as Record<string, unknown>
        const name = typeof item.name === 'string' ? item.name.trim() : ''
        if (!name) {
            errors.push(`Session ${i + 1}: "name" is required`)
            return null
        }
        // Every part has to say when it happens — the session runs to the clock.
        const untimed = missingWindows(readPhased(item, 'parts'), `Session "${name}"`)
        if (untimed.length) {
            errors.push(...untimed)
            return null
        }
        placements[i] = parsePlacements(item.plan, `Session ${i + 1}`, errors)
        const watch = readWatchSteps(item, `Session "${name}"`)
        if (watch.errors.length) {
            errors.push(...watch.errors)
            return null
        }
        return {
            user: req.userId,
            name,
            duration: toAmount(item.duration),
            category: toCategory(item.category),
            ...(typeof item.group === 'string' && groupIds.has(nameKey(item.group))
                ? { group: groupIds.get(nameKey(item.group)) }
                : {}),
            purpose:
                typeof item.purpose === 'string' ? item.purpose.trim() || undefined : undefined,
            ...readLevel(item),
            ...readDayRole(item),
            ...toPhasedParts(item),
            howToUse:
                typeof item.howToUse === 'string' ? item.howToUse.trim() || undefined : undefined,
            helpers: readHelpers(item),
            ...watch.value,
        }
    })

    if (errors.length) {
        res.status(400).json({ message: `Import failed. ${errors.join('; ')}` })
        return
    }

    const last = await ConditioningSession.findOne({ user: req.userId }).sort({ order: -1 })
    let order = last ? last.order + 1 : 0
    const importBatch = newBatchId()

    // Overwrite chosen name-clashes in place (keeps _id, so the planner reflects
    // the change wherever the session is scheduled); insert the rest as a batch.
    // Track the id each item resolved to so its placements target the right doc.
    const resolvedIds: (string | null)[] = normalised.map(() => null)
    const toInsert: { index: number; doc: Record<string, unknown> }[] = []
    let updated = 0
    for (let i = 0; i < normalised.length; i++) {
        const d = normalised[i]!
        const targetId = overwrite.get(nameKey(d.name))
        if (targetId) {
            const r = await ConditioningSession.updateOne(
                { _id: targetId, user: req.userId },
                { $set: d }
            )
            if (r.matchedCount) {
                updated++
                resolvedIds[i] = String(targetId)
                continue
            }
        }
        toInsert.push({ index: i, doc: { ...d, order: order++, importBatch } })
    }

    const created = await ConditioningSession.insertMany(toInsert.map((t) => t.doc))
    created.forEach((doc, k) => {
        resolvedIds[toInsert[k].index] = String(doc._id)
    })

    // Schedule any item that carried a `plan`, now that we know its id.
    const specs: PlanEntrySpec[] = []
    for (let i = 0; i < placements.length; i++) {
        const id = resolvedIds[i]
        if (!id) continue
        for (const { date, part } of placements[i]) specs.push({ itemId: id, date, part })
    }
    const placed = await placeOnPlan(req.userId!, 'conditioning', specs)

    res.status(201).json({
        message: `Imported ${created.length} session(s), updated ${updated}, scheduled ${placed}`,
        data: created,
        updated,
        placed,
    })
}

/** DELETE /api/conditioning/:id — remove a session. */
export async function deleteSession(req: AuthRequest, res: Response) {
    const session = await ConditioningSession.findOneAndDelete({
        _id: req.params.id,
        user: req.userId,
    })
    if (!session) {
        res.status(404).json({ message: 'Session not found' })
        return
    }
    await unlinkSessionLogs(req.userId, [String(session._id)])
    res.json({ message: 'Deleted', data: session })
}

/** POST /api/conditioning/bulk-delete — remove several; their logs are unlinked, not lost. */
export async function bulkDeleteSessions(req: AuthRequest, res: Response) {
    const ids = readBulkIds(req.body)
    if (!ids) {
        res.status(400).json({ message: 'Send the ids to delete' })
        return
    }
    const { deletedCount } = await ConditioningSession.deleteMany({ user: req.userId, _id: { $in: ids } })
    await unlinkSessionLogs(req.userId, ids)
    res.json({ message: 'Deleted', data: { deleted: deletedCount ?? 0 } })
}
