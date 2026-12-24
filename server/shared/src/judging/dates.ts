/**
 * Date-key arithmetic on "YYYY-MM-DD" strings, done in UTC so a dyno and a
 * phone agree. The client's lib/calendar.ts re-exports these.
 */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export function parseDateKey(date: string) {
    const [year, month, day] = date.split('-').map(Number)
    return { year, month: month - 1, day }
}

/** "10 Aug 2026". Anything that isn't a YYYY-MM-DD key comes back unchanged. */
export function formatDateShort(date: string): string {
    const { year, month, day } = parseDateKey(date)
    const name = MONTHS[month]
    if (!name || !year || !day) return date
    return `${day} ${name.slice(0, 3)} ${year}`
}

/** Add n days to a YYYY-MM-DD string. */
export function addDays(date: string, n: number): string {
    const { year, month, day } = parseDateKey(date)
    const d = new Date(Date.UTC(year, month, day + n))
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

/** Add n months to a YYYY-MM-DD string (clamps to end of month). */
export function addMonths(date: string, n: number): string {
    const { year, month, day } = parseDateKey(date)
    const d = new Date(Date.UTC(year, month + n, 1))
    const maxDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
    d.setUTCDate(Math.min(day, maxDay))
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

/** Shift a "YYYY-MM" string by a number of months. */
export function shiftYearMonth(ym: string, delta: number): string {
    const [y, m] = ym.split('-').map(Number)
    const d = new Date(Date.UTC(y, m - 1 + delta, 1))
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** Whole days from one date key to another; negative when `to` is earlier. */
export function dayNumber(date: string): number {
    const { year, month, day } = parseDateKey(date)
    return Math.round(Date.UTC(year, month, day) / 86_400_000)
}

/** Monday of the week holding `date`. */
export function weekMonday(date: string): string {
    const { year, month, day } = parseDateKey(date)
    const dow = new Date(Date.UTC(year, month, day)).getUTCDay()
    return addDays(date, -((dow + 6) % 7))
}

/** "£1,234" with the sign outside the symbol. The page masks money itself when it's hidden. */
export function plainMoney(n: number, decimals = 2): string {
    const sign = n < 0 ? '-' : ''
    return `${sign}£${Math.abs(n ?? 0).toLocaleString('en-GB', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`
}
