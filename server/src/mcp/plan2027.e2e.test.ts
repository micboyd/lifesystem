import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Server } from 'http'
import type { AddressInfo } from 'net'
import { randomBytes } from 'crypto'
import mongoose from 'mongoose'
import bcrypt from 'bcryptjs'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { createApp } from '../app'
import User from '../models/User'
import AuditLog from '../models/AuditLog'
import FitnessPlanEntry from '../models/FitnessPlanEntry'
import { connect, mcpClient, textOf } from './testClient'

/**
 * Claude running the 2027 plan through the remote connector, end to end:
 * OAuth, then MCP over HTTP onto the in-memory database. The clock reads
 * 20 July 2027, so the race day, the scan and the June checkpoint are judged
 * as they would be that week.
 */
let mongo: MongoMemoryReplSet
let server: Server
let base: string
let client: Client
const EMAIL = 'plan@example.test'
const PASSWORD = 'correct horse battery staple'
const TODAY = '2027-07-20'

type Json = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
    await mongoose.connect(mongo.getUri())
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T08:00:00Z`), shouldAdvanceTime: true })
    process.env.OAUTH_SECRET = randomBytes(32).toString('hex')
    await User.create({ name: 'Me', email: EMAIL, password: await bcrypt.hash(PASSWORD, 4) })
    server = createApp().listen(0)
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    process.env.PUBLIC_BASE_URL = base
}, 120_000)

// Two connections, as two conversations would make: each token has its own
// 20-writes-a-minute limit (dry runs count), and the plan takes about 25.
// Scenarios 1–3 use the first, 4–7 the second.
const clients: Client[] = []
let scenario = 0
beforeEach(async () => {
    if (!clients.length) {
        for (let i = 0; i < 2; i++) {
            const tokens = await connect({ base, email: EMAIL, password: PASSWORD }, { allowWrite: true })
            clients.push(await mcpClient(base, tokens.access_token))
        }
    }
    client = clients[scenario++ < 3 ? 0 : 1]
})

afterAll(async () => {
    for (const c of clients) await c.close()
    server?.close()
    vi.useRealTimers()
    delete process.env.PUBLIC_BASE_URL
    await mongoose.disconnect()
    await mongo?.stop()
})

const call = async (name: string, args: Json): Promise<Json> => textOf(await client.callTool({ name, arguments: args })) as Json

/** Dry run first, as Claude must; then apply, check it applied cleanly and was audited as mcp. */
async function apply(name: string, args: Json): Promise<Json> {
    const audits = await AuditLog.countDocuments()
    const dry = await call(name, args)
    expect(dry, `${name} dry run`).toMatchObject({ dryRun: true, ok: true })
    expect(await AuditLog.countDocuments()).toBe(audits)
    const res = await call(name, { ...args, dry_run: false })
    expect(res, `${name} applied`).toMatchObject({ dryRun: false, ok: true })
    expect(await AuditLog.countDocuments()).toBe(audits + 1)
    expect(await AuditLog.findById(res.auditId).lean()).toMatchObject({ source: 'mcp' })
    return res
}

const planner = (start: string, end: string, details = false) =>
    call('get_fitness_planner', { start, end, include_log_details: details }) as Promise<{ days: Json[] }>
const entriesOf = (view: { days: Json[] }) => view.days.flatMap((d) => d.entries.map((e: Json) => ({ date: d.date, ...e })))
const goal = async (name: string): Promise<Json> => ((await call('get_goals', {})).goals as Json[]).find((g) => g.name === name)!

const PHASES = [
    { name: 'Base', start: '2027-01-04', end: '2027-02-28', focus: 'Volume and aerobic base' },
    { name: 'Build', start: '2027-03-01', end: '2027-04-30', focus: 'Strength' },
    { name: 'Race prep', start: '2027-05-01', end: '2027-07-04', focus: 'Half marathon' },
    { name: 'Pre-season', start: '2027-07-05', end: '2027-08-31', focus: 'Rugby fitness' },
    { name: 'Season', start: '2027-09-01', end: '2027-12-31', focus: 'Matches; hold strength' },
]

describe('the 2027 plan through the remote MCP', () => {
    it('1. the library, then a training year in five phases with bench loads by phase', async () => {
        await apply('save_fitness_library', {
            exercises: [{ name: 'Bench press' }],
            workouts: [{ name: 'Upper A', main: [{ name: 'Bench press', sets: 5, reps: '5' }] }],
            sessions: [
                { name: 'Club session', category: 'HIIT', duration: 90, dayRole: 'club' },
                { name: 'League match', category: 'HIIT', duration: 80, dayRole: 'match' },
                { name: 'Long run', category: 'Endurance', duration: 75 },
            ],
        })
        await apply('save_training_plan', {
            name: '2027',
            start: '2027-01-04',
            end: '2027-12-31',
            goal: 'Half marathon in July, then a full rugby season',
            phases: PHASES,
            loads: [
                { exercise: 'Bench press', phase: 'Base', weight_kg: 80, sets: 5, reps: 5 },
                { exercise: 'Bench press', phase: 'Build', weight_kg: 87.5, sets: 5, reps: 3 },
                { exercise: 'Bench press', phase: 'Race prep', weight_kg: 85, sets: 3, reps: 5 },
            ],
        })
        // Saving the same plan again changes nothing.
        const again = await call('save_training_plan', { plan: '2027', phases: PHASES, dry_run: false })
        expect(again).toMatchObject({ ok: true, summary: { created: 0, updated: 0 } })

        const plans = (await call('get_training_plans', {})) as Json
        const plan = (plans.plans ?? plans)[0] as Json
        expect(plan.name).toBe('2027')
        expect(plan.phases.map((p: Json) => p.name)).toEqual(PHASES.map((p) => p.name))

        await apply('edit_fitness_planner', {
            add: [
                { date: '2027-01-04', workout: 'Upper A', plan: '2027' },
                { date: '2027-03-01', workout: 'Upper A', plan: '2027' },
            ],
        })
        const loadOn = async (day: string) => {
            const [e] = entriesOf(await planner(day, day, true))
            return { phase: e.phase, bench: e.loads?.find((l: Json) => l.exercise === 'Bench press')?.weight_kg }
        }
        expect(await loadOn('2027-01-04')).toEqual({ phase: 'Base', bench: 80 })
        expect(await loadOn('2027-03-01')).toEqual({ phase: 'Build', bench: 87.5 })
    })

    it('2. weekly Tuesday club sessions with an except, a move and a replace survive re-sending the add', async () => {
        const add = [{ date: '2027-01-05', session: 'Club session', plan: '2027', part: 'evening', repeat: { every_weeks: 1, until: '2027-02-23', except: ['2027-01-19'] } }]
        await apply('edit_fitness_planner', { add })
        const club = () => planner('2027-01-04', '2027-02-28').then((v) => entriesOf(v).filter((e) => e.kind === 'conditioning'))
        let tuesdays = await club()
        expect(tuesdays.map((e) => e.date)).toEqual(['2027-01-05', '2027-01-12', '2027-01-26', '2027-02-02', '2027-02-09', '2027-02-16', '2027-02-23'])

        const byDate = (d: string) => tuesdays.find((e) => e.date === d)!.id
        await apply('edit_fitness_planner', {
            update: [
                { id: byDate('2027-01-12'), date: '2027-01-13' },
                { id: byDate('2027-01-26'), replace: { session: 'Long run' } },
            ],
        })

        const before = await FitnessPlanEntry.countDocuments()
        const resent = await call('edit_fitness_planner', { add, dry_run: false })
        expect(resent.ok).toBe(true)
        expect(await FitnessPlanEntry.countDocuments()).toBe(before)
        tuesdays = await club()
        expect(tuesdays.map((e) => `${e.date} ${e.name}`)).toEqual([
            '2027-01-05 Club session',
            '2027-01-13 Club session',
            '2027-01-26 Long run',
            '2027-02-02 Club session',
            '2027-02-09 Club session',
            '2027-02-16 Club session',
            '2027-02-23 Club session',
        ])
        expect(tuesdays.every((e) => e.plan === '2027')).toBe(true)
    })

    it('3. five goals, served by the plan', async () => {
        const goals = [
            {
                name: 'Bench 100 kg',
                start: '2027-01-01',
                due: '2027-12-31',
                track: { type: 'lift', exercise: 'Bench press', kg: 100, reps: 1 },
                checkpoints: [{ due: '2027-06-30', label: 'Bench 90 kg', weight_kg: 90 }],
                served_by: { training_plans: ['2027'] },
            },
            { name: 'Half marathon', start: '2027-01-01', due: '2027-07-04', track: { type: 'run', km: 21.1, minutes: 110, on_date: '2027-07-04' } },
            { name: '22% body fat', start: '2027-01-01', due: '2027-09-30', track: { type: 'body', body_fat_pct: 22, needs_scan: true } },
            { name: 'Emergency fund', start: '2027-01-01', due: '2027-12-31', track: { type: 'number', unit: '£', start: 0, target: 6000 } },
            {
                name: 'Coaching badge',
                start: '2027-01-01',
                due: '2027-10-31',
                track: { type: 'milestones', milestones: [{ title: 'Book the course', due: '2027-03-31' }, { title: 'Pass the assessment', due: '2027-10-31' }] },
            },
        ]
        const res = await apply('save_goals', { goals })
        expect(res.summary.created).toBe(5)
        const again = await call('save_goals', { goals, dry_run: false })
        expect(again).toMatchObject({ ok: true, summary: { created: 0 } })
        expect(((await call('get_goals', {})).goals as Json[]).map((g) => g.name).sort()).toEqual(goals.map((g) => g.name).sort())
        expect((await goal('Bench 100 kg')).served_by.training_plans.map((p: Json) => p.name)).toEqual(['2027'])
    })

    it('4. a half marathon run on 11 July misses a 4 July race; the same run on 4 July completes it', async () => {
        const logged = await apply('save_fitness_logs', { add: [{ date: '2027-07-11', name: 'Half marathon', distance_km: 21.1, time: '1:48:30' }] })
        expect((await goal('Half marathon')).verdict).not.toBe('done')

        const id = logged.changes.find((c: Json) => c.op === 'create' || c.kind === 'create')?.id ?? (await planner('2027-07-11', '2027-07-11')).days[0].logs[0].id
        await apply('save_fitness_logs', { update: [{ id, date: '2027-07-04' }] })
        expect(await goal('Half marathon')).toMatchObject({ verdict: 'done', met_on: '2027-07-04' })
    })

    it('5. 22% body fat from the scales does not count for a scan goal; a scan does', async () => {
        await apply('save_body_log', { readings: [{ date: '2027-07-12', weight_kg: 88, body_fat_pct: 22, body_fat_method: 'scale' }] })
        expect((await goal('22% body fat')).verdict).not.toBe('done')
        await apply('save_body_log', { readings: [{ date: '2027-07-15', weight_kg: 87.8, body_fat_pct: 22, body_fat_method: 'scan' }] })
        expect(await goal('22% body fat')).toMatchObject({ verdict: 'done', met_on: '2027-07-15' })
    })

    it('6. a cut that shifts calories by training day keeps each week averaging the target', async () => {
        await apply('create_nutrition_plan', {
            name: 'Base cut',
            type: 'cut',
            start_date: '2027-01-04',
            end_date: '2027-02-28',
            targets: { calories: 2400, protein: 200 },
            weekly_rate_kg: -0.5,
            goal: { mode: 'weight-loss', target_weight_kg: 85 },
            training_days: { hard_kcal: 300, rest_kcal: 300, balance_week: true },
        })
        const week = (await call('get_meal_planner', { start: '2027-01-04', end: '2027-01-10' })) as { days: Json[] }
        expect(week.days.map((d) => d.dayType)).toEqual(['standard', 'hard', 'rest', 'rest', 'rest', 'rest', 'rest'])
        const kcal = week.days.map((d) => d.targets.calories as number)
        expect(kcal.reduce((a, b) => a + b, 0)).toBe(2400 * 7)
        expect(kcal[1]).toBeGreaterThan(kcal[0])
        expect(kcal[0]).toBeGreaterThan(kcal[2])
        expect(week.days.every((d) => d.baseTargets.calories === 2400 && d.targets.protein === 200)).toBe(true)
    })

    it('7. the weekly review shows the missed bench checkpoint as at risk', async () => {
        const review = (await call('get_weekly_review', { today: TODAY })) as Json
        expect(review.week).toMatchObject({ start: '2027-07-12', end: '2027-07-18' })
        const bench = (review.goals as Json[]).find((g) => g.name === 'Bench 100 kg')!
        expect(bench).toMatchObject({ verdict: 'at_risk' })
        expect(bench.reason).toMatch(/90/)
        expect(review.body.latest).toMatchObject({ date: '2027-07-15', body_fat_pct: 22, body_fat_method: 'scan' })
    })
})
