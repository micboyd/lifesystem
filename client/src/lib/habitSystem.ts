import { addDays } from './calendar'
import type { Goal, HabitLog } from '../types'

/** Dates each habit was completed on, keyed by habit id. */
export function completedDates(logs: HabitLog[]): Map<string, Set<string>> {
    const out = new Map<string, Set<string>>()
    for (const log of logs) {
        if (!log.completed) continue
        const set = out.get(log.habit) ?? new Set<string>()
        set.add(log.date)
        out.set(log.habit, set)
    }
    return out
}

/**
 * Consecutive completed days ending at `today`. An unticked today doesn't break
 * the run — it counts back from yesterday — so a fresh morning keeps its streak.
 */
export function streakFor(done: Set<string> | undefined, today: string): number {
    if (!done) return 0
    let cursor = done.has(today) ? today : addDays(today, -1)
    let streak = 0
    while (done.has(cursor)) {
        streak++
        cursor = addDays(cursor, -1)
    }
    return streak
}

/** The last `n` dates up to and including `today`, oldest first. */
export function lastDays(today: string, n: number): string[] {
    return Array.from({ length: n }, (_, i) => addDays(today, i - n + 1))
}

/** The active goals a habit feeds, by title, soonest deadline first. */
export function goalsFedBy(habitId: string, goals: Goal[]): string[] {
    return goals
        .filter((g) => g.status === 'active' && g.linkedHabits.includes(habitId))
        .sort((a, b) => (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999'))
        .map((g) => g.title)
}

/**
 * The goal fields to send when a habit joins or leaves a goal. Linking the first
 * habit switches progress to follow the habits; unlinking the last hands it
 * back to the manual slider.
 */
export function linkChange(goal: Goal, habitId: string, link: boolean): Pick<Goal, 'linkedHabits'> & Partial<Pick<Goal, 'progressMode'>> {
    const has = goal.linkedHabits.includes(habitId)
    if (link && !has) {
        const linkedHabits = [...goal.linkedHabits, habitId]
        return goal.linkedHabits.length === 0 ? { linkedHabits, progressMode: 'auto' } : { linkedHabits }
    }
    if (!link && has) {
        const linkedHabits = goal.linkedHabits.filter((id) => id !== habitId)
        return linkedHabits.length === 0 ? { linkedHabits, progressMode: 'manual' } : { linkedHabits }
    }
    return { linkedHabits: goal.linkedHabits }
}
