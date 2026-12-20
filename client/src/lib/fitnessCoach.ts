/**
 * The coaching page's brain: every measure the Garmin watch keeps, read into a
 * verdict and a short list of things to actually do about it.
 *
 * Input is the stored daily history (sleep, HRV, readiness, load, scores…) and
 * the latest snapshot (training status, VO2 max, zones, fitness age, recent
 * activities). Output is one call for today, one card per area of fitness, and
 * the three areas most worth working on. Advice uses the person's own numbers —
 * their heart-rate zones, their bedtime, their sleep need — so it reads as an
 * instruction, not a leaflet.
 *
 * Pure: `today` comes in, nothing reads the clock, nothing is fetched.
 */
import type { TrendPoint } from './garminTrends'
import { addDaysIso, weekStart, type WatchDay } from './garminTrends'

// ─── Snapshot shape (as the server's worker writes it) ────────────────────────

export interface SnapActivity {
    activityId: string
    name: string
    typeKey: string
    startLocal: string
    distanceM?: number
    durationS?: number
    movingS?: number
    avgSpeed?: number
    avgHr?: number
    maxHr?: number
    cadence?: number
    aerobicTE?: number
    anaerobicTE?: number
    load?: number
    elevationGain?: number
    calories?: number
    groundContact?: number
    verticalRatio?: number
    strideLength?: number
    /** Seconds in HR zones 1–5. */
    zoneS?: number[]
    effect?: string
}

export interface CoachSnapshot {
    today: string
    failed: string[]
    profile?: {
        gender?: string
        birthDate?: string
        weightKg?: number
        heightCm?: number
        lactateThresholdHeartRate?: number
        /** Metres a second. */
        thresholdSpeed?: number
    }
    zones?: {
        zone1Floor?: number
        zone2Floor?: number
        zone3Floor?: number
        zone4Floor?: number
        zone5Floor?: number
        maxHeartRateUsed?: number
    }
    training?: {
        status?: { trainingStatusFeedbackPhrase?: string; sinceDate?: string; paused?: boolean }
        acute?: {
            acwrStatus?: string
            dailyAcuteChronicWorkloadRatio?: number
            dailyTrainingLoadAcute?: number
            dailyTrainingLoadChronic?: number
            minTrainingLoadChronic?: number
            maxTrainingLoadChronic?: number
        }
        balance?: {
            monthlyLoadAerobicLow?: number
            monthlyLoadAerobicHigh?: number
            monthlyLoadAnaerobic?: number
            monthlyLoadAerobicLowTargetMin?: number
            monthlyLoadAerobicLowTargetMax?: number
            monthlyLoadAerobicHighTargetMin?: number
            monthlyLoadAerobicHighTargetMax?: number
            monthlyLoadAnaerobicTargetMin?: number
            monthlyLoadAnaerobicTargetMax?: number
            trainingBalanceFeedbackPhrase?: string
        }
    }
    vo2max?: { calendarDate?: string; vo2MaxPreciseValue?: number; vo2MaxValue?: number }
    race?: { time5K?: number; time10K?: number; timeHalfMarathon?: number; timeMarathon?: number }
    endurance?: {
        overallScore?: number
        classificationLowerLimitIntermediate?: number
        classificationLowerLimitTrained?: number
        classificationLowerLimitWellTrained?: number
        classificationLowerLimitExpert?: number
        classificationLowerLimitSuperior?: number
        classificationLowerLimitElite?: number
    }
    hill?: { overallScore?: number; strengthScore?: number; enduranceScore?: number }
    fitnessAge?: {
        chronologicalAge?: number
        fitnessAge?: number
        achievableFitnessAge?: number
        components?: Record<
            string,
            { value?: number; targetValue?: number; potentialAge?: number; priority?: number; improvementValue?: number }
        >
    }
    readiness?: {
        calendarDate?: string
        score?: number
        level?: string
        /** Minutes left until recovered. */
        recoveryTime?: number
        sleepScore?: number
        hrvWeeklyAverage?: number
    }
    activities?: SnapActivity[]
    records?: { kind: string; value: number; date: string | null }[]
    /** Weigh-ins from Garmin, oldest first; body fat etc. only from a smart scale. */
    body?: { date: string; weightKg: number; bodyFat?: number; muscleKg?: number; boneKg?: number }[]
}

// ─── Output ───────────────────────────────────────────────────────────────────

export type Verdict = 'good' | 'ok' | 'work' | 'none'

export type AreaKey =
    | 'sleep'
    | 'recovery'
    | 'restingHr'
    | 'vo2max'
    | 'intensity'
    | 'easyPace'
    | 'load'
    | 'balance'
    | 'endurance'
    | 'hills'
    | 'stress'
    | 'movement'
    | 'body'

export interface Fact {
    label: string
    value: string
}

export interface AreaChart {
    points: TrendPoint[]
    format: (v: number) => string
    minSpan: number
    label: string
}

export interface Area {
    key: AreaKey
    title: string
    verdict: Verdict
    /** The figure the card leads with, and what it should be. */
    value: string
    unit?: string
    target?: string
    /** One sentence: where you stand. */
    headline: string
    /** Change over the comparison window, already worded ("+1.2 since Sep"). */
    trend?: { text: string; good: boolean | null }
    /** What to do, most useful first. */
    actions: string[]
    /** Why this measure matters, in a line. */
    why: string
    facts: Fact[]
    chart?: AreaChart
    /** A short answer worth its own box, e.g. "At 90 kg you'd be 17% body fat: lean and healthy." */
    callout?: string
    /** 0–1: how much working on this would help right now. */
    urgency: number
    /** Where it sits on Poor → Excellent; null without enough data. */
    tier: Tier | null
    /** Fair, Good and Excellent: what each takes and how far off it is. */
    ladder: Rung[]
    /** The route from here to Excellent, stage by stage. */
    route: RouteStep[]
    /** What the time estimates assume. */
    assumption?: string
}

export const TIERS = ['Poor', 'Fair', 'Good', 'Excellent'] as const
export type Tier = (typeof TIERS)[number]

export interface Rung {
    tier: Tier
    /** What it takes, worded: "40.5", "asleep 7h 53m". */
    target: string
    reached: boolean
    /** Weeks from now doing every session of the plan; 0 once reached, null if it can't be judged. */
    weeks: number | null
    /** Weeks from now doing about half the sessions: progress at roughly half the rate. */
    weeksHalf: number | null
}

export interface RouteStep {
    tier: Tier
    target: string
    /** "Weeks 1–4", "Months 3–6". */
    when: string
    weeks: number | null
    steps: string[]
}

export type DayCall = 'push' | 'train' | 'easy' | 'rest'

export interface TodayPlan {
    call: DayCall
    title: string
    /** Why, in a few words: "You've recovered well." */
    why: string
    /** What to do today, in full. */
    session: string
    /** The same, in a few words, for the task list. */
    short: string
    /** The figures behind the call. */
    reasons: string[]
    readiness: number | null
}

export interface CoachReport {
    today: TodayPlan | null
    /** Today's to-do list: advice only. */
    tasks: DailyTask[]
    /** Bedtimes as minutes past midnight (after midnight counts on, e.g. 00:30 = 1470): usual, and the goal. */
    sleepPlan: { usual: number; goal: number } | null
    /** Steps a day to aim for. */
    stepGoal: number
    areas: Area[]
    /** The three areas with the most to gain, most first. */
    priorities: Area[]
    fitnessAge: { now: number; achievable: number | null; real: number | null } | null
}

// ─── Small helpers ────────────────────────────────────────────────────────────

type NumField = {
    [K in keyof WatchDay]-?: WatchDay[K] extends number | undefined ? K : never
}[keyof WatchDay]

const round = (v: number, dp = 0) => {
    const k = 10 ** dp
    return Math.round(v * k) / k
}

export function mean(values: number[]): number | null {
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
}

function sd(values: number[]): number | null {
    const m = mean(values)
    if (m === null || values.length < 3) return null
    return Math.sqrt(values.reduce((a, v) => a + (v - m) ** 2, 0) / values.length)
}

/** Days from `from` to `to` inclusive. */
function between(days: WatchDay[], from: string, to: string): WatchDay[] {
    return days.filter((d) => d.date >= from && d.date <= to)
}

function values(days: WatchDay[], field: NumField): number[] {
    const out: number[] = []
    for (const d of days) {
        const v = d[field]
        if (typeof v === 'number') out.push(v)
    }
    return out
}

/** The average of a field over the `n` days ending on `end`. */
function avgOver(days: WatchDay[], field: NumField, end: string, n: number): number | null {
    return mean(values(between(days, addDaysIso(end, -(n - 1)), end), field))
}

function latest(days: WatchDay[], field: NumField, onOrBefore: string): { date: string; value: number } | null {
    for (let i = days.length - 1; i >= 0; i--) {
        const d = days[i]
        const v = d[field]
        if (d.date <= onOrBefore && typeof v === 'number') return { date: d.date, value: v }
    }
    return null
}

/** Weekly averages (Monday weeks) of a field from `from` to `to`; weeks with fewer than `min` days are dropped. */
export function weekly(days: WatchDay[], field: NumField, from: string, to: string, min = 3, scale = 1): TrendPoint[] {
    const groups = new Map<string, number[]>()
    for (const d of between(days, from, to)) {
        const v = d[field]
        if (typeof v !== 'number') continue
        const w = weekStart(d.date)
        const list = groups.get(w) ?? []
        list.push(v * scale)
        groups.set(w, list)
    }
    return [...groups.entries()]
        .filter(([, list]) => list.length >= min)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([date, list]) => ({ date, value: mean(list)!, days: list.length }))
}

/** "7h 05m" */
export function hm(min: number): string {
    const m = Math.round(Math.abs(min))
    const h = Math.floor(m / 60)
    return h ? `${h}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`
}

