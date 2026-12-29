import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import Workout from '../models/Workout'
import ConditioningSession from '../models/ConditioningSession'
import FitnessPlanEntry from '../models/FitnessPlanEntry'
import WorkoutLog from '../models/WorkoutLog'
import MealPlanEntry from '../models/MealPlanEntry'
import NutritionPhase from '../models/NutritionPhase'
import WeightLog from '../models/WeightLog'
import Calendar from '../models/Calendar'
import Event from '../models/Event'
import GarminDay from '../models/GarminDay'
import TrainingPlan from '../models/TrainingPlan'
import FitnessGoal from '../models/FitnessGoal'
import Goal from '../models/Goal'
import AuditLog from '../models/AuditLog'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import { applySaveGoals } from './goals'
import { readWeeklyReview } from './review'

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
// Wednesday: the review covers Monday 1 to Sunday 7 March.
const today = '2027-03-10'
const deps = { audit: recordAuditFor, newAuditId: () => new Types.ObjectId().toHexString(), today: () => today }
const MODELS = [Workout, ConditioningSession, FitnessPlanEntry, WorkoutLog, MealPlanEntry, NutritionPhase, WeightLog, Calendar, Event, GarminDay, TrainingPlan, FitnessGoal, Goal, AuditLog]

beforeEach(async () => {
    await Promise.all(MODELS.map((m) => (m as typeof AuditLog).collection.deleteMany({})))
    const w = await Workout.create({ user: userId, name: 'Upper A' })
    const run = await ConditioningSession.create({ user: userId, name: 'Easy run', duration: 30, category: 'Cardio' })
    const entry = (date: string, kind: 'workout' | 'conditioning', item: Types.ObjectId, more = {}) =>
        FitnessPlanEntry.create({ user: userId, date, part: 'morning', kind, ...(kind === 'workout' ? { workout: item } : { session: item }), order: 0, ...more })
    await entry('2027-03-02', 'workout', w._id)
    await WorkoutLog.create({ user: userId, workout: w._id, name: 'Upper A', date: '2027-03-02', exercises: [] })
    await entry('2027-03-04', 'conditioning', run._id) // missed
    await entry('2027-03-06', 'workout', w._id, { skipped: true })
    await entry('2027-03-12', 'workout', w._id)
    await entry('2027-03-13', 'conditioning', run._id)

    await NutritionPhase.create({ user: userId, name: 'Spring cut', startDate: '2027-01-04', endDate: '2027-03-14', kind: 'cut', targets: { calories: 2400, protein: 200 } })
    await NutritionPhase.create({ user: userId, name: 'Summer', startDate: '2027-03-15', endDate: '2027-08-31', kind: 'maintain', targets: { calories: 2800 } })
    await MealPlanEntry.create({ user: userId, date: '2027-03-01', slot: 'lunch', name: 'Chicken', macros: { calories: 2400, protein: 200, carbs: 200, fat: 70 }, status: 'eaten', order: 0 })
    await WeightLog.create({ user: userId, date: '2027-03-03', weight: 85, bodyFat: 22, bodyFatMethod: 'scale' })

    const cal = await Calendar.create({ user: userId, name: 'Personal', isDefault: true })
    const event = (title: string, date: string, alcohol = false) =>
        Event.create({ user: userId, calendar: cal._id, title, startDate: date, endDate: date, startPart: 'evening', endPart: 'evening', allDay: false, alcohol })
    await event('Valentine’s dinner', '2027-02-14', true)
    await event('Pub quiz', '2027-03-05', true)
    await event('Pub quiz again', '2027-03-05', true)
    await event('Wedding', '2027-03-20', true)
    await event('Dentist', '2027-03-11')

    for (const d of ['2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05']) await GarminDay.create({ user: userId, date: d, sleepMin: d === '2027-03-03' ? 360 : 450 })
    await TrainingPlan.create({ user: userId, name: '2027 Plan', planStart: '2027-01-04', planEnd: '2027-12-31', phases: [{ name: 'Build', start: '2027-03-15', end: '2027-05-31' }] })

    await applySaveGoals(
        ctx,
        {
            goals: [
                {
                    name: 'Raise £1,000',
                    due: '2027-09-30',
                    track: { type: 'number', unit: '£', start: 0, target: 1000 },
                    checkpoints: [
                        { due: '2027-03-08', label: '£250', value: 250 },
                        { due: '2027-03-22', label: '£400', value: 400 },
                    ],
                },
            ],
            log: [{ goal: 'Raise £1,000', date: '2027-03-01', value: 120 }],
        },
        { dryRun: false },
        deps
    )
    // The first run also builds every collection's indexes.
}, 60_000)

