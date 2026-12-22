/** What the fitness read tools return. Built on the server; the shapes live here so both builds share them. */

export type FitnessPart = 'morning' | 'afternoon' | 'evening'

/**
 * The fitness library in the backup file's shape, so items can be sent back
 * to save_fitness_library as they are. Each item also carries its `id`, which
 * the delete and planner tools take.
 */
export interface FitnessLibraryView {
    scope: 'strength' | 'conditioning' | 'both'
    exercises?: Record<string, unknown>[]
    workouts?: Record<string, unknown>[]
    categories?: Record<string, unknown>[]
    sessions?: Record<string, unknown>[]
}

export interface FitnessPlannerEntryView {
    id: string
    part: FitnessPart
    kind: 'workout' | 'conditioning'
    /** The library item's id and name. */
    itemId: string
    name: string
    duration?: number
    level?: string
    category?: string
    skipped?: boolean
    skipReason?: string
    /** The training plan that placed it, if one did. */
    plan?: string
    /** Sent to the watch's calendar. */
    onGarmin?: boolean
}

export interface FitnessLogView {
    id: string
    kind: 'workout' | 'conditioning'
    name: string
    /** The library item it was done from, if it still exists. */
    itemId?: string
    durationMin?: number
    feel?: string
    rpe?: number
    notes?: string
    exercises?: { name: string; sets?: { weight?: number; reps?: number }[] }[]
}

export interface FitnessPlannerDay {
    date: string
    weekday: string
    note?: { id: string; color: string; label: string }
    entries: FitnessPlannerEntryView[]
    logs: FitnessLogView[]
}

export interface FitnessPlannerView {
    start: string
    end: string
    weekNotes: { id: string; week: string; color: string; label: string }[]
    days: FitnessPlannerDay[]
}
