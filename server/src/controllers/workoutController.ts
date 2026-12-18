import { readLevel, toLevel, type WorkoutLevel } from '../lib/workoutLevel'
import { Response } from 'express'
import { Types } from 'mongoose'
import { AuthRequest } from '../middleware/auth'
import { readBulkIds } from '../lib/bulkIds'
import Workout, { IWorkoutExercise } from '../models/Workout'
import Exercise from '../models/Exercise'
import { newBatchId, makeLastImportHandler, makeUndoImportHandler } from '../lib/importBatch'
import { nameKey, extractOverwrite } from '../lib/importReconcile'
import { readWindow } from '../lib/timeWindow'
import { readVideoUrl } from '../lib/videoUrl'
import { readSteps } from '../lib/steps'
import { readBringList } from '../lib/bringList'
import { applyExerciseVideos } from '../lib/exerciseVideos'
import {
    SESSION_PHASES,
    flattenPhases,
    mapPhases,
    mapPhasesAsync,
    readPhased,
    sentPhases,
    type Phased,
} from '../lib/phases'

/** GET /api/workouts/import/last — summarise the most recent import batch. */
export const lastImport = makeLastImportHandler(Workout)
/** DELETE /api/workouts/import/last — revert the most recent import batch. */
export const undoImport = makeUndoImportHandler(Workout)

/** Coerce an optional sets value to a non-negative integer, else undefined. */
function toSets(raw: unknown): number | undefined {
    if (raw === undefined || raw === null || raw === '') return undefined
    const n = typeof raw === 'number' ? raw : Number(raw)
    if (!Number.isFinite(n) || n < 0) return undefined
    return Math.round(n)
}

/** Coerce an optional reps value to a trimmed non-empty string, else undefined. */
function toReps(raw: unknown): string | undefined {
    if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw)
    if (typeof raw !== 'string') return undefined
    const t = raw.trim()
    return t === '' ? undefined : t
}

/**
 * Normalise a request value into a de-duplicated list of workout exercises that
 * actually belong to the user. Each entry may be a bare exercise id (string) or
 * an object `{ exercise, sets?, reps?, rest?, notes? }`. Unknown or malformed ids
 * are dropped so a workout never references an exercise the user can't see;
 * submitted order is preserved and an exercise appears at most once per phase.
 */
async function toWorkoutExercises(raw: unknown, userId: unknown): Promise<IWorkoutExercise[]> {
    if (!Array.isArray(raw)) return []
    const entries: { id: string; line: Omit<IWorkoutExercise, 'exercise'> }[] = []
    const seen = new Set<string>()
    for (const item of raw) {
        let id: string | undefined
        let line: Omit<IWorkoutExercise, 'exercise'> = {}
        if (typeof item === 'string') {
            id = item
        } else if (item && typeof item === 'object') {
            const o = item as Record<string, unknown>
            if (typeof o.exercise === 'string') id = o.exercise
            line = {
                sets: toSets(o.sets),
                reps: toReps(o.reps),
                rest: toReps(o.rest),
                notes: toReps(o.notes),
                ...readWindow(o),
                ...readSteps(o),
            }
        }
        if (!id || !Types.ObjectId.isValid(id) || seen.has(id)) continue
        seen.add(id)
        entries.push({ id, line })
    }
    if (entries.length === 0) return []

    // Keep only ids the user owns, preserving the submitted order.
    const owned = await Exercise.find({
        _id: { $in: entries.map((e) => e.id) },
        user: userId,
    }).select('_id')
    const ownedSet = new Set(owned.map((e) => String(e._id)))
    return entries
        .filter((e) => ownedSet.has(e.id))
        .map((e) => ({ exercise: new Types.ObjectId(e.id), ...e.line }))
}

/** The warm-up, main and cool-down exercise lines of a request body. */
function toPhasedExercises(body: Record<string, unknown>, userId: unknown) {
    return mapPhasesAsync(readPhased(body ?? {}, 'exercises'), (list) =>
        toWorkoutExercises(list, userId)
    )
}

