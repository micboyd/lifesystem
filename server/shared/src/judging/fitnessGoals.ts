import { exerciseKey } from './exerciseProgress'
import { estimatedMax, MAX_USABLE_REPS } from './strengthTrend'
import { isMainWork } from './phases'
import { addDays, addMonths, formatDateShort, parseDateKey } from './dates'
import type { CoachGoalStage, ConditioningLog, FitnessGoal, FitnessGoalScope, WeightLog, WorkoutLog } from './types'

/**
 * Fitness goals, judged from what's already logged.
 *
 * A goal is a target and a way of reading it: a lift reads the workout logs,
 * a run reads the Garmin runs, a frequency goal counts sessions per week. Every
 * kind ends in the same answer — how far along it is, what the best effort so
 * far was, and whether it's been hit — so the page can treat them all alike.
 *
 * Only records on or after the goal's start date count. Nothing here writes:
 * the page stamps `achievedAt` the first time a goal comes back hit, and from
 * then on the goal stays hit whatever happens later.
 */

/** A run, light: totals and the time/distance series sampled together. */
export interface GoalRun {
    date: string
    typeKey: string
    distanceM: number | null
    durationS: number | null
    movingS: number | null
    t?: (number | null)[]
    d?: (number | null)[]
    /** The conditioning log a watch run is linked to, if any. */
    log?: string | null
}

export type Sport = 'run' | 'ride' | 'other'

/** What a Garmin type ("treadmill_running") or a session's name says it was. */
export function sportOf(text: string): Sport {
    if (/cycl|\bbik(e|ing)\b|_biking|\brid(e|ing)\b|peloton|spin/i.test(text)) return 'ride'
    if (/run|jog|treadmill|parkrun/i.test(text)) return 'run'
    return 'other'
}

/**
 * Every run: the watch's, plus conditioning logs with a distance (typed in,
 * or from Claude). A log linked to a watch run is that run, so it counts once,
 * and the watch's copy (with its pace series) is the one kept.
 */
export function allRuns(data: Pick<GoalData, 'runs' | 'conditioning'>): GoalRun[] {
    const linked = new Set(data.runs.flatMap((r) => (r.log ? [r.log] : [])))
    const logged: GoalRun[] = (data.conditioning ?? [])
        .filter((l) => (l.distanceKm ?? 0) > 0 && !l.garminActivity && !linked.has(String(l._id)))
        .map((l) => {
            const secs = l.durationSec ?? (l.duration ? l.duration * 60 : null)
            return { date: l.date, typeKey: sportOf(l.name) === 'ride' ? 'cycling' : 'running', distanceM: l.distanceKm! * 1000, durationS: secs, movingS: null, log: String(l._id) }
        })
    return [...data.runs, ...logged].sort((a, b) => a.date.localeCompare(b.date))
}

export interface GoalData {
    workouts: WorkoutLog[]
    conditioning: ConditioningLog[]
    /** Conditioning session id → its category (ConditioningGroup id). */
    sessionGroup: Record<string, string | null | undefined>
    runs: GoalRun[]
    /** Resting heart rate by day, from the watch. */
    restingHr: { date: string; bpm: number }[]
    /** Weigh-ins, for body goals. */
    body?: BodyReading[]
    /**
     * Reads a Coach goal against today's Garmin Coach report. The page passes
     * one (lib/coachGoals.ts); the server has no Coach report, so a Coach goal
     * read without it comes back with nothing to judge.
     */
    readCoach?: (goal: FitnessGoal, today: string) => CoachReading
}

export type StageState = 'done' | 'behind' | 'next' | 'later'

/** One Coach level on the way to a Coach goal, with where it stands. */
export interface StageView extends CoachGoalStage {
    state: StageState
}

export interface CoachReading {
    pct: number
    best: string | null
    note: string
    hitOn: string | null
    hitNote: string | null
    stages: StageView[]
}

/** A weigh-in as a body goal reads it. */
export type BodyReading = Pick<WeightLog, 'date' | 'weight' | 'bodyFat' | 'bodyFatMethod'>

export type GoalStatus = 'hit' | 'close' | 'going' | 'none' | 'missed'

