/**
 * Golden cases for the finance plan planner. `expected.json` holds what the
 * original server planner (server/src/lib/financeImport.ts, before the Zod
 * port) returned for each case. The shared (Zod) planner is tested against
 * it, so the port can't drift.
 *
 * The old server planner produced it (commit "Pin the finance planner with
 * golden tests"); only regenerate when behaviour is meant to change:
 *   check out that commit and run, in server/:
 *   GOLDEN_UPDATE=1 npx vitest run src/lib/financeImport.golden.test.ts
 */
import samplePlan from '../../../../../docs/imports/finance-plan-2026-12.json'

type State = {
    groups: Record<string, unknown>[]
    rows: Record<string, unknown>[]
    pots: Record<string, unknown>[]
    entries: Record<string, unknown>[]
}

export const EMPTY: State = { groups: [], rows: [], pots: [], entries: [] }

/** A sheet that has been used for a while: overrides, ended rows, pots, budgets. */
export const LIVED_IN: State = {
    groups: [
        { _id: 'g-inc', name: 'Income', type: 'income', order: 0 },
        { _id: 'g-bills', name: 'Bills', type: 'expense', order: 1 },
        { _id: 'g-spend', name: ' spending ', type: 'expense', order: 2 },
        { _id: 'g-sav', name: 'Savings', type: 'savings', order: 3 },
        { _id: 'g-old', name: 'Old stuff', type: 'expense', order: 4, endMonth: '2026-06' },
        { _id: 'g-hid', name: 'Hidden', type: 'expense', order: 5, skipMonths: ['2026-12'] },
    ],
    rows: [
        { _id: 'r-sal', group: 'g-inc', name: 'Salary', order: 0, recurringAmount: 3800 },
        { _id: 'r-katy', group: 'g-inc', name: 'Katy', order: 1, recurringAmount: 644, pastAmounts: [{ beforeMonth: '2026-09', amount: 600 }] },
        { _id: 'r-rent', group: 'g-bills', name: 'Rent', order: 0, recurringAmount: 650 },
        { _id: 'r-dad', group: 'g-bills', name: 'Dad', order: 1, recurringAmount: 700, skipMonths: ['2026-12'] },
        { _id: 'r-zable', group: 'g-bills', name: 'Zable', order: 2, recurringAmount: 140, endMonth: '2026-10' },
        { _id: 'r-heroku', group: 'g-bills', name: 'Heroku', order: 3, recurringAmount: 25, pot: 'p-subs' },
        { _id: 'r-netflix', group: 'g-bills', name: 'Netflix', order: 4, recurringAmount: 20.99 },
        { _id: 'r-gym', group: 'g-bills', name: 'Gym', order: 5, recurringAmount: 40 },
        { _id: 'r-later', group: 'g-bills', name: 'DVLA', order: 6, recurringAmount: 31.5, startMonth: '2027-02' },
        { _id: 'r-future', group: 'g-bills', name: 'Vodafone', order: 7, recurringAmount: 45, pastAmounts: [{ beforeMonth: '2027-03', amount: 40 }] },
        { _id: 'r-groc', group: 'g-spend', name: 'Groceries', order: 0, recurringAmount: 390, budgeted: true, budgetType: 'weekly', weeklyAmount: 90 },
        { _id: 'r-nights', group: 'g-spend', name: 'Nights out', order: 1, recurringAmount: 250, budgeted: true, budgetType: 'daily' },
        { _id: 'r-friends', group: 'g-spend', name: 'Friends & gifts', order: 2, recurringAmount: 50 },
        { _id: 'r-xmas', group: 'g-spend', name: 'Christmas', order: 3, recurring: false, month: '2026-12', recurringAmount: 300 },
        { _id: 'r-sav', group: 'g-sav', name: 'Savings', order: 0, recurringAmount: 1000 },
    ],
    pots: [{ _id: 'p-subs', group: 'g-bills', name: 'Subscriptions' }],
    entries: [
        { row: 'r-rent', month: '2026-12', amount: 700 },
        { row: 'r-sal', month: '2026-12', amount: 3879.9 },
        { row: 'r-gym', month: '2026-12', amount: 45 },
    ],
}

