import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import type { Response } from 'express'
import TrainingPlan from '../models/TrainingPlan'
import FitnessPlanEntry from '../models/FitnessPlanEntry'
import Workout from '../models/Workout'
import ConditioningSession from '../models/ConditioningSession'
import Exercise from '../models/Exercise'
import AuditLog from '../models/AuditLog'
import WorkoutLog from '../models/WorkoutLog'
import FitnessGoal from '../models/FitnessGoal'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import type { AuthRequest } from '../middleware/auth'
import { applyDeleteTrainingPlan, applySaveTrainingPlan, readTrainingPlans } from './trainingPlans'
import { applyEditFitnessPlanner, readFitnessPlanner } from './fitness'
import { applyPlan } from '../controllers/trainingPlanController'
import { deleteEntry, reorderSlot } from '../controllers/fitnessPlanController'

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
    tool: 'save_training_plan',
    method: 'TOOL',
    route: '/mcp',
}
const deps = { audit: recordAuditFor, newAuditId: () => new Types.ObjectId().toHexString(), today: () => '2027-01-10' }
const MODELS = [TrainingPlan, FitnessPlanEntry, Workout, ConditioningSession, Exercise, WorkoutLog, AuditLog]
const snapshot = async () => JSON.stringify(await Promise.all(MODELS.map((m) => (m as typeof AuditLog).collection.find({}).toArray())))

/** Run an Express handler with a fake request and response. */
async function call(handler: (req: AuthRequest, res: Response) => Promise<void>, req: Partial<AuthRequest>) {
    let status = 200
    let body: unknown
    const res = { status: (n: number) => ((status = n), res), json: (b: unknown) => ((body = b), res) } as unknown as Response
    await handler({ userId, query: {}, params: {}, body: {}, ...req } as AuthRequest, res)
    return { status, body: body as Record<string, unknown> }
}

let bench: string
beforeEach(async () => {
    await Promise.all(MODELS.map((m) => (m as typeof AuditLog).collection.deleteMany({})))
    bench = String((await Exercise.create({ user: userId, name: 'Bench press' }))._id)
    await Exercise.create({ user: userId, name: 'Back squat' })
    await Workout.create({ user: userId, name: 'Upper A', main: [{ exercise: bench, sets: 5, reps: '5' }] })
    await Workout.create({ user: userId, name: 'Upper B', main: [{ exercise: bench, sets: 3, reps: '8' }] })
    await ConditioningSession.create({ user: userId, name: 'Easy run', duration: 40 })
})

const plan2027 = {
    name: '2027 Plan',
    start: '2027-01-04',
    end: '2027-12-26',
    goal: 'Half marathon and a 130 kg bench',
    phases: [
        { name: 'Base', start: '2027-01-04', end: '2027-03-28', focus: 'Volume' },
        { name: 'Build', start: '2027-03-29', end: '2027-06-27' },
        { name: 'Race', start: '2027-06-28', end: '2027-07-11' },
        { name: 'Strength', start: '2027-07-12', end: '2027-10-03' },
        { name: 'Peak', start: '2027-10-04', end: '2027-12-26' },
    ],
    loads: [
        { exercise: 'bench press', phase: 'Base', weight_kg: 100, sets: 5, reps: 5 },
        { exercise: 'Bench press', from: '2027-02-01', to: '2027-03-28', weight_kg: 105, sets: 5, reps: 5 },
    ],
}

