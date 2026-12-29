import { Schema, model, Document, Types } from 'mongoose'
import { BLOCK_NAME_MAX, BLOCK_NOTE_MAX } from '@adminlife/shared'
import { CALENDAR_COLORS, type CalendarColor } from './Calendar'

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/**
 * What a stretch of time is for: "Rugby and running base", 4 January to
 * 30 April. A label with a note, linked to nothing. A user's blocks never
 * overlap (checked in imports/blocks); gaps between them are fine.
 */
export interface IBlock extends Document {
    user: Types.ObjectId
    name: string
    /** Calendar days (YYYY-MM-DD), both included. */
    startDate: string
    endDate: string
    color: CalendarColor
    note?: string
    createdAt: Date
    updatedAt: Date
}

const blockSchema = new Schema<IBlock>(
    {
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        name: { type: String, required: true, trim: true, maxlength: BLOCK_NAME_MAX },
        startDate: { type: String, required: true, match: DAY_PATTERN },
        endDate: { type: String, required: true, match: DAY_PATTERN },
        color: { type: String, required: true, enum: CALENDAR_COLORS, default: 'neutral' },
        note: { type: String, trim: true, maxlength: BLOCK_NOTE_MAX },
    },
    { timestamps: true }
)

blockSchema.index({ user: 1, startDate: 1 })

export default model<IBlock>('Block', blockSchema)
