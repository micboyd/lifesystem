import { z } from 'zod'

/** Tool input for save_savings_target. */

const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use "YYYY-MM".')

export const SaveSavingsTargetInput = z.object({
    target: z.string().min(1).max(200).optional().describe('An existing plan, by name (ignoring case) or id. Leave out to make a new one.'),
    name: z.string().min(1).max(200).optional().describe('The plan’s name, or a new name for an existing one.'),
    mode: z.enum(['target', 'contribution']).optional().describe('target: work out the monthly amount to reach target_amount. contribution: save monthly_amount and project the pot.'),
    target_amount: z.number().positive().max(100_000_000).optional().describe('The pot to reach, in £ (target mode).'),
    monthly_amount: z.number().positive().max(1_000_000).optional().describe('The fixed amount a month, in £ (contribution mode).'),
    starting_balance: z.number().min(0).max(100_000_000).optional().describe('What is saved already, in £. Default 0.'),
    annual_interest_rate: z.number().min(0).max(25).optional().describe('Yearly interest, in %, compounded monthly. Default 0.'),
    start_month: Month.optional().describe('First month to save in. Defaults to this month.'),
    end_month: Month.optional().describe('The last month: the date to reach the target by.'),
    notes: z.string().max(2000).nullable().optional(),
    priority: z.boolean().optional(),
    included: z.boolean().optional().describe('false: leave it out of the combined monthly total.'),
    rework: z.boolean().optional().describe('true: work the figures out again from this month, as the app’s “Re-work” does, with nothing else changed.'),
})
export type SaveSavingsTargetInputT = z.infer<typeof SaveSavingsTargetInput>
