import { Schema, model, Document, Types, Model } from 'mongoose'
import { softDeletePlugin, type SoftDeleteFields, type SoftDeleteStatics } from '../lib/softDelete'

/** month is stored as "YYYY-MM" */
export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/

export interface IFinanceEntry extends Document, SoftDeleteFields {
    user: Types.ObjectId
    row: Types.ObjectId
    month: string
    amount: number
    createdAt: Date
    updatedAt: Date
}

const financeEntrySchema = new Schema<IFinanceEntry>(
    {
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        row: { type: Schema.Types.ObjectId, ref: 'FinanceRow', required: true },
        month: {
            type: String,
            required: true,
            validate: {
                validator: (v: string) => MONTH_PATTERN.test(v),
                message: 'month must be YYYY-MM',
            },
        },
        amount: { type: Number, required: true },
    },
    { timestamps: true }
)

// Deleting an entry (clearing a manual figure) only marks it deleted, so an
// import's "cleared so the plan's figure shows" can always be undone.
financeEntrySchema.plugin(softDeletePlugin)

financeEntrySchema.index({ user: 1, month: 1 })
// The unique key also covers soft-deleted entries; an upsert on it revives
// the deleted one (lib/softDelete), so the index needn't change.
financeEntrySchema.index({ user: 1, row: 1, month: 1 }, { unique: true })

export default model<IFinanceEntry, Model<IFinanceEntry> & SoftDeleteStatics>('FinanceEntry', financeEntrySchema)
