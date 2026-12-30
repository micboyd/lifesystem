import { Response } from 'express'
import { randomUUID } from 'crypto'
import { AuthRequest } from '../middleware/auth'
import ShoppingList, { type IShoppingGot, type IShoppingList } from '../models/ShoppingList'
import { buyKey } from '../lib/ingredientNames'
import { mondayOf } from './timeboxController'

/**
 * The nutrition shopping lists — one per user per week, named by the week's
 * Monday (`?week=YYYY-MM-DD` on every call; this week if it's left out).
 *
 * What the week's meals need isn't kept here: the client works it out from the
 * planner, so the list can't fall behind it. This holds only what you've done:
 * the lines you've ticked and the things you've typed in. Every change is a
 * single atomic update, so ticking quickly (or on two devices) loses nothing.
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** The week asked for (any day in it, as its Monday), or this one. */
export function weekOf(value: unknown, today = new Date().toISOString().slice(0, 10)): string {
    return mondayOf(typeof value === 'string' && DATE.test(value) ? value : today)
}

/**
 * The week a list from before lists were weekly belongs to: the days Prep was
 * cooking for, else the week it was last changed in.
 */
export function legacyWeek(list: { prep?: { from?: string } | null; updatedAt?: Date }): string {
    const from = list.prep?.from
    if (from && DATE.test(from)) return mondayOf(from)
    return weekOf(undefined, (list.updatedAt ?? new Date()).toISOString().slice(0, 10))
}

const where = (req: AuthRequest) => ({ user: req.userId!, week: weekOf(req.query.week) })

/** The week's list, or null if nothing's been done to it. Ticks from before amounts were kept are moved over. */
async function read(req: AuthRequest): Promise<IShoppingList | null> {
    const list = await ShoppingList.findOne(where(req))
    const old = [...(list?.ticked ?? []), ...(list?.have ?? [])]
    if (!list || old.length === 0) return list
    const keys = [...new Set(old.map(buyKey))].filter((key) => key && !list.got.some((g) => g.key === key))
    return ShoppingList.findOneAndUpdate(
        // Only while they're still there, so two reads at once can't move them twice.
        { _id: list._id, $or: [{ 'ticked.0': { $exists: true } }, { 'have.0': { $exists: true } }] },
        { $push: { got: { $each: keys.map((key) => ({ key, grams: null, qty: null })) } }, $set: { ticked: [], have: [] } },
        { new: true }
    ).then((moved) => moved ?? ShoppingList.findOne(where(req)))
}

/** The week's list, made if it's new. */
async function ensure(req: AuthRequest): Promise<IShoppingList> {
    const list = await read(req)
    if (list) return list
    const make = () => ShoppingList.findOneAndUpdate(where(req), { $setOnInsert: { groups: [], got: [] } }, { upsert: true, new: true })
    try {
        return (await make())! // an upsert always answers
    } catch (err) {
        // Two first changes at once: the other one made it.
        if ((err as { code?: number }).code === 11000) return (await make())!
        throw err
    }
}

/** How far back "you may still have this" looks. */
const RECENT_WEEKS = 12

/** What was sorted on the lists of the weeks before, and the latest week each was. */
async function recentlyGot(req: AuthRequest): Promise<{ key: string; week: string }[]> {
    const { user, week } = where(req)
    const from = new Date(`${week}T00:00:00Z`)
    from.setUTCDate(from.getUTCDate() - RECENT_WEEKS * 7)
    const lists = await ShoppingList.find({ user, week: { $gte: from.toISOString().slice(0, 10), $lt: week } })
        .select('week got ticked have')
        .sort({ week: 1 })
        .lean()
    // Oldest first, so the latest week wins. Lists not opened since may still have the older kind of tick.
    const latest = new Map<string, string>()
    for (const l of lists) for (const key of [...(l.got ?? []).map((g) => g.key), ...[...(l.ticked ?? []), ...(l.have ?? [])].map(buyKey)]) if (key) latest.set(key, l.week)
    return [...latest].map(([key, week]) => ({ key, week }))
}

async function send(req: AuthRequest, res: Response) {
    const [list, recent] = await Promise.all([read(req), recentlyGot(req)])
    res.json({
        message: 'OK',
        data: {
            week: weekOf(req.query.week),
            items: (list?.groups ?? []).filter((g) => g.kind === 'item').map(({ id, name, count }) => ({ id, name, count })),
            got: (list?.got ?? []).map(({ key, grams, qty }) => ({ key, grams, qty })),
            recent,
        },
    })
}

/** GET /api/shopping?week= — what's been ticked and typed in for that week. */
export async function getShopping(req: AuthRequest, res: Response) {
    await send(req, res)
}

const amount = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)

/**
 * POST /api/shopping/tick { key, done, grams?, qty? } — a line sorted, with
 * how much of it the week needs just now, or back on the list.
 */
export async function tickShopping(req: AuthRequest, res: Response) {
    const { key: name, done, grams, qty } = req.body ?? {}
    const key = typeof name === 'string' ? buyKey(name) : ''
    if (!key || typeof done !== 'boolean') {
        res.status(400).json({ message: 'key and done are required' })
        return
    }
    const { _id } = await ensure(req)
    await ShoppingList.updateOne({ _id }, { $pull: { got: { key } } })
    if (done) {
        const got: IShoppingGot = { key, grams: amount(grams), qty: amount(qty) }
        await ShoppingList.updateOne({ _id, 'got.key': { $ne: key } }, { $push: { got } })
    }
    await send(req, res)
}

/** POST /api/shopping/items { name } — something typed in (again: one more of it). */
export async function addShoppingItem(req: AuthRequest, res: Response) {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 200) : ''
    if (!name) {
        res.status(400).json({ message: 'name is required' })
        return
    }
    const list = await ensure(req)
    const had = list.groups.find((g) => g.kind === 'item' && buyKey(g.name) === buyKey(name))
    if (had) await ShoppingList.updateOne({ _id: list._id, 'groups.id': had.id }, { $inc: { 'groups.$.count': 1 } })
    else await ShoppingList.updateOne({ _id: list._id }, { $push: { groups: { id: randomUUID(), kind: 'item', name, count: 1, ingredients: [] } } })
    await send(req, res)
}

/** DELETE /api/shopping/items/:id — a typed-in thing off the list. */
export async function deleteShoppingItem(req: AuthRequest, res: Response) {
    await ShoppingList.updateOne(where(req), { $pull: { groups: { id: req.params.id, kind: 'item' } } })
    await send(req, res)
}
