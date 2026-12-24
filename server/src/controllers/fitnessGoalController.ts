import { Response } from 'express'
import { AuthRequest } from '../middleware/auth'
import FitnessGoal from '../models/FitnessGoal'
import { date, missing, readFields } from '../lib/fitnessGoalRules'
import { readBulkIds } from '../lib/bulkIds'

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