/** "23:30" from minutes past midnight (any value, wraps). */
export function clock(min: number): string {
    const m = ((Math.round(min) % 1440) + 1440) % 1440
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** Minutes past midnight for a bedtime, with the small hours counted as late evening (00:30 → 24:30). */
const lateClock = (min: number) => (min < 12 * 60 ? min + 1440 : min)

/** "6:15 /km" from metres a second. */
export function pace(mps: number): string {
    const secs = Math.round(1000 / mps)
    return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')} /km`
}

/** "30:17" or "1:07:14" from seconds. */
export function raceTime(s: number): string {
    const t = Math.round(s)
    const h = Math.floor(t / 3600)
    const m = Math.floor((t % 3600) / 60)
    const sec = String(t % 60).padStart(2, '0')
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

const whole = (v: number) => Math.round(v).toLocaleString('en-GB')
const roundTo = (v: number, step: number) => Math.round(v / step) * step

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const shortDate = (date: string) => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

/** "PRODUCTIVE_1" → "Productive" */
export function statusName(phrase: string | undefined): string | null {
    if (!phrase) return null
    const base = phrase.replace(/_\d+$/, '')
    if (base === 'NO_STATUS') return null
    return base.charAt(0) + base.slice(1).toLowerCase().replace(/_/g, ' ')
}

/** The person's HR zones, with sensible fallbacks from max HR when Garmin has none. */
export interface Zones {
    z1: number
    z2: number
    z3: number
    z4: number
    z5: number
    max: number
}

export function zonesFrom(snap: CoachSnapshot | null, age: number | null): Zones {
    const z = snap?.zones
    const max = z?.maxHeartRateUsed ?? (age ? Math.round(208 - 0.7 * age) : 190)
    return {
        z1: z?.zone1Floor ?? Math.round(max * 0.5),
        z2: z?.zone2Floor ?? Math.round(max * 0.6),
        z3: z?.zone3Floor ?? Math.round(max * 0.7),
        z4: z?.zone4Floor ?? Math.round(max * 0.8),
        z5: z?.zone5Floor ?? Math.round(max * 0.9),
        max,
    }
}


function ageOf(snap: CoachSnapshot | null, today: string): number | null {
    const birth = snap?.profile?.birthDate
    if (birth && /^\d{4}-\d{2}-\d{2}/.test(birth)) {
        let age = Number(today.slice(0, 4)) - Number(birth.slice(0, 4))
        if (today.slice(5, 10) < birth.slice(5, 10)) age -= 1
        return age
    }
    return snap?.fitnessAge?.chronologicalAge ?? null
}

const isRun = (a: SnapActivity) => a.typeKey.includes('running')

// ─── VO2 max bands (Garmin's, from the Cooper Institute) ──────────────────────

const VO2_BANDS = ['Poor', 'Fair', 'Good', 'Excellent', 'Superior'] as const
/** Lower limits of Fair, Good, Excellent, Superior, by decade from 20s to 70s. */
const VO2_MALE = [
    [41.7, 45.4, 51.1, 55.5],
    [40.5, 44.0, 48.3, 54.1],
    [38.5, 42.4, 46.4, 52.6],
    [35.6, 39.2, 43.4, 49.0],
    [32.3, 35.5, 39.5, 45.8],
    [29.4, 32.3, 36.7, 42.2],
]
const VO2_FEMALE = [
    [36.1, 39.5, 43.9, 49.7],
    [34.4, 37.8, 42.4, 47.5],
    [33.0, 36.3, 39.7, 45.4],
    [30.1, 33.0, 36.7, 41.2],
    [27.5, 30.0, 33.0, 37.9],
    [25.9, 28.1, 30.9, 36.8],
]

export function vo2Band(vo2: number, age: number, female: boolean) {
    const row = (female ? VO2_FEMALE : VO2_MALE)[Math.max(0, Math.min(5, Math.floor(age / 10) - 2))]
    let i = 0
    while (i < row.length && vo2 >= row[i]) i++
    return { band: VO2_BANDS[i], next: i < row.length ? { band: VO2_BANDS[i + 1], at: row[i] } : null }
}

// ─── Areas ────────────────────────────────────────────────────────────────────

interface Ctx {
    days: WatchDay[]
    snap: CoachSnapshot | null
    today: string
    /** Yesterday: the last whole day, for measures that build through the day. */
    lastFull: string
    zones: Zones
    age: number | null
    female: boolean
    runs: SnapActivity[]
    /** Every weigh-in we know of, oldest first: Garmin's scale, then the app's own. */
    readings: BodyReading[]
    /** The least they'd want to weigh; no target goes below it. */
    lowest: number | null
    /** Lean mass a month they can add while holding weight, by training age. */
    musclePerMonth: number
}

/** Realistic muscle gain a month while eating about maintenance, by how long you've lifted. */
export const MUSCLE_PER_MONTH = { beginner: 0.8, intermediate: 0.4, advanced: 0.2 } as const

/** Fat-free mass index: lean kg ÷ height². About 19 is average for men, 22+ is a lot of muscle. */
export const ffmi = (leanKg: number, heightM: number) => leanKg / (heightM * heightM)

export interface BodyReading {
    date: string
    weightKg: number
    bodyFat?: number
    muscleKg?: number
    source: 'scale' | 'app'
}

/** Body fat % where Fair, Good and Excellent start (lower is better). */
export function fatCuts(female: boolean): [number, number, number] {
    return female ? [32, 26, 20] : [24, 18, 12]
}

/** What you'd weigh at a body fat %, keeping the same lean mass (muscle, bone, water). */
export const weightAtFat = (leanKg: number, fatPct: number) => leanKg / (1 - fatPct / 100)

const verdictBase: Record<Verdict, number> = { work: 1, ok: 0.5, good: 0.1, none: 0 }

const TIER_VERDICT: Record<Tier, Verdict> = { Poor: 'work', Fair: 'ok', Good: 'good', Excellent: 'good' }

type AreaInput = Omit<Area, 'urgency' | 'tier' | 'ladder' | 'route' | 'assumption'> & Partial<Levels>

/**
 * The verdict follows the level, so the tag, the filter and the ranking agree.
 * `alarm` keeps a warning (a resting-HR spike) that the level alone would hide.
 */
function area(a: AreaInput, weight: number, extra = 0, alarm = false): Area {
    const tier = a.tier ?? null
    const verdict: Verdict = alarm ? 'work' : tier ? TIER_VERDICT[tier] : a.verdict
    return {
        ...a,
        verdict,
        tier,
        ladder: a.ladder ?? [],
        route: a.route ?? [],
        assumption: a.assumption,
        urgency: Math.min(1, verdictBase[verdict] * weight + (verdict === 'good' ? 0 : extra)),
    }
}

function noData(key: AreaKey, title: string, why: string, how: string): Area {
    return {
        key,
        title,
        verdict: 'none',
        value: '—',
        headline: how,
        actions: [],
        why,
        facts: [],
        urgency: 0,
        tier: null,
        ladder: [],
        route: [],
    }
}

export interface Levels {
    tier: Tier
    ladder: Rung[]
    route: RouteStep[]
    assumption: string
}

type Stage = Exclude<Tier, 'Poor'>

interface LadderSpec {
    value: number
    /** Where Fair, Good and Excellent start. */
    cuts: [number, number, number]
    /** True when bigger is better. */
    higher: boolean
    /** How far it moves a week, following the plan (always positive). */
    rate: number
    /** A cut as a target: "40.5". */
    fmt: (cut: number) => string
    /** Extra conditions a level needs beyond the number (false = not met yet), and the weeks to meet them. */
    also?: Partial<Record<Stage, { met: boolean; weeks: number; text: string }>>
    /** Weeks to a level, when the plain gap ÷ rate doesn't fit. */
    weeksTo?: (cut: number) => number
    /** Progress slows as you get fitter: the rate is multiplied by these while working towards Fair, Good, Excellent. */
    taper?: [number, number, number]
    steps: Record<Stage | 'Keep', string[]>
    assumption: string
}

const STAGES: Stage[] = ['Fair', 'Good', 'Excellent']

/** Turn a value and its cut-offs into a level, a ladder with times, and a staged route. */
export function ladderOf(spec: LadderSpec): Levels {
    const passes = (cut: number) => (spec.higher ? spec.value >= cut : spec.value <= cut)
    let idx = 0
    const ladder: Rung[] = []
    let prevWeeks = 0
    STAGES.forEach((tier, i) => {
        const cut = spec.cuts[i]
        const also = spec.also?.[tier]
        const numberMet = passes(cut)
        const reached = numberMet && (also?.met ?? true) && idx === i
        if (reached) idx = i + 1
        let weeks: number | null = 0
        if (!reached) {
            const raw = numberMet ? 0 : spec.weeksTo ? spec.weeksTo(cut) : spec.rate > 0 ? weeksAlong(spec, i) : NaN
            weeks = Number.isFinite(raw) ? Math.max(1, Math.ceil(raw)) : null
            if (weeks !== null && also && !also.met) weeks = Math.max(weeks, also.weeks)
            if (weeks !== null) weeks = Math.max(weeks, prevWeeks + (numberMet ? 0 : 1))
        }
        if (weeks !== null) prevWeeks = weeks
        const target = spec.fmt(cut) + (also && !also.met ? `, ${also.text}` : '')
        ladder.push({ tier, target, reached, weeks: reached ? 0 : weeks, weeksHalf: reached ? 0 : weeks === null ? null : weeks * 2 })
    })
    const tier = TIERS[idx]
    const route: RouteStep[] = []
    let from = 0
    for (const r of ladder) {
        if (r.reached) continue
        route.push({
            tier: r.tier,
            target: r.target,
            when: span(from, r.weeks),
            weeks: r.weeks,
            steps: spec.steps[r.tier as Stage],
        })
        if (r.weeks !== null) from = r.weeks
    }
    if (tier === 'Excellent')
        route.push({ tier: 'Excellent', target: 'Stay here', when: 'Ongoing', weeks: 0, steps: spec.steps.Keep })
    return { tier, ladder, route, assumption: spec.assumption }
}

/** Weeks from the value to cut `i`, segment by segment so each stretch runs at its own (tapered) rate. */
function weeksAlong(spec: LadderSpec, i: number): number {
    const dir = spec.higher ? 1 : -1
    let at = spec.value
    let weeks = 0
    for (let j = 0; j <= i; j++) {
        const cut = spec.cuts[j]
        const gap = (cut - at) * dir
        if (gap <= 0) continue
        weeks += gap / (spec.rate * (spec.taper?.[j] ?? 1))
        at = cut
    }
    return weeks
}

/** "This week", "Weeks 3–6", "Months 2–5". */
export function span(fromWeeks: number, toWeeks: number | null): string {
    if (toWeeks === null) return 'When you can'
    if (toWeeks <= 1) return 'This week'
    if (toWeeks <= 12) return fromWeeks + 1 >= toWeeks ? `Week ${toWeeks}` : `Weeks ${fromWeeks + 1}–${toWeeks}`
    const m1 = Math.max(1, Math.ceil((fromWeeks + 1) / 4.35))
    const m2 = Math.ceil(toWeeks / 4.35)
    return m1 >= m2 ? `Month ${m2}` : `Months ${m1}–${m2}`
}

/** "Now", "~3 weeks", "~5 months", "~1.5 years". */
export function eta(weeks: number | null): string {
    if (weeks === null) return '—'
    if (weeks === 0) return 'Now'
    if (weeks <= 1) return '~1 week'
    if (weeks < 10) return `~${weeks} weeks`
    if (weeks < 78) return `~${Math.round(weeks / 4.35)} months`
    if (weeks > 260) return '5+ years'
    return `~${round(weeks / 52, 1)} years`
}

/** Easy-pace heart rate, worded: "heart rate 125–145". */
const easyHr = (z: Zones) => `heart rate ${z.z2}–${z.z3 - 1}`
/** Hard-effort heart rate, worded: "heart rate 167+". */
const hardHr = (z: Zones) => `heart rate ${z.z4}+`

/** A ladder whose levels come from rules rather than one number, with fixed times. */
function fixedLadder(
    tierIdx: number,
    rungs: [string, number][],
    steps: Record<Stage | 'Keep', string[]>,
    assumption: string
): Levels {
    const ladder: Rung[] = STAGES.map((tier, i) => {
        const reached = tierIdx > i
        return { tier, target: rungs[i][0], reached, weeks: reached ? 0 : rungs[i][1], weeksHalf: reached ? 0 : rungs[i][1] * 2 }
    })
    const route: RouteStep[] = []
    let from = 0
    for (const r of ladder)
        if (!r.reached) {
            route.push({ tier: r.tier, target: r.target, when: span(from, r.weeks), weeks: r.weeks, steps: steps[r.tier as Stage] })
            from = r.weeks ?? from
        }
    if (tierIdx === 3) route.push({ tier: 'Excellent', target: 'Stay here', when: 'Ongoing', weeks: 0, steps: steps.Keep })
    return { tier: TIERS[tierIdx], ladder, route, assumption }
}

function sleepArea(c: Ctx): Area {
    const recent = between(c.days, addDaysIso(c.today, -13), c.today).filter((d) => typeof d.sleepMin === 'number')
    const why = 'Your body gets fitter while you sleep. Good sleep makes every other number better.'
    if (recent.length < 4) return noData('sleep', 'Sleep', why, 'Wear your watch to bed for a few nights.')

    const asleep = mean(values(recent, 'sleepMin'))!
    const need = mean(values(recent, 'sleepNeedMin')) ?? 480
    const score = mean(values(recent, 'sleepScore'))
    const beds = values(recent, 'bedtime').map(lateClock)
    const bed = mean(beds)
    const spread = sd(beds)
    const wake = mean(values(recent, 'wakeTime'))
    const awake = mean(values(recent, 'awakeMin'))
    const staged = recent.filter((d) => d.deepMin != null && d.remMin != null && d.lightMin != null)
    const total = staged.reduce((a, d) => a + d.deepMin! + d.remMin! + d.lightMin!, 0)
    const deepPct = total ? (100 * staged.reduce((a, d) => a + d.deepMin!, 0)) / total : null
    const remPct = total ? (100 * staged.reduce((a, d) => a + d.remMin!, 0)) / total : null
    const short = need - asleep
    const bedFor = (t: number) => clock(roundTo((bed ?? 23 * 60) - (t - asleep), 15))
    const goalBed = bedFor(need)
    const wakeAt = wake !== null ? clock(roundTo(wake, 15)) : null

    const actions: string[] = []
    if (short > 15)
        actions.push(`Go to sleep 15 minutes earlier every few days, until you’re asleep by ${goalBed}. Right now it’s usually ${clock(bed ?? 0)}.`)
    if (spread !== null && spread > 40) actions.push('Go to bed at the same time every night, weekends too.')
    if (awake !== null && awake > 30) actions.push('No coffee after 2pm and no alcohol before bed. You wake up a lot in the night.')
    if (remPct !== null && remPct < 18) actions.push('Don’t cut your mornings short. Dream sleep (REM) happens at the end of the night.')
    if (deepPct !== null && deepPct < 13) actions.push('Finish hard workouts at least 3 hours before bed.')
    if (!actions.length) actions.push('Keep doing what you’re doing.')

    const lv = ladderOf({
        value: asleep,
        cuts: [need - 60, need - 30, need - 10],
        higher: true,
        rate: 20,
        fmt: (t) => `${hm(t)} a night`,
        also: {
            Excellent: { met: (score ?? 85) >= 85 && (spread ?? 0) <= 30, weeks: 6, text: 'same bedtime every night' },
        },
        steps: {
            Fair: [
                `Go to sleep 15 minutes earlier every 4 days, until you’re asleep by ${bedFor(need - 60)}.`,
                wakeAt ? `Get up at ${wakeAt} every day, weekends too.` : 'Get up at the same time every day.',
                'Charge your phone outside the bedroom.',
            ],
            Good: [`Keep going until you’re asleep by ${bedFor(need - 30)}.`, 'No screens for 30 minutes before bed.', 'No coffee after 2pm.'],
            Excellent: [
                `Be asleep by ${bedFor(need - 10)} every night for 2 weeks.`,
                'Keep your bedroom cool and dark.',
                'No alcohol on weeknights.',
            ],
            Keep: ['Same bedtime and wake-up time, every day.'],
        },
        assumption: 'Going to sleep 15 minutes earlier every 4 days.',
    })

    const prev = mean(values(between(c.days, addDaysIso(c.today, -41), addDaysIso(c.today, -14)), 'sleepMin'))
    const facts: Fact[] = [
        { label: 'Average sleep (2 weeks)', value: hm(asleep) },
        { label: 'Sleep you need', value: hm(need) },
    ]
    if (score !== null) facts.push({ label: 'Sleep score', value: `${Math.round(score)} of 100` })
    if (bed !== null) facts.push({ label: 'Usual time you fall asleep', value: clock(bed) })
    if (wake !== null) facts.push({ label: 'Usual wake-up', value: clock(wake) })
    if (awake !== null) facts.push({ label: 'Awake in the night', value: `${Math.round(awake)} min` })
    if (deepPct !== null) facts.push({ label: 'Deep sleep', value: `${Math.round(deepPct)}%` })
    if (remPct !== null) facts.push({ label: 'Dream sleep (REM)', value: `${Math.round(remPct)}%` })

    return area(
        {
            key: 'sleep',
            title: 'Sleep',
            verdict: 'none',
            value: hm(asleep),
            unit: 'a night',
            target: hm(need),
            headline: short > 15 ? `You sleep ${hm(short)} less than you need.` : 'You get the sleep you need.',
            trend:
                prev !== null && Math.abs(asleep - prev) >= 5
                    ? { text: `${hm(asleep - prev)} ${asleep > prev ? 'more' : 'less'} than last month`, good: asleep > prev }
                    : undefined,
            actions,
            why,
            ...lv,
            facts,
            chart: {
                points: weekly(c.days, 'sleepMin', addDaysIso(c.today, -181), c.today, 3, 1 / 60),
                format: (v) => hm(v * 60),
                minSpan: 1.5,
                label: 'Sleep',
            },
        },
        1,
        Math.min(0.3, Math.max(0, short) / 300)
    )
}

function recoveryArea(c: Ctx): Area {
    const why = 'Shows how well your body has recovered. Measured by your watch overnight (HRV).'
    const last7 = avgOver(c.days, 'hrv', c.today, 7)
    const band = latest(c.days, 'hrvLow', c.today)
    const high = latest(c.days, 'hrvHigh', c.today)
    if (last7 === null || !band || !high) return noData('recovery', 'Recovery', why, 'Your watch needs about 3 weeks of nights first.')
    const low = band.value
    const width = high.value - low
    const lastNight = c.days.find((d) => d.date === c.today)?.hrv ?? null

    const actions: string[] = []
    if (last7 < low) actions.push('Your body is tired. Keep workouts easy until this recovers.')
    if (lastNight !== null && lastNight < low) actions.push('Last night was low. One low night is normal. Three in a row means rest.')
    actions.push('Sleep well, train easy most days, and drink less. That’s what helps most.')

    const lv = ladderOf({
        value: last7,
        cuts: [low, low + width * 0.25, low + width * 0.5],
        higher: true,
        rate: 0.5,
        fmt: (t) => `${Math.round(t)} ms`,
        steps: {
            Fair: ['Only one hard workout a week.', 'Follow your sleep plan.'],
            Good: [`Three easy 30–45 minute workouts a week (${easyHr(c.zones)}).`, 'No alcohol on most nights.'],
            Excellent: ['Train the same way for 8+ weeks.', 'Take an easy week every 4th week.'],
            Keep: ['If it drops, take an easy week.'],
        },
        assumption: 'Recovery improves slowly, over weeks and months.',
    })
    const earlier = avgOver(c.days, 'hrv', addDaysIso(c.today, -56), 28)
    const recent28 = avgOver(c.days, 'hrv', c.today, 28)

    return area(
        {
            key: 'recovery',
            title: 'Recovery',
            verdict: 'none',
            value: `${Math.round(last7)}`,
            unit: 'ms (HRV)',
            target: `${low}–${high.value}`,
            headline: last7 < low ? 'Your body is tired.' : 'Your body is recovering well.',
            trend:
                earlier !== null && recent28 !== null && Math.abs(recent28 - earlier) >= 1
                    ? { text: recent28 > earlier ? 'Better than last month' : 'Worse than last month', good: recent28 > earlier }
                    : undefined,
            actions,
            why,
            ...lv,
            facts: [
                { label: 'This week', value: `${Math.round(last7)} ms` },
                { label: 'Your normal range', value: `${low}–${high.value} ms` },
                ...(lastNight !== null ? [{ label: 'Last night', value: `${lastNight} ms` }] : []),
            ],
            chart: {
                points: weekly(c.days, 'hrv', addDaysIso(c.today, -181), c.today),
                format: (v) => `${Math.round(v)} ms`,
                minSpan: 10,
                label: 'HRV',
            },
        },
        0.8
    )
}

function restingHrArea(c: Ctx): Area {
    const why = 'A lower resting heart rate means a fitter heart.'
    const last7 = avgOver(c.days, 'restingHr', c.today, 7)
    const base = avgOver(c.days, 'restingHr', addDaysIso(c.today, -7), 90)
    if (last7 === null || base === null) return noData('restingHr', 'Resting heart rate', why, 'Wear your watch day and night for a week or two.')
    const prev90 = avgOver(c.days, 'restingHr', addDaysIso(c.today, -90), 30)
    const now30 = avgOver(c.days, 'restingHr', c.today, 30)!
    const up = last7 - base

    const actions: string[] = []
    if (up >= 4) actions.push(`It’s ${Math.round(up)} higher than normal. You may be tired or getting ill. Take it easy for 2 days.`)
    actions.push(`Do 2½ hours a week of easy exercise (${easyHr(c.zones)}).`)

    const off = c.female ? 4 : 0
    const lv = ladderOf({
        value: now30,
        cuts: [70 + off, 62 + off, 55 + off],
        higher: false,
        rate: 0.25,
        fmt: (t) => `${t} or lower`,
        steps: {
            Fair: ['2½ hours of easy exercise a week.'],
            Good: ['3 hours of easy exercise a week, with one longer session.', 'Keep losing weight.'],
            Excellent: ['3½ hours of easy exercise a week, over 4–5 days.', 'Get your full night’s sleep.'],
            Keep: ['Keep your easy exercise going.'],
        },
        assumption: 'It drops about 1 beat a month with regular easy exercise.',
    })

    return area(
        {
            key: 'restingHr',
            title: 'Resting heart rate',
            verdict: 'none',
            value: `${Math.round(last7)}`,
            unit: 'beats a minute',
            target: `${55 + off}`,
            headline: up >= 4 ? 'Higher than normal. Rest a bit more.' : `Normal for you is ${Math.round(base)}.`,
            trend:
                prev90 !== null && Math.abs(now30 - prev90) >= 0.5
                    ? { text: now30 < prev90 ? 'Lower than 3 months ago' : 'Higher than 3 months ago', good: now30 < prev90 }
                    : undefined,
            actions,
            why,
            ...lv,
            facts: [
                { label: 'This week', value: `${Math.round(last7)}` },
                { label: 'Normal for you', value: `${Math.round(base)}` },
            ],
            chart: {
                points: weekly(c.days, 'restingHr', addDaysIso(c.today, -364), c.today),
                format: (v) => `${Math.round(v)}`,
                minSpan: 8,
                label: 'Resting heart rate',
            },
        },
        0.6,
        0,
        up >= 4
    )
}

function vo2Area(c: Ctx): Area {
    const why = 'How much oxygen your body can use. The best single measure of fitness.'
    const vo2 = c.snap?.vo2max?.vo2MaxPreciseValue ?? c.snap?.vo2max?.vo2MaxValue ?? latest(c.days, 'vo2max', c.today)?.value
    const asOf = c.snap?.vo2max?.calendarDate ?? latest(c.days, 'vo2max', c.today)?.date ?? null
    if (vo2 == null) return noData('vo2max', 'Fitness (VO2 max)', why, 'Do a 15-minute run outside with your watch.')

    const w = c.snap?.profile?.weightKg
    const actions = [
        `Once a week: run hard for 4 minutes, rest 3 minutes. Do it 4 times (${hardHr(c.zones)}).`,
        `Two easy runs a week (${easyHr(c.zones)}).`,
    ]
    const stale = asOf ? daysBetween(asOf, c.today) : null
    if (stale !== null && stale > 21) actions.push('Run outside once a week. Treadmill runs don’t update this number.')

    const row = c.age !== null ? (c.female ? VO2_FEMALE : VO2_MALE)[Math.max(0, Math.min(5, Math.floor(c.age / 10) - 2))] : null
    const bmiNow = w && c.snap?.profile?.heightCm ? w / (c.snap.profile.heightCm / 100) ** 2 : null
    const weightRate = w && bmiNow !== null && bmiNow >= 25 ? (vo2 * 0.5) / w : 0
    const lv = row
        ? ladderOf({
              value: vo2,
              cuts: [row[0], row[1], row[2]],
              higher: true,
              rate: 0.25 + weightRate,
              taper: [1, 0.8, 0.6],
              fmt: (t) => `${t}`,
              steps: {
                  Fair: [
                      `Once a week: 4 × 4 minutes hard (${hardHr(c.zones)}), 3 minutes easy in between.`,
                      `Two easy runs a week (${easyHr(c.zones)}).`,
                      'One run outside each week.',
                  ],
                  Good: ['Make it 5 × 4 minutes hard.', 'Run 4 times a week.'],
                  Excellent: ['Two hard workouts a week.', 'One long easy run of 60–75 minutes.'],
                  Keep: ['One hard workout a week keeps it.'],
              },
              assumption: weightRate
                  ? 'Training once or twice hard a week and losing 0.5 kg a week. It gets slower as you get fitter.'
                  : 'Training once or twice hard a week. It gets slower as you get fitter.',
          })
        : null
    if (w && weightRate) actions.push(`Losing 5 kg would raise it by about ${round(vo2 * (w / (w - 5)) - vo2, 1)} on its own.`)

    const band = c.age !== null ? vo2Band(vo2, c.age, c.female) : null
    const race = c.snap?.race
    return area(
        {
            key: 'vo2max',
            title: 'Fitness (VO2 max)',
            verdict: 'ok',
            value: String(round(vo2, 1)),
            headline: band ? `${band.band} for a ${c.female ? 'woman' : 'man'} your age.` : 'How fit your heart and lungs are.',
            actions,
            why,
            ...(lv ?? {}),
            facts: [
                { label: 'VO2 max', value: String(round(vo2, 1)) },
                ...(asOf ? [{ label: 'Last updated', value: shortDate(asOf) }] : []),
                ...(race?.time5K ? [{ label: '5K you could run now', value: raceTime(race.time5K) }] : []),
                ...(race?.time10K ? [{ label: '10K you could run now', value: raceTime(race.time10K) }] : []),
            ],
            chart: {
                points: weekly(c.days, 'vo2max', addDaysIso(c.today, -364), c.today, 1),
                format: (v) => String(round(v, 1)),
                minSpan: 3,
                label: 'VO2 max',
            },
        },
        0.9
    )
}

/** Mon–Sun weeks fully before `today`'s week, most recent last. */
function lastWeeks(today: string, n: number): { from: string; to: string }[] {
    const thisWeek = weekStart(today)
    return Array.from({ length: n }, (_, i) => {
        const from = addDaysIso(thisWeek, -7 * (n - i))
        return { from, to: addDaysIso(from, 6) }
    })
}

function intensityArea(c: Ctx): Area {
    const why = 'Minutes a week where you’re working hard enough to breathe heavily. Hard minutes count double.'
    const weeks = lastWeeks(c.today, 4)
        .map((w) => {
            const days = between(c.days, w.from, w.to).filter((d) => d.modMin != null || d.vigMin != null)
            return {
                n: days.length,
                total: days.reduce((a, d) => a + (d.modMin ?? 0) + 2 * (d.vigMin ?? 0), 0),
                vigDays: days.filter((d) => (d.vigMin ?? 0) >= 10).length,
            }
        })
        .filter((w) => w.n >= 5)
    if (!weeks.length) return noData('intensity', 'Active minutes', why, 'Wear your watch for a full week.')

    const total = mean(weeks.map((w) => w.total))!
    const vigDays = mean(weeks.map((w) => w.vigDays))!
    const vigDaysTarget = c.snap?.fitnessAge?.components?.vigorousDaysAvg?.targetValue ?? 3

    const actions: string[] = []
    if (total < 150) actions.push(`Add ${whole(150 - total)} minutes a week. A brisk 30-minute walk counts.`)
    if (vigDays < vigDaysTarget) actions.push(`Work hard (${hardHr(c.zones)}) for 10+ minutes on ${vigDaysTarget} days a week.`)
    if (!actions.length) actions.push('Great. Spread your hard days through the week.')

    const lv = ladderOf({
        value: total,
        cuts: [75, 150, 300],
        higher: true,
        rate: 30,
        fmt: (t) => `${t} a week`,
        also: { Excellent: { met: vigDays >= vigDaysTarget, weeks: 3, text: `hard on ${vigDaysTarget} days` } },
        steps: {
            Fair: ['Three 25-minute brisk walks or easy runs a week.'],
            Good: ['Five 30-minute workouts a week.'],
            Excellent: [`Work hard for 10+ minutes on ${vigDaysTarget} days a week.`, 'Walk briskly on the other days.'],
            Keep: ['Spread your hard days through the week.'],
        },
        assumption: 'Adding about 30 minutes a week.',
    })

    return area(
        {
            key: 'intensity',
            title: 'Active minutes',
            verdict: 'none',
            value: whole(total),
            unit: 'a week',
            target: '300',
            headline: total >= 150 ? 'You hit the healthy minimum of 150.' : `${whole(150 - total)} short of the healthy minimum of 150.`,
            actions,
            why,
            ...lv,
            facts: [
                { label: 'Minutes a week', value: whole(total) },
                { label: 'Hard days a week', value: `${round(vigDays, 1)} (aim for ${vigDaysTarget})` },
            ],
        },
        0.85
    )
}

function easyPaceArea(c: Ctx): Area {
    const why = 'Most runs should feel easy. That builds fitness fastest and avoids injury.'
    const runs = c.runs.filter((r) => r.avgHr != null && (r.durationS ?? 0) >= 600)
    if (runs.length < 3) return noData('easyPace', 'Easy running', why, 'Do a few runs with your watch.')

    const easy = runs.filter((r) => r.avgHr! < c.zones.z3)
    const easyPct = (100 * easy.length) / runs.length
    const cadence = mean(runs.map((r) => r.cadence).filter((v): v is number => v != null && v > 100))

    const actions: string[] = []
    if (easyPct < 60) actions.push(`Slow down on most runs. Keep your heart rate under ${c.zones.z3}. Walking breaks are fine.`)
    if (easyPct < 60) actions.push(`Set an alert on your watch for heart rate ${c.zones.z3}.`)
    if (cadence !== null && cadence < 155) actions.push('Take shorter, quicker steps.')
    if (!actions.length) actions.push('Good balance. Keep easy runs easy.')

    const perWeek = runs.length / 12
    const lv = ladderOf({
        value: easyPct,
        cuts: [35, 60, 80],
        higher: true,
        rate: 1,
        weeksTo: (t) => (perWeek > 0 && easyPct < 100 ? (12 * (t - easyPct)) / (100 - easyPct) : NaN),
        fmt: (t) => `${t}% of runs easy`,
        also:
            cadence !== null
                ? { Excellent: { met: cadence >= 160, weeks: Math.ceil(Math.max(0, 160 - cadence) / 1.5), text: '160 steps a minute' } }
                : undefined,
        steps: {
            Fair: [`Keep every run but one a week under heart rate ${c.zones.z3}.`],
            Good: ['Only 1–2 hard runs a week.'],
            Excellent: ['4 easy runs for every hard one.', 'Take shorter, quicker steps (use the watch metronome).'],
            Keep: ['Easy runs easy, hard runs hard.'],
        },
        assumption: 'Every new run kept easy.',
    })

    return area(
        {
            key: 'easyPace',
            title: 'Easy running',
            verdict: 'none',
            value: `${Math.round(easyPct)}%`,
            unit: 'of runs easy',
            target: '80%',
            headline: easyPct < 60 ? 'Most of your runs are too hard.' : 'Most of your runs are easy. Good.',
            actions,
            why,
            ...lv,
            facts: [
                { label: 'Runs (last 12 weeks)', value: String(runs.length) },
                { label: 'Easy runs', value: String(easy.length) },
                { label: 'Easy heart rate', value: `${c.zones.z2}–${c.zones.z3 - 1}` },
                ...(cadence !== null ? [{ label: 'Steps a minute', value: String(Math.round(cadence)) }] : []),
            ],
        },
        0.8
    )
}

function loadArea(c: Ctx): Area {
    const why = 'How much you trained this week compared with normal. Too big a jump risks injury.'
    const acute = c.snap?.training?.acute
    const a = acute?.dailyTrainingLoadAcute ?? latest(c.days, 'acuteLoad', c.today)?.value
    const ch = acute?.dailyTrainingLoadChronic ?? latest(c.days, 'chronicLoad', c.today)?.value
    if (a == null || ch == null || ch === 0) return noData('load', 'Training amount', why, 'Your watch needs a couple of weeks of workouts.')
    const ratio = acute?.dailyAcuteChronicWorkloadRatio ?? a / ch
    const status =
        statusName(c.snap?.training?.status?.trainingStatusFeedbackPhrase) ??
        statusName([...c.days].reverse().find((d) => d.trainingStatus)?.trainingStatus)
    const productive = status === 'Productive' || status === 'Peaking'
    const pct = Math.round((ratio - 1) * 100)

    const actions =
        ratio > 1.5
            ? ['Too much, too soon. Drop or shorten a workout this week.']
            : ratio > 1.3
              ? ['You’re building fast. Don’t add more next week.']
              : ratio < 0.8
                ? ['You’re doing less than usual. Add a workout this week.']
                : ['Just right. Add no more than 10% a week.']

    const tierIdx = ratio < 0.7 || ratio > 1.5 ? 0 : ratio < 0.8 || ratio > 1.3 ? 1 : ratio < 0.9 || ratio > 1.2 || !productive ? 2 : 3
    const lv = fixedLadder(
        tierIdx,
        [
            ['not far from normal', 1],
            ['close to normal', 2],
            ['steady, and your watch says “Productive”', 4],
        ],
        {
            Fair: [ratio > 1.3 ? 'Do a bit less this week.' : 'Add a workout this week.'],
            Good: ['Keep each week close to the last.'],
            Excellent: ['Build a little for 3 weeks, then have an easy week.'],
            Keep: ['3 weeks building, 1 easy week. Repeat.'],
        },
        'This changes within a week or two.'
    )

    return area(
        {
            key: 'load',
            title: 'Training amount',
            verdict: 'none',
            value: Math.abs(pct) <= 10 ? 'Normal' : `${pct > 0 ? '+' : ''}${pct}%`,
            unit: Math.abs(pct) <= 10 ? undefined : 'vs normal',
            headline: `${Math.abs(pct) <= 10 ? 'About the same as normal' : pct > 0 ? `${pct}% more than normal` : `${-pct}% less than normal`}${status ? `. Your watch says “${status}”.` : '.'}`,
            actions,
            why,
            ...lv,
            facts: [
                { label: 'This week', value: whole(a) },
                { label: 'Normal for you', value: whole(ch) },
                ...(status ? [{ label: 'Watch says', value: status }] : []),
            ],
        },
        0.75
    )
}

function balanceArea(c: Ctx): Area {
    const why = 'You need a mix: lots of easy, some medium-hard, a little very hard.'
    const b = c.snap?.training?.balance
    if (!b || b.monthlyLoadAerobicLow == null) return noData('balance', 'Workout mix', why, 'Your watch needs a few weeks of workouts.')
    const parts = [
        { name: 'easy', v: b.monthlyLoadAerobicLow ?? 0, min: b.monthlyLoadAerobicLowTargetMin ?? 0, max: b.monthlyLoadAerobicLowTargetMax ?? 0, add: 'one long, easy workout' },
        { name: 'medium-hard', v: b.monthlyLoadAerobicHigh ?? 0, min: b.monthlyLoadAerobicHighTargetMin ?? 0, max: b.monthlyLoadAerobicHighTargetMax ?? 0, add: '3 × 8 minutes at a hard but steady pace' },
        { name: 'very hard', v: b.monthlyLoadAnaerobic ?? 0, min: b.monthlyLoadAnaerobicTargetMin ?? 0, max: b.monthlyLoadAnaerobicTargetMax ?? 0, add: '8 × 30-second sprints' },
    ]
    const isShort = (p: (typeof parts)[number]) => p.v < p.min || (p.min === 0 && p.max > 0 && p.v < p.max * 0.25)
    const short = parts.filter(isShort)
    const over = parts.filter((p) => !isShort(p) && p.max > 0 && p.v > p.max)
    const actions = [
        ...short.map((p) => `Not enough ${p.name} work. Add ${p.add} each week.`),
        ...over.map((p) => `Plenty of ${p.name} work. You could swap one for something else.`),
    ]
    if (!actions.length) actions.push('Good mix. Keep it.')

    const tierIdx = short.length >= 2 ? 0 : short.length === 1 ? 1 : over.length ? 2 : 3
    const week = [`2–3 easy workouts (${easyHr(c.zones)}), one of them long.`, 'One medium-hard workout.', 'One short sprint workout.']
    const lv = fixedLadder(
        tierIdx,
        [
            ['only one type missing', 2],
            ['nothing missing', 3],
            ['all three just right', 4],
        ],
        { Fair: week, Good: week, Excellent: [...week, 'Swap extra easy work for what’s missing.'], Keep: ['Keep the same week.'] },
        'Your watch looks at the last 4 weeks.'
    )

    return area(
        {
            key: 'balance',
            title: 'Workout mix',
            verdict: 'none',
            value: short.length ? `${short.length} missing` : over.length ? 'Uneven' : 'Balanced',
            headline: short.length ? `Not enough ${short.map((p) => p.name).join(' or ')} work.` : over.length ? 'Too much of one type.' : 'A good mix.',
            actions,
            why,
            ...lv,
            facts: parts.map((p) => ({ label: `${p.name.charAt(0).toUpperCase()}${p.name.slice(1)} (4 weeks)`, value: `${whole(p.v)} (aim ${whole(p.min)}–${whole(p.max)})` })),
        },
        0.6
    )
}

function enduranceArea(c: Ctx): Area {
    const why = 'How long you can keep going. Built by long, easy workouts.'
    const e = c.snap?.endurance
    const score = e?.overallScore ?? latest(c.days, 'endurance', c.today)?.value
    if (score == null) return noData('endurance', 'Stamina', why, 'Your watch needs a few weeks of workouts.')
    const pts = weekly(c.days, 'endurance', addDaysIso(c.today, -181), c.today, 1)
    const fourAgo = pts.length >= 5 ? pts[pts.length - 5].value : null
    const observed = fourAgo !== null ? (score - fourAgo) / 4 : 0

    const lv = ladderOf({
        value: score,
        cuts: [
            e?.classificationLowerLimitIntermediate ?? 5100,
            e?.classificationLowerLimitTrained ?? 5800,
            e?.classificationLowerLimitWellTrained ?? 6600,
        ],
        higher: true,
        rate: observed > 10 ? observed : 40,
        taper: [1, 0.85, 0.7],
        fmt: (t) => whole(t),
        steps: {
            Fair: ['One long, easy workout a week: 60 minutes.', 'At least 3 workouts a week.'],
            Good: ['Make the long one 75–90 minutes.', '4 workouts a week. Walks and bike rides count.'],
            Excellent: ['5 workouts a week.', 'Long one 90–120 minutes.'],
            Keep: ['Keep one long workout a week.'],
        },
        assumption: observed > 10 ? 'At the rate you’ve improved this month.' : 'With 3–4 workouts a week.',
    })

    return area(
        {
            key: 'endurance',
            title: 'Stamina',
            verdict: 'none',
            value: whole(score),
            headline: 'Grows with long, easy workouts.',
            trend:
                fourAgo !== null && Math.abs(score - fourAgo) >= 10
                    ? { text: score > fourAgo ? 'Up this month' : 'Down this month', good: score > fourAgo }
                    : undefined,
            actions: ['Do one long, easy workout every week (60+ minutes).', 'Walking, cycling and hiking all count.'],
            why,
            ...lv,
            facts: [{ label: 'Endurance score', value: whole(score) }],
            chart: { points: pts, format: whole, minSpan: 200, label: 'Endurance score' },
        },
        0.6
    )
}

function hillArea(c: Ctx): Area {
    const why = 'How strong you are going uphill. It also makes flat running easier.'
    const h = c.snap?.hill
    const score = h?.overallScore ?? latest(c.days, 'hillScore', c.today)?.value
    if (score == null) return noData('hills', 'Hills', why, 'Do a run with some hills.')
    const lv = ladderOf({
        value: score,
        cuts: [25, 50, 70],
        higher: true,
        rate: 2,
        taper: [1, 0.8, 0.6],
        fmt: (t) => `${t}`,
        steps: {
            Fair: ['Every 2 weeks: run up a hill hard for 1 minute, walk down. Do it 6 times.', 'Squats and lunges twice a week.'],
            Good: ['Do the hill workout every week.', 'Walk on a steep treadmill for 20–30 minutes.'],
            Excellent: ['A hilly long run every 2 weeks.', 'Step-ups with weights twice a week.'],
            Keep: ['A hill workout every 2 weeks.'],
        },
        assumption: 'A hill workout and leg exercises each week.',
    })
    return area(
        {
            key: 'hills',
            title: 'Hills',
            verdict: 'none',
            value: String(Math.round(score)),
            unit: 'of 100',
            headline: score < 25 ? 'You don’t do much hill work yet.' : 'Some hill strength there.',
            actions: ['Run up a hill hard for 1 minute, walk down. Do it 6 times.', 'Squats and lunges twice a week.'],
            why,
            ...lv,
            facts: [{ label: 'Hill score', value: `${Math.round(score)} of 100` }],
        },
        0.4
    )
}

function stressArea(c: Ctx): Area {
    const why = 'How much energy you wake up with. Sleep fills it up, stress drains it.'
    const stress = avgOver(c.days, 'stress', c.lastFull, 14)
    const bbHigh = avgOver(c.days, 'bbHigh', c.today, 14)
    if (bbHigh === null) return noData('stress', 'Energy', why, 'Wear your watch all day for a couple of weeks.')
    const actions: string[] = []
    if (bbHigh < 70) actions.push('Sleep more. That’s what fills your energy back up.')
    if (stress !== null && stress > 32) actions.push('Take two 5-minute breathing breaks a day.')
    if (!actions.length) actions.push('You’re recovering well each night.')
    const lv = ladderOf({
        value: bbHigh,
        cuts: [50, 65, 80],
        higher: true,
        rate: 3,
        fmt: (t) => `wake up at ${t}+`,
        steps: {
            Fair: ['Follow your sleep plan.'],
            Good: ['Two 5-minute breathing breaks a day.', 'A short walk after meals.'],
            Excellent: ['Get your full night’s sleep.', 'No alcohol on weeknights.'],
            Keep: ['If you wake up under 50, take it easy that day.'],
        },
        assumption: 'This follows your sleep.',
    })
    return area(
        {
            key: 'stress',
            title: 'Energy',
            verdict: 'none',
            value: String(Math.round(bbHigh)),
            unit: 'of 100 on waking',
            target: '80',
            headline: bbHigh < 65 ? 'You wake up without much energy.' : 'You wake up with good energy.',
            actions,
            why,
            ...lv,
            facts: [
                { label: 'Energy on waking (Body Battery)', value: `${Math.round(bbHigh)} of 100` },
                ...(stress !== null ? [{ label: 'Average stress', value: `${Math.round(stress)} of 100` }] : []),
            ],
            chart: {
                points: weekly(c.days, 'bbHigh', addDaysIso(c.today, -181), c.today),
                format: (v) => String(Math.round(v)),
                minSpan: 20,
                label: 'Energy on waking',
            },
        },
        0.6
    )
}

function movementArea(c: Ctx, stepGoal: number): Area {
    const why = 'Walking burns more calories than you’d think and helps you recover.'
    const steps = avgOver(c.days, 'steps', c.lastFull, 28)
    if (steps === null) return noData('movement', 'Steps', why, 'Wear your watch for a few days.')
    const gap = stepGoal - steps
    const lv = ladderOf({
        value: steps,
        cuts: [Math.round(stepGoal * 0.6), stepGoal, Math.round(stepGoal * 1.25)],
        higher: true,
        rate: 1000,
        fmt: (t) => `${whole(t)} a day`,
        steps: {
            Fair: ['A 10-minute walk after each meal.'],
            Good: ['Add a 20-minute walk every day.'],
            Excellent: ['Walk when you can: calls, stairs, park further away.'],
            Keep: ['Keep your walks.'],
        },
        assumption: 'Adding about 1,000 steps a day each week.',
    })
    return area(
        {
            key: 'movement',
            title: 'Steps',
            verdict: 'none',
            value: whole(steps),
            unit: 'a day',
            target: whole(Math.round(stepGoal * 1.25)),
            headline: gap > 0 ? `${whole(gap)} short of your goal.` : 'Above your goal.',
            actions: gap > 0 ? ['Take a 10-minute walk after each meal.'] : ['Keep it up.'],
            why,
            ...lv,
            facts: [{ label: 'Average a day (4 weeks)', value: whole(steps) }, { label: 'Your goal', value: whole(stepGoal) }],
            chart: {
                points: weekly(c.days, 'steps', addDaysIso(c.lastFull, -181), c.lastFull),
                format: whole,
                minSpan: 2000,
                label: 'Steps',
            },
        },
        0.5
    )
}

/** The fallback when there's no body fat reading: BMI, which can't tell muscle from fat. */
function bmiBodyArea(c: Ctx): Area {
    const why = 'Less body fat makes running easier and raises your fitness score.'
    const p = c.snap?.profile
    const bmi = c.snap?.fitnessAge?.components?.bmi?.value ?? (p?.weightKg && p.heightCm ? p.weightKg / (p.heightCm / 100) ** 2 : null)
    if (bmi == null) return noData('body', 'Weight', why, 'Add your weight and height in Garmin Connect.')
    const h = p?.heightCm ? p.heightCm / 100 : null
    const lv =
        h && p?.weightKg
            ? ladderOf({
                  value: bmi,
                  // Never below your lowest weight.
                  cuts: [29.9, 27, 24.9].map((b) => Math.max(b, c.lowest ? c.lowest / (h * h) : 0)) as [number, number, number],
                  higher: false,
                  rate: 0.5 / (h * h),
                  fmt: (t) => `${round(t * h * h, 1)} kg`,
                  steps: {
                      Fair: ['Lose about 0.5 kg a week by sticking to your food plan.', 'Weigh yourself once a week.'],
                      Good: ['Keep going. Lift weights twice a week.', 'Eat protein with every meal.'],
                      Excellent: ['Slow down a little for the last bit.', 'Keep walking and lifting.'],
                      Keep: ['Weigh yourself weekly.'],
                  },
                  assumption: 'Losing 0.5 kg a week.',
              })
            : null
    return area(
        {
            key: 'body',
            title: 'Weight',
            verdict: bmi < 25 ? 'good' : 'work',
            value: p?.weightKg ? `${round(p.weightKg, 1)}` : String(round(bmi, 1)),
            unit: p?.weightKg ? 'kg' : 'BMI',
            target: h ? `${round(Math.max(24.9 * h * h, c.lowest ?? 0), 1)}` : undefined,
            headline: 'Weigh in on a body fat scale for a proper target. BMI can’t tell muscle from fat.',
            actions: [
                'Weigh in on your Index scale, or add body fat to your weigh-ins.',
                ...(c.lowest === null ? ['Set the lowest weight you’d want to be, below.'] : []),
                'Stick to your food plan.',
            ],
            why,
            ...(lv ?? {}),
            facts: [
                ...(p?.weightKg ? [{ label: 'Weight', value: `${round(p.weightKg, 1)} kg` }] : []),
                { label: 'BMI', value: String(round(bmi, 1)) },
            ],
        },
        0.95
    )
}

/** Weekly averages of a reading field, for the chart. */
function weeklyReadings(rows: BodyReading[], pick: (r: BodyReading) => number | undefined): TrendPoint[] {
    const groups = new Map<string, number[]>()
    for (const r of rows) {
        const v = pick(r)
        if (v == null) continue
        const w = weekStart(r.date)
        groups.set(w, [...(groups.get(w) ?? []), v])
    }
    return [...groups.entries()]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([date, list]) => ({ date, value: mean(list)!, days: list.length }))
}

/** Plain name for a body fat level. */
function fatLevelName(pct: number, female: boolean): string {
    const [fair, good, excellent] = fatCuts(female)
    return pct <= excellent ? 'very lean' : pct <= good ? 'lean and healthy' : pct <= fair ? 'a bit above healthy' : 'above healthy'
}

/**
 * Weight, judged on body fat rather than BMI. Each level is a body fat %; the
 * weight that goes with it is what you'd weigh there with the muscle you have.
 * No target goes below your lowest weight: when a level would need you lighter
 * than that, the route holds you at that weight and builds muscle instead.
 * Falls back to BMI only when there's no body fat reading at all.
 */
function bodyArea(c: Ctx): Area {
    const why = 'Body fat is what matters, not the scale. Muscle is good weight.'
    // Scale readings win; the app's own weigh-ins are the backup.
    const fatOf = (src: BodyReading['source']) =>
        c.readings.filter((r) => r.source === src && r.bodyFat != null && r.date >= addDaysIso(c.today, -120))
    const fatRows = fatOf('scale').length ? fatOf('scale') : fatOf('app')
    if (!fatRows.length) return bmiBodyArea(c)

    const last5 = fatRows.slice(-5)
    const bf = mean(last5.map((r) => r.bodyFat!))!
    const weight =
        [...c.readings].reverse().find((r) => r.date >= addDaysIso(c.today, -60))?.weightKg ??
        c.snap?.profile?.weightKg ??
        last5[last5.length - 1].weightKg
    const lean = weight * (1 - bf / 100)
    const cuts = fatCuts(c.female)
    const floor = c.lowest !== null && c.lowest < weight + 20 ? c.lowest : null
    const h = c.snap?.profile?.heightCm ? c.snap.profile.heightCm / 100 : null

    /** How you get to a body fat %: lose fat down to a weight, then (if the floor stops you) build muscle there. */
    const planFor = (pct: number) => {
        const plain = weightAtFat(lean, pct)
        if (floor === null || plain >= floor) return { kg: plain, muscle: 0 }
        return { kg: floor, muscle: floor * (1 - pct / 100) - lean }
    }
    const weeksFor = (pct: number) => {
        const p = planFor(pct)
        return Math.max(0, weight - p.kg) / 0.5 + (p.muscle > 0 ? (p.muscle / c.musclePerMonth) * 4.35 : 0)
    }
    const label = (pct: number) => {
        const p = planFor(pct)
        return p.muscle > 0.2 ? `${pct}% at ${round(p.kg, 1)} kg, with ${round(p.muscle, 1)} kg more muscle` : `${pct}% at ${round(p.kg, 1)} kg`
    }

    // With a lowest weight that's above "very lean" for you, the levels become your own:
    // Excellent is that weight, Fair and Good are steps on the way, each with the body fat it means.
    const personal = floor !== null && weightAtFat(lean, cuts[2]) < floor
    const bfAt = (kg: number) => Math.max(3, (1 - lean / kg) * 100)
    const personalLv = personal
        ? (() => {
              const goal = floor!
              const fairKg = Math.max(weightAtFat(lean, cuts[0]), goal + 4)
              const goodKg = (fairKg + goal) / 2
              const leanAtGoal = bfAt(goal) <= cuts[1] + 0.5
              const muscleNeeded = goal * (1 - cuts[1] / 100) - lean
              return ladderOf({
                  value: weight,
                  cuts: [fairKg, goodKg, goal],
                  higher: false,
                  rate: 0.5,
                  fmt: (kg) => `${round(kg, 1)} kg · about ${round(bfAt(kg), 1)}% body fat`,
                  also: leanAtGoal
                      ? undefined
                      : {
                            Excellent: {
                                met: false,
                                weeks: Math.ceil(Math.max(0, weight - goal) / 0.5 + (muscleNeeded / c.musclePerMonth) * 4.35),
                                text: `then ${round(muscleNeeded, 1)} kg more muscle to get to ${cuts[1]}%`,
                            },
                        },
                  steps: {
                      Fair: ['Lose about 0.5 kg a week with your food plan.', 'Lift weights 2–3 times a week, so the weight comes off fat, not muscle.'],
                      Good: ['Keep losing about 0.5 kg a week.', 'Protein with every meal.'],
                      Excellent: [
                          `Slow down as you get close to ${round(goal, 1)} kg, then eat to hold it there.`,
                          'Keep lifting heavy so you keep your muscle.',
                          ...(leanAtGoal ? [] : ['Then build muscle at that weight: lift 3–4 times a week.']),
                      ],
                      Keep: [
                          `Hold ${round(goal, 1)} kg. To get leaner from here, build muscle: each 1 kg of muscle takes your body fat down about ${round(100 / goal, 1)}%.`,
                      ],
                  },
                  assumption:
                      'Losing 0.5 kg a week, all of it fat, because you keep lifting. The body fat at each weight assumes you keep the muscle you have now.',
              })
          })()
        : null

    const lv = personalLv ?? ladderOf({
        value: bf,
        cuts,
        higher: false,
        rate: 1,
        weeksTo: weeksFor,
        fmt: label,
        steps: {
            Fair: ['Lose about 0.5 kg a week with your food plan.', 'Lift weights 2–3 times a week, so the weight comes off fat, not muscle.'],
            Good:
                planFor(cuts[1]).muscle > 0.2
                    ? [`Stop losing at ${round(floor!, 1)} kg and eat to hold it there.`, 'Lift 3–4 times a week and add weight steadily to build muscle.', 'Protein with every meal.']
                    : ['Keep losing about 0.5 kg a week.', 'Protein with every meal.', 'Keep lifting heavy so you keep your muscle.'],
            Excellent:
                planFor(cuts[2]).muscle > 0.2
                    ? [`Hold at ${round(floor!, 1)} kg. Eat enough to keep your weight steady.`, 'Lift 3–4 times a week, adding weight or reps each week.', 'Protein with every meal (about 2 g per kg a day).']
                    : ['Slow down to about 0.25 kg a week for the last bit.', 'Keep lifting heavy to hold on to your muscle.'],
            Keep: ['Weigh in weekly. Act if body fat creeps up 2%.'],
        },
        assumption: `Losing 0.5 kg of fat a week while lifting, and${floor !== null ? ` once you’re at ${round(floor, 1)} kg,` : ''} building about ${c.musclePerMonth} kg of muscle a month (${c.musclePerMonth >= 0.8 ? 'new to lifting' : c.musclePerMonth >= 0.4 ? 'a few years of lifting' : 'many years of lifting'}). Scale body fat isn’t exact, but the trend is useful.`,
    })

    const good = planFor(cuts[1])
    const healthyKg = good.kg
    const bmiKg = h ? 24.9 * h * h : null
    const muscleIndex = h ? ffmi(lean, h) : null

    // The direct answer: how lean would you be at your lowest weight, with the muscle you have now?
    const atFloor = floor !== null ? (1 - lean / floor) * 100 : null
    const callout =
        atFloor !== null
            ? `At ${round(floor!, 1)} kg you’d be about ${round(Math.max(atFloor, 3), 1)}% body fat with the muscle you have now: ${fatLevelName(atFloor, c.female)}.${
                  atFloor > cuts[1] ? ` To be lean at ${round(floor!, 1)} kg, add about ${round(good.muscle, 1)} kg of muscle.` : ''
              }`
            : `With your muscle, a lean, healthy weight for you is about ${round(healthyKg, 1)} kg (${cuts[1]}% body fat).`

    const actions: string[] = []
    if (personal && weight > floor!)
        actions.push(`Lose about ${round(weight - floor!, 1)} kg, keeping your muscle. At ${round(floor!, 1)} kg you’d be about ${round(bfAt(floor!), 1)}% body fat.`)
    else if (!personal && bf > cuts[1])
        actions.push(`Lose about ${round(Math.max(0, weight - healthyKg), 1)} kg of fat, keeping your muscle. That takes you to ${round(healthyKg, 1)} kg.`)
    actions.push('Lift weights 2–3 times a week so the weight comes off fat, not muscle.')
    if (bmiKg !== null && healthyKg - bmiKg > 2) actions.push(`Ignore BMI’s ${round(bmiKg, 1)} kg. It can’t tell muscle from fat.`)
    if (floor === null) actions.push('Set the lowest weight you’d want to be, below, and targets will never go under it.')

    const allFat = c.readings.filter((r) => r.bodyFat != null && r.source === fatRows[0].source)
    const older = allFat.filter((r) => r.date <= addDaysIso(c.today, -90)).slice(-5)
    const thenFat = older.length ? mean(older.map((r) => r.bodyFat!)) : null
    const thenLean = older.length ? mean(older.map((r) => r.weightKg * (1 - r.bodyFat! / 100))) : null
    const muscle = [...fatRows].reverse().find((r) => r.muscleKg != null)?.muscleKg ?? null

    const facts: Fact[] = [
        { label: 'Weight', value: `${round(weight, 1)} kg` },
        { label: 'Body fat', value: `${round(bf, 1)}% (${round(weight - lean, 1)} kg)` },
        { label: 'Everything else (muscle, bone, water)', value: `${round(lean, 1)} kg` },
    ]
    if (muscle !== null) facts.push({ label: 'Muscle (scale)', value: `${round(muscle, 1)} kg` })
    if (muscleIndex !== null)
        facts.push({
            label: 'Muscle level (FFMI)',
            value: `${round(muscleIndex, 1)} · ${muscleIndex >= 22 ? 'a lot of muscle' : muscleIndex >= 20 ? 'more than most' : 'about average'}`,
        })
    facts.push({ label: 'Lean, healthy weight for you', value: `${round(healthyKg, 1)} kg` })
    if (floor !== null) facts.push({ label: 'Your lowest weight', value: `${round(floor, 1)} kg` })
    if (bmiKg !== null) facts.push({ label: 'BMI’s healthy weight (ignores muscle)', value: `${round(bmiKg, 1)} kg` })
    if (thenLean !== null) facts.push({ label: 'Muscle and bone vs 3 months ago', value: `${lean >= thenLean ? '+' : '−'}${Math.abs(round(lean - thenLean, 1))} kg` })
    facts.push({ label: 'Last body fat reading', value: `${shortDate(fatRows[fatRows.length - 1].date)}, from ${fatRows[0].source === 'scale' ? 'your scale' : 'your weigh-ins'}` })

    return area(
        {
            key: 'body',
            title: 'Weight',
            verdict: 'none',
            value: `${round(bf, 1)}%`,
            unit: `body fat · ${round(weight, 1)} kg`,
            target: personal ? `${round(floor!, 1)} kg` : `${cuts[1]}%`,
            headline: personal
                ? weight > floor!
                    ? `${round(weight - floor!, 1)} kg to go to your ${round(floor!, 1)} kg goal.`
                    : `At your ${round(floor!, 1)} kg goal.`
                : bf > cuts[1]
                  ? `About ${round(Math.max(0, weight - healthyKg), 1)} kg of fat to lose. Lean for you is about ${round(healthyKg, 1)} kg.`
                  : 'Lean and healthy.',
            callout,
            trend:
                thenFat !== null && Math.abs(bf - thenFat) >= 0.5
                    ? { text: `Body fat ${bf > thenFat ? 'up' : 'down'} ${Math.abs(round(bf - thenFat, 1))}% in 3 months`, good: bf < thenFat }
                    : undefined,
            actions,
            why,
            ...lv,
            facts,
            chart: {
                points: weeklyReadings(allFat.filter((r) => r.date >= addDaysIso(c.today, -364)), (r) => r.bodyFat),
                format: (v) => `${round(v, 1)}%`,
                minSpan: 3,
                label: 'Body fat',
            },
        },
        0.95
    )
}

// ─── Today ────────────────────────────────────────────────────────────────────

function todayPlan(c: Ctx, areas: Area[]): TodayPlan | null {
    const day = c.days.find((d) => d.date === c.today)
    const r = c.snap?.readiness
    const readiness = r?.calendarDate === c.today && r.score != null ? r.score : (day?.readiness ?? null)
    const hrv = day?.hrv ?? null
    const low = latest(c.days, 'hrvLow', c.today)?.value ?? null
    const rhrBase = avgOver(c.days, 'restingHr', addDaysIso(c.today, -7), 90)
    const rhr = day?.restingHr ?? null
    if (readiness === null && hrv === null && day?.sleepScore == null) return null

    const reasons: string[] = []
    if (readiness !== null) reasons.push(`Ready to train: ${readiness} of 100`)
    if (day?.sleepMin != null) reasons.push(`Slept ${hm(day.sleepMin)}`)
    if (hrv !== null && low !== null && hrv < low) reasons.push('Recovery low last night')
    if (rhr !== null && rhrBase !== null && rhr - rhrBase >= 3) reasons.push('Heart rate higher than normal')
    const recovery = r?.calendarDate === c.today ? r.recoveryTime : undefined
    if (recovery != null && recovery > 60) reasons.push(`Still recovering: ${Math.round(recovery / 60)} hours to go`)

    let score = readiness ?? 60
    if (hrv !== null && low !== null && hrv < low) score = Math.min(score, 45)
    if (rhr !== null && rhrBase !== null && rhr - rhrBase >= 5) score = Math.min(score, 40)

    const vo2Low = areas.find((a) => a.key === 'vo2max')?.tier === 'Poor' || areas.find((a) => a.key === 'vo2max')?.tier === 'Fair'
    const sprintsMissing = areas.find((a) => a.key === 'balance')?.actions.some((x) => x.includes('very hard')) ?? false
    const z = c.zones

    if (score >= 75)
        return {
            call: 'push',
            title: 'Good day for a hard workout',
            why: 'You’ve recovered well.',
            session: vo2Low
                ? `Warm up 10 minutes. Then 4 × 4 minutes hard (heart rate ${z.z4}+), 3 minutes easy in between. Cool down 10 minutes.`
                : sprintsMissing
                  ? 'Warm up 10 minutes. Then 8 × 30 seconds fast, 90 seconds walking in between. Cool down 10 minutes.'
                  : `Warm up 10 minutes. Then 20 minutes hard but steady (heart rate ${z.z4}–${z.z5 - 1}). Cool down 10 minutes.`,
            short: vo2Low ? 'Hard intervals: 4 × 4 minutes' : sprintsMissing ? 'Sprints: 8 × 30 seconds' : 'Steady hard run: 20 minutes',
            reasons,
            readiness,
        }
    if (score >= 50)
        return {
            call: 'train',
            title: 'Train, but keep it easy',
            why: 'You’re OK, but not fully fresh.',
            session: `40–60 minutes easy (heart rate ${z.z2}–${z.z3 - 1}), or a normal weights session.`,
            short: `Easy workout: 40–60 minutes`,
            reasons,
            readiness,
        }
    if (score >= 25)
        return {
            call: 'easy',
            title: 'Easy day',
            why: 'Your body is still a bit tired.',
            session: `30 minutes very easy (heart rate under ${z.z3}), a walk, or stretching.`,
            short: 'Something gentle: 30 minutes',
            reasons,
            readiness,
        }
    return {
        call: 'rest',
        title: 'Rest today',
        why: 'Your body needs to recover.',
        session: 'No workout. A gentle walk and some stretching at most.',
        short: 'Rest: a gentle walk at most',
        reasons,
        readiness,
    }
}

/** Usual bedtime and the one that gives you your full sleep need, from the last 2 weeks. */
function sleepPlanOf(c: Ctx): CoachReport['sleepPlan'] {
    const recent = between(c.days, addDaysIso(c.today, -13), c.today)
    const asleep = mean(values(recent, 'sleepMin'))
    const need = mean(values(recent, 'sleepNeedMin')) ?? 480
    const bed = mean(values(recent, 'bedtime').map(lateClock))
    if (asleep === null || bed === null) return null
    return { usual: roundTo(bed, 15), goal: roundTo(bed - Math.max(0, need - asleep), 15) }
}

export interface DailyTask {
    key: string
    icon: string
    text: string
    detail?: string
}

/** Today's to-do list: advice only, nothing is put on the planner. */
function dailyTasks(c: Ctx, areas: Area[], plan: TodayPlan | null, stepGoal: number): DailyTask[] {
    const by = Object.fromEntries(areas.map((a) => [a.key, a])) as Record<AreaKey, Area>
    const tasks: DailyTask[] = []
    const recent = between(c.days, addDaysIso(c.today, -13), c.today)
    const asleep = mean(values(recent, 'sleepMin'))
    const need = mean(values(recent, 'sleepNeedMin')) ?? 480
    const beds = values(recent, 'bedtime').map(lateClock)
    const bed = mean(beds)
    if (asleep !== null && bed !== null) {
        const goal = roundTo(bed - (need - asleep), 15)
        // One small step at a time: 15 minutes earlier than usual, never past the goal.
        const tonight = need - asleep > 15 ? Math.max(goal, roundTo(bed - 15, 15)) : roundTo(bed, 15)
        tasks.push({
            key: 'sleep',
            icon: 'fa-solid fa-moon',
            text: `Be asleep by ${clock(tonight)}`,
            detail: tonight > goal ? `15 minutes earlier than usual. Your goal is ${clock(goal)}.` : `That gives you the ${hm(need)} you need.`,
        })
    }
    if (plan) tasks.push({ key: 'train', icon: 'fa-solid fa-person-running', text: plan.short, detail: plan.call === 'rest' ? plan.why : plan.session })
    tasks.push({ key: 'steps', icon: 'fa-solid fa-shoe-prints', text: `Walk ${whole(stepGoal)} steps`, detail: 'A 10-minute walk after each meal gets you most of the way.' })
    const tired = plan?.call === 'rest' || plan?.call === 'easy'
    if (tired || by.recovery?.tier === 'Poor') tasks.push({ key: 'alcohol', icon: 'fa-solid fa-wine-glass-empty', text: 'No alcohol tonight', detail: 'It’s the quickest way to sleep and recover better.' })
    if (by.body?.tier && by.body.tier !== 'Excellent') tasks.push({ key: 'food', icon: 'fa-solid fa-utensils', text: 'Stick to your food plan', detail: 'Protein with every meal.' })
    if (by.sleep?.tier === 'Poor' || by.sleep?.tier === 'Fair') tasks.push({ key: 'coffee', icon: 'fa-solid fa-mug-hot', text: 'No coffee after 2pm', detail: 'Caffeine stays in your body for hours.' })
    if (by.stress?.tier === 'Poor' || by.stress?.tier === 'Fair') tasks.push({ key: 'breathe', icon: 'fa-solid fa-wind', text: 'Two 5-minute breathing breaks', detail: 'Use the Breathwork app on your watch.' })
    // Five at most: a short list gets done.
    return tasks.slice(0, 5)
}

// ─── Report ───────────────────────────────────────────────────────────────────

export const AREA_ORDER: AreaKey[] = [
    'sleep',
    'recovery',
    'vo2max',
    'intensity',
    'easyPace',
    'load',
    'balance',
    'endurance',
    'restingHr',
    'body',
    'stress',
    'movement',
    'hills',
]

export function buildCoachReport(
    days: WatchDay[],
    snap: CoachSnapshot | null,
    today: string,
    opts: {
        stepGoal?: number
        weighIns?: { date: string; weight: number; bodyFat?: number }[]
        /** The least you'd want to weigh, kg. */
        lowestWeight?: number
        trainingAge?: keyof typeof MUSCLE_PER_MONTH
    } = {}
): CoachReport {
    const sorted = [...days].sort((a, b) => (a.date < b.date ? -1 : 1))
    const age = ageOf(snap, today)
    const c: Ctx = {
        days: sorted,
        snap,
        today,
        lastFull: addDaysIso(today, -1),
        zones: zonesFrom(snap, age),
        age,
        female: snap?.profile?.gender === 'FEMALE',
        runs: (snap?.activities ?? []).filter(isRun),
        readings: [
            ...(snap?.body ?? []).map((b) => ({ ...b, source: 'scale' as const })),
            ...(opts.weighIns ?? []).map((w) => ({ date: w.date, weightKg: w.weight, bodyFat: w.bodyFat, source: 'app' as const })),
        ].sort((a, b) => (a.date < b.date ? -1 : 1)),
        lowest: opts.lowestWeight ?? null,
        musclePerMonth: MUSCLE_PER_MONTH[opts.trainingAge ?? 'intermediate'],
    }
    const stepGoal = opts.stepGoal ?? 10_000
    const built: Record<AreaKey, Area> = {
        sleep: sleepArea(c),
        recovery: recoveryArea(c),
        restingHr: restingHrArea(c),
        vo2max: vo2Area(c),
        intensity: intensityArea(c),
        easyPace: easyPaceArea(c),
        load: loadArea(c),
        balance: balanceArea(c),
        endurance: enduranceArea(c),
        hills: hillArea(c),
        stress: stressArea(c),
        movement: movementArea(c, stepGoal),
        body: bodyArea(c),
    }
    const areas = AREA_ORDER.map((k) => built[k])
    const priorities = areas
        .filter((a) => a.verdict === 'work' || a.verdict === 'ok')
        .sort((a, b) => b.urgency - a.urgency)
        .slice(0, 3)
    const fa = snap?.fitnessAge
    const plan = todayPlan(c, areas)
    return {
        today: plan,
        tasks: days.length ? dailyTasks(c, areas, plan, stepGoal) : [],
        sleepPlan: sleepPlanOf(c),
        stepGoal,
        areas,
        priorities,
        fitnessAge:
            fa?.fitnessAge != null
                ? { now: round(fa.fitnessAge, 1), achievable: fa.achievableFitnessAge != null ? round(fa.achievableFitnessAge, 1) : null, real: age }
                : null,
    }
}

// ─── Overall report ───────────────────────────────────────────────────────────

export type Consistency = 'full' | 'half'

export interface ReportRow {
    key: AreaKey
    title: string
    tier: Tier
    value: string
    unit?: string
    /** Weeks to each level not yet reached, by consistency; 0 = there. */
    to: Record<Stage, Record<Consistency, number | null>>
}

export interface Checkpoint {
    weeks: number
    label: string
    level: Tier
    /** 0–100. */
    score: number
    /** Areas that move up a level by this point (since the previous one). */
    gains: string[]
}

export interface OverallReport {
    level: Tier
    score: number
    counts: Record<Tier, number>
    headline: string
    strengths: string[]
    weakest: string[]
    rows: ReportRow[]
    /** Where everything stands at each checkpoint, by consistency. */
    projection: Record<Consistency, Checkpoint[]>
    /** Weeks until the overall level is Good / Excellent, by consistency. */
    overall: Record<'Good' | 'Excellent', Record<Consistency, number | null>>
    fitnessAge: CoachReport['fitnessAge']
    assumptions: { title: string; text: string }[]
}

const CHECKPOINTS = [
    { weeks: 0, label: 'Now' },
    { weeks: 4, label: '1 month' },
    { weeks: 13, label: '3 months' },
    { weeks: 26, label: '6 months' },
    { weeks: 52, label: '12 months' },
]

/** Overall level from the average level: Poor 0 … Excellent 3. */
function overallTier(avg: number): Tier {
    return avg >= 2.5 ? 'Excellent' : avg >= 1.75 ? 'Good' : avg >= 0.9 ? 'Fair' : 'Poor'
}

/** An area's level after `weeks` of the plan. */
function tierAt(a: Area, weeks: number, by: Consistency): number {
    let idx = TIERS.indexOf(a.tier!)
    for (const r of a.ladder) {
        const w = by === 'full' ? r.weeks : r.weeksHalf
        if (w !== null && w <= weeks) idx = Math.max(idx, TIERS.indexOf(r.tier))
    }
    return idx
}

export function buildOverallReport(report: CoachReport): OverallReport | null {
    const rated = report.areas.filter((a) => a.tier !== null)
    if (!rated.length) return null
    const avgAt = (weeks: number, by: Consistency) => mean(rated.map((a) => tierAt(a, weeks, by)))!
    const now = avgAt(0, 'full')
    const counts = { Poor: 0, Fair: 0, Good: 0, Excellent: 0 } as Record<Tier, number>
    for (const a of rated) counts[a.tier!]++

    const firstWeek = (target: number, by: Consistency): number | null => {
        for (let w = 0; w <= 260; w++) if (avgAt(w, by) >= target) return w
        return null
    }

    const projection = {} as Record<Consistency, Checkpoint[]>
    for (const by of ['full', 'half'] as const) {
        projection[by] = CHECKPOINTS.map((cp, i) => {
            const prev = i === 0 ? null : CHECKPOINTS[i - 1].weeks
            const gains =
                prev === null
                    ? []
                    : rated
                          .filter((a) => tierAt(a, cp.weeks, by) > tierAt(a, prev, by))
                          .map((a) => `${a.title} → ${TIERS[tierAt(a, cp.weeks, by)]}`)
            const avg = avgAt(cp.weeks, by)
            return { ...cp, level: overallTier(avg), score: Math.round((avg / 3) * 100), gains }
        })
    }

    const level = overallTier(now)
    const byTier = (t: Tier) => rated.filter((a) => a.tier === t).map((a) => a.title)
    const weakest = byTier('Poor')
    const strengths = [...byTier('Excellent'), ...byTier('Good')]
    const goodIn = firstWeek(1.75, 'full')
    const good = counts.Excellent + counts.Good
    const headline =
        `You’re at ${level} overall. ${good} of ${rated.length} areas are good` +
        (weakest.length ? `, ${weakest.length} need work.` : '.')

    return {
        level,
        score: Math.round((now / 3) * 100),
        counts,
        headline,
        strengths,
        weakest,
        rows: rated.map((a) => {
            const to = {} as ReportRow['to']
            for (const stage of STAGES) {
                const r = a.ladder.find((x) => x.tier === stage)
                to[stage] = { full: r ? r.weeks : null, half: r ? r.weeksHalf : null }
            }
            return { key: a.key, title: a.title, tier: a.tier!, value: a.value, unit: a.unit, to }
        }),
        projection,
        overall: {
            Good: { full: goodIn, half: firstWeek(1.75, 'half') },
            Excellent: { full: firstWeek(2.5, 'full'), half: firstWeek(2.5, 'half') },
        },
        fitnessAge: report.fitnessAge,
        assumptions: rated.filter((a) => a.assumption).map((a) => ({ title: a.title, text: a.assumption! })),
    }
}
