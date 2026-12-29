import { readDayRole, readLevel } from '../lib/workoutLevel'
import { Response } from 'express'
import { Model, FilterQuery, Types } from 'mongoose'
import { AuthRequest } from '../middleware/auth'
import { usualLocations } from '../lib/entryLocations'
import { readBulkIds } from '../lib/bulkIds'
import TrainingPlan, { IPlanItem, IPlanWarning, PlanRole } from '../models/TrainingPlan'
import FitnessPlanEntry, {
    FITNESS_PLAN_KINDS,
    FITNESS_PLAN_PARTS,
    FitnessPlanKind,
    FitnessPlanPart,
} from '../models/FitnessPlanEntry'
import Exercise from '../models/Exercise'
import Workout from '../models/Workout'
import ConditioningSession, {
    CONDITIONING_CATEGORIES,
    ConditioningCategory,
} from '../models/ConditioningSession'
import ConditioningGroup, {
    CONDITIONING_GROUP_COLORS,
    ConditioningGroupColor,
    MAX_CONDITIONING_GROUPS,
} from '../models/ConditioningGroup'
import WorkoutLog from '../models/WorkoutLog'
import ConditioningLog from '../models/ConditioningLog'
import { unlinkSessionLogs } from '../lib/unlinkSessionLogs'
import { toSessionParts } from '../lib/sessionParts'
import { missingWindows, readWindow } from '../lib/timeWindow'
import { readSteps } from '../lib/steps'
import { readVideoUrl } from '../lib/videoUrl'
import { readBringList } from '../lib/bringList'
import { readHelpers } from '../lib/helpers'
import { readWatchSteps } from '../lib/watchSteps'
import { applyExerciseVideos } from '../lib/exerciseVideos'
import { SESSION_PHASES, mapPhases, readPhased, toPhase } from '../lib/phases'
import { buildPlanExport } from '../lib/planExport'
import { judging } from '@adminlife/shared'
import {
    ScheduleBuilder,
    applyOverrides,
    dayMs,
    dateFromName,
    matchAllByName,
    matchByName,
    nameKey,
    weekdayIndex,
    weekdaysBetween,
    NamedRef,
} from '../lib/planSchedule'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** Which slot each kind lands in by default. */
const DEFAULT_PART: Record<FitnessPlanKind, FitnessPlanPart> = {
    workout: 'morning',
    conditioning: 'afternoon',
}

// ─── Small readers ──────────────────────────────────────────────────────────────

function str(raw: unknown): string | undefined {
    if (typeof raw !== 'string') return undefined
    const t = raw.trim()
    return t === '' ? undefined : t
}

function num(raw: unknown): number | undefined {
    const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN
    return Number.isFinite(n) && n >= 0 ? n : undefined
}

function obj(raw: unknown): Record<string, unknown> | null {
    return raw && typeof raw === 'object' && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)
        : null
}

function arr(raw: unknown): Record<string, unknown>[] {
    if (!Array.isArray(raw)) return []
    return raw.filter(
        (r): r is Record<string, unknown> => !!r && typeof r === 'object' && !Array.isArray(r)
    )
}

/**
 * A phase's lines as objects. A bare string is a line with just a name
 * ("Plank"), which the workout importer accepts too.
 */
function lineList(raw: unknown): Record<string, unknown>[] {
    if (!Array.isArray(raw)) return []
    return arr(raw.map((l) => (typeof l === 'string' ? { name: l } : l)))
}

/**
 * Sections and columns from before mobility and recovery were folded into
 * conditioning. The importer no longer reads them, so it says so rather than
 * dropping them without a word.
 */
const RETIRED_KEYS = ['mobility', 'recovery', 'mobilityUse', 'recoveryUse'] as const

function strList(raw: unknown): string[] {
    if (!Array.isArray(raw)) return []
    return raw.map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean)
}

/**
 * Keep a slot name if recognised, else fall back to the kind's default. Plans
 * are written by hand as often as they're round-tripped out of an export, so the
 * slot is read loosely: any casing, since a document written for a human says
 * "Morning" rather than "morning".
 */
function toPart(raw: unknown, kind: FitnessPlanKind): FitnessPlanPart {
    const name = str(raw)?.toLowerCase()
    return FITNESS_PLAN_PARTS.includes(name as FitnessPlanPart)
        ? (name as FitnessPlanPart)
        : DEFAULT_PART[kind]
}

/**
 * The slot a row asks for, under either name for the key: `part`, which is what
 * an export writes, or `slot`, which is what the planner calls it on screen and
 * so what a hand-written plan tends to use.
 */
function rowPart(row: Record<string, unknown>, kind: FitnessPlanKind): FitnessPlanPart {
    return toPart(row.part ?? row.slot, kind)
}

// ─── Library reconciliation ─────────────────────────────────────────────────────

/** One library item the plan wants to exist, keyed by its name. */
interface LibrarySpec {
    name: string
    /** Fields used only when the item has to be created. */
    fields: Record<string, unknown>
}

/** Build specs from a section of the document, skipping rows without a name. */
function toSpecs(
    rows: Record<string, unknown>[],
    fields: (row: Record<string, unknown>) => Record<string, unknown>
): LibrarySpec[] {
    const out: LibrarySpec[] = []
    for (const row of rows) {
        const rowName = str(row.name)
        if (rowName) out.push({ name: rowName, fields: fields(row) })
    }
    return out
}

/** What resolving a library produced: name → item, plus what changed. */
interface Resolved {
    /** Normalised name → the library item it resolved to. */
    byKey: Map<string, NamedRef>
    /** Every item in the library after reconciliation, for prose matching. */
    all: NamedRef[]
    /** Normalised names of the items this import created. */
    created: Set<string>
    /** Normalised names of existing items this import refreshed. */
    updated: Set<string>
}

/** How an import treats a name that already exists in the library. */
interface EnsureOptions {
    /**
     * Refresh matching items from the plan instead of leaving them as they are.
     * The item keeps its `_id`, so anything pointing at it — planner entries,
     * completion logs — stays linked.
     */
    updateExisting?: boolean
    /** Fields to set when creating but never when refreshing, e.g. a pinned flag. */
    createOnly?: string[]
}

