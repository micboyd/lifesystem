import { Response } from 'express'
import type { ApplyResult } from '@adminlife/shared'
import { AuthRequest } from '../middleware/auth'
import { contextFromRequest, type AuditContext } from '../lib/audit'
import { applyClearPlanner, applyCreatePlan, applyEditPlan, applyDeleteMeals, applyDeletePlan, applyPlanMeals, applyPlanTargets, applySaveMeals } from '../imports/nutrition'
import { applyDeleteFitnessItems, applyEditFitnessPlanner, applySaveFitnessLibrary } from '../imports/fitness'
import { applyEditCalendarEvents, applyEditCalendars } from '../imports/calendar'
import { applyEditBlocks } from '../imports/blocks'
import { applySaveBodyLog } from '../imports/body'
import { applyDeleteGoals, applySaveGoals } from '../imports/goals'
import { applyDeleteTrainingPlan, applySaveTrainingPlan } from '../imports/trainingPlans'
import { applySaveFitnessLogs } from '../imports/logs'
import { applySaveSavingsTarget } from '../imports/savings'

/**
 * The nutrition write tools over HTTP, for the stdio MCP build and scripts.
 * `?dryRun=1` previews without writing. Same path as the in-process MCP
 * server (imports/nutrition). A payload with errors answers 400 and still
 * carries the full result.
 */
export function handler(apply: (ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }) => Promise<ApplyResult<unknown>>) {
    return async (req: AuthRequest, res: Response) => {
        const dryRun = req.query.dryRun === '1'
        const result = await apply(contextFromRequest(req), req.body, { dryRun })
        if (!result.ok) {
            res.status(400).json({ message: result.errors.map((e) => e.message).join(' '), result })
            return
        }
        if (result.auditId) req.auditId = result.auditId
        res.json({ message: dryRun ? 'Preview' : 'Applied', result })
    }
}

/** POST /api/meal-plan/apply { placements } */
export const planMealsHttp = handler(applyPlanMeals)
/** POST /api/meals/save { meals } */
export const saveMealsHttp = handler(applySaveMeals)
/** POST /api/nutrition-phases/adjust-targets { plan, effective_from, targets, reason? } */
export const adjustTargetsHttp = handler(applyPlanTargets)
/** POST /api/meals/delete { meals? | all } */
export const deleteMealsHttp = handler(applyDeleteMeals)
/** POST /api/meal-plan/clear-range { start, end, slots?, meal?, include_logged? } */
export const clearPlannerHttp = handler(applyClearPlanner)
/** POST /api/nutrition-phases/create { name, type, start_date, end_date, targets, weekly_rate_kg? } */
export const createPlanHttp = handler(applyCreatePlan)
/** POST /api/nutrition-phases/delete { plan } */
export const deletePlanHttp = handler(applyDeletePlan)
/** POST /api/fitness-library/save { exercises?, workouts?, categories?, sessions?, mode? } */
export const saveFitnessLibraryHttp = handler(applySaveFitnessLibrary)
/** POST /api/fitness-library/delete { exercises?, workouts?, sessions?, categories? } */
export const deleteFitnessItemsHttp = handler(applyDeleteFitnessItems)
/** POST /api/fitness-plan/apply { add?, update?, remove?, notes? } */
export const editFitnessPlannerHttp = handler(applyEditFitnessPlanner)
/** POST /api/events/apply { add?, update?, remove? } */
export const editCalendarEventsHttp = handler(applyEditCalendarEvents)
/** POST /api/calendars/apply { add?, update?, remove? } */
export const editCalendarsHttp = handler(applyEditCalendars)
/** POST /api/blocks/apply { add?, update?, remove? } */
export const editBlocksHttp = handler(applyEditBlocks)
/** POST /api/weight-logs/apply { readings?, remove? } */
export const saveBodyLogHttp = handler(applySaveBodyLog)
/** POST /api/goals/apply { goals?, log?, tick? } */
export const saveGoalsHttp = handler(applySaveGoals)
/** POST /api/goals/delete { goals } */
export const deleteGoalsHttp = handler(applyDeleteGoals)
/** POST /api/plans/save { plan?, name?, start?, end?, goal?, phases?, loads?, readiness_rules?, sessions? } */
export const saveTrainingPlanHttp = handler(applySaveTrainingPlan)
/** POST /api/plans/delete { plan, keep_completed? } */
export const deleteTrainingPlanHttp = handler(applyDeleteTrainingPlan)
/** POST /api/workout-logs/apply { add?, update?, remove? } — strength and conditioning logs both. */
export const saveFitnessLogsHttp = handler(applySaveFitnessLogs)
/** POST /api/nutrition-phases/edit { plan, …fields } */
export const editNutritionPlanHttp = handler(applyEditPlan)
/** POST /api/savings-targets/save { target?, name?, …figures } */
export const saveSavingsTargetHttp = handler(applySaveSavingsTarget)
