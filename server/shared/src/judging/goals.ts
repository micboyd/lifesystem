import { addDays, dayNumber, formatDateShort } from './dates'
import {
    DISTANCE_SLACK,
    allRuns,
    countsForFat,
    e1rm,
    fastestStretch,
    goalProgress,
    goalTitle,
    isRun,
    reaches,
    setsOf,
    type GoalData,
    type GoalProgress,
} from './fitnessGoals'
import type { FitnessGoal, GoalMeasure } from './types'

/**
 * Every goal, judged the same way whichever model holds it.
 *
 * A fitness goal reads the logs (lib fitnessGoals); a life goal reads its own
 * measure entries and milestones. Both come out as one verdict:
 *
 *  - done      met (or marked done)
 *  - missed    its date passed without it, or it was dropped
 *  - at_risk   a checkpoint passed without being met, or the current trend
 *              misses the next checkpoint
 *  - on_track  the trend meets the next checkpoint, or every one so far was met
 *  - no_data   too little logged to judge — never a guess
 *
 * Pure: callers hand in the goal, the logs and today.
 */

export type GoalVerdict = 'done' | 'on_track' | 'at_risk' | 'missed' | 'no_data'
export type CheckpointState = 'met' | 'missed' | 'next' | 'upcoming'

export interface JudgedCheckpoint {
    label: string
    due: string
    /** What it asks for, in words; null for one ticked by hand. */
    target: string | null
    state: CheckpointState
    /** The day it was met (from the logs, or ticked). */
    metOn: string | null
    byHand: boolean
}

export interface JudgedGoal {
    verdict: GoalVerdict
    /** The verdict's reason, in one sentence. */
    reason: string
    pct: number
    best: string | null
    target: string
    note: string
    hitOn: string | null
    checkpoints: JudgedCheckpoint[]
}

/** Points back this far feed the trend. */
export const TREND_WINDOW_DAYS = 56
/** A trend needs this many points over at least this many days. */
export const TREND_MIN_POINTS = 3
export const TREND_MIN_SPAN_DAYS = 14

const kg = (n: number) => `${Math.round(n * 10) / 10} kg`
const round1 = (n: number) => Math.round(n * 10) / 10

/**
 * A straight line through the points of the last TREND_WINDOW_DAYS, read off
 * at `date`. Null when there are too few points, or they cover too short a
 * span, to say anything.
 */
export function project(points: { date: string; value: number }[], today: string, date: string): number | null {
    const from = addDays(today, -TREND_WINDOW_DAYS)
    const pts = points.filter((p) => p.date >= from && p.date <= today)
    if (pts.length < TREND_MIN_POINTS) return null
    const xs = pts.map((p) => dayNumber(p.date))
    if (Math.max(...xs) - Math.min(...xs) < TREND_MIN_SPAN_DAYS) return null
    const n = pts.length
    const mx = xs.reduce((a, b) => a + b, 0) / n
    const my = pts.reduce((a, p) => a + p.value, 0) / n
    let num = 0
    let den = 0
    pts.forEach((p, i) => {
        num += (xs[i] - mx) * (p.value - my)
        den += (xs[i] - mx) ** 2
    })
    const slope = den === 0 ? 0 : num / den
    return my + slope * (dayNumber(date) - mx)
}

// ─── Fitness goals ───────────────────────────────────────────────────────────

/** What a checkpoint (or the goal itself, as its last one) asks for. */
interface Ask {
    weightKg?: number
    bodyFatPct?: number
    distanceKm?: number
    timeMin?: number
    reps?: number
}

function hasNumber(a: Ask): boolean {
    return [a.weightKg, a.bodyFatPct, a.distanceKm, a.timeMin, a.reps].some((v) => typeof v === 'number' && v > 0)
}