/**
 * Match each spec against the user's library by name and create the ones that
 * are missing. By default existing items are left exactly as they are, so
 * importing a plan never rewrites anything tuned by hand; `updateExisting`
 * opts into refreshing them, which is how a corrected plan pushes fixes through.
 */
async function ensureLibrary<T extends { name: string; order: number }>(
    model: Model<T>,
    userId: string,
    specs: LibrarySpec[],
    options: EnsureOptions = {}
): Promise<Resolved> {
    const existing = await model
        .find({ user: userId } as FilterQuery<T>)
        .select('_id name')
        .lean<{ _id: Types.ObjectId; name: string }[]>()

    const byKey = new Map<string, NamedRef>()
    for (const e of existing) byKey.set(nameKey(e.name), { id: String(e._id), name: e.name })

    // De-duplicate the incoming specs by name, keeping the first-seen fields.
    const missing = new Map<string, LibrarySpec>()
    for (const spec of specs) {
        const key = nameKey(spec.name)
        if (!key || byKey.has(key) || missing.has(key)) continue
        missing.set(key, spec)
    }

    const created = new Set<string>()
    if (missing.size > 0) {
        const last = await model
            .findOne({ user: userId } as FilterQuery<T>)
            .sort({ order: -1 })
            .select('order')
            .lean<{ order: number } | null>()
        let order = last ? last.order + 1 : 0
        const entries = [...missing.entries()]
        const docs = entries.map(([, spec]) => ({
            user: userId,
            name: spec.name,
            ...spec.fields,
            order: order++,
        }))
        const inserted = await model.insertMany(docs as never)
        inserted.forEach((doc, i) => {
            const [key, spec] = entries[i]
            byKey.set(key, { id: String((doc as { _id: unknown })._id), name: spec.name })
            created.add(key)
        })
    }

    // Refresh the items that already existed, in place. Keeping each `_id` is the
    // whole point: planner entries and completion logs keep pointing at them.
    const updated = new Set<string>()
    if (options.updateExisting) {
        const skip = new Set(options.createOnly ?? [])
        for (const spec of specs) {
            const key = nameKey(spec.name)
            const ref = byKey.get(key)
            if (!ref || created.has(key) || updated.has(key)) continue
            const fields = Object.fromEntries(
                Object.entries(spec.fields).filter(([k]) => !skip.has(k))
            )
            await model.updateOne({ _id: ref.id, user: userId } as FilterQuery<T>, {
                $set: { name: spec.name, ...fields },
            })
            updated.add(key)
        }
    }

    return { byKey, all: [...byKey.values()], created, updated }
}

// ─── Import ─────────────────────────────────────────────────────────────────────

/**
 * POST /api/plans/import — turn a pasted plan document into a saved plan.
 *
 * The document describes a whole training block: an exercise and session library,
 * weekday strength workouts, a dated run progression, plus the prose that frames them (goal, phases, progression rules).
 * Importing does three things:
 *
 *  1. adds any library item the plan names that isn't already there — matched by
 *     name, so re-importing a revised plan reuses what you already have;
 *  2. saves the plan itself, linking every item it uses;
 *  3. materialises a day-by-day schedule, expanding weekday templates across the
 *     plan window and resolving dated sessions, so applying it is a plain insert.
 *
 * Nothing is written to the weekly planner here — that happens on apply.
 */
