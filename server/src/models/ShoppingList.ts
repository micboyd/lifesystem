import { Schema, model, Document, Types } from 'mongoose'

export const SHOPPING_KINDS = ['box', 'meal', 'food', 'item'] as const
export type ShoppingKind = (typeof SHOPPING_KINDS)[number]

/**
 * One thing added to the nutrition shopping list. A box carries its raw
 * ingredients for one batch (refreshed from the recipe whenever the list is
 * read), bought for `count` batches; a meal, a food or a typed-in `item` is
 * itself, `count` of them. The list the user shops from is all of these
 * merged into one line per ingredient name.
 */
export interface IShoppingGroup {
    id: string
    kind: ShoppingKind
    /** The meal or food it came from — none for a typed-in item. */
    ref?: Types.ObjectId
    name: string
    count: number
    /** A box's ingredients for one batch, or a meal's for one serving (a tray's: the whole tray), as last seen. */
    ingredients: { name: string; grams: number; items?: number }[]
    /** A tray meal: how many boxes its ingredients make. `count` is always in boxes. */
    batchOf?: number | null
}

/** One week's shopping list: one per user per week, the week by its Monday. */
export interface IShoppingList extends Document {
    user: Types.ObjectId
    groups: IShoppingGroup[]
    /** Lines in the basket, by lower-cased name. */
    ticked: string[]
    /** Lines already in the cupboard — not to buy — by the same key. */
    have: string[]
    /**
     * What Prep is cooking for: planner days, plus meals added by hand on top.
     * The meal groups are those days' meals (and the extras), counted.
     */
    prep?: { from: string; to: string; extras: { meal: Types.ObjectId; count: number }[] } | null
    /** The week it's for: its Monday, YYYY-MM-DD. */
    week: string
    /**
     * Changed by hand (or filled from the planner) at least once. An untouched
     * week's list is filled from that week's planner when it's opened.
     */
    touched: boolean
    createdAt: Date
    updatedAt: Date
}

const groupSchema = new Schema<IShoppingGroup>(
    {
        id: { type: String, required: true },
        kind: { type: String, enum: SHOPPING_KINDS, required: true },
        ref: { type: Schema.Types.ObjectId },
        name: { type: String, required: true, trim: true },
        count: { type: Number, default: 1, min: 1 },
        ingredients: {
            type: [new Schema({ name: String, grams: Number, items: Number }, { _id: false })],
            default: [],
        },
        batchOf: { type: Number, default: null },
    },
    { _id: false }
)

const shoppingListSchema = new Schema<IShoppingList>(
    {
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        groups: { type: [groupSchema], default: [] },
        ticked: { type: [String], default: [] },
        have: { type: [String], default: [] },
        prep: {
            type: new Schema(
                {
                    from: String,
                    to: String,
                    extras: {
                        type: [new Schema({ meal: Schema.Types.ObjectId, count: Number }, { _id: false })],
                        default: [],
                    },
                },
                { _id: false }
            ),
            default: null,
        },
        week: { type: String, required: true },
        touched: { type: Boolean, default: false },
    },
    { timestamps: true }
)

shoppingListSchema.index({ user: 1, week: 1 }, { unique: true })

export default model<IShoppingList>('ShoppingList', shoppingListSchema)
