import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Response } from 'express'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import type { AuthRequest } from '../middleware/auth'
import ConditioningSession from '../models/ConditioningSession'
import RunRoute from '../models/RunRoute'
import { buildWatchWorkout } from '../lib/watchSteps'
import { createPlottedRun } from './routeController'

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
async function send(body: unknown) {
    const out: { status: number; body?: { data?: { _id: unknown } } } = { status: 200 }
    const res = {
        status: (s: number) => ((out.status = s), res),
        json: (v: typeof out.body) => ((out.body = v), res),
    } as unknown as Response
    await createPlottedRun({ userId, body } as unknown as AuthRequest, res)
    return out
}

// About 2 km up a line of longitude.
const coords = [
    [-0.1, 51.5],
    [-0.1, 51.518],
]

describe('plotting a run', () => {
    it('saves a one-part session with the line attached exactly as drawn', async () => {
        const out = await send({ name: ' River ', duration: 15, kind: 'oneway', coords })
        expect(out.status).toBe(201)
        const session = (await ConditioningSession.findById(out.body?.data?._id).lean())!
        expect(session).toMatchObject({ name: 'River', duration: 15, category: 'Cardio', warmUp: [], coolDown: [] })
        expect(session.main).toEqual([
            { name: 'Run', detail: '2.00 km continuous', startMin: 0, endMin: 15 },
        ])
        const routes = await RunRoute.find({ user: userId, session: session._id }).lean()
        expect(routes).toHaveLength(1)
        expect(routes[0]).toMatchObject({ coords, attached: true, plotted: true, kind: 'oneway' })
        // The watch gets the distance, not a guess from the time.
        expect(buildWatchWorkout(session).steps).toMatchObject([
            { type: 'run', end: { kind: 'distance', metres: 2000 } },
        ])
    })

    it('refuses a run with no name, time or line, and saves nothing', async () => {
        const before = await RunRoute.countDocuments()
        for (const bad of [
            { duration: 15, coords },
            { name: 'x', duration: 0, coords },
            { name: 'x', duration: 15, coords: [coords[0]] },
            { name: 'x', duration: 15, coords: [coords[0], coords[0]] },
        ])
            expect((await send(bad)).status).toBe(400)
        expect(await RunRoute.countDocuments()).toBe(before)
    })
})
