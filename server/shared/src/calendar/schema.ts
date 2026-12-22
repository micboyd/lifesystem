import { z } from 'zod'
import { DateString } from '../nutrition/schema'

/**
 * Tool inputs for the calendar MCP tools. They check shape; the server checks
 * meaning (does the event exist, is it imported, does it clash) using the same
 * rules as the app's event editor.
 */

export const CALENDAR_PARTS = ['morning', 'afternoon', 'evening', 'na'] as const
export const CALENDAR_EVENT_TYPES = ['trip', 'worktrip', 'social', 'hobby', 'general'] as const
export const CALENDAR_FREQUENCIES = ['daily', 'weekly', 'biweekly', 'monthly', 'yearly', 'lastWeekday'] as const
export const CALENDAR_COLOURS = ['neutral', 'blue', 'amber', 'indigo', 'emerald', 'rose', 'purple', 'teal'] as const

const TimeString = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use "HH:MM" (24-hour).')
/** A calendar (layer) named by its id or its name, matched ignoring case. */
export const CalendarRef = z.string().min(1).max(200)

export const Recurrence = z.object({
    frequency: z.enum(CALENDAR_FREQUENCIES).describe('lastWeekday: the last Monday–Friday of each month.'),
    ends_on: DateString.optional().describe('Last day the series can fall on. Leave out to repeat forever.'),
})

const eventFields = {
    title: z.string().trim().min(1).max(200),
    calendar: CalendarRef.optional().describe('Which calendar (layer), by id or name. Defaults to the default calendar.'),
    start_date: DateString,
    end_date: DateString.optional().describe('Last day, inclusive. Defaults to start_date.'),
    all_day: z.boolean().optional().describe('Takes the whole of every day it covers.'),
    start_part: z
        .enum(CALENDAR_PARTS)
        .optional()
        .describe('Part of the first day it starts in. "na" = "Other": no part of the day, never takes a slot. Inferred from time when left out.'),
    end_part: z.enum(CALENDAR_PARTS).optional().describe('Part of the last day it ends in. Defaults to start_part.'),
    time: TimeString.optional().describe('Start time, shown on the event.'),
    notes: z.string().max(5000).optional(),
    location: z.string().max(500).optional(),
    event_type: z.enum(CALENDAR_EVENT_TYPES).optional().describe('Defaults to general.'),
    alcohol: z.boolean().optional().describe('The event involves drinking (counted per month).'),
    ignore_clash: z.boolean().optional().describe('Leave it out of the fitness and meal planners’ clash checks.'),
    recurrence: Recurrence.optional(),
}

export const EventAdd = z.object(eventFields)

export const EventUpdate = z.object({
    id: z.string().min(1).describe('The event id, from get_calendar.'),
    occurrence_date: DateString.optional().describe(
        'For a repeating event: change only the occurrence starting on this day (it becomes a one-off event). Leave out to change the whole series.'
    ),
    title: eventFields.title.optional(),
    calendar: eventFields.calendar.describe('Move it to this calendar.'),
    start_date: DateString.optional(),
    end_date: DateString.optional(),
    all_day: eventFields.all_day,
    start_part: z.enum(CALENDAR_PARTS).optional(),
    end_part: z.enum(CALENDAR_PARTS).optional(),
    time: TimeString.nullable().optional().describe('null removes the time.'),
    notes: z.string().max(5000).nullable().optional().describe('null removes the notes.'),
    location: z.string().max(500).nullable().optional().describe('null removes the location.'),
    event_type: eventFields.event_type,
    alcohol: eventFields.alcohol,
    ignore_clash: eventFields.ignore_clash,
    recurrence: Recurrence.nullable().optional().describe('null stops it repeating (it keeps only its first date).'),
})

export const EventRemove = z.object({
    id: z.string().min(1).describe('The event id, from get_calendar.'),
    occurrence_date: DateString.optional().describe(
        'For a repeating event: remove only the occurrence starting on this day. Leave out to delete the event (a repeating one: the whole series).'
    ),
})

export const EditCalendarEventsInput = z.object({
    add: z.array(EventAdd).max(200).optional(),
    update: z.array(EventUpdate).max(200).optional(),
    remove: z.array(EventRemove).max(300).optional(),
})
export type EditCalendarEventsInputT = z.infer<typeof EditCalendarEventsInput>

export const EditCalendarsInput = z.object({
    add: z
        .array(z.object({ name: z.string().trim().min(1).max(60), color: z.enum(CALENDAR_COLOURS).optional(), visible: z.boolean().optional() }))
        .max(20)
        .optional(),
    update: z
        .array(
            z.object({
                calendar: CalendarRef,
                name: z.string().trim().min(1).max(60).optional().describe('Rename it.'),
                color: z.enum(CALENDAR_COLOURS).optional(),
                visible: z.boolean().optional().describe('false hides its events in the grid (they still show as dots).'),
                make_default: z.literal(true).optional().describe('New events land here when none is chosen.'),
            })
        )
        .max(20)
        .optional(),
    remove: z.array(CalendarRef).max(20).optional().describe('Calendars to delete. Their events move to the default calendar; the default cannot be deleted.'),
})
export type EditCalendarsInputT = z.infer<typeof EditCalendarsInput>
