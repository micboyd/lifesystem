import { describe, expect, it } from 'vitest'
import { splitSpend } from './spendSplit'
import { buildMonthStatement } from './monthStatement'
import type { StarlingSpendItem } from '../types'

let n = 0
const tx = (amount: number, category: string | null, source = 'MASTER_CARD'): StarlingSpendItem => ({
    id: `t${++n}`, date: '2026-12-01', time: '2026-12-01T12:00:00', amount, merchant: `Shop ${n}`, category, space: 'Main account', source,
})

const items = [
    tx(1200, 'PAYMENTS', 'STANDING_ORDER'), // rent
    tx(25, 'FITNESS', 'DIRECT_DEBIT'), // gym: small, but a bill
    tx(12, 'BILLS_AND_SERVICES'),
    tx(60, 'GROCERIES'),
    tx(30, 'EATING_OUT'),
    tx(200, 'SHOPPING'), // one big payment
    tx(40, 'PAYMENTS', 'FASTER_PAYMENTS_OUT'), // to a person
]

describe('splitSpend', () => {
    it('keeps bills, everyday and the rest apart', () => {
        expect(splitSpend(items).map((g) => [g.group, g.total])).toEqual([
            ['everyday', 90],
            ['bills', 1237],
            ['other', 240],
        ])
    })

    it('gives a per-day figure without the rent in it', () => {
        const everyday = splitSpend(items)[0].items
        expect(buildMonthStatement('2026-12', everyday, everyday, '2026-12-03').dailyAverage).toBe(30)
    })
})
