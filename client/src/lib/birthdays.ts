import type { Birthday } from '../types'
import { addDays } from './calendar'
import { daysBetween } from './daysSince'

/** How far ahead the Today page looks for birthdays. */
export const BIRTHDAY_HORIZON_DAYS = 10

/** Days from today (YYYY-MM-DD) to the next time a MM-DD birthday comes round (0 = today). */
export function birthdayDaysAway(mmdd: string, today: string): number {
    const year = Number(today.slice(0, 4))
    const inYear = (y: number) => {
        // 29 February falls on 1 March when the year has no 29th.
        const leap = new Date(y, 1, 29).getMonth() === 1
        return `${y}-${mmdd === '02-29' && !leap ? '03-01' : mmdd}`
    }
    const days = daysBetween(today, inYear(year))
    return days >= 0 ? days : daysBetween(today, inYear(year + 1))
}

export interface UpcomingBirthday {
    id: string
    name: string
    days: number
    /** The day it falls on this time round, YYYY-MM-DD. */
    date: string
}

/** Birthdays from today to `within` days ahead, soonest first. */
export function upcomingBirthdays(
    birthdays: Birthday[],
    today: string,
    within = BIRTHDAY_HORIZON_DAYS
): UpcomingBirthday[] {
    return birthdays
        .map((b) => {
            const days = birthdayDaysAway(b.date, today)
            return { id: b._id, name: b.name, days, date: addDays(today, days) }
        })
        .filter((b) => b.days <= within)
        .sort((a, b) => a.days - b.days || a.name.localeCompare(b.name))
}
