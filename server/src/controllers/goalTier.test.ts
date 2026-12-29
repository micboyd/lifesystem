import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Response } from 'express'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import type { AuthRequest } from '../middleware/auth'
import FitnessGoal from '../models/FitnessGoal'
import Goal from '../models/Goal'
import { createFitnessGoal, updateFitnessGoal } from './fitnessGoalController'
import { createGoal, updateGoal } from './goalController'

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
type Handler = (req: AuthRequest, res: Response) => Promise<unknown>

async function send(handler: Handler, body: unknown, id?: string) {
    let sent: { data?: { _id: unknown } } = {}
    const res = { status: () => res, json: (v: typeof sent) => ((sent = v), res) } as unknown as Response
    await handler({ userId, body, params: { id } } as unknown as AuthRequest, res)
    return String(sent.data?._id)
}

const cases = [
    { name: 'a life goal', create: createGoal, update: updateGoal, body: { title: 'Raise £1,000' }, held: (id: string) => Goal.findById(id).lean() },
    {
        name: 'a fitness goal',
        create: createFitnessGoal,
        update: updateFitnessGoal,
        body: { kind: 'reps', exercise: 'Pull-up', reps: 5, startDate: '2027-01-01' },
        held: (id: string) => FitnessGoal.findById(id).lean(),
    },
]

describe.each(cases)('the app’s tier on $name', ({ create, update, body, held }) => {
    it('is set on add, kept when left out, ignored when unknown, and cleared by null', async () => {
        const id = await send(create, { ...body, goalTier: 'half_year' })
        expect(await held(id)).toMatchObject({ goalTier: 'half_year' })
        await send(update, { notes: 'x', description: 'x' }, id)
        await send(update, { goalTier: 'quarter' }, id)
        expect(await held(id)).toMatchObject({ goalTier: 'half_year' })
        await send(update, { goalTier: 'stretch' }, id)
        expect(await held(id)).toMatchObject({ goalTier: 'stretch' })
        await send(update, { goalTier: null }, id)
        expect(await held(id)).not.toHaveProperty('goalTier')
    })

    it('is optional', async () => {
        expect(await held(await send(create, body))).not.toHaveProperty('goalTier')
    })
})
