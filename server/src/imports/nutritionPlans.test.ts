import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import NutritionPhase from '../models/NutritionPhase'
import FitnessPlanEntry from '../models/FitnessPlanEntry'
import ConditioningSession from '../models/ConditioningSession'
import Workout from '../models/Workout'
import AuditLog from '../models/AuditLog'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import { applyCreatePlan, applyEditPlan, mongoNutritionStore, readMealPlanner, readNutritionPlans, type NutritionDeps } from './nutrition'
import { applySaveFitnessLibrary } from './fitness'

/** Step 6: goals and training days on nutrition Plans, edit_nutrition_plan, and day types on the reads. */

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
    tool: 'edit_nutrition_plan',
    method: 'TOOL',
    route: '/mcp',
}
const deps: NutritionDeps = { store: mongoNutritionStore, audit: recordAuditFor, newAuditId: () => new Types.ObjectId().toHexString(), today: () => '2026-12-24' }
const MODELS = [NutritionPhase, FitnessPlanEntry, ConditioningSession, Workout, AuditLog]
const snapshot = async () => JSON.stringify(await Promise.all(MODELS.map((m) => (m as typeof AuditLog).collection.find({}).toArray())))

const cut = {
    name: 'Spring cut',
    type: 'cut',
    start_date: '2027-01-04',
    end_date: '2027-04-25',
    targets: { calories: 2400, protein: 200, fat: 70 },
    weekly_rate_kg: -0.5,
    goal: { mode: 'recomposition', start_weight_kg: 88, target_weight_kg: 82, target_body_fat_pct: 15, target_date: '2027-04-25', protein_floor_g: 190 },
    training_days: { hard_kcal: 300, rest_kcal: 250, balance_week: true },
}

beforeEach(async () => {
    await Promise.all(MODELS.map((m) => (m as typeof AuditLog).collection.deleteMany({})))
    await NutritionPhase.create({ user: userId, name: 'Summer', startDate: '2027-05-01', endDate: '2027-08-31', kind: 'maintain', targets: { calories: 2800 } })
})

describe('create_nutrition_plan with a goal and training days', () => {
    it('a dry run writes nothing; a real run writes one audit entry; sending it again adds nothing', async () => {
        const before = await snapshot()
        const dry = await applyCreatePlan(ctx, cut, { dryRun: true }, deps)
        expect(dry.ok).toBe(true)
        expect(await snapshot()).toBe(before)

        const r = await applyCreatePlan(ctx, cut, { dryRun: false }, deps)
        expect(r.ok).toBe(true)
        expect(await AuditLog.countDocuments()).toBe(1)
        const doc = await NutritionPhase.findOne({ name: 'Spring cut' }).lean()
        expect(doc).toMatchObject({
            goalMode: 'recomposition',
            goal: { startWeightKg: 88, targetWeightKg: 82, targetBodyFatPct: 15, targetDate: '2027-04-25', proteinFloorG: 190 },
            strategy: { type: 'activity', hardKcal: 300, restKcal: 250, balanceWeek: true },
        })

        const again = await applyCreatePlan(ctx, cut, { dryRun: false }, deps)
        expect(again.ok).toBe(false)
        expect(await NutritionPhase.countDocuments({ name: 'Spring cut' })).toBe(1)
        expect(await AuditLog.countDocuments()).toBe(1)

        const [view] = await readNutritionPlans(userId, { date: '2027-02-01', activeOnly: true })
        expect(view.trainingDays).toEqual({ hard_kcal: 300, rest_kcal: 250, balance_week: true })
        expect(view.goal).toMatchObject({ target_weight_kg: 82, protein_floor_g: 190 })
    })
})

