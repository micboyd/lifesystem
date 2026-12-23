import { describe, expect, it } from 'vitest'
import type { Birthday, Event, FitnessPlanEntry, MealPlanEntry, Reminder } from '../types'
import { weekAhead, type WeekAheadInputs } from './weekAhead'

const DAY = '2026-12-28'

const session = (over: Partial<FitnessPlanEntry> = {}) =>
    ({ _id: 's', date: DAY, part: 'evening', ...over }) as FitnessPlanEntry
const meal = (over: Partial<MealPlanEntry> = {}) =>
    ({ _id: 'm', date: DAY, slot: 'dinner', status: 'planned', ...over }) as MealPlanEntry
const evening = (over: Partial<Event> = {}) =>
    ({
        _id: 'e',
        title: 'Party',
        allDay: false,
        startDate: DAY,
        startPart: 'evening',
        endDate: DAY,
        endPart: 'evening',
        ...over,
    }) as Event

/** One day ahead with a session and all three main meals planned. */
const inputs = (over: Partial<WeekAheadInputs> = {}): WeekAheadInputs => ({
    from: DAY,
    to: DAY,
    training: [session()],
    meals: [meal({ slot: 'breakfast' }), meal({ slot: 'lunch' }), meal()],
    events: [],
    reminders: [],
    birthdays: [],
    overdueTodos: 0,
    ...over,
})

const toSort = (over: Partial<WeekAheadInputs>) => weekAhead(inputs(over)).toSort.map((i) => i.id)

describe('weekAhead', () => {
    it('has nothing to sort when everything is planned and nothing clashes', () => {
        expect(weekAhead(inputs())).toEqual({
            sessions: 1,
            events: 0,
            meals: { planned: 3, of: 3 },
            toSort: [],
            notes: [],
        })
    })

    it('flags a session and a meal under the same event', () => {
        expect(toSort({ events: [evening()] })).toEqual(['training-clash', 'meal-clash'])
    })

    it('stays quiet about clashes already accepted', () => {
        expect(
            toSort({
                events: [evening()],
                training: [session({ ignoreClash: true })],
                meals: [
                    meal({ slot: 'breakfast' }),
                    meal({ slot: 'lunch' }),
                    meal({ ignoreClash: true }),
                ],
            })
        ).toEqual([])
    })

    it('still flags a slot when only one of its meals has been accepted', () => {
        const meals = [...inputs().meals, meal({ ignoreClash: true })]
        const events = [evening()]
        expect(toSort({ meals, events, training: [session({ part: 'morning' })] })).toEqual([
            'meal-clash',
        ])
    })

    it('leaves meals already eaten out of the clashes', () => {
        const meals = [
            meal({ slot: 'breakfast' }),
            meal({ slot: 'lunch' }),
            meal({ status: 'eaten' }),
        ]
        const events = [evening()]
        expect(toSort({ meals, events, training: [session({ part: 'morning' })] })).toEqual([])
    })

    it('does not count an extra as the planned meal', () => {
        const meals = [
            meal({ slot: 'breakfast' }),
            meal({ slot: 'lunch' }),
            meal({ extra: true }),
        ]
        expect(toSort({ meals })).toEqual(['meal-gaps'])
    })

    it('counts a meal as a gap only when nothing else covers it', () => {
        const meals = [meal({ slot: 'breakfast' }), meal({ slot: 'lunch', away: true })]
        expect(toSort({ meals })).toEqual(['meal-gaps'])
        expect(toSort({ meals, training: [session({ part: 'morning' })], events: [evening()] })).toEqual([])
    })

    it('ignores skipped sessions and events outside the days ahead', () => {
        const ahead = weekAhead(
            inputs({
                training: [session({ skipped: true })],
                events: [evening({ startDate: '2026-12-01', endDate: '2026-12-01' })],
            })
        )
        expect(ahead.sessions).toBe(0)
        expect(ahead.events).toBe(0)
        expect(ahead.toSort.map((i) => i.id)).toEqual(['no-training'])
    })

    it('lists birthdays and reminders in date order, within the days ahead', () => {
        const { notes } = weekAhead(
            inputs({
                to: '2026-12-30',
                reminders: [{ _id: 'r', date: '2026-12-30', text: 'Bins' } as Reminder],
                birthdays: [
                    { _id: 'a', name: 'Sam', date: '12-29' } as Birthday,
                    { _id: 'b', name: 'Too late', date: '12-31' } as Birthday,
                ],
            })
        )
        expect(notes.map((n) => n.text)).toEqual(['Sam', 'Bins'])
    })
})
