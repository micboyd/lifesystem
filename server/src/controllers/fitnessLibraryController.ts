import { Response } from 'express'
import { Types } from 'mongoose'
import { AuthRequest } from '../middleware/auth'
import Exercise from '../models/Exercise'
import Workout, { IWorkoutExercise } from '../models/Workout'
import ConditioningSession from '../models/ConditioningSession'
import ConditioningGroup, {
    CONDITIONING_GROUP_COLORS,
    MAX_CONDITIONING_GROUPS,
    type ConditioningGroupColor,
} from '../models/ConditioningGroup'
import WorkoutLog from '../models/WorkoutLog'
import ConditioningLog from '../models/ConditioningLog'
import FitnessPlanEntry from '../models/FitnessPlanEntry'
import { normaliseWorkouts, normKey, type NormExercise } from './workoutController'
import { toAmount, toCategory, toPhasedParts } from './conditioningController'
import { readVideoUrl } from '../lib/videoUrl'
import { readDayRole, readLevel } from '../lib/workoutLevel'
import { readHelpers } from '../lib/helpers'
import { readWatchSteps } from '../lib/watchSteps'
import { SESSION_PHASES, mapPhases } from '../lib/phases'

/**
 * Back up and restore the whole training library — strength (exercises and
 * workouts), conditioning (categories and sessions), or both — as one JSON file.
 *
 * Items are matched by name (case-insensitive), never by id, so a file moves
 * between accounts and reads cleanly. A matched item is updated in place: its id
 * stays, so the planner, training plans and logs that point at it keep working.
 *
 * Nothing that has already happened is touched. Workout and conditioning logs
 * snapshot what was done, so they survive their library item going; a removed
 * item only loses future planner entries (after `today`), and the past ones stay.
 */

export const FORMAT = 'lifesystem-fitness-library'

type Scope = 'strength' | 'conditioning' | 'both'
type Mode = 'add' | 'merge' | 'replace'
type Kind = 'exercises' | 'workouts' | 'categories' | 'sessions'
const KINDS: Kind[] = ['exercises', 'workouts', 'categories', 'sessions']
const STRENGTH: Kind[] = ['exercises', 'workouts']
const CONDITIONING: Kind[] = ['categories', 'sessions']

/**
 * What an item in the file (or the library) is to the import:
 * new — in the file, not in the library;
 * changed / same — in both, with different / identical content;
 * missing — in the library, not the file (removed by "replace");
 * duplicate — a second library item with the same name (removed by "replace").
 */
type Status = 'new' | 'changed' | 'same' | 'missing' | 'duplicate'

interface Row {
    /** Stable handle the client sends back to leave a row out: the library id, or "new:<key>". */
    ref: string
    key: string
    name: string
    status: Status
    /** Set when the row can't be left out, saying why. */
    locked?: string
}

function readScope(raw: unknown): Scope {
    return raw === 'strength' || raw === 'conditioning' ? raw : 'both'
}
function readMode(raw: unknown): Mode {
    return raw === 'add' || raw === 'replace' ? raw : 'merge'
}
function kindsFor(scope: Scope): Kind[] {
    return scope === 'strength' ? STRENGTH : scope === 'conditioning' ? CONDITIONING : KINDS
}

// ─── Export shapes ──────────────────────────────────────────────────────────────

/**
 * Drop what carries no information — undefined, null, '', [] and ids — so the
 * file stays tidy and two copies of the same item compare equal.
 */
export function clean(v: unknown): unknown {
    if (Array.isArray(v)) return v.map(clean)
    if (v instanceof Types.ObjectId) return String(v)
    if (v instanceof Date) return v.toISOString()
    if (v && typeof v === 'object') {
        const out: Record<string, unknown> = {}
        for (const [k, val] of Object.entries(v)) {
            if (k === '_id' || k === '__v') continue
            if (val === undefined || val === null || val === '') continue
            if (Array.isArray(val) && val.length === 0) continue
            out[k] = clean(val)
        }
        return out
    }
    return v
}

/** Key-sorted JSON, so field order never makes two items look different. */
export function fingerprint(v: unknown): string {
    const sort = (x: unknown): unknown =>
        Array.isArray(x)
            ? x.map(sort)
            : x && typeof x === 'object'
              ? Object.fromEntries(
                    Object.keys(x)
                        .sort()
                        .map((k) => [k, sort((x as Record<string, unknown>)[k])])
                )
              : x
    return JSON.stringify(sort(clean(v)))
}

