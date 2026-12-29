import { Types } from 'mongoose'
import {
    DeleteGoalsInput,
    SaveGoalsInput,
    judging,
    readTier,
    tierGroup,
    tierWarning,
    type ApplyError,
    type ApplyResult,
    type Change,
    type GoalInputT,
    type GoalsView,
    type GoalView,
    type TierGroup,
} from '@adminlife/shared'
import FitnessGoal from '../models/FitnessGoal'
import Goal from '../models/Goal'
import TrainingPlan from '../models/TrainingPlan'
import NutritionPhase from '../models/NutritionPhase'
import ConditioningGroup from '../models/ConditioningGroup'
import Exercise from '../models/Exercise'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import { loadGoalData } from '../lib/goalData'
import { missing, readCheckpoints } from '../lib/fitnessGoalRules'
import { putEntry } from '../lib/lifeGoalRules'
import { computeDerived } from '../lib/lifeGoalProgress'
import { newAuditId, runWrite, type WriteDeps } from './apply'
import { ukToday } from './nutrition'
import { nameKey, plain, resolveRef, sameValue as same, zodErrors } from './refs'

/**
 * The goal tools' server side. Goals live in two models — FitnessGoal, read
 * from the logs, and Goal, with a number or milestones — and the tools show
 * them as one list, judged by the same shared code the Goals page uses.
 */

const defaultDeps: WriteDeps = { audit: recordAuditFor, newAuditId, today: () => ukToday() }

type Doc = Record<string, unknown> & { _id: Types.ObjectId }
type Model = 'fitness' | 'life'

const FITNESS_TRACKS = ['lift', 'reps', 'run', 'body'] as const
/** The fields each fitness track owns; switching track clears the others. */
const TRACK_FIELDS: Record<string, string[]> = {
    lift: ['exercise', 'weightKg', 'reps'],
    reps: ['exercise', 'reps'],
    run: ['distanceKm', 'timeMin', 'onDate'],
    body: ['targetWeightKg', 'targetBodyFatPct', 'needsScan'],
}
const ALL_TRACK_FIELDS = [...new Set(Object.values(TRACK_FIELDS).flat())]
const EDITABLE_KINDS = new Set<string>(FITNESS_TRACKS)

const sid = (v: unknown) => String(v)

// ---------------------------------------------------------------- reading

interface Loaded {
    fitness: Doc[]
    life: Doc[]
    plans: Map<string, string>
    phases: Map<string, string>
    groups: Map<string, string>
}

async function loadAll(userId: string): Promise<Loaded> {
    const [fitness, life, plans, phases, groups] = await Promise.all([
        FitnessGoal.find({ user: userId }).sort({ createdAt: 1 }).lean(),
        Goal.find({ user: userId }).sort({ createdAt: 1 }).lean(),
        TrainingPlan.find({ user: userId }).select('name').lean(),
        NutritionPhase.find({ user: userId }).select('name').lean(),
        ConditioningGroup.find({ user: userId }).select('name').lean(),
    ])
    return {
        fitness: fitness as unknown as Doc[],
        life: life as unknown as Doc[],
        plans: new Map(plans.map((p) => [sid(p._id), p.name])),
        phases: new Map(phases.map((p) => [sid(p._id), p.name])),
        groups: new Map(groups.map((g) => [sid(g._id), g.name])),
    }
}

/** The name a goal goes by: a fitness goal's own name, or the one its numbers make. */
function nameOf(model: Model, d: Doc, groups: Map<string, string>): string {
    if (model === 'life') return String(d.title ?? '')
    return judging.fitnessGoals.goalTitle(asFitness(d), d.group ? groups.get(sid(d.group)) : undefined)
}

function asFitness(d: Doc): judging.judgingTypes.FitnessGoal {
    return JSON.parse(JSON.stringify(d)) as judging.judgingTypes.FitnessGoal
}

function servedView(d: Doc, l: Loaded): GoalView['served_by'] {
    const s = (d.servedBy ?? {}) as { trainingPlans?: unknown[]; nutritionPlans?: unknown[]; areas?: string[] }
    return {
        training_plans: (s.trainingPlans ?? []).map((id) => ({ id: sid(id), name: l.plans.get(sid(id)) ?? '(deleted plan)' })),
        nutrition_plans: (s.nutritionPlans ?? []).map((id) => ({ id: sid(id), name: l.phases.get(sid(id)) ?? '(deleted Plan)' })),
        areas: s.areas ?? [],
    }
}