/** Workouts returned per page by the paginated list endpoint. */
const PAGE_SIZE = 20

/** Escape a user-supplied search term so it's matched literally by $regex. */
function escapeRegExp(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * GET /api/workouts — list the user's workouts in library order.
 *
 * Paginated by default (20 per page): `?page=2`. A `?search=` term matches the
 * workout's name or description, or the name of any exercise it contains — the
 * same three fields the library grid used to filter on client-side. Pass
 * `?all=1` to get the whole library in one go (the planner, the export centre
 * and the workout log all need every workout). The response carries `page`,
 * `pages` and `total` alongside `data`.
 *
 * `?sort=` orders it: `recent` (newest first), `oldest`, `updated` (last
 * edited first) or `name`; anything else is library order. `?new=1` keeps only
 * workouts added in the last week, and `newCount` says how many of the matches
 * that is, so the library can offer the filter.
 */
export async function listWorkouts(req: AuthRequest, res: Response) {
    const query: Record<string, unknown> = { user: req.userId }

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : ''
    if (search) {
        const rx = { $regex: escapeRegExp(search), $options: 'i' }
        // Workouts don't store exercise names, so resolve the matching library
        // exercises first and match their ids against the workout's lines.
        const matched = await Exercise.find({ user: req.userId, name: rx }).select('_id')
        query.$or = [
            { name: rx },
            { description: rx },
            ...(matched.length
                ? SESSION_PHASES.map((p) => ({
                      [`${p}.exercise`]: { $in: matched.map((e) => e._id) },
                  }))
                : []),
        ]
    }

    const SORTS: Record<string, Record<string, 1 | -1>> = {
        recent: { createdAt: -1 },
        oldest: { createdAt: 1 },
        updated: { updatedAt: -1 },
        name: { name: 1 },
    }
    const sort = { ...(SORTS[String(req.query.sort)] ?? { order: 1 }), _id: 1 as const }

    if (req.query.all) {
        const workouts = await Workout.find(query).sort(sort)
        res.json({ message: 'OK', data: workouts, page: 1, pages: 1, total: workouts.length })
        return
    }

    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
    const newCount = await Workout.countDocuments({ ...query, createdAt: { $gte: weekAgo } })
    if (req.query.new) query.createdAt = { $gte: weekAgo }

    const page = Math.max(1, Math.floor(Number(req.query.page)) || 1)
    const total = await Workout.countDocuments(query)
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
    const workouts = await Workout.find(query)
        .sort(sort)
        .skip((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)

    res.json({ message: 'OK', data: workouts, page, pages, total, newCount })
}

/** POST /api/workouts — create a workout, appended to the end of the library. */
export async function createWorkout(req: AuthRequest, res: Response) {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : ''
    if (!name) {
        res.status(400).json({ message: 'name is required' })
        return
    }

    const last = await Workout.findOne({ user: req.userId }).sort({ order: -1 })
    const order = last ? last.order + 1 : 0

    const workout = await Workout.create({
        user: req.userId,
        name,
        description: typeof req.body.description === 'string' ? req.body.description.trim() : '',
        duration: toSets(req.body.duration) ?? 0,
        showInPlanner: req.body.showInPlanner === true,
        level: toLevel(req.body.level) ?? null,
        bring: readBringList(req.body ?? {}),
        ...(await toPhasedExercises(req.body, req.userId)),
        order,
    })
    res.status(201).json({ message: 'Created', data: workout })
}

/** PUT /api/workouts/:id — update fields and/or reorder. */
export async function updateWorkout(req: AuthRequest, res: Response) {
    const b = req.body
    const fields: Record<string, unknown> = {}
    if (typeof b.name === 'string' && b.name.trim()) fields.name = b.name.trim()
    if (typeof b.description === 'string') fields.description = b.description.trim()
    if (b.duration !== undefined) fields.duration = toSets(b.duration) ?? 0
    if (typeof b.showInPlanner === 'boolean') fields.showInPlanner = b.showInPlanner
    if (toLevel(b.level) !== undefined) fields.level = toLevel(b.level)
    if (b.bring !== undefined) fields.bring = readBringList(b)
    const phases = sentPhases(b, 'exercises')
    if (phases.length) {
        const lines = await toPhasedExercises(b, req.userId)
        for (const p of phases) fields[p] = lines[p]
    }
    if (typeof b.order === 'number') fields.order = b.order

    const workout = await Workout.findOneAndUpdate(
        { _id: req.params.id, user: req.userId },
        { $set: fields },
        { new: true }
    )
    if (!workout) {
        res.status(404).json({ message: 'Workout not found' })
        return
    }
    res.json({ message: 'Saved', data: workout })
}

// ─── Import: shared normalisation ───────────────────────────────────────────────

/** One exercise line from an import, before its name is resolved to a library id. */
export interface NormExercise {
    name: string
    sets?: number
    reps?: string
    rest?: string
    notes?: string
    startMin?: number
    endMin?: number
    steps?: string[]
    /** A demo video for the exercise, attached to it in the library. */
    videoUrl?: string
}

/** A workout as accepted by the importer, before exercises are resolved to ids. */
export interface NormWorkout {
    name: string
    description: string
    duration: number
    showInPlanner: boolean
    /** Absent when the file gives none, so an overwrite keeps the current level. */
    level?: WorkoutLevel | null
    bring: string[]
    /** Exercise lines per phase in first-seen order, de-duplicated by name within a phase. */
    phases: Phased<NormExercise>
}

/**
 * Canonical key for matching an exercise name: trimmed, lower-cased and with
 * runs of whitespace collapsed, so "Barbell  Bench Press" and "barbell bench
 * press" resolve to the same library exercise.
 */
export function normKey(s: string): string {
    return s.trim().toLowerCase().replace(/\s+/g, ' ')
}

/** Pull the workout array out of either a bare array or a `{ workouts: [...] }` object. */
function toWorkoutList(body: unknown): unknown[] | null {
    if (Array.isArray(body)) return body
    if (
        body &&
        typeof body === 'object' &&
        Array.isArray((body as Record<string, unknown>).workouts)
    ) {
        return (body as Record<string, unknown>).workouts as unknown[]
    }
    return null
}

/**
 * One phase's exercise lines, de-duplicated by name and keeping the first-seen
 * casing and its sets/reps. Each entry may be a bare name string or an object
 * `{ name, sets?, reps?, rest?, notes? }`.
 */
function toNormLines(list: unknown[]): NormExercise[] {
    const out: NormExercise[] = []
    const seen = new Set<string>()
    for (const ex of list) {
        let exName = ''
        let line: Omit<NormExercise, 'name'> = {}
        if (typeof ex === 'string') {
            exName = ex.trim()
        } else if (ex && typeof ex === 'object') {
            const o = ex as Record<string, unknown>
            if (typeof o.name === 'string') exName = o.name.trim()
            line = {
                sets: toSets(o.sets),
                reps: toReps(o.reps),
                rest: toReps(o.rest),
                notes: toReps(o.notes),
                ...readWindow(o),
                ...readSteps(o),
                videoUrl: readVideoUrl(o),
            }
        }
        if (!exName) continue
        const key = normKey(exName)
        if (seen.has(key)) continue
        seen.add(key)
        out.push({ name: exName, ...line })
    }
    return out
}

/**
 * Validate and normalise a raw workout list. Returns the normalised workouts, or
 * a list of human-readable errors when validation fails (all-or-nothing).
 */
export function normaliseWorkouts(rawList: unknown[]): { items: NormWorkout[]; errors: string[] } {
    const errors: string[] = []
    const items: NormWorkout[] = []

    rawList.forEach((raw_item, i) => {
        if (!raw_item || typeof raw_item !== 'object') {
            errors.push(`Workout ${i + 1}: must be an object`)
            return
        }
        const item = raw_item as Record<string, unknown>
        const name = typeof item.name === 'string' ? item.name.trim() : ''
        if (!name) {
            errors.push(`Workout ${i + 1}: "name" is required`)
            return
        }
        const raw = readPhased(item, 'exercises')
        const phases = mapPhases(raw, toNormLines)
        items.push({
            name,
            description: typeof item.description === 'string' ? item.description.trim() : '',
            duration: toSets(item.duration) ?? 0,
            showInPlanner: item.showInPlanner === true,
            ...readLevel(item),
            bring: readBringList(item),
            phases,
        })
    })

    return { items, errors }
}

/** Every distinct exercise name across all workouts, in first-seen order. */
function distinctExerciseNames(items: NormWorkout[]): { key: string; name: string }[] {
    const seen = new Map<string, string>() // key → first-seen display name
    for (const it of items) {
        for (const { item: ex } of flattenPhases(it.phases)) {
            const key = normKey(ex.name)
            if (!seen.has(key)) seen.set(key, ex.name.trim())
        }
    }
    return [...seen.entries()].map(([key, name]) => ({ key, name }))
}

// ─── Import: fuzzy suggestions ──────────────────────────────────────────────────

/** Classic Levenshtein edit distance between two short strings. */
function levenshtein(a: string, b: string): number {
    if (a === b) return 0
    if (!a.length) return b.length
    if (!b.length) return a.length
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
    for (let i = 1; i <= a.length; i++) {
        const curr = [i]
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1
            curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost)
        }
        prev = curr
    }
    return prev[b.length]
}

