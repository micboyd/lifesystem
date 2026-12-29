import { clock, DISTANCE_SLACK, fastestStretch, sportOf, type GoalRun, type Sport } from './fitnessGoals'
import type { ConditioningGroup, ConditioningLog, ConditioningSession } from '../types'

/**
 * Conditioning records: which sessions were the hardest, the best in each
 * category, and how a repeated session compares with last time.
 *
 * Hardest is a score: minutes in each heart rate zone × the zone's number,
 * added up. Without heart rate it's estimated from the 1–10 effort rating, and
 * with neither the session is left unranked rather than guessed.
 *
 * Harder isn't fitter, though: the same session should score lower as fitness
 * improves. So getting better is judged separately, by pace and heart rate
 * across goes at the same session.
 */

/** A watch run or ride, with its heart rate. */
export interface RecordRun extends GoalRun {
    avgHr?: number | null
    /** Seconds in heart rate zones 1–5. */
    zoneS?: number[]
}

/** Sessions under "No category". */
export const NO_GROUP = 'none'

export interface Score {
    total: number
    perMin: number
    /** Read from heart rate, or estimated from the effort rating. */
    from: 'heart' | 'effort'
}

/** One logged session with everything known about how it went. */
export interface Effort {
    log: ConditioningLog
    date: string
    name: string
    /** Goes at the same session share this. */
    sessionKey: string
    minutes: number
    sport: Sport
    distanceM: number | null
    /** Seconds the distance took. */
    seconds: number | null
    /** Metres per second. */
    speed: number | null
    avgHr: number | null
    zoneS: number[] | null
    score: Score | null
    level: ConditioningSession['level']
    /** Stopped well short of the planned time, so not a fair comparison. */
    cutShort: boolean
    run: RecordRun | null
}

/** Under this share of the planned time, a session was cut short. */
export const FULL_SHARE = 0.8

export function scoreOf(zoneS: number[] | null, rpe: number | undefined, minutes: number): Score | null {
    if (minutes <= 0) return null
    const inZones = (zoneS ?? []).reduce((n, s) => n + s, 0)
    if (zoneS && inZones > 0) {
        const total = zoneS.reduce((n, s, i) => n + (s / 60) * (i + 1), 0)
        return { total, perMin: total / minutes, from: 'heart' }
    }
    // Effort runs 1–10 and zones 1–5, so half the effort is about the zone.
    if (rpe) return { total: (rpe / 2) * minutes, perMin: rpe / 2, from: 'effort' }
    return null
}

const isRecoveryGroup = (g: ConditioningGroup | undefined) => !!g && /^recovery$/i.test(g.name.trim())

/** Whether a logged session is recovery, by its type or its category. */
export function isRecoveryLog(
    log: ConditioningLog,
    sessionById: Map<string, ConditioningSession>,
    groupById: Map<string, ConditioningGroup>
): boolean {
    return log.category === 'Recovery' || isRecoveryGroup(groupOf(log, sessionById, groupById))
}

/** The session's category today; a deleted session's logs keep the one it had. */
function groupOf(
    log: ConditioningLog,
    sessionById: Map<string, ConditioningSession>,
    groupById: Map<string, ConditioningGroup>
): ConditioningGroup | undefined {
    const session = log.session ? sessionById.get(log.session) : undefined
    return groupById.get((session ? session.group : log.group) ?? '')
}

/** Every session that counts, by category id (or NO_GROUP), newest first. Recovery is left out. */
export function effortsByGroup(
    logs: ConditioningLog[],
    sessions: ConditioningSession[],
    groups: ConditioningGroup[],
    runs: RecordRun[]
): Map<string, Effort[]> {
    const sessionById = new Map(sessions.map((s) => [s._id, s]))
    const groupById = new Map(groups.map((g) => [g._id, g]))
    const runByLog = new Map(runs.flatMap((r) => (r.log ? [[r.log, r] as const] : [])))
    const out = new Map<string, Effort[]>()

    for (const log of logs) {
        const session = log.session ? sessionById.get(log.session) : undefined
        const group = groupOf(log, sessionById, groupById)
        if (isRecoveryLog(log, sessionById, groupById)) continue

        const run = runByLog.get(log._id) ?? null
        const seconds = run
            ? (run.movingS ?? run.durationS)
            : (log.durationSec ?? (log.duration ? log.duration * 60 : null))
        const distanceM = run ? run.distanceM : log.distanceKm ? log.distanceKm * 1000 : null
        const minutes = run?.durationS ? run.durationS / 60 : (log.duration ?? 0)
        const zoneS = run?.zoneS?.some((s) => s > 0) ? run.zoneS : null
        const effort: Effort = {
            log,
            date: log.date,
            name: log.name,
            sessionKey: log.session ?? log.name.trim().toLowerCase(),
            minutes,
            sport: run ? sportOf(run.typeKey) : sportOf(`${log.name} ${group?.name ?? ''}`),
            distanceM,
            seconds,
            speed: distanceM && seconds ? distanceM / seconds : null,
            avgHr: run?.avgHr ?? null,
            zoneS,
            score: scoreOf(zoneS, log.rpe, minutes),
            level: session?.level ?? null,
            cutShort: !!session?.duration && minutes < session.duration * FULL_SHARE,
            run,
        }
        const key = group?._id ?? NO_GROUP
        const held = out.get(key)
        if (held) held.push(effort)
        else out.set(key, [effort])
    }
    for (const list of out.values())
        list.sort((a, b) => b.date.localeCompare(a.date) || (b.log.createdAt ?? '').localeCompare(a.log.createdAt ?? ''))
    return out
}

