import { Schema, model, Document, Types } from 'mongoose'

export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/**
 * One item on a day's to-do list. Items nest: a child points at its parent and
 * always sits on the same day, so moving or copying a parent carries the whole
 * branch with it. `order` sorts siblings.
 */
export interface ITodo extends Document {
    user: Types.ObjectId
    date: string
    text: string
    notes?: string
    done: boolean
    doneAt?: Date
    /** Starred items sort first and show in the Today snapshot. */
    flagged: boolean
    parent?: Types.ObjectId | null
    order: number
    /** How many times the item has been pushed on to a later day. */
    rolled: number
    createdAt: Date
    updatedAt: Date
}

const todoSchema = new Schema<ITodo>(
    {
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        date: { type: String, required: true, match: DATE_PATTERN },
        text: { type: String, required: true, trim: true, maxlength: 500 },
        notes: { type: String, trim: true, maxlength: 4000 },
        done: { type: Boolean, default: false },
        doneAt: { type: Date },
        flagged: { type: Boolean, default: false },
        parent: { type: Schema.Types.ObjectId, ref: 'Todo', default: null },
        order: { type: Number, default: 0 },
        rolled: { type: Number, default: 0 },
    },
    { timestamps: true }
)

todoSchema.index({ user: 1, date: 1, parent: 1, order: 1 })
todoSchema.index({ user: 1, done: 1, date: 1 })

export default model<ITodo>('Todo', todoSchema)
