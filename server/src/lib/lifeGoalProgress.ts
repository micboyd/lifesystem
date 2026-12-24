import { judging } from '@adminlife/shared'
import HabitLog from '../models/HabitLog'
import type { IGoal } from '../models/Goal'
import { daysBetween } from './dates'

/**
 * A life goal's progress as the app shows it: the slider, or for an 'auto'
 * goal the mean consistency of its linked habits. The routes and the goal
 * tools both serialise through here.
 */

/** Today as a UTC "YYYY-MM-DD" key, consistent with daysBetween's UTC math. */
function todayKey(): string {
    return new Date().toISOString().slice(0, 10)
}

export interface DerivedProgress {
    windowDays: number
    elapsedDays: number
    habits: { habit: string; completedDays: number; rate: number }[]
}

/**
 * For an 'auto' goal, computes progress as the mean per-habit consistency rate:
 * completed days ÷ total days in the goal window. The window runs from
 * `startDate` (or the creation date) to `targetDate` (or today if open-ended).
 * Completions are only counted up to today, so future days count against the
 * denominator but can't yet be filled.
 */
export async function computeDerived(goal: IGoal, userId: string): Promise<DerivedProgress | null> {
    if (goal.progressMode !== 'auto' || goal.linkedHabits.length === 0) return null

    const today = todayKey()
    const start = goal.startDate ?? goal.createdAt.toISOString().slice(0, 10)
    const end = goal.targetDate && goal.targetDate >= start ? goal.targetDate : today
    // Inclusive day counts.
    const windowDays = Math.max(1, daysBetween(start, end) + 1)
    const elapsedDays = Math.max(
        0,
        Math.min(daysBetween(start, today), daysBetween(start, end)) + 1
    )
    const countTo = end < today ? end : today

    const logs = await HabitLog.find({
        user: userId,
        habit: { $in: goal.linkedHabits },
        completed: true,
        date: { $gte: start, $lte: countTo },
    }).select('habit date')

    const counts = new Map<string, number>()
    for (const log of logs) {
        const key = log.habit.toString()
        counts.set(key, (counts.get(key) ?? 0) + 1)
    }

    const habits = goal.linkedHabits.map((h) => {
        const id = h.toString()
        const completedDays = counts.get(id) ?? 0
        return { habit: id, completedDays, rate: Math.min(1, completedDays / windowDays) }
    })

    return { windowDays, elapsedDays, habits }
}

/** Serialises a goal, overriding `progress` with the derived value for 'auto' goals. */
export async function serialize(goal: IGoal, userId: string) {
    const derived = await computeDerived(goal, userId)
    const base = goal.toObject()
    // A goal with a number is as far along as its latest entry, whatever the slider said.
    if (base.measure) return { ...base, progress: judging.goals.measureProgress(base.measure).pct }
    if (derived) {
        const mean = derived.habits.reduce((s, h) => s + h.rate, 0) / derived.habits.length
        return { ...base, progress: Math.round(mean * 100), derived }
    }
    return base
}

