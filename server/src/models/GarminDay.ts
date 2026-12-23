import { Schema, model, Document, Types } from 'mongoose'
import { ISO_DATE_PATTERN } from './DailyEnergy'

/**
 * One day of what the watch recorded, copied from Garmin for the long-term
 * trends and the coaching page: steps, calories, sleep in detail, resting heart
 * rate, HRV, readiness, stress, Body Battery, intensity minutes, training load
 * and Garmin's scores. At most one per
 * day per user. Every measure is optional — a day the watch stayed on the
 * charger overnight has steps but no sleep — and a missing one is unknown,
 * never zero.
 */
export interface IGarminDay extends Document {
    user: Types.ObjectId
    /** YYYY-MM-DD */
    date: string
    steps?: number
    /** Whole-day calories burned: resting plus active. */
    kcal?: number
    activeKcal?: number
    /** Minutes asleep. */
    sleepMin?: number
    /** Garmin's 0–100 sleep score, on watches that give one. */
    sleepScore?: number
    /** Beats per minute. */
    restingHr?: number
    deepMin?: number
    remMin?: number
    lightMin?: number
    awakeMin?: number
    sleepNeedMin?: number
    /** Minutes past midnight, wall clock. */
    bedtime?: number
    wakeTime?: number
    bbCharge?: number
    sleepResp?: number
    hrv?: number
    hrvWeek?: number
    hrvLow?: number
    hrvHigh?: number
    hrvStatus?: string
    readiness?: number
    stress?: number
    bbHigh?: number
    bbLow?: number
    modMin?: number
    vigMin?: number
    acuteLoad?: number
    chronicLoad?: number
    trainingStatus?: string
    endurance?: number
    hillScore?: number
    vo2max?: number
    race5k?: number
    createdAt: Date
    updatedAt: Date
}

const garminDaySchema = new Schema<IGarminDay>(
    {
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        date: { type: String, required: true, match: ISO_DATE_PATTERN },
        steps: { type: Number, min: 0 },
        kcal: { type: Number, min: 0 },
        activeKcal: { type: Number, min: 0 },
        sleepMin: { type: Number, min: 0 },
        sleepScore: { type: Number, min: 0 },
        restingHr: { type: Number, min: 0 },
        deepMin: { type: Number, min: 0 },
        remMin: { type: Number, min: 0 },
        lightMin: { type: Number, min: 0 },
        awakeMin: { type: Number, min: 0 },
        sleepNeedMin: { type: Number, min: 0 },
        bedtime: { type: Number, min: 0 },
        wakeTime: { type: Number, min: 0 },
        sleepResp: { type: Number, min: 0 },
        hrv: { type: Number, min: 0 },
        hrvWeek: { type: Number, min: 0 },
        hrvLow: { type: Number, min: 0 },
        hrvHigh: { type: Number, min: 0 },
        readiness: { type: Number, min: 0 },
        stress: { type: Number, min: 0 },
        bbHigh: { type: Number, min: 0 },
        bbLow: { type: Number, min: 0 },
        modMin: { type: Number, min: 0 },
        vigMin: { type: Number, min: 0 },
        acuteLoad: { type: Number, min: 0 },
        chronicLoad: { type: Number, min: 0 },
        endurance: { type: Number, min: 0 },
        hillScore: { type: Number, min: 0 },
        vo2max: { type: Number, min: 0 },
        race5k: { type: Number, min: 0 },
        // Overnight Body Battery change can, rarely, be negative.
        bbCharge: { type: Number },
        hrvStatus: { type: String },
        trainingStatus: { type: String },
    },
    { timestamps: true }
)

garminDaySchema.index({ user: 1, date: 1 }, { unique: true })

export default model<IGarminDay>('GarminDay', garminDaySchema)
