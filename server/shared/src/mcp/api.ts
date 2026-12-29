import type { FinanceApplyResult } from '../finance/changes'
import type { FinanceMonth } from '../finance/month'
import type { ApplyResult } from '../diff'
import type { MealLibraryItem, MealPlanner, NutritionPlanView } from '../nutrition/read'
import type { AdjustTargetsExtra, ClearPlannerExtra, CreatePlanExtra, EditPlanExtra, DeleteMealsExtra, DeletePlanExtra, PlanMealsExtra, SaveMealsExtra } from '../nutrition/plan'
import type { MealSlot } from '../nutrition/state'
import type { FitnessLibraryView, FitnessPlannerView, TrainingPlansView } from '../fitness/read'
import type { BlockView } from '../blocks/read'
import type { CalendarRead } from '../calendar/read'
import type { BodyLogView } from '../body/read'
import type { GoalsView } from '../goals/read'
import type { TierGroup } from '../goals/tiers'
import type { PersonalBestsView } from '../logs/read'
import type { SavingsTargetsView } from '../savings/read'
import type { WeeklyReviewView } from '../review/read'

/**
 * What the MCP tools need from AdminLife. The tools depend only on this, so
 * one set of tools serves two builds:
 *
 * - the remote server (/mcp on the API) implements it in-process, calling the
 *   same apply/read functions the REST routes use, as the signed-in user;
 * - the stdio build (mcp/) implements it over HTTPS with a personal token.
 *
 * Each client is made for one tool call, so it can record which tool ran.
 */
export interface ApiClient {
    getFinanceMonth(month: string): Promise<FinanceMonth>
    applyFinancePlan(plan: unknown, opts: { dryRun: boolean }): Promise<FinanceApplyResult>

    getMealLibrary(q: { query?: string; types?: MealSlot[] }): Promise<MealLibraryItem[]>
    /** Every Plan, or only those running on `date`; statuses are relative to `date`. */
    getNutritionPlans(q: { date: string; activeOnly: boolean }): Promise<NutritionPlanView[]>
    getMealPlanner(q: { start: string; end: string }): Promise<MealPlanner>
    planMeals(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<PlanMealsExtra>>
    saveMeals(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<SaveMealsExtra>>
    adjustPlanTargets(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<AdjustTargetsExtra>>
    deleteMeals(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<DeleteMealsExtra>>
    clearMealPlanner(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<ClearPlannerExtra>>
    createNutritionPlan(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<CreatePlanExtra>>
    editNutritionPlan(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<EditPlanExtra>>
    deleteNutritionPlan(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<DeletePlanExtra>>

    getFitnessLibrary(q: { scope: 'strength' | 'conditioning' | 'both'; query?: string }): Promise<FitnessLibraryView>
    getFitnessPlanner(q: { start: string; end: string; details: boolean }): Promise<FitnessPlannerView>
    saveFitnessLibrary(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<Record<string, unknown>>>
    editFitnessPlanner(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<Record<string, unknown>>>
    deleteFitnessItems(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<Record<string, unknown>>>
    saveFitnessLogs(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<Record<string, unknown>>>
    getSavingsTargets(): Promise<SavingsTargetsView>
    getWeeklyReview(q: { today: string }): Promise<WeeklyReviewView>
    saveSavingsTarget(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<Record<string, unknown>>>
    getPersonalBests(q: { exercise?: string; since?: string }): Promise<PersonalBestsView>
    getTrainingPlans(q: { plan?: string; schedule: boolean }): Promise<TrainingPlansView>
    saveTrainingPlan(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<Record<string, unknown>>>
    deleteTrainingPlan(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<Record<string, unknown>>>

    getCalendar(q: { start: string; end: string; calendar?: string; query?: string }): Promise<CalendarRead>
    editCalendarEvents(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<Record<string, unknown>>>
    editCalendars(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<Record<string, unknown>>>

    /** Blocks touching the range; an end left out is open. */
    getBlocks(q: { start?: string; end?: string }): Promise<BlockView[]>
    editBlocks(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<Record<string, unknown>>>

    getBodyLog(q: { start: string; end: string }): Promise<BodyLogView>
    saveBodyLog(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<Record<string, unknown>>>

    /** Every goal in both models, in due order; `status`, `dueBefore` and `tier` narrow it. */
    getGoals(q: { status?: string; dueBefore?: string; tier?: TierGroup }): Promise<GoalsView>
    saveGoals(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<Record<string, unknown>>>
    deleteGoals(input: unknown, opts: { dryRun: boolean }): Promise<ApplyResult<Record<string, unknown>>>
}

/** Makes the client for one call of the named tool. */
export type ApiClientFactory = (toolName: string) => ApiClient

/** A refusal the caller should see as is (bad input, missing scope, rate limit). */
export class ApiError extends Error {
    constructor(
        readonly status: number,
        message: string,
        readonly details?: unknown
    ) {
        super(message)
        this.name = 'ApiError'
    }
}
