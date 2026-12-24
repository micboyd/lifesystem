import { Schema, model, Document, Types } from 'mongoose'

/**
 * How one ingredient is sold: "a head of broccoli is about 380 g", "a tin is
 * 400 g". The shopping list divides a line's grams by it to say how many to
 * pick up ("≈ 3 heads"). One per ingredient per user, shared by every recipe.
 */
export interface IIngredientUnit extends Document {
    user: Types.ObjectId
    /** The shopping list's line key for it: lower case, last word singular ("broccoli", "red onion"). */
    key: string
    /** How it's shown: "Broccoli". */
    name: string
    /** What one is called: "head", "bag", "tin". */
    unit: string
    /** About how much one weighs. */
    grams: number
    createdAt: Date
    updatedAt: Date
}

const ingredientUnitSchema = new Schema<IIngredientUnit>(
    {
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        key: { type: String, required: true, trim: true },
        name: { type: String, required: true, trim: true },
        unit: { type: String, required: true, trim: true },
        grams: { type: Number, required: true, min: 1 },
    },
    { timestamps: true }
)

ingredientUnitSchema.index({ user: 1, key: 1 }, { unique: true })

export default model<IIngredientUnit>('IngredientUnit', ingredientUnitSchema)
