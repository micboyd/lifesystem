import { describe, expect, it } from 'vitest'
import { addDaysIso, edgeDaysFor, summarise } from './garminTrends'
import { trendRoundUp, type RoundUpMeasure } from './trendRoundUp'

const TODAY = '2026-12-29'
const steps: RoundUpMeasure = { better: 'up', steady: 500, say: (v) => `${v} steps a day`, bare: String }
const pulse: RoundUpMeasure = { better: 'down', steady: 1.5, say: (v) => `${v} bpm`, bare: String }

/** A line for the last `n` days: `then` until the final `edge` days, `now` after. */
function line(n: number, then: number, now: number, measure: RoundUpMeasure, period: string) {
    const from = addDaysIso(TODAY, -(n - 1))
    const edge = edgeDaysFor(from, TODAY)
    const values = Array.from({ length: n }, (_, i) => ({ date: addDaysIso(from, i), value: i >= n - edge ? now : then }))
    return trendRoundUp(summarise(values, TODAY, edge), measure, period)
}
const text = (...args: Parameters<typeof line>) => line(...args)?.text

describe('trendRoundUp', () => {
    it('names an improvement, whichever way that is', () => {
        expect(text(365, 8000, 11000, steps, 'over the last year')).toBe(
            'Getting better: up from 8000 to 11000 steps a day over the last year.'
        )
        expect(text(182, 58, 54, pulse, 'over the last 6 months')).toBe(
            'Getting better: down from 58 to 54 bpm over the last 6 months.'
        )
    })

    it('just states a change the other way', () => {
        expect(text(182, 54, 58, pulse, 'over the last 6 months')).toBe('Up from 54 to 58 bpm over the last 6 months.')
        expect(text(365, 11000, 8000, steps, 'over the last year')).toMatch(/^Down from 11000/)
    })

    it('calls a small change steady', () => {
        expect(text(365, 9000, 9200, steps, 'over the last year')).toBe(
            'Holding steady over the last year, around 9200 steps a day.'
        )
    })

    it('compares the first week with the last over four weeks', () => {
        expect(text(28, 8000, 11000, steps, 'over the last 4 weeks')).toMatch(/^Getting better: up from 8000/)
    })

    it('gives each line a verdict for its icon', () => {
        expect(line(365, 58, 54, pulse, '')).toMatchObject({ verdict: 'better', way: 'down' })
        expect(line(365, 54, 58, pulse, '')).toMatchObject({ verdict: 'worse', way: 'up' })
        expect(line(365, 9000, 9100, steps, '')).toMatchObject({ verdict: 'steady', way: null })
    })

    it('makes no claim without enough readings', () => {
        const old = [{ date: '2026-03-01', value: 9000 }]
        expect(trendRoundUp(summarise(old, TODAY), steps, '')?.text).toMatch(/Not enough recent/)
        expect(trendRoundUp(summarise([], TODAY), steps, '')).toBeNull()
    })
})
