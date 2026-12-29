import { Types } from 'mongoose'
import { isGoalTier } from '@adminlife/shared'
import {
    COACH_PACES,
    COACH_TIERS,
    FITNESS_GOAL_KINDS,
    FITNESS_GOAL_METRICS,
    FITNESS_GOAL_SCOPES,
    type FitnessGoalKind,
} from '../models/FitnessGoal'

/**
 * The rules for a fitness goal's fields, shared by the app's routes
 * (controllers/fitnessGoalController) and the goal tools (imports/goals).
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/

function num(raw: unknown): number | undefined {
    const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw
    return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : undefined
}

function text(raw: unknown): string | undefined {
    return typeof raw === 'string' ? raw.trim() : undefined
}

/** A date, null to clear, or undefined when the request didn't give a usable one. */
export function date(raw: unknown): string | null | undefined {
    if (raw === null || raw === '') return null
    return typeof raw === 'string' && DATE.test(raw) ? raw : undefined
}

/**
 * The fields a request sets, read and checked. Unknown or malformed values are
 * dropped rather than rejected, except the few a goal can't exist without —
 * those are checked by `missing` once the goal's kind is known.
 */
export function readFields(body: Record<string, unknown>): Record<string, unknown> {
    const f: Record<string, unknown> = {}
    if (FITNESS_GOAL_KINDS.includes(body.kind as FitnessGoalKind)) f.kind = body.kind
    for (const key of [
        'name',
        'exercise',
        'notes',
        'achievedNote',
        'area',
        'areaTitle',
        'targetText',
    ] as const) {
        const v = text(body[key])
        if (v !== undefined) f[key] = v
    }
    for (const key of [
        'weightKg',
        'reps',
        'distanceKm',
        'timeMin',
        'perWeek',
        'weeks',
        'amount',
        'bpm',
        'startWeeks',
        'targetWeightKg',
        'targetBodyFatPct',
    ] as const) {
        if (body[key] === null) f[key] = undefined
        const v = num(body[key])
        if (v !== undefined) f[key] = v
    }
    if (COACH_TIERS.slice(1).includes(body.tier as never)) f.tier = body.tier
    if (COACH_TIERS.includes(body.fromTier as never)) f.fromTier = body.fromTier
    if (COACH_PACES.includes(body.pace as never)) f.pace = body.pace
    if (Array.isArray(body.process)) f.process = readProcess(body.process)
    if (FITNESS_GOAL_SCOPES.includes(body.scope as never)) f.scope = body.scope
    if (FITNESS_GOAL_METRICS.includes(body.metric as never)) f.metric = body.metric
    if (body.group === null || body.group === '') f.group = null
    else if (typeof body.group === 'string' && Types.ObjectId.isValid(body.group))
        f.group = body.group
    for (const key of ['startDate', 'deadline', 'achievedAt', 'onDate', 'abandonedAt'] as const) {
        const v = date(body[key])
        if (v !== undefined) f[key] = v
    }
    if (body.goalTier === null) f.goalTier = undefined
    else if (isGoalTier(body.goalTier)) f.goalTier = body.goalTier
    if (typeof body.needsScan === 'boolean') f.needsScan = body.needsScan
    if (Array.isArray(body.checkpoints)) f.checkpoints = readCheckpoints(body.checkpoints)
    if (body.servedBy && typeof body.servedBy === 'object') f.servedBy = readServedBy(body.servedBy as Record<string, unknown>)
    return f
}

const CHECKPOINT_NUMBERS = ['weightKg', 'bodyFatPct', 'distanceKm', 'timeMin', 'reps'] as const

/** A goal's checkpoints: each needs a due date and a label; malformed ones are dropped. At most 50. */
export function readCheckpoints(raw: unknown[]) {
    return raw
        .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object')
        .filter((c) => typeof c.due === 'string' && DATE.test(c.due) && !!text(c.label))
        .slice(0, 50)
        .map((c) => {
            const out: Record<string, unknown> = { due: c.due, label: text(c.label) }
            if (typeof c._id === 'string' && Types.ObjectId.isValid(c._id)) out._id = c._id
            for (const k of CHECKPOINT_NUMBERS) {
                const v = num(c[k])
                if (v !== undefined && v > 0) out[k] = v
            }
            const done = date(c.doneAt)
            if (done) out.doneAt = done
            return out
        })
        .sort((a, b) => String(a.due).localeCompare(String(b.due)))
}

/** What serves a goal: plan ids that look like ids, and up to 20 areas. */
export function readServedBy(raw: Record<string, unknown>) {
    const ids = (v: unknown) =>
        Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && Types.ObjectId.isValid(x)))].slice(0, 20) : undefined
    const areas = Array.isArray(raw.areas)
        ? [...new Set(raw.areas.map(text).filter((x): x is string => !!x))].slice(0, 20)
        : undefined
    return { trainingPlans: ids(raw.trainingPlans), nutritionPlans: ids(raw.nutritionPlans), areas }
}

/** A Coach goal's checkpoints: malformed stages are dropped, at most 3 (Fair, Good, Excellent). */
function readProcess(raw: unknown[]) {
    return raw
        .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
        .filter(
            (s) =>
                COACH_TIERS.slice(1).includes(s.tier as never) &&
                typeof s.due === 'string' &&
                DATE.test(s.due)
        )
        .slice(0, 3)
        .map((s) => ({
            tier: s.tier,
            target: text(s.target) ?? '',
            due: s.due,
            steps: Array.isArray(s.steps)
                ? s.steps.filter((x): x is string => typeof x === 'string').slice(0, 10)
                : [],
        }))
}

/** What a goal of this kind still lacks, in words, or null when it's complete. */
export function missing(g: Record<string, unknown>): string | null {
    const has = (k: string) => typeof g[k] === 'number' && (g[k] as number) > 0
    switch (g.kind as FitnessGoalKind) {
        case 'lift':
            if (!g.exercise) return 'Pick an exercise'
            if (!has('weightKg') || !has('reps')) return 'Give a weight and reps'
            return null
        case 'reps':
            if (!g.exercise) return 'Pick an exercise'
            return has('reps') ? null : 'Give a rep count'
        case 'run':
            return has('distanceKm') ? null : 'Give a distance'
        case 'frequency':
            return has('perWeek') && has('weeks') ? null : 'Give sessions a week and weeks in a row'
        case 'total':
            return has('amount') ? null : 'Give an amount'
        case 'restingHr':
            return has('bpm') ? null : 'Give a heart rate'
        case 'coach':
            return g.area && g.tier ? null : 'Pick a Coach area and level'
        case 'body':
            return has('targetWeightKg') || has('targetBodyFatPct') ? null : 'Give a target weight or body fat'
        default:
            return 'Pick a kind of goal'
    }
}