export interface GoalProgress {
    status: GoalStatus
    /** 0–100. */
    pct: number
    /** The best so far, in words: "97.5 kg × 5", "5 km in 26:40". Null with nothing logged. */
    best: string | null
    /** What the goal asks for, in words. */
    target: string
    /** One plain sentence on what's left. */
    note: string
    /** The day it was first met, from the logs. Null when it hasn't been. */
    hitOn: string | null
    /** What met it, in words. */
    hitNote: string | null
    /** The day the logs themselves show it met — null for a goal only marked hit by hand. */
    logHitOn: string | null
    /** Recent efforts, newest first, to show under the goal. */
    recent: { date: string; label: string }[]
    /** Days to the deadline; negative once it's passed. Null without one. */
    daysLeft: number | null
    /** Days until a goal set for later starts counting. Null once it has started. */
    startsIn: number | null
    /** Where the numbers come from. */
    source: string
    /** Coach goals: each level on the way, with whether it's done, next or behind. */
    stages?: StageView[]
}

/** At or above this share of the way, a goal is "close". */
export const CLOSE_PCT = 90

// ─── Formatting ──────────────────────────────────────────────────────────────

/** 97.5, 100 — no trailing zero. */
export function kgText(n: number): string {
    return `${Math.round(n * 10) / 10} kg`
}

