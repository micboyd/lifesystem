import { Response } from 'express'
import { AuthRequest } from '../middleware/auth'
import { readBulkIds } from '../lib/bulkIds'
import WeightLog, { BODY_FAT_METHODS, ISO_DATE_PATTERN, MEASUREMENT_FIELDS } from '../models/WeightLog'
import ProgressPhoto from '../models/ProgressPhoto'
import { cloudinaryConfig, destroyImage } from '../lib/cloudinary'

function isDate(v: unknown): v is string {
    return typeof v === 'string' && ISO_DATE_PATTERN.test(v)
}

/** Coerce to a positive number, or undefined when absent/blank/invalid. */
function toMeasure(raw: unknown): number | undefined {
    if (raw === undefined || raw === null || raw === '') return undefined
    const n = typeof raw === 'number' ? raw : Number(raw)
    return Number.isFinite(n) && n > 0 ? n : undefined
}

/** Coerce to a percentage in (0, 100], or undefined when absent/blank/invalid. */
function toPercent(raw: unknown): number | undefined {
    const n = toMeasure(raw)
    return n !== undefined && n <= 100 ? n : undefined
}

/**
 * GET /api/weight-logs?since=YYYY-MM-DD
 * List weigh-ins oldest-first, so the trend can be folded over them in order.
 * `since` is optional; without it the whole history comes back.
 */
export async function listWeightLogs(req: AuthRequest, res: Response) {
    const { since } = req.query
    const filter: Record<string, unknown> = { user: req.userId }
    if (isDate(since)) filter.date = { $gte: since }

    const logs = await WeightLog.find(filter).sort({ date: 1 })
    res.json({ message: 'OK', data: logs })
}

/**
 * POST /api/weight-logs — record a weigh-in, upserting on the date. A second
 * reading for a day replaces the first: daily weight is noisy enough that
 * re-weighing is a correction, not an extra observation.
 */
/**
 * The $set / $unset for one complete reading, or an error message. Shared by
 * the upsert and the edit, so both clear the same blank fields the same way.
 */
function readingUpdate(
    body: Record<string, unknown>
): { set: Record<string, unknown>; unset: Record<string, 1> } | string {
    const { weight, waist, bodyFat, bodyFatMethod, notes } = body
    const kg = toMeasure(weight)
    if (kg === undefined) return 'weight must be a positive number'

    const fat = toPercent(bodyFat)
    const note = typeof notes === 'string' ? notes.trim() : ''

    // The optional fields are unset rather than left behind when sent blank, so
    // re-saving a day with an emptied field actually clears it.
    const set: Record<string, unknown> = { weight: kg }
    const unset: Record<string, 1> = {}

    // Every circumference is handled the same way, driven off the model's own
    // list — so adding one there can't leave the write path silently dropping it.
    for (const field of MEASUREMENT_FIELDS) {
        const cm = toMeasure(field === 'waist' ? waist : body[field])
        if (cm !== undefined) set[field] = cm
        else unset[field] = 1
    }

    if (fat !== undefined) set.bodyFat = fat
    else unset.bodyFat = 1
    // A method only means something next to a body-fat figure.
    const method = typeof bodyFatMethod === 'string' && (BODY_FAT_METHODS as readonly string[]).includes(bodyFatMethod) ? bodyFatMethod : undefined
    if (fat !== undefined && method) set.bodyFatMethod = method
    else unset.bodyFatMethod = 1
    if (note) set.notes = note
    else unset.notes = 1
    return { set, unset }
}

export async function upsertWeightLog(req: AuthRequest, res: Response) {
    const { date } = req.body
    if (!isDate(date)) {
        res.status(400).json({ message: 'date must be YYYY-MM-DD' })
        return
    }
    const update = readingUpdate(req.body)
    if (typeof update === 'string') {
        res.status(400).json({ message: update })
        return
    }
    const { set, unset } = update

    const log = await WeightLog.findOneAndUpdate(
        { user: req.userId, date },
        { $set: set, $unset: unset },
        { new: true, upsert: true, setDefaultsOnInsert: true }
    )

    res.status(201).json({ message: 'Saved', data: log })
}

