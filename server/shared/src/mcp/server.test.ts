import { describe, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { ApiError, type ApiClient } from './api'
import { createAdminLifeMcpServer } from './server'
import { addDays, currentDate, currentMonth } from './tools'
import type { FinanceApplyResult } from '../finance/changes'

const PLAN = { month: '2027-01', groups: [{ name: 'Income', type: 'income', rows: [{ name: 'Salary', amount: 4000 }] }] }

function okResult(dryRun: boolean): FinanceApplyResult {
    return {
        dryRun,
        ok: true,
        errors: [],
        warnings: [],
        summary: { created: 1, updated: 0, deleted: 0, month: '2027-01', totals: { income: 4000, expense: 0, savings: 0, leftOver: 4000 }, groupsCreated: [], rows: [], untouched: [] },
        changes: [{ op: 'create', entity: 'FinanceRow', key: 'Income → Salary', after: { recurringAmount: 4000 } }],
        ...(dryRun ? {} : { auditId: 'a1' }),
    }
}

function nutritionResult<S>(dryRun: boolean, extra: S) {
    return { dryRun, ok: true, errors: [], warnings: [], summary: { created: 0, updated: 0, deleted: 0, ...extra }, changes: [] }
}

/** An in-memory ApiClient that records what each tool asked for. */
function fakeApi(overrides: Partial<ApiClient> = {}) {
    const calls: { tool: string; method: string; args: unknown[] }[] = []
    const factory = (tool: string): ApiClient => ({
        async getFinanceMonth(month) {
            calls.push({ tool, method: 'getFinanceMonth', args: [month] })
            if (overrides.getFinanceMonth) return overrides.getFinanceMonth(month)
            return { month, groups: [], totals: { income: 0, expense: 0, savings: 0, leftOver: 0 } }
        },
        async applyFinancePlan(plan, opts) {
            calls.push({ tool, method: 'applyFinancePlan', args: [plan, opts] })
            if (overrides.applyFinancePlan) return overrides.applyFinancePlan(plan, opts)
            return okResult(opts.dryRun)
        },
        async getMealLibrary(q) {
            calls.push({ tool, method: 'getMealLibrary', args: [q] })
            return []
        },
        async getNutritionPlans(q) {
            calls.push({ tool, method: 'getNutritionPlans', args: [q] })
            return []
        },
        async getMealPlanner(q) {
            calls.push({ tool, method: 'getMealPlanner', args: [q] })
            return { ...q, days: [] }
        },
        async planMeals(input, opts) {
            calls.push({ tool, method: 'planMeals', args: [input, opts] })
            return nutritionResult(opts.dryRun, { days: [] })
        },
        async saveMeals(input, opts) {
            calls.push({ tool, method: 'saveMeals', args: [input, opts] })
            return nutritionResult(opts.dryRun, { plannedUpdated: 0 })
        },
        async adjustPlanTargets(input, opts) {
            calls.push({ tool, method: 'adjustPlanTargets', args: [input, opts] })
            return nutritionResult(opts.dryRun, {})
        },
        async deleteMeals(input, opts) {
            calls.push({ tool, method: 'deleteMeals', args: [input, opts] })
            return nutritionResult(opts.dryRun, { meals: [], plannedRemoved: 0, loggedKept: 0 })
        },
        async clearMealPlanner(input, opts) {
            calls.push({ tool, method: 'clearMealPlanner', args: [input, opts] })
            return nutritionResult(opts.dryRun, { removed: 0, awayKept: 0, loggedKept: 0 })
        },
        async createNutritionPlan(input, opts) {
            calls.push({ tool, method: 'createNutritionPlan', args: [input, opts] })
            return nutritionResult(opts.dryRun, {})
        },
        async deleteNutritionPlan(input, opts) {
            calls.push({ tool, method: 'deleteNutritionPlan', args: [input, opts] })
            return nutritionResult(opts.dryRun, {})
        },
        async getFitnessLibrary(q) {
            calls.push({ tool, method: 'getFitnessLibrary', args: [q] })
            return { scope: q.scope }
        },
        async getFitnessPlanner(q) {
            calls.push({ tool, method: 'getFitnessPlanner', args: [q] })
            return { start: q.start, end: q.end, locations: [], weekNotes: [], days: [] }
        },
        async saveFitnessLibrary(input, opts) {
            calls.push({ tool, method: 'saveFitnessLibrary', args: [input, opts] })
            return nutritionResult(opts.dryRun, {})
        },
        async editFitnessPlanner(input, opts) {
            calls.push({ tool, method: 'editFitnessPlanner', args: [input, opts] })
            return nutritionResult(opts.dryRun, {})
        },
        async deleteFitnessItems(input, opts) {
            calls.push({ tool, method: 'deleteFitnessItems', args: [input, opts] })
            return nutritionResult(opts.dryRun, {})
        },
        async getCalendar(q) {
            calls.push({ tool, method: 'getCalendar', args: [q] })
            return { start: q.start, end: q.end, calendars: [], events: [] }
        },
        async editCalendarEvents(input, opts) {
            calls.push({ tool, method: 'editCalendarEvents', args: [input, opts] })
            return nutritionResult(opts.dryRun, {})
        },
        async editCalendars(input, opts) {
            calls.push({ tool, method: 'editCalendars', args: [input, opts] })
            return nutritionResult(opts.dryRun, {})
        },
        ...later(tool, calls),
    })
    return { factory, calls }
}

/** Methods added for the 2027 plan: reads answer {}, writes an empty result. */
const LATER_READS = ['getBlocks', 'getBodyLog', 'getGoals', 'getTrainingPlans', 'getPersonalBests', 'getSavingsTargets', 'getWeeklyReview'] as const
const LATER_WRITES = ['editBlocks', 'saveBodyLog', 'saveGoals', 'deleteGoals', 'saveTrainingPlan', 'deleteTrainingPlan', 'saveFitnessLogs', 'editNutritionPlan', 'saveSavingsTarget'] as const
function later(tool: string, calls: { tool: string; method: string; args: unknown[] }[]): Pick<ApiClient, (typeof LATER_READS)[number] | (typeof LATER_WRITES)[number]> {
    const out: Record<string, (...args: unknown[]) => Promise<unknown>> = {}
    for (const m of LATER_READS)
        out[m] = async (...args) => {
            calls.push({ tool, method: m, args })
            return {}
        }
    for (const m of LATER_WRITES)
        out[m] = async (input, opts) => {
            calls.push({ tool, method: m, args: [input, opts] })
            return nutritionResult((opts as { dryRun: boolean }).dryRun, {})
        }
    return out as unknown as Pick<ApiClient, (typeof LATER_READS)[number] | (typeof LATER_WRITES)[number]>
}

async function connect(factory: (tool: string) => ApiClient) {
    const server = createAdminLifeMcpServer(factory, { version: 'test' })
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test', version: '1' })
    await Promise.all([server.connect(serverSide), client.connect(clientSide)])
    return client
}

const textOf = (r: unknown) => ((r as { content: { text: string }[] }).content[0].text)

describe('AdminLife MCP tools', () => {
    it('the delete tools pass their input through, as a dry run unless told otherwise', async () => {
        const { factory, calls } = fakeApi()
        const client = await connect(factory)
        await client.callTool({ name: 'delete_meals', arguments: { meals: ['Chilli'] } })
        await client.callTool({ name: 'clear_meal_planner', arguments: { start: '2027-01-01', end: '2027-02-11', dry_run: false } })
        expect(calls[0]).toEqual({ tool: 'delete_meals', method: 'deleteMeals', args: [{ meals: ['Chilli'] }, { dryRun: true }] })
        expect(calls[1]).toMatchObject({ method: 'clearMealPlanner', args: [{ start: '2027-01-01', end: '2027-02-11', include_logged: false }, { dryRun: false }] })
    })

    it('lists every tool with its schema and hints', async () => {
        const client = await connect(fakeApi().factory)
        const { tools } = await client.listTools()
        expect(tools.map((t) => t.name)).toEqual([
            'get_finance_month',
            'apply_finance_plan',
            'get_savings_targets',
            'save_savings_target',
            'get_weekly_review',
            'get_meal_library',
            'get_nutrition_plans',
            'get_meal_planner',
            'plan_meals',
            'save_meals',
            'adjust_plan_targets',
            'create_nutrition_plan',
            'edit_nutrition_plan',
            'delete_nutrition_plan',
            'delete_meals',
            'clear_meal_planner',
            'get_fitness_library',
            'get_fitness_planner',
            'save_fitness_library',
            'edit_fitness_planner',
            'delete_fitness_items',
            'save_fitness_logs',
            'get_personal_bests',
            'get_training_plans',
            'save_training_plan',
            'delete_training_plan',
            'get_calendar',
            'edit_calendar_events',
            'edit_calendars',
            'get_blocks',
            'edit_blocks',
            'get_body_log',
            'save_body_log',
            'get_goals',
            'save_goals',
            'delete_goals',
        ])
        const deletes = ['delete_nutrition_plan', 'delete_training_plan', 'delete_meals', 'clear_meal_planner', 'delete_fitness_items', 'edit_fitness_planner', 'edit_calendar_events', 'edit_calendars', 'edit_blocks', 'save_body_log', 'delete_goals', 'save_fitness_logs']
        for (const t of tools) {
            const writes = !t.name.startsWith('get_')
            expect(t.annotations?.readOnlyHint).toBe(!writes)
            if (writes) expect(t.inputSchema.properties).toHaveProperty('dry_run')
            if (writes) expect((t.inputSchema.properties as Record<string, { default?: unknown }>).dry_run.default).toBe(true)
            if (writes && t.name !== 'apply_finance_plan') expect(t.annotations?.destructiveHint).toBe(deletes.includes(t.name))
            if (deletes.includes(t.name)) expect(t.description).toMatch(/dry_run true first/)
        }
        const apply = tools.find((t) => t.name === 'apply_finance_plan')!
        expect(apply.annotations?.readOnlyHint).toBe(false)
        expect(Object.keys(apply.inputSchema.properties ?? {})).toEqual(['plan', 'dry_run'])
        expect(tools[0].annotations?.readOnlyHint).toBe(true)
    })

    it('get_finance_month defaults to this month and passes the tool name to the client', async () => {
        const { factory, calls } = fakeApi()
        const client = await connect(factory)
        const res = await client.callTool({ name: 'get_finance_month', arguments: {} })
        expect(calls).toEqual([{ tool: 'get_finance_month', method: 'getFinanceMonth', args: [currentMonth()] }])
        expect(JSON.parse(textOf(res)).month).toBe(currentMonth())
        await client.callTool({ name: 'get_finance_month', arguments: { month: '2026-11' } })
        expect(calls[1].args).toEqual(['2026-11'])
    })

    it('rejects a malformed month before calling the API', async () => {
        const { factory, calls } = fakeApi()
        const client = await connect(factory)
        const res = await client.callTool({ name: 'get_finance_month', arguments: { month: 'December' } })
        expect(res.isError).toBe(true)
        expect(calls).toHaveLength(0)
    })

    it('apply_finance_plan is a dry run unless dry_run is false', async () => {
        const { factory, calls } = fakeApi()
        const client = await connect(factory)
        const dry = await client.callTool({ name: 'apply_finance_plan', arguments: { plan: PLAN } })
        expect(calls[0]).toMatchObject({ tool: 'apply_finance_plan', args: [PLAN, { dryRun: true }] })
        expect(JSON.parse(textOf(dry))).toMatchObject({ dryRun: true, ok: true })
        expect(dry.isError).toBe(false)

        const applied = await client.callTool({ name: 'apply_finance_plan', arguments: { plan: PLAN, dry_run: false } })
        expect(calls[1].args[1]).toEqual({ dryRun: false })
        expect(JSON.parse(textOf(applied))).toMatchObject({ dryRun: false, auditId: 'a1' })
    })

    it('marks a plan with errors as a tool error, with the errors in the result', async () => {
        const bad: FinanceApplyResult = { ...okResult(true), ok: false, errors: [{ path: '', message: 'Group "X" is new, so it needs a "type".' }], changes: [] }
        const client = await connect(fakeApi({ applyFinancePlan: async () => bad }).factory)
        const res = await client.callTool({ name: 'apply_finance_plan', arguments: { plan: PLAN } })
        expect(res.isError).toBe(true)
        expect(textOf(res)).toContain('needs a \\"type\\"')
    })

    it('passes API refusals through and hides unexpected errors', async () => {
        const refused = await connect(
            fakeApi({ applyFinancePlan: async () => { throw new ApiError(403, 'This token doesn’t have the "write" scope.') } }).factory
        )
        const r1 = await refused.callTool({ name: 'apply_finance_plan', arguments: { plan: PLAN, dry_run: false } })
        expect(r1.isError).toBe(true)
        expect(textOf(r1)).toContain('"write" scope')

        const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
        const broken = await connect(fakeApi({ getFinanceMonth: async () => { throw new Error('mongo exploded at 10.0.0.1') } }).factory)
        const r2 = await broken.callTool({ name: 'get_finance_month', arguments: {} })
        expect(r2.isError).toBe(true)
        expect(textOf(r2)).not.toContain('mongo')
        spy.mockRestore()
    })

    it('the planner defaults to this week and refuses spans over 42 days before calling the API', async () => {
        const { factory, calls } = fakeApi()
        const client = await connect(factory)
        await client.callTool({ name: 'get_meal_planner', arguments: {} })
        expect(calls[0].args).toEqual([{ start: currentDate(), end: addDays(currentDate(), 6) }])
        const long = await client.callTool({ name: 'get_meal_planner', arguments: { start: '2027-01-01', end: '2027-03-01' } })
        expect(long.isError).toBe(true)
        expect(calls).toHaveLength(1)
    })

    it('get_nutrition_plans reads every Plan unless active_on is given', async () => {
        const { factory, calls } = fakeApi()
        const client = await connect(factory)
        await client.callTool({ name: 'get_nutrition_plans', arguments: {} })
        await client.callTool({ name: 'get_nutrition_plans', arguments: { active_on: '2027-01-05' } })
        expect(calls.map((c) => c.args[0])).toEqual([{ date: currentDate(), activeOnly: false }, { date: '2027-01-05', activeOnly: true }])
    })

    it('the nutrition write tools are dry runs unless dry_run is false', async () => {
        const { factory, calls } = fakeApi()
        const client = await connect(factory)
        const placements = [{ date: '2027-01-04', slot: 'lunch', meal: 'Chicken tray' }]
        await client.callTool({ name: 'plan_meals', arguments: { placements } })
        await client.callTool({ name: 'save_meals', arguments: { meals: [{ name: 'Soup' }], dry_run: false } })
        await client.callTool({ name: 'adjust_plan_targets', arguments: { plan: 'Cut', effective_from: '2027-01-04', targets: { calories: 1900 } } })
        expect(calls).toEqual([
            { tool: 'plan_meals', method: 'planMeals', args: [{ placements }, { dryRun: true }] },
            { tool: 'save_meals', method: 'saveMeals', args: [{ meals: [{ name: 'Soup' }] }, { dryRun: false }] },
            { tool: 'adjust_plan_targets', method: 'adjustPlanTargets', args: [{ plan: 'Cut', effective_from: '2027-01-04', targets: { calories: 1900 } }, { dryRun: true }] },
        ])
    })

    it('get_calendar defaults to two weeks from today and passes writes through as dry runs', async () => {
        const { factory, calls } = fakeApi()
        const client = await connect(factory)
        await client.callTool({ name: 'get_calendar', arguments: {} })
        const tooLong = await client.callTool({ name: 'get_calendar', arguments: { start: '2027-01-01', end: '2027-06-01' } })
        expect(tooLong.isError).toBe(true)
        await client.callTool({ name: 'edit_calendar_events', arguments: { remove: [{ id: 'abc' }] } })
        await client.callTool({ name: 'edit_calendars', arguments: { add: [{ name: 'Gym' }], dry_run: false } })
        expect(calls).toEqual([
            { tool: 'get_calendar', method: 'getCalendar', args: [{ start: currentDate(), end: addDays(currentDate(), 13) }] },
            { tool: 'edit_calendar_events', method: 'editCalendarEvents', args: [{ remove: [{ id: 'abc' }] }, { dryRun: true }] },
            { tool: 'edit_calendars', method: 'editCalendars', args: [{ add: [{ name: 'Gym' }] }, { dryRun: false }] },
        ])
    })

    it('get_blocks passes the range on, refuses bad dates, and edit_blocks is a dry run unless told otherwise', async () => {
        const { factory, calls } = fakeApi()
        const client = await connect(factory)
        await client.callTool({ name: 'get_blocks', arguments: {} })
        await client.callTool({ name: 'get_blocks', arguments: { start: '2027-01-01', end: '2027-12-31' } })
        expect((await client.callTool({ name: 'get_blocks', arguments: { start: '2027-02-30' } })).isError).toBe(true)
        expect((await client.callTool({ name: 'get_blocks', arguments: { start: '2027-02-02', end: '2027-02-01' } })).isError).toBe(true)
        await client.callTool({ name: 'edit_blocks', arguments: { remove: [{ id: 'abc' }] } })
        await client.callTool({ name: 'edit_blocks', arguments: { remove: [{ id: 'abc' }], dry_run: false } })
        expect(calls).toEqual([
            { tool: 'get_blocks', method: 'getBlocks', args: [{}] },
            { tool: 'get_blocks', method: 'getBlocks', args: [{ start: '2027-01-01', end: '2027-12-31' }] },
            { tool: 'edit_blocks', method: 'editBlocks', args: [{ remove: [{ id: 'abc' }] }, { dryRun: true }] },
            { tool: 'edit_blocks', method: 'editBlocks', args: [{ remove: [{ id: 'abc' }] }, { dryRun: false }] },
        ])
    })
})
