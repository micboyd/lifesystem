/**
 * One plain line on how a watch measure is trending over the chosen range:
 * the start of the range against the latest stretch. Good news is named as
 * such; anything else is just stated. Pure: formatting is passed in.
 */
import type { TrendSummary } from './garminTrends'

export interface RoundUpMeasure {
    /** Which way is an improvement. */
    better: 'up' | 'down'
    /** A change smaller than this is "holding steady". */
    steady: number
    /** A value in full, reading as a daily figure: "11,240 steps a day". */
    say: (v: number) => string
    /** The same value without its unit, for the first half of "from 9,800 to 11,240 steps a day". */
    bare: (v: number) => string
}

export interface RoundUp {
    text: string
    /** 'unknown' is too few readings to say. */
    verdict: 'better' | 'worse' | 'steady' | 'unknown'
    way: 'up' | 'down' | null
}

const unknown = (text: string): RoundUp => ({ text, verdict: 'unknown', way: null })

/** @param period How the range reads after a verb: "over the last 6 months", "since 3 May 2026". */
export function trendRoundUp(summary: TrendSummary, measure: RoundUpMeasure, period: string): RoundUp | null {
    const { recent, start, change } = summary
    if (summary.days === 0) return null
    if (recent === null) return unknown('Not enough recent readings to call a trend.')
    if (start === null || change === null) return unknown('Not enough readings yet to call a trend.')
    if (Math.abs(change) < measure.steady)
        return { text: `Holding steady ${period}, around ${measure.say(recent)}.`, verdict: 'steady', way: null }
    const way = change > 0 ? 'up' : 'down'
    const moved = `from ${measure.bare(start)} to ${measure.say(recent)} ${period}.`
    if (way === measure.better) return { text: `Getting better: ${way} ${moved}`, verdict: 'better', way }
    return { text: `${way === 'up' ? 'Up' : 'Down'} ${moved}`, verdict: 'worse', way }
}
