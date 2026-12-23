import type { Event, FitnessPlanEntry, FitnessPlanPart } from '../types'
import { eventCoversAllDay, eventCoversSlot } from './calendar'

/** The slot an entry sits in, defaulting legacy entries (no `part`) to morning. */
export function partOf(entry: FitnessPlanEntry): FitnessPlanPart {
    return entry.part ?? 'morning'
}

/** The events that rule out training in a slot — an all-day event covers every slot. */
export function eventsInTrainingSlot(
    events: Event[],
    date: string,
    part: FitnessPlanPart
): Event[] {
    return events.filter(
        (e) => !e.ignoreClash && (eventCoversAllDay(e, date) || eventCoversSlot(e, date, part))
    )
}

/** The events that occupy the same slot as `entry`. */
export function eventsClashingWith(entry: FitnessPlanEntry, events: Event[]): Event[] {
    return eventsInTrainingSlot(events, entry.date, partOf(entry))
}