export async function importPlan(req: AuthRequest, res: Response) {
    const doc = obj(req.body)
    if (!doc) {
        res.status(400).json({ message: 'Expected a plan object.' })
        return
    }

    const name = str(doc.planName) ?? str(doc.name)
    if (!name) {
        res.status(400).json({ message: '"planName" is required.' })
        return
    }

    const planStart = str(doc.planStart) ?? ''
    const planEnd = str(doc.planEnd) ?? ''
    if (!DATE_RE.test(planStart) || !DATE_RE.test(planEnd)) {
        res.status(400).json({ message: '"planStart" and "planEnd" must be "YYYY-MM-DD" dates.' })
        return
    }
    if (dayMs(planEnd) < dayMs(planStart)) {
        res.status(400).json({ message: '"planEnd" must not be before "planStart".' })
        return
    }

    const userId = req.userId!
    // Options ride on the query string so the body stays a pasteable plan document.
    const updateExisting = req.query.updateExisting === '1'
    const replaceId = typeof req.query.replace === 'string' ? req.query.replace : null
    const ensure = { updateExisting }

    const warnings: IPlanWarning[] = []
    const conditioningDoc = obj(doc.conditioning) ?? {}
    const strengthWorkouts = arr(doc.strengthWorkouts)

    // Every conditioning part has to say when it happens in the session — runs
    // are paced to the clock. Strength is a plain list of sets and reps, so its
    // lines needn't. Checked before anything is written.
    const untimed = [
        ...[
            ...arr(conditioningDoc.existingRunPlan),
            ...arr(conditioningDoc.post10KSessionLibrary),
        ].flatMap((s) => missingWindows(readPhased(s, 'parts'), `Session "${str(s.name) ?? '?'}"`)),
    ]
    if (untimed.length) {
        res.status(400).json({ message: `Import failed. ${untimed.join('; ')}` })
        return
    }
    // Optional watch steps must be well formed if written — checked up front too.
    const badSteps = [
        ...arr(conditioningDoc.existingRunPlan),
        ...arr(conditioningDoc.post10KSessionLibrary),
    ].flatMap((s) => readWatchSteps(s, `Session "${str(s.name) ?? '?'}"`).errors)
    if (badSteps.length) {
        res.status(400).json({ message: `Import failed. ${badSteps.join('; ')}` })
        return
    }

    // Phase and load dates, checked up front by the rule save_training_plan uses.
    const phaseRows = arr(doc.trainingPhases).map((p) => ({
        name: str(p.name) ?? 'Phase',
        start: str(p.start) && DATE_RE.test(str(p.start)!) ? str(p.start) : undefined,
        end: str(p.end) && DATE_RE.test(str(p.end)!) ? str(p.end) : undefined,
    }))
    const loadRows = arr(doc.loads).flatMap((l) => {
        const exercise = str(l.exercise)
        const phase = str(l.phase) ? phaseRows.find((p) => nameKey(p.name) === nameKey(str(l.phase)!)) : undefined
        const from = str(l.from) ?? phase?.start
        if (!exercise || !from || !DATE_RE.test(from)) return []
        const to = str(l.to) ?? (str(l.from) ? undefined : phase?.end)
        const n = (k: string) => (num(l[k]) !== undefined && num(l[k])! >= 0 ? num(l[k]) : undefined)
        return [{ exercise: nameKey(exercise), label: exercise, from, ...(to && DATE_RE.test(to) ? { to } : {}), weightKg: n('weightKg'), sets: n('sets') && Math.round(n('sets')!), reps: n('reps') && Math.round(n('reps')!), notes: str(l.notes) }]
    })
    const shape = judging.trainingPlans.checkPlanShape({ start: planStart, end: planEnd, phases: phaseRows, loads: loadRows })
    if (shape.length) {
        res.status(400).json({ message: `Import failed. ${shape.map((p) => p.message).join('; ')}` })
        return
    }
    if (arr(doc.loads).length > loadRows.length)
        warnings.push({ source: 'loads', message: `${arr(doc.loads).length - loadRows.length} load(s) had no exercise or start day and were left out.` })

    const retired = [
        ...RETIRED_KEYS.filter((k) => doc[k] !== undefined),
        ...(arr(doc.weeklyTemplate).some((d) => d.mobility || d.recovery)
            ? ['weeklyTemplate mobility/recovery cells']
            : []),
    ]
    if (retired.length) {
        warnings.push({
            source: 'import',
            message: `Ignored ${retired.join(', ')}: mobility and recovery are now conditioning sessions (category "Mobility" or "Recovery").`,
        })
    }

    // ── Exercises: the named library plus anything a workout references ─────────
    // Only fields the document actually gives are written, so refreshing an
    // existing exercise never blanks what was set by hand.
    const exerciseSpecs = toSpecs(arr(doc.exerciseLibrary), (e) => {
        const fields: Record<string, unknown> = {}
        for (const key of ['description', 'muscleGroup', 'equipment'] as const) {
            const value = str(e[key])
            if (value !== undefined) fields[key] = value
        }
        return fields
    })
    // Demo videos, by exercise name: from the exercise library, or straight on a
    // workout line. The first link seen for a name wins.
    const videos = new Map<string, string>()
    const noteVideo = (name: string | undefined, row: Record<string, unknown>) => {
        const url = readVideoUrl(row)
        if (name && url && !videos.has(nameKey(name))) videos.set(nameKey(name), url)
    }
    for (const e of arr(doc.exerciseLibrary)) noteVideo(str(e.name), e)
    for (const w of strengthWorkouts) {
        const phased = readPhased(w, 'exercises')
        for (const phase of SESSION_PHASES) {
            for (const line of lineList(phased[phase])) {
                const lineName = str(line.name)
                if (lineName) exerciseSpecs.push({ name: lineName, fields: {} })
                noteVideo(lineName, line)
            }
        }
    }
    const exercises = await ensureLibrary(Exercise, userId, exerciseSpecs, ensure)
    await applyExerciseVideos(
        userId,
        [...videos].flatMap(([key, url]) => {
            const ref = exercises.byKey.get(key)
            return ref ? [{ id: ref.id, url }] : []
        }),
        updateExisting
    )

    // ── Strength workouts ──────────────────────────────────────────────────────
    /** One phase's prescription lines, resolved to library exercise ids. */
    function workoutLines(raw: unknown[]) {
        const out: Record<string, unknown>[] = []
        const used = new Set<string>()
        for (const line of lineList(raw)) {
            const lineName = str(line.name)
            if (!lineName) continue
            const key = nameKey(lineName)
            const ref = exercises.byKey.get(key)
            // A phase holds one slot per exercise, so a repeat within it would
            // overwrite itself — keep the first.
            if (!ref || used.has(key)) continue
            used.add(key)
            // A `phase` that isn't a session phase is a training phase ("From
            // 2027-02-08 onward") — when in the block the line applies. It reads
            // as a note.
            const note = str(line.notes)
            const phase = toPhase(line.phase) ? undefined : str(line.phase)
            out.push({
                exercise: new Types.ObjectId(ref.id),
                sets: num(line.sets) !== undefined ? Math.round(num(line.sets)!) : undefined,
                reps: str(line.reps),
                rest: str(line.rest),
                notes: note && phase ? `${note} (${phase})` : (note ?? phase),
                ...readWindow(line),
                ...readSteps(line),
            })
        }
        return out
    }

    const workoutSpecs = toSpecs(strengthWorkouts, (w) => ({
        description: str(w.purpose) ?? str(w.description) ?? '',
        duration: num(w.duration) ?? 0,
        ...readLevel(w),
        bring: readBringList(w),
        ...mapPhases(readPhased(w, 'exercises'), workoutLines),
        showInPlanner: false,
    }))
    const workouts = await ensureLibrary(Workout, userId, workoutSpecs, {
        ...ensure,
        createOnly: ['showInPlanner'],
    })

    // ── Conditioning: the dated run plan plus the post-goal session library ─────
    const runPlan = arr(conditioningDoc.existingRunPlan)
    const postLibrary = arr(conditioningDoc.post10KSessionLibrary)
    // A session may name one of your own categories ("group": "Rugby"). One that
    // doesn't exist yet is made — in "groupColor" if given — while there's room.
    const groupIds = new Map(
        (await ConditioningGroup.find({ user: userId }).sort({ order: 1 })).map((g) => [
            nameKey(g.name),
            g._id,
        ])
    )
    for (const s of [...runPlan, ...postLibrary]) {
        const gName = str(s.group)
        if (!gName || groupIds.has(nameKey(gName))) continue
        if (groupIds.size >= MAX_CONDITIONING_GROUPS) {
            warnings.push({
                source: 'conditioning',
                message: `No room for category "${gName}" (${MAX_CONDITIONING_GROUPS} at most), so its sessions have none.`,
            })
            groupIds.set(nameKey(gName), null as never)
            continue
        }
        const color = CONDITIONING_GROUP_COLORS.includes(s.groupColor as ConditioningGroupColor)
            ? (s.groupColor as ConditioningGroupColor)
            : CONDITIONING_GROUP_COLORS[groupIds.size % CONDITIONING_GROUP_COLORS.length]
        const g = await ConditioningGroup.create({
            user: userId,
            name: gName,
            color,
            order: groupIds.size,
        })
        groupIds.set(nameKey(gName), g._id)
    }
    const sessionFields = (s: Record<string, unknown>) => ({
        ...(str(s.group) && groupIds.get(nameKey(str(s.group)!))
            ? { group: groupIds.get(nameKey(str(s.group)!)) }
            : {}),
        duration: num(s.duration) ?? 0,
        category: CONDITIONING_CATEGORIES.includes(s.category as ConditioningCategory)
            ? (s.category as ConditioningCategory)
            : CONDITIONING_CATEGORIES[0],
        purpose: str(s.purpose),
        ...readLevel(s),
        ...readDayRole(s),
        ...mapPhases(readPhased(s, 'parts'), toSessionParts),
        howToUse: str(s.howToUse),
        helpers: readHelpers(s),
        ...readWatchSteps(s, '').value,
    })
    const runSpecs = toSpecs(runPlan, sessionFields)
    const postSpecs = toSpecs(postLibrary, sessionFields)
    const sessions = await ensureLibrary(
        ConditioningSession,
        userId,
        [...runSpecs, ...postSpecs],
        ensure
    )

    // ── Schedule ───────────────────────────────────────────────────────────────
    const schedule = new ScheduleBuilder()

    // Strength: each workout names the weekday it belongs to, repeated weekly.
    for (const w of strengthWorkouts) {
        const ref = workouts.byKey.get(nameKey(str(w.name) ?? ''))
        if (!ref) continue
        const weekday = weekdayIndex(w.day)
        if (weekday === null) {
            warnings.push({
                source: 'strengthWorkouts',
                message: `"${ref.name}" has no recognisable "day", so it wasn't scheduled.`,
            })
            continue
        }
        const part = rowPart(w, 'workout')
        for (const date of weekdaysBetween(planStart, planEnd, weekday)) {
            schedule.add(date, 'workout', 'strength', ref, part, 'recurring')
        }
    }

    // The run progression: one dated session each, with the date either given
    // outright or carried in the session name ("… - Mon 10 Aug").
    for (const s of runPlan) {
        const sName = str(s.name)
        if (!sName) continue
        const ref = sessions.byKey.get(nameKey(sName))
        if (!ref) continue
        const explicit = str(s.date)
        const date =
            explicit && DATE_RE.test(explicit) ? explicit : dateFromName(sName, planStart, planEnd)
        if (!date) {
            warnings.push({
                source: 'existingRunPlan',
                message: `Couldn't work out a date for "${sName}", so it wasn't scheduled.`,
            })
            continue
        }
        schedule.add(
            date,
            'conditioning',
            'run',
            ref,
            rowPart(s, 'conditioning'),
            'dated',
            str(s.notes)
        )
    }

    // The post-goal calendar: explicit dates naming a session from the library.
    for (const row of arr(conditioningDoc.post10KCalendar)) {
        const date = str(row.date)
        const sessionName = str(row.session)
        if (!date || !DATE_RE.test(date) || !sessionName) continue
        const ref =
            sessions.byKey.get(nameKey(sessionName)) ?? matchByName(sessionName, sessions.all)
        if (!ref) {
            warnings.push({
                source: 'post10KCalendar',
                message: `No conditioning session matches "${sessionName}" (${date}).`,
            })
            continue
        }
        schedule.add(
            date,
            'conditioning',
            'conditioning',
            ref,
            rowPart(row, 'conditioning'),
            'dated',
            str(row.notes)
        )
    }

    // The weekly template covers strength for plans that only describe their
    // week in the table. Cells are prose, so a library name contained in the
    // text counts. A row can name the slot its whole day trains in ("slot":
    // "Morning"), which wins over the default.
    for (const row of arr(doc.weeklyTemplate)) {
        const weekday = weekdayIndex(row.day)
        if (weekday === null) continue
        for (const date of weekdaysBetween(planStart, planEnd, weekday)) {
            for (const ref of matchAllByName(row.strength, workouts.all)) {
                schedule.add(date, 'workout', 'strength', ref, rowPart(row, 'workout'), 'recurring')
            }
        }
    }

    // ── Dated overrides ────────────────────────────────────────────────────────
    // Exceptions to the recurring week — a holiday with no gym access, a match day
    // that replaces the usual session, a deload. Applied last, in document order,
    // so a later override wins over an earlier one covering the same days.
    const {
        applied: overrides,
        refs: overrideRefs,
        problems,
    } = applyOverrides(
        schedule,
        arr(doc.scheduleOverrides),
        {
            workout: workouts.all,
            conditioning: sessions.all,
        },
        toPart
    )
    for (const message of problems) warnings.push({ source: 'scheduleOverrides', message })

    // ── Linked items ───────────────────────────────────────────────────────────
    const items: IPlanItem[] = []
    const pushItems = (
        kind: FitnessPlanKind,
        role: PlanRole,
        resolved: Resolved,
        specs: LibrarySpec[]
    ) => {
        const seen = new Set<string>()
        for (const spec of specs) {
            const key = nameKey(spec.name)
            const ref = resolved.byKey.get(key)
            if (!ref || seen.has(key)) continue
            seen.add(key)
            items.push({
                kind,
                role,
                item: new Types.ObjectId(ref.id),
                label: ref.name,
                created: resolved.created.has(key),
            })
        }
    }
    pushItems('workout', 'strength', workouts, workoutSpecs)
    pushItems('conditioning', 'run', sessions, runSpecs)
    pushItems('conditioning', 'conditioning', sessions, postSpecs)

    // An override can name a workout the plan's own sections never mention — a
    // one-off match-day session, say. Link those too, so the plan still points at
    // everything it will place.
    const linked = new Set(items.map((i) => String(i.item)))
    for (const { kind, role, ref } of overrideRefs) {
        if (linked.has(ref.id)) continue
        linked.add(ref.id)
        items.push({
            kind,
            role,
            item: new Types.ObjectId(ref.id),
            label: ref.name,
            created: false,
        })
    }

    const goal = obj(doc.goal) ?? undefined

    // Replacing keeps the plan's `_id`, so planner entries it already placed stay
    // stamped with it — re-applying then cleanly supersedes them instead of
    // doubling up, which creating a second plan of the same name would do.
    const target = replaceId
        ? await TrainingPlan.findOne({ _id: replaceId, user: userId }).select(
              '_id order items createdExercises'
          )
        : null
    if (replaceId && !target) {
        res.status(404).json({ message: 'The plan you asked to replace no longer exists.' })
        return
    }

    // What this plan put into the libraries. A re-import matches what the first
    // import created, so carry those forward — otherwise replacing a plan would
    // forget it made them, and deleting it couldn't take them back out.
    const madeBefore = new Set(
        (target?.items ?? []).filter((i) => i.created).map((i) => String(i.item))
    )
    for (const i of items) if (madeBefore.has(String(i.item))) i.created = true
    const createdExercises = [
        ...new Set([
            ...(target?.createdExercises ?? []).map(String),
            ...[...exercises.created]
                .map((key) => exercises.byKey.get(key)?.id)
                .filter((id): id is string => !!id),
        ]),
    ].map((id) => new Types.ObjectId(id))
    const last = target
        ? null
        : await TrainingPlan.findOne({ user: userId }).sort({ order: -1 }).select('order')

    const content = {
        user: userId,
        name,
        source: str(doc.source),
        generatedAt: str(doc.generatedAt),
        planStart,
        planEnd,
        goal,
        phases: arr(doc.trainingPhases).map((p, i) => ({
            name: str(p.name) ?? 'Phase',
            ...(phaseRows[i].start ? { start: phaseRows[i].start, end: phaseRows[i].end } : {}),
            dates: str(p.dates),
            focus: str(p.focus),
            conditioning: str(p.conditioning),
            strength: str(p.strength),
            recoveryPriority: str(p.recoveryPriority),
        })),
        weeklyTemplate: arr(doc.weeklyTemplate)
            .map((d) => ({
                day: str(d.day) ?? '',
                strength: str(d.strength),
                conditioning: str(d.conditioning),
            }))
            .filter((d) => d.day !== ''),
        strengthProgression: obj(doc.strengthProgression) ?? undefined,
        readinessRules: strList(doc.readinessRules),
        loads: loadRows.flatMap((l) => {
            const ref = exercises.byKey.get(l.exercise)
            if (!ref) {
                warnings.push({ source: 'loads', message: `No exercise “${l.label}” for its load.` })
                return []
            }
            const { exercise: _key, ...rest } = l
            void _key
            return [{ ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)), exercise: new Types.ObjectId(ref.id) }]
        }),
        items,
        createdExercises,
        schedule: schedule.sorted(),
        overrides,
        // Kept verbatim so exporting can hand the rows back: `overrides` above is
        // a summary for the detail view and can't be read back into rules.
        sourceOverrides: arr(doc.scheduleOverrides),
        warnings,
        appliedAt: null,
        order: target ? target.order : last ? last.order + 1 : 0,
    }

    const plan = target
        ? (await TrainingPlan.findOneAndUpdate(
              { _id: target._id, user: userId },
              { $set: content },
              { new: true }
          ))!
        : await TrainingPlan.create(content)

    // A replaced plan's old placements describe the previous schedule, so clear
    // them: the plan is no longer applied until it's applied again.
    const staleEntries = target
        ? ((await FitnessPlanEntry.deleteMany({ user: userId, plan: plan._id })).deletedCount ?? 0)
        : 0

    res.status(201).json({
        message: `Imported “${plan.name}”`,
        data: plan,
        summary: {
            exercisesCreated: exercises.created.size,
            workoutsCreated: workouts.created.size,
            conditioningCreated: sessions.created.size,
            itemsCreated:
                exercises.created.size +
                workouts.created.size +
                sessions.created.size,
            itemsUpdated:
                exercises.updated.size +
                workouts.updated.size +
                sessions.updated.size,
            replacedPlan: !!target,
            staleEntries,
            itemsLinked: items.length,
            scheduled: plan.schedule.length,
            overrides: overrides.length,
            warnings: warnings.length,
        },
    })
}

