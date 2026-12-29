import type { GoalVerdict } from '../goals/read'
import type { GoalTier } from '../goals/tiers'

/** What get_weekly_review returns: the app's weekly review, plus goals, the next 14 days and drinking. */

interface Ratio {
    done: number
    of: number
}

export interface WeeklyReviewView {
    today: string
    /** Monday to Sunday reviewed. On a Sunday it is this week, and today still counts as to do. */
    week: { start: string; end: string; ends_today: boolean }
    /** 0–100 across training, food and weigh-ins, as the app scores them; null with nothing planned. */
    overall: number | null
    training: {
        score: number | null
        score_week_before: number | null
        sessions: Ratio
        strength: Ratio
        conditioning: Ratio
        skipped: number
        missed: number
        /** Logged with nothing planned. */
        extra: number
    }
    nutrition: {
        score: number | null
        score_week_before: number | null
        plan?: string
        calories: Ratio & { over: number; under: number; unlogged: number }
        protein: Ratio & { unlogged: number }
        meals: Ratio
        average?: { calories: number; target: number; protein: number; protein_target: number | null }
        /** Average eaten minus burned, over fully logged days with the watch's calories out. */
        balance?: { kcal: number; days: number }
    }
    body: {
        score: number | null
        weigh_ins: Ratio
        /** No weigh-in in the last 7 days, counted from today. */
        weigh_in_due: boolean
        latest?: { date: string; weight_kg: number; body_fat_pct?: number; body_fat_method?: string }
        /** kg a week from the trend, signed; the Plan's intended rate; and how they compare. */
        rate: { actual_kg_per_week: number | null; intended_kg_per_week: number | null; status: string }
    }
    /** Half year, full year, stretch, then supporting. */
    goals: {
        id: string
        name: string
        /** null is a supporting goal. */
        tier: GoalTier | null
        track: string
        verdict: GoalVerdict
        reason: string
        due: string | null
        next_checkpoint?: { label: string; due: string; target: string | null }
    }[]
    /** Every day from today for 14 days that has anything on it. */
    next_14_days: {
        date: string
        weekday: string
        training: { name: string; part: string; kind: string; skipped?: true }[]
        events: { title: string; time?: string; all_day: boolean; drinking?: true }[]
        /** Goal deadlines, race days and checkpoints falling on the day. */
        goals: string[]
        /** Nutrition Plans and training phases starting or ending. */
        plans: string[]
    }[]
    /** Calendar events marked as drinking. */
    alcohol: {
        this_month: { month: string; days: number; events: { date: string; title: string }[] }
        last_month: { month: string; days: number; events: { date: string; title: string }[] }
    }
    /** From the watch; null when it recorded no nights. */
    sleep: {
        week: { average_min: number; average: string; nights: number; short_nights: number } | null
        week_before: { average_min: number; average: string; nights: number; short_nights: number } | null
    }
    /** Everyday spending (bills and transfers left out), in £; null when the bank couldn't be read. */
    spending: { week: number; week_before: number } | null
    /** The one thing most worth changing, as the app picks it; null when nothing stands out. */
    focus: { title: string; reason: string } | null
    /** Parts that couldn't be read this time. */
    missing?: string[]
}