interface ExRef {
    id: string
    name: string
    key: string
}

/**
 * Up to three existing exercises that plausibly mean the same thing as `key`,
 * for names with no exact match. Substring containment ranks first (e.g. "bench
 * press" ⊂ "barbell bench press"), then a modest edit distance scaled to length.
 */
function suggestExercises(key: string, existing: ExRef[]): { id: string; name: string }[] {
    const scored: { id: string; name: string; score: number }[] = []
    for (const e of existing) {
        if (e.key === key) continue // exact matches aren't suggestions
        const contains = e.key.includes(key) || key.includes(e.key)
        const dist = levenshtein(key, e.key)
        const threshold = Math.max(2, Math.floor(Math.max(key.length, e.key.length) * 0.34))
        if (contains) {
            scored.push({
                id: e.id,
                name: e.name,
                score: -1000 + Math.abs(e.key.length - key.length),
            })
        } else if (dist <= threshold) {
            scored.push({ id: e.id, name: e.name, score: dist })
        }
    }
    return scored
        .sort((a, b) => a.score - b.score)
        .slice(0, 3)
        .map(({ id, name }) => ({ id, name }))
}

async function loadExerciseRefs(userId: unknown): Promise<ExRef[]> {
    const existing = await Exercise.find({ user: userId }).select('_id name').sort({ name: 1 })
    return existing.map((e) => ({ id: String(e._id), name: e.name, key: normKey(e.name) }))
}