function checkpointsView(cps: judging.goals.JudgedCheckpoint[]): GoalView['checkpoints'] {
    return cps.map((c) => ({ label: c.label, due: c.due, target: c.target, state: c.state, met_on: c.metOn, by_hand: c.byHand }))
}

/** Every goal, both models, judged as of `today`, in due order. */
export async function readGoals(userId: string, q: { status?: string; dueBefore?: string; tier?: TierGroup; today?: string }): Promise<GoalsView> {
    const today = q.today ?? ukToday()
    const l = await loadAll(userId)
    const starts = l.fitness.map((g) => String(g.startDate)).sort()
    const data = l.fitness.length
        ? await loadGoalData(userId, { from: starts[0], restingHr: l.fitness.some((g) => g.kind === 'restingHr') })
        : null
    const views: GoalView[] = []

    for (const d of l.fitness) {
        const g = asFitness(d)
        const groupName = d.group ? l.groups.get(sid(d.group)) : undefined
        const j = judging.goals.judgeFitnessGoal(g, data!, today, groupName)
        views.push({
            id: sid(d._id),
            model: 'fitness',
            name: nameOf('fitness', d, l.groups),
            track: String(d.kind),
            status: g.abandonedAt ? 'abandoned' : j.verdict === 'done' ? 'completed' : 'active',
            tier: readTier(d.goalTier),
            start: g.startDate,
            due: g.deadline ?? g.onDate ?? null,
            ...(g.onDate ? { on_date: g.onDate } : {}),
            ...(g.kind === 'body' ? { needs_scan: !!g.needsScan } : {}),
            target: j.target,
            progress_pct: j.pct,
            best: j.best,
            note: j.note,
            met_on: j.hitOn,
            verdict: j.verdict,
            reason: j.reason,
            checkpoints: checkpointsView(j.checkpoints),
            served_by: servedView(d, l),
            ...(g.notes ? { notes: g.notes } : {}),
            editable: EDITABLE_KINDS.has(String(d.kind)),
        })
    }

    if (l.life.length) {
        // Habit-linked goals take their progress from the habits, the way the app shows them.
        const hydrated = await Goal.find({ user: userId, progressMode: 'auto' })
        const derived = new Map<string, number>()
        for (const h of hydrated) {
            const dp = await computeDerived(h, userId)
            if (dp && dp.habits.length) derived.set(sid(h._id), Math.round((dp.habits.reduce((s, x) => s + x.rate, 0) / dp.habits.length) * 100))
        }
        for (const d of l.life) {
            const g = JSON.parse(JSON.stringify(d)) as judging.goals.LifeGoalLike & { description?: string; milestones: (judging.goals.LifeMilestone & { title: string })[] }
            if (derived.has(sid(d._id))) g.progress = derived.get(sid(d._id))!
            const j = judging.goals.judgeLifeGoal(g, today)
            const undated = g.milestones.filter((m) => !m.dueDate)
            views.push({
                id: sid(d._id),
                model: 'life',
                name: g.title,
                track: g.measure ? 'number' : 'milestones',
                status: g.status,
                tier: readTier(d.goalTier),
                start: g.startDate ?? null,
                due: g.targetDate ?? null,
                target: j.target,
                progress_pct: j.pct,
                best: j.best,
                note: j.note,
                met_on: j.hitOn,
                verdict: j.verdict,
                reason: j.reason,
                checkpoints: checkpointsView(j.checkpoints),
                ...(undated.length ? { undated_milestones: undated.map((m) => ({ title: m.title, done: m.completed })) } : {}),
                ...(g.measure ? { unit: g.measure.unit } : {}),
                ...(g.measure ? { entries: g.measure.entries.map((e) => ({ date: e.date, value: e.value, ...(e.note ? { note: e.note } : {}) })) } : {}),
                served_by: servedView(d, l),
                ...(g.description ? { notes: g.description } : {}),
                editable: true,
            })
        }
    }

    const filtered = views.filter(
        (v) => (!q.status || v.status === q.status) && (!q.dueBefore || (v.due !== null && v.due <= q.dueBefore)) && (!q.tier || tierGroup(v.tier) === q.tier)
    )
    filtered.sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.name.localeCompare(b.name))
    return { today, goals: filtered }
}