type Lean = Record<string, unknown> & { _id: Types.ObjectId; name: string }

function exportExercise(e: Lean) {
    return clean({
        name: e.name,
        description: e.description,
        muscleGroup: e.muscleGroup,
        equipment: e.equipment,
        videoUrl: e.videoUrl,
    })
}

/** A workout line with its exercise named rather than referenced by id. */
function exportLine(l: Omit<IWorkoutExercise, 'exercise'>, name: string) {
    return {
        name,
        sets: l.sets,
        reps: l.reps,
        rest: l.rest,
        notes: l.notes,
        startMin: l.startMin,
        endMin: l.endMin,
        steps: l.steps,
    }
}

function exportWorkout(w: Lean, exName: (id: string) => string | undefined) {
    const phases = mapPhases(
        {
            warmUp: (w.warmUp as IWorkoutExercise[]) ?? [],
            main: (w.main as IWorkoutExercise[]) ?? [],
            coolDown: (w.coolDown as IWorkoutExercise[]) ?? [],
        },
        (list) =>
            list.flatMap((l) => {
                const name = exName(String(l.exercise))
                return name ? [exportLine(l, name)] : []
            })
    )
    return clean({
        name: w.name,
        description: w.description,
        duration: w.duration,
        showInPlanner: w.showInPlanner,
        level: w.level,
        bring: w.bring,
        ...phases,
    })
}

function exportCategory(g: Lean) {
    return clean({ name: g.name, color: g.color })
}

function exportSession(s: Lean, groupName: (id: string) => string | undefined) {
    return clean({
        name: s.name,
        duration: s.duration,
        category: s.category,
        group: s.group ? groupName(String(s.group)) : undefined,
        level: s.level,
        dayRole: s.dayRole,
        purpose: s.purpose,
        howToUse: s.howToUse,
        helpers: s.helpers,
        warmUp: s.warmUp,
        main: s.main,
        coolDown: s.coolDown,
        watchSteps: s.watchSteps,
    })
}

/** The user's library, in library order. */
async function loadLibrary(userId: string) {
    const sort = { order: 1 as const, createdAt: 1 as const, _id: 1 as const }
    const [exercises, workouts, categories, sessions] = await Promise.all([
        Exercise.find({ user: userId }).sort(sort).lean<Lean[]>(),
        Workout.find({ user: userId }).sort(sort).lean<Lean[]>(),
        ConditioningGroup.find({ user: userId }).sort(sort).lean<Lean[]>(),
        ConditioningSession.find({ user: userId }).sort(sort).lean<Lean[]>(),
    ])
    const exNames = new Map(exercises.map((e) => [String(e._id), e.name]))
    const groupNames = new Map(categories.map((g) => [String(g._id), g.name]))
    return {
        docs: { exercises, workouts, categories, sessions },
        exNames,
        groupNames,
        shape: {
            exercises: (d: Lean) => exportExercise(d),
            workouts: (d: Lean) => exportWorkout(d, (id) => exNames.get(id)),
            categories: (d: Lean) => exportCategory(d),
            sessions: (d: Lean) => exportSession(d, (id) => groupNames.get(id)),
        } satisfies Record<Kind, (d: Lean) => unknown>,
    }
}

/**
 * The library in the export's shape, each item with its id, optionally only
 * names containing `query`. What the MCP read tool returns.
 */
export async function readLibraryWithIds(userId: string, scope: Scope, query?: string) {
    const lib = await loadLibrary(userId)
    const q = query ? normKey(query) : ''
    const out: Record<string, unknown> = { scope }
    for (const k of kindsFor(scope)) {
        out[k] = lib.docs[k]
            .filter((d) => !q || normKey(d.name).includes(q))
            .map((d) => ({ id: String(d._id), ...(lib.shape[k](d) as object) }))
    }
    return out
}

/** The library's exercise names by id, and its items' current export shape. For diffs. */
export async function libraryShapes(userId: string) {
    const lib = await loadLibrary(userId)
    const byId = new Map<string, unknown>()
    for (const k of KINDS) for (const d of lib.docs[k]) byId.set(String(d._id), lib.shape[k](d))
    return byId
}