// ─── Import: preview (dry run) ──────────────────────────────────────────────────

/**
 * POST /api/workouts/import/preview — classify a pasted workout import without
 * writing anything. For every distinct exercise name it reports whether the name
 * already matches a library exercise, has close-but-not-exact suggestions, or is
 * brand new. The client uses this to let the user reconcile before committing.
 */
export async function previewImportWorkouts(req: AuthRequest, res: Response) {
    const rawList = toWorkoutList(req.body)
    if (!rawList) {
        res.status(400).json({
            message: 'Expected a JSON array of workouts, or an object with a "workouts" array.',
        })
        return
    }
    if (rawList.length === 0) {
        res.status(400).json({ message: 'No workouts found to import.' })
        return
    }

    const { items, errors } = normaliseWorkouts(rawList)
    if (errors.length) {
        res.status(400).json({ message: `Import failed. ${errors.join('; ')}` })
        return
    }

    const existing = await loadExerciseRefs(req.userId)
    const byKey = new Map(existing.map((e) => [e.key, e]))

    const exercises = distinctExerciseNames(items).map(({ key, name }) => {
        const match = byKey.get(key)
        if (match) {
            return {
                key,
                name,
                status: 'matched' as const,
                match: { id: match.id, name: match.name },
            }
        }
        const suggestions = suggestExercises(key, existing)
        return {
            key,
            name,
            status: suggestions.length ? ('ambiguous' as const) : ('new' as const),
            suggestions,
        }
    })

    res.json({
        message: 'OK',
        data: {
            workouts: items.map((it) => ({
                name: it.name,
                exerciseCount: flattenPhases(it.phases).length,
            })),
            exercises,
            // The full library so the client can offer "link to any exercise" dropdowns.
            existing: existing.map(({ id, name }) => ({ id, name })),
        },
    })
}

