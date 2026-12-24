import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import WorkoutLog from '../models/WorkoutLog'
import ConditioningLog from '../models/ConditioningLog'
import Workout from '../models/Workout'
import ConditioningSession from '../models/ConditioningSession'
import Exercise from '../models/Exercise'
import GarminActivity from '../models/GarminActivity'
import AuditLog from '../models/AuditLog'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import { applySaveFitnessLogs, readPersonalBests } from './logs'

let mongo: MongoMemoryReplSet
beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
    await mongoose.connect(mongo.getUri())
}, 120_000)
afterAll(async () => {
    await mongoose.disconnect()
    await mongo?.stop()
})

const userId = new Types.ObjectId().toHexString()
const ctx: AuditContext = {
    userId,
    auth: { kind: 'oauth', tokenId: new Types.ObjectId().toHexString(), clientId: 'claude', scopes: ['read', 'write'] },
    source: 'mcp',
    tool: 'save_fitness_logs',
    method: 'TOOL',
    route: '/mcp',
}
const deps = { audit: recordAuditFor, newAuditId: () => new Types.ObjectId().toHexString(), today: () => '2027-03-10' }
const MODELS = [WorkoutLog, ConditioningLog, Workout, ConditioningSession, Exercise, GarminActivity, AuditLog]
const snapshot = async () => JSON.stringify(await Promise.all(MODELS.map((m) => (m as typeof AuditLog).collection.find({}).toArray())))

beforeEach(async () => {
    await Promise.all(MODELS.map((m) => (m as typeof AuditLog).collection.deleteMany({})))
    const bench = await Exercise.create({ user: userId, name: 'Bench press' })
    const row = await Exercise.create({ user: userId, name: 'Barbell row' })
    await Workout.create({ user: userId, name: 'Upper A', main: [{ exercise: bench._id, sets: 3, reps: '5' }, { exercise: row._id, sets: 3, reps: '8' }] })
    await ConditioningSession.create({ user: userId, name: 'Easy run', duration: 40, category: 'Cardio' })
})

const day = {
    add: [
        { date: '2027-03-09', workout: 'upper a', duration_min: 55, feel: 'good', sets: [{ exercise: 'Bench press', sets: [{ weight_kg: 100, reps: 5 }, { weight_kg: 100, reps: 5 }] }] },
        { date: '2027-03-09', session: 'Easy run', distance_km: 5.2, time: '26:30', rpe: 4 },
    ],
}

describe('save_fitness_logs', () => {
    it('a dry run writes nothing', async () => {
        const before = await snapshot()
        const r = await applySaveFitnessLogs(ctx, day, { dryRun: true }, deps)
        expect(r.ok).toBe(true)
        expect(r.changes).toHaveLength(2)
        expect(await snapshot()).toBe(before)
    })

    it('bad input writes nothing', async () => {
        const before = await snapshot()
        const r = await applySaveFitnessLogs(ctx, { add: [day.add[1], { date: '2027-03-09', workout: 'Upper A', sets: [{ exercise: 'Squat', sets: [{ weight_kg: 120, reps: 5 }] }] }] }, { dryRun: false }, deps)
        expect(r.ok).toBe(false)
        expect(r.errors[0].message).toMatch(/isn’t a line of “Upper A”/)
        expect(await snapshot()).toBe(before)
    })

    it('writes as the app does, with one audit entry; sending it again is refused and points at the log', async () => {
        const r = await applySaveFitnessLogs(ctx, day, { dryRun: false }, deps)
        expect(r.ok).toBe(true)
        expect(await AuditLog.countDocuments()).toBe(1)
        const w = await WorkoutLog.findOne().lean()
        expect(w?.exercises.map((e) => e.name)).toEqual(['Bench press', 'Barbell row'])
        expect(w?.exercises[0].loggedSets).toEqual([{ weight: 100, reps: 5 }, { weight: 100, reps: 5 }])
        expect(w?.exercises[1].loggedSets).toBeUndefined()
        const c = await ConditioningLog.findOne().lean()
        expect(c).toMatchObject({ name: 'Easy run', category: 'Cardio', distanceKm: 5.2, durationSec: 1590, duration: 27, rpe: 4 })

        const again = await applySaveFitnessLogs(ctx, day, { dryRun: false }, deps)
        expect(again.ok).toBe(false)
        expect(again.errors[0].message).toContain(String(w!._id))
        expect(again.errors[1].message).toContain(String(c!._id))
        expect(await WorkoutLog.countDocuments()).toBe(1)
        expect(await ConditioningLog.countDocuments()).toBe(1)
        expect(await AuditLog.countDocuments()).toBe(1)
    })

    it('updates change only what is sent, null clears, and removing a run lets its watch run go', async () => {
        await applySaveFitnessLogs(ctx, day, { dryRun: false }, deps)
        const c = await ConditioningLog.findOne().lean()
        const act = await GarminActivity.create({ user: userId, activityId: 'g1', date: '2027-03-09', log: c!._id, summary: { name: 'Run', typeKey: 'running', distanceM: 5200, durationS: 1590 } })
        const r = await applySaveFitnessLogs(ctx, { update: [{ id: String(c!._id), time: null, notes: 'Windy' }] }, { dryRun: false }, deps)
        expect(r.ok).toBe(true)
        const after = await ConditioningLog.findById(c!._id).lean()
        expect(after).toMatchObject({ distanceKm: 5.2, notes: 'Windy' })
        expect(after?.durationSec).toBeUndefined()
        const gone = await applySaveFitnessLogs(ctx, { remove: [String(c!._id)] }, { dryRun: false }, deps)
        expect(gone.ok).toBe(true)
        expect(await ConditioningLog.countDocuments()).toBe(0)
        expect((await GarminActivity.findById(act._id).lean())?.log).toBeNull()
        const audit = await AuditLog.findOne({ _id: gone.auditId }).lean()
        expect(JSON.stringify(audit)).toContain('Windy')
    })
})

describe('get_personal_bests', () => {
    it('lifts and runs, a logged run linked to a watch run counted once', async () => {
        await applySaveFitnessLogs(ctx, day, { dryRun: false }, deps)
        await applySaveFitnessLogs(ctx, { add: [{ date: '2027-03-11', workout: 'Upper A', sets: [{ exercise: 'Bench press', sets: [{ weight_kg: 105, reps: 3 }] }] }] }, { dryRun: false }, deps)
        // A 10 km from the watch, and a logged copy of it that must not count twice.
        const copy = await ConditioningLog.create({ user: userId, name: 'Long run', date: '2027-03-12', duration: 55, distanceKm: 10, durationSec: 3300 })
        await GarminActivity.create({ user: userId, activityId: 'g2', date: '2027-03-12', log: copy._id, dismissed: false, summary: { name: 'Run', typeKey: 'running', distanceM: 10000, durationS: 3650, movingS: 3600 } })
        const v = await readPersonalBests(userId, {})
        const bench = v.lifts.find((l) => l.exercise === 'Bench press')!
        expect(bench.heaviest).toMatchObject({ weight_kg: 105, reps: 3, date: '2027-03-11' })
        expect(v.recent_prs[0]).toMatchObject({ exercise: 'Bench press', weight_kg: 105, previous_kg: 100 })
        const fiveK = v.runs.find((r) => r.distance === '5 km')!
        expect(fiveK).toMatchObject({ source: 'log', date: '2027-03-09' })
        const tenK = v.runs.find((r) => r.distance === '10 km')!
        expect(tenK).toMatchObject({ source: 'watch', seconds: 3600 })
        expect(v.longest_run).toMatchObject({ distance_km: 10, source: 'watch' })
    })
})
