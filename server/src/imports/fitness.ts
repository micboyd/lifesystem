import { Types, type ClientSession } from 'mongoose'
import {
    DeleteFitnessItemsInput,
    EditFitnessPlannerInput,
    FITNESS_LOCATION_COLOURS,
    MAX_FITNESS_LOCATIONS,
    SaveFitnessLibraryInput,
    type ApplyError,
    type EditFitnessPlannerInputT,
    judging,
    type Change,
    type FitnessLibraryView,
    type FitnessLogView,
    type FitnessPlannerDay,
    type FitnessPlannerEntryView,
    type FitnessPlannerView,
} from '@adminlife/shared'
import Exercise from '../models/Exercise'
import Workout from '../models/Workout'
import ConditioningSession from '../models/ConditioningSession'
import ConditioningGroup from '../models/ConditioningGroup'
import ConditioningLog from '../models/ConditioningLog'
import { unlinkSessionLogs } from '../lib/unlinkSessionLogs'
import WorkoutLog from '../models/WorkoutLog'
import FitnessLocation, { type FitnessLocationColor } from '../models/FitnessLocation'
import FitnessPlanEntry from '../models/FitnessPlanEntry'
import FitnessPlanNote from '../models/FitnessPlanNote'
import TrainingPlan from '../models/TrainingPlan'
import { libraryShapes, previewLibraryImport, readLibraryWithIds, runLibraryImport, type LibraryKind } from '../controllers/fitnessLibraryController'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import { inAmbientTransaction } from '../lib/transaction'
import { runWrite } from './apply'
import { ukToday } from './nutrition'
import { applyResult, nameKey, plain, resolveRef, zodErrors } from './refs'
import { originKey, trackPlanEntries } from '../lib/planScheduleSync'
import { addDays, expandAdds, isRealDate, orderTaker, placeAdds, weekday, type Part } from './placements'

/**
 * The fitness MCP tools' server side. Reads build compact views; writes check
 * every item first, return the changes (a dry run stops there), and a real
 * run writes in one transaction with its audit entry. Library deletes are
 * soft (lib/softDelete); planner entries and flags are removed outright, and
 * the audit entry keeps each removed document whole.
 */

export interface FitnessDeps {
    audit: typeof recordAuditFor
    newAuditId(): string
    today(): string
}

const defaultDeps: FitnessDeps = {
    audit: recordAuditFor,
    newAuditId: () => new Types.ObjectId().toHexString(),
    today: () => ukToday(),
}

