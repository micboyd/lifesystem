import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import FitnessGoal from '../models/FitnessGoal'
import Goal from '../models/Goal'
import TrainingPlan from '../models/TrainingPlan'
import WeightLog from '../models/WeightLog'
import GarminActivity from '../models/GarminActivity'
import AuditLog from '../models/AuditLog'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import { applyDeleteGoals, applySaveGoals, readGoals } from './goals'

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
    tool: 'save_goals',
    method: 'TOOL',
    route: '/mcp',
}
let today = '2027-01-10'
const deps = { audit: recordAuditFor, newAuditId: () => new Types.ObjectId().toHexString(), today: () => today }
const MODELS = [FitnessGoal, Goal, TrainingPlan, WeightLog, GarminActivity, AuditLog]
const snapshot = async () => JSON.stringify(await Promise.all(MODELS.map((m) => (m as typeof AuditLog).collection.find({}).toArray())))

let planId: string
beforeEach(async () => {
    today = '2027-01-10'
    await Promise.all(MODELS.map((m) => (m as typeof AuditLog).collection.deleteMany({})))
    planId = String((await TrainingPlan.create({ user: userId, name: '2027 Plan', planStart: '2027-01-01', planEnd: '2027-12-31' }))._id)
})

const half = {
    name: 'Run a half marathon',
    due: '2027-07-11',
    track: { type: 'run', km: 21.1, on_date: '2027-07-11' },
    served_by: { training_plans: ['2027 plan'], areas: ['Running'] },
    checkpoints: [
        { due: '2027-03-31', label: 'Run 10 km', distance_km: 10 },
        { due: '2027-05-01', label: 'Enter the race' },
    ],
}

describe('save_goals', () => {
    it('a dry run writes nothing', async () => {
        const before = await snapshot()
        const r = await applySaveGoals(ctx, { goals: [half] }, { dryRun: true }, deps)
        expect(r.ok).toBe(true)
        expect(r.changes).toHaveLength(1)
        expect(await snapshot()).toBe(before)
    })

    it('bad input writes nothing', async () => {
        const before = await snapshot()
        const r = await applySaveGoals(ctx, { goals: [half, { name: 'No track here' }] }, { dryRun: false }, deps)
        expect(r.ok).toBe(false)
        expect(r.errors[0].message).toMatch(/needs a track/)
        expect(await snapshot()).toBe(before)
        const unknownPlan = await applySaveGoals(ctx, { goals: [{ ...half, served_by: { training_plans: ['Nope'] } }] }, { dryRun: false }, deps)
        expect(unknownPlan.ok).toBe(false)
        expect(await snapshot()).toBe(before)
    })

    it('a real run writes once with one audit entry, and again changes nothing', async () => {
        const input = {
            goals: [half, { name: 'Raise £1,000', due: '2027-09-30', track: { type: 'number', unit: '£', start: 0, target: 1000 }, checkpoints: [{ due: '2027-03-31', label: '£250', value: 250 }] }],
            log: [{ goal: 'Raise £1,000', date: '2027-01-05', value: 120 }],
        }
        const r = await applySaveGoals(ctx, input, { dryRun: false }, deps)
        expect(r.ok).toBe(true)
        expect(r.summary.created).toBe(2)
        expect(await AuditLog.countDocuments()).toBe(1)
        const again = await applySaveGoals(ctx, input, { dryRun: false }, deps)
        expect(again.ok).toBe(true)
        expect(again.changes).toHaveLength(0)
        expect(await FitnessGoal.countDocuments()).toBe(1)
        expect(await Goal.countDocuments()).toBe(1)
        expect(await AuditLog.countDocuments()).toBe(1)
        const g = await FitnessGoal.findOne().lean()
        expect(g).toMatchObject({ kind: 'run', distanceKm: 21.1, onDate: '2027-07-11', deadline: '2027-07-11' })
        expect(g?.servedBy?.areas).toEqual(['Running'])
        expect(String(g?.servedBy?.trainingPlans?.[0])).toBe(planId)
    })

    it('an edit changes only the fields sent, and ticks a checkpoint by hand', async () => {
        await applySaveGoals(ctx, { goals: [half] }, { dryRun: false }, deps)
        const r = await applySaveGoals(ctx, { goals: [{ name: 'run a HALF marathon', notes: 'Edinburgh' }], tick: [{ goal: 'Run a half marathon', checkpoint: 'Enter the race', done: true }] }, { dryRun: false }, deps)
        expect(r.ok).toBe(true)
        const g = await FitnessGoal.findOne().lean()
        expect(g).toMatchObject({ notes: 'Edinburgh', distanceKm: 21.1, onDate: '2027-07-11' })
        expect(g?.checkpoints?.find((c) => c.label === 'Enter the race')?.doneAt).toBe('2027-01-10')
        const numeric = await applySaveGoals(ctx, { tick: [{ goal: 'Run a half marathon', checkpoint: 'Run 10 km', done: true }] }, { dryRun: true }, deps)
        expect(numeric.errors[0].message).toMatch(/judged from the logs/)
    })

    it('refuses a name two goals share, listing their ids', async () => {
        const a = await FitnessGoal.create({ user: userId, kind: 'reps', exercise: 'Pull-up', reps: 5, name: 'Pull-ups', startDate: '2027-01-01' })
        const b = await Goal.create({ user: userId, title: 'pull-ups' })
        const r = await applySaveGoals(ctx, { goals: [{ name: 'Pull-ups', notes: 'x' }] }, { dryRun: true }, deps)
        expect(r.ok).toBe(false)
        expect(r.errors[0].message).toContain(String(a._id))
        expect(r.errors[0].message).toContain(String(b._id))
    })

    it('leaves the older kinds to the app', async () => {
        await FitnessGoal.create({ user: userId, kind: 'frequency', perWeek: 3, weeks: 4, name: 'Three a week', startDate: '2027-01-01' })
        const r = await applySaveGoals(ctx, { goals: [{ name: 'Three a week', notes: 'x' }] }, { dryRun: true }, deps)
        expect(r.errors[0].message).toMatch(/edit it in the app/)
    })
})