function askText(goal: FitnessGoal, a: Ask): string {
    switch (goal.kind) {
        case 'lift':
            return `${goal.exercise} ${kg(a.weightKg ?? 0)} × ${a.reps ?? goal.reps ?? 1}`
        case 'reps':
            return `${a.reps} reps of ${goal.exercise}`
        case 'run':
            return a.timeMin ? `${a.distanceKm} km in ${a.timeMin} min` : `${a.distanceKm} km`
        case 'body':
            return [a.weightKg ? kg(a.weightKg) : null, a.bodyFatPct ? `${a.bodyFatPct}% body fat` : null].filter(Boolean).join(' and ')
        default:
            return 'the target'
    }
}

/** The first day the logs show `a` met, on or after the goal's start and up to `until`. */
function metOnFitness(goal: FitnessGoal, data: GoalData, a: Ask, until: string, countOnly?: (date: string) => boolean): string | null {
    const ok = (d: string) => d >= goal.startDate && d <= until && (!countOnly || countOnly(d))
    switch (goal.kind) {
        case 'lift': {
            const reps = a.reps ?? goal.reps ?? 1
            return setsOf(data.workouts, goal.exercise ?? '', goal.startDate).find((s) => ok(s.date) && s.weight >= (a.weightKg ?? 0) && s.reps >= reps)?.date ?? null
        }
        case 'reps':
            return setsOf(data.workouts, goal.exercise ?? '', goal.startDate).find((s) => ok(s.date) && s.reps >= (a.reps ?? 1))?.date ?? null
        case 'run': {
            const metres = (a.distanceKm ?? 0) * 1000
            const runs = allRuns(data).filter((r) => isRun(r) && ok(r.date)).sort((x, y) => x.date.localeCompare(y.date))
            for (const r of runs) {
                if ((r.distanceM ?? 0) < metres * DISTANCE_SLACK) continue
                if (!a.timeMin) return r.date
                const secs = fastestStretch(r, metres)
                if (secs !== null && secs <= a.timeMin * 60) return r.date
            }
            return null
        }
        case 'body': {
            const readings = (data.body ?? []).filter((r) => r.date >= goal.startDate).sort((x, y) => x.date.localeCompare(y.date))
            const first = readings[0]?.weight
            let w: string | null = a.weightKg ? null : ''
            let f: string | null = a.bodyFatPct ? null : ''
            for (const r of readings) {
                if (!ok(r.date)) continue
                if (w === null && first !== undefined && reaches(r.weight, a.weightKg!, first)) w = r.date
                if (f === null && countsForFat(goal, r) && (r.bodyFat as number) <= a.bodyFatPct! + 1e-9) f = r.date
            }
            if (w === null || f === null) return null
            return [w, f].filter(Boolean).sort().pop() ?? null
        }
        default:
            return null
    }
}

/** The goal's own numbers, as an ask. */
function goalAsk(goal: FitnessGoal): Ask {
    switch (goal.kind) {
        case 'lift':
            return { weightKg: goal.weightKg, reps: goal.reps }
        case 'reps':
            return { reps: goal.reps }
        case 'run':
            return { distanceKm: goal.distanceKm, timeMin: goal.timeMin }
        case 'body':
            return { weightKg: goal.targetWeightKg, bodyFatPct: goal.targetBodyFatPct }
        default:
            return {}
    }
}

/**
 * Where the trend says an ask will stand on `date`: met or not, and the
 * projected figure in words. Null when there's no trend to read.
 */