/** 26:40, 1:02:05. */
/** "25", "25:30", "1:05:00" → minutes. Null when it doesn't read. */
export function parseTime(raw: string): number | null {
    const parts = raw
        .trim()
        .split(':')
        .map((p) => p.trim())
    if (!parts[0] || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null
    const n = parts.map(Number)
    if (n.length === 1) return n[0]
    if (n.length === 2) return n[0] + n[1] / 60
    if (n.length === 3) return n[0] * 60 + n[1] + n[2] / 60
    return null
}

export function clock(seconds: number): string {
    const s = Math.round(seconds)
    const h = Math.floor(s / 3600)
    const m = Math.floor((s % 3600) / 60)
    const sec = String(s % 60).padStart(2, '0')
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

function km(n: number): string {
    return `${Math.round(n * 100) / 100} km`
}

function plural(n: number, word: string): string {
    return `${n} ${word}${n === 1 ? '' : 's'}`
}

function scopeWord(scope: FitnessGoalScope | undefined, groupName?: string): string {
    if (scope === 'strength') return 'strength session'
    if (scope === 'conditioning') return 'conditioning session'
    if (scope === 'group') return `${groupName ?? 'category'} session`
    return 'session'
}

/** The goal in words, used as its name when it hasn't been given one. */
export function goalTitle(goal: FitnessGoal, groupName?: string): string {
    if (goal.name?.trim()) return goal.name.trim()
    return targetText(goal, groupName)
}

export function targetText(goal: FitnessGoal, groupName?: string): string {
    switch (goal.kind) {
        case 'lift':
            return `${goal.exercise} ${kgText(goal.weightKg ?? 0)} × ${goal.reps ?? 1}`
        case 'reps':
            return `${plural(goal.reps ?? 0, 'rep')} of ${goal.exercise}`
        case 'run':
            return goal.timeMin
                ? `Run ${km(goal.distanceKm ?? 0)} in ${clock(goal.timeMin * 60)}`
                : `Run ${km(goal.distanceKm ?? 0)}`
        case 'frequency':
            return `${plural(goal.perWeek ?? 0, scopeWord(goal.scope, groupName))} a week for ${plural(goal.weeks ?? 0, 'week')}`
        case 'total': {
            const amount = goal.amount ?? 0
            if (goal.metric === 'runKm') return `Run ${km(amount)} in total`
            if (goal.metric === 'minutes')
                return `${amount} minutes of ${scopeWord(goal.scope, groupName).replace(' session', '')} training`
            return `${plural(amount, scopeWord(goal.scope, groupName))}`
        }
        case 'restingHr':
            return `Resting heart rate ${goal.bpm} bpm`
        case 'coach':
            return `${goal.areaTitle ?? goal.area}: ${goal.tier}${goal.targetText ? ` (${goal.targetText})` : ''}`
        case 'body': {
            const parts = [
                goal.targetWeightKg ? kgText(goal.targetWeightKg) : null,
                goal.targetBodyFatPct ? `${goal.targetBodyFatPct}% body fat${goal.needsScan ? ' on a scan' : ''}` : null,
            ].filter(Boolean)
            return `Reach ${parts.join(' and ') || 'a body target'}`
        }
    }
}

// ─── Dates ───────────────────────────────────────────────────────────────────

function dayNumber(date: string): number {
    const { year, month, day } = parseDateKey(date)
    return Math.round(Date.UTC(year, month, day) / 86_400_000)
}

/** Monday of the week holding `date`. */
export function mondayOf(date: string): string {
    const { year, month, day } = parseDateKey(date)
    const dow = new Date(Date.UTC(year, month, day)).getUTCDay()
    return addDays(date, -((dow + 6) % 7))
}

// ─── Time frames ─────────────────────────────────────────────────────────────

/** A goal's window: a week (Mon–Sun), a calendar month, a calendar year, or any two dates. */
export type GoalPeriod = 'week' | 'month' | 'year' | 'custom'

/** Where a week/month/year holding `date` starts. */
export function periodStart(period: Exclude<GoalPeriod, 'custom'>, date: string): string {
    if (period === 'week') return mondayOf(date)
    if (period === 'month') return `${date.slice(0, 7)}-01`
    return `${date.slice(0, 4)}-01-01`
}

/** The last day of a week/month/year that starts on `start`. */
export function periodEnd(period: Exclude<GoalPeriod, 'custom'>, start: string): string {
    if (period === 'week') return addDays(start, 6)
    if (period === 'month') return addDays(addMonths(start, 1), -1)
    return addDays(addMonths(start, 12), -1)
}

/** Which time frame a start and deadline make: "custom" when they don't span exactly a week, month or year. */
export function periodOf(start: string, deadline: string | null | undefined): GoalPeriod {
    if (!deadline) return 'custom'
    for (const p of ['week', 'month', 'year'] as const) {
        if (periodEnd(p, start) === deadline) return p
    }
    return 'custom'
}

// ─── The kinds ───────────────────────────────────────────────────────────────

/** What every kind works out; the status is settled afterwards, the same for all. */
interface Reading {
    pct: number
    best: string | null
    note: string
    hitOn: string | null
    hitNote: string | null
    recent: { date: string; label: string }[]
    source: string
    stages?: StageView[]
}

/** Every set of one exercise on or after `from`, oldest first. */
export function setsOf(workouts: WorkoutLog[], exercise: string, from: string) {
    const key = exerciseKey(exercise)
    const out: { date: string; weight: number; reps: number }[] = []
    for (const log of workouts) {
        if (log.date < from) continue
        for (const line of (log.exercises ?? []).filter(isMainWork)) {
            if (exerciseKey(line.name) !== key) continue
            for (const set of line.loggedSets ?? []) {
                if (!set.reps || set.reps <= 0) continue
                out.push({ date: log.date, weight: set.weight ?? 0, reps: set.reps })
            }
        }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date))
}

/** Each day's top entry by a score, newest first, at most five. */
function recentBest<T extends { date: string }>(
    items: T[],
    score: (x: T) => number,
    label: (x: T) => string
) {
    const byDay = new Map<string, T>()
    for (const x of items) {
        const held = byDay.get(x.date)
        if (!held || score(x) > score(held)) byDay.set(x.date, x)
    }
    return [...byDay.values()]
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 5)
        .map((x) => ({ date: x.date, label: label(x) }))
}

export function e1rm(weight: number, reps: number): number {
    return estimatedMax(weight, Math.min(reps, MAX_USABLE_REPS)) ?? 0
}

