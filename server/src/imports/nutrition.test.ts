import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import Meal from '../models/Meal'
import MealPlanEntry from '../models/MealPlanEntry'
import NutritionPhase from '../models/NutritionPhase'
import AuditLog from '../models/AuditLog'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import {
    applyClearPlanner,
    applyCreatePlan,
    applyDeleteMeals,
    applyDeletePlan,
    applyPlanMeals,
    applyPlanTargets,
    applySaveMeals,
    mongoNutritionStore,
    readMealPlanner,
    readNutritionPlans,
    type NutritionDeps,
} from './nutrition'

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

/** Every document of the nutrition collections, deleted ones included: what "nothing changed" compares. */
async function snapshot() {
    const all = (m: { collection: { find(q: object): { toArray(): Promise<unknown[]> } } }) => m.collection.find({}).toArray()
    return JSON.stringify(await Promise.all([all(Meal), all(MealPlanEntry), all(NutritionPhase)]))
}
const live = async () => ({
    meals: (await Meal.find({ user: userId }).lean()).map((x) => x.name),
    entries: (await MealPlanEntry.find({ user: userId }).sort({ date: 1, slot: 1 }).lean()).map((e) => `${e.date} ${e.slot} ${e.name} ${e.status}`),
})

describe('applyDeleteMeals', () => {
    it('a dry run lists the meal and every planned entry, and changes nothing', async () => {
        const before = await snapshot()
        const dry = await applyDeleteMeals(ctx, { meals: ['CHICKEN TRAY'] }, { dryRun: true }, deps)
        expect(dry).toMatchObject({ ok: true, dryRun: true, summary: { deleted: 2, meals: ['Chicken tray'], plannedRemoved: 1, loggedKept: 1 } })
        expect(dry.changes.map((c) => c.key)).toEqual(['Chicken tray', 'Mon 2026-12-21 lunch: Chicken tray (planned)'])
        expect(dry.changes[1].before).toMatchObject({ date: '2026-12-21', slot: 'lunch', meal: 'Chicken tray', status: 'planned' })
        expect(await snapshot()).toBe(before)
        expect(await AuditLog.countDocuments()).toBe(0)
    })

    it('removes planned entries, keeps eaten and skipped ones with their logged name and macros', async () => {
        await MealPlanEntry.create({ user: userId, date: '2026-12-18', slot: 'dinner', meal: trayId, name: 'Chicken tray', macros: m(590, 50), status: 'skipped', order: 0 })
        const res = await applyDeleteMeals(ctx, { meals: ['chicken tray'] }, { dryRun: false }, deps)
        expect(res).toMatchObject({ ok: true, summary: { plannedRemoved: 1, loggedKept: 2 } })
        expect(await live()).toEqual({
            meals: [],
            entries: ['2026-12-18 dinner Chicken tray skipped', '2026-12-19 lunch Chicken tray eaten', '2026-12-22 dinner Christmas do planned'],
        })
        const eaten = await MealPlanEntry.findOne({ user: userId, status: 'eaten' }).lean()
        expect(eaten?.macros).toMatchObject(m(600, 55, 60, 12))
        // The meal is soft-deleted (can be put back); the audit entry holds every removed document whole.
        const meal = await Meal.findOne({ _id: trayId }, null, { withDeleted: true }).lean()
        expect(meal?.deletedBy).toMatchObject({ source: 'mcp', auditId: res.auditId })
        const audit = await AuditLog.findById(res.auditId).lean()
        expect(audit?.action).toBe('nutrition.delete_meals')
        expect((audit?.changes as { entity: string; before: { _id: string } }[]).map((c) => c.entity)).toEqual(['Meal', 'MealPlanEntry'])
        expect((audit?.changes as { before: Record<string, unknown> }[])[1].before).toHaveProperty('user')
    })

    it('an unknown name is an error and nothing goes', async () => {
        const before = await snapshot()
        const res = await applyDeleteMeals(ctx, { meals: ['Chicken tray', 'Lasagne'] }, { dryRun: false }, deps)
        expect(res.ok).toBe(false)
        expect(res.errors).toEqual([expect.objectContaining({ path: 'meals.1', message: expect.stringContaining('No meal called "Lasagne"') })])
        expect(await snapshot()).toBe(before)
    })

    it('all: true empties only this user’s library; another user’s meal is out of reach', async () => {
        await Meal.create({ user: userId, name: 'Oats', macros: m(300, 20), order: 1 })
        const res = await applyDeleteMeals(ctx, { all: true }, { dryRun: false }, deps)
        expect(res.summary).toMatchObject({ meals: ['Chicken tray', 'Oats'] })
        expect(await Meal.countDocuments({ user: other })).toBe(1)
        const theirs = await Meal.findOne({ user: other }).lean()
        const reach = await applyDeleteMeals(ctx, { meals: [String(theirs!._id)] }, { dryRun: false }, deps)
        expect(reach.ok).toBe(false)
        expect(await Meal.countDocuments({ user: other })).toBe(1)
    })

    it('a failure part-way rolls everything back, and the attempt is recorded', async () => {
        const before = await snapshot()
        const failing: NutritionDeps = {
            ...deps,
            store: {
                ...mongoNutritionStore,
                async execute(user, ops, x) {
                    await mongoNutritionStore.execute(user, ops, x) // every write lands in the transaction…
                    throw new Error('boom') // …then it fails before commit
                },
            },
        }
        await expect(applyDeleteMeals(ctx, { meals: ['Chicken tray'] }, { dryRun: false }, failing)).rejects.toThrow('boom')
        expect(await snapshot()).toBe(before)
        const audit = await AuditLog.findOne().lean()
        expect(audit?.summary).toMatchObject({ failed: true, rolledBack: true })
    })
})

