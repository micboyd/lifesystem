import type { StarlingSpendItem } from '../types'

/**
 * The month as one sum: what was in the account (every space included) as the
 * 1st began, plus money in, minus money out, is what's there now.
 *
 * The bank only gives today's balance, so the 1st is worked back from it.
 *
 * Pure.
 */

export interface MonthBalance {
    /** In the account at the very start of the 1st. */
    opening: number
    moneyIn: number
    moneyOut: number
    now: number
}

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * @param month YYYY-MM, the current month
 * @param today YYYY-MM-DD
 * @param now the total balance, read at the same time as the payments
 */
export function monthBalance(
    month: string,
    today: string,
    out: StarlingSpendItem[],
    incoming: StarlingSpendItem[],
    now: number
): MonthBalance {
    const sum = (items: StarlingSpendItem[]) =>
        round2(items.filter((t) => t.date.startsWith(month) && t.date <= today).reduce((s, t) => s + t.amount, 0))
    const moneyIn = sum(incoming)
    const moneyOut = sum(out)
    return { opening: round2(now - moneyIn + moneyOut), moneyIn, moneyOut, now }
}