function readLift(goal: FitnessGoal, data: GoalData): Reading {
    const W = goal.weightKg ?? 0
    const R = goal.reps ?? 1
    const sets = setsOf(data.workouts, goal.exercise ?? '', goal.startDate).filter(
        (s) => s.weight > 0
    )
    const source = 'Workout logs'
    const setText = (s: { weight: number; reps: number }) => `${kgText(s.weight)} × ${s.reps}`
    if (!sets.length)
        return {
            pct: 0,
            best: null,
            note: `No sets of ${goal.exercise} logged yet.`,
            hitOn: null,
            hitNote: null,
            recent: [],
            source,
        }

    const hit = sets.find((s) => s.weight >= W && s.reps >= R) ?? null
    const target = e1rm(W, R)
    const bestE1 = Math.max(...sets.map((s) => e1rm(s.weight, s.reps)))
    const atReps = sets.filter((s) => s.reps >= R)
    const heaviestAtReps = atReps.length
        ? atReps.reduce((a, b) => (b.weight > a.weight ? b : a))
        : null
    const bestSet = sets.reduce((a, b) => (e1rm(b.weight, b.reps) > e1rm(a.weight, a.reps) ? b : a))

    let note: string
    if (hit) note = `Done — ${setText(hit)}.`
    else if (heaviestAtReps)
        note = `${kgText(W - heaviestAtReps.weight)} to go at ${plural(R, 'rep')} (best ${setText(heaviestAtReps)}).`
    else
        note = `Not done ${plural(R, 'rep')} yet; best set ${setText(bestSet)} ≈ ${kgText(Math.round(bestE1))} max, ${kgText(Math.round(target))} needed.`

    return {
        pct: hit ? 100 : Math.min(99, (bestE1 / target) * 100),
        best: setText(heaviestAtReps ?? bestSet),
        note,
        hitOn: hit?.date ?? null,
        hitNote: hit ? setText(hit) : null,
        recent: recentBest(sets, (s) => e1rm(s.weight, s.reps), setText),
        source,
    }
}

function readReps(goal: FitnessGoal, data: GoalData): Reading {
    const R = goal.reps ?? 1
    const sets = setsOf(data.workouts, goal.exercise ?? '', goal.startDate)
    const source = 'Workout logs'
    const setText = (s: { weight: number; reps: number }) =>
        s.weight > 0 ? `${plural(s.reps, 'rep')} at ${kgText(s.weight)}` : plural(s.reps, 'rep')
    if (!sets.length)
        return {
            pct: 0,
            best: null,
            note: `No sets of ${goal.exercise} logged yet.`,
            hitOn: null,
            hitNote: null,
            recent: [],
            source,
        }
    const hit = sets.find((s) => s.reps >= R) ?? null
    const best = sets.reduce((a, b) => (b.reps > a.reps ? b : a))
    return {
        pct: Math.min(100, (best.reps / R) * 100),
        best: plural(best.reps, 'rep'),
        note: hit
            ? `Done — ${setText(hit)}.`
            : `${plural(R - best.reps, 'more rep')} than your best set of ${best.reps}.`,
        hitOn: hit?.date ?? null,
        hitNote: hit ? setText(hit) : null,
        recent: recentBest(sets, (s) => s.reps, setText),
        source,
    }
}

/** Garmin's running types: running, treadmill_running, trail_running… */
export function isRun(run: GoalRun): boolean {
    return /run/i.test(run.typeKey)
}

/** GPS distance wobbles a little: a run this close to the distance counts as it. */
export const DISTANCE_SLACK = 0.98

/**
 * The fastest time a run covered `metres` in, in seconds, or null when it was
 * never that long. Uses the distance/time series when it has one, so the best
 * 5 km inside a 10 km run counts; otherwise the run's average pace.
 */
export function fastestStretch(run: GoalRun, metres: number): number | null {
    const total = run.distanceM ?? 0
    if (total < metres * DISTANCE_SLACK) return null
    const t = run.t ?? []
    const d = run.d ?? []
    const pts: { t: number; d: number }[] = []
    for (let i = 0; i < Math.min(t.length, d.length); i++) {
        const ti = t[i]
        const di = d[i]
        if (ti !== null && di !== null && Number.isFinite(ti) && Number.isFinite(di))
            pts.push({ t: ti, d: di })
    }
    let best: number | null = null
    if (pts.length > 1 && pts[pts.length - 1].d - pts[0].d >= metres) {
        let i = 0
        for (let j = 1; j < pts.length; j++) {
            // Move the start up as far as it can go while still covering the distance.
            while (i + 1 < j && pts[j].d - pts[i + 1].d >= metres) i++
            const span = pts[j].d - pts[i].d
            if (span < metres) continue
            // Scale back to exactly the distance at this stretch's own pace.
            const secs = ((pts[j].t - pts[i].t) * metres) / span
            if (secs > 0 && (best === null || secs < best)) best = secs
        }
    }
    if (best !== null) return best
    const secs = run.movingS ?? run.durationS
    return secs && total > 0 ? (secs * metres) / Math.max(total, metres) : null
}

