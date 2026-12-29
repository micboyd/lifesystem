import { Schema, model, Document, Types } from 'mongoose'
import { GOAL_TIERS, type GoalTier } from '@adminlife/shared'
import { servedBySchema, type IServedBy } from './FitnessGoal'

export const GOAL_STATUSES = ['active', 'completed', 'abandoned'] as const
export type GoalStatus = (typeof GOAL_STATUSES)[number]

export const PROGRESS_MODES = ['manual', 'auto'] as const
export type ProgressMode = (typeof PROGRESS_MODES)[number]

export interface IMilestone {
    _id: Types.ObjectId
    title: string
    completed: boolean
    order: number
    notes?: string
    /** YYYY-MM-DD the milestone is due. */
    dueDate?: string
    /** For a goal with a measure: the running total this milestone asks for. */
    targetValue?: number
}

/** One dated reading of a number goal. `value` is the running total on that day. */
export interface IMeasureEntry {
    _id?: Types.ObjectId
    date: string
    value: number
    note?: string
}

/** A number to reach, such as £ raised or app users. Progress comes from the latest entry. */
export interface IGoalMeasure {
    unit: string
    start: number
    target: number
    entries: IMeasureEntry[]
}

export interface IGoal extends Document {
    user: Types.ObjectId
    title: string
    description?: string
    targetDate?: string
    progress: number // 0–100
    status: GoalStatus
    milestones: IMilestone[]
    /** How `progress` is determined: 'manual' (slider) or 'auto' (derived from linked habits). */
    progressMode: ProgressMode
    /** Habits whose completion rate drives progress when progressMode is 'auto'. */
    linkedHabits: Types.ObjectId[]
    /** Window start (YYYY-MM-DD) for the consistency calculation. Defaults to the goal's creation date. */
    startDate?: string
    measure?: IGoalMeasure
    servedBy?: IServedBy
    /** How much it matters to the year, chosen by hand; none is a supporting goal. */
    goalTier?: GoalTier
    createdAt: Date
    updatedAt: Date
}

const milestoneSchema = new Schema<IMilestone>(
    {
        title: { type: String, required: true, trim: true },
        completed: { type: Boolean, default: false },
        order: { type: Number, default: 0 },
        notes: { type: String, trim: true },
        dueDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
        targetValue: { type: Number },
    },
    { _id: true }
)

const measureSchema = new Schema<IGoalMeasure>(
    {
        unit: { type: String, required: true, trim: true, maxlength: 40 },
        start: { type: Number, required: true, default: 0 },
        target: { type: Number, required: true },
        entries: {
            type: [
                new Schema<IMeasureEntry>(
                    {
                        date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
                        value: { type: Number, required: true },
                        note: { type: String, trim: true, maxlength: 400 },
                    },
                    { _id: true }
                ),
            ],
            default: [],
        },
    },
    { _id: false }
)

const goalSchema = new Schema<IGoal>(
    {
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        title: { type: String, required: true, trim: true },
        description: { type: String, trim: true },
        targetDate: { type: String },
        progress: { type: Number, default: 0, min: 0, max: 100 },
        status: { type: String, enum: GOAL_STATUSES, default: 'active' },
        milestones: { type: [milestoneSchema], default: [] },
        progressMode: { type: String, enum: PROGRESS_MODES, default: 'manual' },
        linkedHabits: { type: [{ type: Schema.Types.ObjectId, ref: 'HabitDef' }], default: [] },
        startDate: { type: String },
        measure: { type: measureSchema, default: undefined },
        servedBy: { type: servedBySchema, default: undefined },
        goalTier: { type: String, enum: GOAL_TIERS },
    },
    { timestamps: true }
)

export default model<IGoal>('Goal', goalSchema)
