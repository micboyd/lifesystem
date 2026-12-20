import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import Meal from '../models/Meal'
import MealPlanEntry from '../models/MealPlanEntry'
import NutritionPhase from '../models/NutritionPhase'
import AuditLog from '../models/AuditLog'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import { applyPlanMeals, applyPlanTargets, applySaveMeals, mongoNutritionStore, readMealPlanner, readNutritionPlans, type NutritionDeps } from './nutrition'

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
const other = new Types.ObjectId().toHexString()
const ctx: AuditContext = {
    userId,
    auth: { kind: 'oauth', tokenId: new Types.ObjectId().toHexString(), clientId: 'claude', scopes: ['read', 'write'] },
    source: 'mcp',
    tool: 'plan_meals',
    method: 'TOOL',
    route: '/mcp',
}
const deps: NutritionDeps = {
    store: mongoNutritionStore,
    audit: recordAuditFor,
    newAuditId: () => new Types.ObjectId().toHexString(),
    today: () => '2026-12-20',
}
const m = (calories: number, protein: number, carbs = 0, fat = 0) => ({ calories, protein, carbs, fat })

let trayId: string
beforeEach(async () => {
    await Promise.all([Meal, MealPlanEntry, NutritionPhase, AuditLog].map((x) => (x as typeof AuditLog).collection.deleteMany({})))
    const tray = await Meal.create({ user: userId, name: 'Chicken tray', types: ['lunch', 'dinner'], macros: m(600, 55, 60, 12), order: 0 })
    trayId = String(tray._id)
    await Meal.create({ user: other, name: 'Chicken tray', macros: m(1, 1) })
    await NutritionPhase.create({ user: userId, name: 'Winter cut', startDate: '2026-12-01', endDate: '2027-02-28', kind: 'cut', targets: { calories: 2000, protein: 180 } })
    await MealPlanEntry.create({ user: userId, date: '2026-12-21', slot: 'lunch', meal: tray._id, name: 'Chicken tray', macros: m(600, 55, 60, 12), status: 'planned', order: 0 })
    await MealPlanEntry.create({ user: userId, date: '2026-12-19', slot: 'lunch', meal: tray._id, name: 'Chicken tray', macros: m(600, 55, 60, 12), status: 'eaten', order: 0 })
    await MealPlanEntry.create({ user: userId, date: '2026-12-22', slot: 'dinner', away: true, name: 'Christmas do', status: 'planned', order: 0 })
})

const placements = [
    { date: '2026-12-21', slot: 'dinner', meal: 'chicken tray' },
    { date: '2026-12-21', slot: 'snack', name: 'Apple', macros: { calories: 80 } },
]

describe('applyPlanMeals', () => {
    it('a dry run writes nothing; applying writes the same and one audit entry', async () => {
        const dry = await applyPlanMeals(ctx, { placements }, { dryRun: true }, deps)
        expect(dry).toMatchObject({ ok: true, dryRun: true, summary: { created: 2 } })
        expect(dry.summary.days[0]).toMatchObject({ date: '2026-12-21', before: { calories: 600 }, after: { calories: 1280 }, left: { calories: 720, protein: 70 } })
        expect(await MealPlanEntry.countDocuments({ user: userId })).toBe(3)
        expect(await AuditLog.countDocuments()).toBe(0)

        const applied = await applyPlanMeals(ctx, { placements }, { dryRun: false }, deps)
        expect(applied.changes).toEqual(dry.changes)
        const dinner = await MealPlanEntry.findOne({ user: userId, date: '2026-12-21', slot: 'dinner' }).lean()
        expect(dinner).toMatchObject({ name: 'Chicken tray', status: 'planned', extra: false, order: 0 })
        expect(String(dinner!.meal)).toBe(trayId)
        const apple = await MealPlanEntry.findOne({ user: userId, name: 'Apple' }).lean()
        expect(apple!.meal).toBeUndefined()
        const audit = await AuditLog.findById(applied.auditId).lean()
        expect(audit).toMatchObject({ source: 'mcp', tool: 'plan_meals', action: 'nutrition.plan_meals', summary: { created: 2 } })

        const planner = await readMealPlanner(userId, { start: '2026-12-21', end: '2026-12-22' })
        expect(planner.days[0].total.calories).toBe(1280)
        expect(planner.days[1].slots.dinner![0]).toMatchObject({ away: true, name: 'Christmas do' })
    })

    it('refuses an away slot and writes nothing at all', async () => {
        const res = await applyPlanMeals(ctx, { placements: [...placements, { date: '2026-12-22', slot: 'dinner', meal: 'Chicken tray' }] }, { dryRun: false }, deps)
        expect(res.ok).toBe(false)
        expect(res.errors[0].message).toContain('away note')
        expect(await MealPlanEntry.countDocuments({ user: userId })).toBe(3)
        expect(await AuditLog.countDocuments()).toBe(0)
    })
})

describe('applySaveMeals', () => {
    it('adds new meals and edits existing ones; planned days follow, eaten days keep their figures', async () => {
        const meals = [
            { name: 'Turkey chilli', types: ['dinner'], macros: { calories: 550, protein: 50, carbs: 45, fat: 15 }, batchOf: 4 },
            { name: 'Chicken tray', macros: { calories: 620, protein: 55, carbs: 60, fat: 13 }, notes: 'Weigh cooked' },
        ]
        const res = await applySaveMeals({ ...ctx, tool: 'save_meals' }, { meals }, { dryRun: false }, deps)
        expect(res).toMatchObject({ ok: true, summary: { created: 1, updated: 2, plannedUpdated: 1 } })

        const chilli = await Meal.findOne({ user: userId, name: 'Turkey chilli' }).lean()
        expect(chilli).toMatchObject({ batchOf: 4, batchCook: true, order: 1, types: ['dinner'] })
        const tray = await Meal.findById(trayId).lean()
        expect(tray).toMatchObject({ macros: m(620, 55, 60, 13), notes: 'Weigh cooked', types: ['lunch', 'dinner'] })
        expect((await MealPlanEntry.findOne({ user: userId, date: '2026-12-21' }).lean())!.macros.calories).toBe(620)
        expect((await MealPlanEntry.findOne({ user: userId, date: '2026-12-19' }).lean())!.macros.calories).toBe(600)
        expect((await Meal.findOne({ user: other }).lean())!.macros.calories).toBe(1)
    })
})

describe('applyPlanTargets', () => {
    it('adds a dated change that the Plan read shows, keeping earlier days', async () => {
        const res = await applyPlanTargets({ ...ctx, tool: 'adjust_plan_targets' }, { plan: 'Winter cut', effective_from: '2027-01-04', targets: { calories: 1900 }, reason: 'Slower than planned' }, { dryRun: false }, deps)
        expect(res).toMatchObject({ ok: true, summary: { updated: 1, before: { calories: 2000, protein: 180 }, after: { calories: 1900, protein: 180 } } })
        const plan = await NutritionPhase.findOne({ user: userId }).lean()
        expect(plan!.adjustments).toHaveLength(1)
        expect(plan!.adjustments![0]).toMatchObject({ effectiveFrom: '2027-01-04', targets: { calories: 1900, protein: 180 }, source: 'manual', reason: 'Slower than planned' })

        const [early] = await readNutritionPlans(userId, { date: '2026-12-30', activeOnly: true })
        expect(early.targets).toEqual({ calories: 2000, protein: 180 })
        const [late] = await readNutritionPlans(userId, { date: '2027-01-10', activeOnly: true })
        expect(late.targets).toEqual({ calories: 1900, protein: 180 })
    })
})