function projectFitness(goal: FitnessGoal, data: GoalData, a: Ask, today: string, date: string): { meets: boolean; text: string } | null {
    switch (goal.kind) {
        case 'lift': {
            const reps = a.reps ?? goal.reps ?? 1
            const pts = setsOf(data.workouts, goal.exercise ?? '', goal.startDate)
                .filter((s) => s.weight > 0)
                .map((s) => ({ date: s.date, value: e1rm(s.weight, s.reps) }))
            const v = project(bestPerDay(pts), today, date)
            if (v === null) return null
            const need = e1rm(a.weightKg ?? 0, reps)
            return { meets: v >= need, text: `an estimated max of ${kg(v)} against ${kg(need)} needed` }
        }
        case 'reps': {
            const pts = setsOf(data.workouts, goal.exercise ?? '', goal.startDate).map((s) => ({ date: s.date, value: s.reps }))
            const v = project(bestPerDay(pts), today, date)
            if (v === null) return null
            return { meets: v >= (a.reps ?? 1), text: `${round1(v)} reps` }
        }
        case 'run': {
            if (a.timeMin) return null
            const pts = allRuns(data).filter((r) => isRun(r) && r.date >= goal.startDate).map((r) => ({ date: r.date, value: (r.distanceM ?? 0) / 1000 }))
            const v = project(bestPerDay(pts), today, date)
            if (v === null) return null
            return { meets: v >= (a.distanceKm ?? 0) * DISTANCE_SLACK, text: `a longest run of ${round1(v)} km` }
        }
        case 'body': {
            const readings = (data.body ?? []).filter((r) => r.date >= goal.startDate)
            const parts: { meets: boolean; text: string }[] = []
            if (a.weightKg) {
                const first = readings[0]?.weight
                const v = project(readings.map((r) => ({ date: r.date, value: r.weight })), today, date)
                if (v === null || first === undefined) return null
                parts.push({ meets: reaches(v, a.weightKg, first), text: kg(v) })
            }
            if (a.bodyFatPct) {
                const v = project(readings.filter((r) => countsForFat(goal, r)).map((r) => ({ date: r.date, value: r.bodyFat as number })), today, date)
                if (v === null) return null
                parts.push({ meets: v <= a.bodyFatPct, text: `${round1(v)}% body fat` })
            }
            if (!parts.length) return null
            return { meets: parts.every((p) => p.meets), text: parts.map((p) => p.text).join(' and ') }
        }
        default:
            return null
    }
}

