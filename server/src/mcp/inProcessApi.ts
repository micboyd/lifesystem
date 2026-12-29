import { ApiError, MAX_BODY_LOG_DAYS, MAX_CALENDAR_DAYS, MAX_FITNESS_PLANNER_DAYS, MAX_PLANNER_DAYS, MONTH_RE, TOOLS, addDays, isRealDate, type ApiClient, type ToolScope } from '@adminlife/shared'
import { hasScope, type AuthInfo } from '../middleware/auth'
import { tokenReadLimiter, tokenWriteLimiter } from '../lib/rateLimit'
import type { AuditContext } from '../lib/audit'
import { applyFinance, readFinanceMonth } from '../imports/finance'
import {
    applyClearPlanner,
    applyCreatePlan, applyEditPlan,
    applyDeleteMeals,
    applyDeletePlan,
    applyPlanMeals,
    applyPlanTargets,
    applySaveMeals,
    readMealLibrary,
    readMealPlanner,
    readNutritionPlans,
} from '../imports/nutrition'
import { applyDeleteFitnessItems, applyEditFitnessPlanner, applySaveFitnessLibrary, readFitnessLibrary, readFitnessPlanner } from '../imports/fitness'
import { applyEditCalendarEvents, applyEditCalendars, readCalendar } from '../imports/calendar'
import { applyEditBlocks, readBlocks } from '../imports/blocks'
import { applySaveBodyLog, readBodyLog } from '../imports/body'
import { applyDeleteGoals, applySaveGoals, readGoals } from '../imports/goals'
import { applyDeleteTrainingPlan, applySaveTrainingPlan, readTrainingPlans } from '../imports/trainingPlans'
import { applySaveFitnessLogs, readPersonalBests } from '../imports/logs'
import { applySaveSavingsTarget, readSavingsTargets } from '../imports/savings'
import { readWeeklyReview } from '../imports/review'

/**
 * The ApiClient the remote MCP server's tools use: the same functions the
 * REST routes call, run in-process as the caller. Each call is checked like
 * an HTTP request would be — the tool's scope, then the token's rate limit —
 * and writes are audited as source `mcp` with the tool's name.
 */
