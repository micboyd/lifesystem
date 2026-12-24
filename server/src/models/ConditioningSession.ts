import { Schema, model, Document, Types, Model } from 'mongoose'
import { softDeletePlugin, type SoftDeleteStatics } from '../lib/softDelete'
import type { Phased } from '../lib/phases'
import { SESSION_DAY_ROLES, WORKOUT_LEVELS, type SessionDayRole, type WorkoutLevel } from '../lib/workoutLevel'
import type { WatchStep } from '../lib/watchSteps'
import type { IRepEffort, ISessionRep } from '../lib/sessionReps'

export const CONDITIONING_CATEGORIES = [
    'HIIT',
    'Cardio',
    'Endurance',
    'Mobility',
    'Recovery',
] as const
export type ConditioningCategory = (typeof CONDITIONING_CATEGORIES)[number]

/** One step within a phase, e.g. "Walk 5 min" or "6 x 90s jog". */
export interface ISessionPart {
    name: string
    detail?: string
    /** If set, this part is an interval block to tick off — the number of rounds to complete. */
    rounds?: number
    /** What one round is called, e.g. "round", "interval", "rep". Defaults to "round". */
    roundLabel?: string
    /** Optional per-round info shown under each rep on the counter. */
    roundDetails?: string[]
    /** Optional duration (seconds) of each rep — enables clock timestamps on the counter. */
    roundSeconds?: number[]
    /** Optional clock offset (seconds) when the first rep begins, e.g. after a warm-up. */
    startAtSec?: number
    /** Planned slot, in minutes from the start of the session (e.g. 15 → 30). */
    startMin?: number
    endMin?: number
    /** A sub-list of things to do within the part, ticked off one by one. */
    steps?: string[]
    /**
     * The section's reps, one entry each (lib/sessionReps.ts). When present,
     * rounds / roundDetails / roundSeconds are worked out from them.
     */
    reps?: ISessionRep[]
}

/** A session's parts sit in three ordered phases: warmUp, main, coolDown (Phased). */
export interface IConditioningSession extends Document, Phased<ISessionPart> {
    user: Types.ObjectId
    name: string
    /** Planned duration in minutes. */
    duration: number
    category: ConditioningCategory
    /** The user's own category (ConditioningGroup), e.g. Running or Rugby. */
    group?: Types.ObjectId | null
    /** What the session is for, e.g. "Build aerobic base". */
    purpose?: string
    /** Guidance on how / when to run the session. */
    howToUse?: string
    /** Setup to lay out before starting, one line each — e.g. where the cones go. */
    helpers: string[]
    /**
     * Optional steps for a watch workout, written by the plan. Without them the
     * steps are derived from the parts (lib/watchSteps.ts). Validated on import.
     */
    watchSteps?: WatchStep[]
    /** How hard it is: easy, moderate or hard. Null when not set. */
    level?: WorkoutLevel | null
    /** A match or club training: always a hard day for nutrition. Unset on ordinary sessions. */
    dayRole?: SessionDayRole | null
    /** Priority position in the library (lower = sooner). */
    order: number
    /** Import batch id if this record came from a bulk import (for undo). */
    importBatch?: string | null
    createdAt: Date
    updatedAt: Date
}

const effortFields = {
    do: { type: String, required: true, trim: true },
    seconds: { type: Number, min: 0 },
    metres: { type: Number, min: 0 },
    count: { type: Number, min: 0 },
    speed: { type: String, trim: true },
    pace: { type: String, trim: true },
    incline: { type: String, trim: true },
    effort: { type: String, trim: true },
    note: { type: String, trim: true },
}

const restSchema = new Schema<IRepEffort>(effortFields, { _id: false })
const repSchema = new Schema<ISessionRep>(
    { ...effortFields, rest: { type: restSchema, default: undefined } },
    { _id: false }
)

const partSchema = new Schema<ISessionPart>(
    {
        name: { type: String, required: true, trim: true },
        detail: { type: String, trim: true },
        rounds: { type: Number, min: 1 },
        roundLabel: { type: String, trim: true },
        roundDetails: { type: [String], default: undefined },
        roundSeconds: { type: [Number], default: undefined },
        startAtSec: { type: Number, min: 0 },
        startMin: { type: Number, min: 0 },
        endMin: { type: Number, min: 0 },
        steps: { type: [String], default: undefined },
        reps: { type: [repSchema], default: undefined },
    },
    { _id: false }
)

const conditioningSessionSchema = new Schema<IConditioningSession>(
    {
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        name: { type: String, required: true, trim: true },
        duration: { type: Number, default: 0, min: 0 },
        category: { type: String, enum: CONDITIONING_CATEGORIES, default: 'HIIT' },
        group: { type: Schema.Types.ObjectId, ref: 'ConditioningGroup', default: null },
        purpose: { type: String, trim: true },
        warmUp: { type: [partSchema], default: [] },
        main: { type: [partSchema], default: [] },
        coolDown: { type: [partSchema], default: [] },
        howToUse: { type: String, trim: true },
        helpers: { type: [String], default: [] },
        watchSteps: { type: Schema.Types.Mixed, default: undefined },
        level: { type: String, enum: [...WORKOUT_LEVELS, null], default: null },
        dayRole: { type: String, enum: [...SESSION_DAY_ROLES, null] },
        order: { type: Number, default: 0 },
        importBatch: { type: String, default: null },
    },
    { timestamps: true }
)

conditioningSessionSchema.index({ user: 1, order: 1 })
conditioningSessionSchema.index({ user: 1, importBatch: 1 })

// Deleting a session only marks it deleted (lib/softDelete), so it can be put back.
conditioningSessionSchema.plugin(softDeletePlugin)

export default model<IConditioningSession, Model<IConditioningSession> & SoftDeleteStatics>('ConditioningSession', conditioningSessionSchema)