// ---------------------------------------------------------------- matching

interface Target {
    model: Model
    doc: Doc
    name: string
}

function allTargets(l: Loaded): Target[] {
    return [
        ...l.fitness.map((d) => ({ model: 'fitness' as const, doc: d, name: nameOf('fitness', d, l.groups) })),
        ...l.life.map((d) => ({ model: 'life' as const, doc: d, name: nameOf('life', d, l.groups) })),
    ]
}

/** Find a goal by id or name across both models; a name two goals share is refused. */
function findGoal(targets: Target[], ref: string): { hit?: Target; error?: string } {
    const r = resolveRef(
        targets.map((t) => ({ _id: t.doc._id, name: t.name, t })),
        ref,
        'goal'
    )
    return r.item ? { hit: r.item.t } : { error: r.error }
}

// ---------------------------------------------------------------- saving

interface Pending {
    model: Model
    /** Null for a new goal. */
    held: Doc | null
    next: Record<string, unknown>
    key: string
    path: string
}

function servedByFor(input: NonNullable<GoalInputT['served_by']>, l: Loaded, path: string, errors: ApplyError[]) {
    const plans = [...l.plans].map(([id, name]) => ({ _id: id, name }))
    const phases = [...l.phases].map(([id, name]) => ({ _id: id, name }))
    const pick = (refs: string[] | undefined, items: { _id: string; name: string }[], label: string, sub: string) =>
        refs?.flatMap((ref, i) => {
            const r = resolveRef(items, ref, label)
            if (r.error) errors.push({ path: `${path}.served_by.${sub}.${i}`, message: r.error })
            return r.item ? [new Types.ObjectId(r.item._id)] : []
        })
    const out: Record<string, unknown> = {}
    const tp = pick(input.training_plans, plans, 'training plan', 'training_plans')
    const np = pick(input.nutrition_plans, phases, 'nutrition Plan', 'nutrition_plans')
    if (tp?.length) out.trainingPlans = tp
    if (np?.length) out.nutritionPlans = np
    if (input.areas?.length) out.areas = [...new Set(input.areas.map((a) => a.trim()).filter(Boolean))]
    return out
}

/** A fitness goal's checkpoints from the tool's, keeping a hand tick the old list had. */
function fitnessCheckpoints(input: NonNullable<GoalInputT['checkpoints']>, held: Doc | null, today: string) {
    const old = (held?.checkpoints ?? []) as { label: string; due: string; doneAt?: string | null; _id?: unknown }[]
    const raw = input.map((c) => {
        const prev = old.find((o) => nameKey(o.label) === nameKey(c.label) && o.due === c.due)
        const doneAt = c.done === true ? (prev?.doneAt ?? today) : c.done === false ? null : (prev?.doneAt ?? null)
        return {
            ...(prev?._id ? { _id: sid(prev._id) } : {}),
            due: c.due,
            label: c.label,
            weightKg: c.weight_kg,
            bodyFatPct: c.body_fat_pct,
            distanceKm: c.distance_km,
            timeMin: c.time_min,
            reps: c.reps,
            doneAt,
        }
    })
    return readCheckpoints(raw)
}

type Milestone = { _id?: unknown; title: string; completed: boolean; order: number; notes?: string; dueDate?: string; targetValue?: number }

/** A life goal's milestones from the tool's, keeping ids, notes and ticks the old list had. */
function lifeMilestones(input: { title: string; due?: string; target_value?: number; done?: boolean }[], held: Doc | null): Milestone[] {
    const old = (held?.milestones ?? []) as Milestone[]
    return input.map((m, i) => {
        const prev = old.find((o) => nameKey(o.title) === nameKey(m.title))
        return {
            ...(prev?._id ? { _id: prev._id } : {}),
            title: m.title.trim(),
            completed: m.done ?? prev?.completed ?? false,
            order: i,
            ...(prev?.notes ? { notes: prev.notes } : {}),
            ...(m.due ? { dueDate: m.due } : {}),
            ...(typeof m.target_value === 'number' ? { targetValue: m.target_value } : {}),
        }
    })
}

