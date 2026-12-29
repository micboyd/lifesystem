import { z } from 'zod'
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js'
import { FinancePlan, MonthString } from '../finance/schema'
import { AdjustTargetsInput, ClearMealPlannerInput, CreatePlanInput, EditPlanInput, DateString, DeleteMealsInput, DeletePlanInput, MealSlotSchema, PlanMealsInput, SaveMealsInput } from '../nutrition/schema'
import { MAX_CLEAR_DAYS } from '../nutrition/plan'
import { isRealDate } from '../nutrition/state'
import { DeleteFitnessItemsInput, DeleteTrainingPlanInput, EditFitnessPlannerInput, FITNESS_LIBRARY_SCOPES, GetTrainingPlansInput, MAX_PLANNER_ADDS, SaveFitnessLibraryInput, SaveTrainingPlanInput } from '../fitness/schema'
import { EditBlocksInput } from '../blocks/schema'
import { EditCalendarEventsInput, EditCalendarsInput } from '../calendar/schema'
import { MAX_BODY_LOG_DAYS, SaveBodyLogInput } from '../body/schema'
import { DeleteGoalsInput, GOAL_STATUSES, SaveGoalsInput } from '../goals/schema'
import { TIER_ORDER } from '../goals/tiers'
import { GetPersonalBestsInput, SaveFitnessLogsInput } from '../logs/schema'
import { SaveSavingsTargetInput } from '../savings/schema'
import { GetWeeklyReviewInput } from '../review/schema'
import type { ApiClient } from './api'

export type ToolScope = 'read' | 'write'

/** A tool, free of any transport: name, schema, and what it does with an ApiClient. */
export interface ToolDefinition<Shape extends z.ZodRawShape = z.ZodRawShape> {
    name: string
    title: string
    description: string
    /** The token scope the tool needs. */
    scope: ToolScope
    inputSchema: Shape
    annotations: ToolAnnotations
    run(api: ApiClient, input: z.infer<z.ZodObject<Shape>>): Promise<{ result: unknown; isError?: boolean }>
}

function define<Shape extends z.ZodRawShape>(def: ToolDefinition<Shape>): ToolDefinition<Shape> {
    return def
}

/** "YYYY-MM" for today in the UK, where the user lives (dynos run UTC). */
export function currentMonth(now = new Date()): string {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit' }).formatToParts(now)
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
    return `${get('year')}-${get('month')}`
}

