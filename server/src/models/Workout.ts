import { Schema, model, Document, Types, Model } from 'mongoose'
import { softDeletePlugin, type SoftDeleteStatics } from '../lib/softDelete'
import type { Phased } from '../lib/phases'
import { WORKOUT_LEVELS, type WorkoutLevel } from '../lib/workoutLevel'

/** One exercise slot in a workout: a library exercise plus its prescribed volume. */
export interface IWorkoutExercise {
    exercise: Types.ObjectId
    /** Number of working sets, if prescribed. */
    sets?: number
    /** Reps per set — free-form to allow ranges/AMRAP, e.g. "8-12". */
    reps?: string
    /** Rest between sets — free-form, e.g. "90 sec", "2-3 min". */
    rest?: string
    /** Coaching cue for this line, e.g. "Keep 1-2 reps in reserve". */
    notes?: string
    /** Planned slot, in minutes from the start of the session (e.g. 15 → 30). */
    startMin?: number
    endMin?: number
    /** A sub-list of things to do within the line, ticked off one by one. */
    steps?: string[]
}

/**
 * A workout's library exercises (each with optional sets/reps) sit in three
 * ordered phases — warmUp, main, coolDown (Phased). Only main work counts toward
 * strength progress.
 */
export interface IWorkout extends Document, Phased<IWorkoutExercise> {
    user: Types.ObjectId
    name: string
    description: string
    /** Planned duration in minutes. 0 means "estimate it from the sets". */
    duration: number
    /** Pin this workout to the top of the week planner. */
    showInPlanner: boolean
    /** Kit to pack from home for it, e.g. "Lifting belt", "Neck harness". */
    bring: string[]
    /** How hard it is: easy, moderate or hard. Null when not set. */
    level?: WorkoutLevel | null
    /** Priority position in the library (lower = sooner). */
    order: number
    /** Import batch id if this record came from a bulk import (for undo). */
    importBatch?: string | null
    createdAt: Date
    updatedAt: Date
}

const workoutExerciseSchema = new Schema<IWorkoutExercise>(
    {
        exercise: { type: Schema.Types.ObjectId, ref: 'Exercise', required: true },
        sets: { type: Number, min: 0 },
        reps: { type: String, trim: true },
        rest: { type: String, trim: true },
        notes: { type: String, trim: true },
        startMin: { type: Number, min: 0 },
        endMin: { type: Number, min: 0 },
        steps: { type: [String], default: undefined },
    },
    { _id: false }
)

const workoutSchema = new Schema<IWorkout>(
    {
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        name: { type: String, required: true, trim: true },
        description: { type: String, default: '', trim: true },
        duration: { type: Number, default: 0, min: 0 },
        showInPlanner: { type: Boolean, default: false },
        bring: { type: [String], default: [] },
        warmUp: { type: [workoutExerciseSchema], default: [] },
        main: { type: [workoutExerciseSchema], default: [] },
        coolDown: { type: [workoutExerciseSchema], default: [] },
        level: { type: String, enum: [...WORKOUT_LEVELS, null], default: null },
        order: { type: Number, default: 0 },
        importBatch: { type: String, default: null },
    },
    { timestamps: true }
)

workoutSchema.index({ user: 1, order: 1 })
workoutSchema.index({ user: 1, importBatch: 1 })

// Deleting a workout only marks it deleted (lib/softDelete), so it can be put back.
workoutSchema.plugin(softDeletePlugin)

export default model<IWorkout, Model<IWorkout> & SoftDeleteStatics>('Workout', workoutSchema)
