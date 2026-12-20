import { z } from 'zod'
import { MONTH_RE } from './reader'

/**
 * The finance plan document as a typed schema, for tool inputs (Claude sees
 * it as JSON Schema). It checks shape only; the planner does the real
 * validation and explains every problem, so nothing here is stricter than
 * the planner.
 */
export const MonthString = z.string().regex(MONTH_RE, 'Use "YYYY-MM".')

export const FinancePlanRow = z.object({
    name: z.string().describe('Row name. Matched to existing rows in the group by name, ignoring case.'),
    amount: z.number().optional().describe('£ per month. Give this or "weekly".'),
    weekly: z.number().optional().describe('£ per Mon–Sun week; makes the row a weekly budget.'),
    budget: z
        .union([z.enum(['daily', 'weekly']), z.literal(false)])
        .optional()
        .describe('Track the row as a daily or weekly budget, or false to stop tracking it.'),
    oneOff: z.boolean().optional().describe('Only in this month.'),
    end: z.boolean().optional().describe('Stop the row from this month on (no amount).'),
    pot: z.string().optional().describe('Pot name within the group, created if new.'),
})

export const FinancePlanGroup = z.object({
    name: z.string().describe('Group name. Matched to existing groups by name, ignoring case.'),
    type: z.enum(['income', 'expense', 'savings']).optional().describe('Needed for a new group.'),
    amount: z.number().optional().describe('Savings groups only: £ per month.'),
    rows: z.array(FinancePlanRow).optional().describe('Income and expense groups: their rows.'),
})

export const FinancePlan = z.object({
    month: MonthString.describe('First month the plan applies to. Earlier months keep their amounts.'),
    groups: z.array(FinancePlanGroup).min(1),
})

export type FinancePlanInput = z.infer<typeof FinancePlan>