export const getFinanceMonth = define({
    name: 'get_finance_month',
    title: 'Read a finance month',
    description:
        'Read one month of the AdminLife finance sheet: each group (income, expense, savings) with its rows and the ' +
        'amount the month shows, budget type (daily/weekly, with £ per week for weekly budgets), pot, and the month ' +
        'totals and money left over. "planned" appears when a manual figure replaces the planned amount. ' +
        'Use it before drafting a plan for apply_finance_plan.',
    scope: 'read',
    inputSchema: {
        month: MonthString.optional().describe('The month, "YYYY-MM". Defaults to the current month.'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(api, input) {
        return { result: await api.getFinanceMonth(input.month ?? currentMonth()) }
    },
})

export const applyFinancePlan = define({
    name: 'apply_finance_plan',
    title: 'Apply a finance plan',
    description:
        'Change the AdminLife finance sheet from a month onwards. Groups and rows are matched by name; rows are added, ' +
        'changed, stopped ("end": true) or added for one month ("oneOff": true). Earlier months keep their amounts. ' +
        'Rows the plan does not mention are left alone. Nothing is ever hard-deleted: a manual figure the plan ' +
        'replaces is soft-deleted and can be put back.\n\n' +
        'ALWAYS call with dry_run true first (the default). It writes nothing and returns every change with before ' +
        'and after values, the new month totals, warnings and errors. Show the user the changes and totals, and only ' +
        'call again with dry_run false, with the same plan, once they have said yes.',
    scope: 'write',
    inputSchema: {
        plan: FinancePlan.describe('The plan document: { month, groups: [{ name, type?, amount? | rows: [...] }] }.'),
        dry_run: z.boolean().default(true).describe('true (default): preview only. false: write the changes.'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(api, input) {
        const result = await api.applyFinancePlan(input.plan, { dryRun: input.dry_run })
        return { result, isError: !result.ok }
    },
})

/** "YYYY-MM-DD" for today in the UK. */
export function currentDate(now = new Date()): string {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
    return `${get('year')}-${get('month')}-${get('day')}`
}

/** `date` plus `days`, as "YYYY-MM-DD". */
export function addDays(date: string, days: number): string {
    const [y, m, d] = date.split('-').map(Number)
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** The most days get_meal_planner reads at once. */
export const MAX_PLANNER_DAYS = 42

const DRY_RUN_RULE =
    'ALWAYS call with dry_run true first (the default). It writes nothing and returns every change, warnings and ' +
    'errors. Show the user the changes, and only call again with dry_run false, with the same input, once they have said yes.'

const dryRun = z.boolean().default(true).describe('true (default): preview only. false: write the changes.')

const writeHints: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }

const TIER_RULE =
    'Every goal has a tier the user chooses by hand: half_year and full_year are the few that define the year (aim ' +
    'for 2 active of each, life and fitness together), stretch is a bonus, and null is a supporting goal. Never ' +
    'work a tier out from the due date. A tier doesn’t change how a goal is judged.'

export const getWeeklyReview = define({
    name: 'get_weekly_review',
    title: 'Read the weekly review',
    description:
        'The weekly review, worked out as the app’s Weekly review page does it: on a Sunday the week ending today, ' +
        'any other day last week. Training (sessions done, skipped, missed, extra), food (calories, protein, meals, ' +
        'the average day, the balance) and body (weigh-ins, latest weight and body fat, rate against the Plan), each ' +
        'scored with the week before; every active goal as done, on_track, at_risk, missed or no_data with a ' +
        'one-sentence reason, its tier and its next checkpoint, in tier order; every day of the next 14 with training, events, goal dates ' +
        'and Plan or phase changes; drinking (calendar events marked as drinking) this month and last; sleep from ' +
        'the watch; everyday spending against the week before; and the suggested focus. Read it before a weekly ' +
        'check-in.\n\n' +
        TIER_RULE +
        ' Lead with half-year and full-year goals. A stretch goal at risk or missed is not a problem to fix, and is ' +
        'never the week’s focus.',
    scope: 'read',
    inputSchema: GetWeeklyReviewInput.shape,
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(api, input) {
        return { result: await api.getWeeklyReview({ today: input.today ?? currentDate() }) }
    },
})

export const getSavingsTargets = define({
    name: 'get_savings_targets',
    title: 'Read savings targets',
    description:
        'Read the savings target plans, priority first then soonest: for each the pot, the monthly amount, the ' +
        'start and end months, interest, whether interest alone gets there, its status, whether it counts in the ' +
        'combined total, and the month the figures were worked out in. Also the combined monthly amount now, the ' +
        'next month it changes, and the included plans in finishing order. Amounts in £.',
    scope: 'read',
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(api) {
        return { result: await api.getSavingsTargets() }
    },
})

export const saveSavingsTarget = define({
    name: 'save_savings_target',
    title: 'Make or change a savings target',
    description:
        'Make a savings target plan, or change one by name or id, worked out with the app’s own calculation: ' +
        'target mode gives the monthly amount to reach target_amount by end_month; contribution mode projects the ' +
        'pot from monthly_amount. Interest compounds monthly; saving lands at each month’s end. On a change, only ' +
        'the fields sent change, and any change to the numbers (or rework: true) works the plan out again from this ' +
        'month, as the app does; name, notes, priority and included change on their own.\n\n' +
        DRY_RUN_RULE,
    scope: 'write',
    inputSchema: {
        ...SaveSavingsTargetInput.shape,
        dry_run: dryRun,
    },
    annotations: { ...writeHints, idempotentHint: true },
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.saveSavingsTarget(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

export const getMealLibrary = define({
    name: 'get_meal_library',
    title: 'Read the meal library',
    description:
        'Read the AdminLife meal library: each meal’s name, which slots it is for (breakfast/lunch/dinner/snack), ' +
        'macros per serving (a tray: per box), ingredients, recipe steps and notes. Meal names are what plan_meals ' +
        'and save_meals take.',
    scope: 'read',
    inputSchema: {
        query: z.string().optional().describe('Only meals whose name contains this (ignoring case).'),
        types: z.array(MealSlotSchema).optional().describe('Only meals for any of these slots.'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(api, input) {
        return { result: await api.getMealLibrary({ query: input.query, types: input.types }) }
    },
})

export const getNutritionPlans = define({
    name: 'get_nutrition_plans',
    title: 'Read nutrition Plans',
    description:
        'Read the user’s nutrition Plans: dated stretches (cut / maintain / gain) with daily calorie and macro ' +
        'targets. Each Plan says whether it is running, upcoming or finished, the targets in force, its opening ' +
        'targets, every dated target change with its reason, the intended kg per week, its goal, its training-day ' +
        'settings (calories up on hard days, down on rest days, and whether each week balances), and its meal week ' +
        'if it has one. get_meal_planner gives each day’s type and adjusted target.',
    scope: 'read',
    inputSchema: {
        active_on: DateString.optional().describe('Only the Plans running on this date. Leave out for every Plan.'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(api, input) {
        return { result: await api.getNutritionPlans({ date: input.active_on ?? currentDate(), activeOnly: !!input.active_on }) }
    },
})

export const getMealPlanner = define({
    name: 'get_meal_planner',
    title: 'Read the meal planner',
    description:
        'Read the nutrition planner day by day: each slot’s meals with macros and status (planned / eaten / ' +
        'skipped), away notes (at an event, no meal), the day’s total and what’s eaten, and the running Plan’s ' +
        `targets with what's left. On a Plan with training days, each day also has its type (hard / standard / ` +
        `rest, from the fitness planner) with the reason, the target moved for it, and the Plan's own target. ` +
        `Up to ${MAX_PLANNER_DAYS} days at once. Read it before plan_meals.\n\n` +
        'Training days: rest is nothing planned or recovery only; hard is a match, club training, a run of 60 ' +
        'minutes or more, a session marked hard, or two or more sessions; standard is anything else. Skipped ' +
        'sessions don’t count. ',
    scope: 'read',
    inputSchema: {
        start: DateString.optional().describe('First day. Defaults to today (UK).'),
        end: DateString.optional().describe('Last day, inclusive. Defaults to six days after start (a week).'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(api, input) {
        const start = input.start ?? currentDate()
        const end = input.end ?? addDays(start, 6)
        if (!isRealDate(start) || !isRealDate(end)) return { result: 'start and end must be real dates (YYYY-MM-DD).', isError: true }
        if (end < start) return { result: 'end is before start.', isError: true }
        if (end > addDays(start, MAX_PLANNER_DAYS - 1)) return { result: `Read at most ${MAX_PLANNER_DAYS} days at once.`, isError: true }
        return { result: await api.getMealPlanner({ start, end }) }
    },
})

export const planMeals = define({
    name: 'plan_meals',
    title: 'Put meals on the planner',
    description:
        'Add meals to nutrition planner slots, as planned meals (the user ticks them when eaten). Each placement is ' +
        'a date, a slot and either a library meal by name (its macros are copied) or a one-off name with macros. ' +
        'It only adds: meals already on a slot stay, nothing is removed or ticked, and a slot with an away note is ' +
        'refused. The result shows each day’s totals before and after against the Plan’s targets.\n\n' +
        DRY_RUN_RULE,
    scope: 'write',
    inputSchema: {
        placements: PlanMealsInput.shape.placements.describe('The meals to add: [{ date, slot, meal } or { date, slot, name, macros }].'),
        dry_run: dryRun,
    },
    annotations: writeHints,
    async run(api, input) {
        const result = await api.planMeals({ placements: input.placements }, { dryRun: input.dry_run })
        return { result, isError: !result.ok }
    },
})

export const saveMeals = define({
    name: 'save_meals',
    title: 'Add or edit library meals',
    description:
        'Add meals to the meal library, or edit existing ones, matched by name ignoring case. An edit changes only ' +
        'the fields given. Changing a meal’s macros also updates the days it is still only planned on; days ' +
        'already eaten keep what they were logged with. To rename a meal, give its current name and newName; ' +
        'its planned days take the new name, and a name already in use is refused. Nothing is deleted.\n\n' +
        DRY_RUN_RULE,
    scope: 'write',
    inputSchema: {
        meals: SaveMealsInput.shape.meals.describe('The meals: [{ name, newName?, types?, macros?, ingredients?, method?, notes?, batchOf? }].'),
        dry_run: dryRun,
    },
    annotations: { ...writeHints, idempotentHint: true },
    async run(api, input) {
        const result = await api.saveMeals({ meals: input.meals }, { dryRun: input.dry_run })
        return { result, isError: !result.ok }
    },
})

export const adjustPlanTargets = define({
    name: 'adjust_plan_targets',
    title: 'Change a Plan’s targets',
    description:
        'Change a nutrition Plan’s daily targets from a date on, kept in the Plan’s history: days before the date ' +
        'keep the targets they had, so past adherence is not rewritten. Calories are required; a macro left out ' +
        'keeps the figure in force that day. A second change on the same date replaces the first.\n\n' +
        DRY_RUN_RULE,
    scope: 'write',
    inputSchema: {
        ...AdjustTargetsInput.shape,
        dry_run: dryRun,
    },
    annotations: { ...writeHints, idempotentHint: true },
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.adjustPlanTargets(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

const DELETE_RULE =
    'Deletes are real: ALWAYS call with dry_run true first (the default) and show the user exactly what goes, ' +
    'including anything else the delete touches, then call again with dry_run false only once they have said yes. ' +
    'Every applied delete is recorded in full in the audit log, so it can be put back.'

const deleteHints: ToolAnnotations = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }

export const deleteMeals = define({
    name: 'delete_meals',
    title: 'Delete library meals',
    description:
        'Delete meals from the meal library, by name (matched ignoring case, as in save_meals; a name two meals ' +
        'share needs the ids from get_meal_library), or every meal with all: true. A name not in the library is an ' +
        'error. Entries of those meals that are still planned are removed; eaten and skipped entries stay as ' +
        'history, with the name and macros they were logged with. Deleted meals are kept hidden, so they can be ' +
        'put back.\n\n' +
        DELETE_RULE,
    scope: 'write',
    inputSchema: {
        ...DeleteMealsInput.shape,
        dry_run: dryRun,
    },
    annotations: deleteHints,
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.deleteMeals(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

export const clearMealPlanner = define({
    name: 'clear_meal_planner',
    title: 'Clear the meal planner',
    description:
        'Remove entries from the nutrition planner between two dates, both included, optionally only some slots or ' +
        'only entries with one name. By default only planned entries go; eaten and skipped ones (logged history) ' +
        `stay unless include_logged is true. Away notes are always left alone. Up to ${MAX_CLEAR_DAYS} days at once.\n\n` +
        DELETE_RULE,
    scope: 'write',
    inputSchema: {
        ...ClearMealPlannerInput.shape,
        dry_run: dryRun,
    },
    annotations: deleteHints,
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.clearMealPlanner(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

export const createNutritionPlan = define({
    name: 'create_nutrition_plan',
    title: 'Create a nutrition Plan',
    description:
        'Create a nutrition Plan: a dated stretch (cut / maintain / gain) with daily calorie and macro targets and, ' +
        'optionally, the intended kg per week, a goal (weight, body fat, date) and training days: calories up on ' +
        'hard days and down on rest days, read from the fitness planner, with balance_week keeping each ' +
        'Monday-to-Sunday week averaging the target. Calories are required. It may not overlap another Plan: the ' +
        'error names the one in the way. Change its targets later with adjust_plan_targets, and anything else with ' +
        'edit_nutrition_plan.\n\n' +
        'Training days: rest is nothing planned or recovery only; hard is a match, club training, a run of 60 ' +
        'minutes or more, a session marked hard, or two or more sessions; standard is anything else. Skipped ' +
        'sessions don’t count. ' + '\n\n' +
        DRY_RUN_RULE,
    scope: 'write',
    inputSchema: {
        ...CreatePlanInput.shape,
        dry_run: dryRun,
    },
    annotations: writeHints,
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.createNutritionPlan(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

export const editNutritionPlan = define({
    name: 'edit_nutrition_plan',
    title: 'Edit a nutrition Plan',
    description:
        'Change a nutrition Plan’s name, type, dates, kg per week, goal, training days or notes: only the fields ' +
        'sent change, and null clears one. New dates may not overlap another Plan, or leave one of its dated ' +
        'target changes outside it; the error says which. Targets change with adjust_plan_targets, which keeps ' +
        'their history.\n\n' +
        DRY_RUN_RULE,
    scope: 'write',
    inputSchema: {
        ...EditPlanInput.shape,
        dry_run: dryRun,
    },
    annotations: { ...writeHints, idempotentHint: true },
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.editNutritionPlan(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

export const deleteNutritionPlan = define({
    name: 'delete_nutrition_plan',
    title: 'Delete a nutrition Plan',
    description:
        'Delete a nutrition Plan by name (ignoring case), with its target history and meal week. Meals and planner ' +
        'entries are not touched.\n\n' +
        DELETE_RULE,
    scope: 'write',
    inputSchema: {
        ...DeletePlanInput.shape,
        dry_run: dryRun,
    },
    annotations: deleteHints,
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.deleteNutritionPlan(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

/** The most days get_fitness_planner reads at once. */
export const MAX_FITNESS_PLANNER_DAYS = 63

export const getFitnessLibrary = define({
    name: 'get_fitness_library',
    title: 'Read the fitness library',
    description:
        'Read the AdminLife fitness library: strength exercises and workouts (warm-up / main / cool-down lines naming ' +
        'exercises, with sets, reps, rest and notes), and conditioning categories and sessions (timed parts, purpose, ' +
        'level, watch steps). Items are in the shape save_fitness_library takes, each with its id for the planner ' +
        'and delete tools.',
    scope: 'read',
    inputSchema: {
        scope: z.enum(FITNESS_LIBRARY_SCOPES).default('both').describe('strength, conditioning or both (default).'),
        query: z.string().optional().describe('Only items whose name contains this (ignoring case).'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(api, input) {
        return { result: await api.getFitnessLibrary({ scope: input.scope, query: input.query }) }
    },
})

export const getFitnessPlanner = define({
    name: 'get_fitness_planner',
    title: 'Read the fitness planner',
    description:
        'Read the fitness planner day by day: each planned workout or conditioning session (with its entry id, part ' +
        'of the day, location, skipped or not, the training plan that placed it and the plan phase the day is in), ' +
        'day and week flags, the list of training locations, and what was actually logged. With include_log_details, each planned workout also carries that ' +
        `day's loads (target weight, sets and reps from its plan). Up to ${MAX_FITNESS_PLANNER_DAYS} days at once. ` +
        'Read it before edit_fitness_planner.',
    scope: 'read',
    inputSchema: {
        start: DateString.optional().describe('First day. Defaults to today (UK).'),
        end: DateString.optional().describe('Last day, inclusive. Defaults to six days after start (a week).'),
        include_log_details: z.boolean().default(false).describe('true: include each logged exercise’s sets (weight × reps), and each planned workout’s loads for the day.'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(api, input) {
        const start = input.start ?? currentDate()
        const end = input.end ?? addDays(start, 6)
        if (!isRealDate(start) || !isRealDate(end)) return { result: 'start and end must be real dates (YYYY-MM-DD).', isError: true }
        if (end < start) return { result: 'end is before start.', isError: true }
        if (end > addDays(start, MAX_FITNESS_PLANNER_DAYS - 1)) return { result: `Read at most ${MAX_FITNESS_PLANNER_DAYS} days at once.`, isError: true }
        return { result: await api.getFitnessPlanner({ start, end, details: input.include_log_details }) }
    },
})

export const saveFitnessLibrary = define({
    name: 'save_fitness_library',
    title: 'Add or edit fitness library items',
    description:
        'Add exercises, workouts, conditioning categories and sessions to the fitness library, or edit existing ones. ' +
        'Items are matched by name ignoring case, and sent in the shape get_fitness_library returns. A workout names ' +
        'its exercises; ones not in the library are added. An edited item takes the whole item sent: fields left out ' +
        'are cleared, so send the full item, changed. Ids stay the same, so the planner and logs keep pointing at it. ' +
        'mode "merge" (default) adds and edits; "add" only adds new names. This tool never removes anything: use ' +
        'delete_fitness_items.\n\n' +
        DRY_RUN_RULE,
    scope: 'write',
    inputSchema: {
        ...SaveFitnessLibraryInput.shape,
        dry_run: dryRun,
    },
    annotations: { ...writeHints, idempotentHint: true },
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.saveFitnessLibrary(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

export const editFitnessPlanner = define({
    name: 'edit_fitness_planner',
    title: 'Change the fitness planner',
    description:
        'Change the fitness planner in one go. add: put a workout or conditioning session (by id or name) on a day and ' +
        'part of the day; with plan it joins that training plan’s schedule, and with repeat it goes on every so many ' +
        `weeks until a date, leaving out the except days (at most ${MAX_PLANNER_ADDS} entries a call once expanded). ` +
        'Sending the same add again places nothing new, even for a day whose entry was since moved or swapped. ' +
        'update: move an entry (by entry id) to another day or part, swap in another workout or session (replace), ' +
        'attach it to a plan or detach it (plan: null), mark it skipped with a reason or unskip it, or silence its ' +
        'clash / overload warnings. location (on add and update) says where it is done. locations: add, rename, ' +
        'recolour or delete the places the user trains. remove: take entries off the planner (an entry sent to the watch comes off the ' +
        'Garmin calendar too). Moves, swaps and removals of a plan’s entries are kept in its schedule, so re-applying ' +
        'the plan in the app keeps them. notes: set or remove a day or week flag. Every item is checked first; if any ' +
        'is wrong, nothing is written.\n\n' +
        DRY_RUN_RULE,
    scope: 'write',
    inputSchema: {
        ...EditFitnessPlannerInput.shape,
        dry_run: dryRun,
    },
    annotations: { ...writeHints, destructiveHint: true },
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.editFitnessPlanner(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

export const saveFitnessLogs = define({
    name: 'save_fitness_logs',
    title: 'Log, edit or delete workouts and sessions',
    description:
        'Record what was done, as the app does. add: a strength workout (by id or name; its lines are copied into the ' +
        'log, with the sets you send by exercise) or a conditioning session (by id or name, or just a name), on a day, ' +
        'with minutes, a run’s distance_km and time, RPE, feel and notes. A second log of the same workout or session ' +
        'on the same day is refused, naming the one there: update it instead. update: change a log by id (null clears ' +
        'a field). remove: delete logs by id; a run linked from the watch is let go, not deleted. Runs logged here ' +
        'count for goals and personal bests like watch runs, and a log linked to a watch run counts once.\n\n' +
        DELETE_RULE,
    scope: 'write',
    inputSchema: {
        ...SaveFitnessLogsInput.shape,
        dry_run: dryRun,
    },
    annotations: { ...writeHints, destructiveHint: true },
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.saveFitnessLogs(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

export const getPersonalBests = define({
    name: 'get_personal_bests',
    title: 'Read personal bests',
    description:
        'Personal bests from the logs: for each exercise the heaviest set, the best estimated one-rep max and the ' +
        'biggest session; the latest days a lift’s heaviest set was beaten; and the fastest 1 km, 5 km, 10 km, half ' +
        'and full marathon from watch runs and logged runs (the fastest stretch of a longer watch run counts), plus ' +
        'the longest run.',
    scope: 'read',
    inputSchema: GetPersonalBestsInput.shape,
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(api, input) {
        return { result: await api.getPersonalBests({ exercise: input.exercise, since: input.since }) }
    },
})

export const getTrainingPlans = define({
    name: 'get_training_plans',
    title: 'Read training plans',
    description:
        'Read training plans: dates, goal, phases (with their dates and which one is current), loads (target weight, ' +
        'sets and reps by exercise and date), readiness rules, the week at a glance, the library items each plan uses, ' +
        'and how many sessions it has scheduled and on the planner. With schedule, the day-by-day schedule too.',
    scope: 'read',
    inputSchema: GetTrainingPlansInput.shape,
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(api, input) {
        return { result: await api.getTrainingPlans({ plan: input.plan, schedule: input.schedule }) }
    },
})

export const saveTrainingPlan = define({
    name: 'save_training_plan',
    title: 'Make or edit a training plan',
    description:
        'Make a full training plan in one call, or edit one (by id or name): its name, dates, goal, phases, loads, ' +
        'readiness rules and sessions. ' +
        'Only the fields sent change. Phases merge by name and loads by exercise and start day; send remove: true to ' +
        'take one off. A load gives from (and optionally to) or a phase, whose dates it takes. Phases must sit inside ' +
        'the plan and not overlap. sessions puts library workouts and conditioning sessions on the plan and the ' +
        'planner, on a day or repeating; make any that don’t exist yet with save_fitness_library first. Move, swap or ' +
        'remove placed sessions with edit_fitness_planner, and delete a plan with delete_training_plan.\n\n' +
        DRY_RUN_RULE,
    scope: 'write',
    inputSchema: {
        ...SaveTrainingPlanInput.shape,
        dry_run: dryRun,
    },
    annotations: { ...writeHints, idempotentHint: true },
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.saveTrainingPlan(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

export const deleteTrainingPlan = define({
    name: 'delete_training_plan',
    title: 'Delete a training plan',
    description:
        'Delete a training plan, by id or name, and take the sessions it placed off the planner (those sent to the ' +
        'watch come off the Garmin calendar too). Sessions already done stay unless keep_completed is false. Logs, and ' +
        'the workouts, sessions and exercises in the library, are not touched: delete_fitness_items removes those.\n\n' +
        DELETE_RULE,
    scope: 'write',
    inputSchema: {
        ...DeleteTrainingPlanInput.shape,
        dry_run: dryRun,
    },
    annotations: deleteHints,
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.deleteTrainingPlan(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

export const deleteFitnessItems = define({
    name: 'delete_fitness_items',
    title: 'Delete fitness library items',
    description:
        'Delete exercises, workouts, conditioning sessions or categories from the fitness library, by id (from ' +
        'get_fitness_library) or name (ignoring case; a name two items share needs ids, which is how duplicates are ' +
        'cleared). As in the app: a deleted exercise is taken out of every workout that uses it; a deleted workout or ' +
        'session drops off the planner, while logs of what was done stay; a deleted category leaves its sessions ' +
        'without one. Deleted items are kept hidden, so they can be restored.\n\n' +
        DELETE_RULE,
    scope: 'write',
    inputSchema: {
        ...DeleteFitnessItemsInput.shape,
        dry_run: dryRun,
    },
    annotations: deleteHints,
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.deleteFitnessItems(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

/** The most days get_calendar reads at once. */
export const MAX_CALENDAR_DAYS = 92

export const getCalendar = define({
    name: 'get_calendar',
    title: 'Read the calendar',
    description:
        'Read the AdminLife calendar: its calendars (layers, with colour, default and visibility) and every event ' +
        'between two days, repeating ones expanded into their occurrences. Each event has its id, calendar, dates, ' +
        'part of the day (morning / afternoon / evening, or "na" for Other), time, notes, location, type and flags. ' +
        'Occurrences of a repeating event share the series id and carry recurrence and seriesStart; imported meetings ' +
        `are marked imported and can't be changed here. Up to ${MAX_CALENDAR_DAYS} days at once. Read it before ` +
        'edit_calendar_events.',
    scope: 'read',
    inputSchema: {
        start: DateString.optional().describe('First day. Defaults to today (UK).'),
        end: DateString.optional().describe('Last day, inclusive. Defaults to 13 days after start (two weeks).'),
        calendar: z.string().optional().describe('Only events on this calendar (id or name).'),
        query: z.string().optional().describe('Only events whose title, notes or location contain this (ignoring case).'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(api, input) {
        const start = input.start ?? currentDate()
        const end = input.end ?? addDays(start, 13)
        if (!isRealDate(start) || !isRealDate(end)) return { result: 'start and end must be real dates (YYYY-MM-DD).', isError: true }
        if (end < start) return { result: 'end is before start.', isError: true }
        if (end > addDays(start, MAX_CALENDAR_DAYS - 1)) return { result: `Read at most ${MAX_CALENDAR_DAYS} days at once.`, isError: true }
        return { result: await api.getCalendar({ start, end, calendar: input.calendar, query: input.query }) }
    },
})

export const editCalendarEvents = define({
    name: 'edit_calendar_events',
    title: 'Add, change or delete calendar events',
    description:
        'Change calendar events in one go, with the app’s rules. add: new events (all day, or from a part of one day ' +
        'to a part of another; a time alone sets the part). update: change an event by id; only the fields sent change ' +
        '(null clears time, notes, location or recurrence). On a repeating event, occurrence_date changes just that ' +
        'occurrence, which becomes a one-off; without it the whole series changes. remove: delete an event by id (a ' +
        'repeating one: the whole series), or with occurrence_date only that occurrence. Two events on the same ' +
        'calendar can’t share a part of a day (repeating and Other events are exempt), as in the app. Imported ' +
        'meetings are read-only. Every item is checked first; if any is wrong, nothing is written.\n\n' +
        DELETE_RULE,
    scope: 'write',
    inputSchema: {
        ...EditCalendarEventsInput.shape,
        dry_run: dryRun,
    },
    annotations: { ...writeHints, destructiveHint: true },
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.editCalendarEvents(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

export const editCalendars = define({
    name: 'edit_calendars',
    title: 'Add, change or delete calendars',
    description:
        'Manage the calendars (layers) events live on. add: new calendars by name (names are unique). update: rename, ' +
        'recolour, show or hide one, or make it the default (the default is always shown). remove: delete calendars; ' +
        'as in the app, their events move to the default calendar rather than being deleted, and the default itself ' +
        'can’t be deleted.\n\n' +
        DELETE_RULE,
    scope: 'write',
    inputSchema: {
        ...EditCalendarsInput.shape,
        dry_run: dryRun,
    },
    annotations: { ...writeHints, destructiveHint: true },
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.editCalendars(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

export const getBlocks = define({
    name: 'get_blocks',
    title: 'Read blocks',
    description:
        'Read the blocks on the AdminLife calendar’s year view. A block says what a stretch of time is for, e.g. ' +
        '"Rugby and running base", 4 January to 30 April 2027: a name, a first and last day (both included), a ' +
        'colour and an optional note. It is only a label: it is not linked to goals, plans or sessions. Returns every ' +
        'block touching the range, first to last, with its id; the one covering today (UK) has current true. Without ' +
        'dates it returns them all. Read it before edit_blocks.',
    scope: 'read',
    inputSchema: {
        start: DateString.optional().describe('Only blocks ending on or after this day.'),
        end: DateString.optional().describe('Only blocks starting on or before this day.'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(api, input) {
        const { start, end } = input
        if ([start, end].some((d) => d !== undefined && !isRealDate(d))) return { result: 'start and end must be real dates (YYYY-MM-DD).', isError: true }
        if (start && end && end < start) return { result: 'end is before start.', isError: true }
        return { result: await api.getBlocks({ start, end }) }
    },
})

export const editBlocks = define({
    name: 'edit_blocks',
    title: 'Add, change or delete blocks',
    description:
        'Change blocks in one go. add: new blocks with a name, first and last day (both included), and optionally a ' +
        'colour and note. update: change a block by id; only the fields sent change (null clears the note). remove: ' +
        'delete a block by id. Two blocks can’t share a day, but one can start the day after another ends, and gaps ' +
        'are fine. Overlaps are checked on the final result of the whole call, so blocks can be moved together. Every ' +
        'item is checked first; if any is wrong, nothing is written.\n\n' +
        DELETE_RULE,
    scope: 'write',
    inputSchema: {
        ...EditBlocksInput.shape,
        dry_run: dryRun,
    },
    annotations: { ...writeHints, destructiveHint: true },
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.editBlocks(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

/** Checks a read window: real dates, in order, no longer than `max` days. Null when fine. */
function badWindow(start: string, end: string, max: number): string | null {
    if (!isRealDate(start) || !isRealDate(end)) return 'start and end must be real dates (YYYY-MM-DD).'
    if (end < start) return 'end is before start.'
    if (end > addDays(start, max - 1)) return `Read at most ${max} days at once.`
    return null
}

export const getBodyLog = define({
    name: 'get_body_log',
    title: 'Read body measurements',
    description:
        'Read weigh-ins between two dates: weight, body fat (with how it was measured: scan, scale or estimate), ' +
        'waist and the other tape measurements, notes, and how many progress photos each day has. Also returns the ' +
        'smoothed weight and body fat, kg per week over the last four weeks, and the average weight of the last two ' +
        'fortnights. Defaults to the last 90 days.',
    scope: 'read',
    inputSchema: {
        start: DateString.optional().describe('First day. Defaults to 89 days before end.'),
        end: DateString.optional().describe('Last day, inclusive. Defaults to today (UK).'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(api, input) {
        const end = input.end ?? currentDate()
        const start = input.start ?? addDays(end, -89)
        const bad = badWindow(start, end, MAX_BODY_LOG_DAYS)
        if (bad) return { result: bad, isError: true }
        return { result: await api.getBodyLog({ start, end }) }
    },
})

export const saveBodyLog = define({
    name: 'save_body_log',
    title: 'Save body measurements',
    description:
        'Add or correct weigh-ins, one reading per day, and remove readings. On a day that already has a reading, a ' +
        'field left out keeps its value and null clears it; a new day needs weight_kg. Give body_fat_method with body ' +
        'fat: only a scan can complete a body-fat goal that needs one. remove takes dates; a day with progress photos ' +
        'is refused, because removing it in the app deletes the photos too.\n\n' +
        DRY_RUN_RULE,
    scope: 'write',
    inputSchema: {
        ...SaveBodyLogInput.shape,
        dry_run: dryRun,
    },
    annotations: { ...writeHints, destructiveHint: true, idempotentHint: true },
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.saveBodyLog(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

export const getGoals = define({
    name: 'get_goals',
    title: 'Read goals',
    description:
        'Read every goal, fitness and life alike, in due order: what it measures, its target, progress and best so ' +
        'far, its checkpoints or milestones (met, missed, next or upcoming), what serves it, and a verdict: done, ' +
        'on_track, at_risk (a checkpoint passed unmet, or the trend misses the next one), missed or no_data (too ' +
        'little logged to judge), with the reason in one sentence. Fitness goals are judged from the logs the same ' +
        'way the app’s Goals page judges them.\n\n' +
        TIER_RULE,
    scope: 'read',
    inputSchema: {
        status: z.enum(GOAL_STATUSES).optional().describe('Only goals with this status. Defaults to every goal.'),
        due_before: DateString.optional().describe('Only goals due on or before this day.'),
        tier: z.enum(TIER_ORDER).optional().describe('Only goals of this tier; supporting is goals with no tier.'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(api, input) {
        return { result: await api.getGoals({ status: input.status, dueBefore: input.due_before, tier: input.tier }) }
    },
})

export const saveGoals = define({
    name: 'save_goals',
    title: 'Add or edit goals',
    description:
        'Add goals or edit them by name (or id), matched ignoring case across fitness and life goals. A new goal ' +
        'needs a track: lift (exercise, kg, reps), reps (exercise, reps), run (km, optional minutes, optional on_date ' +
        'for a race), body (kg and/or body_fat_pct, needs_scan), number (unit, start, target, such as £ raised) or ' +
        'milestones. An edit changes only the fields sent; checkpoints and served_by, when sent, replace the list. A ' +
        'checkpoint with a number is judged from the logs; one without is ticked by hand. log adds dated entries to ' +
        'number goals (the running total that day). tick ticks or unticks a checkpoint or milestone. The older kinds ' +
        '(frequency, total, restingHr, coach) are read only here, except their tier: edit them in the app.\n\n' +
        TIER_RULE +
        ' Set one only when the user says so; null clears it and leaving it out keeps it. The dry run shows a tier ' +
        'change as goalTier, and warns when it makes more than 2 active half-year or full-year goals: tell the user, ' +
        'but it still saves.\n\n' +
        DRY_RUN_RULE,
    scope: 'write',
    inputSchema: {
        ...SaveGoalsInput.shape,
        dry_run: dryRun,
    },
    annotations: { ...writeHints, idempotentHint: true },
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.saveGoals(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

export const deleteGoals = define({
    name: 'delete_goals',
    title: 'Delete goals',
    description:
        'Delete goals by name or id, fitness or life. The whole goal goes, with its checkpoints, milestones and ' +
        'entries; the logs it read are not touched. A name two goals share is refused: name one by id.\n\n' +
        DRY_RUN_RULE,
    scope: 'write',
    inputSchema: {
        ...DeleteGoalsInput.shape,
        dry_run: dryRun,
    },
    annotations: { ...writeHints, destructiveHint: true, idempotentHint: true },
    async run(api, input) {
        const { dry_run, ...rest } = input
        const result = await api.deleteGoals(rest, { dryRun: dry_run })
        return { result, isError: !result.ok }
    },
})

/** Every tool, in the order clients list them. */
export const TOOLS: ToolDefinition[] = [
    getFinanceMonth,
    applyFinancePlan,
    getSavingsTargets,
    saveSavingsTarget,
    getWeeklyReview,
    getMealLibrary,
    getNutritionPlans,
    getMealPlanner,
    planMeals,
    saveMeals,
    adjustPlanTargets,
    createNutritionPlan,
    editNutritionPlan,
    deleteNutritionPlan,
    deleteMeals,
    clearMealPlanner,
    getFitnessLibrary,
    getFitnessPlanner,
    saveFitnessLibrary,
    editFitnessPlanner,
    deleteFitnessItems,
    saveFitnessLogs,
    getPersonalBests,
    getTrainingPlans,
    saveTrainingPlan,
    deleteTrainingPlan,
    getCalendar,
    editCalendarEvents,
    editCalendars,
    getBlocks,
    editBlocks,
    getBodyLog,
    saveBodyLog,
    getGoals,
    saveGoals,
    deleteGoals,
] as unknown as ToolDefinition[]
