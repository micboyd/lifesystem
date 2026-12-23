import { describe, expect, it } from 'vitest'
import type { Event } from '../types'
import { addDays } from './calendar'
import type { DayRecord } from './consistency'
import { findPatterns } from './weekPatterns'

const FIRST = '2026-11-02'

/** Ten days with one session each: the first five missed, the rest done. */
const records = Array.from({ length: 10 }, (_, i) => ({
    date: addDays(FIRST, i),
    sessions: { due: 1, done: i < 5 ? 0 : 1 },
    calories: i < 5 ? 'over' : 'on',
})) as DayRecord[]

const sleepBy = (minutes: (i: number) => number) =>
    records.map((d, i) => ({ date: d.date, sleepMin: minutes(i) }))

const drinks = (startDate: string, endDate: string) =>
    ({ alcohol: true, startDate, endDate }) as Event

const ids = (patterns: { id: string }[]) => patterns.map((p) => p.id)

describe('findPatterns', () => {
    it('reports missed sessions after short nights', () => {
        const [pattern] = findPatterns(records, sleepBy((i) => (i < 5 ? 360 : 480)), [])
        expect(pattern.id).toBe('sleep-training')
        expect(pattern.text).toContain('0% of your sessions')
        expect(pattern.text).toContain('100%')
    })

    it('stays quiet when there are too few short nights to compare', () => {
        expect(findPatterns(records, sleepBy((i) => (i < 4 ? 360 : 480)), [])).toEqual([])
    })

    it('stays quiet when short nights go better', () => {
        expect(findPatterns(records, sleepBy((i) => (i < 5 ? 480 : 360)), [])).toEqual([])
    })

    it('reports calories missed on days with drinks', () => {
        const found = findPatterns(records, [], [drinks(FIRST, addDays(FIRST, 4))])
        expect(ids(found)).toContain('drinking-calories')
    })

    it('puts sessions missed the day after drinks down to the day before', () => {
        const found = findPatterns(records, [], [drinks(addDays(FIRST, -1), addDays(FIRST, 3))])
        expect(ids(found)).toContain('drinking-training')
    })
})
