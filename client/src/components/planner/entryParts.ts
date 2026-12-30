import { estimateWorkoutMinutes } from '../../lib/phases'
import { findGroup, useConditioningGroups } from '../../lib/conditioningGroups'
import { MONTHS, parseDateKey, WEEKDAYS_LONG } from '../../lib/calendar'
import { clearTaps } from '../../lib/sessionPace'
import { clearDraft } from '../../lib/workoutLogDraft'
import { clearTicks, workoutStepsKey } from '../session/SessionUI'
import type { ConditioningGroup, FitnessPlanEntry, FitnessPlanKind, FitnessPlanPart } from '../../types'

/** How a planned item is named and described, shared by the planner and the drawer it opens. */

/** A conditioning entry's own category (Running, Rugby…), when its session has one. */
export function useEntryGroup(entry: FitnessPlanEntry): ConditioningGroup | undefined {
    const groups = useConditioningGroups()
    return entry.kind === 'conditioning' ? findGroup(groups, entry.session?.group) : undefined
}

/** What a conditioning entry is called on its line: its category, else its type. */
export function sessionKind(entry: FitnessPlanEntry, group?: ConditioningGroup): string {
    return group?.name ?? entry.session?.category ?? ''
}

export const KIND_META: Record<FitnessPlanKind, { label: string; noun: string; icon: string }> = {
    workout: { label: 'Strength', noun: 'workout', icon: 'fa-solid fa-dumbbell' },
    conditioning: { label: 'Conditioning', noun: 'session', icon: 'fa-solid fa-heart-pulse' },
}

// The three slots each day splits into, with a label and icon for the header.
export const PART_META: Record<FitnessPlanPart, { label: string; icon: string }> = {
    morning: { label: 'Morning', icon: 'fa-solid fa-sun' },
    afternoon: { label: 'Afternoon', icon: 'fa-solid fa-cloud-sun' },
    evening: { label: 'Evening', icon: 'fa-solid fa-moon' },
}

export function planItemName(entry: FitnessPlanEntry): string | undefined {
    if (entry.kind === 'workout') return entry.workout?.name
    return entry.session?.name
}

/** "Mon 4 Aug" — a compact label for a single day. */
export function shortDayLabel(date: string): string {
    const { year, month, day } = parseDateKey(date)
    const wd = WEEKDAYS_LONG[new Date(year, month, day).getDay()].slice(0, 3)
    return `${wd} ${day} ${MONTHS[month].slice(0, 3)}`
}

/** Minutes a planned item takes, for the day headers and the chart. */
export function entryMinutes(entry: FitnessPlanEntry): number {
    if (entry.kind === 'workout' && entry.workout) return entry.workout.duration || estimateWorkoutMinutes(entry.workout) || 0
    if (entry.kind === 'conditioning' && entry.session) return entry.session.duration || 0
    return 0
}

/**
 * Where the step ticks of a planned item are kept on the device. A workout's
 * are keyed by workout and day rather than plan entry, so the strength logger
 * (which only knows the workout and the day) picks up the same ticks.
 */
export function stepTicksKey(entry: FitnessPlanEntry | null): string | null {
    if (!entry) return null
    if (entry.kind === 'workout' && entry.workout)
        return workoutStepsKey(entry.workout._id, entry.date)
    return `entry:${entry._id}`
}

/** Forget what a session undone had ticked on this device: sub-list steps, a strength draft, conditioning presses. */
export function clearEntryProgress(entry: FitnessPlanEntry): void {
    const ticksKey = stepTicksKey(entry)
    if (ticksKey) clearTicks(ticksKey)
    if (entry.kind === 'workout' && entry.workout) clearDraft(entry.workout._id)
    if (entry.kind === 'conditioning') clearTaps(entry._id)
}
