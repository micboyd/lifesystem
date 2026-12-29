import { Schema, model, Document, Types } from 'mongoose'

export const SHOPPING_KINDS = ['box', 'meal', 'food', 'item'] as const
export type ShoppingKind = (typeof SHOPPING_KINDS)[number]

/**
 * One thing kept on a list. Only typed-in `item`s are used now: what the meals
 * need is worked out from the planner each time, never stored. Lists from
 * before may still hold the other kinds; they're left alone and not read.
 */
export interface IShoppingGroup {
    id: string
    kind: ShoppingKind
    ref?: Types.ObjectId
    name: string
    count: number
    ingredients: { name: string; grams: number; items?: number }[]
    batchOf?: number | null
}

/**
 * A line that's sorted, and how much of it the week needed when it was ticked.
 * If the planner comes to need more, the client asks for the difference. No
 * amounts (ticks from before they were kept): sorted, whatever it needs.
 */
export interface IShoppingGot {
    key: string
    grams: number | null
    qty: number | null
}

/** What you've done to one week's shopping: one per user per week, the week by its Monday. */
export interface IShoppingList extends Document {
    user: Types.ObjectId
    groups: IShoppingGroup[]
    got: IShoppingGot[]
    /** From before `got`: line names in the basket, and already in the cupboard. Moved into `got` when read. */
    ticked: string[]
    have: string[]
    /** From when Prep filled the list. Only read to date lists from before they were weekly. */
    prep?: { from: string; to: string; extras: { meal: Types.ObjectId; count: number }[] } | null
    /** The week it's for: its Monday, YYYY-MM-DD. */
    week: string
    /** From when lists were filled from the planner once. No longer read. */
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
        got: {
            type: [new Schema<IShoppingGot>({ key: { type: String, required: true }, grams: { type: Number, default: null }, qty: { type: Number, default: null } }, { _id: false })],
            default: [],
        },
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
