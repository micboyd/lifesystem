import { Response } from 'express'
import { Types } from 'mongoose'
import { isGoalTier } from '@adminlife/shared'
import { AuthRequest } from '../middleware/auth'
import Goal, {
    GOAL_STATUSES,
    GoalStatus,
    PROGRESS_MODES,
    ProgressMode,
} from '../models/Goal'
import { serialize } from '../lib/lifeGoalProgress'
import { readServedBy } from '../lib/fitnessGoalRules'
import { putEntry, readDue, readMeasure, readTargetValue } from '../lib/lifeGoalRules'

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function isStatus(v: unknown): v is GoalStatus {
    return typeof v === 'string' && (GOAL_STATUSES as readonly string[]).includes(v)
}

function isMode(v: unknown): v is ProgressMode {
    return typeof v === 'string' && (PROGRESS_MODES as readonly string[]).includes(v)
}

function isDateKey(v: unknown): v is string {
    return typeof v === 'string' && DATE_PATTERN.test(v)
}

/** Parse a stringified list of habit ids into unique, valid ObjectIds. */
function parseHabitIds(v: unknown): Types.ObjectId[] {
    if (!Array.isArray(v)) return []
    const seen = new Set<string>()
    const out: Types.ObjectId[] = []
    for (const raw of v) {
        const id = typeof raw === 'string' ? raw : ''
        if (Types.ObjectId.isValid(id) && !seen.has(id)) {
            seen.add(id)
            out.push(new Types.ObjectId(id))
        }
    }
    return out
}

export async function listGoals(req: AuthRequest, res: Response) {
    const goals = await Goal.find({ user: req.userId }).sort({ createdAt: -1 })
    const data = await Promise.all(goals.map((g) => serialize(g, req.userId!)))
    res.json({ message: 'OK', data })
}

export async function createGoal(req: AuthRequest, res: Response) {
    const title = typeof req.body.title === 'string' ? req.body.title.trim() : ''
    if (!title) {
        res.status(400).json({ message: 'title is required' })
        return
    }
    const goal = await Goal.create({
        user: req.userId,
        title,
        description:
            typeof req.body.description === 'string' ? req.body.description.trim() : undefined,
        targetDate: typeof req.body.targetDate === 'string' ? req.body.targetDate : undefined,
        progress:
            typeof req.body.progress === 'number'
                ? Math.min(100, Math.max(0, req.body.progress))
                : 0,
        status: isStatus(req.body.status) ? req.body.status : 'active',
        progressMode: isMode(req.body.progressMode) ? req.body.progressMode : 'manual',
        linkedHabits: parseHabitIds(req.body.linkedHabits),
        startDate: isDateKey(req.body.startDate) ? req.body.startDate : undefined,
        measure: readMeasure(req.body.measure) ?? undefined,
        goalTier: isGoalTier(req.body.goalTier) ? req.body.goalTier : undefined,
        servedBy: req.body.servedBy && typeof req.body.servedBy === 'object' ? readServedBy(req.body.servedBy) : undefined,
    })
    res.status(201).json({ message: 'Created', data: await serialize(goal, req.userId!) })
}

export async function updateGoal(req: AuthRequest, res: Response) {
    const fields: Record<string, unknown> = {}
    if (typeof req.body.title === 'string' && req.body.title.trim())
        fields.title = req.body.title.trim()
    if (typeof req.body.description === 'string')
        fields.description = req.body.description.trim() || undefined
    if (req.body.description === null) fields.description = undefined
    if (typeof req.body.targetDate === 'string')
        fields.targetDate = req.body.targetDate || undefined
    if (req.body.targetDate === null) fields.targetDate = undefined
    if (typeof req.body.progress === 'number')
        fields.progress = Math.min(100, Math.max(0, req.body.progress))
    if (isStatus(req.body.status)) fields.status = req.body.status
    if (isMode(req.body.progressMode)) fields.progressMode = req.body.progressMode
    if (Array.isArray(req.body.linkedHabits))
        fields.linkedHabits = parseHabitIds(req.body.linkedHabits)
    if (isDateKey(req.body.startDate)) fields.startDate = req.body.startDate
    if (req.body.startDate === null || req.body.startDate === '') fields.startDate = undefined
    if (req.body.goalTier === null) fields.goalTier = undefined
    else if (isGoalTier(req.body.goalTier)) fields.goalTier = req.body.goalTier
    if (req.body.servedBy === null) fields.servedBy = undefined
    else if (req.body.servedBy && typeof req.body.servedBy === 'object') fields.servedBy = readServedBy(req.body.servedBy)
    if (req.body.measure !== undefined) {
        const held = await Goal.findOne({ _id: req.params.id, user: req.userId }).select('measure').lean()
        const measure = readMeasure(req.body.measure, held?.measure)
        if (measure === undefined) {
            res.status(400).json({ message: 'A number goal needs a unit and a target' })
            return
        }
        fields.measure = measure ?? undefined
    }

    // Fields set to undefined above are being cleared.
    const $set: Record<string, unknown> = {}
    const $unset: Record<string, ''> = {}
    for (const [k, v] of Object.entries(fields)) {
        if (v === undefined) $unset[k] = ''
        else $set[k] = v
    }
    const goal = await Goal.findOneAndUpdate(
        { _id: req.params.id, user: req.userId },
        { $set, ...(Object.keys($unset).length ? { $unset } : {}) },
        { new: true }
    )
    if (!goal) {
        res.status(404).json({ message: 'Goal not found' })
        return
    }
    res.json({ message: 'Saved', data: await serialize(goal, req.userId!) })
}