type Lean = Record<string, unknown> & { _id: Types.ObjectId; name: string }
const sid = (v: unknown) => String(v)
/** The Monday of the week `date` is in. */
const mondayOf = (date: string) => {
    const [y, m, d] = date.split('-').map(Number)
    return addDays(date, -((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7))
}

/** Every fitness write ends in the shared runWrite (imports/apply). */
const run = <S extends Record<string, unknown>>(...args: Parameters<typeof runWrite<S>>) => runWrite<S>(...args)

// ---------------------------------------------------------------- reads

export async function readFitnessLibrary(userId: string, q: { scope: 'strength' | 'conditioning' | 'both'; query?: string }): Promise<FitnessLibraryView> {
    return (await readLibraryWithIds(userId, q.scope, q.query)) as unknown as FitnessLibraryView
}

export async function readFitnessPlanner(userId: string, q: { start: string; end: string; details: boolean }): Promise<FitnessPlannerView> {
    const range = { $gte: q.start, $lte: q.end }
    const [entries, notes, workoutLogs, sessionLogs, locations] = await Promise.all([
        FitnessPlanEntry.find({ user: userId, date: range, kind: { $in: ['workout', 'conditioning'] } })
            .sort({ date: 1, order: 1, createdAt: 1 })
            .populate('workout', q.details ? 'name duration level warmUp.exercise main.exercise coolDown.exercise' : 'name duration level')
            .populate('session', 'name duration level category dayRole')
            .lean(),
        FitnessPlanNote.find({ user: userId, date: { $gte: mondayOf(q.start), $lte: q.end } }).sort({ date: 1 }).lean(),
        WorkoutLog.find({ user: userId, date: range }).sort({ date: 1, createdAt: 1 }).lean(),
        ConditioningLog.find({ user: userId, date: range }).sort({ date: 1, createdAt: 1 }).lean(),
        FitnessLocation.find({ user: userId }).sort({ createdAt: 1 }).lean(),
    ])
    const locationName = new Map(locations.map((l) => [sid(l._id), l.name]))
    const planIds = [...new Set(entries.map((e) => e.plan).filter(Boolean).map(sid))]
    type PlanLite = { _id: Types.ObjectId; name: string; planStart: string; planEnd: string; phases?: { name: string; start?: string; end?: string }[]; loads?: { exercise: Types.ObjectId; label: string; from: string; to?: string; weightKg?: number; sets?: number; reps?: number; notes?: string }[] }
    const planDocs = await TrainingPlan.find({ user: userId, $or: [{ _id: { $in: planIds } }, { planStart: { $lte: q.end }, planEnd: { $gte: q.start } }] })
        .select('name planStart planEnd phases loads order')
        .sort({ order: 1 })
        .lean<PlanLite[]>()
    const plans = new Map(planDocs.map((p) => [sid(p._id), p.name]))
    const planById = new Map(planDocs.map((p) => [sid(p._id), p]))
    const loadsOf = (p: PlanLite) => (p.loads ?? []).map((l) => ({ ...l, exercise: sid(l.exercise) }))
    /** The plan a day answers to: the entry's own, else the first plan covering it. */
    const planFor = (date: string, own: unknown) => (own ? planById.get(sid(own)) : undefined) ?? planDocs.find((p) => p.planStart <= date && date <= p.planEnd)

    const days = new Map<string, FitnessPlannerDay>()
    for (let d = q.start; d <= q.end; d = addDays(d, 1)) days.set(d, { date: d, weekday: weekday(d), entries: [], logs: [] })

    const partRank = { morning: 0, afternoon: 1, evening: 2 } as const
    for (const e of entries) {
        const item = (e.kind === 'workout' ? e.workout : e.session) as unknown as (Lean & { duration?: number; level?: string; category?: string; dayRole?: string }) | null
        if (!item) continue // its library item was deleted: the app hides it too
        const view: FitnessPlannerEntryView = {
            id: sid(e._id),
            part: e.part,
            kind: e.kind,
            itemId: sid(item._id),
            name: item.name,
            ...(item.duration ? { duration: item.duration } : {}),
            ...(item.level ? { level: item.level } : {}),
            ...(item.category ? { category: item.category } : {}),
            ...(item.dayRole ? { dayRole: item.dayRole } : {}),
            ...(e.skipped ? { skipped: true, ...(e.skipReason ? { skipReason: e.skipReason } : {}) } : {}),
            ...(e.plan && plans.has(sid(e.plan)) ? { plan: plans.get(sid(e.plan)) } : {}),
            ...(e.location && locationName.has(sid(e.location)) ? { location: locationName.get(sid(e.location)) } : {}),
            ...(e.garmin ? { onGarmin: true } : {}),
        }
        const plan = planFor(e.date, e.plan)
        const phase = plan ? judging.trainingPlans.phaseOn(plan.phases ?? [], e.date) : null
        if (phase) view.phase = phase.name
        if (q.details && plan && e.kind === 'workout' && plan.loads?.length) {
            const w = item as unknown as { warmUp?: { exercise: unknown }[]; main?: { exercise: unknown }[]; coolDown?: { exercise: unknown }[] }
            const ids = [...(w.warmUp ?? []), ...(w.main ?? []), ...(w.coolDown ?? [])].map((x) => sid(x.exercise))
            const on = judging.trainingPlans.loadsOn(loadsOf(plan), e.date, ids)
            if (on.size)
                view.loads = [...on.values()].map((l) => ({
                    exercise: l.label,
                    ...(l.weightKg !== undefined ? { weight_kg: l.weightKg } : {}),
                    ...(l.sets !== undefined ? { sets: l.sets } : {}),
                    ...(l.reps !== undefined ? { reps: l.reps } : {}),
                    ...(l.notes ? { notes: l.notes } : {}),
                }))
        }
        days.get(e.date)?.entries.push(view)
    }
    for (const day of days.values()) day.entries.sort((a, b) => partRank[a.part] - partRank[b.part])

    for (const l of workoutLogs) {
        const view: FitnessLogView = {
            id: sid(l._id),
            kind: 'workout',
            name: l.name,
            ...(l.workout ? { itemId: sid(l.workout) } : {}),
            ...(l.durationMin ? { durationMin: l.durationMin } : {}),
            ...(l.feel ? { feel: l.feel } : {}),
            ...(l.notes ? { notes: l.notes } : {}),
            ...(q.details
                ? { exercises: (l.exercises ?? []).map((x) => ({ name: x.name, ...(x.loggedSets?.length ? { sets: x.loggedSets.map((s) => ({ weight: s.weight, reps: s.reps })) } : {}) })) }
                : {}),
        }
        days.get(l.date)?.logs.push(view)
    }
    for (const l of sessionLogs) {
        days.get(l.date)?.logs.push({
            id: sid(l._id),
            kind: 'conditioning',
            name: l.name,
            ...(l.session ? { itemId: sid(l.session) } : {}),
            ...(l.duration ? { durationMin: l.duration } : {}),
            ...(l.rpe ? { rpe: l.rpe } : {}),
            ...(l.notes ? { notes: l.notes } : {}),
        })
    }

    const weekNotes: FitnessPlannerView['weekNotes'] = []
    for (const n of notes) {
        if (n.scope === 'week') weekNotes.push({ id: sid(n._id), week: n.date, color: n.color, label: n.label })
        else {
            const day = days.get(n.date)
            if (day) day.note = { id: sid(n._id), color: n.color, label: n.label }
        }
    }
    return { start: q.start, end: q.end, locations: locations.map((l) => ({ id: sid(l._id), name: l.name, color: l.color })), weekNotes, days: [...days.values()] }
}

// ---------------------------------------------------------------- save_fitness_library

const ENTITY: Record<LibraryKind, string> = {
    exercises: 'Exercise',
    workouts: 'Workout',
    categories: 'ConditioningGroup',
    sessions: 'ConditioningSession',
}

/**
 * Add or edit library items, through the same import the app's library
 * backup uses (matched by name, ids kept), in add or merge mode only: this
 * never removes anything.
 */
export async function applySaveFitnessLibrary(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: FitnessDeps = defaultDeps) {
    const parsed = SaveFitnessLibraryInput.safeParse(payload)
    if (!parsed.success) return applyResult({ errors: zodErrors(parsed.error), warnings: [], changes: [] }, opts)
    const { mode, ...lists } = parsed.data
    if (!lists.exercises && !lists.workouts && !lists.categories && !lists.sessions)
        return applyResult({ errors: [{ path: '', message: 'Send at least one of exercises, workouts, categories or sessions.' }], warnings: [], changes: [] }, opts)

    const strip = (items?: Record<string, unknown>[]) =>
        items?.map((item) => {
            const rest = { ...item }
            delete rest.id // ids come from get_fitness_library; the import matches by name
            return rest
        })
    const body = {
        scope: 'both',
        mode,
        today: deps.today(),
        file: {
            strength: { ...(lists.exercises ? { exercises: strip(lists.exercises) } : {}), ...(lists.workouts ? { workouts: strip(lists.workouts) } : {}) },
            conditioning: { ...(lists.categories ? { categories: strip(lists.categories) } : {}), ...(lists.sessions ? { sessions: strip(lists.sessions) } : {}) },
        },
    }
    const preview = await previewLibraryImport(ctx.userId, body)
    if (!preview.ok) return applyResult({ errors: [{ path: '', message: preview.message }], warnings: [], changes: [] }, opts)

    const shapes = await libraryShapes(ctx.userId)
    const changes: Change[] = []
    let unchanged = 0
    for (const kind of Object.keys(ENTITY) as LibraryKind[]) {
        for (const r of preview.rows[kind] ?? []) {
            const action = preview.action(kind, r)
            if (action === 'add') changes.push({ op: 'create', entity: ENTITY[kind], key: r.name, ...(r.locked ? { after: { note: r.locked } } : {}) })
            else if (action === 'update') changes.push({ op: 'update', entity: ENTITY[kind], id: r.ref, key: r.name, before: (shapes.get(r.ref) ?? {}) as Record<string, unknown> })
            else if (r.status === 'same' || r.status === 'changed') unchanged++
        }
    }
    const warnings = [...preview.warnings]
    if (mode === 'add') {
        const skipped = (Object.keys(ENTITY) as LibraryKind[]).flatMap((k) => (preview.rows[k] ?? []).filter((r) => r.status === 'changed').map((r) => r.name))
        if (skipped.length) warnings.push(`Already in the library and left as they are (mode "add"): ${skipped.join(', ')}.`)
    }
    return run(
        ctx,
        'fitness.save_library',
        { errors: [], warnings, changes, extra: { unchanged } },
        opts,
        deps,
        async () => {
            const out = await runLibraryImport(ctx.userId, body)
            if (!out.ok) throw new Error(out.message)
            for (const w of out.warnings) if (!warnings.includes(w)) warnings.push(w)
            return new Map()
        },
        // The app's import code doesn't take a session; every write in it joins this transaction.
        inAmbientTransaction
    )
}

// ---------------------------------------------------------------- edit_fitness_planner

type LocationLean = { _id: Types.ObjectId; name: string; color: FitnessLocationColor }

/**
 * The places the user trains, as they'll be once these edits are made (so the
 * same call's entries can name them), and the write that makes them.
 */
async function editLocations(
    userId: string,
    held: LocationLean[],
    edits: NonNullable<EditFitnessPlannerInputT['locations']>,
    out: { errors: ApplyError[]; warnings: string[]; changes: Change[] }
) {
    const { errors, warnings, changes } = out
    let locations = held.map((l) => ({ ...l }))
    const removed: Types.ObjectId[] = []
    const seen = new Set<string>()
    for (const [i, u] of edits.entries()) {
        const path = `locations.${i}`
        const found = resolveRef(locations, u.location, 'location')
        const isNew = !found.item && !locations.some((l) => nameKey(l.name) === nameKey(u.location)) && !Types.ObjectId.isValid(u.location.trim())
        if (!found.item && (!isNew || u.rename || u.remove)) {
            errors.push({ path: `${path}.location`, message: found.error! })
            continue
        }
        const id = sid(found.item?._id ?? nameKey(u.location))
        if (seen.has(id)) {
            errors.push({ path: `${path}.location`, message: `“${u.location}” is in the list twice.` })
            continue
        }
        seen.add(id)
        if (found.item && u.remove) {
            const l = found.item
            locations = locations.filter((x) => x !== l)
            removed.push(l._id)
            const n = await FitnessPlanEntry.countDocuments({ user: userId, location: l._id })
            if (n) warnings.push(`${n} planner ${n === 1 ? 'entry' : 'entries'} at “${l.name}” will be left without a location.`)
            changes.push({ op: 'delete', entity: 'FitnessLocation', id, key: l.name, before: { name: l.name, color: l.color } })
            continue
        }
        const name = (u.rename ?? found.item?.name ?? u.location).trim()
        if (name.length > 40) errors.push({ path: `${path}.location`, message: 'A location’s name is at most 40 characters.' })
        if (locations.some((l) => l !== found.item && nameKey(l.name) === nameKey(name))) {
            errors.push({ path: `${path}.rename`, message: `There is already a location called “${name}”.` })
            continue
        }
        if (!found.item) {
            const color = u.color ?? FITNESS_LOCATION_COLOURS.find((c) => !locations.some((l) => l.color === c)) ?? 'blue'
            const added = { _id: new Types.ObjectId(), name, color }
            locations.push(added)
            changes.push({ op: 'create', entity: 'FitnessLocation', id: sid(added._id), key: name, after: { name, color } })
            continue
        }
        const l = found.item
        const before = { name: l.name, color: l.color }
        const after = { name, color: u.color ?? l.color }
        if (before.name === after.name && before.color === after.color) {
            warnings.push(`“${l.name}” is already like that.`)
            continue
        }
        Object.assign(l, after)
        changes.push({ op: 'update', entity: 'FitnessLocation', id, key: before.name, before, after })
    }
    if (locations.length > MAX_FITNESS_LOCATIONS) errors.push({ path: 'locations', message: `That makes ${locations.length} locations; the most is ${MAX_FITNESS_LOCATIONS}.` })

    const was = new Map(held.map((l) => [sid(l._id), l]))
    const write = async (session: ClientSession) => {
        if (removed.length) {
            await FitnessLocation.deleteMany({ user: userId, _id: { $in: removed } }, { session })
            await FitnessPlanEntry.updateMany({ user: userId, location: { $in: removed } }, { $set: { location: null } }, { session })
        }
        for (const { _id, name, color } of locations) {
            const old = was.get(sid(_id))
            if (!old) await FitnessLocation.create([{ _id, user: userId, name, color }], { session })
            else if (old.name !== name || old.color !== color) await FitnessLocation.updateOne({ _id, user: userId }, { $set: { name, color } }, { session })
        }
    }
    return { locations, write }
}

export async function applyEditFitnessPlanner(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: FitnessDeps = defaultDeps) {
    const parsed = EditFitnessPlannerInput.safeParse(payload)
    if (!parsed.success) return applyResult({ errors: zodErrors(parsed.error), warnings: [], changes: [] }, opts)
    const input = parsed.data
    const userId = ctx.userId
    const errors: ApplyError[] = []
    const warnings: string[] = []
    const changes: Change[] = []
    if (!input.add?.length && !input.update?.length && !input.remove?.length && !input.notes?.length && !input.locations?.length)
        return applyResult({ errors: [{ path: '', message: 'Send at least one of add, update, remove, notes or locations.' }], warnings, changes }, opts)

    const validId = (s: string) => /^[a-f0-9]{24}$/i.test(s)
    const touchedIds = [...(input.update ?? []).map((u) => u.id), ...(input.remove ?? [])].filter(validId)
    const needItems = !!input.add?.length || !!input.update?.some((u) => u.replace)
    const needPlans = !!input.add?.some((a) => a.plan) || !!input.update?.some((u) => typeof u.plan === 'string')

    const placements = expandAdds(input.add ?? [], 'add', errors, warnings)
    if (!placements) return applyResult({ errors, warnings, changes }, opts)

    const dates = new Set<string>([...placements.map((a) => a.date), ...(input.update ?? []).flatMap((u) => (u.date ? [u.date] : []))])
    const [workouts, sessions, plans, touched] = await Promise.all([
        needItems ? Workout.find({ user: userId }).select('name').lean<Lean[]>() : Promise.resolve([] as Lean[]),
        needItems ? ConditioningSession.find({ user: userId }).select('name').lean<Lean[]>() : Promise.resolve([] as Lean[]),
        needPlans ? TrainingPlan.find({ user: userId }).select('name planStart planEnd').lean<(Lean & { planStart: string; planEnd: string })[]>() : Promise.resolve([] as (Lean & { planStart: string; planEnd: string })[]),
        touchedIds.length ? FitnessPlanEntry.find({ user: userId, _id: { $in: touchedIds } }).populate('workout', 'name').populate('session', 'name').lean() : Promise.resolve([]),
    ])
    for (const e of touched) dates.add(e.date)
    const onDates = dates.size ? await FitnessPlanEntry.find({ user: userId, date: { $in: [...dates] } }).select('date part order kind workout session plan originKey').lean() : []
    const takeOrder = orderTaker(onDates)
    const byId = new Map(touched.map((e) => [sid(e._id), e]))
    const entryName = (e: (typeof touched)[number]) => ((e.kind === 'workout' ? e.workout : e.session) as unknown as Lean | null)?.name ?? '(deleted item)'
    const planName = new Map(plans.map((p) => [sid(p._id), p.name]))

    const heldLocations = await FitnessLocation.find({ user: userId }).sort({ createdAt: 1 }).lean<LocationLean[]>()
    const { locations, write: writeLocations } = await editLocations(userId, heldLocations, input.locations ?? [], { errors, warnings, changes })
    const locationName = new Map([...heldLocations, ...locations].map((l) => [sid(l._id), l.name]))

    type Op =
        | { kind: 'create'; doc: Record<string, unknown> }
        | { kind: 'update'; id: string; set: Record<string, unknown> }
        | { kind: 'remove'; ids: string[] }
        | { kind: 'note'; scope: 'day' | 'week'; date: string; color: string; label: string }
        | { kind: 'noteRemove'; ids: string[] }
    const ops: Op[] = []

    const placed = await placeAdds({ userId, placements, path: 'add', workouts, sessions, plans, locations, onDates, takeOrder, today: deps.today(), errors, warnings })
    for (const doc of placed.docs) ops.push({ kind: 'create', doc })
    changes.push(...placed.changes)

    const removing = new Set(input.remove ?? [])
    const updated = new Set<string>()
    input.update?.forEach((u, i) => {
        const path = `update.${i}`
        const e = byId.get(u.id)
        if (!e) return errors.push({ path: `${path}.id`, message: `No planner entry has the id ${u.id}.` })
        if (removing.has(u.id)) return errors.push({ path: `${path}.id`, message: 'This entry is also in "remove".' })
        if (updated.has(u.id)) return errors.push({ path: `${path}.id`, message: 'This entry is updated twice.' })
        updated.add(u.id)
        if (u.date && !isRealDate(u.date)) return errors.push({ path: `${path}.date`, message: `${u.date} is not a real date.` })
        const set: Record<string, unknown> = {}
        const before: Record<string, unknown> = {}
        const date = u.date ?? e.date
        const part = (u.part ?? e.part) as Part
        if (date !== e.date || part !== e.part) {
            Object.assign(set, { date, part, order: takeOrder(date, part) })
            Object.assign(before, { date: e.date, part: e.part })
        }
        if (u.replace) {
            const r = u.replace
            if (!!r.workout === !!r.session) return errors.push({ path: `${path}.replace`, message: 'Give either "workout" or "session".' })
            const kind = r.workout ? 'workout' : 'conditioning'
            const found = r.workout ? resolveRef(workouts, r.workout, 'workout') : resolveRef(sessions, r.session!, 'session')
            if (!found.item) return errors.push({ path: `${path}.replace.${r.workout ? 'workout' : 'session'}`, message: found.error! })
            const current = e.kind === 'workout' ? e.workout : e.session
            if (kind !== e.kind || sid((current as unknown as Lean | null)?._id) !== sid(found.item._id)) {
                Object.assign(set, { kind, workout: kind === 'workout' ? found.item._id : null, session: kind === 'conditioning' ? found.item._id : null })
                before.name = entryName(e)
                // The new item has its own warnings to accept, if any.
                if (e.ignoreClash) set.ignoreClash = false
                if (e.ignoreOverload) set.ignoreOverload = false
            }
        }
        if (u.plan !== undefined) {
            let plan: string | null = null
            if (u.plan !== null) {
                const fp = resolveRef(plans, u.plan, 'training plan')
                if (!fp.item) return errors.push({ path: `${path}.plan`, message: fp.error! })
                plan = sid(fp.item._id)
            }
            if (plan !== (e.plan ? sid(e.plan) : null)) {
                set.plan = plan
                before.plan = e.plan ? (planName.get(sid(e.plan)) ?? sid(e.plan)) : null
                // An entry joining a plan is known by where it is now.
                if (plan && !e.originKey) {
                    const item = (e.kind === 'workout' ? e.workout : e.session) as unknown as Lean | null
                    if (item) set.originKey = originKey({ plan, kind: e.kind, item: sid(item._id), part: e.part, date: e.date })
                }
            }
        }
        if (u.location !== undefined) {
            let location: Types.ObjectId | null = null
            if (u.location !== null) {
                const fl = resolveRef(locations, u.location, 'location')
                if (!fl.item) return errors.push({ path: `${path}.location`, message: fl.error! })
                location = fl.item._id
            }
            if (sid(location) !== sid(e.location ?? null)) {
                set.location = location
                before.location = e.location ? (locationName.get(sid(e.location)) ?? null) : null
            }
        }
        const flag = (field: 'skipped' | 'ignoreClash' | 'ignoreOverload', v: boolean | undefined) => {
            if (v === undefined || v === e[field]) return
            set[field] = v
            before[field] = e[field]
        }
        flag('skipped', u.skipped)
        flag('ignoreClash', u.ignore_clash)
        flag('ignoreOverload', u.ignore_overload)
        const skipped = u.skipped ?? e.skipped
        const reason = u.skip_reason !== undefined ? u.skip_reason.trim() : skipped ? e.skipReason : ''
        if (reason !== e.skipReason) {
            set.skipReason = reason
            before.skipReason = e.skipReason
        }
        if (!Object.keys(set).length) return warnings.push(`“${entryName(e)}” on ${e.date} is already like that.`)
        ops.push({ kind: 'update', id: u.id, set })
        const after: Record<string, unknown> = { ...set }
        delete after.order
        delete after.originKey
        if (set.workout !== undefined || set.session !== undefined) {
            const id = sid(set.workout ?? set.session)
            after.name = [...workouts, ...sessions].find((x) => sid(x._id) === id)?.name
            delete after.workout
            delete after.session
        }
        if (set.location) after.location = locationName.get(sid(set.location))
        if (typeof set.plan === 'string') after.plan = planName.get(set.plan)
        changes.push({ op: 'update', entity: 'FitnessPlanEntry', id: u.id, key: `${e.date} ${e.part}: ${entryName(e)}`, before, after })
    })

    const removeIds: string[] = []
    input.remove?.forEach((rid, i) => {
        const e = byId.get(rid)
        if (!e) return errors.push({ path: `remove.${i}`, message: `No planner entry has the id ${rid}.` })
        if (removeIds.includes(rid)) return
        removeIds.push(rid)
        changes.push({ op: 'delete', entity: 'FitnessPlanEntry', id: rid, key: `${e.date} ${e.part}: ${entryName(e)}${e.skipped ? ' (skipped)' : ''}`, before: plain(e) })
    })
    const onGarmin = removeIds.filter((rid) => byId.get(rid)?.garmin).length
    if (onGarmin) warnings.push(`${onGarmin} of the removed ${onGarmin === 1 ? 'entry is' : 'entries are'} on the Garmin calendar and will come off the watch too.`)

    if (input.notes?.length) {
        const existing = await FitnessPlanNote.find({ user: userId, $or: input.notes.map((n) => ({ scope: n.scope, date: n.date })) }).lean()
        const seen = new Set<string>()
        input.notes.forEach((n, i) => {
            const path = `notes.${i}`
            const k = `${n.scope}|${n.date}`
            if (seen.has(k)) return errors.push({ path, message: `The ${n.scope} note for ${n.date} is in the list twice.` })
            seen.add(k)
            if (!isRealDate(n.date)) return errors.push({ path: `${path}.date`, message: `${n.date} is not a real date.` })
            if (n.scope === 'week' && mondayOf(n.date) !== n.date) return errors.push({ path: `${path}.date`, message: `A week note goes on the week’s Monday (${mondayOf(n.date)}).` })
            const ex = existing.find((x) => x.scope === n.scope && x.date === n.date)
            const key = `${n.scope} ${n.date}`
            if (n.remove) {
                if (!ex) return warnings.push(`There is no ${n.scope} note on ${n.date} to remove.`)
                ops.push({ kind: 'noteRemove', ids: [sid(ex._id)] })
                return changes.push({ op: 'delete', entity: 'FitnessPlanNote', id: sid(ex._id), key, before: plain(ex) })
            }
            const color = n.color ?? ex?.color ?? 'coral'
            const label = (n.label ?? ex?.label ?? '').trim()
            if (ex && ex.color === color && ex.label === label) return warnings.push(`The ${n.scope} note on ${n.date} is already like that.`)
            ops.push({ kind: 'note', scope: n.scope, date: n.date, color, label })
            changes.push(ex ? { op: 'update', entity: 'FitnessPlanNote', id: sid(ex._id), key, before: { color: ex.color, label: ex.label }, after: { color, label } } : { op: 'create', entity: 'FitnessPlanNote', key, after: { color, label } })
        })
    }
    if (removeIds.length) ops.push({ kind: 'remove', ids: removeIds }) // last: it can reach Garmin, which a rollback can't undo

    return run(ctx, 'fitness.edit_planner', { errors, warnings, changes }, opts, deps, async (session) => {
        const removed = new Map<string, Record<string, unknown>>()
        // Plan entries this touches carry their change into the plan's schedule.
        const track = await trackPlanEntries(userId, { _id: { $in: touchedIds } }, session)
        const created: Types.ObjectId[] = []
        await writeLocations(session) // first, so entries can use a new one
        for (const op of ops) {
            switch (op.kind) {
                case 'create':
                    created.push(...(await FitnessPlanEntry.create([op.doc], { session })).map((d) => d._id as Types.ObjectId))
                    break
                case 'update':
                    await FitnessPlanEntry.updateOne({ _id: op.id, user: userId }, { $set: op.set }, { session })
                    break
                case 'note':
                    await FitnessPlanNote.findOneAndUpdate(
                        { user: userId, scope: op.scope, date: op.date },
                        { $set: { color: op.color, label: op.label }, $setOnInsert: { user: userId, scope: op.scope, date: op.date } },
                        { upsert: true, setDefaultsOnInsert: true, session }
                    )
                    break
                case 'noteRemove':
                    for (const d of await FitnessPlanNote.find({ user: userId, _id: { $in: op.ids } }).session(session).lean()) removed.set(sid(d._id), plain(d))
                    await FitnessPlanNote.deleteMany({ user: userId, _id: { $in: op.ids } }, { session })
                    break
                case 'remove':
                    for (const d of await FitnessPlanEntry.find({ user: userId, _id: { $in: op.ids } }).session(session).lean()) removed.set(sid(d._id), plain(d))
                    await FitnessPlanEntry.deleteMany({ user: userId, _id: { $in: op.ids } }, { session })
                    break
            }
        }
        await track.sync({ _id: { $in: created } })
        return removed
    })
}

// ---------------------------------------------------------------- delete_fitness_items

/**
 * Delete library items as the app does: an exercise comes out of every
 * workout that uses it; a session's logs are unlinked (they keep their
 * snapshot); a category's sessions are left without one. Workouts' logs keep
 * theirs too, and planner entries of a deleted item are hidden, as in the app.
 */
export async function applyDeleteFitnessItems(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: FitnessDeps = defaultDeps) {
    const parsed = DeleteFitnessItemsInput.safeParse(payload)
    if (!parsed.success) return applyResult({ errors: zodErrors(parsed.error), warnings: [], changes: [] }, opts)
    const input = parsed.data
    const userId = ctx.userId
    if (!input.exercises?.length && !input.workouts?.length && !input.sessions?.length && !input.categories?.length)
        return applyResult({ errors: [{ path: '', message: 'Name at least one exercise, workout, session or category.' }], warnings: [], changes: [] }, opts)

    const [exercises, workouts, sessions, categories] = await Promise.all([
        Exercise.find({ user: userId }).lean<Lean[]>(),
        Workout.find({ user: userId }).lean<Lean[]>(),
        ConditioningSession.find({ user: userId }).lean<Lean[]>(),
        ConditioningGroup.find({ user: userId }).lean<Lean[]>(),
    ])
    const errors: ApplyError[] = []
    const warnings: string[] = []
    const changes: Change[] = []
    const pick = (list: Lean[], refs: string[] | undefined, field: string, label: string, entity: string) => {
        const out = new Map<string, Lean>()
        refs?.forEach((ref, i) => {
            const r = resolveRef(list, ref, label)
            if (!r.item) errors.push({ path: `${field}.${i}`, message: r.error! })
            else out.set(sid(r.item._id), r.item)
        })
        for (const d of out.values()) changes.push({ op: 'delete', entity, id: sid(d._id), key: d.name, before: plain(d) })
        return out
    }
    const exGo = pick(exercises, input.exercises, 'exercises', 'exercise', 'Exercise')
    const woGo = pick(workouts, input.workouts, 'workouts', 'workout', 'Workout')
    const seGo = pick(sessions, input.sessions, 'sessions', 'session', 'ConditioningSession')
    const caGo = pick(categories, input.categories, 'categories', 'category', 'ConditioningGroup')
    if (errors.length) return applyResult({ errors, warnings, changes: [] }, opts)

    // Workouts that keep going but lose a deleted exercise.
    const phases = ['warmUp', 'main', 'coolDown'] as const
    const exNames = new Map(exercises.map((e) => [sid(e._id), e.name]))
    for (const w of workouts) {
        if (woGo.has(sid(w._id))) continue
        const lost = phases.flatMap((p) => ((w[p] as { exercise: unknown }[]) ?? []).filter((l) => exGo.has(sid(l.exercise))).map((l) => exNames.get(sid(l.exercise))!))
        if (!lost.length) continue
        changes.push({
            op: 'update',
            entity: 'Workout',
            id: sid(w._id),
            key: w.name,
            before: Object.fromEntries(phases.map((p) => [p, plain(w[p] ?? [])])),
            after: { removedExercises: [...new Set(lost)] },
        })
    }
    // Sessions that keep going but lose their category.
    for (const s of sessions) {
        if (seGo.has(sid(s._id)) || !s.group || !caGo.has(sid(s.group))) continue
        changes.push({ op: 'update', entity: 'ConditioningSession', id: sid(s._id), key: s.name, before: { group: sid(s.group) }, after: { group: null } })
    }
    const today = deps.today()
    const [sessionLogs, futureEntries] = await Promise.all([
        seGo.size ? ConditioningLog.countDocuments({ user: userId, session: { $in: [...seGo.keys()] } }) : 0,
        woGo.size || seGo.size
            ? FitnessPlanEntry.find({ user: userId, date: { $gte: today }, $or: [{ workout: { $in: [...woGo.keys()] } }, { session: { $in: [...seGo.keys()] } }] }).select('date garmin').lean()
            : [],
    ])
    if (sessionLogs) warnings.push(`${sessionLogs} conditioning ${sessionLogs === 1 ? 'log keeps' : 'logs keep'} its record but is no longer linked to the session.`)
    if (futureEntries.length) {
        const g = futureEntries.filter((e) => e.garmin).length
        warnings.push(
            `${futureEntries.length} planner ${futureEntries.length === 1 ? 'entry' : 'entries'} from today on use${futureEntries.length === 1 ? 's' : ''} these and will drop off the planner` +
                (g ? `; ${g} ${g === 1 ? 'is' : 'are'} on the Garmin calendar and stay on the watch until removed there or with edit_fitness_planner first.` : '.')
        )
    }
    const extra = { exercises: [...exGo.values()].map((d) => d.name), workouts: [...woGo.values()].map((d) => d.name), sessions: [...seGo.values()].map((d) => d.name), categories: [...caGo.values()].map((d) => d.name) }

    return run(ctx, 'fitness.delete_items', { errors, warnings, changes, extra }, opts, deps, async (session, who) => {
        const removed = new Map<string, Record<string, unknown>>()
        for (const c of changes) if (c.op === 'delete' && c.id) removed.set(c.id, c.before!)
        const o = { session }
        if (exGo.size) {
            const ids = [...exGo.keys()]
            await Exercise.softDeleteMany({ user: userId, _id: { $in: ids } }, who, o)
            await Workout.updateMany({ user: userId }, { $pull: { warmUp: { exercise: { $in: ids } }, main: { exercise: { $in: ids } }, coolDown: { exercise: { $in: ids } } } }, o)
        }
        if (woGo.size) await Workout.softDeleteMany({ user: userId, _id: { $in: [...woGo.keys()] } }, who, o)
        if (seGo.size) {
            const ids = [...seGo.keys()]
            await ConditioningSession.softDeleteMany({ user: userId, _id: { $in: ids } }, who, o)
            await unlinkSessionLogs(userId, ids, session)
        }
        if (caGo.size) {
            const ids = [...caGo.keys()]
            await ConditioningGroup.softDeleteMany({ user: userId, _id: { $in: ids } }, who, o)
            await ConditioningSession.updateMany({ user: userId, group: { $in: ids } }, { $set: { group: null } }, o)
        }
        return removed
    })
}

