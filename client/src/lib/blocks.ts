import { blockDay } from '@adminlife/shared/blocks/rules'
import type { Block } from '../types'

// The rules are the server's own, so the app and the MCP judge blocks the same way.
export * from '@adminlife/shared/blocks/rules'

/** A run of days in a month's band row: part of one block, or one empty day. */
export interface BandCell {
    /** First day of the month the cell covers (1-based), and how many. */
    day: number
    span: number
    block: Block | null
}

/** One month's band row, left to right. Empty when no block touches the month. */
export function bandCells(blocks: Block[], monthStart: string, days: number): BandCell[] {
    const prefix = monthStart.slice(0, 8)
    const key = (day: number) => `${prefix}${String(day).padStart(2, '0')}`
    const touching = blocks.filter((b) => b.startDate <= key(days) && b.endDate >= key(1))
    if (touching.length === 0) return []
    const cells: BandCell[] = []
    for (let day = 1; day <= days; ) {
        const block = touching.find((b) => b.startDate <= key(day) && b.endDate >= key(day)) ?? null
        const last = !block ? day : block.endDate >= key(days) ? days : Number(block.endDate.slice(8))
        cells.push({ day, span: last - day + 1, block })
        day = last + 1
    }
    return cells
}

/** "until 30 April", with the year when it isn't this one. */
export function untilLabel(block: Block, today: string): string {
    return `until ${blockDay(block.endDate, block.endDate.slice(0, 4) !== today.slice(0, 4))}`
}