/** A plan that touches every branch the sample doesn't. */
const MIXED = {
    month: '2026-12',
    groups: [
        { name: 'Income', rows: [{ name: 'salary ', amount: 3879.9 }, { name: 'Katy', amount: 644 }] },
        {
            name: 'Bills',
            rows: [
                { name: 'Rent', amount: 650 },
                { name: 'Dad', amount: 700 },
                { name: 'Zable', amount: 146.654 },
                { name: 'Heroku', amount: 30.46, pot: 'subscriptions' },
                { name: 'Netflix', amount: 20.99, pot: 'Streaming' },
                { name: 'DVLA', amount: 31.5 },
                { name: 'Vodafone', amount: 45 },
                { name: 'Ghost', end: true },
                { name: 'Boiler', amount: 120, oneOff: true },
            ],
        },
        {
            name: 'Spending',
            rows: [
                { name: 'Groceries', weekly: 95 },
                { name: 'Nights out', amount: 300, budget: false },
                { name: 'Friends & gifts', end: true },
                { name: 'Christmas', amount: 350, oneOff: true },
                { name: 'Coffee', weekly: 15 },
                { name: 'Books', amount: 40, budget: 'daily' },
            ],
        },
        { name: 'Savings', amount: 1200 },
        { name: 'Old stuff', rows: [{ name: 'Revived', amount: 10 }] },
        { name: 'Hidden', rows: [] },
        { name: 'Holidays', type: 'expense', rows: [{ name: 'Flights', amount: 200, budget: 'weekly' }] },
        { name: 'Side income', type: 'income', rows: [{ name: 'Etsy', amount: '75' }] },
    ],
}

/** The same plan with every value valid, so it applies. */
const MIXED_OK = {
    ...MIXED,
    groups: MIXED.groups.map((g) => (g.name === 'Side income' ? { ...g, rows: [{ name: 'Etsy', amount: 75 }] } : g)),
}

const ROW_ERRORS = {
    month: '2026-12',
    groups: [
        {
            name: 'Bills',
            rows: [
                { amount: 1 },
                { name: 'A', amount: -1, weekly: 'x' },
                { name: 'B', budget: 'monthly', amount: 5 },
                { name: 'C', end: true, amount: 4 },
                { name: 'D' },
                { name: 'E', amount: 1, weekly: 1 },
                { name: 'F', weekly: 5, budget: 'daily' },
                { name: 'G', oneOff: true, amount: 5, budget: 'daily' },
                { name: 'G', oneOff: true, amount: 5 },
                { name: 'G', amount: 5 },
                { name: 'G', amount: 6 },
                'not a row',
            ],
        },
    ],
}

const GROUP_ERRORS = {
    month: '2026-12',
    groups: [
        { type: 'expense', rows: [] },
        { name: 'Bills', type: 'income', rows: [] },
        { name: 'bills', rows: [] },
        { name: 'New one', rows: [] },
        { name: 'Weird', type: 'loan', rows: [] },
        { name: 'Savings', rows: [{ name: 'x', amount: 1 }] },
        { name: 'Income', amount: 5 },
        { name: 'Spending', rows: 'nope' },
        { name: 'Pot', type: 'savings', amount: -3 },
        null,
    ],
}

export const CASES: { name: string; state: State; doc: unknown }[] = [
    { name: 'sample on an empty sheet', state: EMPTY, doc: samplePlan },
    { name: 'sample on a lived-in sheet', state: LIVED_IN, doc: samplePlan },
    { name: 'mixed plan on a lived-in sheet', state: LIVED_IN, doc: MIXED },
    { name: 'mixed plan on an empty sheet', state: EMPTY, doc: MIXED },
    { name: 'valid mixed plan on a lived-in sheet', state: LIVED_IN, doc: MIXED_OK },
    { name: 'valid mixed plan on an empty sheet', state: EMPTY, doc: MIXED_OK },
    { name: 'sample a month later', state: LIVED_IN, doc: { ...samplePlan, month: '2027-01' } },
    { name: 'groceries amount without budget (weekly conflict)', state: LIVED_IN, doc: { month: '2026-12', groups: [{ name: 'Spending', rows: [{ name: 'Groceries', amount: 400 }] }] } },
    { name: 'duplicate groups in the app', state: { ...LIVED_IN, groups: [...LIVED_IN.groups, { _id: 'g-dup', name: 'BILLS', type: 'expense', order: 9 }] }, doc: samplePlan },
    { name: 'duplicate rows in the app', state: { ...LIVED_IN, rows: [...LIVED_IN.rows, { _id: 'r-dup', group: 'g-bills', name: 'rent', order: 9, recurringAmount: 1 }] }, doc: samplePlan },
    { name: 'row errors', state: LIVED_IN, doc: ROW_ERRORS },
    { name: 'group errors', state: LIVED_IN, doc: GROUP_ERRORS },
    { name: 'not an object', state: EMPTY, doc: [1, 2] },
    { name: 'null', state: EMPTY, doc: null },
    { name: 'missing month and groups', state: EMPTY, doc: { groups: [] } },
    { name: 'bad month', state: EMPTY, doc: { month: '2026-13', groups: [{ name: 'X', type: 'income', rows: [] }] } },
]
