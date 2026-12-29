/**
 * Trends from the watch's daily history, up to a year back: each measure drawn
 * day by day over a few weeks or averaged by week over months, and a few plain
 * figures (the average, the latest stretch, the change across the range) to go with it.
 * Pure — no dates from the clock, no formatting.
 */

/** One day of watch data. A measure that's absent is unknown, not zero. */
export interface WatchDay {
    date: string
    steps?: number
    /** Whole-day calories burned: resting plus active. */
    kcal?: number
    activeKcal?: number
    sleepMin?: number
    sleepScore?: number
    restingHr?: number
    /** Sleep stages and time awake, minutes. */
    deepMin?: number
    remMin?: number
    lightMin?: number
    awakeMin?: number
    /** Sleep Garmin reckoned you needed, minutes. */
    sleepNeedMin?: number
    /** Fell asleep / woke: minutes past midnight, wall clock. */
    bedtime?: number
    wakeTime?: number
    bbCharge?: number
    sleepResp?: number
    /** Overnight HRV (ms), its 7-day average and the personal balanced band. */
    hrv?: number
    hrvWeek?: number
    hrvLow?: number
    hrvHigh?: number
    hrvStatus?: string
    readiness?: number
    stress?: number
    bbHigh?: number
    bbLow?: number
    modMin?: number
    vigMin?: number
    acuteLoad?: number
    chronicLoad?: number
    trainingStatus?: string
    endurance?: number
    hillScore?: number
    /** Only on days the watch changed it. */
    vo2max?: number
    /** Garmin's predicted 5K time, seconds. */
    race5k?: number
}

export type TrendMetric = 'kcal' | 'activeKcal' | 'steps' | 'sleepMin' | 'sleepScore' | 'restingHr'

/**
 * Measures that keep climbing through the day. Today's figure for these is
 * only what's happened so far, so today is left out of every average.
 */
const RUNNING_TOTALS: ReadonlySet<TrendMetric> = new Set(['kcal', 'activeKcal', 'steps'])

export type Bucket = 'day' | 'week'

export interface TrendPoint {
    /** The day itself, or the first day of the week (a Monday). */
    date: string
    /** The average per day, over the days that had a figure. */
    value: number
    /** How many days had a figure. */
    days: number
}

const DAY_MS = 86_400_000
const toMs = (date: string) => Date.parse(`${date}T00:00:00Z`)
const toKey = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export function addDaysIso(date: string, n: number): string {
    return toKey(toMs(date) + n * DAY_MS)
}

/** The Monday on or before a date. */
export function weekStart(date: string): string {
    const ms = toMs(date)
    const dow = (new Date(ms).getUTCDay() + 6) % 7
    return toKey(ms - dow * DAY_MS)
}

export function bucketStart(date: string, bucket: Bucket): string {
    return bucket === 'week' ? weekStart(date) : date
}

/** A week with only a day or two of readings isn't a week's average. */
const MIN_DAYS: Record<Bucket, number> = { day: 1, week: 3 }

/** The days in from–to (inclusive) that have a usable figure for the metric. */
export function metricDays(
    days: WatchDay[],
    metric: TrendMetric,
    from: string,
    to: string,
    today: string
): { date: string; value: number }[] {
    const out: { date: string; value: number }[] = []
    for (const d of days) {
        if (d.date < from || d.date > to) continue
        if (d.date === today && RUNNING_TOTALS.has(metric)) continue
        const value = d[metric]
        if (typeof value === 'number' && value > 0) out.push({ date: d.date, value })
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : 1))
}

/** Average per day for each day or week that has enough days to mean something. */
export function bucketAverages(values: { date: string; value: number }[], bucket: Bucket): TrendPoint[] {
    const sums = new Map<string, { total: number; days: number }>()
    for (const v of values) {
        const key = bucketStart(v.date, bucket)
        const sum = sums.get(key) ?? { total: 0, days: 0 }
        sum.total += v.value
        sum.days += 1
        sums.set(key, sum)
    }
    return [...sums.entries()]
        .filter(([, s]) => s.days >= MIN_DAYS[bucket])
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([date, s]) => ({ date, value: s.total / s.days, days: s.days }))
}

/** Day by day over a few weeks, where weekly averages would leave only a handful of points; weeks beyond. */
export function bucketFor(from: string, to: string): Bucket {
    return (toMs(to) - toMs(from)) / DAY_MS <= 31 ? 'day' : 'week'
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

/** How many days the "then" and "now" ends of a range are averaged over: a week each for a few weeks, else four weeks. */
export function edgeDaysFor(from: string, to: string): number {
    return bucketFor(from, to) === 'day' ? 7 : 28
}
/** Fewer than about a third of an end's days with a reading and there's no fair comparison. */
const minEdgeReadings = (edgeDays: number) => Math.ceil(edgeDays * 0.35)

export interface TrendSummary {
    /** Days with a figure in the range. */
    days: number
    average: number | null
    /** The last `edgeDays` of the range. */
    recent: number | null
    /** The first `edgeDays` of data in the range. */
    start: number | null
    /** recent − start, when both ends have enough readings and don't overlap. */
    change: number | null
    firstDate: string | null
    lastDate: string | null
}

export function summarise(values: { date: string; value: number }[], to: string, edgeDays = 28): TrendSummary {
    if (!values.length)
        return { days: 0, average: null, recent: null, start: null, change: null, firstDate: null, lastDate: null }
    const firstDate = values[0].date
    const recentFrom = addDaysIso(to, -(edgeDays - 1))
    const startTo = addDaysIso(firstDate, edgeDays - 1)
    const recentVals = values.filter((v) => v.date >= recentFrom).map((v) => v.value)
    const startVals = values.filter((v) => v.date <= startTo).map((v) => v.value)
    const enough = minEdgeReadings(edgeDays)
    const recent = recentVals.length >= enough ? mean(recentVals) : null
    const start = startVals.length >= enough && startTo < recentFrom ? mean(startVals) : null
    return {
        days: values.length,
        average: mean(values.map((v) => v.value)),
        recent,
        start,
        change: recent !== null && start !== null ? recent - start : null,
        firstDate,
        lastDate: values[values.length - 1].date,
    }
}

/**
 * A y-axis that starts and ends on round numbers, with a few evenly spaced
 * ticks. The floor on the span keeps a nearly flat series from being stretched
 * into drama.
 */
export function niceScale(min: number, max: number, minSpan = 1): { lo: number; hi: number; ticks: number[] } {
    const mid = (min + max) / 2
    const span = Math.max(max - min, minSpan)
    const rough = span / 3
    const pow = 10 ** Math.floor(Math.log10(rough))
    const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? 10 * pow
    let lo = Math.floor((mid - span / 2) / step) * step
    const hi = Math.ceil((mid + span / 2) / step) * step
    if (min >= 0 && lo < 0) lo = 0
    const ticks: number[] = []
    for (let t = lo; t <= hi + step / 1000; t += step) ticks.push(Number(t.toFixed(6)))
    return { lo, hi, ticks }
}
