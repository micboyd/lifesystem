import { describe, expect, it } from 'vitest'
import type { Event } from '../types'
import { eventsInTrainingSlot } from './fitnessClash'

const DAY = '2026-12-28'

const event = (over: Partial<Event> = {}) =>
    ({
        _id: 'e',
        allDay: false,
        startDate: DAY,
        startPart: 'evening',
        endDate: DAY,
        endPart: 'evening',
        ...over,
    }) as Event

describe('eventsInTrainingSlot', () => {
    it('finds an event only in the slot it covers', () => {
        expect(eventsInTrainingSlot([event()], DAY, 'evening')).toHaveLength(1)
        expect(eventsInTrainingSlot([event()], DAY, 'morning')).toHaveLength(0)
    })

    it('puts an all-day event in every slot', () => {
        expect(eventsInTrainingSlot([event({ allDay: true })], DAY, 'morning')).toHaveLength(1)
    })

    it('leaves out events marked to ignore clashes', () => {
        expect(eventsInTrainingSlot([event({ ignoreClash: true })], DAY, 'evening')).toHaveLength(0)
    })
})
