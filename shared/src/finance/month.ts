import { recurringAmountForMonth, weeklyAmountForWeek } from './amounts'
import { firstWeekOf, inWindow, rowVisible, type FinanceState, type GroupType } from './plan'

/**
 * One month of the finance sheet, compact, for reading (the `get_finance_month`
 * tool and GET /api/export/finance-month). Groups and rows are those the
 * month shows, in sheet order, with the amount the month shows. Its shape is
 * close to the plan document's, so a plan can be drafted from it: weekly
 * budgets carry `weekly`, savings groups carry `amount`.
 */
export interface FinanceMonthRow {
    name: string
    /** What the month shows (a manual figure if there is one). */
    amount: number
    budget?: 'daily' | 'weekly'
    /** Weekly budgets: £ per week in the week holding the 1st. */
    weekly?: number
    oneOff?: true
    pot?: string
    /** Set when a manual figure for this month replaces the planned amount. */
    planned?: number
    /** The last month the row shows, when it stops. */
    endMonth?: string
}

export interface FinanceMonthGroup {
    name: string
    type: GroupType
    total: number
    /** Savings groups: the month's amount. Other groups list rows. */
    amount?: number
    rows?: FinanceMonthRow[]
}

export interface FinanceMonth {
    month: string
    groups: FinanceMonthGroup[]
    totals: { income: number; expense: number; savings: number; leftOver: number }
}

const round2 = (n: number) => Math.round(n * 100) / 100

export function buildFinanceMonth(state: FinanceState, month: string): FinanceMonth {
    const week = firstWeekOf(month)
    const pots = new Map(state.pots.map((p) => [p._id, p.name]))
    const totals = { income: 0, expense: 0, savings: 0, leftOver: 0 }
    const groups: FinanceMonthGroup[] = []

    const byOrder = <T extends { order?: number }>(a: T, b: T) => (a.order ?? 0) - (b.order ?? 0)
    for (const g of [...state.groups].sort(byOrder)) {
        if (!inWindow(g, month)) continue
        const rows: FinanceMonthRow[] = []
        let total = 0
        for (const r of state.rows.filter((x) => x.group === g._id).sort(byOrder)) {
            if (!rowVisible(r, month)) continue
            const planned = recurringAmountForMonth(r, month) ?? 0
            const entry = state.entries.find((e) => e.row === r._id && e.month === month)
            const amount = round2(entry ? entry.amount : planned)
            total += amount
            const row: FinanceMonthRow = { name: r.name, amount }
            if (r.budgetType) row.budget = r.budgetType
            if (r.budgetType === 'weekly') row.weekly = weeklyAmountForWeek(r, week)
            if (r.recurring === false) row.oneOff = true
            if (r.pot && pots.has(r.pot)) row.pot = pots.get(r.pot)
            if (entry && entry.amount !== planned) row.planned = round2(planned)
            if (r.endMonth) row.endMonth = r.endMonth
            rows.push(row)
        }
        total = round2(total)
        totals[g.type] += total
        groups.push(g.type === 'savings' ? { name: g.name, type: g.type, total, amount: total } : { name: g.name, type: g.type, total, rows })
    }
    totals.income = round2(totals.income)
    totals.expense = round2(totals.expense)
    totals.savings = round2(totals.savings)
    totals.leftOver = round2(totals.income - totals.expense - totals.savings)
    return { month, groups, totals }
}