/** Highest score first; sessions without one are left out. */
export function hardest(efforts: Effort[]): (Effort & { score: Score })[] {
    return efforts
        .filter((e): e is Effort & { score: Score } => e.score !== null)
        .sort((a, b) => b.score.total - a.score.total)
}

// ─── Words ───────────────────────────────────────────────────────────────────

/** Runs read as time per km, rides as km/h. */
export function speedText(speed: number, sport: Sport): string {
    return sport === 'ride' ? `${(speed * 3.6).toFixed(1)} km/h` : `${clock(1000 / speed)}/km`
}

export function kmText(metres: number): string {
    return `${(metres / 1000).toFixed(2)} km`
}

// ─── Records ─────────────────────────────────────────────────────────────────

export interface RecordView {
    label: string
    value: string
    date: string
    /** The best before it, when there was one to beat. */
    before: { value: string; date: string } | null
}

const DISTANCES: Partial<Record<Sport, [number, string][]>> = {
    run: [
        [1, 'Fastest 1 km'],
        [5, 'Fastest 5 km'],
        [10, 'Fastest 10 km'],
        [21.0975, 'Fastest half marathon'],
        [42.195, 'Fastest marathon'],
    ],
    ride: [
        [10, 'Fastest 10 km'],
        [20, 'Fastest 20 km'],
        [40, 'Fastest 40 km'],
        [100, 'Fastest 100 km'],
    ],
}

/** The best of a list and the best that stood before it, or null with nothing to rank. */
function record(
    label: string,
    entries: { date: string; n: number | null }[],
    better: 'more' | 'less',
    text: (n: number) => string
): RecordView | null {
    const beats = (a: number, b: number) => (better === 'more' ? a > b : a < b)
    let best: { date: string; n: number } | null = null
    let before: { date: string; n: number } | null = null
    for (const { date, n } of [...entries].sort((a, b) => a.date.localeCompare(b.date))) {
        // A gain too small to see in the figure isn't a new record.
        if (n === null || n <= 0 || (best && (!beats(n, best.n) || text(n) === text(best.n)))) continue
        before = best
        best = { date, n }
    }
    if (!best) return null
    return {
        label,
        value: text(best.n),
        date: best.date,
        before: before ? { value: text(before.n), date: before.date } : null,
    }
}

const minText = (n: number) => `${Math.round(n)} min`

/** A category's records: whichever its sessions have the numbers for. */
export function recordsOf(efforts: Effort[]): RecordView[] {
    const out: (RecordView | null)[] = []
    for (const sport of ['run', 'ride'] as const) {
        const list = efforts.filter((e) => e.sport === sport && e.distanceM)
        for (const [distKm, label] of DISTANCES[sport] ?? []) {
            const metres = distKm * 1000
            const times = list.map((e) => ({
                date: e.date,
                n: e.run
                    ? fastestStretch(e.run, metres)
                    : e.seconds && e.distanceM! >= metres * DISTANCE_SLACK
                      ? (e.seconds * metres) / Math.max(e.distanceM!, metres)
                      : null,
            }))
            out.push(record(label, times, 'less', clock))
        }
        out.push(
            record(
                sport === 'run' ? 'Longest run' : 'Longest ride',
                list.map((e) => ({ date: e.date, n: e.distanceM })),
                'more',
                kmText
            )
        )
    }
    out.push(
        record(
            'Most time in zones 4–5',
            // Under a minute isn't a record worth showing.
            efforts.map((e) => ({ date: e.date, n: e.zoneS ? atLeast((e.zoneS[3] + e.zoneS[4]) / 60, 1) : null })),
            'more',
            minText
        ),
        record('Longest session', efforts.map((e) => ({ date: e.date, n: e.minutes })), 'more', minText)
    )
    return out.filter((r): r is RecordView => r !== null)
}

function atLeast(n: number, min: number): number | null {
    return n >= min ? n : null
}