export function inProcessApi(caller: { userId: string; auth: AuthInfo }, tool: string): ApiClient {
    const ctx: AuditContext = { userId: caller.userId, auth: caller.auth, source: 'mcp', tool, method: 'TOOL', route: '/mcp' }
    const scope: ToolScope = TOOLS.find((t) => t.name === tool)?.scope ?? 'write'

    function admit() {
        if (!hasScope(caller.auth, scope)) {
            throw new ApiError(403, `This connection doesn’t have the "${scope}" scope. Reconnect AdminLife and allow ${scope === 'write' ? 'changes' : 'reading'}.`)
        }
        const key = caller.auth.kind === 'session' ? caller.userId : caller.auth.tokenId
        const limit = (scope === 'write' ? tokenWriteLimiter : tokenReadLimiter).take(key)
        if (!limit.ok) throw new ApiError(429, `Rate limit reached. Try again in ${limit.retryAfterSec} s.`)
    }

    return {
        async getFinanceMonth(month) {
            admit()
            if (!MONTH_RE.test(month)) throw new ApiError(400, 'month must be YYYY-MM')
            return readFinanceMonth(caller.userId, month)
        },
        async applyFinancePlan(plan, opts) {
            admit()
            return (await applyFinance(ctx, plan, { dryRun: opts.dryRun })).result
        },
        async getMealLibrary(q) {
            admit()
            return readMealLibrary(caller.userId, q)
        },
        async getNutritionPlans(q) {
            admit()
            if (!isRealDate(q.date)) throw new ApiError(400, 'active_on must be YYYY-MM-DD')
            return readNutritionPlans(caller.userId, q)
        },
        async getMealPlanner(q) {
            admit()
            if (!isRealDate(q.start) || !isRealDate(q.end) || q.end < q.start) throw new ApiError(400, 'start and end must be dates, end not before start')
            if (q.end > addDays(q.start, MAX_PLANNER_DAYS - 1)) throw new ApiError(400, `Read at most ${MAX_PLANNER_DAYS} days at once.`)
            return readMealPlanner(caller.userId, q)
        },
        async planMeals(input, opts) {
            admit()
            return applyPlanMeals(ctx, input, opts)
        },
        async saveMeals(input, opts) {
            admit()
            return applySaveMeals(ctx, input, opts)
        },
        async adjustPlanTargets(input, opts) {
            admit()
            return applyPlanTargets(ctx, input, opts)
        },
        async deleteMeals(input, opts) {
            admit()
            return applyDeleteMeals(ctx, input, opts)
        },
        async clearMealPlanner(input, opts) {
            admit()
            return applyClearPlanner(ctx, input, opts)
        },
        async createNutritionPlan(input, opts) {
            admit()
            return applyCreatePlan(ctx, input, opts)
        },
        async deleteNutritionPlan(input, opts) {
            admit()
            return applyDeletePlan(ctx, input, opts)
        },
        async getFitnessLibrary(q) {
            admit()
            return readFitnessLibrary(caller.userId, q)
        },
        async getFitnessPlanner(q) {
            admit()
            if (!isRealDate(q.start) || !isRealDate(q.end) || q.end < q.start) throw new ApiError(400, 'start and end must be dates, end not before start')
            if (q.end > addDays(q.start, MAX_FITNESS_PLANNER_DAYS - 1)) throw new ApiError(400, `Read at most ${MAX_FITNESS_PLANNER_DAYS} days at once.`)
            return readFitnessPlanner(caller.userId, q)
        },
        async saveFitnessLibrary(input, opts) {
            admit()
            return applySaveFitnessLibrary(ctx, input, opts)
        },
        async editFitnessPlanner(input, opts) {
            admit()
            return applyEditFitnessPlanner(ctx, input, opts)
        },
        async deleteFitnessItems(input, opts) {
            admit()
            return applyDeleteFitnessItems(ctx, input, opts)
        },
        async getCalendar(q) {
            admit()
            if (!isRealDate(q.start) || !isRealDate(q.end) || q.end < q.start) throw new ApiError(400, 'start and end must be dates, end not before start')
            if (q.end > addDays(q.start, MAX_CALENDAR_DAYS - 1)) throw new ApiError(400, `Read at most ${MAX_CALENDAR_DAYS} days at once.`)
            return readCalendar(caller.userId, q)
        },
        async editCalendarEvents(input, opts) {
            admit()
            return applyEditCalendarEvents(ctx, input, opts)
        },
        async editCalendars(input, opts) {
            admit()
            return applyEditCalendars(ctx, input, opts)
        },
        async getBlocks(q) {
            admit()
            if ([q.start, q.end].some((d) => d !== undefined && !isRealDate(d))) throw new ApiError(400, 'start and end must be real dates (YYYY-MM-DD)')
            if (q.start && q.end && q.end < q.start) throw new ApiError(400, 'end is before start')
            return readBlocks(caller.userId, q)
        },
        async editBlocks(input, opts) {
            admit()
            return applyEditBlocks(ctx, input, opts)
        },
        async getBodyLog(q) {
            admit()
            window(q, MAX_BODY_LOG_DAYS)
            return readBodyLog(caller.userId, q)
        },
        async saveBodyLog(input, opts) {
            admit()
            return applySaveBodyLog(ctx, input, opts)
        },
        async getGoals(q) {
            admit()
            if (q.dueBefore && !isRealDate(q.dueBefore)) throw new ApiError(400, 'due_before must be YYYY-MM-DD')
            return readGoals(caller.userId, q)
        },
        async saveGoals(input, opts) {
            admit()
            return applySaveGoals(ctx, input, opts)
        },
        async deleteGoals(input, opts) {
            admit()
            return applyDeleteGoals(ctx, input, opts)
        },
        async getWeeklyReview(q) {
            admit()
            if (!isRealDate(q.today)) throw new ApiError(400, 'today must be YYYY-MM-DD')
            return readWeeklyReview(caller.userId, q)
        },
        async getSavingsTargets() {
            admit()
            return readSavingsTargets(caller.userId)
        },
        async saveSavingsTarget(input, opts) {
            admit()
            return applySaveSavingsTarget(ctx, input, opts)
        },
        async editNutritionPlan(input, opts) {
            admit()
            return applyEditPlan(ctx, input, opts)
        },
        async saveFitnessLogs(input, opts) {
            admit()
            return applySaveFitnessLogs(ctx, input, opts)
        },
        async getPersonalBests(q) {
            admit()
            if (q.since && !isRealDate(q.since)) throw new ApiError(400, 'since must be YYYY-MM-DD')
            return readPersonalBests(caller.userId, q)
        },
        async getTrainingPlans(q) {
            admit()
            return readTrainingPlans(caller.userId, q)
        },
        async saveTrainingPlan(input, opts) {
            admit()
            return applySaveTrainingPlan(ctx, input, opts)
        },
        async deleteTrainingPlan(input, opts) {
            admit()
            return applyDeleteTrainingPlan(ctx, input, opts)
        },
    }

    function window(q: { start: string; end: string }, max: number) {
        if (!isRealDate(q.start) || !isRealDate(q.end) || q.end < q.start) throw new ApiError(400, 'start and end must be dates, end not before start')
        if (q.end > addDays(q.start, max - 1)) throw new ApiError(400, `Read at most ${max} days at once.`)
    }
}
