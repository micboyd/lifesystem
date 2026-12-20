import { Schema, model, Document, Types } from 'mongoose'

/**
 * The last fitness snapshot read from Garmin for the coaching page: training
 * status, VO2 max, zones, scores, readiness and recent activities, as the
 * worker shaped them. One per user, replaced on each refresh, kept so the page
 * opens with figures straight away rather than waiting on Garmin.
 */
export interface IGarminSnapshot extends Document {
    user: Types.ObjectId
    data: Record<string, unknown>
    fetchedAt: Date
}

const garminSnapshotSchema = new Schema<IGarminSnapshot>(
    {
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
        data: { type: Schema.Types.Mixed, required: true },
        fetchedAt: { type: Date, required: true },
    },
    { timestamps: true, minimize: false }
)

export default model<IGarminSnapshot>('GarminSnapshot', garminSnapshotSchema)
