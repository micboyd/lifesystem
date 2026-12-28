import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import Exercise from '../models/Exercise'
import Workout from '../models/Workout'
import ConditioningSession from '../models/ConditioningSession'
import ConditioningGroup from '../models/ConditioningGroup'
import ConditioningLog from '../models/ConditioningLog'
import WorkoutLog from '../models/WorkoutLog'
import FitnessPlanEntry from '../models/FitnessPlanEntry'
import FitnessPlanNote from '../models/FitnessPlanNote'
import AuditLog from '../models/AuditLog'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import { unlinkSessionLogs } from '../lib/unlinkSessionLogs'
import {
    applyDeleteFitnessItems,
    applyEditFitnessPlanner,
    applySaveFitnessLibrary,
    readFitnessLibrary,
    readFitnessPlanner,
    type FitnessDeps,
} from './fitness'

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
const other = new Types.ObjectId().toHexString()
const ctx: AuditContext = {
    userId,
    auth: { kind: 'oauth', tokenId: new Types.ObjectId().toHexString(), clientId: 'claude', scopes: ['read', 'write'] },
    source: 'mcp',
    tool: 'test',
    method: 'TOOL',
    route: '/mcp',
}
const deps: FitnessDeps = { audit: recordAuditFor, newAuditId: () => new Types.ObjectId().toHexString(), today: () => '2026-12-22' }
const MODELS = [Exercise, Workout, ConditioningSession, ConditioningGroup, ConditioningLog, WorkoutLog, FitnessPlanEntry, FitnessPlanNote, AuditLog]

async function snapshot() {
    return JSON.stringify(await Promise.all(MODELS.map((m) => (m as typeof AuditLog).collection.find({}).toArray())))
}

let squat: string, bench: string, legDay: string, intervals: string, running: string, entry: string
beforeEach(async () => {
    await Promise.all(MODELS.map((m) => (m as typeof AuditLog).collection.deleteMany({})))
    squat = String((await Exercise.create({ user: userId, name: 'Back squat', order: 0 }))._id)
    bench = String((await Exercise.create({ user: userId, name: 'Bench press', order: 1 }))._id)
    legDay = String(
        (await Workout.create({ user: userId, name: 'Leg day', main: [{ exercise: squat, sets: 5, reps: '5' }, { exercise: bench, sets: 3, reps: '8' }], order: 0 }))._id
    )
    running = String((await ConditioningGroup.create({ user: userId, name: 'Running', order: 0 }))._id)
    intervals = String((await ConditioningSession.create({ user: userId, name: 'Intervals', duration: 40, group: running, main: [{ name: '6 x 3 min' }], order: 0 }))._id)
    entry = String((await FitnessPlanEntry.create({ user: userId, date: '2026-12-23', part: 'morning', kind: 'workout', workout: legDay, order: 0 }))._id)
    await ConditioningLog.create({ user: userId, session: intervals, name: 'Intervals', category: 'HIIT', date: '2026-12-20', duration: 40 })
    await Exercise.create({ user: other, name: 'Back squat' })
})

it('a deleted session’s logs keep the category it had', async () => {
    await ConditioningSession.deleteOne({ user: userId, _id: intervals })
    await unlinkSessionLogs(userId, [intervals])
    const log = await ConditioningLog.findOne({ user: userId }).lean()
    expect(log).toMatchObject({ session: null, name: 'Intervals' })
    expect(String(log?.group)).toBe(running)
})

describe('reads', () => {
    it('the library comes back in the import shape, with ids', async () => {
        const lib = await readFitnessLibrary(userId, { scope: 'both' })
        expect(lib.exercises?.map((e) => e.name)).toEqual(['Back squat', 'Bench press'])
        expect(lib.workouts?.[0]).toMatchObject({ id: legDay, name: 'Leg day' })
        expect(lib.sessions?.[0]).toMatchObject({ id: intervals, name: 'Intervals' })
        expect((await readFitnessLibrary(userId, { scope: 'strength', query: 'BENCH' })).exercises).toHaveLength(1)
    })

    it('the planner lists entries, flags and logs by day', async () => {
        await FitnessPlanNote.create({ user: userId, scope: 'week', date: '2026-12-21', color: 'amber', label: 'Deload' })
        const p = await readFitnessPlanner(userId, { start: '2026-12-20', end: '2026-12-26', details: false })
        expect(p.days).toHaveLength(7)
        expect(p.weekNotes).toEqual([expect.objectContaining({ week: '2026-12-21', label: 'Deload' })])
        expect(p.days[0].logs).toEqual([expect.objectContaining({ kind: 'conditioning', name: 'Intervals' })])
        expect(p.days[3].entries).toEqual([expect.objectContaining({ id: entry, name: 'Leg day', part: 'morning' })])
    })
})

