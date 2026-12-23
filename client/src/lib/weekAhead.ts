import type { Birthday, Event, FitnessPlanEntry, MealPlanEntry, Reminder } from '../types'
import { upcomingBirthdays } from './birthdays'
import { addDays } from './calendar'
import { eventsClashingWith } from './fitnessClash'
import { eventsInMealSlot, MAIN_SLOTS, mealClashes } from './mealEvents'

/**
 * The week ahead: what's in it, and what needs sorting before it starts. Clashes
 * follow the planners' own rules, so anything accepted there stays quiet here.
 *
 * Pure.
 */

export interface WeekAheadInputs {
    /** First and last day to look at, YYYY-MM-DD. */
    from: string
    to: string
    training: FitnessPlanEntry[]
    meals: MealPlanEntry[]
    /** May run wider than the days being looked at. */
    events: Event[]
    reminders: Reminder[]
    birthdays: Birthday[]
    overdueTodos: number
}

export type ToSortArea = 'Fitness' | 'Nutrition' | 'To-dos'

export interface ToSort {
    id: string
    text: string
    area: ToSortArea
    to: string
}

export interface NoteForWeek {
    id: string
    text: string
    date: string
    kind: 'Birthday' | 'Reminder'
}

export interface WeekAhead {
    sessions: number
    events: number
    /** Main meals planned, out of those not already covered by an event. */
    meals: { planned: number; of: number }
    toSort: ToSort[]
    notes: NoteForWeek[]
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function daysFrom(from: string, to: string): string[] {
    const days: string[] = []
    for (let d = from; d <= to; d = addDays(d, 1)) days.push(d)
    return days
}

/** Every main meal of the days ahead, with what's planned and what's on over it. */
function mealSlots(days: string[], meals: MealPlanEntry[], events: Event[]) {
    return days.flatMap((date) =>
        MAIN_SLOTS.map((slot) => {
            const entries = meals.filter((m) => m.date === date && m.slot === slot)
            return {
                planned: entries.some((m) => !m.away && !m.extra),
                away: entries.some((m) => m.away),
                clashes: entries.some((m) => mealClashes(m, events)),
                eventOver: eventsInMealSlot(events, date, slot).length > 0,
            }
        })
    )
}

export function weekAhead(inputs: WeekAheadInputs): WeekAhead {
    const { from, to, overdueTodos } = inputs
    const events = inputs.events.filter((e) => e.startDate <= to && e.endDate >= from)
    const days = daysFrom(from, to)
    const training = inputs.training.filter((e) => !e.skipped)
    const slots = mealSlots(days, inputs.meals, events)

    const trainingClashes = training.filter(
        (e) => !e.ignoreClash && eventsClashingWith(e, events).length > 0
    ).length
    const clashingMeals = slots.filter((s) => s.clashes).length
    const planned = slots.filter((s) => s.planned).length
    const gaps = slots.filter((s) => !s.planned && !s.away && !s.eventOver).length

    const toSort: (ToSort | false)[] = [
        training.length === 0 && {
            id: 'no-training',
            text: 'No training planned',
            area: 'Fitness',
            to: '/fitness',
        },
        trainingClashes > 0 && {
            id: 'training-clash',
            text: `${plural(trainingClashes, 'session clashes', 'sessions clash')} with your calendar`,
            area: 'Fitness',
            to: '/fitness',
        },
        clashingMeals > 0 && {
            id: 'meal-clash',
            text: `${plural(clashingMeals, 'meal clashes', 'meals clash')} with your calendar`,
            area: 'Nutrition',
            to: '/nutrition',
        },
        gaps > 0 && {
            id: 'meal-gaps',
            text: `${plural(gaps, 'main meal')} not planned`,
            area: 'Nutrition',
            to: '/nutrition',
        },
        overdueTodos > 0 && {
            id: 'overdue',
            text: `${plural(overdueTodos, 'to-do')} left over from earlier days`,
            area: 'To-dos',
            to: '/todos',
        },
    ]

    const notes: NoteForWeek[] = [
        ...upcomingBirthdays(inputs.birthdays, from, days.length - 1).map((b) => ({
            id: `birthday-${b.id}`,
            text: b.name,
            date: b.date,
            kind: 'Birthday' as const,
        })),
        ...inputs.reminders.map((r) => ({
            // A repeating reminder has the same id on every date it falls on.
            id: `reminder-${r._id}-${r.date}`,
            text: r.text,
            date: r.date,
            kind: 'Reminder' as const,
        })),
    ].sort((a, b) => a.date.localeCompare(b.date))

    return {
        sessions: training.length,
        events: events.length,
        meals: { planned, of: planned + gaps },
        toSort: toSort.filter((item): item is ToSort => item !== false),
        notes,
    }
}