// ─── Read / delete ──────────────────────────────────────────────────────────────

/** GET /api/plans — the plan library; the schedule arrays only on request. */
export async function listPlans(req: AuthRequest, res: Response) {
    // The list leaves out each plan's schedule by default — it's long and the
    // cards don't need it. `?schedule=1` keeps it, for callers that have to read
    // every plan's placements at once, such as the overload scan.
    const query = TrainingPlan.find({ user: req.userId }).sort({ order: 1, createdAt: 1 })
    if (req.query.schedule !== '1') query.select('-schedule')
    const plans = await query
    // The planner needs to know how many entries each plan has placed, and the
    // schedule is excluded above, so count entries per plan in one pass.
    const applied = await FitnessPlanEntry.aggregate<{ _id: Types.ObjectId; count: number }>([
        { $match: { user: new Types.ObjectId(req.userId), plan: { $ne: null } } },
        { $group: { _id: '$plan', count: { $sum: 1 } } },
    ])
    const counts = new Map(applied.map((a) => [String(a._id), a.count]))
    res.json({
        message: 'OK',
        data: plans.map((p) => ({
            ...p.toObject(),
            appliedEntries: counts.get(String(p._id)) ?? 0,
        })),
    })
}

/** GET /api/plans/:id — one plan in full, including its schedule. */
export async function getPlan(req: AuthRequest, res: Response) {
    const plan = await TrainingPlan.findOne({ _id: req.params.id, user: req.userId })
    if (!plan) {
        res.status(404).json({ message: 'Plan not found' })
        return
    }
    const appliedEntries = await FitnessPlanEntry.countDocuments({
        user: req.userId,
        plan: plan._id,
    })
    res.json({ message: 'OK', data: { ...plan.toObject(), appliedEntries } })
}

