import { Schema, model, Document, Types, Model } from 'mongoose'
import { softDeletePlugin, type SoftDeleteStatics } from '../lib/softDelete'

export const MEAL_TYPES = ['breakfast', 'lunch', 'dinner', 'snack'] as const
export type MealType = (typeof MEAL_TYPES)[number]

export interface IMacros {
    calories: number
    protein: number
    carbs: number
    fat: number
}

/** One serving's worth: grams, or `items` for things bought by count (5 eggs), or both. */
export interface IMealIngredient {
    name: string
    grams: number
    items?: number
}

/** One thing that goes into a box when it's assembled: 300 g of the tray, 250 g rice. */
export interface IBoxPart {
    name: string
    grams: number
    /** An estimate (raw weights × a typical roasting loss) until it's been weighed. */
    approx?: boolean
}

/** The most boxes a tray (a batch) is split into. */
export const MAX_BATCH = 20

/**
 * A meal in the library: a name, which meals of the day it's for, and its
 * macros. A tray (`batchOf` set) is cooked in one go and split into that many
 * boxes: its macros are one box's, its ingredients the whole tray's.
 */
export interface IMeal extends Document {
    user: Types.ObjectId
    name: string
    /** Breakfast / lunch / dinner / snack — a meal can be more than one. */
    types: MealType[]
    macros: IMacros
    /** What goes into one serving — or, for a tray, the whole tray. What the shopping list buys. */
    ingredients: IMealIngredient[]
    /** A tray: how many boxes one makes. Null for a single meal. */
    batchOf?: number | null
    /**
     * Cooked ahead and portioned into boxes (Prep's Cook step), rather than made
     * fresh on the day. Either way it goes on the shopping list.
     */
    batchCook?: boolean
    /** A tray: what to weigh into each box, part by part. Empty for a single meal. */
    box: IBoxPart[]
    /** The recipe's steps, in order. Written for the amounts in `ingredients`. */
    method: string[]
    notes?: string
    order: number
    /** Set on meals added by a JSON import, so the last import can be undone. */
    importBatch?: string | null
    createdAt: Date
    updatedAt: Date
}

export const macrosSchema = new Schema<IMacros>(
    {
        calories: { type: Number, default: 0, min: 0 },
        protein: { type: Number, default: 0, min: 0 },
        carbs: { type: Number, default: 0, min: 0 },
        fat: { type: Number, default: 0, min: 0 },
    },
    { _id: false }
)

const mealSchema = new Schema<IMeal>(
    {
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        name: { type: String, required: true, trim: true },
        types: [{ type: String, enum: MEAL_TYPES }],
        macros: { type: macrosSchema, default: () => ({}) },
        ingredients: {
            type: [
                new Schema<IMealIngredient>(
                    { name: { type: String, trim: true }, grams: { type: Number, default: 0 }, items: Number },
                    { _id: false }
                ),
            ],
            default: [],
        },
        batchOf: { type: Number, min: 2, max: MAX_BATCH, default: null },
        batchCook: { type: Boolean, default: false },
        box: {
            type: [
                new Schema<IBoxPart>(
                    {
                        name: { type: String, trim: true },
                        grams: { type: Number, default: 0, min: 0 },
                        approx: Boolean,
                    },
                    { _id: false }
                ),
            ],
            default: [],
        },
        method: { type: [String], default: [] },
        notes: { type: String, trim: true },
        order: { type: Number, default: 0 },
        importBatch: { type: String, default: null },
    },
    { timestamps: true }
)

mealSchema.index({ user: 1, order: 1 })
mealSchema.index({ user: 1, importBatch: 1 })

// Deleting a meal only marks it deleted (lib/softDelete), so it can be put back.
mealSchema.plugin(softDeletePlugin)

export default model<IMeal, Model<IMeal> & SoftDeleteStatics>('Meal', mealSchema)