/** GET /api/fitness-library/export?scope=strength|conditioning|both */
export async function exportLibrary(req: AuthRequest, res: Response) {
    const scope = readScope(req.query.scope)
    const lib = await loadLibrary(req.userId!)
    const kinds = kindsFor(scope)
    const section = (ks: Kind[]) =>
        Object.fromEntries(ks.map((k) => [k, lib.docs[k].map(lib.shape[k])]))
    res.json({
        message: 'OK',
        data: {
            format: FORMAT,
            version: 1,
            exportedAt: new Date().toISOString(),
            scope,
            ...(kinds.includes('exercises') ? { strength: section(STRENGTH) } : {}),
            ...(kinds.includes('sessions') ? { conditioning: section(CONDITIONING) } : {}),
        },
    })
}

// ─── Reading a file ─────────────────────────────────────────────────────────────

/**
 * The lists a file holds, per kind, or undefined for a kind it doesn't mention —
 * which the import then leaves entirely alone (a strength-only file never
 * empties the conditioning library, even on "replace").
 */
function readFileLists(file: unknown): Partial<Record<Kind, unknown[]>> {
    const out: Partial<Record<Kind, unknown[]>> = {}
    if (!file || typeof file !== 'object' || Array.isArray(file)) return out
    const f = file as Record<string, unknown>
    const pick = (src: unknown, kind: Kind, ...keys: string[]) => {
        if (!src || typeof src !== 'object') return
        for (const k of keys) {
            const v = (src as Record<string, unknown>)[k]
            if (Array.isArray(v)) {
                out[kind] = v
                return
            }
        }
    }
    // The export's own layout, then the same lists at the top level.
    for (const src of [f.strength, f]) {
        if (!out.exercises) pick(src, 'exercises', 'exercises')
        if (!out.workouts) pick(src, 'workouts', 'workouts')
    }
    for (const src of [f.conditioning, f]) {
        if (!out.categories) pick(src, 'categories', 'categories', 'groups')
        if (!out.sessions) pick(src, 'sessions', 'sessions')
    }
    return out
}

function str(raw: unknown): string {
    return typeof raw === 'string' ? raw.trim() : ''
}

function toColor(raw: unknown): ConditioningGroupColor | undefined {
    return CONDITIONING_GROUP_COLORS.includes(raw as ConditioningGroupColor)
        ? (raw as ConditioningGroupColor)
        : undefined
}

/** One item from the file, normalised: its fields as stored, and its shape for comparing. */
interface Incoming {
    key: string
    name: string
    fields: Record<string, unknown>
}

interface Parsed {
    lists: Partial<Record<Kind, Incoming[]>>
    /** Workout lines by workout key, for resolving exercise names to ids. */
    workoutLines: Map<string, Record<string, NormExercise[]>>
    errors: string[]
    warnings: string[]
}

