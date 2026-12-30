import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Response } from 'express'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import type { AuthRequest } from '../middleware/auth'
import ConditioningSession from '../models/ConditioningSession'
import { updateSession } from './conditioningController'

let mongo: MongoMemoryServer
beforeAll(async () => {
    mongo = await MongoMemoryServer.create()
    await mongoose.connect(mongo.getUri())
}, 120_000)
afterAll(async () => {
    await mongoose.disconnect()
    await mongo?.stop()
})

const user = new Types.ObjectId()
const watchSteps = [{ type: 'run', label: 'Run', end: { kind: 'distance', metres: 400 } }]

async function edit(body: unknown) {
    const s = await ConditioningSession.create({
        user,
        name: 'Intervals',
        duration: 10,
        category: 'HIIT',
        purpose: 'Speed',
        main: [{ name: 'Run', startMin: 0, endMin: 10, reps: [{ do: 'Run', seconds: 600 }] }],
        watchSteps,
        order: 0,
    })
    const res = { status: () => res, json: () => res } as unknown as Response
    await updateSession(
        { userId: user.toHexString(), params: { id: String(s._id) }, body } as unknown as AuthRequest,
        res
    )
    return (await ConditioningSession.findById(s._id).lean())!
}

describe('editing a session', () => {
    it('saves new reps, works out the counter from them and drops the old watch steps', async () => {
        const rep = { do: 'Run', seconds: 60, rest: { do: 'Walk', seconds: 30 } }
        const saved = await edit({
            purpose: '',
            warmUp: [],
            main: [{ name: 'Run', startMin: 0, endMin: 3, reps: [rep, rep] }],
            coolDown: [],
        })
        expect(saved.main[0]).toMatchObject({ reps: [rep, rep], rounds: 2, roundSeconds: [90, 90], endMin: 3 })
        expect(saved.watchSteps).toBeUndefined()
        expect(saved.purpose ?? '').toBe('')
    })

    it('leaves the sections and watch steps alone when only the details change', async () => {
        const saved = await edit({ name: 'Renamed' })
        expect(saved.name).toBe('Renamed')
        expect(saved.main[0].reps).toHaveLength(1)
        expect(saved.watchSteps).toEqual(watchSteps)
    })
})
