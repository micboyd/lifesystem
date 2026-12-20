import { Schema, model, Document, Types } from 'mongoose'

/**
 * What a fitness goal measures. Each kind reads one kind of record the app
 * already keeps, so progress fills itself in:
 *  - lift       a weight for a number of reps on one exercise (workout logs)
 *  - reps       a number of reps in one set of one exercise (workout logs)
 *  - run        a distance, optionally inside a time (Garmin runs)
 *  - frequency  N sessions a week, for W weeks in a row (all logs)
 *  - total      a running total by the deadline: sessions, minutes or km
 *  - restingHr  a 7-day average resting heart rate at or under a figure (watch)
 *  - coach      a Coach area (sleep, VO2 max…) reaching a level, with dated
 *               checkpoints on the way (judged against the Coach report)
 */
export const FITNESS_GOAL_KINDS = ['lift', 'reps', 'run', 'frequency', 'total', 'restingHr', 'coach'] as const
export type FitnessGoalKind = (typeof FITNESS_GOAL_KINDS)[number]

/** Which sessions count, for frequency and total goals. */
export const FITNESS_GOAL_SCOPES = ['any', 'strength', 'conditioning', 'group'] as const
export type FitnessGoalScope = (typeof FITNESS_GOAL_SCOPES)[number]

export const FITNESS_GOAL_METRICS = ['sessions', 'minutes', 'runKm'] as const
export type FitnessGoalMetric = (typeof FITNESS_GOAL_METRICS)[number]

export const COACH_TIERS = ['Poor', 'Fair', 'Good', 'Excellent'] as const
export type CoachTier = (typeof COACH_TIERS)[number]
export const COACH_PACES = ['full', 'half'] as const

export interface CoachGoalStage {
    tier: Exclude<CoachTier, 'Poor'>
    target: string
    due: string
    steps: string[]
}

export interface IFitnessGoal extends Document {
    user: Types.ObjectId
    /** Optional: the page writes one from the numbers when it's blank. */
    name?: string
    kind: FitnessGoalKind
    exercise?: string
    weightKg?: number
    reps?: number
    distanceKm?: number
    /** Target time for a run goal, minutes. */
    timeMin?: number
    /** Sessions a week, for frequency goals. */
    perWeek?: number
    /** Weeks in a row, for frequency goals. */
    weeks?: number
    scope?: FitnessGoalScope
    /** A conditioning category (ConditioningGroup id) when scope is "group". */
    group?: Types.ObjectId | null
    metric?: FitnessGoalMetric
    /** The amount a total goal adds up to. */
    amount?: number
    bpm?: number
    /** Coach goals: the area key, its name, the level to reach and the level it started at. */
    area?: string
    areaTitle?: string
    tier?: Exclude<CoachTier, 'Poor'>
    fromTier?: CoachTier
    targetText?: string
    /** Weeks to the level when the goal was made. */
    startWeeks?: number
    pace?: (typeof COACH_PACES)[number]
    process?: CoachGoalStage[]
    /** YYYY-MM-DD — logs from this day on count. */
    startDate: string
    /** YYYY-MM-DD — optional. */
    deadline?: string | null
    /** YYYY-MM-DD — stamped the first time the goal is seen to be met. */
    achievedAt?: string | null
    /** What met it, in words: "100 kg × 5", "5 km in 24:52". */
    achievedNote?: string
    notes?: string
    createdAt: Date
    updatedAt: Date
}

const fitnessGoalSchema = new Schema<IFitnessGoal>(
    {
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        name: { type: String, trim: true, maxlength: 120 },
        kind: { type: String, enum: FITNESS_GOAL_KINDS, required: true },
        exercise: { type: String, trim: true, maxlength: 120 },
        weightKg: { type: Number, min: 0 },
        reps: { type: Number, min: 1 },
        distanceKm: { type: Number, min: 0 },
        timeMin: { type: Number, min: 0 },
        perWeek: { type: Number, min: 1, max: 14 },
        weeks: { type: Number, min: 1, max: 104 },
        scope: { type: String, enum: FITNESS_GOAL_SCOPES },
        group: { type: Schema.Types.ObjectId, ref: 'ConditioningGroup', default: null },
        metric: { type: String, enum: FITNESS_GOAL_METRICS },
        amount: { type: Number, min: 0 },
        bpm: { type: Number, min: 25, max: 120 },
        area: { type: String, trim: true, maxlength: 40 },
        areaTitle: { type: String, trim: true, maxlength: 80 },
        tier: { type: String, enum: COACH_TIERS.slice(1) },
        fromTier: { type: String, enum: COACH_TIERS },
        targetText: { type: String, trim: true, maxlength: 200 },
        startWeeks: { type: Number, min: 0, max: 1000 },
        pace: { type: String, enum: COACH_PACES },
        process: {
            type: [
                {
                    _id: false,
                    tier: { type: String, enum: COACH_TIERS.slice(1), required: true },
                    target: { type: String, trim: true, maxlength: 200 },
                    due: { type: String, match: /^\d{4}-\d{2}-\d{2}$/, required: true },
                    steps: { type: [{ type: String, trim: true, maxlength: 400 }], default: [] },
                },
            ],
            default: undefined,
        },
        startDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
        deadline: { type: String, default: null, match: /^\d{4}-\d{2}-\d{2}$/ },
        achievedAt: { type: String, default: null, match: /^\d{4}-\d{2}-\d{2}$/ },
        achievedNote: { type: String, trim: true, maxlength: 200 },
        notes: { type: String, trim: true, maxlength: 2000 },
    },
    { timestamps: true }
)

export default model<IFitnessGoal>('FitnessGoal', fitnessGoalSchema)