function trackModel(type: string): Model {
    return (FITNESS_TRACKS as readonly string[]).includes(type) ? 'fitness' : 'life'
}

/** The next state of one goal, or an error. */
function planGoal(g: GoalInputT, path: string, held: Target | null, l: Loaded, today: string, errors: ApplyError[], warnings: string[], exercises: Set<string>): Pending | null {
    const model: Model = held ? held.model : g.track ? trackModel(g.track.type) : 'life'
    const fail = (message: string) => {
        errors.push({ path, message })
        return null
    }
    if (!held && !g.track) return fail(`“${g.name}” is new, so it needs a track (lift, reps, run, body, number or milestones).`)
    // The older kinds are edited in the app, but any goal can take a tier.
    const isTierOnly = g.tier !== undefined && Object.entries(g).every(([k, v]) => k === 'name' || k === 'tier' || v === undefined)
    if (held && model === 'fitness' && !EDITABLE_KINDS.has(String(held.doc.kind)) && !isTierOnly)
        return fail(`“${held.name}” is a ${held.doc.kind} goal: edit it in the app. Only its tier can be set here.`)
    if (g.track && trackModel(g.track.type) !== model)
        return fail(`“${held!.name}” is a ${model} goal and can’t become a ${g.track.type} goal: delete it and add it again.`)

    const base: Record<string, unknown> = held ? (JSON.parse(JSON.stringify(held.doc)) as Record<string, unknown>) : {}
    const next: Record<string, unknown> = { ...base }
    const set = (k: string, v: unknown) => {
        if (v === null || v === undefined) delete next[k]
        else next[k] = v
    }

    if (model === 'fitness') {
        if (!held) {
            set('startDate', g.start ?? today)
            set('name', g.name.trim())
        }
        if (g.new_name) set('name', g.new_name.trim())
        if (g.start) set('startDate', g.start)
        if (g.due !== undefined) set('deadline', g.due)
        if (g.notes !== undefined) set('notes', g.notes || null)
        if (g.track) {
            const t = g.track
            set('kind', t.type)
            for (const f of ALL_TRACK_FIELDS) if (!TRACK_FIELDS[t.type].includes(f)) delete next[f]
            if (t.type === 'lift') {
                set('exercise', t.exercise.trim())
                set('weightKg', t.kg)
                set('reps', t.reps)
            } else if (t.type === 'reps') {
                set('exercise', t.exercise.trim())
                set('reps', t.reps)
            } else if (t.type === 'run') {
                set('distanceKm', t.km)
                if (t.minutes !== undefined) set('timeMin', t.minutes)
                if (t.on_date !== undefined) set('onDate', t.on_date)
                if (!held && t.on_date && g.due === undefined) set('deadline', t.on_date)
            } else if (t.type === 'body') {
                if (t.kg !== undefined) set('targetWeightKg', t.kg)
                if (t.body_fat_pct !== undefined) set('targetBodyFatPct', t.body_fat_pct)
                if (t.needs_scan !== undefined) set('needsScan', t.needs_scan || null)
            }
            if ((t.type === 'lift' || t.type === 'reps') && !exercises.has(nameKey(t.exercise)))
                warnings.push(`“${t.exercise}” isn’t in your exercise library; the goal reads logged sets with that name.`)
        }
        if (g.checkpoints) set('checkpoints', fitnessCheckpoints(g.checkpoints, held?.doc ?? null, today))
        if (g.status === 'completed') {
            set('achievedAt', base.achievedAt ?? today)
            if (!base.achievedAt) set('achievedNote', 'Marked done')
            set('abandonedAt', null)
        } else if (g.status === 'abandoned') {
            set('abandonedAt', base.abandonedAt ?? today)
        } else if (g.status === 'active') {
            set('abandonedAt', null)
            set('achievedAt', null)
            set('achievedNote', null)
        }
        const problem = missing(next)
        if (problem) return fail(`“${g.name}”: ${problem}.`)
        if (next.deadline && String(next.deadline) < String(next.startDate)) return fail(`“${g.name}”: due is before start.`)
    } else {
        if (!held) {
            set('title', g.name.trim())
            set('status', 'active')
            set('progress', 0)
            set('progressMode', 'manual')
            set('milestones', [])
            set('linkedHabits', [])
            set('startDate', g.start ?? today)
        }
        if (g.new_name) set('title', g.new_name.trim())
        if (g.start) set('startDate', g.start)
        if (g.due !== undefined) set('targetDate', g.due)
        if (g.notes !== undefined) set('description', g.notes || null)
        if (g.status) set('status', g.status)
        const t = g.track
        if (t?.type === 'number') {
            const old = base.measure as { entries?: unknown[] } | undefined
            set('measure', { unit: t.unit.trim(), start: t.start, target: t.target, entries: old?.entries ?? [] })
        } else if (t?.type === 'milestones') {
            set('measure', null)
        }
        const listed = t?.type === 'milestones' ? t.milestones : undefined
        if (listed && g.checkpoints) return fail(`“${g.name}”: send milestones or checkpoints, not both.`)
        const ms = listed ?? g.checkpoints?.map((c) => ({ title: c.label, due: c.due, target_value: c.value, done: c.done }))
        if (ms) set('milestones', lifeMilestones(ms, held?.doc ?? null))
        if (g.checkpoints?.some((c) => c.weight_kg || c.body_fat_pct || c.distance_km || c.time_min || c.reps))
            warnings.push(`“${g.name}” is a life goal: its checkpoints keep a date, a label and a value, not kg, km or reps.`)
        if (next.targetDate && next.startDate && String(next.targetDate) < String(next.startDate)) return fail(`“${g.name}”: due is before start.`)
    }
    if (g.tier !== undefined) set('goalTier', g.tier)
    if (g.served_by) {
        const sb = servedByFor(g.served_by, l, path, errors)
        set('servedBy', Object.keys(sb).length ? JSON.parse(JSON.stringify(sb)) : null)
    }
    return { model, held: held?.doc ?? null, next, key: String(next.name ?? next.title ?? g.name), path }
}

