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
    /** A match or club training: a hard day for nutrition. */
    dayRole?: string
    skipped?: boolean
    skipReason?: string
    /** The training plan that placed it, if one did. */
    plan?: string
    /** The plan phase the day falls in: the entry's own plan, else any plan covering the day. */
    phase?: string
    /** With details, for a workout: that day's target for each exercise the plan has a load for. */
    loads?: { exercise: string; weight_kg?: number; sets?: number; reps?: number; notes?: string }[]
    /** Where it's done: the location's name. */
    location?: string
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
    /** Every place the user trains, for edit_fitness_planner. */
    locations: { id: string; name: string; color: string }[]
    weekNotes: { id: string; week: string; color: string; label: string }[]
    days: FitnessPlannerDay[]
}

export interface TrainingPlanPhaseView {
    name: string
    start?: string
    end?: string
    /** The free-text dates, for phases saved before they had real ones. */
    dates?: string
    focus?: string
    strength?: string
    conditioning?: string
    recovery_priority?: string
    current?: boolean
}

export interface TrainingPlanLoadView {
    exercise: string
    exercise_id: string
    from: string
    to?: string
    weight_kg?: number
    sets?: number
    reps?: number
    notes?: string
}

export interface TrainingPlanView {
    id: string
    name: string
    start: string
    end: string
    /** When it was last put on the planner, if it has been. */
    applied_at?: string
    goal?: unknown
    current_phase?: string
    phases: TrainingPlanPhaseView[]
    loads: TrainingPlanLoadView[]
    readiness_rules: string[]
    weekly_template: { day: string; strength?: string; conditioning?: string }[]
    items: { kind: 'workout' | 'conditioning'; role: string; id: string; name: string }[]
    scheduled: number
    /** On the planner now, placed by this plan. */
    on_planner: number
    schedule?: { date: string; part: FitnessPart; kind: 'workout' | 'conditioning'; name: string; role: string; notes?: string }[]
    warnings: string[]
}

export interface TrainingPlansView {
    today: string
    plans: TrainingPlanView[]
}