function readRun(goal: FitnessGoal, data: GoalData): Reading {
    const metres = (goal.distanceKm ?? 0) * 1000
    const runs = allRuns(data).filter((r) => isRun(r) && r.date >= goal.startDate)
    const source = 'Runs from your watch and logs'
    if (!runs.length)
        return {
            pct: 0,
            best: null,
            note: 'No runs yet.',
            hitOn: null,
            hitNote: null,
            recent: [],
            source,
        }
    const longest = runs.reduce((a, b) => ((b.distanceM ?? 0) > (a.distanceM ?? 0) ? b : a))
    const longestKm = (longest.distanceM ?? 0) / 1000
    const distLabel = (r: GoalRun) => km((r.distanceM ?? 0) / 1000)

    // A race goal: only a run on the day can complete it; earlier runs still show the build-up.
    const counts = (date: string) => !goal.onDate || date === goal.onDate
    if (!goal.timeMin) {
        const hit = runs.find((r) => counts(r.date) && (r.distanceM ?? 0) >= metres * DISTANCE_SLACK) ?? null
        return {
            pct: Math.min(100, ((longest.distanceM ?? 0) / metres) * 100),
            best: km(longestKm),
            note: hit
                ? `Done — ${distLabel(hit)}.`
                : `${km(goal.distanceKm! - longestKm)} longer than your longest run.`,
            hitOn: hit?.date ?? null,
            hitNote: hit ? distLabel(hit) : null,
            recent: recentBest(runs, (r) => r.distanceM ?? 0, distLabel),
            source,
        }
    }

    const targetS = goal.timeMin * 60
    const timed = runs
        .map((r) => ({ date: r.date, secs: fastestStretch(r, metres) }))
        .filter((x): x is { date: string; secs: number } => x.secs !== null)
    const label = (x: { secs: number }) => `${km(goal.distanceKm!)} in ${clock(x.secs)}`
    if (!timed.length)
        return {
            // Not yet run the distance: how far the longest run got, held short of "close".
            pct: Math.min(80, ((longest.distanceM ?? 0) / metres) * 80),
            best: null,
            note: `No ${km(goal.distanceKm!)} run yet — longest so far ${km(longestKm)}.`,
            hitOn: null,
            hitNote: null,
            recent: recentBest(runs, (r) => r.distanceM ?? 0, distLabel),
            source,
        }
    const hit = timed.find((x) => counts(x.date) && x.secs <= targetS) ?? null
    const fastest = timed.reduce((a, b) => (b.secs < a.secs ? b : a))
    return {
        pct: Math.min(100, (targetS / fastest.secs) * 100),
        best: label(fastest),
        note: hit
            ? `Done — ${label(hit)}.`
            : `${clock(fastest.secs - targetS)} to take off your best (${clock(fastest.secs)}).`,
        hitOn: hit?.date ?? null,
        hitNote: hit ? label(hit) : null,
        recent: recentBest(timed, (x) => -x.secs, label),
        source,
    }
}

/** Sessions that count for a scope, one date each, on or after `from`. */
function sessionsIn(
    data: GoalData,
    scope: FitnessGoalScope | undefined,
    group: string | null | undefined,
    from: string
) {
    const out: { date: string; minutes: number }[] = []
    if (!scope || scope === 'any' || scope === 'strength')
        for (const w of data.workouts)
            if (w.date >= from) out.push({ date: w.date, minutes: w.durationMin ?? 0 })
    if (!scope || scope === 'any' || scope === 'conditioning' || scope === 'group')
        for (const c of data.conditioning) {
            if (c.date < from) continue
            if (scope === 'group' && (!c.session || data.sessionGroup[c.session] !== group))
                continue
            out.push({ date: c.date, minutes: c.duration ?? 0 })
        }
    return out.sort((a, b) => a.date.localeCompare(b.date))
}

