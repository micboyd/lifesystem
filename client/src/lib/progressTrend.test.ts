import { describe, expect, it } from 'vitest'
import { addDaysIso, type WatchDay } from './garminTrends'
import { progressTrend } from './progressTrend'

const TODAY = '2026-12-20'

/** 60 days ending today, each built by `make(ago)`. */
function history(make: (ago: number) => Partial<WatchDay>): WatchDay[] {
    return Array.from({ length: 60 }, (_, k) => {
        const ago = 59 - k
        return { date: addDaysIso(TODAY, -ago), ...make(ago) }
    })
}

/** Linear move from `a` (28 days ago) to `b` (today). */
const lerp = (a: number, b: number, ago: number) => b + ((a - b) * Math.min(ago, 27)) / 27

describe('progressTrend', () => {
    it('needs at least two measures', () => {
        expect(progressTrend(history(() => ({ restingHr: 55 })), TODAY)).toBeNull()
        expect(progressTrend([], TODAY)).toBeNull()
    })

    it('reads a good rate when most measures get better', () => {
        const t = progressTrend(
            history((ago) => ({
                vo2max: round1(lerp(45, 46.5, ago)),
                restingHr: lerp(58, 54, ago),
                hrv: lerp(50, 58, ago),
            })),
            TODAY
        )!
        expect(t.verdict).toBe('good')
        expect(t.headline).toMatch('You’re getting fitter')
        expect(t.why).toMatch(/^Better: .*VO2 max up/)
        expect(t.ahead).toMatch(/^Keep this up and you could be at VO2 max 50\.5 by March \(now 46\.5\)/)
        expect(t.outlooks).toEqual([])
    })

    it('says flat when nothing has moved', () => {
        const t = progressTrend(history(() => ({ vo2max: 46, restingHr: 55, hrv: 52 })), TODAY)!
        expect(t.verdict).toBe('flat')
        expect(t.why).toBe('VO2 max, resting heart rate and overnight recovery (HRV) are about the same as 4 weeks ago.')
        expect(t.ahead).toMatch(/you’ll be around VO2 max 46\.0 by March/)
    })

    it('reads going backwards and projects the drop', () => {
        const t = progressTrend(
            history((ago) => ({
                vo2max: round1(lerp(47, 45.5, ago)),
                restingHr: lerp(53, 57, ago),
                hrv: lerp(55, 55, ago),
            })),
            TODAY
        )!
        expect(t.verdict).toBe('backwards')
        expect(t.tone).toBe('warn')
        expect(t.ahead).toMatch(/^At this rate you’d be at VO2 max 4[12]\.\d/)
    })

    it('reads the 5K prediction as a time, faster being better', () => {
        const t = progressTrend(
            history((ago) => ({ race5k: Math.round(lerp(1650, 1560, ago)), vo2max: 39.6, restingHr: 55 })),
            TODAY
        )!
        expect(t.verdict).toBe('slow')
        expect(t.why).toBe('Better: 5K time 1:30 faster.')
        expect(t.ahead).toBe('Keep this up and you could be at 5K time 23:17 by March (now 26:00).')
        expect(t.outlooks.map((o) => [o.field, o.was, o.now, o.could, o.dir])).toEqual([
            ['race5k', '27:30', '26:00', '23:17', 1],
        ])
    })

    it('caps the projection so it stays believable', () => {
        const t = progressTrend(
            history((ago) => ({ vo2max: round1(lerp(40, 46, ago)), restingHr: lerp(60, 55, ago) })),
            TODAY
        )!
        // +6 in 4 weeks would be +18 in 12; the cap holds it to +4.
        expect(t.ahead).toMatch(/VO2 max 50\.0/)
    })

    it('calls out mixed signals', () => {
        const t = progressTrend(
            history((ago) => ({ restingHr: lerp(58, 54, ago), hrv: lerp(58, 50, ago) })),
            TODAY
        )!
        expect(t.verdict).toBe('flat')
        expect(t.why).toMatch(/^Better: resting heart rate down 3 bpm\. To watch: overnight recovery \(HRV\) down 6 ms\.$/)
        expect(t.outlooks).toEqual([])
    })
})

function round1(n: number) {
    return Math.round(n * 10) / 10
}
