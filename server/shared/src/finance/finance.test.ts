import { describe, expect, it } from 'vitest'
import samplePlan from '../../../../docs/imports/finance-plan-2026-12.json'
import { LIVED_IN, EMPTY } from '../../test/golden/finance/fixtures'
import { financeApplyResult, financeChanges } from './changes'
import { buildFinanceMonth } from './month'
import { planFinanceImport, type FinanceState } from './plan'

const lived = {
    ...LIVED_IN,
    entries: LIVED_IN.entries.map((e, i) => ({ ...e, _id: `e-${i}` })),
} as unknown as FinanceState

describe('financeChanges', () => {
    it('names every write and keeps before values for updates and the cleared figure', () => {
        const plan = planFinanceImport(samplePlan, lived)
        const changes = financeChanges(plan.ops, lived)
        expect(changes).toHaveLength(plan.ops.length)

        const cleared = changes.find((c) => c.op === 'delete')
        expect(cleared).toEqual({
            op: 'delete',
            entity: 'FinanceEntry',
            id: 'e-0',
            key: 'Bills → Rent (2026-12 manual figure)',
            before: { row: 'r-rent', month: '2026-12', amount: 700 },
        })

        const katy = changes.find((c) => c.key === 'Income → Salary')
        expect(katy?.op).toBe('update')
        expect(katy?.before).toMatchObject({ recurringAmount: 3800 })
        expect(katy?.after).toMatchObject({ recurringAmount: 3879.9 })

        const heroku = changes.find((c) => c.key === 'Bills → Heroku')
        expect(heroku?.before).toMatchObject({ recurringAmount: 25 })
    })

    it('labels new groups, pots and rows by name', () => {
        const plan = planFinanceImport(samplePlan, EMPTY as unknown as FinanceState)
        const changes = financeChanges(plan.ops, EMPTY as unknown as FinanceState)
        expect(changes.filter((c) => c.entity === 'FinanceGroup').map((c) => c.key)).toEqual(['Income', 'Bills', 'Spending', 'Savings'])
        expect(changes.find((c) => c.entity === 'FinancePot')?.key).toBe('Bills → pot "Subscriptions"')
        expect(changes.find((c) => c.key === 'Bills → Netflix')?.after).toMatchObject({ pot: 'Subscriptions', recurringAmount: 20.99 })
        expect(changes.every((c) => c.op === 'create')).toBe(true)
    })
})

describe('financeApplyResult', () => {
    it('counts changes and carries the month summary', () => {
        const plan = planFinanceImport(samplePlan, lived)
        const result = financeApplyResult(plan, lived, { dryRun: true })
        expect(result.ok).toBe(true)
        expect(result.dryRun).toBe(true)
        expect(result.auditId).toBeUndefined()
        expect(result.summary.deleted).toBe(1)
        expect(result.summary.created + result.summary.updated + result.summary.deleted).toBe(result.changes.length)
        expect(result.summary.totals).toEqual(plan.summary.totals)
        expect(result.summary.rows).toEqual(plan.summary.changes)
    })

    it('returns errors and no changes for a bad plan', () => {
        const plan = planFinanceImport({ month: 'nope', groups: [] }, lived)
        const result = financeApplyResult(plan, lived, { dryRun: false })
        expect(result.ok).toBe(false)
        expect(result.changes).toEqual([])
        expect(result.errors.map((e) => e.message)).toHaveLength(2)
    })
})

describe('buildFinanceMonth', () => {
    const month = buildFinanceMonth(lived, '2026-12')
    const group = (name: string) => month.groups.find((g) => g.name === name)

    it('shows only the groups and rows the month shows', () => {
        expect(month.groups.map((g) => g.name)).toEqual(['Income', 'Bills', ' spending ', 'Savings'])
        const bills = group('Bills')!.rows!.map((r) => r.name)
        expect(bills).not.toContain('Dad') // skipped this month
        expect(bills).not.toContain('Zable') // ended in October
        expect(bills).not.toContain('DVLA') // starts in February
        expect(group(' spending ')!.rows!.map((r) => r.name)).toContain('Christmas')
    })

    it('uses manual figures, says what was planned, and gives weekly budgets per week', () => {
        expect(group('Bills')!.rows!.find((r) => r.name === 'Rent')).toEqual({ name: 'Rent', amount: 700, planned: 650 })
        expect(group('Income')!.rows!.find((r) => r.name === 'Salary')).toEqual({ name: 'Salary', amount: 3879.9, planned: 3800 })
        expect(group('Bills')!.rows!.find((r) => r.name === 'Heroku')).toEqual({ name: 'Heroku', amount: 25, pot: 'Subscriptions' })
        expect(group(' spending ')!.rows!.find((r) => r.name === 'Groceries')).toEqual({ name: 'Groceries', amount: 390, budget: 'weekly', weekly: 90 })
        expect(group(' spending ')!.rows!.find((r) => r.name === 'Christmas')).toMatchObject({ oneOff: true })
    })

    it('adds up like the planner does', () => {
        expect(group('Savings')).toEqual({ name: 'Savings', type: 'savings', total: 1000, amount: 1000 })
        const { income, expense, savings, leftOver } = month.totals
        expect(income).toBe(3879.9 + 644)
        expect(leftOver).toBe(Math.round((income - expense - savings) * 100) / 100)
        const sumExpense = month.groups.filter((g) => g.type === 'expense').reduce((s, g) => s + g.total, 0)
        expect(expense).toBeCloseTo(sumExpense, 2)
    })
})
