import { describe, expect, it } from 'vitest'
import { addDaysIso, type WatchDay } from './garminTrends'
import { clock, fiveKTrend, gainWith, pep, projectFiveK } from './fiveKOutlook'
import { dailyBenefits } from './dailyBenefits'

const TODAY = '2026-12-23'

function history(make: (ago: number) => Partial<WatchDay>, n = 40): WatchDay[] {
    return Array.from({ length: n }, (_, k) => {
        const ago = n - 1 - k
        return { date: addDaysIso(TODAY, -ago), ...make(ago) }
    })
}

/** 5K 120 s quicker across the window, flat before it. */
const improving = history((ago) => ({ race5k: 1800 + Math.round((120 * Math.min(ago, 27)) / 27) }))

describe('fiveKTrend', () => {
    it('reads the 4-week rate from a line through the days', () => {
        const t = fiveKTrend(improving, TODAY)!
        expect(t.was).toBe(1920)
        expect(t.now).toBe(1800)
        expect(t.gain).toBeCloseTo(124.4, 0)
    })

    it('needs readings across the window', () => {
        expect(fiveKTrend(history((ago) => ({ race5k: ago < 5 ? 1800 : undefined })), TODAY)).toBeNull()
        expect(fiveKTrend([], TODAY)).toBeNull()
    })
})

describe('projectFiveK', () => {
    const t = fiveKTrend(improving, TODAY)!

    it('levels off rather than running on in a straight line', () => {
        const in4 = t.now - projectFiveK(t, TODAY, addDaysIso(TODAY, 28))
        const in12 = t.now - projectFiveK(t, TODAY, addDaysIso(TODAY, 84))
        expect(in4).toBeCloseTo(t.gain, 5)
        expect(in12).toBeCloseTo(t.gain * 1.75, 5)
        expect(in12).toBeLessThan(3 * in4)
    })

    it('more training helps, less hurts', () => {
        const target = addDaysIso(TODAY, 84)
        const asIs = projectFiveK(t, TODAY, target)
        expect(projectFiveK(t, TODAY, target, 0.1)).toBeLessThan(asIs)
        expect(projectFiveK(t, TODAY, target, -0.1)).toBeGreaterThan(asIs)
    })

    it('still responds to more training when the trend is flat', () => {
        expect(gainWith(0, 0.1)).toBe(2)
        expect(gainWith(-50, 0.1)).toBe(-45)
    })

    it('never moves more than 20% from now', () => {
        const fast = { ...t, gain: 2000 }
        expect(projectFiveK(fast, TODAY, addDaysIso(TODAY, 365))).toBe(1440)
    })

    it('stays put on today', () => {
        expect(projectFiveK(t, TODAY, TODAY)).toBe(t.now)
    })
})

describe('pep', () => {
    it('cheers an improving trend', () => {
        expect(pep(fiveKTrend(improving, TODAY)!, 0.1)).toMatch(/^Every week you keep this up is taking about 31 s off/)
    })

    it('is straight about a slide', () => {
        const t = { points: [], was: 1800, now: 1900, gain: -100 }
        expect(pep(t, 0.1)).toMatch(/drifting about 25 s slower a week.*slows the slide to about 23 s a week/)
    })
})

describe('dailyBenefits', () => {
    it('lists what got better first, then what got worse', () => {
        const days = history((ago) => ({
            race5k: 1800 + Math.round((120 * Math.min(ago, 27)) / 27),
            restingHr: ago > 20 ? 58 : 55,
            hrv: ago > 20 ? 55 : 50,
            sleepScore: 80,
        }))
        const b = dailyBenefits(days, TODAY)
        expect(b.map((x) => [x.field, x.better])).toEqual([
            ['race5k', true],
            ['restingHr', true],
            ['hrv', false],
        ])
        expect(b[1].text).toBe('Resting heart rate down 3 bpm: about 4,320 fewer beats a day.')
    })
})

it('formats clock times', () => {
    expect(clock(1819)).toBe('30:19')
})
