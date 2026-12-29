import { Response } from 'express'
import { ApiError, MAX_BODY_LOG_DAYS, MAX_CALENDAR_DAYS, MAX_FITNESS_PLANNER_DAYS, MAX_PLANNER_DAYS, MONTH_RE, TIER_ORDER, addDays, isRealDate, type MealSlot } from '@adminlife/shared'
import { AuthRequest } from '../middleware/auth'
import { readFinanceMonth } from '../imports/finance'
import { readFitnessLibrary, readFitnessPlanner } from '../imports/fitness'
import { readCalendar } from '../imports/calendar'
import { readBodyLog } from '../imports/body'
import { readGoals } from '../imports/goals'
import { readTrainingPlans } from '../imports/trainingPlans'
import { readPersonalBests } from '../imports/logs'
import { readSavingsTargets } from '../imports/savings'
import { readWeeklyReview } from '../imports/review'
import { readMealLibrary, readMealPlanner, readNutritionPlans, ukToday } from '../imports/nutrition'

/**
 * Read endpoints made for Claude and scripts (docs/mcp-plan.md §3.3): compact
 * projections in shapes close to the matching import; ids only where a tool
 * needs one to act on an item.
 */

/** GET /api/export/finance-month?month=YYYY-MM */
export async function exportFinanceMonth(req: AuthRequest, res: Response) {
    const month = typeof req.query.month === 'string' ? req.query.month.trim() : ''
    if (!MONTH_RE.test(month)) {
        res.status(400).json({ message: 'month must be YYYY-MM' })
        return
    }
    res.json({ message: 'OK', data: await readFinanceMonth(req.userId!, month) })
}

const SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'] as const

/** GET /api/export/meals?query=&types=lunch,dinner */
export async function exportMeals(req: AuthRequest, res: Response) {
    const query = typeof req.query.query === 'string' && req.query.query.trim() ? req.query.query.trim() : undefined
    const raw = typeof req.query.types === 'string' ? req.query.types.split(',').map((t) => t.trim()).filter(Boolean) : []
    const types = raw.filter((t): t is MealSlot => (SLOTS as readonly string[]).includes(t))
    if (types.length !== raw.length) {
        res.status(400).json({ message: `types must be from: ${SLOTS.join(', ')}` })
        return
    }
    res.json({ message: 'OK', data: await readMealLibrary(req.userId!, { query, types }) })
}

/** GET /api/export/nutrition-plans?active_on=YYYY-MM-DD (leave out for every Plan) */
export async function exportNutritionPlans(req: AuthRequest, res: Response) {
    const activeOn = typeof req.query.active_on === 'string' ? req.query.active_on.trim() : ''
    if (activeOn && !isRealDate(activeOn)) {
        res.status(400).json({ message: 'active_on must be YYYY-MM-DD' })
        return
    }
    res.json({ message: 'OK', data: await readNutritionPlans(req.userId!, { date: activeOn || ukToday(), activeOnly: !!activeOn }) })
}

/** GET /api/export/meal-planner?start=YYYY-MM-DD&end=YYYY-MM-DD (at most MAX_PLANNER_DAYS days) */
export async function exportMealPlanner(req: AuthRequest, res: Response) {
    const start = typeof req.query.start === 'string' ? req.query.start.trim() : ''
    const end = typeof req.query.end === 'string' ? req.query.end.trim() : ''
    if (!isRealDate(start) || !isRealDate(end) || end < start) {
        res.status(400).json({ message: 'start and end (YYYY-MM-DD, end not before start) are required' })
        return
    }
    if (end > addDays(start, MAX_PLANNER_DAYS - 1)) {
        res.status(400).json({ message: `Read at most ${MAX_PLANNER_DAYS} days at once.` })
        return
    }
    res.json({ message: 'OK', data: await readMealPlanner(req.userId!, { start, end }) })
}

/** GET /api/export/fitness-library?scope=strength|conditioning|both&query= */
export async function exportFitnessLibrary(req: AuthRequest, res: Response) {
    const scope = req.query.scope === 'strength' || req.query.scope === 'conditioning' ? req.query.scope : 'both'
    const query = typeof req.query.query === 'string' && req.query.query.trim() ? req.query.query.trim() : undefined
    res.json({ message: 'OK', data: await readFitnessLibrary(req.userId!, { scope, query }) })
}

/** GET /api/export/fitness-planner?start=&end=&details=1 (at most MAX_FITNESS_PLANNER_DAYS days) */
export async function exportFitnessPlanner(req: AuthRequest, res: Response) {
    const start = typeof req.query.start === 'string' ? req.query.start.trim() : ''
    const end = typeof req.query.end === 'string' ? req.query.end.trim() : ''
    if (!isRealDate(start) || !isRealDate(end) || end < start) {
        res.status(400).json({ message: 'start and end (YYYY-MM-DD, end not before start) are required' })
        return
    }
    if (end > addDays(start, MAX_FITNESS_PLANNER_DAYS - 1)) {
        res.status(400).json({ message: `Read at most ${MAX_FITNESS_PLANNER_DAYS} days at once.` })
        return
    }
    res.json({ message: 'OK', data: await readFitnessPlanner(req.userId!, { start, end, details: req.query.details === '1' }) })
}

