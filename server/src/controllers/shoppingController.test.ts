import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Response } from 'express'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import type { AuthRequest } from '../middleware/auth'
import { buyKey } from '../lib/ingredientNames'
import ShoppingList from '../models/ShoppingList'
import { addShoppingItem, deleteShoppingItem, getShopping, legacyWeek, tickShopping, weekOf } from './shoppingController'

describe('weekOf', () => {
    it('names a week by its Monday', () => {
        expect(weekOf('2026-12-23')).toBe('2026-12-21') // Wednesday
        expect(weekOf('2026-12-27')).toBe('2026-12-21') // Sunday ends the week
        expect(weekOf('2027-01-01')).toBe('2026-12-28') // across a year
    })
    it('is this week when none is given, or it is not a date', () => {
        expect(weekOf(undefined, '2026-12-23')).toBe('2026-12-21')
        expect(weekOf('next week', '2026-12-23')).toBe('2026-12-21')
        expect(weekOf(['2026-12-30'], '2026-12-23')).toBe('2026-12-21')
    })
})

describe('legacyWeek', () => {
    it('takes the week Prep was cooking for', () => {
        expect(legacyWeek({ prep: { from: '2026-12-15' }, updatedAt: new Date('2026-12-23T10:00:00Z') })).toBe('2026-12-14')
    })
    it('else the week it was last changed in', () => {
        expect(legacyWeek({ prep: null, updatedAt: new Date('2026-12-23T10:00:00Z') })).toBe('2026-12-21')
    })
})

describe('buyKey', () => {
    // The same cases are tested on the other side: ticks only stick if client and server agree.
    it('drops recipe notes, keeps what changes what you buy, and gives itself back', () => {
        for (const [name, key] of [
            ['Chicken breast (raw)', 'chicken breast'],
            ['Broccoli, small florets', 'broccoli'],
            ['Black beans (tin, drained)', 'black bean (tin)'],
            ['Peas, frozen', 'pea (frozen)'],
            ['Lean beef mince (5% fat)', 'lean beef mince (5% fat)'],
            ['High protein yogurt pot (200 g)', 'high protein yogurt pot (200 g)'],
        ]) {
            expect(buyKey(name)).toBe(key)
            expect(buyKey(key)).toBe(key)
        }
    })
})

describe('a week’s list', () => {
    let mongo: MongoMemoryServer
    const user = new mongoose.Types.ObjectId()
    const WEEK = '2027-01-04'
    interface Sent {
        week: string
        items: { id: string; name: string; count: number }[]
        got: { key: string; grams: number | null; qty: number | null }[]
    }
    async function call(fn: (req: AuthRequest, res: Response) => Promise<void>, body = {}, params = {}, week = WEEK): Promise<Sent> {
        let sent: unknown
        const res = { status: () => res, json: (b: { data: unknown }) => void (sent = b.data) } as unknown as Response
        await fn({ userId: String(user), query: { week }, body, params } as unknown as AuthRequest, res)
        return sent as Sent
    }

    beforeAll(async () => {
        mongo = await MongoMemoryServer.create()
        await mongoose.connect(mongo.getUri())
        await ShoppingList.syncIndexes()
    }, 120_000)
    afterAll(async () => {
        await mongoose.disconnect()
        await mongo?.stop()
    })

    it('keeps every tick when they come all at once, on a list that doesn’t exist yet', async () => {
        const names = Array.from({ length: 20 }, (_, n) => `thing ${n}x`)
        await Promise.all(names.map((key) => call(tickShopping, { key, done: true, grams: 10, qty: 0 })))
        const { got } = await call(getShopping)
        expect(got.map((g) => g.key).sort()).toEqual([...names].sort())
        await Promise.all(names.map((key) => call(tickShopping, { key, done: false })))
        expect((await call(getShopping)).got).toEqual([])
    })

    it('ticking again replaces the amount', async () => {
        await call(tickShopping, { key: 'chicken breast', done: true, grams: 1000, qty: 0 })
        const { got } = await call(tickShopping, { key: 'chicken breast', done: true, grams: 1500, qty: 0 })
        expect(got).toEqual([{ key: 'chicken breast', grams: 1500, qty: 0 }])
    })

    it('adds, counts and removes typed-in things, in their own week only', async () => {
        await call(addShoppingItem, { name: 'Foil' })
        const { items } = await call(addShoppingItem, { name: 'foil' })
        expect(items).toMatchObject([{ name: 'Foil', count: 2 }])
        expect((await call(getShopping, {}, {}, '2027-01-11')).items).toEqual([])
        expect((await call(deleteShoppingItem, {}, { id: items[0].id })).items).toEqual([])
    })

    it('carries over ticks from before, and leaves the old meals out', async () => {
        const week = '2026-12-21'
        await ShoppingList.create({
            user,
            week,
            ticked: ['chicken breast (raw)'],
            have: ['black beans (tin, drained)'],
            groups: [
                { id: 'm', kind: 'meal', name: 'Curry', count: 2, ingredients: [] },
                { id: 'i', kind: 'item', name: 'Milk', count: 1, ingredients: [] },
            ],
        })
        const list = await call(getShopping, {}, {}, week)
        expect(list.got.map((g) => g.key)).toEqual(['chicken breast', 'black bean (tin)'])
        expect(list.items.map((i) => i.name)).toEqual(['Milk'])
        expect((await call(tickShopping, { key: 'chicken breast', done: false }, {}, week)).got.map((g) => g.key)).toEqual(['black bean (tin)'])
    })
})
