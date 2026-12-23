/**
 * What the last four weeks have changed day to day, in plain words: each
 * measure's first-week average against its last-week average, kept only when
 * the change is big enough to mean something, better ones first. Pure.
 */
import { addDaysIso, type WatchDay } from './garminTrends'

type Field = 'race5k' | 'restingHr' | 'hrv' | 'sleepScore' | 'stress' | 'bbHigh' | 'endurance' | 'steps'

interface Rule {
    field: Field
    /** True when a higher number is better. */
    up: boolean
    min: number
    /** Running totals (steps) leave out today, which isn't over yet. */
    skipToday?: boolean
    better: (n: number) => string
    worse: (n: number) => string
}

const n0 = (n: number) => Math.round(n).toLocaleString('en-GB')

const RULES: Rule[] = [
    {
        field: 'race5k',
        up: false,
        min: 10,
        better: (n) => `5K pace ${n0(n / 5)} s/km quicker: the same runs take less out of you.`,
        worse: (n) => `5K pace ${n0(n / 5)} s/km slower: runs cost you a bit more than they did.`,
    },
    {
        field: 'restingHr',
        up: false,
        min: 1,
        better: (n) => `Resting heart rate down ${n0(n)} bpm: about ${n0(n * 1440)} fewer beats a day.`,
        worse: (n) => `Resting heart rate up ${n0(n)} bpm: about ${n0(n * 1440)} more beats a day.`,
    },
    {
        field: 'hrv',
        up: true,
        min: 2,
        better: (n) => `HRV up ${n0(n)} ms: you’re recovering better overnight.`,
        worse: (n) => `HRV down ${n0(n)} ms: you’re recovering less well overnight.`,
    },
    {
        field: 'sleepScore',
        up: true,
        min: 3,
        better: (n) => `Sleep score up ${n0(n)}: better-quality rest each night.`,
        worse: (n) => `Sleep score down ${n0(n)}: your rest isn’t as good as it was.`,
    },
    {
        field: 'bbHigh',
        up: true,
        min: 3,
        better: (n) => `Body Battery peaks ${n0(n)} higher: more energy to start each day.`,
        worse: (n) => `Body Battery peaks ${n0(n)} lower: less in the tank each morning.`,
    },
    {
        field: 'stress',
        up: false,
        min: 2,
        better: (n) => `Average stress down ${n0(n)}: calmer days.`,
        worse: (n) => `Average stress up ${n0(n)}: more strain through the day.`,
    },
    {
        field: 'endurance',
        up: true,
        min: 100,
        better: (n) => `Endurance score up ${n0(n)}: longer efforts feel easier.`,
        worse: (n) => `Endurance score down ${n0(n)}: longer efforts will feel harder.`,
    },
    {
        field: 'steps',
        up: true,
        min: 500,
        skipToday: true,
        better: (n) => `${n0(n)} more steps a day: more movement outside training.`,
        worse: (n) => `${n0(n)} fewer steps a day: less movement outside training.`,
    },
]

export interface Benefit {
    field: Field
    better: boolean
    text: string
}

function avg(days: WatchDay[], field: Field, from: string, to: string): number | null {
    const xs = days
        .filter((d) => d.date >= from && d.date <= to)
        .map((d) => d[field])
        .filter((v): v is number => typeof v === 'number')
    return xs.length >= 3 ? xs.reduce((a, b) => a + b, 0) / xs.length : null
}

export function dailyBenefits(days: WatchDay[], today: string): Benefit[] {
    const start = addDaysIso(today, -27)
    const out: Benefit[] = []
    for (const r of RULES) {
        const end = r.skipToday ? addDaysIso(today, -1) : today
        const first = avg(days, r.field, start, addDaysIso(start, 6))
        const last = avg(days, r.field, addDaysIso(end, -6), end)
        if (first === null || last === null) continue
        const change = last - first
        if (Math.abs(change) < r.min) continue
        const better = r.up ? change > 0 : change < 0
        out.push({ field: r.field, better, text: better ? r.better(Math.abs(change)) : r.worse(Math.abs(change)) })
    }
    return [...out.filter((b) => b.better), ...out.filter((b) => !b.better)]
}