/**
 * PUT /api/weight-logs/:id — correct one weigh-in, its date included. Its
 * progress photos are keyed on the date, so they move with it. A date that
 * already has its own weigh-in is refused rather than merged.
 */
export async function updateWeightLog(req: AuthRequest, res: Response) {
    const log = await WeightLog.findOne({ _id: req.params.id, user: req.userId })
    if (!log) {
        res.status(404).json({ message: 'Entry not found' })
        return
    }
    const { date } = req.body
    if (!isDate(date)) {
        res.status(400).json({ message: 'date must be YYYY-MM-DD' })
        return
    }
    const update = readingUpdate(req.body)
    if (typeof update === 'string') {
        res.status(400).json({ message: update })
        return
    }
    const from = log.date
    if (date !== from) {
        const taken = await WeightLog.exists({ user: req.userId, date, _id: { $ne: log._id } })
        if (taken) {
            res.status(409).json({ message: 'There’s already a weigh-in on that day' })
            return
        }
    }
    const saved = await WeightLog.findOneAndUpdate(
        { _id: log._id },
        { $set: { ...update.set, date }, $unset: update.unset },
        { new: true }
    )
    if (date !== from) {
        await ProgressPhoto.updateMany(
            { user: req.userId, kind: 'progress', date: from },
            { $set: { date } }
        )
    }
    res.json({ message: 'Saved', data: saved })
}

/**
 * A weigh-in's photos are the progress photos taken on its day: deleting the
 * weigh-in deletes them, the images in Cloudinary included. An image Cloudinary
 * won't delete is left there rather than keeping the record alive.
 */
/** How many progress photos each of these days has. */
export async function photoCountsOn(userId: string | undefined, dates: string[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>()
    if (!dates.length) return counts
    const photos = await ProgressPhoto.find({ user: userId, kind: 'progress', date: { $in: dates } }).select('date').lean()
    for (const p of photos) counts.set(p.date, (counts.get(p.date) ?? 0) + 1)
    return counts
}

async function deletePhotosOn(userId: string | undefined, dates: string[]): Promise<number> {
    if (!dates.length) return 0
    const photos = await ProgressPhoto.find({ user: userId, kind: 'progress', date: { $in: dates } })
    if (!photos.length) return 0
    const cfg = cloudinaryConfig()
    if (cfg) {
        await Promise.allSettled(photos.map((p) => destroyImage(cfg, p.publicId)))
    }
    await ProgressPhoto.deleteMany({ _id: { $in: photos.map((p) => p._id) } })
    return photos.length
}

/** DELETE /api/weight-logs/:id — remove a weigh-in and its photos. */
export async function deleteWeightLog(req: AuthRequest, res: Response) {
    const log = await WeightLog.findOneAndDelete({ _id: req.params.id, user: req.userId })
    if (!log) {
        res.status(404).json({ message: 'Entry not found' })
        return
    }
    const photos = await deletePhotosOn(req.userId, [log.date])
    res.json({ message: 'Deleted', data: { ...log.toObject(), photosDeleted: photos } })
}

/** POST /api/weight-logs/bulk-delete — remove several weigh-ins. */
export async function bulkDeleteWeightLogs(req: AuthRequest, res: Response) {
    const ids = readBulkIds(req.body)
    if (!ids) {
        res.status(400).json({ message: 'Send the ids to delete' })
        return
    }
    const doomed = await WeightLog.find({ user: req.userId, _id: { $in: ids } }, { date: 1 })
    const { deletedCount } = await WeightLog.deleteMany({ user: req.userId, _id: { $in: ids } })
    const photos = await deletePhotosOn(
        req.userId,
        doomed.map((l) => l.date)
    )
    res.json({ message: 'Deleted', data: { deleted: deletedCount ?? 0, photosDeleted: photos } })
}
