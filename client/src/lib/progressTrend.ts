/**
 * "Am I improving?" from the last four weeks of watch data only — not Garmin's
 * own training-status label. Five plain signals (5K prediction, VO2 max,
 * resting heart rate, overnight HRV, endurance score) are each compared start-of-window to now,
 * counted as better / worse / flat, and turned into one verdict, one reason
 * and one "if you keep this up" line. Pure: `today` is passed in.
 */
import { addDaysIso, type WatchDay } from './garminTrends'
import { fiveKTrend, projectFiveK } from './fiveKOutlook'

export const WINDOW_DAYS = 28
/** How far ahead the "keep this up" line looks. */
const AHEAD_DAYS = 84

type Field = 'race5k' | 'vo2max' | 'restingHr' | 'hrv' | 'endurance'

interface Spec {
    field: Field
    name: string
    unit: string
    /** True when a higher number is better. */
    up: boolean
    /** A change smaller than this counts as "no real change". */
    min: number
    /** Most the "keep this up" line will move it over 12 weeks, so it stays believable. */
    cap: number
    decimals: number
    /** Read by point (latest value) rather than by week averages. */
    point: boolean
    /** A time in seconds, shown as m:ss. */
    clock?: boolean
    /** Words for a rise and a fall; "up"/"down" when absent. */
    words?: [string, string]
}

const SPECS: Spec[] = [
    { field: 'race5k', name: '5K prediction', unit: '', up: false, min: 10, cap: 120, decimals: 0, point: true, clock: true, words: ['slower', 'faster'] },
    { field: 'vo2max', name: 'VO2 max', unit: '', up: true, min: 0.5, cap: 4, decimals: 1, point: true },
    { field: 'restingHr', name: 'resting heart rate', unit: ' bpm', up: false, min: 1.5, cap: 6, decimals: 0, point: false },
    { field: 'hrv', name: 'HRV', unit: ' ms', up: true, min: 3, cap: 12, decimals: 0, point: false },
    { field: 'endurance', name: 'endurance score', unit: '', up: true, min: 100, cap: 800, decimals: 0, point: true },
]

export interface Signal {
    field: Field
    name: string
    from: number
    to: number
    change: number
    /** +1 better, -1 worse, 0 flat. */
    dir: -1 | 0 | 1
    /** Size of the change in "noticeable steps", for ranking. */
    weight: number
}

/** One measure at three points: four weeks ago, now, and 12 weeks on at this rate. */
export interface Outlook {
    field: Field
    name: string
    unit: string
    was: string
    now: string
    could: string
    /** Month the "could" figure is for. */
    when: string
    /** First day of the 4-week window, the "was" figure's date. */
    from: string
    /** +1 better, -1 worse, 0 flat. */
    dir: -1 | 0 | 1
    /** Date the figure last changed, when that's before the 4-week window (Garmin only records changes), else null. */
    staleSince: string | null
}

export type Verdict = 'good' | 'slow' | 'flat' | 'slipping' | 'backwards'

export interface ProgressTrend {
    verdict: Verdict
    headline: string
    why: string
    ahead: string
    tone: 'good' | 'warn' | 'bad' | 'grey'
    signals: Signal[]
    /** The 5K prediction was / now / could be; empty when the watch has none for the window. */
    outlooks: Outlook[]
}

function mean(xs: number[]): number | null {
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
}

function avg(days: WatchDay[], field: Field, from: string, to: string): number | null {
    const xs: number[] = []
    for (const d of days) {
        const v = d[field]
        if (d.date >= from && d.date <= to && typeof v === 'number') xs.push(v)
    }
    return xs.length >= 3 ? mean(xs) : null
}

/** Value on or before `date`; failing that, the first one after it up to `limit`. */
function pointAt(days: WatchDay[], field: Field, date: string, limit: string): number | null {
    let before: number | null = null
    for (const d of days) {
        const v = d[field]
        if (typeof v !== 'number') continue
        if (d.date <= date) before = v
        else if (before === null && d.date <= limit) return v
    }
    return before
}

function round(n: number, dp: number): number {
    const f = 10 ** dp
    return Math.round(n * f) / f
}

/** Seconds as m:ss. */
function clock(secs: number): string {
    const t = Math.round(secs)
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}

function fmt(n: number, s: Spec): string {
    if (s.clock) return clock(n)
    return round(n, s.decimals).toLocaleString('en-GB', {
        minimumFractionDigits: s.decimals,
        maximumFractionDigits: s.decimals,
    })
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

function monthOf(iso: string): string {
    return MONTHS[Number(iso.slice(5, 7)) - 1]
}

export function readSignal(days: WatchDay[], s: Spec, today: string): Signal | null {
    const start = addDaysIso(today, -(WINDOW_DAYS - 1))
    let from: number | null
    let to: number | null
    if (s.point) {
        from = pointAt(days, s.field, start, addDaysIso(start, 13))
        to = pointAt(days, s.field, today, today)
        // The first reading must sit in the window's first half, or there's no trend to read.
        if (from === null || to === null) return null
    } else {
        from = avg(days, s.field, start, addDaysIso(start, 6))
        to = avg(days, s.field, addDaysIso(today, -6), today)
        if (from === null || to === null) return null
    }
    const change = to - from
    const better = s.up ? change : -change
    const dir: -1 | 0 | 1 = Math.abs(change) < s.min ? 0 : better > 0 ? 1 : -1
    return { field: s.field, name: s.name, from, to, change, dir, weight: Math.abs(change) / s.min }
}

/** The latest reading's date if it falls before `start` (no fresh reading in the window), else null. */
function lastReading(days: WatchDay[], field: Field, today: string, start: string): string | null {
    let last: string | null = null
    for (const d of days) if (d.date <= today && typeof d[field] === 'number') last = d.date
    return last !== null && last < start ? last : null
}

/** Where a measure lands 12 weeks on at its 4-week rate (flat stays put), capped to stay believable. */
function project(sig: Signal, s: Spec): number {
    if (sig.dir === 0) return sig.to
    const drift = Math.max(-s.cap, Math.min(s.cap, sig.change * (AHEAD_DAYS / WINDOW_DAYS)))
    return sig.to + drift
}

function moved(sig: Signal, s: Spec): string {
    const [rise, fall] = s.words ?? ['up', 'down']
    const word = sig.change > 0 ? rise : fall
    if (s.clock) {
        const d = Math.round(Math.abs(sig.change))
        return `${sig.name} ${d < 60 ? `${d} s` : clock(d)} ${word}`
    }
    return `${sig.name} ${word} ${fmt(Math.abs(sig.change), s)}${s.unit}`
}

function cap(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1)
}