/**
 * GET /api/plans/:id/export — the plan as an import document.
 *
 * Round-trips: the result is the same shape `POST /api/plans/import` accepts, so
 * a plan can be pulled out, edited as a whole and pasted back over itself. The
 * library sections are rebuilt from the libraries as they stand now, so anything
 * tuned by hand since the import comes back tuned. `warnings` lists whatever the
 * rebuild couldn't carry across.
 */
export async function exportPlan(req: AuthRequest, res: Response) {
    const plan = await TrainingPlan.findOne({ _id: req.params.id, user: req.userId })
    if (!plan) {
        res.status(404).json({ message: 'Plan not found' })
        return
    }
    const { document, warnings } = await buildPlanExport(plan)
    res.json({ message: 'OK', data: document, warnings })
}

/** PATCH /api/plans/:id — rename or reorder a plan. */
export async function updatePlan(req: AuthRequest, res: Response) {
    const fields: Record<string, unknown> = {}
    const newName = str(req.body?.name)
    if (newName) fields.name = newName
    if (typeof req.body?.order === 'number') fields.order = req.body.order

    const plan = await TrainingPlan.findOneAndUpdate(
        { _id: req.params.id, user: req.userId },
        { $set: fields },
        { new: true }
    )
    if (!plan) {
        res.status(404).json({ message: 'Plan not found' })
        return
    }
    res.json({ message: 'Saved', data: plan })
}

