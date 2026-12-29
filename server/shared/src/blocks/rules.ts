import { parseDateKey } from '../judging/dates'
import { isRealDate } from '../nutrition/state'

/**
 * What makes a set of blocks valid. The server checks writes with these and the
 * client imports the same file, so keep it free of zod. Dates are "YYYY-MM-DD"
 * calendar days compared as text: no Date objects, so no timezone shifts.
 */

export const BLOCK_NAME_MAX = 80
export const BLOCK_NOTE_MAX = 500

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export interface BlockDates {
    startDate: string
    endDate: string
}

/** What is wrong with a block's dates, or null when they are fine. */
export function blockDatesError({ startDate, endDate }: BlockDates): string | null {
    for (const d of [startDate, endDate]) if (!isRealDate(d)) return `${d} is not a real date (YYYY-MM-DD).`
    return endDate < startDate ? 'The end date is before the start date.' : null
}

/** Whether two blocks share a day. Both ends count, so 30 April then 1 May is fine. */
export function blocksOverlap(a: BlockDates, b: BlockDates): boolean {
    return a.startDate <= b.endDate && b.startDate <= a.endDate
}

/** The block covering `date`, on its first and last day too. */
export function blockOn<T extends BlockDates>(blocks: T[], date: string): T | null {
    return blocks.find((b) => b.startDate <= date && date <= b.endDate) ?? null
}

/** "30 April 2027", or "30 April" without the year. */
export function blockDay(date: string, withYear = true): string {
    const { year, month, day } = parseDateKey(date)
    return `${day} ${MONTHS[month]}${withYear ? ` ${year}` : ''}`
}

/** "4 January to 30 April 2027", with both years when they differ. */
export function blockRange({ startDate, endDate }: BlockDates): string {
    if (startDate === endDate) return blockDay(startDate)
    return `${blockDay(startDate, startDate.slice(0, 4) !== endDate.slice(0, 4))} to ${blockDay(endDate)}`
}