// ─── Import: commit ─────────────────────────────────────────────────────────────

/**
 * Read a client-supplied resolution map from the request body. Keys are
 * normalised exercise names; values are exercise ids the user chose to link that
 * name to. Malformed entries are ignored (they fall back to match-or-create).
 */
function readLinks(body: unknown): Map<string, string> {
    const map = new Map<string, string>()
    if (body && typeof body === 'object') {
        const raw = (body as Record<string, unknown>).links
        if (raw && typeof raw === 'object') {
            for (const [key, id] of Object.entries(raw as Record<string, unknown>)) {
                if (typeof id === 'string' && Types.ObjectId.isValid(id)) map.set(normKey(key), id)
            }
        }
    }
    return map
}

/**
 * POST /api/workouts/import — bulk-create workouts from a pasted JSON document.
 *
 * Accepts either a bare array of workout objects or an object with a `workouts`
 * array (and, in the object form, an optional `links` map). Each workout's
 * `warmUp`, `main` and `coolDown` are lists of exercise *names* (a flat
 * `exercises` list is still read, each line going to the phase its `phase`
 * names, else main), resolved to library exercises in
 * this order: an explicit user link (from `links`) wins; otherwise an exact
 * name match; otherwise the exercise is created. Validation is all-or-nothing.
 */
