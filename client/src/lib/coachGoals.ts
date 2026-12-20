import { addDays, formatDateShort, parseDateKey } from './calendar'
import { eta, TIERS, type Area, type AreaKey, type CoachReport, type Tier } from './fitnessCoach'
import type { CoachGoalPace, CoachGoalStage, FitnessGoal } from '../types'

/**
 * Goals made from the Coach.
 *
 * Pick a date; for every area the Coach can judge, take the highest level it
 * can reach by then (at the chosen effort) and lay out the levels in between
 * as dated checkpoints, each with the Coach's own steps. Every goal then reads
 * the Coach again to say where it stands, so goals, checkpoints and the Coach
 * all tell the same story.
 */

export type CoachStageTier = Exclude<Tier, 'Poor'>

/** One goal the Coach proposes. */
export interface CoachGoalIdea {
    area: AreaKey
    title: string
    fromTier: Tier
    /** Where it sits now, worded: "6h 40m", "41.2". */
    value: string
    tier: CoachStageTier
    target: string
    /** Weeks to the target at the chosen effort. */
    weeks: number
    due: string
    process: CoachGoalStage[]
    urgency: number
}

/** An area left out, and why. */
export interface CoachGoalSkip {
    area: AreaKey
    title: string
    reason: string
}

/** A date on the road where one or more goals pass a level. */
export interface Checkpoint {
    due: string
    items: { area: AreaKey; title: string; tier: CoachStageTier; target: string }[]
}

export interface CoachGoalPlan {
    weeksAvailable: number
    ideas: CoachGoalIdea[]
    skipped: CoachGoalSkip[]
}

/** How many ideas start ticked: the ones that would help most. */
export const DEFAULT_PICKS = 5

const dayNumber = (date: string) => {
    const { year, month, day } = parseDateKey(date)
    return Math.round(Date.UTC(year, month, day) / 86_400_000)
}

