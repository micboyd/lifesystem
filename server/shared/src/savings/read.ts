/** What get_savings_targets returns. Amounts in £, rounded to the penny. */

export interface SavingsTargetView {
    id: string
    name: string
    mode: 'target' | 'contribution'
    /** The pot to reach (target), or the projected pot (contribution). */
    target_amount: number
    monthly: number
    starting_balance: number
    annual_interest_rate: number
    start_month: string
    end_month: string
    /** Interest alone gets there: nothing to save. */
    on_track: boolean
    contribution_months: number
    total_contributions: number
    interest_earned: number
    status: string
    priority: boolean
    included: boolean
    /** The month the figures were worked out in; earlier than this month means they may be out of date. */
    worked_out_in: string
    notes?: string
}

export interface SavingsTargetsView {
    month: string
    plans: SavingsTargetView[]
    /** What the included plans ask for this month, together. */
    combined_monthly: number
    next_change?: { month: string; from: number; to: number; ending: string[]; starting: string[] }
    /** Included plans in finishing order, with the combined monthly after each one ends. */
    finishing: { name: string; month: string; months_away: number; monthly_after: number }[]
}