describe('applyClearPlanner', () => {
    beforeEach(async () => {
        const e = (date: string, slot: string, status: string, name = 'Chicken tray') =>
            ({ user: userId, date, slot, meal: trayId, name, macros: m(600, 55), status, order: 1 })
        await MealPlanEntry.create([
            e('2026-12-20', 'lunch', 'planned'),
            e('2026-12-21', 'dinner', 'planned', 'Pasta'),
            e('2026-12-23', 'lunch', 'skipped'),
            e('2026-12-23', 'dinner', 'planned'),
            e('2026-12-24', 'lunch', 'planned'),
        ])
        await MealPlanEntry.create({ user: other, date: '2026-12-21', slot: 'lunch', name: 'Theirs', macros: m(1, 1), status: 'planned', order: 0 })
    })

    it('respects both boundary dates and the slot filter; away notes and logged entries stay', async () => {
        const dry = await applyClearPlanner(ctx, { start: '2026-12-21', end: '2026-12-23', slots: ['lunch', 'dinner'] }, { dryRun: true }, deps)
        expect(dry.changes.map((c) => c.key)).toEqual([
            'Mon 2026-12-21 lunch: Chicken tray (planned)',
            'Mon 2026-12-21 dinner: Pasta (planned)',
            'Wed 2026-12-23 dinner: Chicken tray (planned)',
        ])
        expect(dry.summary).toMatchObject({ removed: 3, awayKept: 1, loggedKept: 1 })
        await applyClearPlanner(ctx, { start: '2026-12-21', end: '2026-12-23', slots: ['dinner'] }, { dryRun: false }, deps)
        expect((await live()).entries).toEqual([
            '2026-12-19 lunch Chicken tray eaten',
            '2026-12-20 lunch Chicken tray planned',
            '2026-12-21 lunch Chicken tray planned',
            '2026-12-22 dinner Christmas do planned',
            '2026-12-23 lunch Chicken tray skipped',
            '2026-12-24 lunch Chicken tray planned',
        ])
        expect(await MealPlanEntry.countDocuments({ user: other })).toBe(1)
    })

    it('removes logged entries only with include_logged, and filters by name', async () => {
        const res = await applyClearPlanner(ctx, { start: '2026-12-01', end: '2027-01-31', meal: 'chicken TRAY', include_logged: true }, { dryRun: false }, deps)
        expect(res.summary).toMatchObject({ removed: 6, awayKept: 0 })
        expect((await live()).entries).toEqual(['2026-12-21 dinner Pasta planned', '2026-12-22 dinner Christmas do planned'])
    })

    it('clears 42 days and more in one call', async () => {
        const res = await applyClearPlanner(ctx, { start: '2026-12-01', end: '2027-02-28' }, { dryRun: true }, deps)
        expect(res).toMatchObject({ ok: true, summary: { removed: 5 } })
        const tooLong = await applyClearPlanner(ctx, { start: '2026-01-01', end: '2027-06-01' }, { dryRun: true }, deps)
        expect(tooLong.ok).toBe(false)
    })
})