/** A goal's status once saved. A fitness goal's logs decide when nothing is set by hand, so its judged status stands. */
function statusAfter(p: Pending, judged: Map<string, GoalView['status']>): GoalView['status'] {
    if (p.model === 'life') return p.next.status as GoalView['status']
    if (p.next.abandonedAt) return 'abandoned'
    if (p.next.achievedAt) return 'completed'
    const was = p.held && judged.get(sid(p.held._id))
    // Reopening by hand takes off the "abandoned" or "completed" it was judged with.
    return was === 'completed' && !p.held?.achievedAt ? 'completed' : 'active'
}

/** A note for each tier these edits take past its aim, counting active goals in both models. */
async function tierWarnings(userId: string, pending: Pending[], today: string): Promise<string[]> {
    if (!pending.some((p) => readTier(p.next.goalTier))) return []
    const all = (await readGoals(userId, { today })).goals
    const judged = new Map(all.map((g) => [g.id, g.status]))
    const edited = new Set(pending.flatMap((p) => (p.held ? [sid(p.held._id)] : [])))
    const after = pending.map((p) => ({ p, name: p.key, tier: readTier(p.next.goalTier), active: statusAfter(p, judged) === 'active' }))
    // Only an edit that adds an active goal to a tier warns, not every later edit of a full one.
    const joined = after.filter(({ p, tier, active }) => active && (!p.held || readTier(p.held.goalTier) !== tier || judged.get(sid(p.held._id)) !== 'active'))
    const active = [...all.filter((g) => !edited.has(g.id) && g.status === 'active'), ...after.filter((a) => a.active)]
    return [...new Set(joined.map((j) => j.tier))].flatMap(
        (tier) => tierWarning(tier, active.filter((g) => g.tier === tier).map((g) => g.name)) ?? []
    )
}

const SKIP = new Set(['_id', '__v', 'user', 'createdAt', 'updatedAt'])

function diff(held: Record<string, unknown>, next: Record<string, unknown>) {
    const before: Record<string, unknown> = {}
    const after: Record<string, unknown> = {}
    for (const k of new Set([...Object.keys(held), ...Object.keys(next)])) {
        if (SKIP.has(k)) continue
        if (!same(held[k], next[k])) {
            before[k] = held[k] ?? null
            after[k] = next[k] ?? null
        }
    }
    return { before, after }
}

