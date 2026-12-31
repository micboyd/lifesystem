import { describe, expect, it } from 'vitest'
import { ALL_MEALS, BBQ, entry, TIKKA } from './__cookFixtures'
import { daysAhead, weekFood } from './weekFood'

const WEEK = '2026-12-28'

describe('daysAhead', () => {
    it('is the whole of a week to come, the rest of this one, and nothing of the last', () => {
        expect(daysAhead(WEEK, '2026-12-20')).toEqual({ from: WEEK, to: '2027-01-03' })
        expect(daysAhead(WEEK, '2026-12-30')).toEqual({ from: '2026-12-30', to: '2027-01-03' })
        expect(daysAhead(WEEK, '2027-01-03')).toEqual({ from: '2027-01-03', to: '2027-01-03' })
        expect(daysAhead(WEEK, '2027-01-04')).toBeNull()
    })
})

describe('weekFood', () => {
    const entries = [
        entry(BBQ, '2026-12-27'), // the week before
        entry(BBQ, '2026-12-28', { status: 'eaten' }),
        entry(BBQ, '2026-12-29'), // gone by without a tick
        entry(BBQ, '2026-12-30', { status: 'skipped' }),
        entry(BBQ, '2026-12-31'),
        entry(BBQ, '2026-12-31', { extra: true, status: 'eaten' }),
        entry(TIKKA, '2026-12-28', { status: 'eaten' }),
        entry(BBQ, '2027-01-01', { away: true }),
        entry(BBQ, '2027-01-02', { meal: undefined, name: 'Pizza out' }),
        entry(BBQ, '2027-01-04'), // the week after
    ]

    it('is what’s left to eat, only in that week', () => {
        const { meals, counted, unknown } = weekFood(entries, ALL_MEALS, WEEK, '2026-12-30')
        expect(meals.map((m) => [m.meal._id, m.dates, m.portions])).toEqual([[BBQ._id, ['2026-12-31'], 3]])
        expect(meals[0].all).toEqual(['2026-12-28', '2026-12-29', '2026-12-31'])
        // All eaten, but what was bought for it still counts.
        expect(counted.map((m) => [m.meal._id, m.dates, m.all])).toEqual([
            [BBQ._id, ['2026-12-31'], ['2026-12-28', '2026-12-29', '2026-12-31']],
            [TIKKA._id, [], ['2026-12-28']],
        ])
        expect(unknown).toEqual(['Pizza out'])
    })

    it('has nothing for a week that’s over', () => {
        expect(weekFood(entries, ALL_MEALS, WEEK, '2027-01-04')).toEqual({ meals: [], counted: [], unknown: [] })
    })
})