/**
 * The ids of the given planner entries that have been done — a log exists for
 * their library item on their day. Matches the planner's own tick.
 */
export async function completedEntryIds(
    userId: string,
    entries: {
        _id: Types.ObjectId
        kind: FitnessPlanKind
        date: string
        [k: string]: unknown
    }[]
): Promise<Types.ObjectId[]> {
    if (entries.length === 0) return []
    const dates = [...new Set(entries.map((e) => e.date))]
    const byDate = { user: userId, date: { $in: dates } }
    const [w, c] = await Promise.all([
        WorkoutLog.find(byDate).select('workout date').lean(),
        ConditioningLog.find(byDate).select('session date').lean(),
    ])
    const done = new Set<string>()
    for (const l of w) if (l.workout) done.add(`workout:${l.workout}:${l.date}`)
    for (const l of c) if (l.session) done.add(`conditioning:${l.session}:${l.date}`)
    return entries
        .filter((e) => done.has(`${e.kind}:${e[REF_FIELD[e.kind]]}:${e.date}`))
        .map((e) => e._id)
}

/**
 * Take the library items a deleted plan created back out of the libraries.
 *
 * Only what the import *created* goes — anything it matched was already yours.
 * Of those, an item stays when another plan still links to it, or when a
 * planner entry kept from this plan (a completed session) still points at it.
 * Planner entries still pointing at a removed item go with it; logs keep their
 * snapshot of the name and sets and are just unlinked, so history survives.
 *
 * Exercises aren't plan items, so the plan records the ones it created; a plan
 * imported before that was recorded falls back to exercises created in the few
 * minutes before the plan itself (the import writes them just ahead of it). An
 * exercise another workout still uses stays either way.
 */
async function removePlanLibrary(
    userId: string,
    plan: {
        _id: Types.ObjectId
        items: IPlanItem[]
        createdExercises?: Types.ObjectId[]
        createdAt: Date
    },
    keptEntries: Types.ObjectId[]
): Promise<{ removed: Record<FitnessPlanKind | 'exercise', number>; skipped: number }> {
    const removed = { workout: 0, conditioning: 0, exercise: 0 }
    const created = plan.items.filter((i) => i.created)

    // Items another plan links to, or that a kept planner entry still uses.
    const shared = new Set<string>()
    const others = await TrainingPlan.find({
        user: userId,
        _id: { $ne: plan._id },
        'items.item': { $in: created.map((i) => i.item) },
    })
        .select('items.item')
        .lean()
    for (const o of others) for (const i of o.items) shared.add(String(i.item))
    if (keptEntries.length) {
        const kept = await FitnessPlanEntry.find({ _id: { $in: keptEntries } })
            .select('workout session')
            .lean()
        for (const e of kept)
            for (const id of [e.workout, e.session])
                if (id) shared.add(String(id))
    }

    const byKind: Record<FitnessPlanKind, Types.ObjectId[]> = {
        workout: [],
        conditioning: [],
    }
    const seen = new Set<string>()
    let skipped = 0
    for (const i of created) {
        const id = String(i.item)
        // Mobility / recovery items from older plans: those libraries are gone.
        if (!(i.kind in byKind) || seen.has(id)) continue
        seen.add(id)
        if (shared.has(id)) skipped++
        else byKind[i.kind].push(i.item)
    }

    // The exercises the removed workouts use, before those workouts go.
    const doomedWorkouts = byKind.workout.length
        ? await Workout.find({ _id: { $in: byKind.workout }, user: userId }).lean()
        : []
    const usedByDoomed = new Set(
        doomedWorkouts.flatMap((w) =>
            SESSION_PHASES.flatMap((p) => (w[p] ?? []).map((l) => String(l.exercise)))
        )
    )

    const models = {
        workout: Workout,
        conditioning: ConditioningSession,
    } as const
    for (const kind of FITNESS_PLAN_KINDS) {
        const ids = byKind[kind]
        if (!ids.length) continue
        const r = await (models[kind] as Model<unknown>).deleteMany({
            _id: { $in: ids },
            user: userId,
        })
        removed[kind] = r.deletedCount ?? 0
        // Planner entries still pointing at it would show as a blank.
        await FitnessPlanEntry.deleteMany({ user: userId, [REF_FIELD[kind]]: { $in: ids } })
    }
    // Unlink logs — they keep the name and sets they snapshotted.
    if (byKind.workout.length)
        await WorkoutLog.updateMany(
            { user: userId, workout: { $in: byKind.workout } },
            { $set: { workout: null } }
        )
    if (byKind.conditioning.length)
        await unlinkSessionLogs(userId, byKind.conditioning)

    // Exercises the plan created that nothing left in the library uses.
    let madeExercises: string[]
    if (plan.createdExercises?.length) {
        madeExercises = plan.createdExercises.map(String)
    } else {
        const before = new Date(plan.createdAt.getTime() - 5 * 60 * 1000)
        const recent = await Exercise.find({
            user: userId,
            _id: { $in: [...usedByDoomed] },
            createdAt: { $gte: before, $lte: plan.createdAt },
        })
            .select('_id')
            .lean()
        madeExercises = recent.map((e) => String(e._id))
    }
    if (madeExercises.length) {
        const stillUsed = await Workout.find({
            user: userId,
            $or: SESSION_PHASES.map((p) => ({ [`${p}.exercise`]: { $in: madeExercises } })),
        }).lean()
        const inUse = new Set(
            stillUsed.flatMap((w) =>
                SESSION_PHASES.flatMap((p) => (w[p] ?? []).map((l) => String(l.exercise)))
            )
        )
        const gone = madeExercises.filter((id) => !inUse.has(id))
        skipped += madeExercises.length - gone.length
        if (gone.length) {
            const r = await Exercise.deleteMany({ user: userId, _id: { $in: gone } })
            removed.exercise = r.deletedCount ?? 0
        }
    }

    return { removed, skipped }
}

