/** What get_calendar returns. Built on the server; the shapes live here so both builds share them. */

export interface CalendarView {
    id: string
    name: string
    color: string
    isDefault: boolean
    visible: boolean
}

export interface CalendarEventView {
    id: string
    /** The calendar's name. */
    calendar: string
    title: string
    startDate: string
    endDate: string
    allDay: boolean
    startPart: string
    endPart: string
    time?: string
    notes?: string
    location?: string
    eventType: string
    alcohol?: boolean
    ignoreClash?: boolean
    /** On a repeating event's occurrences: the series rule. Pass startDate as occurrence_date to change one. */
    recurrence?: { frequency: string; endsOn?: string }
    /** The series' first date, on occurrences of a repeating event. */
    seriesStart?: string
    /** Imported from a calendar feed: read-only here. */
    imported?: boolean
}

export interface CalendarRead {
    start: string
    end: string
    calendars: CalendarView[]
    events: CalendarEventView[]
}
