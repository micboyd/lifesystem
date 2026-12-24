import { Types } from 'mongoose'
import {
    SaveFitnessLogsInput,
    judging,
    runSeconds,
    type ApplyError,
    type ApplyResult,
    type Change,
    type PersonalBestsView,
    type RunBestView,
} from '@adminlife/shared'
import WorkoutLog, { type IWorkoutLogExercise } from '../models/WorkoutLog'
import ConditioningLog from '../models/ConditioningLog'
import Workout from '../models/Workout'
import ConditioningSession from '../models/ConditioningSession'
import { applyLoggedSets, snapshotExercises, toDuration } from '../controllers/workoutLogController'
import { readRunFields, toCategory } from '../controllers/conditioningLogController'
import { releaseLogActivity } from '../garmin/activities'
import { storedRuns } from '../lib/goalData'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import { newAuditId, runWrite, type WriteDeps } from './apply'
import { ukToday } from './nutrition'
import { applyResult, nameKey, plain, resolveRef, zodErrors } from './refs'

/**
 * save_fitness_logs and get_personal_bests. A log is written the way the app
 * writes one: a workout's lines are snapshotted from the workout with the
 * same helpers, a session's name and category come from the session, and a
 * run's distance and time go through the same reader as the app's form.
 */

const defaultDeps: WriteDeps = { audit: recordAuditFor, newAuditId, today: () => ukToday() }
const sid = (v: unknown) => String(v)
type Named = { _id: Types.ObjectId; name: string }

type Op =
    | { kind: 'createWorkout'; doc: Record<string, unknown> }
    | { kind: 'createSession'; doc: Record<string, unknown> }
    | { kind: 'updateWorkout' | 'updateSession'; id: string; set: Record<string, unknown>; unset: Record<string, 1> }
    | { kind: 'remove'; model: 'workout' | 'conditioning'; id: string }

/** Logged sets by exercise name, laid onto the log's lines by index, as the app sends them. */
function setsByLine(lines: IWorkoutLogExercise[], sent: { exercise: string; sets: { weight_kg?: number; reps?: number }[] }[], label: string, errors: ApplyError[], path: string) {
    const byIndex: ({ weight?: number; reps?: number }[] | null)[] = lines.map((l) => (l.loggedSets ? l.loggedSets.map((s) => ({ weight: s.weight, reps: s.reps })) : null))
    sent.forEach((e, i) => {
        const at = lines.findIndex((l) => nameKey(l.name) === nameKey(e.exercise))
        if (at < 0) return errors.push({ path: `${path}.${i}.exercise`, message: `“${e.exercise}” isn’t a line of ${label}: ${lines.map((l) => l.name).join(', ')}.` })
        byIndex[at] = e.sets.map((s) => ({ ...(s.weight_kg !== undefined ? { weight: s.weight_kg } : {}), ...(s.reps !== undefined ? { reps: s.reps } : {}) }))
    })
    return byIndex.map((x) => x ?? [])
}