export async function importWorkouts(req: AuthRequest, res: Response) {
    const rawList = toWorkoutList(req.body)
    if (!rawList) {
        res.status(400).json({
            message: 'Expected a JSON array of workouts, or an object with a "workouts" array.',
        })
        return
    }
    if (rawList.length === 0) {
        res.status(400).json({ message: 'No workouts found to import.' })
        return
    }

    const { items, errors } = normaliseWorkouts(rawList)
    if (errors.length) {
        res.status(400).json({ message: `Import failed. ${errors.join('; ')}` })
        return
    }

    // Only keep links that point at an exercise the user actually owns.
    const links = readLinks(req.body)
    let ownedLinks = new Map<string, string>()
    if (links.size > 0) {
        const linkedIds = [...new Set(links.values())]
        const owned = await Exercise.find({ _id: { $in: linkedIds }, user: req.userId }).select(
            '_id'
        )
        const ownedSet = new Set(owned.map((e) => String(e._id)))
        ownedLinks = new Map([...links].filter(([, id]) => ownedSet.has(id)))
    }

    // Resolve each distinct name to an exercise id: explicit link → exact match →
    // (deferred) create. Collect the names that still need creating.
    const existing = await loadExerciseRefs(req.userId)
    const byKey = new Map(existing.map((e) => [e.key, e]))
    const resolved = new Map<string, Types.ObjectId>()
    const toCreate = new Map<string, string>() // key → display name

    for (const { key, name } of distinctExerciseNames(items)) {
        const linked = ownedLinks.get(key)
        if (linked) {
            resolved.set(key, new Types.ObjectId(linked))
            continue
        }
        const match = byKey.get(key)
        if (match) {
            resolved.set(key, new Types.ObjectId(match.id))
            continue
        }
        if (!toCreate.has(key)) toCreate.set(key, name)
    }

    if (toCreate.size > 0) {
        const lastEx = await Exercise.findOne({ user: req.userId }).sort({ order: -1 })
        let exOrder = lastEx ? lastEx.order + 1 : 0
        const entries = [...toCreate.entries()]
        const exDocs = entries.map(([, nm]) => ({
            user: req.userId,
            name: nm,
            description: '',
            order: exOrder++,
        }))
        const createdEx = await Exercise.insertMany(exDocs)
        createdEx.forEach((e, i) => resolved.set(entries[i][0], e._id as Types.ObjectId))
    }

    const lastWk = await Workout.findOne({ user: req.userId }).sort({ order: -1 })
    let order = lastWk ? lastWk.order + 1 : 0
    // Stamp only the workouts with the batch id — undo removes the imported
    // workouts but leaves any exercises they auto-created in the library.
    const importBatch = newBatchId()
    const overwrite = extractOverwrite(req.body)

    // Demo videos on the lines go onto the library exercises they resolved to.
    await applyExerciseVideos(
        req.userId!,
        items.flatMap((it) =>
            flattenPhases(it.phases).flatMap(({ item }) => {
                const id = item.videoUrl ? resolved.get(normKey(item.name)) : undefined
                return id ? [{ id: String(id), url: item.videoUrl! }] : []
            })
        )
    )

    /** One phase's exercise lines, resolved to library exercise ids. */
    const resolveLines = (list: NormExercise[]) =>
        list
            .map(({ name: exName, videoUrl: _video, ...line }) => {
                const id = resolved.get(normKey(exName))
                return id ? { exercise: id, ...line } : null
            })
            .filter((e): e is IWorkoutExercise => e !== null)

    // Overwrite chosen name-clashes in place (keeps _id, so the planner reflects
    // the change wherever the workout is scheduled); insert the rest as a batch.
    const toInsert: Record<string, unknown>[] = []
    let updated = 0
    for (const it of items) {
        const content = {
            name: it.name,
            description: it.description,
            duration: it.duration,
            showInPlanner: it.showInPlanner,
            ...(it.level === undefined ? {} : { level: it.level }),
            bring: it.bring,
            ...mapPhases(it.phases, resolveLines),
        }
        const targetId = overwrite.get(nameKey(it.name))
        if (targetId) {
            const r = await Workout.updateOne(
                { _id: targetId, user: req.userId },
                { $set: content }
            )
            if (r.matchedCount) {
                updated++
                continue
            }
        }
        toInsert.push({ user: req.userId, ...content, order: order++, importBatch })
    }

    const created = await Workout.insertMany(toInsert)
    res.status(201).json({
        message: `Imported ${created.length} workout(s), updated ${updated}`,
        data: created,
        updated,
    })
}

/** DELETE /api/workouts/:id — remove a workout. */
export async function deleteWorkout(req: AuthRequest, res: Response) {
    const workout = await Workout.findOneAndDelete({ _id: req.params.id, user: req.userId })
    if (!workout) {
        res.status(404).json({ message: 'Workout not found' })
        return
    }
    res.json({ message: 'Deleted', data: workout })
}

/** POST /api/workouts/bulk-delete — remove several workouts. */
export async function bulkDeleteWorkouts(req: AuthRequest, res: Response) {
    const ids = readBulkIds(req.body)
    if (!ids) {
        res.status(400).json({ message: 'Send the ids to delete' })
        return
    }
    const { deletedCount } = await Workout.deleteMany({ user: req.userId, _id: { $in: ids } })
    res.json({ message: 'Deleted', data: { deleted: deletedCount ?? 0 } })
}