/** Validate and normalise everything the file holds for the kinds in scope. */
function parseFile(file: unknown, kinds: Kind[]): Parsed {
    const raw = readFileLists(file)
    const errors: string[] = []
    const warnings: string[] = []
    const lists: Partial<Record<Kind, Incoming[]>> = {}
    const workoutLines = new Map<string, Record<string, NormExercise[]>>()

    /** Keep the first of each name; later copies are reported and skipped. */
    const dedupe = (kind: Kind, label: string, items: Incoming[]) => {
        const seen = new Set<string>()
        const kept: Incoming[] = []
        for (const it of items) {
            if (seen.has(it.key)) {
                warnings.push(`${label} “${it.name}” appears twice in the file — the first is used.`)
                continue
            }
            seen.add(it.key)
            kept.push(it)
        }
        lists[kind] = kept
    }

    const named = (list: unknown[], label: string) =>
        list.flatMap((item, i) => {
            if (!item || typeof item !== 'object') {
                errors.push(`${label} ${i + 1}: must be an object`)
                return []
            }
            const o = item as Record<string, unknown>
            const name = str(o.name)
            if (!name) {
                errors.push(`${label} ${i + 1}: "name" is required`)
                return []
            }
            return [{ o, name }]
        })

    if (kinds.includes('exercises') && raw.exercises) {
        dedupe(
            'exercises',
            'Exercise',
            named(raw.exercises, 'Exercise').map(({ o, name }) => ({
                key: normKey(name),
                name,
                fields: {
                    name,
                    description: str(o.description),
                    muscleGroup: str(o.muscleGroup),
                    equipment: str(o.equipment),
                    videoUrl: readVideoUrl(o) ?? '',
                },
            }))
        )
    }

    if (kinds.includes('workouts') && raw.workouts) {
        const { items, errors: errs } = normaliseWorkouts(raw.workouts)
        errors.push(...errs)
        dedupe(
            'workouts',
            'Workout',
            items.map((w) => {
                const key = normKey(w.name)
                if (!workoutLines.has(key)) workoutLines.set(key, w.phases)
                return {
                    key,
                    name: w.name,
                    fields: {
                        name: w.name,
                        description: w.description,
                        duration: w.duration,
                        showInPlanner: w.showInPlanner,
                        ...(w.level === undefined ? {} : { level: w.level }),
                        bring: w.bring,
                    },
                }
            })
        )
    }

    if (kinds.includes('categories') && raw.categories) {
        dedupe(
            'categories',
            'Category',
            named(raw.categories, 'Category').map(({ o, name }) => ({
                key: normKey(name),
                name,
                fields: { name, ...(toColor(o.color) ? { color: toColor(o.color) } : {}) },
            }))
        )
    }

    if (kinds.includes('sessions') && raw.sessions) {
        const items: Incoming[] = []
        for (const { o, name } of named(raw.sessions, 'Session')) {
            const watch = readWatchSteps(o, `Session "${name}"`)
            if (watch.errors.length) {
                errors.push(...watch.errors)
                continue
            }
            items.push({
                key: normKey(name),
                name,
                fields: {
                    name,
                    duration: toAmount(o.duration),
                    category: toCategory(o.category),
                    // Resolved to an id once categories are in place.
                    groupName: str(o.group),
                    purpose: str(o.purpose) || undefined,
                    ...readLevel(o),
                    ...readDayRole(o),
                    ...toPhasedParts(o),
                    howToUse: str(o.howToUse) || undefined,
                    helpers: readHelpers(o),
                    // Absent clears any steps the session had, so the file is the whole truth.
                    watchSteps: watch.value.watchSteps,
                },
            })
        }
        dedupe('sessions', 'Session', items)
    }

    return { lists, workoutLines, errors, warnings }
}

/** A workout line without its demo video (that belongs to the exercise). */
function withoutVideo(l: NormExercise): NormExercise {
    const copy = { ...l }
    delete copy.videoUrl
    return copy
}

// ─── Working out what changes ───────────────────────────────────────────────────

interface Plan {
    rows: Record<Kind, Row[]>
    /** Whether the file covers the kind at all. */
    provided: Record<Kind, boolean>
    /** The library item each key resolves to (the first, in library order). */
    primary: Record<Kind, Map<string, Lean>>
}

/** The incoming item in the same shape `exportX` gives a library item, for comparing. */
function incomingShape(
    kind: Kind,
    it: Incoming,
    existing: Lean | undefined,
    parsed: Parsed,
    groupDisplay: (name: string) => string | undefined
): unknown {
    const f = it.fields
    if (kind === 'workouts') {
        const lines = parsed.workoutLines.get(it.key)!
        return {
            ...f,
            level: 'level' in f ? f.level : existing?.level,
            ...Object.fromEntries(
                SESSION_PHASES.map((p) => [
                    p,
                    (lines[p] ?? []).map((l) => ({ ...withoutVideo(l), name: normKey(l.name) })),
                ])
            ),
        }
    }
    if (kind === 'sessions') {
        const { groupName, ...rest } = f
        return {
            ...rest,
            level: 'level' in f ? f.level : existing?.level,
            group: groupDisplay(String(groupName ?? '')),
        }
    }
    if (kind === 'categories') return { ...f, color: f.color ?? existing?.color }
    return f
}

/** Workout lines compare on exercise key, so "bench press" and "Bench Press" match. */
function comparableWorkout(shape: unknown): unknown {
    const s = shape as Record<string, unknown>
    return {
        ...s,
        ...Object.fromEntries(
            SESSION_PHASES.map((p) => [
                p,
                ((s[p] as Record<string, unknown>[]) ?? []).map((l) => ({
                    ...l,
                    name: normKey(String(l.name)),
                })),
            ])
        ),
    }
}