export async function applySaveFitnessLogs(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: WriteDeps = defaultDeps): Promise<ApplyResult<Record<string, unknown>>> {
    const parsed = SaveFitnessLogsInput.safeParse(payload)
    if (!parsed.success) return applyResult({ errors: zodErrors(parsed.error), warnings: [], changes: [] }, opts)
    const input = parsed.data
    const userId = ctx.userId
    const errors: ApplyError[] = []
    const warnings: string[] = []
    const changes: Change[] = []
    const ops: Op[] = []
    if (!input.add?.length && !input.update?.length && !input.remove?.length)
        return applyResult({ errors: [{ path: '', message: 'Send at least one of add, update or remove.' }], warnings, changes }, opts)

    const ids = [...(input.update ?? []).map((u) => u.id), ...(input.remove ?? [])].filter((x) => /^[a-f0-9]{24}$/i.test(x))
    const [workouts, sessions, wLogs, cLogs] = await Promise.all([
        input.add?.some((a) => a.workout) ? Workout.find({ user: userId }).lean() : Promise.resolve([]),
        input.add?.some((a) => a.session) ? ConditioningSession.find({ user: userId }).select('name category').lean() : Promise.resolve([]),
        ids.length ? WorkoutLog.find({ user: userId, _id: { $in: ids } }).lean() : Promise.resolve([]),
        ids.length ? ConditioningLog.find({ user: userId, _id: { $in: ids } }).lean() : Promise.resolve([]),
    ])
    const byId = new Map<string, { model: 'workout'; doc: (typeof wLogs)[number] } | { model: 'conditioning'; doc: (typeof cLogs)[number] }>([
        ...wLogs.map((d) => [sid(d._id), { model: 'workout' as const, doc: d }] as const),
        ...cLogs.map((d) => [sid(d._id), { model: 'conditioning' as const, doc: d }] as const),
    ])

    // A second log of one item on one day is refused, pointing at the first.
    const seen = new Set<string>()
    const clash = async (model: 'workout' | 'conditioning', item: string | null, name: string, date: string, except?: string) => {
        const k = `${model}|${item ?? nameKey(name)}|${date}`
        if (seen.has(k)) return 'it is in this call twice'
        seen.add(k)
        const filter = { user: userId, date, ...(except ? { _id: { $ne: except } } : {}) }
        const held =
            model === 'workout'
                ? await WorkoutLog.findOne({ ...filter, workout: item }).select('_id').lean()
                : await ConditioningLog.findOne(item ? { ...filter, session: item } : { ...filter, session: null, name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }).select('_id').lean()
        return held ? `there’s already a log of “${name}” on ${date} (id ${sid(held._id)}): update that one instead` : null
    }

    for (const [i, a] of (input.add ?? []).entries()) {
        const path = `add.${i}`
        const chosen = [a.workout, a.session, a.name].filter(Boolean).length
        if (chosen !== 1 && !(a.session && a.name)) {
            errors.push({ path, message: 'Give one of workout, session or name.' })
            continue
        }
        if (a.workout) {
            const found = resolveRef(workouts as unknown as Named[], a.workout, 'workout')
            if (!found.item) {
                errors.push({ path: `${path}.workout`, message: found.error! })
                continue
            }
            if (a.distance_km !== undefined || a.time !== undefined || a.rpe !== undefined) errors.push({ path, message: 'distance_km, time and rpe are for conditioning logs.' })
            const w = found.item as unknown as (typeof workouts)[number]
            const dup = await clash('workout', sid(w._id), w.name, a.date)
            if (dup) {
                errors.push({ path, message: `Not added: ${dup}.` })
                continue
            }
            let lines = await snapshotExercises(w as never, userId)
            if (a.sets?.length) lines = applyLoggedSets(lines, setsByLine(lines, a.sets, `“${w.name}”`, errors, `${path}.sets`))
            const doc = {
                user: userId,
                workout: w._id,
                name: w.name,
                date: a.date,
                exercises: lines,
                durationMin: toDuration(a.duration_min),
                ...(a.notes?.trim() ? { notes: a.notes.trim() } : {}),
                ...(a.feel ? { feel: a.feel } : {}),
            }
            ops.push({ kind: 'createWorkout', doc })
            changes.push({ op: 'create', entity: 'WorkoutLog', key: `${a.date}: ${w.name}`, after: plain({ ...doc, user: undefined, workout: undefined }) })
        } else {
            if (a.feel || a.sets) errors.push({ path, message: 'feel and sets are for strength logs.' })
            let session: (typeof sessions)[number] | null = null
            if (a.session) {
                const found = resolveRef(sessions as unknown as Named[], a.session, 'session')
                if (!found.item) {
                    errors.push({ path: `${path}.session`, message: found.error! })
                    continue
                }
                session = found.item as unknown as (typeof sessions)[number]
            }
            const name = (a.name ?? session!.name).trim()
            const dup = await clash('conditioning', session ? sid(session._id) : null, name, a.date)
            if (dup) {
                errors.push({ path, message: `Not added: ${dup}.` })
                continue
            }
            const run = readRunFields({ distanceKm: a.distance_km, durationSec: a.time === undefined ? undefined : runSeconds(a.time) })
            const doc = {
                user: userId,
                session: session?._id ?? null,
                name,
                category: session?.category ?? toCategory(undefined),
                date: a.date,
                duration: a.duration_min ?? (run.durationSec ? Math.round(run.durationSec / 60) : 0),
                ...(run.distanceKm ? { distanceKm: run.distanceKm } : {}),
                ...(run.durationSec ? { durationSec: run.durationSec } : {}),
                ...(a.rpe ? { rpe: a.rpe } : {}),
                ...(a.notes?.trim() ? { notes: a.notes.trim() } : {}),
            }
            ops.push({ kind: 'createSession', doc })
            changes.push({ op: 'create', entity: 'ConditioningLog', key: `${a.date}: ${name}`, after: plain({ ...doc, user: undefined, session: undefined }) })
        }
        if (a.date > deps.today()) warnings.push(`${a.date} is in the future: logs are for what was done.`)
    }

    const removing = new Set(input.remove ?? [])
    for (const [i, u] of (input.update ?? []).entries()) {
        const path = `update.${i}`
        const held = byId.get(u.id)
        if (!held) {
            errors.push({ path: `${path}.id`, message: `No log has the id ${u.id}.` })
            continue
        }
        if (removing.has(u.id)) {
            errors.push({ path: `${path}.id`, message: 'This log is also in "remove".' })
            continue
        }
        const set: Record<string, unknown> = {}
        const unset: Record<string, 1> = {}
        const before: Record<string, unknown> = {}
        const put = (field: string, value: unknown, current: unknown) => {
            if (value === undefined) return
            if (value === null || value === '') {
                if (current === undefined || current === null) return
                unset[field] = 1
            } else if (JSON.stringify(value) === JSON.stringify(current)) return
            else set[field] = value
            before[field] = current ?? null
        }
        const doc = held.doc as Record<string, unknown> & { name: string; date: string }
        if (u.date && u.date !== doc.date) {
            const item = held.model === 'workout' ? sid(held.doc.workout) : held.doc.session ? sid(held.doc.session) : null
            const dup = await clash(held.model, item, doc.name, u.date, u.id)
            if (dup) {
                errors.push({ path: `${path}.date`, message: `Not moved: ${dup}.` })
                continue
            }
            put('date', u.date, doc.date)
        }
        put('notes', u.notes === undefined ? undefined : (u.notes?.trim() ?? null), doc.notes)
        if (held.model === 'workout') {
            if (u.distance_km !== undefined || u.time !== undefined || u.rpe !== undefined) errors.push({ path, message: 'distance_km, time and rpe are for conditioning logs.' })
            put('durationMin', u.duration_min === undefined ? undefined : toDuration(u.duration_min), doc.durationMin)
            put('feel', u.feel, doc.feel)
            if (u.sets?.length) {
                const lines = held.doc.exercises as IWorkoutLogExercise[]
                const next = applyLoggedSets(lines, setsByLine(lines, u.sets, `“${doc.name}”`, errors, `${path}.sets`))
                put('exercises', next, lines)
            }
        } else {
            if (u.feel !== undefined || u.sets) errors.push({ path, message: 'feel and sets are for strength logs.' })
            const run = readRunFields({ distanceKm: u.distance_km, durationSec: u.time === undefined ? undefined : u.time === null ? null : runSeconds(u.time) })
            put('distanceKm', run.distanceKm, doc.distanceKm)
            put('durationSec', run.durationSec, doc.durationSec)
            put('duration', u.duration_min ?? (run.durationSec && u.duration_min === undefined ? Math.round(run.durationSec / 60) : undefined), doc.duration)
            put('rpe', u.rpe, doc.rpe)
        }
        if (!Object.keys(before).length) {
            warnings.push(`“${doc.name}” on ${doc.date} is already like that.`)
            continue
        }
        ops.push({ kind: held.model === 'workout' ? 'updateWorkout' : 'updateSession', id: u.id, set, unset })
        const after = Object.fromEntries(Object.keys(before).map((k) => [k, k in set ? set[k] : null]))
        changes.push({ op: 'update', entity: held.model === 'workout' ? 'WorkoutLog' : 'ConditioningLog', id: u.id, key: `${doc.date}: ${doc.name}`, before: plain(before), after: plain(after) })
    }

    for (const [i, rid] of (input.remove ?? []).entries()) {
        const held = byId.get(rid)
        if (!held) {
            errors.push({ path: `remove.${i}`, message: `No log has the id ${rid}.` })
            continue
        }
        const doc = held.doc as { name: string; date: string }
        ops.push({ kind: 'remove', model: held.model, id: rid })
        changes.push({ op: 'delete', entity: held.model === 'workout' ? 'WorkoutLog' : 'ConditioningLog', id: rid, key: `${doc.date}: ${doc.name}`, before: plain(held.doc) })
        if (held.model === 'conditioning' && held.doc.garminActivity) warnings.push(`“${doc.name}” on ${doc.date} is linked to a watch run: the run is let go, not deleted.`)
    }

    return runWrite(ctx, 'fitness.save_logs', { errors, warnings, changes }, opts, deps, async (session) => {
        const removed = new Map<string, Record<string, unknown>>()
        for (const op of ops) {
            switch (op.kind) {
                case 'createWorkout':
                    await WorkoutLog.create([op.doc], { session })
                    break
                case 'createSession':
                    await ConditioningLog.create([op.doc], { session })
                    break
                case 'updateWorkout':
                case 'updateSession': {
                    const model = op.kind === 'updateWorkout' ? WorkoutLog : ConditioningLog
                    await (model as typeof WorkoutLog).updateOne({ _id: op.id, user: userId }, { ...(Object.keys(op.set).length ? { $set: op.set } : {}), ...(Object.keys(op.unset).length ? { $unset: op.unset } : {}) }, { session })
                    break
                }
                case 'remove': {
                    const model = (op.model === 'workout' ? WorkoutLog : ConditioningLog) as typeof WorkoutLog
                    const doc = await model.findOneAndDelete({ _id: op.id, user: userId }, { session }).lean()
                    if (doc) removed.set(op.id, plain(doc))
                    if (op.model === 'conditioning') await releaseLogActivity(userId, op.id, session)
                    break
                }
            }
        }
        return removed
    })
}

