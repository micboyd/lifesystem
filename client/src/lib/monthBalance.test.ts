import { describe, it, expect } from 'vitest'
import { monthBalance } from './monthBalance'
import type { StarlingSpendItem } from '../types'

let n = 0
const tx = (date: string, amount: number): StarlingSpendItem => ({
    id: `t${++n}`, date, time: `${date}T12:00:00`, amount, merchant: 'Shop', category: null, space: 'Main account',
})

describe('monthBalance', () => {
    it('works back from now to the start of the 1st, ignoring last month', () => {
        const out = [tx('2026-11-30', 500), tx('2026-12-01', 100.1), tx('2026-12-03', 20.2)]
        const incoming = [tx('2026-11-28', 3000), tx('2026-12-02', 50)]
        expect(monthBalance('2026-12', '2026-12-03', out, incoming, 1929.7)).toEqual({
            opening: 2000, moneyIn: 50, moneyOut: 120.3, now: 1929.7,
        })
    })

    it('is the balance now when nothing has moved', () => {
        expect(monthBalance('2026-12', '2026-12-01', [], [], 800).opening).toBe(800)
    })
})
