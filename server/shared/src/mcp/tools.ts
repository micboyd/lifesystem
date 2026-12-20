import { z } from 'zod'
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js'
import { FinancePlan, MonthString } from '../finance/schema'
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

/** Every tool, in the order clients list them. */
export const TOOLS: ToolDefinition[] = [getFinanceMonth, applyFinancePlan] as unknown as ToolDefinition[]