// ---------------------------------------------------------------- get_personal_bests

const DISTANCES = [
    { label: '1 km', km: 1 },
    { label: '5 km', km: 5 },
    { label: '10 km', km: 10 },
    { label: 'Half marathon', km: 21.0975 },
    { label: 'Marathon', km: 42.195 },
]

const clock = (secs: number) => {
    const s = Math.round(secs)
    const h = Math.floor(s / 3600)
    const m = Math.floor((s % 3600) / 60)
    const r = s % 60
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`
}

export async function readPersonalBests(userId: string, q: { exercise?: string; since?: string }): Promise<PersonalBestsView> {
    const since = q.since ? { date: { $gte: q.since } } : {}
    const [workoutLogs, conditioning, runs] = await Promise.all([
        WorkoutLog.find({ user: userId, ...since }).sort({ date: 1 }).lean(),
        ConditioningLog.find({ user: userId, ...since }).sort({ date: 1 }).lean(),
        storedRuns(userId, q.since ?? null),
    ])
    const ep = judging.exerciseProgress
    const logs = workoutLogs as unknown as Parameters<typeof ep.trackedExercises>[0]
    const want = q.exercise ? ep.exerciseKey(q.exercise) : null
    const lifts = ep
        .trackedExercises(logs)
        .filter((t) => !want || t.key === want)
        .map((t) => {
            const r = ep.exerciseRecords(ep.exerciseHistory(logs, t.key))
            return {
                exercise: t.name,
                sessions: t.sessions,
                ...(r.heaviest ? { heaviest: { date: r.heaviest.date, weight_kg: r.heaviest.weightKg, reps: r.heaviest.reps } } : {}),
                ...(r.bestE1rm ? { best_e1rm: { date: r.bestE1rm.date, e1rm_kg: Math.round(r.bestE1rm.e1rmKg * 10) / 10, weight_kg: r.bestE1rm.weightKg, reps: r.bestE1rm.reps } } : {}),
                ...(r.bestVolume ? { best_volume: { date: r.bestVolume.date, volume_kg: Math.round(r.bestVolume.volumeKg) } } : {}),
            }
        })
        .sort((a, b) => a.exercise.localeCompare(b.exercise))
    const recent_prs = ep
        .personalBests(logs)
        .filter((p) => p.previousKg !== null && (!want || p.key === want))
        .slice(-10)
        .reverse()
        .map((p) => ({ exercise: p.name, date: p.date, weight_kg: p.weightKg, reps: p.reps, previous_kg: p.previousKg! }))

    const fg = judging.fitnessGoals
    const all = fg.allRuns({ runs, conditioning: conditioning as never }).filter(fg.isRun)
    const sourceOf = (r: (typeof all)[number]): 'watch' | 'log' => ('activityId' in r ? 'watch' : 'log')
    const bests: RunBestView[] = []
    if (!want)
        for (const d of DISTANCES) {
            let best: { secs: number; run: (typeof all)[number] } | null = null
            for (const r of all) {
                const secs = fg.fastestStretch(r, d.km * 1000)
                if (secs !== null && (!best || secs < best.secs)) best = { secs, run: r }
            }
            if (best) bests.push({ distance: d.label, distance_km: d.km, time: clock(best.secs), seconds: Math.round(best.secs), pace_per_km: clock(best.secs / d.km), date: best.run.date, source: sourceOf(best.run) })
        }
    const longest = !want && all.length ? all.reduce((a, b) => ((b.distanceM ?? 0) > (a.distanceM ?? 0) ? b : a)) : null
    return {
        ...(q.since ? { since: q.since } : {}),
        lifts,
        recent_prs,
        runs: bests,
        ...(longest ? { longest_run: { date: longest.date, distance_km: Math.round((longest.distanceM ?? 0) / 10) / 100, source: sourceOf(longest) } } : {}),
    }
}