describe('edit_nutrition_plan', () => {
    beforeEach(async () => {
        await applyCreatePlan(ctx, cut, { dryRun: false }, deps)
        await NutritionPhase.updateOne({ name: 'Spring cut' }, { $set: { adjustments: [{ effectiveFrom: '2027-03-01', targets: { calories: 2300, protein: 200, fat: 70 }, source: 'manual' }] } })
        await AuditLog.deleteMany({})
    })

    it('a dry run writes nothing, and only the fields sent change', async () => {
        const before = await snapshot()
        const dry = await applyEditPlan(ctx, { plan: 'spring CUT', end_date: '2027-04-30', training_days: { rest_kcal: 200 } }, { dryRun: true }, deps)
        expect(dry.ok).toBe(true)
        expect(dry.changes[0].after).toEqual({ endDate: '2027-04-30', strategy: { type: 'activity', hardKcal: 300, restKcal: 200, balanceWeek: true } })
        expect(await snapshot()).toBe(before)

        const r = await applyEditPlan(ctx, { plan: 'spring CUT', end_date: '2027-04-30', training_days: { rest_kcal: 200 }, goal: { target_body_fat_pct: null } }, { dryRun: false }, deps)
        expect(r.ok).toBe(true)
        expect(await AuditLog.countDocuments()).toBe(1)
        const doc = await NutritionPhase.findOne({ name: 'Spring cut' }).lean()
        expect(doc?.endDate).toBe('2027-04-30')
        expect(doc?.strategy).toMatchObject({ restKcal: 200, hardKcal: 300, balanceWeek: true })
        expect(doc?.goal?.targetBodyFatPct).toBeUndefined()
        expect(doc?.goal?.targetWeightKg).toBe(82)
        expect(doc?.weeklyRate).toBe(-0.5)
        expect(doc?.adjustments).toHaveLength(1)

        const again = await applyEditPlan(ctx, { plan: 'Spring cut', end_date: '2027-04-30', training_days: { rest_kcal: 200 } }, { dryRun: false }, deps)
        expect(again.ok).toBe(true)
        expect(again.changes).toHaveLength(0)
        expect(await AuditLog.countDocuments()).toBe(1)
    })

    it('refuses dates that overlap another Plan or strand a dated target change, and writes nothing', async () => {
        const before = await snapshot()
        const overlap = await applyEditPlan(ctx, { plan: 'Spring cut', end_date: '2027-05-10' }, { dryRun: false }, deps)
        expect(overlap.ok).toBe(false)
        expect(overlap.errors[0].message).toMatch(/overlaps "Summer"/)
        const stranded = await applyEditPlan(ctx, { plan: 'Spring cut', end_date: '2027-02-28' }, { dryRun: false }, deps)
        expect(stranded.ok).toBe(false)
        expect(stranded.errors[0].message).toMatch(/target change from 2027-03-01/)
        const bad = await applyEditPlan(ctx, { plan: 'Spring cut', start_date: '2027-02-30' }, { dryRun: false }, deps)
        expect(bad.ok).toBe(false)
        expect(await snapshot()).toBe(before)
    })

    it('training_days: null makes every day the same', async () => {
        await applyEditPlan(ctx, { plan: 'Spring cut', training_days: null }, { dryRun: false }, deps)
        expect((await NutritionPhase.findOne({ name: 'Spring cut' }).lean())?.strategy).toBeUndefined()
    })
})

describe('get_meal_planner day types', () => {
    it('gives each day its type and a target that keeps the Monday-to-Sunday week on the Plan’s average', async () => {
        await applyCreatePlan(ctx, cut, { dryRun: false }, deps)
        // The match and club flags go through save_fitness_library, as Claude would set them.
        const lib = await applySaveFitnessLibrary(
            ctx,
            {
                sessions: [
                    { name: 'League match', category: 'HIIT', duration: 80, dayRole: 'match' },
                    { name: 'Club session', category: 'HIIT', duration: 90, dayRole: 'club' },
                    { name: 'Long run', category: 'Endurance', duration: 75 },
                    { name: 'Easy run', category: 'Cardio', duration: 30 },
                    { name: 'Stretch', category: 'Mobility', duration: 20 },
                ],
            },
            { dryRun: false }
        )
        expect(lib.ok).toBe(true)
        const s = Object.fromEntries((await ConditioningSession.find({ user: userId }).lean()).map((x) => [x.name, x]))
        expect(s['League match'].dayRole).toBe('match')
        const w = await Workout.create({ user: userId, name: 'Upper A' })
        const put = (date: string, kind: 'workout' | 'conditioning', item: unknown, more = {}) =>
            FitnessPlanEntry.create({ user: userId, date, part: 'morning', kind, ...(kind === 'workout' ? { workout: item } : { session: item }), order: 0, ...more })
        // Monday 1 Feb 2027 to Sunday 7 Feb.
        await put('2027-02-01', 'conditioning', s['Stretch']._id) // rest: recovery only
        await put('2027-02-02', 'conditioning', s['Club session']._id) // hard: club
        await put('2027-02-03', 'workout', w._id) // standard
        await put('2027-02-04', 'conditioning', s['Long run']._id) // hard: 75-minute run
        await put('2027-02-05', 'conditioning', s['Easy run']._id, { skipped: true }) // rest: skipped
        await put('2027-02-06', 'conditioning', s['League match']._id) // hard: match
        await put('2027-02-07', 'workout', w._id)
        await put('2027-02-07', 'conditioning', s['Easy run']._id) // hard: two sessions

        // Read from Wednesday: the balance still counts the whole week.
        const planner = await readMealPlanner(userId, { start: '2027-02-03', end: '2027-02-07' })
        expect(planner.days.map((d) => d.dayType)).toEqual(['standard', 'hard', 'rest', 'hard', 'hard'])
        expect(planner.days[3].dayTypeReason).toBe('match: League match')
        const week = await readMealPlanner(userId, { start: '2027-02-01', end: '2027-02-07' })
        const kcal = week.days.map((d) => d.targets!.calories!)
        expect(kcal.reduce((a, b) => a + b, 0)).toBe(2400 * 7)
        expect(week.days[1].targets!.calories).toBeGreaterThan(2400)
        expect(week.days[0].targets!.calories).toBeLessThan(2400)
        expect(week.days[0].baseTargets?.calories).toBe(2400)
        expect(week.days[1].targets?.protein).toBe(200)
    })
})
