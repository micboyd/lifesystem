import { mondayOf } from './timeboxSnapshot'

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s))

/** The Monday of the week a URL's `week` names. Nothing, or nonsense, is this week. */
export function weekFromUrl(week: string | null, today: string): string {
    return mondayOf(week && isDate(week) ? week : today)
}

/** The `week` parameter for a Monday. This week leaves the URL plain. */
export function weekToUrl(week: string, today: string): { week?: string } {
    return week === mondayOf(today) ? {} : { week }
}
