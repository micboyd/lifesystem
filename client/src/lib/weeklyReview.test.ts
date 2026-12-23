import { describe, expect, it } from 'vitest'
import type { StarlingSpendItem } from '../types'
import { ratio, summarise, type Consistency } from './consistency'
import {
    everydaySpendBetween,
    pickFocus,
    reviewWindow,
    sleepBetween,
    sleepLabel,
    type ReviewFacts,
} from './weeklyReview'

const NOTHING_DUE = summarise([], '2026-12-20')

const withTraining = (done: number, of: number): Consistency => ({
    ...NOTHING_DUE,
    training: { ...NOTHING_DUE.training, sessions: ratio(done, of) },
})

const facts = (over: Partial<ReviewFacts> = {}): ReviewFacts => ({
    scores: NOTHING_DUE,
    isWeighInDue: false,
    sleep: null,
    spend: null,
    ...over,
})

describe('reviewWindow', () => {
    it('reviews the week ending today on a Sunday', () => {
        expect(reviewWindow('2026-12-27')).toEqual({
            start: '2026-12-21',
            end: '2026-12-27',
            aheadFrom: '2026-12-28',
            aheadTo: '2027-01-03',
            endsToday: true,
        })
    })

    it('reviews last week midweek, looking ahead only from today', () => {
        expect(reviewWindow('2026-12-23')).toEqual({
            start: '2026-12-14',
            end: '2026-12-20',
            aheadFrom: '2026-12-23',
            aheadTo: '2026-12-27',
            endsToday: false,
        })
    })
})

describe('sleepBetween', () => {
    it('averages only the nights that were recorded', () => {
        const days = [
            { date: '2026-12-14', sleepMin: 360 },
            { date: '2026-12-15' },
            { date: '2026-12-16', sleepMin: 480 },
            { date: '2026-12-21', sleepMin: 100 },
        ]
        expect(sleepBetween(days, '2026-12-14', '2026-12-20')).toEqual({
            averageMin: 420,
            nights: 2,
            shortNights: 1,
        })
    })

    it('is null with no nights recorded', () => {
        expect(sleepBetween([], '2026-12-14', '2026-12-20')).toBeNull()
    })
})

it('labels sleep with two-digit minutes', () => {
    expect(sleepLabel(425)).toBe('7 h 05')
})

it('leaves bills and other weeks out of everyday spending', () => {
    const pay = (over: Partial<StarlingSpendItem>) =>
        ({ date: '2026-12-15', amount: 10, category: 'GROCERIES', ...over }) as StarlingSpendItem
    const items = [
        pay({}),
        pay({ amount: 60, source: 'DIRECT_DEBIT' }),
        pay({ date: '2026-12-21', amount: 5 }),
    ]
    expect(everydaySpendBetween(items, '2026-12-14', '2026-12-20')).toBe(10)
})

describe('pickFocus', () => {
    it('picks the area that missed by most', () => {
        const focus = pickFocus(
            facts({
                scores: withTraining(3, 5),
                sleep: { averageMin: 380, nights: 7, shortNights: 6 },
            })
        )
        expect(focus?.title).toBe('Get to bed earlier')
    })

    it('says nothing when the misses are small', () => {
        expect(pickFocus(facts({ scores: withTraining(9, 10) }))).toBeNull()
    })

    it('leaves sleep alone when the average is long enough', () => {
        const sleep = { averageMin: 430, nights: 7, shortNights: 3 }
        expect(pickFocus(facts({ sleep }))).toBeNull()
    })

    it('ignores a rise in spending of only a few pounds', () => {
        expect(pickFocus(facts({ spend: { week: 50, before: 20 } }))).toBeNull()
        expect(pickFocus(facts({ spend: { week: 200, before: 100 } }))?.reason).toBe(
            '£100 more than the week before.'
        )
    })

    it('asks for a weigh-in only while one is still due', () => {
        const scores = { ...NOTHING_DUE, body: { score: 0, weighIns: ratio(0, 7) } }
        expect(pickFocus(facts({ scores, isWeighInDue: true }))?.title).toBe('Weigh in this week')
        expect(pickFocus(facts({ scores, isWeighInDue: false }))).toBeNull()
    })

    it('tells unlogged days apart from days off target', () => {
        const calories = { ...ratio(2, 7), over: 1, under: 0, unlogged: 4 }
        const scores = { ...NOTHING_DUE, nutrition: { ...NOTHING_DUE.nutrition, calories } }
        expect(pickFocus(facts({ scores }))?.title).toBe('Log your food every day')
    })
})