async function buildPlan(userId: string, kinds: Kind[], parsed: Parsed) {
    const lib = await loadLibrary(userId)
    const rows = {} as Record<Kind, Row[]>
    const provided = {} as Record<Kind, boolean>
    const primary = {} as Record<Kind, Map<string, Lean>>

    // Categories a session can name: those in the file, then the library's.
    const fileCats = new Map((parsed.lists.categories ?? []).map((c) => [c.key, c.name]))
    const libCats = new Map(lib.docs.categories.map((g) => [normKey(g.name), g.name]))
    const groupDisplay = (name: string) =>
        name ? (fileCats.get(normKey(name)) ?? libCats.get(normKey(name))) : undefined

    for (const kind of KINDS) {
        rows[kind] = []
        primary[kind] = new Map()
        provided[kind] = kinds.includes(kind) && parsed.lists[kind] !== undefined
        if (!kinds.includes(kind)) continue

        const docs = lib.docs[kind]
        const dupes: Lean[] = []
        for (const d of docs) {
            const key = normKey(d.name)
            if (primary[kind].has(key)) dupes.push(d)
            else primary[kind].set(key, d)
        }

        const incoming = parsed.lists[kind] ?? []
        const inFile = new Set(incoming.map((i) => i.key))
        for (const it of incoming) {
            const ex = primary[kind].get(it.key)
            if (!ex) {
                rows[kind].push({ ref: `new:${it.key}`, key: it.key, name: it.name, status: 'new' })
                continue
            }
            let a = lib.shape[kind](ex)
            let b = incomingShape(kind, it, ex, parsed, groupDisplay)
            if (kind === 'workouts') {
                a = comparableWorkout(a)
                b = comparableWorkout(b)
            }
            rows[kind].push({
                ref: String(ex._id),
                key: it.key,
                name: it.name,
                status: fingerprint(a) === fingerprint(b) ? 'same' : 'changed',
            })
        }

        // Exercises the file's workouts use but its exercise list leaves out.
        if (kind === 'exercises') {
            const listed = new Set(inFile)
            for (const w of parsed.lists.workouts ?? []) {
                const lines = parsed.workoutLines.get(w.key)!
                for (const p of SESSION_PHASES) {
                    for (const l of lines[p] ?? []) {
                        const key = normKey(l.name)
                        // A new exercise a workout needs can't be left out.
                        const newRow = rows.exercises.find((r) => r.key === key && r.status === 'new')
                        if (newRow && !newRow.locked) newRow.locked = `Used by “${w.name}”`
                        if (listed.has(key)) continue
                        listed.add(key)
                        inFile.add(key)
                        const ex = primary.exercises.get(key)
                        rows.exercises.push({
                            ref: ex ? String(ex._id) : `new:${key}`,
                            key,
                            name: ex?.name ?? l.name,
                            status: ex ? 'same' : 'new',
                            locked: `Used by “${w.name}”`,
                        })
                    }
                }
            }
        }

        if (!provided[kind] && kind !== 'exercises') continue
        for (const [key, d] of primary[kind]) {
            if (!inFile.has(key))
                rows[kind].push({ ref: String(d._id), key, name: d.name, status: 'missing' })
        }
        for (const d of dupes) {
            rows[kind].push({
                ref: String(d._id),
                key: normKey(d.name),
                name: d.name,
                status: 'duplicate',
            })
        }
    }
    // Exercises only implied by workouts: nothing is missing from a list that wasn't sent.
    if (!provided.exercises)
        rows.exercises = rows.exercises.filter((r) => r.status !== 'missing' && r.status !== 'duplicate')

    return { rows, provided, primary } satisfies Plan
}

/** Read `{ exercises: [ref…], … }`: the rows the user chose to leave out. */
function readExclude(raw: unknown): Record<Kind, Set<string>> {
    const out = {} as Record<Kind, Set<string>>
    for (const k of KINDS) {
        const v = raw && typeof raw === 'object' ? (raw as Record<string, unknown>)[k] : undefined
        out[k] = new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
    }
    return out
}

/** What a row does under a mode, before the user's own choices. */
export function actionFor(status: Status, mode: Mode): 'add' | 'update' | 'remove' | 'keep' {
    if (status === 'new') return 'add'
    if (status === 'changed') return mode === 'add' ? 'keep' : 'update'
    if (status === 'missing' || status === 'duplicate') return mode === 'replace' ? 'remove' : 'keep'
    return 'keep'
}

