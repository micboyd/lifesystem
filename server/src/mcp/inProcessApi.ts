import { ApiError, MAX_PLANNER_DAYS, MONTH_RE, TOOLS, addDays, isRealDate, type ApiClient, type ToolScope } from '@adminlife/shared'
import { hasScope, type AuthInfo } from '../middleware/auth'
import { tokenReadLimiter, tokenWriteLimiter } from '../lib/rateLimit'
import type { AuditContext } from '../lib/audit'
import { applyFinance, readFinanceMonth } from '../imports/finance'
import { applyPlanMeals, applyPlanTargets, applySaveMeals, readMealLibrary, readMealPlanner, readNutritionPlans } from '../imports/nutrition'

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
    }
}
