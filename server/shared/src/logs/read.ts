/** What get_personal_bests returns. */

export interface LiftBestView {
    exercise: string
    heaviest?: { date: string; weight_kg: number; reps: number }
    best_e1rm?: { date: string; e1rm_kg: number; weight_kg: number; reps: number }
    best_volume?: { date: string; volume_kg: number }
    sessions: number
}

export interface RunBestView {
    distance: string
    distance_km: number
    time: string
    seconds: number
    pace_per_km: string
    date: string
    source: 'watch' | 'log'
}

export interface PersonalBestsView {
    since?: string
    lifts: LiftBestView[]
    /** The latest days a lift's heaviest set was beaten. */
    recent_prs: { exercise: string; date: string; weight_kg: number; reps: number; previous_kg: number }[]
    runs: RunBestView[]
    longest_run?: { date: string; distance_km: number; source: 'watch' | 'log' }
}