/** The last day of a month: "2027-01" → "2027-01-31". */
export function monthEnd(year: number, month: number): string {
    const d = new Date(Date.UTC(year, month + 1, 0))
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

export function weeksBetween(from: string, to: string): number {
    return Math.floor((dayNumber(to) - dayNumber(from)) / 7)
}

const rungWeeks = (r: Area['ladder'][number], pace: CoachGoalPace) => (pace === 'half' ? r.weeksHalf : r.weeks)

/** The Coach's steps for one level, from the area's route. */
function stepsFor(area: Area, tier: CoachStageTier): string[] {
    return area.route.find((s) => s.tier === tier)?.steps ?? []
}

/** What each area can reach by `deadline`, highest level first that fits, with the road there. */
export function planCoachGoals(
    report: CoachReport,
    today: string,
    deadline: string,
    pace: CoachGoalPace
): CoachGoalPlan {
    const weeksAvailable = weeksBetween(today, deadline)
    const ideas: CoachGoalIdea[] = []
    const skipped: CoachGoalSkip[] = []

    for (const area of report.areas) {
        if (!area.tier) {
            skipped.push({ area: area.key, title: area.title, reason: 'Not enough watch data yet.' })
            continue
        }
        if (area.tier === 'Excellent') {
            skipped.push({ area: area.key, title: area.title, reason: 'Already Excellent. Keep it there.' })
            continue
        }
        const open = area.ladder.filter((r) => !r.reached)
        const fits = open.filter((r) => {
            const w = rungWeeks(r, pace)
            return w !== null && w <= weeksAvailable
        })
        const best = fits[fits.length - 1]
        if (!best) {
            const next = open[0]
            const w = next ? rungWeeks(next, pace) : null
            skipped.push({
                area: area.key,
                title: area.title,
                reason:
                    w === null
                        ? 'The Coach can’t say how long the next level takes.'
                        : `${next.tier} takes ${eta(w)}, after your date.`,
            })
            continue
        }
        const process: CoachGoalStage[] = []
        for (const r of open) {
            const w = rungWeeks(r, pace)!
            process.push({
                tier: r.tier as CoachStageTier,
                target: r.target,
                due: addDays(today, Math.max(7, w * 7)),
                steps: stepsFor(area, r.tier as CoachStageTier),
            })
            if (r === best) break
        }
        const weeks = rungWeeks(best, pace)!
        ideas.push({
            area: area.key,
            title: area.title,
            fromTier: area.tier,
            value: area.value + (area.unit ? ` ${area.unit}` : ''),
            tier: best.tier as CoachStageTier,
            target: best.target,
            weeks,
            due: process[process.length - 1].due,
            process,
            urgency: area.urgency,
        })
    }
    ideas.sort((a, b) => b.urgency - a.urgency)
    return { weeksAvailable, ideas, skipped }
}

/** Every idea's levels laid on one timeline, earliest first. */
export function checkpoints(ideas: Pick<CoachGoalIdea, 'area' | 'title' | 'process'>[]): Checkpoint[] {
    const byDue = new Map<string, Checkpoint['items']>()
    for (const idea of ideas)
        for (const s of idea.process) {
            const list = byDue.get(s.due) ?? []
            list.push({ area: idea.area, title: idea.title, tier: s.tier, target: s.target })
            byDue.set(s.due, list)
        }
    return [...byDue.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([due, items]) => ({ due, items }))
}

/** The goal saved for an idea. */
export function goalFromIdea(idea: CoachGoalIdea, today: string, deadline: string, pace: CoachGoalPace) {
    return {
        kind: 'coach' as const,
        name: `${idea.title}: ${idea.tier}`,
        area: idea.area,
        areaTitle: idea.title,
        tier: idea.tier,
        fromTier: idea.fromTier,
        targetText: idea.target,
        startWeeks: Math.max(1, idea.weeks),
        pace,
        process: idea.process,
        startDate: today,
        deadline,
    }
}

// ─── Reading a Coach goal ────────────────────────────────────────────────────

export type StageState = 'done' | 'behind' | 'next' | 'later'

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

const tierIdx = (t: string | null | undefined) => (t ? TIERS.indexOf(t as Tier) : -1)

/** Where a Coach goal stands, from today's Coach report. */
export function readCoachGoal(goal: FitnessGoal, areas: Area[] | null | undefined, today: string): CoachReading {
    const area = areas?.find((a) => a.key === goal.area)
    const process = goal.process ?? []
    if (!area || !area.tier) {
        return {
            pct: 0,
            best: null,
            note: areas ? 'The Coach can’t judge this right now. Needs more watch data.' : 'Needs your Garmin Coach data.',
            hitOn: null,
            hitNote: null,
            stages: process.map((s) => ({ ...s, state: 'later' })),
        }
    }
    const now = tierIdx(area.tier)
    const want = tierIdx(goal.tier)
    const value = area.value + (area.unit ? ` ${area.unit}` : '')
    let nextFound = false
    const stages: StageView[] = process.map((s) => {
        if (tierIdx(s.tier) <= now) return { ...s, state: 'done' }
        if (s.due < today) return { ...s, state: 'behind' }
        if (!nextFound) {
            nextFound = true
            return { ...s, state: 'next' }
        }
        return { ...s, state: 'later' }
    })
    if (now >= want)
        return {
            pct: 100,
            best: `${area.tier} · ${value}`,
            note: `Done — ${area.title.toLowerCase()} is ${area.tier} (${value}).`,
            hitOn: today,
            hitNote: `${area.tier} · ${value}`,
            stages,
        }

    const rung = area.ladder.find((r) => r.tier === goal.tier)
    const left = rung ? (goal.pace === 'half' ? rung.weeksHalf : rung.weeks) : null
    const start = goal.startWeeks ?? null
    const byLevel = Math.max(0, now) / Math.max(1, want)
    const pct = left !== null && start ? Math.max(0, Math.min(99, (1 - left / start) * 100)) : byLevel * 100

    const behind = stages.filter((s) => s.state === 'behind')
    const next = stages.find((s) => s.state === 'next')
    let note = `Now ${area.tier} (${value}). ${goal.tier} needs ${goal.targetText ?? rung?.target ?? ''}`.trim()
    note += left !== null ? ` (${eta(left)} to go).` : '.'
    if (behind.length) note += ` Behind: ${behind[0].tier} was due ${formatDateShort(behind[0].due)}.`
    else if (next) note += ` Next: ${next.tier} by ${formatDateShort(next.due)}.`
    return { pct, best: `${area.tier} · ${value}`, note, hitOn: null, hitNote: null, stages }
}
