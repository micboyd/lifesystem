import { Response } from 'express'
import { Types } from 'mongoose'
import { AuthRequest } from '../middleware/auth'
import FitnessGoal, {
    COACH_PACES,
    COACH_TIERS,
    FITNESS_GOAL_KINDS,
    FITNESS_GOAL_METRICS,
    FITNESS_GOAL_SCOPES,
    type FitnessGoalKind,
} from '../models/FitnessGoal'
import { readBulkIds } from '../lib/bulkIds'

const DATE = /^\d{4}-\d{2}-\d{2}$/

function num(raw: unknown): number | undefined {
    const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw
    return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : undefined
}

function text(raw: unknown): string | undefined {
    return typeof raw === 'string' ? raw.trim() : undefined
}

/** A date, null to clear, or undefined when the request didn't give a usable one. */
function date(raw: unknown): string | null | undefined {
    if (raw === null || raw === '') return null
    return typeof raw === 'string' && DATE.test(raw) ? raw : undefined
}

/**
 * The fields a request sets, read and checked. Unknown or malformed values are
 * dropped rather than rejected, except the few a goal can't exist without —
 * those are checked by `missing` once the goal's kind is known.
 */
function readFields(body: Record<string, unknown>): Record<string, unknown> {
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
    for (const key of ['startDate', 'deadline', 'achievedAt'] as const) {
        const v = date(body[key])
        if (v !== undefined) f[key] = v
    }
    return f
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
function missing(g: Record<string, unknown>): string | null {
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
        default:
            return 'Pick a kind of goal'
    }
}

/** GET /api/fitness-goals */
export async function listFitnessGoals(req: AuthRequest, res: Response) {
    const goals = await FitnessGoal.find({ user: req.userId }).sort({ createdAt: 1 })
    res.json({ message: 'OK', data: goals })
}

/** POST /api/fitness-goals */
export async function createFitnessGoal(req: AuthRequest, res: Response) {
    const fields = readFields(req.body ?? {})
    if (typeof fields.startDate !== 'string') {
        res.status(400).json({ message: 'startDate must be YYYY-MM-DD' })
        return
    }
    const problem = missing(fields)
    if (problem) {
        res.status(400).json({ message: problem })
        return
    }
    const goal = await FitnessGoal.create({ ...fields, user: req.userId })
    res.status(201).json({ message: 'Created', data: goal })
}

/** PUT /api/fitness-goals/:id — any of the fields; the result must still be a whole goal. */
export async function updateFitnessGoal(req: AuthRequest, res: Response) {
    const goal = await FitnessGoal.findOne({ _id: req.params.id, user: req.userId })
    if (!goal) {
        res.status(404).json({ message: 'Goal not found' })
        return
    }
    const fields = readFields(req.body ?? {})
    goal.set(fields)
    const problem = missing(goal.toObject() as unknown as Record<string, unknown>)
    if (problem) {
        res.status(400).json({ message: problem })
        return
    }
    await goal.save()
    res.json({ message: 'Saved', data: goal })
}

/** DELETE /api/fitness-goals/:id */
export async function deleteFitnessGoal(req: AuthRequest, res: Response) {
    const goal = await FitnessGoal.findOneAndDelete({ _id: req.params.id, user: req.userId })
    if (!goal) {
        res.status(404).json({ message: 'Goal not found' })
        return
    }
    res.json({ message: 'Deleted', data: goal })
}

/** POST /api/fitness-goals/bulk-delete — the ticked goals, all at once. */
export async function bulkDeleteFitnessGoals(req: AuthRequest, res: Response) {
    const ids = readBulkIds(req.body)
    if (!ids) {
        res.status(400).json({ message: 'Send the ids to delete' })
        return
    }
    const { deletedCount } = await FitnessGoal.deleteMany({ user: req.userId, _id: { $in: ids } })
    res.json({ message: 'Deleted', data: { deleted: deletedCount ?? 0 } })
}

/**
 * POST /api/fitness-goals/bulk-start-date — `{ ids, startDate }`: the ticked
 * goals all count from one day. Deadlines stay put, so a goal whose deadline is
 * before the new start is skipped rather than left impossible.
 */
export async function bulkStartDateFitnessGoals(req: AuthRequest, res: Response) {
    const ids = readBulkIds(req.body)
    const startDate = date(req.body?.startDate)
    if (!ids || typeof startDate !== 'string') {
        res.status(400).json({ message: 'Send the ids and a startDate (YYYY-MM-DD)' })
        return
    }
    const { modifiedCount, matchedCount } = await FitnessGoal.updateMany(
        {
            user: req.userId,
            _id: { $in: ids },
            $or: [
                { deadline: null },
                { deadline: { $exists: false } },
                { deadline: { $gte: startDate } },
            ],
        },
        { $set: { startDate } }
    )
    const goals = await FitnessGoal.find({ user: req.userId, _id: { $in: ids } })
    res.json({
        message: 'Saved',
        data: { updated: modifiedCount ?? 0, skipped: ids.length - (matchedCount ?? 0), goals },
    })
}
