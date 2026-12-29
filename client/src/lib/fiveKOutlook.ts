/**
 * Where Garmin's 5K prediction is heading, from the last four weeks only, and
 * where it could be on any date if you trained a bit more or a bit less.
 *
 * The model is deliberately plain:
 *  - the 4-week rate is the slope of a straight line through the daily
 *    predictions (so one odd day doesn't swing it);
 *  - training X% more (or less) changes that rate by about X% — and, so a flat
 *    trend still responds, by at least X% of 20 s a month;
 *  - progress slows as you get fitter: each 4 weeks brings half the last
 *    4 weeks' change, so a projection levels off instead of running away;
 *  - nothing moves more than 20% from where you are now.
 * Pure: `today` is passed in.
 */
import { addDaysIso, type WatchDay } from './garminTrends'

export const WINDOW_DAYS = 28
/** Each 4 weeks brings this share of the previous 4 weeks' change. */
const SLOWING = 0.5
/** The least a change in training is reckoned to move the rate, seconds per 4 weeks. */
const FLOOR_RATE = 20
/** Most a projection moves from now, as a share of the current time. */
const MAX_SHARE = 0.2

export interface FiveKTrend {
    /** Daily predictions in the window, seconds. */
    points: { date: string; value: number }[]
    was: number
    now: number
    /** Seconds faster per 4 weeks (negative: getting slower). */
    gain: number
}

const DAY_MS = 86_400_000
const dayNo = (d: string) => Date.parse(`${d}T00:00:00Z`) / DAY_MS

export function fiveKTrend(days: WatchDay[], today: string): FiveKTrend | null {
    const start = addDaysIso(today, -(WINDOW_DAYS - 1))
    const points = days
        .filter((d) => d.date >= start && d.date <= today && typeof d.race5k === 'number' && d.race5k > 0)
        .map((d) => ({ date: d.date, value: d.race5k! }))
    // Need readings spread across the window, not a handful at one end.
    if (points.length < 5 || dayNo(points[0].date) - dayNo(start) > 10) return null
    const xs = points.map((p) => dayNo(p.date))
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length
    const my = points.reduce((a, p) => a + p.value, 0) / points.length
    let num = 0
    let den = 0
    xs.forEach((x, i) => {
        num += (x - mx) * (points[i].value - my)
        den += (x - mx) ** 2
    })
    const slope = den ? num / den : 0
    return { points, was: points[0].value, now: points[points.length - 1].value, gain: -slope * WINDOW_DAYS }
}

/** The 4-weekly gain if training changed by `change` (0.1 = 10% more, -0.1 = 10% less). */
export function gainWith(gain: number, change: number): number {
    return gain + Math.max(Math.abs(gain), FLOOR_RATE) * change
}

/** Predicted 5K time on `target` with training changed by `change`. */
export function projectFiveK(t: FiveKTrend, today: string, target: string, change = 0): number {
    const steps = Math.max(0, dayNo(target) - dayNo(today)) / WINDOW_DAYS
    const total = (gainWith(t.gain, change) * (1 - SLOWING ** steps)) / (1 - SLOWING)
    const limit = t.now * MAX_SHARE
    return t.now - Math.max(-limit, Math.min(limit, total))
}

/** Seconds as m:ss. */
export function clock(secs: number): string {
    const t = Math.round(secs)
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}

/** A gap in seconds as "42 s" or "1:05". */
export function gap(secs: number): string {
    const d = Math.round(Math.abs(secs))
    return d < 60 ? `${d} s` : clock(d)
}

/** A line of encouragement (or a nudge) from the trend. */
export function pep(t: FiveKTrend, change: number): string {
    const week = Math.abs(t.gain) / 4
    const pct = Math.round(change * 100)
    if (t.gain >= 10)
        return `Every week you keep this up is taking about ${gap(week)} off your 5K. The work is paying off: keep stacking it, and ${pct}% more would get you there sooner.`
    if (t.gain <= -10) {
        const after = gainWith(t.gain, change)
        const then =
            after > 0
                ? `${pct}% more training would turn it round`
                : `${pct}% more eases that to about ${gap(after / 4)} a week`
        return `Your 5K time is getting about ${gap(week)} slower a week at the moment. Getting back to regular training is what turns it round; ${then}.`
    }
    return `Your 5K has held steady for 4 weeks. You’re keeping what you’ve built; ${pct}% more training is the nudge that gets it moving again.`
}
