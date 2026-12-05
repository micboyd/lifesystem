import type { StarlingSpendItem } from '../types'
import { BILL_SOURCES, isLumpy } from './monthStatement'

/**
 * Every payment is one of three things: a bill, everyday life, or neither
 * (a transfer, savings, or one big payment). Only everyday spending means
 * anything as "per day", so the Statement leads with it and totals the rest apart.
 *
 * Pure.
 */

export type SpendGroup = 'everyday' | 'bills' | 'other'

export const GROUP_LABEL: Record<SpendGroup, string> = {
    everyday: 'Everyday',
    bills: 'Bills',
    other: 'Transfers & big one-offs',
}

export function spendGroup(t: StarlingSpendItem): SpendGroup {
    if (BILL_SOURCES.has(t.source ?? '') || t.category === 'BILLS_AND_SERVICES') return 'bills'
    return isLumpy(t) ? 'other' : 'everyday'
}

export interface GroupTotal {
    group: SpendGroup
    total: number
    items: StarlingSpendItem[]
}

/** The three totals, always in the same order. They add up to everything spent. */
export function splitSpend(items: StarlingSpendItem[]): GroupTotal[] {
    return (['everyday', 'bills', 'other'] as const).map((group) => {
        const mine = items.filter((t) => spendGroup(t) === group)
        return { group, items: mine, total: Math.round(mine.reduce((s, t) => s + t.amount, 0) * 100) / 100 }
    })
}