function readBody(body: unknown) {
    const b = (body ?? {}) as Record<string, unknown>
    const scope = readScope(b.scope)
    const kinds = kindsFor(scope)
    const parsed = parseFile(b.file, kinds)
    const today = typeof b.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.today)
        ? b.today
        : new Date().toISOString().slice(0, 10)
    return { scope, kinds, parsed, mode: readMode(b.mode), exclude: readExclude(b.exclude), today, file: b.file }
}

/** Why a file can't be imported, or null when it can. */
function fileProblem(file: unknown, parsed: Parsed, kinds: Kind[]): string | null {
    if (!file || typeof file !== 'object' || Array.isArray(file)) return 'That isn’t a library file — expected a JSON object.'
    if (parsed.errors.length) return `Import failed. ${parsed.errors.join('; ')}`
    if (!kinds.some((k) => parsed.lists[k] !== undefined))
        return 'The file has nothing for this library. Check it was exported from the same section.'
    return null
}

export type LibraryKind = Kind
export type LibraryRow = Row
export type LibraryAction = ReturnType<typeof actionFor>

/** What an import of `body` would do, for each row; writes nothing. */
export async function previewLibraryImport(userId: string, body: unknown) {
    const { kinds, parsed, file, mode, exclude } = readBody(body)
    const problem = fileProblem(file, parsed, kinds)
    if (problem) return { ok: false as const, message: problem }
    const plan = await buildPlan(userId, kinds, parsed)
    const action = (kind: Kind, r: Row): LibraryAction =>
        !r.locked && exclude[kind].has(r.ref) ? 'keep' : actionFor(r.status, mode)
    return { ok: true as const, rows: plan.rows, provided: plan.provided, warnings: parsed.warnings, action }
}

/** POST /api/fitness-library/import/preview — what an import would do; writes nothing. */
export async function previewImport(req: AuthRequest, res: Response) {
    const out = await previewLibraryImport(req.userId!, req.body)
    if (!out.ok) {
        res.status(400).json({ message: out.message })
        return
    }
    res.json({
        message: 'OK',
        data: { rows: out.rows, provided: out.provided, warnings: out.warnings },
    })
}

// ─── Import ─────────────────────────────────────────────────────────────────────

interface Tally {
    added: number
    updated: number
    removed: number
}

/**
 * POST /api/fitness-library/import — apply a file.
 *
 * Body: `{ file, scope, mode, exclude?, today? }`. `mode` is add (new items
 * only), merge (add and update) or replace (add, update, and remove what the
 * file doesn't have). `exclude` lists row refs from the preview to leave alone.
 */
export async function runImport(req: AuthRequest, res: Response) {
    const out = await runLibraryImport(req.userId!, req.body)
    if (!out.ok) {
        res.status(400).json({ message: out.message })
        return
    }
    res.json({ message: 'Imported', data: { tally: out.tally, warnings: out.warnings } })
}