describe('save_meals rename', () => {
    it('renames a meal and its planned entries; eaten days keep the old name', async () => {
        const res = await applySaveMeals(ctx, { meals: [{ name: 'chicken tray', newName: 'Chicken & rice tray' }] }, { dryRun: false }, deps)
        expect(res).toMatchObject({ ok: true, summary: { updated: 2, plannedUpdated: 1 } })
        expect(await live()).toEqual({
            meals: ['Chicken & rice tray'],
            entries: ['2026-12-19 lunch Chicken tray eaten', '2026-12-21 lunch Chicken & rice tray planned', '2026-12-22 dinner Christmas do planned'],
        })
    })

    it('refuses a name already taken, or a meal that is not there', async () => {
        await Meal.create({ user: userId, name: 'Oats', macros: m(300, 20), order: 1 })
        const taken = await applySaveMeals(ctx, { meals: [{ name: 'Chicken tray', newName: 'OATS' }] }, { dryRun: false }, deps)
        expect(taken.errors[0]).toMatchObject({ path: 'meals.0.newName', message: expect.stringContaining('already exists') })
        const missing = await applySaveMeals(ctx, { meals: [{ name: 'Lasagne', newName: 'Big lasagne' }] }, { dryRun: true }, deps)
        expect(missing.ok).toBe(false)
        expect((await live()).meals).toEqual(['Chicken tray', 'Oats'])
    })
})

describe('nutrition Plans: create and delete', () => {
    const plan = { name: 'Spring cut', type: 'cut', start_date: '2027-03-01', end_date: '2027-05-31', targets: { calories: 2100, protein: 180 }, weekly_rate_kg: -0.5 }

    it('creates a Plan when there are none', async () => {
        await NutritionPhase.collection.deleteMany({})
        const dry = await applyCreatePlan(ctx, plan, { dryRun: true }, deps)
        expect(dry).toMatchObject({ ok: true, summary: { created: 1 } })
        expect(await NutritionPhase.countDocuments()).toBe(0)
        await applyCreatePlan(ctx, plan, { dryRun: false }, deps)
        const [view] = await readNutritionPlans(userId, { date: '2027-03-10', activeOnly: true })
        expect(view).toMatchObject({ name: 'Spring cut', kind: 'cut', targets: { calories: 2100, protein: 180 } })
    })

    it('rejects an overlapping Plan, naming it, and a missing calories target', async () => {
        const res = await applyCreatePlan(ctx, { ...plan, start_date: '2027-02-28' }, { dryRun: true }, deps)
        expect(res.errors[0].message).toContain('overlaps "Winter cut"')
        const noKcal = await applyCreatePlan(ctx, { ...plan, targets: { protein: 180 } }, { dryRun: true }, deps)
        expect(noKcal.errors[0].path).toBe('targets.calories')
    })

    it('deletes a Plan by name without touching meals or planner entries', async () => {
        const before = await live()
        const res = await applyDeletePlan(ctx, { plan: 'winter CUT' }, { dryRun: false }, deps)
        expect(res).toMatchObject({ ok: true, summary: { deleted: 1, plan: 'Winter cut' } })
        expect(await NutritionPhase.countDocuments({ user: userId })).toBe(0)
        expect(await live()).toEqual(before)
        const missing = await applyDeletePlan(ctx, { plan: 'Winter cut' }, { dryRun: true }, deps)
        expect(missing.ok).toBe(false)
    })
})
