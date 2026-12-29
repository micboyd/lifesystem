import { Schema, model, Document, Types } from 'mongoose'
import { FITNESS_LOCATION_COLOURS } from '@adminlife/shared'

/** Colours a location's pill can take on the planner. */
export const FITNESS_LOCATION_COLORS = FITNESS_LOCATION_COLOURS
export type FitnessLocationColor = (typeof FITNESS_LOCATION_COLORS)[number]

/**
 * Somewhere the user trains, e.g. "Newhaven" or "Corstorphine". Kept in the
 * main settings; each planner entry points at one, and its card shows the
 * name on the location's colour.
 */
export interface IFitnessLocation extends Document {
    user: Types.ObjectId
    name: string
    color: FitnessLocationColor
    createdAt: Date
    updatedAt: Date
}

const fitnessLocationSchema = new Schema<IFitnessLocation>(
    {
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        name: { type: String, required: true, trim: true, maxlength: 40 },
        color: { type: String, enum: FITNESS_LOCATION_COLORS, default: 'blue' },
    },
    { timestamps: true }
)

export default model<IFitnessLocation>('FitnessLocation', fitnessLocationSchema)