/**
 * DELETE /api/plans/:id — remove a plan and the planner entries it placed.
 *
 * `?keepCompleted=1` keeps the entries that have already been done, so the
 * planner's history survives the plan. They lose their `plan` stamp and become
 * ordinary hand-placed entries — the plan they pointed at is gone.
 *
 * `?removeLibrary=1` also takes out the library items the plan created (see
 * `removePlanLibrary`). Without it they stay, as they always have.
 */
export async function deletePlan(req: AuthRequest, res: Response) {
    const plan = await TrainingPlan.findOneAndDelete({ _id: req.params.id, user: req.userId })
    if (!plan) {
        res.status(404).json({ message: 'Plan not found' })
        return
    }
    const flag = (v: unknown) => v === '1' || v === 'true'
    const done = await clearDeletedPlan(req.userId!, plan, flag(req.query.keepCompleted), flag(req.query.removeLibrary))

    res.json({
        message: `Deleted “${plan.name}”`,
        data: plan,
        removedEntries: done.removedEntries,
        keptEntries: done.keptEntries,
        ...(done.library ? { removedLibrary: done.library.removed, keptLibrary: done.library.skipped } : {}),
    })
}

/**
 * What goes with a plan once its document is deleted: the planner entries it
 * placed (bar completed ones, when kept) and, when asked, the library items it
 * created. Shared by the single and bulk deletes.
 */
async function clearDeletedPlan(
    userId: string,
    plan: Parameters<typeof removePlanLibrary>[1],
    keepCompleted: boolean,
    removeLibrary: boolean
) {
    let kept: Types.ObjectId[] = []
    if (keepCompleted) {
        const placed = await FitnessPlanEntry.find({ user: userId, plan: plan._id })
            .select('kind date workout session')
            .lean()
        kept = await completedEntryIds(userId, placed)
        if (kept.length > 0)
            await FitnessPlanEntry.updateMany({ _id: { $in: kept } }, { $set: { plan: null } })
    }

    // Kept entries no longer carry the plan's stamp, so this leaves them be.
    const { deletedCount } = await FitnessPlanEntry.deleteMany({ user: userId, plan: plan._id })

    const library = removeLibrary ? await removePlanLibrary(userId, plan, kept) : null
    return { removedEntries: deletedCount ?? 0, keptEntries: kept.length, library }
}

/**
 * POST /api/plans/bulk-delete — body `{ ids, keepCompleted?, removeLibrary? }`.
 * Each plan goes as a single delete would; completed planner entries are kept
 * unless `keepCompleted` is false.
 */
export async function bulkDeletePlans(req: AuthRequest, res: Response) {
    const ids = readBulkIds(req.body)
    if (!ids) {
        res.status(400).json({ message: 'Send the ids to delete' })
        return
    }
    const keepCompleted = req.body.keepCompleted !== false
    const removeLibrary = req.body.removeLibrary === true
    const plans = await TrainingPlan.find({ user: req.userId, _id: { $in: ids } })
    let removedEntries = 0
    let keptEntries = 0
    // Every ticked plan goes before any is cleared, so an item one of them
    // created isn't kept just because another ticked plan also uses it.
    await TrainingPlan.deleteMany({ user: req.userId, _id: { $in: plans.map((p) => p._id) } })
    for (const plan of plans) {
        const done = await clearDeletedPlan(req.userId!, plan, keepCompleted, removeLibrary)
        removedEntries += done.removedEntries
        keptEntries += done.keptEntries
    }
    res.json({ message: 'Deleted', data: { deleted: plans.length, removedEntries, keptEntries } })
}

// ─── Apply ──────────────────────────────────────────────────────────────────────

/** Read the subset of kinds to apply, defaulting to all of them. */
function readKinds(raw: unknown): FitnessPlanKind[] {
    if (!Array.isArray(raw)) return [...FITNESS_PLAN_KINDS]
    const picked = raw.filter((k): k is FitnessPlanKind =>
        FITNESS_PLAN_KINDS.includes(k as FitnessPlanKind)
    )
    return picked.length ? picked : [...FITNESS_PLAN_KINDS]
}

/** Set the ref field matching `kind`; the others stay null. */
function refFields(kind: FitnessPlanKind, item: Types.ObjectId) {
    return {
        workout: kind === 'workout' ? item : null,
        session: kind === 'conditioning' ? item : null,
    }
}

/** The FitnessPlanEntry field holding the library reference for a kind. */
const REF_FIELD: Record<FitnessPlanKind, string> = {
    workout: 'workout',
    conditioning: 'session',
}

/**
 * PATCH /api/plans/:id/schedule — move one scheduled session to another slot of
 * its own day. Body: { date, item, from, to }.
 *
 * The plan's schedule is the source of truth, so the fix is recorded there and
 * survives re-applying. When the plan is already on the planner, the entry it
 * placed for that session moves with it — otherwise the two would disagree until
 * the next apply. The moved entry is appended to the end of its new slot, the
 * same as a move made in the planner itself.
 */