/** Apply a library file (see runImport). Shared by the paste UI and the MCP tool. */
export async function runLibraryImport(userId: string, body: unknown) {
    const { kinds, parsed, mode, exclude, today, file } = readBody(body)
    const problem = fileProblem(file, parsed, kinds)
    if (problem) return { ok: false as const, message: problem }
    const plan = await buildPlan(userId, kinds, parsed)
    const tally: Record<Kind, Tally> = Object.fromEntries(
        KINDS.map((k) => [k, { added: 0, updated: 0, removed: 0 }])
    ) as Record<Kind, Tally>
    const warnings = [...parsed.warnings]

    /** The rows of a kind that do `action`, after the user's exclusions. */
    const doing = (kind: Kind, action: ReturnType<typeof actionFor>) =>
        plan.rows[kind].filter(
            (r) => (r.locked || !exclude[kind].has(r.ref)) && actionFor(r.status, mode) === action
        )
    const incomingByKey = (kind: Kind) => new Map((parsed.lists[kind] ?? []).map((i) => [i.key, i]))
    // In replace mode the file's order becomes the library order.
    const fileOrder = (kind: Kind) => new Map((parsed.lists[kind] ?? []).map((i, n) => [i.key, n]))
    async function nextOrder(model: typeof Exercise | typeof Workout | typeof ConditioningSession | typeof ConditioningGroup) {
        const last = await (model as typeof Exercise).findOne({ user: userId }).sort({ order: -1 }).select('order').lean()
        return last ? (last.order ?? 0) + 1 : 0
    }

    /**
     * Take library items out. A duplicate hands its planner entries and logs to
     * the item it duplicates; anything else loses only its future planner
     * entries, and its logs are unlinked — the record of what was done stays.
     */
    async function removeItems(kind: 'workouts' | 'sessions', removing: Row[]) {
        if (!removing.length) return
        const model = kind === 'workouts' ? Workout : ConditioningSession
        const ref = kind === 'workouts' ? 'workout' : 'session'
        const Log = kind === 'workouts' ? WorkoutLog : ConditioningLog
        for (const r of removing) {
            const id = new Types.ObjectId(r.ref)
            const keeper = r.status === 'duplicate' ? plan.primary[kind].get(r.key) : undefined
            if (keeper) {
                await FitnessPlanEntry.updateMany({ user: userId, [ref]: id }, { $set: { [ref]: keeper._id } })
                await (Log as typeof WorkoutLog).updateMany({ user: userId, [ref]: id }, { $set: { [ref]: keeper._id } })
            } else {
                await FitnessPlanEntry.deleteMany({ user: userId, [ref]: id, date: { $gt: today } })
                await (Log as typeof WorkoutLog).updateMany({ user: userId, [ref]: id }, { $set: { [ref]: null } })
            }
        }
        const { deletedCount } = await (model as typeof Workout).deleteMany({
            user: userId,
            _id: { $in: removing.map((r) => r.ref) },
        })
        tally[kind].removed = deletedCount ?? 0
    }

    // ── Categories first, so sessions can name them. Removals first too: there's a cap.
    if (kinds.includes('categories')) {
        const removing = doing('categories', 'remove')
        if (removing.length) {
            const ids = removing.map((r) => r.ref)
            await ConditioningSession.updateMany({ user: userId, group: { $in: ids } }, { $set: { group: null } })
            tally.categories.removed = (await ConditioningGroup.deleteMany({ user: userId, _id: { $in: ids } })).deletedCount ?? 0
        }
        const inc = incomingByKey('categories')
        for (const r of doing('categories', 'update')) {
            await ConditioningGroup.updateOne({ _id: r.ref, user: userId }, { $set: inc.get(r.key)!.fields })
            tally.categories.updated++
        }
        let count = await ConditioningGroup.countDocuments({ user: userId })
        for (const r of doing('categories', 'add')) {
            if (count >= MAX_CONDITIONING_GROUPS) {
                warnings.push(`Category “${r.name}” wasn’t added — you can have up to ${MAX_CONDITIONING_GROUPS}.`)
                continue
            }
            const f = inc.get(r.key)!.fields
            await ConditioningGroup.create({
                user: userId,
                ...f,
                color: f.color ?? CONDITIONING_GROUP_COLORS[count % CONDITIONING_GROUP_COLORS.length],
                order: count,
            })
            count++
            tally.categories.added++
        }
    }

    // ── Exercises, then the workouts that use them.
    const exIds = new Map<string, Types.ObjectId>()
    if (kinds.includes('exercises')) {
        const inc = incomingByKey('exercises')
        const order = fileOrder('exercises')
        for (const [key, d] of plan.primary.exercises) exIds.set(key, d._id)
        for (const r of doing('exercises', 'update')) {
            const it = inc.get(r.key)
            if (!it) continue
            await Exercise.updateOne(
                { _id: r.ref, user: userId },
                { $set: { ...it.fields, ...(mode === 'replace' ? { order: order.get(r.key) } : {}) } }
            )
            tally.exercises.updated++
        }
        let next = await nextOrder(Exercise)
        for (const r of doing('exercises', 'add')) {
            const it = inc.get(r.key)
            const doc = await Exercise.create({
                user: userId,
                ...(it?.fields ?? { name: r.name, description: '' }),
                order: mode === 'replace' && order.has(r.key) ? order.get(r.key) : next++,
            })
            exIds.set(r.key, doc._id as Types.ObjectId)
            tally.exercises.added++
        }
        if (mode === 'replace') {
            for (const r of plan.rows.exercises) {
                if (r.status === 'same' && order.has(r.key))
                    await Exercise.updateOne({ _id: r.ref, user: userId }, { $set: { order: order.get(r.key) } })
            }
        }
    }

    if (kinds.includes('workouts')) {
        const inc = incomingByKey('workouts')
        const order = fileOrder('workouts')
        const resolve = (lines: NormExercise[]) =>
            lines.flatMap((l) => {
                const id = exIds.get(normKey(l.name))
                const line: Partial<NormExercise> = withoutVideo(l)
                delete line.name
                return id ? [{ exercise: id, ...line }] : []
            })
        const content = (key: string) => {
            const it = inc.get(key)!
            return { ...it.fields, ...mapPhases(parsed.workoutLines.get(key) as never, resolve) }
        }
        for (const r of doing('workouts', 'update')) {
            await Workout.updateOne(
                { _id: r.ref, user: userId },
                { $set: { ...content(r.key), ...(mode === 'replace' ? { order: order.get(r.key) } : {}) } }
            )
            tally.workouts.updated++
        }
        let next = await nextOrder(Workout)
        const adding = doing('workouts', 'add')
        if (adding.length) {
            await Workout.insertMany(
                adding.map((r) => ({
                    user: userId,
                    ...content(r.key),
                    order: mode === 'replace' ? order.get(r.key) : next++,
                }))
            )
            tally.workouts.added = adding.length
        }
        if (mode === 'replace') {
            for (const r of plan.rows.workouts) {
                if (r.status === 'same')
                    await Workout.updateOne({ _id: r.ref, user: userId }, { $set: { order: order.get(r.key) } })
            }
        }
        await removeItems('workouts', doing('workouts', 'remove'))
    }

    // Exercises go last, and never one a remaining workout still uses.
    if (kinds.includes('exercises')) {
        const removing = doing('exercises', 'remove')
        if (removing.length) {
            const used = new Set<string>()
            for (const w of await Workout.find({ user: userId }).select(SESSION_PHASES.join(' ')).lean()) {
                for (const p of SESSION_PHASES) for (const l of w[p] ?? []) used.add(String(l.exercise))
            }
            const free = removing.filter((r) => !used.has(r.ref))
            if (free.length < removing.length)
                warnings.push(
                    `Kept ${removing.length - free.length} exercise(s) that workouts still use.`
                )
            tally.exercises.removed =
                (await Exercise.deleteMany({ user: userId, _id: { $in: free.map((r) => r.ref) } })).deletedCount ?? 0
        }
    }

    // ── Sessions.
    if (kinds.includes('sessions')) {
        const groups = new Map(
            (await ConditioningGroup.find({ user: userId }).lean()).map((g) => [normKey(g.name), g._id])
        )
        const inc = incomingByKey('sessions')
        const order = fileOrder('sessions')
        const content = (key: string): Record<string, unknown> => {
            const { groupName, ...f } = inc.get(key)!.fields
            const name = String(groupName ?? '')
            return { ...f, group: name ? (groups.get(normKey(name)) ?? null) : null }
        }
        for (const r of doing('sessions', 'update')) {
            // What the file leaves blank is cleared, so the session matches the file.
            const $set: Record<string, unknown> = mode === 'replace' ? { order: order.get(r.key) } : {}
            const $unset: Record<string, 1> = {}
            for (const [k, v] of Object.entries(content(r.key))) {
                if (v === undefined) $unset[k] = 1
                else $set[k] = v
            }
            await ConditioningSession.updateOne(
                { _id: r.ref, user: userId },
                Object.keys($unset).length ? { $set, $unset } : { $set }
            )
            tally.sessions.updated++
        }
        let next = await nextOrder(ConditioningSession)
        const adding = doing('sessions', 'add')
        if (adding.length) {
            await ConditioningSession.insertMany(
                adding.map((r) => ({
                    user: userId,
                    ...content(r.key),
                    order: mode === 'replace' ? order.get(r.key) : next++,
                }))
            )
            tally.sessions.added = adding.length
        }
        if (mode === 'replace') {
            for (const r of plan.rows.sessions) {
                if (r.status === 'same')
                    await ConditioningSession.updateOne({ _id: r.ref, user: userId }, { $set: { order: order.get(r.key) } })
            }
        }
        await removeItems('sessions', doing('sessions', 'remove'))
    }

    return { ok: true as const, tally, warnings }
}
