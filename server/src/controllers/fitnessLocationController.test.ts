import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import type { Response } from 'express'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import type { AuthRequest } from '../middleware/auth'
import FitnessLocation from '../models/FitnessLocation'
import FitnessPlanEntry from '../models/FitnessPlanEntry'
import Workout from '../models/Workout'
import { placeOnPlan } from '../lib/planPlacement'
import { createLocation, deleteLocation } from './fitnessLocationController'
import { copyWeek, createEntry, updateEntry } from './fitnessPlanController'

let mongo: MongoMemoryServer
beforeAll(async () => {
    mongo = await MongoMemoryServer.create()
    await mongoose.connect(mongo.getUri())
}, 120_000)
afterAll(async () => {
    await mongoose.disconnect()
    await mongo?.stop()
})

const userId = new Types.ObjectId().toHexString()
type Sent = { status: number; data: { _id: unknown; location?: unknown; color?: string } }

async function send(handler: (req: AuthRequest, res: Response) => Promise<unknown>, body: unknown, id?: string) {
    const sent = { status: 200 } as Sent
    const res = {
        status: (n: number) => ((sent.status = n), res),
        json: (v: { data: Sent['data'] }) => ((sent.data = v.data), res),
    } as unknown as Response
    await handler({ userId, body, params: { id } } as unknown as AuthRequest, res)
    return sent
}

let newhaven: string, corstorphine: string, legs: string
const locationOn = async (date: string) => {
    const e = await FitnessPlanEntry.findOne({ user: userId, date }).lean()
    return e?.location ? String(e.location) : null
}
const add = async (date: string, location?: string | null) =>
    String((await send(createEntry, { date, kind: 'workout', item: legs, part: 'evening', location })).data._id)

beforeEach(async () => {
    await Promise.all([FitnessLocation.deleteMany({}), FitnessPlanEntry.deleteMany({}), Workout.deleteMany({})])
    legs = String((await Workout.create({ user: userId, name: 'Legs' }))._id)
    const first = await send(createLocation, { name: ' Newhaven ' })
    const second = await send(createLocation, { name: 'Corstorphine' })
    expect(first.data.color).not.toBe(second.data.color)
    newhaven = String(first.data._id)
    corstorphine = String(second.data._id)
})

it('an entry keeps the location it was added with, and a copied week carries it', async () => {
    await add('2026-12-28', newhaven)
    await send(copyWeek, { from: '2026-12-28', to: '2027-01-04', kinds: ['workout'] })
    expect(await locationOn('2027-01-04')).toBe(newhaven)
})

it('placed without one, an item goes where it was last done on that weekday, else last done', async () => {
    await add('2026-12-28', newhaven) // Monday
    await add('2026-12-30', corstorphine) // Wednesday
    await placeOnPlan(userId, 'workout', [
        { itemId: legs, date: '2027-01-04', part: 'evening' },
        { itemId: legs, date: '2027-01-08', part: 'evening' },
    ])
    expect(await locationOn('2027-01-04')).toBe(newhaven)
    expect(await locationOn('2027-01-08')).toBe(corstorphine)
})

it('changes one entry, or that and every later one, and never an earlier one', async () => {
    await add('2026-12-28', newhaven)
    const middle = await add('2027-01-04', newhaven)
    await add('2027-01-11', newhaven)
    await send(updateEntry, { location: corstorphine }, middle)
    expect(await locationOn('2027-01-11')).toBe(newhaven)
    await send(updateEntry, { location: corstorphine, locationUpcoming: true }, middle)
    expect(await locationOn('2027-01-11')).toBe(corstorphine)
    expect(await locationOn('2026-12-28')).toBe(newhaven)
})

it('another user’s location is refused, and deleting one clears it from entries', async () => {
    const id = await add('2026-12-28', newhaven)
    const theirs = String((await FitnessLocation.create({ user: new Types.ObjectId(), name: 'Theirs' }))._id)
    expect((await send(updateEntry, { location: theirs }, id)).status).toBe(400)
    await send(deleteLocation, {}, newhaven)
    expect(await locationOn('2026-12-28')).toBeNull()
})