describe('get_weekly_review', () => {
    it('covers training, food, body, goals, the next 14 days, drinking, sleep and the focus', async () => {
        const v = await readWeeklyReview(userId, { today })
        expect(v.week).toEqual({ start: '2027-03-01', end: '2027-03-07', ends_today: false })
        expect(v.training).toMatchObject({ sessions: { done: 1, of: 3 }, missed: 1, skipped: 1 })
        expect(v.nutrition.plan).toBe('Spring cut')
        expect(v.body.latest).toEqual({ date: '2027-03-03', weight_kg: 85, body_fat_pct: 22, body_fat_method: 'scale' })

        const goal = v.goals.find((g) => g.name === 'Raise £1,000')!
        expect(goal.verdict).toBe('at_risk')
        expect(goal.reason).toMatch(/£250/)
        expect(goal.next_checkpoint).toMatchObject({ label: '£400', due: '2027-03-22' })

        const days = Object.fromEntries(v.next_14_days.map((d) => [d.date, d]))
        expect(days['2027-03-11'].events[0].title).toBe('Dentist')
        expect(days['2027-03-12'].training[0]).toMatchObject({ name: 'Upper A', kind: 'workout' })
        expect(days['2027-03-15'].plans).toEqual(expect.arrayContaining(['Nutrition Plan “Summer” starts', '2027 Plan: Build phase starts']))
        expect(days['2027-03-14'].plans).toContain('Nutrition Plan “Spring cut” ends')
        expect(days['2027-03-20'].events[0]).toMatchObject({ title: 'Wedding', drinking: true })
        expect(days['2027-03-22'].goals[0]).toMatch(/Raise £1,000: checkpoint £400/)
        expect(v.next_14_days.every((d) => d.date >= today && d.date <= '2027-03-23')).toBe(true)

        // Two drinking events on one night count as one day.
        expect(v.alcohol.this_month).toMatchObject({ month: '2027-03', days: 2 })
        expect(v.alcohol.this_month.events).toHaveLength(3)
        expect(v.alcohol.last_month).toMatchObject({ month: '2027-02', days: 1 })

        expect(v.sleep.week).toMatchObject({ nights: 5, short_nights: 1 })
        // The bank isn't set up in tests: spending is reported as missing, not as £0.
        expect(v.spending).toBeNull()
        expect(v.missing).toContain('spending')
        expect(v.focus?.title).toBeTruthy()
    })

    it('on a Sunday reviews the week ending today', async () => {
        const v = await readWeeklyReview(userId, { today: '2027-03-07' })
        expect(v.week).toEqual({ start: '2027-03-01', end: '2027-03-07', ends_today: true })
    })

    it('gives every goal’s tier, in tier order', async () => {
        const add = (name: string, tier?: string) => ({ name, track: { type: 'milestones' }, ...(tier ? { tier } : {}) })
        await applySaveGoals(ctx, { goals: [add('Bonus', 'stretch'), add('Year', 'full_year'), add('Half', 'half_year')] }, { dryRun: false }, deps)
        const v = await readWeeklyReview(userId, { today })
        expect(v.goals.map((g) => [g.name, g.tier])).toEqual([
            ['Half', 'half_year'],
            ['Year', 'full_year'],
            ['Bonus', 'stretch'],
            ['Raise £1,000', null],
        ])
    })

    it('a stretch goal keeps its true verdict and never becomes the focus', async () => {
        const before = await readWeeklyReview(userId, { today })
        await applySaveGoals(
            ctx,
            {
                goals: [
                    { name: 'Raise £1,000', tier: 'stretch' },
                    { name: 'Missed bonus', start: '2027-01-01', due: '2027-03-05', tier: 'stretch', track: { type: 'number', unit: 'users', start: 0, target: 50 } },
                ],
            },
            { dryRun: false },
            deps
        )
        const v = await readWeeklyReview(userId, { today })
        expect(v.goals.find((g) => g.name === 'Raise £1,000')!.verdict).toBe('at_risk')
        expect(v.goals.find((g) => g.name === 'Missed bonus')!.verdict).toBe('missed')
        expect(v.focus).toEqual(before.focus)
        // Nor when a goal is all there is to pick from.
        await Promise.all([FitnessPlanEntry, WorkoutLog, MealPlanEntry, NutritionPhase, WeightLog, GarminDay].map((m) => (m as unknown as typeof AuditLog).collection.deleteMany({})))
        const bare = await readWeeklyReview(userId, { today })
        expect(bare.goals).toHaveLength(2)
        expect(JSON.stringify(bare.focus)).not.toMatch(/Raise|Missed bonus/)
    })
})
