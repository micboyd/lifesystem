import type { GoalVerdict, CheckpointState } from '../judging/goals'
import type { GoalTier } from './tiers'

export type { GoalVerdict, CheckpointState }

/** One goal as get_goals returns it, whichever model holds it. */
export interface GoalView {
    id: string
    /** Which model holds it: "fitness" (read from the logs) or "life". */
    model: 'fitness' | 'life'
    name: string
    /** lift, reps, run, body, number, milestones — or an older kind (frequency, total, restingHr, coach), edited in the app. */
    track: string
    status: 'active' | 'completed' | 'abandoned'
    /** Chosen by hand; null is a supporting goal. */
    tier: GoalTier | null
    start: string | null
    due: string | null
    /** Run goals: only a run on this day completes it. */
    on_date?: string
    needs_scan?: boolean
    target: string
    progress_pct: number
    best: string | null
    note: string
    met_on: string | null
    verdict: GoalVerdict
    reason: string
    checkpoints: { label: string; due: string; target: string | null; state: CheckpointState; met_on: string | null; by_hand: boolean }[]
    /** Life goals: milestones with no date (dated ones are in checkpoints). */
    undated_milestones?: { title: string; done: boolean }[]
    /** Number goals: the unit, such as £ or users. */
    unit?: string
    /** Number goals: the entries, oldest first. */
    entries?: { date: string; value: number; note?: string }[]
    served_by: { training_plans: { id: string; name: string }[]; nutrition_plans: { id: string; name: string }[]; areas: string[] }
    notes?: string
    /** False for the older fitness kinds, which are edited in the app. */
    editable: boolean
}

export interface GoalsView {
    today: string
    goals: GoalView[]
}