function readFrequency(
    goal: FitnessGoal,
    data: GoalData,
    today: string,
    groupName?: string
): Reading {
    const perWeek = goal.perWeek ?? 1
    const W = goal.weeks ?? 1
    const sessions = sessionsIn(data, goal.scope, goal.group, goal.startDate).filter(
        (s) => s.date <= today
    )
    const thisMonday = mondayOf(today)
    const weeks: { monday: string; count: number; doneOn: string | null }[] = []
    for (let m = mondayOf(goal.startDate); m <= thisMonday; m = addDays(m, 7)) {
        const inWeek = sessions.filter((s) => s.date >= m && s.date < addDays(m, 7))
        weeks.push({ monday: m, count: inWeek.length, doneOn: inWeek[perWeek - 1]?.date ?? null })
    }

    let run = 0
    let hitOn: string | null = null
    for (const w of weeks) {
        if (w.count >= perWeek) {
            run++
            if (run >= W && !hitOn) hitOn = w.doneOn
        } else if (w.monday !== thisMonday) run = 0
    }
    // The streak standing now: this week only adds once it's met, and never breaks it.
    const current = weeks.length ? weeks[weeks.length - 1] : { count: 0 }
    const streak = run
    const word = scopeWord(goal.scope, groupName)
    return {
        pct: hitOn ? 100 : Math.min(99, (streak / W) * 100),
        best: `${plural(streak, 'week')} in a row`,
        note: hitOn
            ? `Done — ${plural(W, 'week')} in a row.`
            : `${streak} of ${W} weeks in a row · ${current.count} of ${perWeek} this week.`,
        hitOn,
        hitNote: hitOn ? `${plural(W, 'week')} of ${plural(perWeek, word)}` : null,
        recent: weeks
            .slice(-5)
            .reverse()
            .map((w) => ({
                date: w.monday,
                label: `${w.count} of ${perWeek}${w.count >= perWeek ? ' ✓' : ''}`,
            })),
        source: 'Workout and conditioning logs',
    }
}

function readTotal(goal: FitnessGoal, data: GoalData, today: string): Reading {
    const amount = goal.amount ?? 1
    const end = goal.deadline && goal.deadline < today ? goal.deadline : today
    let items: { date: string; value: number }[]
    let unit: (n: number) => string
    let source: string
    if (goal.metric === 'runKm') {
        items = allRuns(data)
            .filter((r) => isRun(r) && r.date >= goal.startDate && r.date <= end)
            .map((r) => ({ date: r.date, value: (r.distanceM ?? 0) / 1000 }))
        unit = (n) => km(n)
        source = 'Runs from your watch and logs'
    } else {
        const sessions = sessionsIn(data, goal.scope, goal.group, goal.startDate).filter(
            (s) => s.date <= end
        )
        items = sessions.map((s) => ({
            date: s.date,
            value: goal.metric === 'minutes' ? s.minutes : 1,
        }))
        unit =
            goal.metric === 'minutes'
                ? (n) => `${Math.round(n)} min`
                : (n) => plural(Math.round(n), 'session')
        source = 'Workout and conditioning logs'
    }
    items.sort((a, b) => a.date.localeCompare(b.date))

    let sum = 0
    let hitOn: string | null = null
    for (const x of items) {
        sum += x.value
        if (!hitOn && sum >= amount) hitOn = x.date
    }

    let note = hitOn ? `Done — ${unit(sum)}.` : `${unit(amount - sum)} to go.`
    if (!hitOn && goal.deadline && goal.deadline >= today) {
        const span = Math.max(1, dayNumber(goal.deadline) - dayNumber(goal.startDate) + 1)
        const gone = Math.min(span, dayNumber(today) - dayNumber(goal.startDate) + 1)
        const due = (amount * gone) / span
        const gap = sum - due
        note +=
            Math.abs(gap) < amount * 0.03
                ? ' Right on pace.'
                : gap > 0
                  ? ` ${unit(gap)} ahead of pace.`
                  : ` ${unit(-gap)} behind pace.`
    }
    const byDay = new Map<string, number>()
    for (const x of items) byDay.set(x.date, (byDay.get(x.date) ?? 0) + x.value)
    return {
        pct: Math.min(100, (sum / amount) * 100),
        best: unit(sum),
        note,
        hitOn,
        hitNote: hitOn ? unit(amount) : null,
        recent: [...byDay.entries()]
            .sort((a, b) => b[0].localeCompare(a[0]))
            .slice(0, 5)
            .map(([date, v]) => ({ date, label: `+${unit(v)}` })),
        source,
    }
}

/** The 7-day average needs this many days with a reading in it. */
const HR_MIN_DAYS = 4