describe('save_training_plan', () => {
    it('a dry run writes nothing', async () => {
        const before = await snapshot()
        const r = await applySaveTrainingPlan(ctx, plan2027, { dryRun: true }, deps)
        expect(r.ok).toBe(true)
        expect(r.changes).toHaveLength(1)
        expect(await snapshot()).toBe(before)
    })

    it('bad input writes nothing', async () => {
        const before = await snapshot()
        const overlap = { ...plan2027, phases: [...plan2027.phases, { name: 'Overlap', start: '2027-03-01', end: '2027-03-10' }] }
        const r = await applySaveTrainingPlan(ctx, overlap, { dryRun: false }, deps)
        expect(r.ok).toBe(false)
        expect(r.errors.map((e) => e.message).join(' ')).toMatch(/before “Base” ends/)
        const noExercise = await applySaveTrainingPlan(ctx, { ...plan2027, loads: [{ exercise: 'Deadlift', from: '2027-01-04', weight_kg: 140 }] }, { dryRun: false }, deps)
        expect(noExercise.errors[0].message).toMatch(/No exercise is called/)
        expect(await snapshot()).toBe(before)
    })

    it('writes once with one audit entry; again changes nothing; an edit changes only what is sent', async () => {
        const r = await applySaveTrainingPlan(ctx, plan2027, { dryRun: false }, deps)
        expect(r.ok).toBe(true)
        expect(await AuditLog.countDocuments()).toBe(1)
        const again = await applySaveTrainingPlan(ctx, plan2027, { dryRun: false }, deps)
        expect(again.changes).toHaveLength(0)
        expect(await TrainingPlan.countDocuments()).toBe(1)
        expect(await AuditLog.countDocuments()).toBe(1)

        const edit = await applySaveTrainingPlan(ctx, { plan: '2027 plan', phases: [{ name: 'base', focus: 'Aerobic base' }], loads: [{ exercise: 'Bench press', from: '2027-02-01', weight_kg: 107.5 }] }, { dryRun: false }, deps)
        expect(edit.ok).toBe(true)
        const p = await TrainingPlan.findOne().lean()
        expect(p?.phases).toHaveLength(5)
        expect(p?.phases[0]).toMatchObject({ name: 'Base', focus: 'Aerobic base', start: '2027-01-04' })
        expect(p?.loads?.find((l) => l.from === '2027-02-01')).toMatchObject({ weightKg: 107.5, sets: 5, reps: 5, to: '2027-03-28' })
        expect(p?.loads?.find((l) => l.from === '2027-01-04')).toMatchObject({ weightKg: 100, to: '2027-03-28' })
    })

    it('get_training_plans shows the current phase and the loads', async () => {
        await applySaveTrainingPlan(ctx, plan2027, { dryRun: false }, deps)
        const v = await readTrainingPlans(userId, { today: '2027-04-02' })
        expect(v.plans[0]).toMatchObject({ name: '2027 Plan', current_phase: 'Build' })
        expect(v.plans[0].loads).toHaveLength(2)
    })
})

describe('edit_fitness_planner with plans and repeats', () => {
    const tuesdays = {
        add: [{ date: '2027-01-05', part: 'morning', workout: 'Upper A', plan: '2027 Plan', repeat: { every_weeks: 1, until: '2027-02-23', except: ['2027-01-19'] } }],
    }

    beforeEach(async () => {
        await applySaveTrainingPlan(ctx, plan2027, { dryRun: false }, deps)
        await AuditLog.deleteMany({})
    })

    it('a dry run writes nothing; a real run adds the series with one audit entry; again adds nothing', async () => {
        const before = await snapshot()
        const dry = await applyEditFitnessPlanner(ctx, tuesdays, { dryRun: true }, deps)
        expect(dry.ok).toBe(true)
        expect(dry.changes).toHaveLength(7) // 8 Tuesdays less the 19th
        expect(await snapshot()).toBe(before)
        const r = await applyEditFitnessPlanner(ctx, tuesdays, { dryRun: false }, deps)
        expect(r.ok).toBe(true)
        expect(await FitnessPlanEntry.countDocuments()).toBe(7)
        expect(await AuditLog.countDocuments()).toBe(1)
        expect((await TrainingPlan.findOne().lean())?.schedule).toHaveLength(7)
        const again = await applyEditFitnessPlanner(ctx, tuesdays, { dryRun: false }, deps)
        expect(again.changes).toHaveLength(0)
        expect(await FitnessPlanEntry.countDocuments()).toBe(7)
        expect(await AuditLog.countDocuments()).toBe(1)
    })

    it('bad input writes nothing, and the limit is counted after expanding', async () => {
        const before = await snapshot()
        const bad = await applyEditFitnessPlanner(ctx, { add: [{ ...tuesdays.add[0], plan: 'No such plan' }] }, { dryRun: false }, deps)
        expect(bad.ok).toBe(false)
        const big = await applyEditFitnessPlanner(ctx, { add: [{ date: '2027-01-04', workout: 'Upper A', repeat: { every_weeks: 1, until: '2035-01-01' } }] }, { dryRun: false }, deps)
        expect(big.errors[0].message).toMatch(/at most 400/)
        expect(await snapshot()).toBe(before)
    })

    it('a move and a replace reach the schedule, survive re-applying, and re-sending the series adds nothing', async () => {
        await applyEditFitnessPlanner(ctx, tuesdays, { dryRun: false }, deps)
        const jan12 = await FitnessPlanEntry.findOne({ date: '2027-01-12' }).lean()
        const jan26 = await FitnessPlanEntry.findOne({ date: '2027-01-26' }).lean()
        const r = await applyEditFitnessPlanner(
            ctx,
            { update: [{ id: String(jan12!._id), date: '2027-01-13' }, { id: String(jan26!._id), replace: { workout: 'Upper B' } }] },
            { dryRun: false },
            deps
        )
        expect(r.ok).toBe(true)
        const plan = await TrainingPlan.findOne().lean()
        const upperB = String((await Workout.findOne({ name: 'Upper B' }).lean())!._id)
        expect(plan!.schedule.map((s) => s.date)).toContain('2027-01-13')
        expect(plan!.schedule.map((s) => s.date)).not.toContain('2027-01-12')
        expect(String(plan!.schedule.find((s) => s.date === '2027-01-26')!.item)).toBe(upperB)

        // Re-applying the plan in the app puts back what the schedule says.
        const applied = await call(applyPlan, { params: { id: String(plan!._id) } })
        expect(applied.status).toBe(200)
        const dates = (await FitnessPlanEntry.find().sort({ date: 1 }).lean()).map((e) => e.date)
        expect(dates).toEqual(['2027-01-05', '2027-01-13', '2027-01-26', '2027-02-02', '2027-02-09', '2027-02-16', '2027-02-23'])
        expect(String((await FitnessPlanEntry.findOne({ date: '2027-01-26' }).lean())!.workout)).toBe(upperB)

        // Sending the series again doesn't put the 12th back or add a second Upper A on the 26th.
        const again = await applyEditFitnessPlanner(ctx, tuesdays, { dryRun: false }, deps)
        expect(again.changes).toHaveLength(0)
        expect(await FitnessPlanEntry.countDocuments()).toBe(7)
    })

    it('detaching an entry and removing one take them out of the schedule', async () => {
        await applyEditFitnessPlanner(ctx, tuesdays, { dryRun: false }, deps)
        const [a, b] = await FitnessPlanEntry.find().sort({ date: 1 }).limit(2).lean()
        const r = await applyEditFitnessPlanner(ctx, { update: [{ id: String(a._id), plan: null }], remove: [String(b._id)] }, { dryRun: false }, deps)
        expect(r.ok).toBe(true)
        expect((await TrainingPlan.findOne().lean())!.schedule).toHaveLength(5)
        expect((await FitnessPlanEntry.findById(a._id).lean())!.plan).toBeNull()
    })

    it('get_fitness_planner gives each entry its phase and, with details, the day’s loads', async () => {
        await applyEditFitnessPlanner(ctx, tuesdays, { dryRun: false }, deps)
        const early = await readFitnessPlanner(userId, { start: '2027-01-05', end: '2027-01-05', details: true })
        expect(early.days[0].entries[0]).toMatchObject({ phase: 'Base', loads: [{ exercise: 'Bench press', weight_kg: 100, sets: 5, reps: 5 }] })
        const later = await readFitnessPlanner(userId, { start: '2027-02-02', end: '2027-02-02', details: true })
        expect(later.days[0].entries[0].loads?.[0].weight_kg).toBe(105)
        const plainRead = await readFitnessPlanner(userId, { start: '2027-02-02', end: '2027-02-02', details: false })
        expect(plainRead.days[0].entries[0].loads).toBeUndefined()
    })
})

