import { Schema, model, Document, Types } from 'mongoose'
import { CONDITIONING_CATEGORIES, ConditioningCategory } from './ConditioningSession'

/**
 * A record that a conditioning session was completed. Name and category are
 * snapshotted from the library session at log time, so the record survives the
 * library session being edited or deleted.
 */
/** How many rounds of one counted part were completed, snapshotted at log time. */
export interface IRoundProgress {
    name: string
    done: number
    target: number
}

/** One part's planned slot and when it was tapped completed, snapshotted at log time. */
export interface ICheckpoint {
    name: string
    startMin?: number
    endMin?: number
    /** When it was tapped completed; absent if it wasn't. */
    completedAt?: Date
}

export interface IConditioningLog extends Document {
    user: Types.ObjectId
    /** Library session this came from, if any. Null once that session is deleted. */
    session: Types.ObjectId | null
    name: string
    category: ConditioningCategory
    /** The user's category its session had, kept once that session is deleted (lib/unlinkSessionLogs). */
    group?: Types.ObjectId | null
    /** YYYY-MM-DD — the day it was completed. */
    date: string
    /** Actual minutes spent. */
    duration: number
    /** A run's distance in km, typed in or sent by Claude. Watch runs keep theirs on the GarminActivity. */
    distanceKm?: number
    /** A run's time to the second, for pace; `duration` stays the minutes. */
    durationSec?: number
    /** Rate of perceived exertion, 1 (easy) – 10 (max). */
    rpe?: number
    /** Completed rounds for each counted part, if any were tracked. */
    rounds?: IRoundProgress[]
    /** Each part's slot against when it was tapped completed. */
    checkpoints?: ICheckpoint[]
    notes?: string
    /** The Garmin activity this was run as, once one is linked. */
    garminActivity?: Types.ObjectId | null
    /** Logged in the app, or made from a Garmin activity when nothing was logged. */
    source?: 'manual' | 'garmin'
    createdAt: Date
    updatedAt: Date
}

const roundProgressSchema = new Schema<IRoundProgress>(
    {
        name: { type: String, required: true, trim: true },
        done: { type: Number, required: true, min: 0 },
        target: { type: Number, required: true, min: 1 },
    },
    { _id: false }
)

const checkpointSchema = new Schema<ICheckpoint>(
    {
        name: { type: String, required: true, trim: true },
        startMin: { type: Number, min: 0 },
        endMin: { type: Number, min: 0 },
        completedAt: { type: Date },
    },
    { _id: false }
)

const conditioningLogSchema = new Schema<IConditioningLog>(
    {
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        session: { type: Schema.Types.ObjectId, ref: 'ConditioningSession', default: null },
        name: { type: String, required: true, trim: true },
        category: { type: String, enum: CONDITIONING_CATEGORIES, default: 'HIIT' },
        group: { type: Schema.Types.ObjectId, ref: 'ConditioningGroup', default: null },
        date: { type: String, required: true },
        duration: { type: Number, default: 0, min: 0 },
        distanceKm: { type: Number, min: 0 },
        durationSec: { type: Number, min: 0 },
        rpe: { type: Number, min: 1, max: 10 },
        rounds: { type: [roundProgressSchema], default: undefined },
        checkpoints: { type: [checkpointSchema], default: undefined },
        notes: { type: String, trim: true },
        garminActivity: { type: Schema.Types.ObjectId, ref: 'GarminActivity', default: null },
        source: { type: String, enum: ['manual', 'garmin'], default: 'manual' },
    },
    { timestamps: true }
)

conditioningLogSchema.index({ user: 1, date: -1 })

export default model<IConditioningLog>('ConditioningLog', conditioningLogSchema)