export async function applySaveGoals(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: WriteDeps = defaultDeps): Promise<ApplyResult<Record<string, unknown>>> {
    const parsed = SaveGoalsInput.safeParse(payload)
    if (!parsed.success) return { dryRun: opts.dryRun, ok: false, errors: zodErrors(parsed.error), warnings: [], summary: { created: 0, updated: 0, deleted: 0 }, changes: [] }
    const today = deps.today()
    const errors: ApplyError[] = []
    const warnings: string[] = []
    const l = await loadAll(ctx.userId)
    const exercises = new Set((await Exercise.find({ user: ctx.userId }).select('name').lean()).map((e) => nameKey(e.name)))
    const targets = allTargets(l)
    const pending: Pending[] = []

    // One pending state per goal, so log and tick entries land on the same document.
    const pendingFor = (t: Target): Pending => {
        const hit = pending.find((p) => p.held && sid(p.held._id) === sid(t.doc._id))
        if (hit) return hit
        const p: Pending = { model: t.model, held: t.doc, next: JSON.parse(JSON.stringify(t.doc)), key: t.name, path: '' }
        pending.push(p)
        return p
    }

    ;(parsed.data.goals ?? []).forEach((g, i) => {
        const path = `goals.${i}`
        const found = findGoal(targets, g.name)
        if (found.error && !/No goal is called/.test(found.error)) return void errors.push({ path, message: found.error })
        const held = found.hit ?? null
        if (held && pending.some((p) => p.held && sid(p.held._id) === sid(held.doc._id))) return void errors.push({ path, message: `“${held.name}” is sent twice.` })
        if (!held && pending.some((p) => !p.held && nameKey(p.key) === nameKey(g.name))) return void errors.push({ path, message: `“${g.name}” is sent twice.` })
        const p = planGoal(g, path, held, l, today, errors, warnings, exercises)
        if (!p) return
        const newName = g.new_name ?? (held ? null : g.name)
        if (newName) {
            const clash = targets.find((t) => nameKey(t.name) === nameKey(newName) && (!held || sid(t.doc._id) !== sid(held.doc._id)))
            if (clash) return void errors.push({ path, message: `Another goal is already called “${clash.name}” (${sid(clash.doc._id)}).` })
        }
        pending.push(p)
    })

    // Entries for number goals: a goal created in this call can take them too.
    const goalFor = (ref: string, path: string): Pending | null => {
        const fresh = pending.find((p) => !p.held && nameKey(p.key) === nameKey(ref))
        if (fresh) return fresh
        const f = findGoal(targets, ref)
        if (f.error) {
            errors.push({ path, message: f.error })
            return null
        }
        return pendingFor(f.hit!)
    }
    ;(parsed.data.log ?? []).forEach((e, i) => {
        const path = `log.${i}`
        const p = goalFor(e.goal, path)
        if (!p) return
        const m = p.next.measure as { entries: { date: string; value: number; note?: string }[] } | undefined
        if (p.model !== 'life' || !m) return void errors.push({ path, message: `“${p.key}” has no number to log against: give it a number track first.` })
        if (e.remove) {
            if (!m.entries.some((x) => x.date === e.date)) return void errors.push({ path, message: `“${p.key}” has no entry on ${e.date}.` })
            m.entries = m.entries.filter((x) => x.date !== e.date)
        } else m.entries = putEntry(m.entries as never, { date: e.date, value: e.value, ...(e.note ? { note: e.note } : {}) }) as never
    })
    ;(parsed.data.tick ?? []).forEach((t, i) => {
        const path = `tick.${i}`
        const p = goalFor(t.goal, path)
        if (!p) return
        const key = nameKey(t.checkpoint)
        if (p.model === 'fitness') {
            const cps = (p.next.checkpoints ?? []) as { label: string; due: string; doneAt?: string | null; weightKg?: number; bodyFatPct?: number; distanceKm?: number; timeMin?: number; reps?: number }[]
            const hits = cps.filter((c) => nameKey(c.label) === key || c.due === t.checkpoint)
            if (hits.length !== 1) return void errors.push({ path, message: hits.length ? `${hits.length} checkpoints of “${p.key}” match “${t.checkpoint}”: use its label.` : `“${p.key}” has no checkpoint “${t.checkpoint}”.` })
            const c = hits[0]
            if ([c.weightKg, c.bodyFatPct, c.distanceKm, c.timeMin, c.reps].some((v) => v)) return void errors.push({ path, message: `“${c.label}” is judged from the logs, so it can’t be ticked by hand.` })
            c.doneAt = t.done ? (c.doneAt ?? today) : null
        } else {
            const ms = (p.next.milestones ?? []) as Milestone[]
            const hits = ms.filter((m) => nameKey(m.title) === key || m.dueDate === t.checkpoint)
            if (hits.length !== 1) return void errors.push({ path, message: hits.length ? `${hits.length} milestones of “${p.key}” match “${t.checkpoint}”: use its title.` : `“${p.key}” has no milestone “${t.checkpoint}”.` })
            hits[0].completed = t.done
        }
    })

    warnings.push(...(await tierWarnings(ctx.userId, pending, today)))

    const changes: Change[] = []
    const writes: { p: Pending; set: Record<string, unknown>; unset: Record<string, 1> }[] = []
    for (const p of pending) {
        const entity = p.model === 'fitness' ? 'FitnessGoal' : 'Goal'
        if (!p.held) {
            changes.push({ op: 'create', entity, key: p.key, after: p.next })
            writes.push({ p, set: p.next, unset: {} })
            continue
        }
        const { before, after } = diff(p.held, p.next)
        if (!Object.keys(after).length) continue
        const set: Record<string, unknown> = {}
        const unset: Record<string, 1> = {}
        for (const [k, v] of Object.entries(after)) {
            if (v === null) unset[k] = 1
            else set[k] = v
        }
        changes.push({ op: 'update', entity, id: sid(p.held._id), key: p.key, before, after })
        writes.push({ p, set, unset })
    }

    return runWrite(ctx, 'save_goals', { errors, warnings, changes }, opts, deps, async (session) => {
        for (const w of writes) {
            const M = (w.p.model === 'fitness' ? FitnessGoal : Goal) as unknown as typeof Goal
            if (!w.p.held) await M.create([{ ...w.set, user: ctx.userId }], { session })
            else
                await M.updateOne(
                    { _id: w.p.held._id, user: ctx.userId },
                    { ...(Object.keys(w.set).length && { $set: w.set }), ...(Object.keys(w.unset).length && { $unset: w.unset }) },
                    { session, runValidators: true }
                )
        }
        return new Map()
    })
}