function bestPerDay(pts: { date: string; value: number }[]) {
    const m = new Map<string, number>()
    for (const p of pts) m.set(p.date, Math.max(m.get(p.date) ?? -Infinity, p.value))
    return [...m.entries()].map(([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date))
}

function sortCheckpoints<T extends { due: string }>(cps: T[] | undefined): T[] {
    return [...(cps ?? [])].sort((a, b) => a.due.localeCompare(b.due))
}

/**
 * Settle the verdict from the checkpoints and the trend toward the next one.
 * `next` is the next numeric target still to come (a checkpoint, or the goal
 * itself on its date); `trend` says where the logs are heading on its day.
 */
function settle(
    checkpoints: JudgedCheckpoint[],
    next: { label: string; due: string } | null,
    trend: { meets: boolean; text: string } | null,
    hasData: boolean
): { verdict: GoalVerdict; reason: string } {
    const missed = checkpoints.find((c) => c.state === 'missed')
    if (missed) return { verdict: 'at_risk', reason: `The checkpoint “${missed.label}” was due ${formatDateShort(missed.due)} and wasn’t met.` }
    if (next && trend) {
        return trend.meets
            ? { verdict: 'on_track', reason: `On trend for “${next.label}” by ${formatDateShort(next.due)}: ${trend.text}.` }
            : { verdict: 'at_risk', reason: `The trend reaches ${trend.text} by ${formatDateShort(next.due)}, short of “${next.label}”.` }
    }
    const metSoFar = checkpoints.filter((c) => c.state === 'met').length
    if (metSoFar > 0) return { verdict: 'on_track', reason: `${metSoFar} of ${checkpoints.length} checkpoints met so far, none missed.` }
    return {
        verdict: 'no_data',
        reason: hasData ? 'Not enough logged yet to show a trend toward the next target.' : 'Nothing logged toward it yet.',
    }
}

/** A fitness goal, judged: progress from the logs, its checkpoints, and the verdict. */
export function judgeFitnessGoal(goal: FitnessGoal, data: GoalData, today: string, groupName?: string): JudgedGoal & { progress: GoalProgress } {
    const progress = goalProgress(goal, data, today, groupName)
    const checkpoints: JudgedCheckpoint[] = []
    let nextMarked = false
    for (const cp of sortCheckpoints(goal.checkpoints)) {
        const byHand = !hasNumber(cp)
        const metOn = byHand ? (cp.doneAt ?? null) : metOnFitness(goal, data, cp, cp.due < today ? cp.due : today)
        let state: CheckpointState
        if (metOn) state = 'met'
        else if (cp.due < today) state = 'missed'
        else if (!nextMarked) {
            state = 'next'
            nextMarked = true
        } else state = 'upcoming'
        checkpoints.push({ label: cp.label, due: cp.due, target: byHand ? null : askText(goal, cp), state, metOn, byHand })
    }

    const base = {
        pct: progress.pct,
        best: progress.best,
        target: progress.target,
        note: progress.note,
        hitOn: progress.hitOn,
        checkpoints,
        progress,
    }
    if (progress.status === 'hit') return { ...base, verdict: 'done', reason: `Met on ${formatDateShort(progress.hitOn!)}${progress.hitNote ? `: ${progress.hitNote}` : ''}.` }
    if (goal.abandonedAt) return { ...base, verdict: 'missed', reason: `Dropped on ${formatDateShort(goal.abandonedAt)}.` }
    if (progress.status === 'missed') return { ...base, verdict: 'missed', reason: `Its date, ${formatDateShort(goal.deadline!)}, passed without it.` }
    if (goal.kind === 'coach') return { ...base, verdict: 'no_data', reason: 'Coach goals are judged in the app from the Garmin Coach report.' }

    // The next numeric target: an upcoming checkpoint with a number, else the goal itself on its date.
    const upcoming = sortCheckpoints(goal.checkpoints).find((c) => c.due >= today && hasNumber(c) && !checkpoints.find((j) => j.due === c.due && j.label === c.label && j.state === 'met'))
    const finalDue = goal.onDate ?? goal.deadline ?? null
    const next = upcoming
        ? { label: upcoming.label, due: upcoming.due, ask: upcoming as Ask }
        : finalDue && hasNumber(goalAsk(goal))
          ? { label: goalTitle(goal, groupName), due: finalDue, ask: goalAsk(goal) }
          : null
    const trend = next ? projectFitness(goal, data, next.ask, today, next.due) : null
    return { ...base, ...settle(checkpoints, next, trend, progress.pct > 0 || !!progress.best) }
}

// ─── Life goals ──────────────────────────────────────────────────────────────

export interface LifeMilestone {
    title: string
    completed: boolean
    dueDate?: string
    targetValue?: number
}

export interface LifeGoalLike {
    title: string
    status: 'active' | 'completed' | 'abandoned'
    progress: number
    targetDate?: string
    startDate?: string
    updatedAt?: string | Date
    milestones: LifeMilestone[]
    measure?: GoalMeasure
}

/** Where a measure stands: its latest running total, as a share of the way. */
export function measureProgress(m: GoalMeasure): { latest: number | null; latestOn: string | null; pct: number; hitOn: string | null } {
    const entries = [...m.entries].sort((a, b) => a.date.localeCompare(b.date))
    const last = entries[entries.length - 1]
    const span = m.target - m.start
    const up = span >= 0
    const hit = entries.find((e) => (up ? e.value >= m.target : e.value <= m.target)) ?? null
    const pct = !last ? 0 : span === 0 ? 100 : Math.max(0, Math.min(100, ((last.value - m.start) / span) * 100))
    return { latest: last?.value ?? null, latestOn: last?.date ?? null, pct: Math.round(pct), hitOn: hit?.date ?? null }
}

function unitText(unit: string, n: number): string {
    const v = Math.round(n * 100) / 100
    return unit === '£' ? `£${v.toLocaleString('en-GB')}` : `${v.toLocaleString('en-GB')} ${unit}`
}

/** A life goal, judged from its measure and milestones. */
export function judgeLifeGoal(goal: LifeGoalLike, today: string): JudgedGoal {
    const m = goal.measure
    const mp = m ? measureProgress(m) : null
    const entries = m ? [...m.entries].sort((a, b) => a.date.localeCompare(b.date)) : []
    const reachesValue = (v: number, target: number) => (m && m.target >= m.start ? v >= target : v <= target)

    const checkpoints: JudgedCheckpoint[] = []
    let nextMarked = false
    const dated = goal.milestones.filter((ms) => ms.dueDate).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))
    for (const ms of dated) {
        const numeric = typeof ms.targetValue === 'number' && !!m
        const metOn = numeric
            ? (entries.find((e) => e.date <= (ms.dueDate! < today ? ms.dueDate! : today) && reachesValue(e.value, ms.targetValue!))?.date ?? null)
            : ms.completed
              ? ms.dueDate!
              : null
        let state: CheckpointState
        if (metOn || (!numeric && ms.completed)) state = 'met'
        else if (ms.dueDate! < today) state = 'missed'
        else if (!nextMarked) {
            state = 'next'
            nextMarked = true
        } else state = 'upcoming'
        checkpoints.push({
            label: ms.title,
            due: ms.dueDate!,
            target: numeric ? unitText(m!.unit, ms.targetValue!) : null,
            state,
            metOn: numeric ? metOn : null,
            byHand: !numeric,
        })
    }

    const target = m ? unitText(m.unit, m.target) : goal.milestones.length ? `${goal.milestones.length} milestones` : goal.title
    const pct = mp ? mp.pct : goal.progress
    const best = mp && mp.latest !== null ? unitText(m!.unit, mp.latest) : null
    const note = mp
        ? mp.latest === null
            ? 'No entries yet.'
            : `${unitText(m!.unit, mp.latest)} of ${unitText(m!.unit, m!.target)} on ${formatDateShort(mp.latestOn!)}.`
        : `${goal.milestones.filter((x) => x.completed).length} of ${goal.milestones.length} milestones done.`
    const hitOn = goal.status === 'completed' ? null : (mp?.hitOn ?? null)
    const base = { pct, best, target, note, hitOn, checkpoints }

    if (goal.status === 'completed' || mp?.hitOn)
        return { ...base, pct: 100, verdict: 'done', reason: mp?.hitOn ? `Reached ${target} on ${formatDateShort(mp.hitOn)}.` : 'Marked done.' }
    if (goal.status === 'abandoned') return { ...base, verdict: 'missed', reason: 'Dropped.' }
    if (goal.targetDate && goal.targetDate < today) return { ...base, verdict: 'missed', reason: `Its date, ${formatDateShort(goal.targetDate)}, passed without it.` }

    const upcoming = dated.find((ms) => ms.dueDate! >= today && typeof ms.targetValue === 'number' && !checkpoints.find((c) => c.label === ms.title && c.state === 'met'))
    const next =
        m && upcoming
            ? { label: upcoming.title, due: upcoming.dueDate!, value: upcoming.targetValue! }
            : m && goal.targetDate
              ? { label: goal.title, due: goal.targetDate, value: m.target }
              : null
    let trend: { meets: boolean; text: string } | null = null
    if (next && m) {
        // The running total from the start figure on: the start counts as a point on the goal's first day.
        const pts = [...(goal.startDate ? [{ date: goal.startDate, value: m.start }] : []), ...entries.map((e) => ({ date: e.date, value: e.value }))]
        const v = project(pts, today, next.due)
        if (v !== null) trend = { meets: reachesValue(v, next.value), text: unitText(m.unit, v) }
    }
    return { ...base, ...settle(checkpoints, next, trend, entries.length > 0) }
}