function list(parts: string[]): string {
    return parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

const HEADLINES: Record<Verdict, { text: string; tone: ProgressTrend['tone'] }> = {
    good: { text: 'You’re improving at a good rate', tone: 'good' },
    slow: { text: 'You’re improving, but slowly', tone: 'good' },
    flat: { text: 'You’re not really improving', tone: 'warn' },
    slipping: { text: 'You’re slipping a little', tone: 'warn' },
    backwards: { text: 'You’re going backwards', tone: 'bad' },
}

export function progressTrend(days: WatchDay[], today: string): ProgressTrend | null {
    const five = fiveKTrend(days, today)
    const ahead12 = addDaysIso(today, AHEAD_DAYS)
    /** 5K uses the levelling-off model from fiveKOutlook; the rest run on at their 4-week rate, capped. */
    const projected = (g: Signal, o: Spec) => (o.field === 'race5k' && five ? projectFiveK(five, today, ahead12) : project(g, o))
    const pairs = SPECS.map((s) => ({ s, sig: readSignal(days, s, today) })).filter(
        (p): p is { s: Spec; sig: Signal } => p.sig !== null
    )
    if (pairs.length < 2) return null

    const score = pairs.reduce((a, p) => a + p.sig.dir, 0)
    const verdict: Verdict =
        score >= 2 ? 'good' : score === 1 ? 'slow' : score === 0 ? 'flat' : score === -1 ? 'slipping' : 'backwards'

    // Why: the biggest movers, the ones that agree with the verdict first.
    const sign = Math.sign(score)
    const movers = pairs
        .filter((p) => p.sig.dir !== 0)
        .sort((a, b) => {
            const agreeA = a.sig.dir === sign ? 1 : 0
            const agreeB = b.sig.dir === sign ? 1 : 0
            return agreeB - agreeA || b.sig.weight - a.sig.weight
        })
    let why: string
    if (movers.length === 0) {
        why = `${cap(list(pairs.map((p) => p.s.name)))} have barely moved in 4 weeks.`
    } else if (sign !== 0) {
        const agree = movers.filter((m) => m.sig.dir === sign).slice(0, 2)
        const against = sign !== 0 ? movers.find((m) => m.sig.dir === -sign) : undefined
        why = `${cap(list(agree.map((m) => moved(m.sig, m.s))))} in 4 weeks`
        why += against ? `, though ${moved(against.sig, against.s)}.` : '.'
    } else {
        const good = movers.find((m) => m.sig.dir === 1)!
        const bad = movers.find((m) => m.sig.dir === -1)!
        why = `${cap(moved(good.sig, good.s))}, but ${moved(bad.sig, bad.s)} — it’s cancelling out.`
    }

    // Ahead: project the most telling measure 12 weeks on at its 4-week rate.
    const pick =
        pairs.find((p) => p.s.field === 'race5k' && (p.sig.dir === sign || sign === 0)) ??
        pairs.find((p) => p.s.field === 'vo2max' && (p.sig.dir === sign || sign === 0)) ??
        movers.find((m) => m.sig.dir === sign) ??
        pairs[0]
    const { s, sig } = pick
    const target = projected(sig, s)
    const when = monthOf(addDaysIso(today, AHEAD_DAYS))
    let ahead: string
    if (sig.dir === 0) {
        ahead = `Stay on this trend and you’ll still be around ${s.name} ${fmt(sig.to, s)}${s.unit} by ${when}.`
    } else if (sig.dir === 1) {
        ahead = `Keep this up and you could be at ${s.name} ${fmt(target, s)}${s.unit} by ${when} (now ${fmt(sig.to, s)}).`
    } else {
        ahead = `Stay on this trend and you’d be at ${s.name} ${fmt(target, s)}${s.unit} by ${when} (now ${fmt(sig.to, s)}).`
    }

    const h = HEADLINES[verdict]
    const start = addDaysIso(today, -(WINDOW_DAYS - 1))
    const outlooks: Outlook[] = pairs
        .filter((p) => p.s.field === 'race5k')
        .map(({ s: o, sig: g }) => ({
            field: o.field,
            name: o.name,
            unit: o.unit,
            was: fmt(g.from, o),
            now: fmt(g.to, o),
            could: fmt(projected(g, o), o),
            when,
            from: start,
            dir: g.dir,
            staleSince: lastReading(days, o.field, today, start),
        }))
    return { verdict, headline: h.text, tone: h.tone, why, ahead, signals: pairs.map((p) => p.sig), outlooks }
}