/** GET /api/export/calendar?start=&end=&calendar=&query= (at most MAX_CALENDAR_DAYS days) */
export async function exportCalendar(req: AuthRequest, res: Response) {
    const start = typeof req.query.start === 'string' ? req.query.start.trim() : ''
    const end = typeof req.query.end === 'string' ? req.query.end.trim() : ''
    if (!isRealDate(start) || !isRealDate(end) || end < start) {
        res.status(400).json({ message: 'start and end (YYYY-MM-DD, end not before start) are required' })
        return
    }
    if (end > addDays(start, MAX_CALENDAR_DAYS - 1)) {
        res.status(400).json({ message: `Read at most ${MAX_CALENDAR_DAYS} days at once.` })
        return
    }
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
    try {
        res.json({ message: 'OK', data: await readCalendar(req.userId!, { start, end, calendar: str(req.query.calendar), query: str(req.query.query) }) })
    } catch (err) {
        if (err instanceof ApiError) {
            res.status(err.status).json({ message: err.message })
            return
        }
        throw err
    }
}

/**
 * A read over a window of days: ?start=&end= must be real dates, end not
 * before start, at most `max` days apart. Anything else in the query is
 * handed to `read` as text.
 */
export function windowRead<T>(max: number, read: (userId: string, q: { start: string; end: string; query: Record<string, string> }) => Promise<T>) {
    return async (req: AuthRequest, res: Response) => {
        const start = typeof req.query.start === 'string' ? req.query.start.trim() : ''
        const end = typeof req.query.end === 'string' ? req.query.end.trim() : ''
        if (!isRealDate(start) || !isRealDate(end) || end < start) {
            res.status(400).json({ message: 'start and end (YYYY-MM-DD, end not before start) are required' })
            return
        }
        if (end > addDays(start, max - 1)) {
            res.status(400).json({ message: `Read at most ${max} days at once.` })
            return
        }
        const query = Object.fromEntries(Object.entries(req.query).filter((e): e is [string, string] => typeof e[1] === 'string'))
        res.json({ message: 'OK', data: await read(req.userId!, { start, end, query }) })
    }
}

/** GET /api/export/body-log?start=&end= */
export const exportBodyLog = windowRead(MAX_BODY_LOG_DAYS, (userId, q) => readBodyLog(userId, q))

/** GET /api/export/goals?status=&due_before=&tier= — every goal, both models, judged; the Goals page reads it too. */
export async function exportGoals(req: AuthRequest, res: Response) {
    const status = typeof req.query.status === 'string' && ['active', 'completed', 'abandoned'].includes(req.query.status) ? req.query.status : undefined
    const dueBefore = typeof req.query.due_before === 'string' && isRealDate(req.query.due_before) ? req.query.due_before : undefined
    const tier = TIER_ORDER.find((t) => t === req.query.tier)
    res.json({ message: 'OK', data: await readGoals(req.userId!, { status, dueBefore, tier }) })
}

/** GET /api/export/training-plans?plan=&schedule=1 */
export async function exportTrainingPlans(req: AuthRequest, res: Response) {
    const plan = typeof req.query.plan === 'string' && req.query.plan.trim() ? req.query.plan.trim() : undefined
    try {
        res.json({ message: 'OK', data: await readTrainingPlans(req.userId!, { plan, schedule: req.query.schedule === '1' }) })
    } catch (err) {
        if (err instanceof ApiError) res.status(err.status).json({ message: err.message })
        else throw err
    }
}

/** GET /api/export/personal-bests?exercise=&since= */
export async function exportPersonalBests(req: AuthRequest, res: Response) {
    const exercise = typeof req.query.exercise === 'string' && req.query.exercise.trim() ? req.query.exercise.trim() : undefined
    const since = typeof req.query.since === 'string' && isRealDate(req.query.since) ? req.query.since : undefined
    res.json({ message: 'OK', data: await readPersonalBests(req.userId!, { exercise, since }) })
}

/** GET /api/export/savings-targets */
export async function exportSavingsTargets(req: AuthRequest, res: Response) {
    res.json({ message: 'OK', data: await readSavingsTargets(req.userId!) })
}

/** GET /api/export/weekly-review?today= */
export async function exportWeeklyReview(req: AuthRequest, res: Response) {
    const today = typeof req.query.today === 'string' && isRealDate(req.query.today) ? req.query.today : undefined
    res.json({ message: 'OK', data: await readWeeklyReview(req.userId!, { today }) })
}