export async function deleteGoal(req: AuthRequest, res: Response) {
    const goal = await Goal.findOneAndDelete({ _id: req.params.id, user: req.userId })
    if (!goal) {
        res.status(404).json({ message: 'Goal not found' })
        return
    }
    res.json({ message: 'Deleted', data: null })
}

// ── Milestones ────────────────────────────────────────────────────────────────

export async function addMilestone(req: AuthRequest, res: Response) {
    const title = typeof req.body.title === 'string' ? req.body.title.trim() : ''
    if (!title) {
        res.status(400).json({ message: 'title is required' })
        return
    }
    const goal = await Goal.findOne({ _id: req.params.id, user: req.userId })
    if (!goal) {
        res.status(404).json({ message: 'Goal not found' })
        return
    }
    const order = goal.milestones.length
    const dueDate = readDue(req.body.dueDate) ?? undefined
    const targetValue = readTargetValue(req.body.targetValue) ?? undefined
    goal.milestones.push({ title, completed: false, order, dueDate, targetValue } as never)
    await goal.save()
    res.status(201).json({ message: 'Created', data: await serialize(goal, req.userId!) })
}

export async function updateMilestone(req: AuthRequest, res: Response) {
    const goal = await Goal.findOne({ _id: req.params.id, user: req.userId })
    if (!goal) {
        res.status(404).json({ message: 'Goal not found' })
        return
    }
    const ms = goal.milestones.find((m) => m._id.toString() === req.params.milestoneId)
    if (!ms) {
        res.status(404).json({ message: 'Milestone not found' })
        return
    }
    if (typeof req.body.title === 'string' && req.body.title.trim())
        ms.title = req.body.title.trim()
    if (typeof req.body.completed === 'boolean') ms.completed = req.body.completed
    if (typeof req.body.notes === 'string') ms.notes = req.body.notes.trim() || undefined
    const due = readDue(req.body.dueDate)
    if (due !== undefined) ms.dueDate = due ?? undefined
    const value = readTargetValue(req.body.targetValue)
    if (value !== undefined) ms.targetValue = value ?? undefined
    // If all milestones are now complete, snap manual progress to 100.
    // ('auto' goals derive progress from habits, so leave it alone.)
    if (
        goal.progressMode === 'manual' &&
        goal.milestones.length > 0 &&
        goal.milestones.every((m) => m.completed)
    ) {
        goal.progress = 100
    }
    await goal.save()
    res.json({ message: 'Saved', data: await serialize(goal, req.userId!) })
}

/** Sets milestone order from a list of their ids; ids left out keep their place after. */
export async function reorderMilestones(req: AuthRequest, res: Response) {
    const ids: unknown = req.body.ids
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
        res.status(400).json({ message: 'ids must be a list of milestone ids' })
        return
    }
    const goal = await Goal.findOne({ _id: req.params.id, user: req.userId })
    if (!goal) {
        res.status(404).json({ message: 'Goal not found' })
        return
    }
    const rank = new Map((ids as string[]).map((id, i) => [id, i]))
    const sorted = [...goal.milestones].sort((a, b) => {
        const ra = rank.get(a._id.toString()) ?? ids.length + a.order
        const rb = rank.get(b._id.toString()) ?? ids.length + b.order
        return ra - rb
    })
    sorted.forEach((m, i) => (m.order = i))
    goal.milestones = sorted as never
    await goal.save()
    res.json({ message: 'Saved', data: await serialize(goal, req.userId!) })
}

export async function deleteMilestone(req: AuthRequest, res: Response) {
    const goal = await Goal.findOne({ _id: req.params.id, user: req.userId })
    if (!goal) {
        res.status(404).json({ message: 'Goal not found' })
        return
    }
    goal.milestones = goal.milestones.filter(
        (m) => m._id.toString() !== req.params.milestoneId
    ) as never
    await goal.save()
    res.json({ message: 'Deleted', data: await serialize(goal, req.userId!) })
}

// ── Number goals ─────────────────────────────────────────────────────────────

/**
 * POST /api/goals/:id/entries { date, value, note? } — the running total on a
 * day. One per day: a second for the same day replaces it.
 */
export async function addMeasureEntry(req: AuthRequest, res: Response) {
    const goal = await Goal.findOne({ _id: req.params.id, user: req.userId })
    if (!goal) {
        res.status(404).json({ message: 'Goal not found' })
        return
    }
    if (!goal.measure) {
        res.status(400).json({ message: 'This goal has no number to log against' })
        return
    }
    const { date, value, note } = req.body ?? {}
    if (!isDateKey(date) || typeof value !== 'number' || !Number.isFinite(value)) {
        res.status(400).json({ message: 'date (YYYY-MM-DD) and value (a number) are required' })
        return
    }
    goal.measure.entries = putEntry(goal.measure.entries, {
        date,
        value,
        ...(typeof note === 'string' && note.trim() ? { note: note.trim().slice(0, 400) } : {}),
    }) as never
    goal.markModified('measure')
    await goal.save()
    res.status(201).json({ message: 'Saved', data: await serialize(goal, req.userId!) })
}

/** DELETE /api/goals/:id/entries/:date — take one day's entry off. */
export async function deleteMeasureEntry(req: AuthRequest, res: Response) {
    const goal = await Goal.findOne({ _id: req.params.id, user: req.userId })
    if (!goal?.measure) {
        res.status(404).json({ message: 'Goal not found' })
        return
    }
    goal.measure.entries = goal.measure.entries.filter((e) => e.date !== req.params.date) as never
    goal.markModified('measure')
    await goal.save()
    res.json({ message: 'Deleted', data: await serialize(goal, req.userId!) })
}