describe('save_fitness_library', () => {
    it('a dry run lists adds and edits and writes nothing; applying writes them, ids kept', async () => {
        const items = {
            exercises: [{ name: 'Deadlift', description: 'Hinge' }],
            workouts: [{ name: 'Leg day', main: [{ name: 'Back squat', sets: 4, reps: '6' }, { name: 'Deadlift', sets: 3, reps: '5' }] }],
        }
        const before = await snapshot()
        const dry = await applySaveFitnessLibrary(ctx, items, { dryRun: true }, deps)
        expect(dry).toMatchObject({ ok: true, dryRun: true, summary: { created: 1, updated: 1 } })
        expect(await snapshot()).toBe(before)

        const res = await applySaveFitnessLibrary(ctx, items, { dryRun: false }, deps)
        expect(res.ok).toBe(true)
        const w = await Workout.findById(legDay).lean()
        expect(w?.main.map((l) => l.sets)).toEqual([4, 3])
        expect(await Exercise.countDocuments({ user: userId })).toBe(3)
        expect((await AuditLog.findById(res.auditId).lean())?.action).toBe('fitness.save_library')
    })
})

describe('edit_fitness_planner', () => {
    it('adds, moves, skips, flags and removes in one go', async () => {
        const res = await applyEditFitnessPlanner(
            ctx,
            {
                add: [{ date: '2026-12-24', part: 'evening', session: 'intervals' }],
                update: [{ id: entry, part: 'afternoon', skipped: true, skip_reason: 'Sore' }],
                notes: [{ scope: 'day', date: '2026-12-24', color: 'sky', label: 'Test day' }],
            },
            { dryRun: false },
            deps
        )
        expect(res).toMatchObject({ ok: true, summary: { created: 2, updated: 1 } })
        const moved = await FitnessPlanEntry.findById(entry).lean()
        expect(moved).toMatchObject({ part: 'afternoon', skipped: true, skipReason: 'Sore' })
        const p = await readFitnessPlanner(userId, { start: '2026-12-24', end: '2026-12-24', details: false })
        expect(p.days[0]).toMatchObject({ note: { label: 'Test day' }, entries: [{ name: 'Intervals', part: 'evening' }] })

        const removed = await applyEditFitnessPlanner(ctx, { remove: [entry], notes: [{ scope: 'day', date: '2026-12-24', remove: true }] }, { dryRun: false }, deps)
        expect(removed.summary).toMatchObject({ deleted: 2 })
        expect(await FitnessPlanEntry.findById(entry)).toBeNull()
        const audit = await AuditLog.findById(removed.auditId).lean()
        expect((audit?.changes as { before: Record<string, unknown> }[])[0].before).toMatchObject({ _id: entry, date: '2026-12-23' })
    })

    it('one bad item stops the whole edit, and another user’s entries are out of reach', async () => {
        const theirs = String((await FitnessPlanEntry.create({ user: other, date: '2026-12-23', kind: 'workout', workout: legDay }))._id)
        const before = await snapshot()
        const res = await applyEditFitnessPlanner(ctx, { add: [{ date: '2026-12-24', workout: 'Leg day' }, { date: '2026-12-24', workout: 'Yoga' }], remove: [theirs] }, { dryRun: false }, deps)
        expect(res.ok).toBe(false)
        expect(res.errors.map((e) => e.path)).toEqual(['add.1.workout', 'remove.0'])
        expect(await snapshot()).toBe(before)
    })
})

describe('delete_fitness_items', () => {
    it('a dry run lists what goes and what it touches, and writes nothing', async () => {
        const before = await snapshot()
        const dry = await applyDeleteFitnessItems(ctx, { exercises: ['bench press'], categories: ['Running'] }, { dryRun: true }, deps)
        expect(dry.changes.map((c) => `${c.op} ${c.entity} ${c.key}`)).toEqual([
            'delete Exercise Bench press',
            'delete ConditioningGroup Running',
            'update Workout Leg day',
            'update ConditioningSession Intervals',
        ])
        expect(await snapshot()).toBe(before)
    })

    it('deletes as the app does: exercise out of workouts, session logs unlinked, soft and restorable', async () => {
        const res = await applyDeleteFitnessItems(ctx, { exercises: [bench], sessions: ['Intervals'] }, { dryRun: false }, deps)
        expect(res).toMatchObject({ ok: true, summary: { deleted: 2, exercises: ['Bench press'], sessions: ['Intervals'] } })
        expect((await Workout.findById(legDay).lean())?.main).toHaveLength(1)
        expect(await ConditioningSession.findById(intervals)).toBeNull()
        expect((await ConditioningLog.findOne({ user: userId }).lean())?.session).toBeNull()
        expect(await ConditioningSession.restoreDeleted({ _id: intervals })).toBe(1)
        expect(await Exercise.countDocuments({ user: other })).toBe(1)
    })

    it('a name two items share needs ids; another user’s ids are not found', async () => {
        await Workout.create({ user: userId, name: 'leg day' })
        const dup = await applyDeleteFitnessItems(ctx, { workouts: ['Leg day'] }, { dryRun: true }, deps)
        expect(dup.errors[0].message).toMatch(/2 workouts are called/)
        const theirs = String((await Exercise.findOne({ user: other }).lean())!._id)
        const reach = await applyDeleteFitnessItems(ctx, { exercises: [theirs] }, { dryRun: false }, deps)
        expect(reach.ok).toBe(false)
        expect(await Exercise.countDocuments({ user: other })).toBe(1)
    })
})
