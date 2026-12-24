/** Drinking on the calendar: events marked as drinking, counted per month. Pure. */

interface Marked {
    alcohol?: boolean
    startDate: string
}

/**
 * Drinking events that start in `month` (YYYY-MM), in date order. Pass every
 * loaded event, not just the visible ones — the count shouldn't change when a
 * calendar or category is filtered out of view.
 */
export function alcoholEventsInMonth<T extends Marked>(events: T[], month: string): T[] {
    return events
        .filter((e) => e.alcohol && e.startDate.slice(0, 7) === month)
        .sort((a, b) => a.startDate.localeCompare(b.startDate))
}

/** Distinct days with a drinking event — two events on one night count once. */
export function drinkingDays(events: Marked[]): number {
    return new Set(events.map((e) => e.startDate)).size
}