describe('the app’s own planner edits keep the schedule in step', () => {
    it('a drag to another day and a delete', async () => {
        await applySaveTrainingPlan(ctx, plan2027, { dryRun: false }, deps)
        await applyEditFitnessPlanner(ctx, { add: [{ date: '2027-01-05', workout: 'Upper A', plan: '2027 Plan' }, { date: '2027-01-07', session: 'Easy run', part: 'afternoon', plan: '2027 Plan' }] }, { dryRun: false }, deps)
        const [tue, thu] = await FitnessPlanEntry.find().sort({ date: 1 }).lean()
        await call(reorderSlot, { body: { date: '2027-01-06', part: 'evening', ids: [String(tue._id)] } })
        await call(deleteEntry, { params: { id: String(thu._id) } })
        const schedule = (await TrainingPlan.findOne().lean())!.schedule
        expect(schedule).toHaveLength(1)
        expect(schedule[0]).toMatchObject({ date: '2027-01-06', part: 'evening', label: 'Upper A' })
    })
})

const fullPlan = {
    ...plan2027,
    sessions: [
        { date: '2027-01-05', workout: 'Upper A', repeat: { every_weeks: 1, until: '2027-01-26' } },
        { date: '2027-01-09', part: 'afternoon', session: 'Easy run' },
    ],
}