// ─── Same session, then vs now ───────────────────────────────────────────────

export type Verdict = 'better' | 'same' | 'worse' | 'unclear' | 'unknown'

export interface Comparison {
    key: string
    name: string
    now: Effort
    then: Effort
    /** Every go at it, newest first, cut-short ones included. */
    all: Effort[]
    verdict: Verdict
    /** One plain line on how it went. */
    line: string
    /** What to aim for next time, when the numbers give one. */
    next: string | null
}

/** Pace within this share, or heart rate within this many beats, is the same. */
const SAME_PACE = 0.01
const SAME_BPM = 2

function judge(now: Effort, then: Effort): { verdict: Verdict; line: string } {
    const pace = now.speed && then.speed ? now.speed / then.speed - 1 : null
    const beats = now.avgHr && then.avgHr ? now.avgHr - then.avgHr : null
    const faster = pace !== null && pace > SAME_PACE
    const slower = pace !== null && pace < -SAME_PACE
    const higher = beats !== null && beats > SAME_BPM
    const lower = beats !== null && beats < -SAME_BPM

    if (pace !== null && beats !== null) {
        if (faster)
            return higher
                ? { verdict: 'unclear', line: 'Faster, but your heart worked harder for it.' }
                : { verdict: 'better', line: `Faster at ${lower ? 'a lower' : 'the same'} heart rate.` }
        if (slower)
            return lower
                ? { verdict: 'unclear', line: 'Slower, but at a lower heart rate.' }
                : { verdict: 'worse', line: `Slower at ${higher ? 'a higher' : 'the same'} heart rate.` }
        if (lower) return { verdict: 'better', line: 'Same pace at a lower heart rate.' }
        if (higher) return { verdict: 'worse', line: 'Same pace at a higher heart rate.' }
        return { verdict: 'same', line: 'Much the same as last time.' }
    }
    if (pace !== null) {
        if (faster) return { verdict: 'better', line: 'Faster than last time.' }
        if (slower) return { verdict: 'worse', line: 'Slower than last time.' }
        return { verdict: 'same', line: 'Same pace as last time.' }
    }
    if (beats !== null) {
        if (lower) return { verdict: 'unknown', line: 'Lower heart rate than last time, with no pace to compare.' }
        if (higher) return { verdict: 'unknown', line: 'Higher heart rate than last time, with no pace to compare.' }
        return { verdict: 'same', line: 'Same heart rate as last time.' }
    }
    if (now.log.rpe && then.log.rpe) {
        const d = now.log.rpe - then.log.rpe
        if (d < 0) return { verdict: 'better', line: 'Felt easier than last time.' }
        if (d > 0) return { verdict: 'worse', line: 'Felt harder than last time.' }
        return { verdict: 'same', line: 'Felt the same as last time.' }
    }
    return { verdict: 'unknown', line: 'No pace, heart rate or effort on both to compare.' }
}

/** The latest two goes that can be compared; the latest two of any kind when none can. */
function latestPair(full: Effort[]): [Effort, Effort] {
    const shared = (a: Effort, b: Effort) => (a.speed && b.speed) || (a.avgHr && b.avgHr) || (a.log.rpe && b.log.rpe)
    for (const now of full) {
        const then = full.slice(full.indexOf(now) + 1).find((e) => shared(now, e))
        if (then) return [now, then]
    }
    return [full[0], full[1]]
}

/** Easy sessions improve by costing less; the rest by going faster. */
function nextTarget(now: Effort, full: Effort[]): string | null {
    if (now.level === 'easy') {
        if (!now.avgHr) return null
        const hr = Math.round(now.avgHr)
        return now.speed ? `Hold ${speedText(now.speed, now.sport)} with your heart rate under ${hr}.` : `Keep your heart rate under ${hr}.`
    }
    const paced = full.filter((e) => e.speed)
    if (!paced.length) return null
    const best = paced.reduce((a, b) => (b.speed! > a.speed! ? b : a))
    return `Beat ${speedText(best.speed!, best.sport)}, your best average for this session.`
}

/** Sessions done in full at least twice: the latest go against the one before. Latest first. */
export function comparisons(efforts: Effort[]): Comparison[] {
    const byKey = new Map<string, Effort[]>()
    for (const e of efforts) {
        const held = byKey.get(e.sessionKey)
        if (held) held.push(e)
        else byKey.set(e.sessionKey, [e])
    }
    const out: Comparison[] = []
    for (const [key, all] of byKey) {
        const full = all.filter((e) => !e.cutShort)
        if (full.length < 2) continue
        const [now, then] = latestPair(full)
        out.push({ key, name: now.name, now, then, all, ...judge(now, then), next: nextTarget(now, full) })
    }
    return out.sort((a, b) => b.now.date.localeCompare(a.now.date))
}