export async function applyDeleteGoals(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: WriteDeps = defaultDeps): Promise<ApplyResult<Record<string, unknown>>> {
    const parsed = DeleteGoalsInput.safeParse(payload)
    if (!parsed.success) return { dryRun: opts.dryRun, ok: false, errors: zodErrors(parsed.error), warnings: [], summary: { created: 0, updated: 0, deleted: 0 }, changes: [] }
    const l = await loadAll(ctx.userId)
    const targets = allTargets(l)
    const errors: ApplyError[] = []
    const changes: Change[] = []
    const gone: Target[] = []
    parsed.data.goals.forEach((ref, i) => {
        const f = findGoal(targets, ref)
        if (f.error) return void errors.push({ path: `goals.${i}`, message: f.error })
        if (gone.some((t) => sid(t.doc._id) === sid(f.hit!.doc._id))) return
        gone.push(f.hit!)
        changes.push({ op: 'delete', entity: f.hit!.model === 'fitness' ? 'FitnessGoal' : 'Goal', id: sid(f.hit!.doc._id), key: f.hit!.name, before: plain(f.hit!.doc) })
    })
    return runWrite(ctx, 'delete_goals', { errors, warnings: [], changes }, opts, deps, async (session) => {
        const removed = new Map<string, Record<string, unknown>>()
        const ids = (m: Model) => gone.filter((t) => t.model === m).map((t) => t.doc._id)
        if (ids('fitness').length) await FitnessGoal.deleteMany({ user: ctx.userId, _id: { $in: ids('fitness') } }, { session })
        if (ids('life').length) await Goal.deleteMany({ user: ctx.userId, _id: { $in: ids('life') } }, { session })
        for (const t of gone) removed.set(sid(t.doc._id), plain(t.doc))
        return removed
    })
}