describe('save_training_plan with sessions', () => {
    it('makes the whole plan in one call, on the planner and its schedule, with one audit entry', async () => {
        const before = await snapshot()
        const dry = await applySaveTrainingPlan(ctx, fullPlan, { dryRun: true }, deps)
        expect(dry.ok).toBe(true)
        expect(dry.changes).toHaveLength(6) // the plan, 4 Tuesdays, 1 run
        expect(await snapshot()).toBe(before)

        await applySaveTrainingPlan(ctx, fullPlan, { dryRun: false }, deps)
        const plan = (await TrainingPlan.findOne().lean())!
        expect(plan.schedule).toHaveLength(5)
        expect(plan.items).toHaveLength(2)
        expect(await FitnessPlanEntry.countDocuments({ plan: plan._id })).toBe(5)
        expect(await AuditLog.countDocuments()).toBe(1)

        const again = await applySaveTrainingPlan(ctx, fullPlan, { dryRun: false }, deps)
        expect(again.changes).toHaveLength(0)
        expect(await FitnessPlanEntry.countDocuments()).toBe(5)
    })

    it('adds sessions to a plan that exists, and an unknown workout writes nothing', async () => {
        await applySaveTrainingPlan(ctx, plan2027, { dryRun: false }, deps)
        const before = await snapshot()
        const bad = await applySaveTrainingPlan(ctx, { plan: '2027 Plan', sessions: [{ date: '2027-01-12', workout: 'Nope' }] }, { dryRun: false }, deps)
        expect(bad.errors[0]).toMatchObject({ path: 'sessions.0.workout' })
        expect(await snapshot()).toBe(before)
        const r = await applySaveTrainingPlan(ctx, { plan: '2027 Plan', sessions: [{ date: '2027-01-12', workout: 'Upper B' }] }, { dryRun: false }, deps)
        expect(r.changes).toHaveLength(1)
        expect(r.warnings).toHaveLength(0)
        expect((await TrainingPlan.findOne().lean())!.schedule).toHaveLength(1)
    })
})

describe('delete_training_plan', () => {
    beforeEach(async () => {
        await FitnessGoal.deleteMany({})
        await applySaveTrainingPlan(ctx, fullPlan, { dryRun: false }, deps)
        // One placed by hand, which no plan delete may touch.
        await applyEditFitnessPlanner(ctx, { add: [{ date: '2027-01-14', workout: 'Upper B' }] }, { dryRun: false }, deps)
        const upperA = await Workout.findOne({ name: 'Upper A' }).lean()
        await WorkoutLog.collection.insertOne({ user: new Types.ObjectId(userId), workout: upperA!._id, date: '2027-01-05' })
        await AuditLog.deleteMany({})
    })

    it('a dry run lists everything and writes nothing', async () => {
        const before = await snapshot()
        const r = await applyDeleteTrainingPlan(ctx, { plan: '2027 plan' }, { dryRun: true }, deps)
        expect(r.summary).toMatchObject({ deleted: 5, entriesRemoved: 4, entriesKept: 1 })
        expect(await snapshot()).toBe(before)
    })

    it('removes the plan and its entries, keeping the done one, hand-placed ones, logs and the library', async () => {
        const r = await applyDeleteTrainingPlan(ctx, { plan: '2027 Plan' }, { dryRun: false }, deps)
        expect(r.ok).toBe(true)
        expect(await TrainingPlan.countDocuments()).toBe(0)
        const left = await FitnessPlanEntry.find().sort({ date: 1 }).lean()
        expect(left.map((e) => [e.date, e.plan])).toEqual([['2027-01-05', null], ['2027-01-14', null]])
        expect(await WorkoutLog.countDocuments()).toBe(1)
        expect(await Workout.countDocuments()).toBe(2)
        expect(await ConditioningSession.countDocuments()).toBe(1)
        const audits = await AuditLog.find().lean()
        expect(audits).toHaveLength(1)
        expect(JSON.stringify(audits[0])).toContain('Half marathon and a 130 kg bench')
    })

    it('takes done entries too when asked, and an unknown plan is refused', async () => {
        const bad = await applyDeleteTrainingPlan(ctx, { plan: 'Nope' }, { dryRun: false }, deps)
        expect(bad.ok).toBe(false)
        expect(await TrainingPlan.countDocuments()).toBe(1)
        await applyDeleteTrainingPlan(ctx, { plan: '2027 Plan', keep_completed: false }, { dryRun: false }, deps)
        expect((await FitnessPlanEntry.find().lean()).map((e) => e.date)).toEqual(['2027-01-14'])
        expect(await WorkoutLog.countDocuments()).toBe(1)
    })

    it('warns when a goal names the plan', async () => {
        const plan = await TrainingPlan.findOne().lean()
        await FitnessGoal.collection.insertOne({ user: new Types.ObjectId(userId), title: 'Bench', servedBy: { trainingPlans: [plan!._id] } })
        const r = await applyDeleteTrainingPlan(ctx, { plan: '2027 Plan' }, { dryRun: true }, deps)
        expect(r.warnings.join(' ')).toMatch(/1 goal names this plan/)
    })
})