function readRestingHr(goal: FitnessGoal, data: GoalData): Reading {
    const target = goal.bpm ?? 60
    const days = data.restingHr
        .filter((d) => d.date >= addDays(goal.startDate, -6))
        .sort((a, b) => a.date.localeCompare(b.date))
    const source = 'Watch resting heart rate'
    const avgs: { date: string; bpm: number }[] = []
    for (const d of days) {
        if (d.date < goal.startDate) continue
        const week = days.filter((x) => x.date > addDays(d.date, -7) && x.date <= d.date)
        if (week.length < HR_MIN_DAYS) continue
        avgs.push({ date: d.date, bpm: week.reduce((s, x) => s + x.bpm, 0) / week.length })
    }
    if (!avgs.length)
        return {
            pct: 0,
            best: null,
            note: 'Needs a few days of resting heart rate from your watch.',
            hitOn: null,
            hitNote: null,
            recent: [],
            source,
        }
    const hit = avgs.find((a) => a.bpm <= target + 0.5) ?? null
    const latest = avgs[avgs.length - 1]
    const bpm = (n: number) => `${Math.round(n)} bpm`
    return {
        pct: Math.min(100, (target / latest.bpm) * 100),
        best: bpm(latest.bpm),
        note: hit
            ? `Done — 7-day average ${bpm(hit.bpm)}.`
            : `7-day average ${bpm(latest.bpm)} — ${Math.round(latest.bpm - target)} to drop.`,
        hitOn: hit?.date ?? null,
        hitNote: hit ? `7-day average ${bpm(hit.bpm)}` : null,
        recent: avgs
            .slice(-35)
            .filter((_, i, a) => (a.length - 1 - i) % 7 === 0)
            .reverse()
            .map((a) => ({ date: a.date, label: bpm(a.bpm) })),
        source,
    }
}

/** Body fat that can count for a goal: any reading, or only a scan's when the goal needs one. */
export function countsForFat(goal: Pick<FitnessGoal, 'needsScan'>, r: BodyReading): boolean {
    return r.bodyFat !== undefined && r.bodyFat !== null && (!goal.needsScan || r.bodyFatMethod === 'scan')
}

/** Whether a weight moves toward a target from where it started: down for a loss, up for a gain. */
export function reaches(value: number, target: number, from: number): boolean {
    return target <= from ? value <= target + 1e-9 : value >= target - 1e-9
}

function readBody(goal: FitnessGoal, data: GoalData): Reading {
    const readings = (data.body ?? []).filter((r) => r.date >= goal.startDate).sort((a, b) => a.date.localeCompare(b.date))
    const source = goal.needsScan ? 'Weigh-ins (body fat from scans only)' : 'Weigh-ins'
    const W = goal.targetWeightKg
    const F = goal.targetBodyFatPct
    const fats = readings.filter((r) => countsForFat(goal, r))
    const firstW = readings[0]?.weight
    const firstF = fats[0]?.bodyFat
    const notes: string[] = []
    const shares: number[] = []
    let weightHit: BodyReading | null = null
    let fatHit: BodyReading | null = null
    if (W) {
        if (firstW !== undefined) {
            weightHit = readings.find((r) => reaches(r.weight, W, firstW)) ?? null
            const latest = readings[readings.length - 1].weight
            const span = Math.abs(firstW - W)
            shares.push(weightHit ? 100 : span > 0 ? Math.max(0, Math.min(99, ((firstW - latest) / (firstW - W)) * 100)) : 0)
            if (!weightHit) notes.push(`${kgText(Math.abs(latest - W))} to go (now ${kgText(latest)}).`)
        } else shares.push(0)
    }
    if (F) {
        if (firstF !== undefined) {
            fatHit = fats.find((r) => (r.bodyFat as number) <= F + 1e-9) ?? null
            const latest = fats[fats.length - 1].bodyFat as number
            const span = (firstF as number) - F
            shares.push(fatHit ? 100 : span > 0 ? Math.max(0, Math.min(99, (((firstF as number) - latest) / span) * 100)) : 0)
            if (!fatHit) notes.push(`${Math.round((latest - F) * 10) / 10} points of body fat to go (now ${latest}%).`)
        } else {
            shares.push(0)
            // Readings that don't count (a scan goal read from scales): one at or under the target, else the latest.
            const other = readings.filter((r) => r.bodyFat !== undefined && r.bodyFat !== null)
            const scale = other.find((r) => (r.bodyFat as number) <= F) ?? other[other.length - 1]
            notes.push(goal.needsScan && scale ? `${scale.bodyFat}% on ${scale.bodyFatMethod ?? 'an unknown method'} doesn’t count: this goal needs a scan.` : 'No body-fat reading yet.')
        }
    }
    if (!readings.length)
        return { pct: 0, best: null, note: 'No weigh-ins since the goal started.', hitOn: null, hitNote: null, recent: [], source }
    const met = (!W || weightHit) && (!F || fatHit) && (W || F)
    const hitOn = met ? [weightHit?.date, fatHit?.date].filter((d): d is string => !!d).sort().pop() ?? null : null
    const latest = readings[readings.length - 1]
    const lastFat = fats[fats.length - 1]
    const bestBits = [W ? kgText(latest.weight) : null, F && lastFat ? `${lastFat.bodyFat}%${lastFat.bodyFatMethod ? ` (${lastFat.bodyFatMethod})` : ''}` : null].filter(Boolean)
    return {
        pct: met ? 100 : shares.length ? shares.reduce((a, b) => a + b, 0) / shares.length : 0,
        best: bestBits.join(', ') || null,
        note: met ? `Done — ${targetText(goal)}.` : notes.join(' '),
        hitOn,
        hitNote: met ? bestBits.join(', ') : null,
        recent: readings
            .slice(-5)
            .reverse()
            .map((r) => ({ date: r.date, label: `${kgText(r.weight)}${r.bodyFat ? ` · ${r.bodyFat}%${r.bodyFatMethod ? ` ${r.bodyFatMethod}` : ''}` : ''}` })),
        source,
    }
}