export async function movePlanScheduleEntry(req: AuthRequest, res: Response) {
    const body = obj(req.body) ?? {}
    const date = str(body.date)
    const item = str(body.item)
    const from = str(body.from)
    const to = str(body.to)

    if (!date || !DATE_RE.test(date)) {
        res.status(400).json({ message: 'date ("YYYY-MM-DD") is required' })
        return
    }
    if (!item || !Types.ObjectId.isValid(item)) {
        res.status(400).json({ message: 'item (a library item id) is required' })
        return
    }
    const isPart = (p: string | undefined): p is FitnessPlanPart =>
        !!p && FITNESS_PLAN_PARTS.includes(p as FitnessPlanPart)
    if (!isPart(from) || !isPart(to)) {
        res.status(400).json({ message: 'from and to (morning|afternoon|evening) are required' })
        return
    }
    if (from === to) {
        res.status(400).json({ message: 'from and to must be different slots' })
        return
    }

    const plan = await TrainingPlan.findOne({ _id: req.params.id, user: req.userId })
    if (!plan) {
        res.status(404).json({ message: 'Plan not found' })
        return
    }

    const target = plan.schedule.find(
        (e) => e.date === date && e.part === from && String(e.item) === item
    )
    if (!target) {
        res.status(404).json({ message: 'That session is not on this plan’s schedule' })
        return
    }
    target.part = to
    await plan.save()

    // The entry this plan placed for that session, if it's currently applied.
    const placed = await FitnessPlanEntry.findOne({
        user: req.userId,
        plan: plan._id,
        date,
        part: from,
        [REF_FIELD[target.kind]]: new Types.ObjectId(item),
    })
    if (placed) {
        const last = await FitnessPlanEntry.findOne({ user: req.userId, date, part: to }).sort({
            order: -1,
        })
        placed.part = to
        placed.order = last ? last.order + 1 : 0
        await placed.save()
    }

    res.json({
        message: `Moved “${target.label}” to the ${to}`,
        data: plan,
        movedEntry: !!placed,
    })
}

/**
 * POST /api/plans/:id/apply — push the plan's schedule onto the weekly planner.
 *
 * `start`/`end` narrow the window (defaulting to the whole plan) and `kinds`
 * narrows which libraries are placed, so a plan can be rolled out a block at a
 * time. Entries this plan previously placed inside the window are cleared first,
 * which makes applying idempotent; hand-placed entries are left alone. Set
 * `replace` to also clear entries the plan didn't place.
 */
export async function applyPlan(req: AuthRequest, res: Response) {
    const plan = await TrainingPlan.findOne({ _id: req.params.id, user: req.userId })
    if (!plan) {
        res.status(404).json({ message: 'Plan not found' })
        return
    }

    const body = obj(req.body) ?? {}
    const rawStart = str(body.start)
    const rawEnd = str(body.end)
    const start = rawStart && DATE_RE.test(rawStart) ? rawStart : plan.planStart
    const end = rawEnd && DATE_RE.test(rawEnd) ? rawEnd : plan.planEnd
    if (dayMs(end) < dayMs(start)) {
        res.status(400).json({ message: '"end" must not be before "start".' })
        return
    }
    const kinds = readKinds(body.kinds)
    const replace = body.replace === true

    const due = plan.schedule.filter(
        (e) => e.date >= start && e.date <= end && kinds.includes(e.kind)
    )

    // Clear what we're about to re-place so applying twice doesn't duplicate.
    const clearFilter = {
        user: req.userId,
        date: { $gte: start, $lte: end },
        kind: { $in: kinds },
        ...(replace ? {} : { plan: plan._id }),
    }
    // Read first, so applying again keeps where each session was set to be.
    const locate = await usualLocations(req.userId!, due.map((e) => e.item))
    const { deletedCount } = await FitnessPlanEntry.deleteMany(clearFilter)

    // Seed each day+slot's `order` from whatever survived the clear, so plan
    // entries append below anything placed by hand.
    const nextOrder = new Map<string, number>()
    if (due.length > 0) {
        const survivors = await FitnessPlanEntry.aggregate<{
            _id: { date: string; part: FitnessPlanPart }
            max: number
        }>([
            {
                $match: {
                    user: new Types.ObjectId(req.userId),
                    date: { $gte: start, $lte: end },
                },
            },
            { $group: { _id: { date: '$date', part: '$part' }, max: { $max: '$order' } } },
        ])
        for (const s of survivors) nextOrder.set(`${s._id.date}|${s._id.part}`, s.max + 1)
    }

    const docs = due.map((e) => {
        const key = `${e.date}|${e.part}`
        const order = nextOrder.get(key) ?? 0
        nextOrder.set(key, order + 1)
        return {
            user: req.userId,
            date: e.date,
            part: e.part,
            kind: e.kind,
            ...refFields(e.kind, e.item),
            location: locate(e.date, e.item),
            plan: plan._id,
            ...(e.originKey ? { originKey: e.originKey } : {}),
            order,
        }
    })

    if (docs.length > 0) await FitnessPlanEntry.insertMany(docs)
    plan.appliedAt = new Date()
    await plan.save()

    res.json({
        message: `Applied ${docs.length} session(s) from “${plan.name}”`,
        data: {
            placed: docs.length,
            removed: deletedCount ?? 0,
            start,
            end,
            kinds,
            // The day the first session actually landed on. A plan can start well
            // after the window's start — or after today — so the planner needs this
            // to open on a week that has something in it.
            firstDate: due.reduce<string | null>(
                (min, e) => (min === null || e.date < min ? e.date : min),
                null
            ),
        },
    })
}

/** DELETE /api/plans/:id/apply — remove every planner entry this plan placed. */
export async function unapplyPlan(req: AuthRequest, res: Response) {
    const plan = await TrainingPlan.findOne({ _id: req.params.id, user: req.userId })
    if (!plan) {
        res.status(404).json({ message: 'Plan not found' })
        return
    }
    const { deletedCount } = await FitnessPlanEntry.deleteMany({ user: req.userId, plan: plan._id })
    plan.appliedAt = null
    await plan.save()
    res.json({
        message: `Removed ${deletedCount ?? 0} planned session(s)`,
        data: { removed: deletedCount ?? 0 },
    })
}
