import { z } from 'zod'
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js'
import { FinancePlan, MonthString } from '../finance/schema'
import { AdjustTargetsInput, DateString, MealSlotSchema, PlanMealsInput, SaveMealsInput } from '../nutrition/schema'
import { isRealDate } from '../nutrition/state'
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
        'targets, every dated target change with its reason, the intended kg per week, and its meal week if it has one.',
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
        `targets with what's left. Up to ${MAX_PLANNER_DAYS} days at once. Read it before plan_meals.`,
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
        'already eaten keep what they were logged with. Nothing is deleted.\n\n' +
        DRY_RUN_RULE,
    scope: 'write',
    inputSchema: {
        meals: SaveMealsInput.shape.meals.describe('The meals: [{ name, types?, macros?, ingredients?, method?, notes?, batchOf? }].'),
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

/** Every tool, in the order clients list them. */
export const TOOLS: ToolDefinition[] = [
    getFinanceMonth,
    applyFinancePlan,
    getMealLibrary,
    getNutritionPlans,
    getMealPlanner,
    planMeals,
    saveMeals,
    adjustPlanTargets,
] as unknown as ToolDefinition[]