function readCoach(goal: FitnessGoal, data: GoalData, today: string): Reading {
    const r = data.readCoach?.(goal, today) ?? {
        pct: 0,
        best: null,
        note: 'Judged in the app from your Garmin Coach report.',
        hitOn: null,
        hitNote: null,
        stages: [],
    }
    return { ...r, recent: [], source: 'Garmin Coach' }
}

// ─── The answer ──────────────────────────────────────────────────────────────

/** How a goal stands today, from the logs. */
export function goalProgress(
    goal: FitnessGoal,
    data: GoalData,
    today: string,
    groupName?: string
): GoalProgress {
    const reading =
        goal.kind === 'lift'
            ? readLift(goal, data)
            : goal.kind === 'reps'
              ? readReps(goal, data)
              : goal.kind === 'run'
                ? readRun(goal, data)
                : goal.kind === 'frequency'
                  ? readFrequency(goal, data, today, groupName)
                  : goal.kind === 'total'
                    ? readTotal(goal, data, today)
                    : goal.kind === 'coach'
                      ? readCoach(goal, data, today)
                      : goal.kind === 'body'
                        ? readBody(goal, data)
                        : readRestingHr(goal, data)

    // A hit after the deadline is still a hit, just a late one; the stamp wins over everything.
    const hitOn = goal.achievedAt ?? reading.hitOn
    const daysLeft = goal.deadline ? dayNumber(goal.deadline) - dayNumber(today) : null
    const status: GoalStatus = hitOn
        ? 'hit'
        : daysLeft !== null && daysLeft < 0
          ? 'missed'
          : reading.pct >= CLOSE_PCT
            ? 'close'
            : reading.pct > 0
              ? 'going'
              : 'none'

    // A goal set for later (all of 2027, next month) has nothing to read yet.
    const notStarted = !hitOn && today < goal.startDate
    return {
        ...reading,
        ...(notStarted ? { note: `Starts ${formatDateShort(goal.startDate)}.`, recent: [] } : {}),
        status,
        pct: status === 'hit' ? 100 : Math.max(0, Math.round(reading.pct)),
        hitOn,
        logHitOn: reading.hitOn,
        hitNote: goal.achievedAt ? (goal.achievedNote ?? reading.hitNote) : reading.hitNote,
        target: targetText(goal, groupName),
        daysLeft,
        startsIn: notStarted ? dayNumber(goal.startDate) - dayNumber(today) : null,
    }
}

/** Status order on the page: closest to done first. */
export const STATUS_ORDER: Record<GoalStatus, number> = {
    close: 0,
    going: 1,
    none: 2,
    missed: 3,
    hit: 4,
}
