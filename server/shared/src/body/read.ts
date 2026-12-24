import type { BodyFatMethod } from '../judging/types'

/** What get_body_log returns. */

export interface BodyReadingView {
    date: string
    weight_kg: number
    /** The smoothed weight on this day, kg. */
    trend_kg: number
    body_fat_pct?: number
    body_fat_method?: BodyFatMethod
    /** The smoothed body fat, on days with a reading. */
    trend_body_fat_pct?: number
    waist_cm?: number
    chest_cm?: number
    hips_cm?: number
    neck_cm?: number
    arm_left_cm?: number
    arm_right_cm?: number
    thigh_left_cm?: number
    thigh_right_cm?: number
    notes?: string
    /** Progress photos taken that day. */
    photos?: number
}

export interface BodyLogView {
    start: string
    end: string
    readings: BodyReadingView[]
    /** Smoothed weight change per week over the last four weeks, kg; negative is a loss. Null with too little data. */
    kg_per_week: number | null
    /** The fortnight ending on `end` and the one before it. */
    two_week_averages: { start: string; end: string; average_kg: number | null; readings: number }[]
    latest: { date: string; weight_kg: number; trend_kg: number; body_fat_pct?: number; body_fat_method?: BodyFatMethod } | null
}