describe('get_goals', () => {
    it('lists both models in due order, judged', async () => {
        await applySaveGoals(
            ctx,
            {
                goals: [
                    half,
                    { name: 'Reach 22% body fat', due: '2027-06-30', track: { type: 'body', body_fat_pct: 22, needs_scan: true } },
                    { name: 'Raise £1,000', due: '2027-09-30', track: { type: 'number', unit: '£', start: 0, target: 1000 }, checkpoints: [{ due: '2027-01-08', label: '£250 by the 8th', value: 250 }] },
                ],
                log: [{ goal: 'Raise £1,000', date: '2027-01-05', value: 120 }],
            },
            { dryRun: false },
            deps
        )
        const v = await readGoals(userId, { today })
        expect(v.goals.map((g) => g.name)).toEqual(['Reach 22% body fat', 'Run a half marathon', 'Raise £1,000'])
        const money = v.goals.find((g) => g.name === 'Raise £1,000')!
        expect(money.verdict).toBe('at_risk')
        expect(money.reason).toMatch(/£250 by the 8th/)
        expect(money.progress_pct).toBe(12)
        const half21 = v.goals.find((g) => g.name === 'Run a half marathon')!
        expect(half21.served_by.training_plans[0].name).toBe('2027 Plan')
        expect(half21.verdict).toBe('no_data')
        expect((await readGoals(userId, { today, dueBefore: '2027-07-01' })).goals).toHaveLength(1)
    })

    it('completes a race goal only on the day, and a scan goal only from a scan', async () => {
        await applySaveGoals(ctx, { goals: [half, { name: 'Reach 22% body fat', due: '2027-06-30', track: { type: 'body', body_fat_pct: 22, needs_scan: true } }] }, { dryRun: false }, deps)
        const run = (date: string) =>
            GarminActivity.create({ user: userId, activityId: `a-${date}`, date, dismissed: false, summary: { name: 'Run', typeKey: 'running', distanceM: 21100, durationS: 7200, movingS: 7100 } })
        await run('2027-07-04')
        await WeightLog.create({ user: userId, date: '2027-06-01', weight: 88, bodyFat: 22, bodyFatMethod: 'scale' })
        today = '2027-07-05'
        let v = await readGoals(userId, { today })
        expect(v.goals.find((g) => g.name === 'Run a half marathon')!.verdict).not.toBe('done')
        expect(v.goals.find((g) => g.name === 'Reach 22% body fat')!.verdict).not.toBe('done')
        await run('2027-07-11')
        await WeightLog.create({ user: userId, date: '2027-06-20', weight: 87.5, bodyFat: 21.8, bodyFatMethod: 'scan' })
        today = '2027-07-11'
        v = await readGoals(userId, { today })
        expect(v.goals.find((g) => g.name === 'Run a half marathon')!.verdict).toBe('done')
        expect(v.goals.find((g) => g.name === 'Reach 22% body fat')!.verdict).toBe('done')
    })
})

describe('delete_goals', () => {
    it('deletes by name, keeps the whole goal in the audit entry, and refuses unknown names', async () => {
        await applySaveGoals(ctx, { goals: [half] }, { dryRun: false }, deps)
        const bad = await applyDeleteGoals(ctx, { goals: ['Run a half marathon', 'Nope'] }, { dryRun: false }, deps)
        expect(bad.ok).toBe(false)
        expect(await FitnessGoal.countDocuments()).toBe(1)
        const dry = await applyDeleteGoals(ctx, { goals: ['Run a half marathon'] }, { dryRun: true }, deps)
        expect(dry.changes).toHaveLength(1)
        expect(await FitnessGoal.countDocuments()).toBe(1)
        const r = await applyDeleteGoals(ctx, { goals: ['Run a half marathon'] }, { dryRun: false }, deps)
        expect(r.ok).toBe(true)
        expect(await FitnessGoal.countDocuments()).toBe(0)
        const audit = await AuditLog.findOne({ _id: r.auditId }).lean()
        expect(JSON.stringify(audit)).toContain('Enter the race')
        const again = await applyDeleteGoals(ctx, { goals: ['Run a half marathon'] }, { dryRun: false }, deps)
        expect(again.ok).toBe(false)
    })
})
