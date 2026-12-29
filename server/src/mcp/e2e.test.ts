import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Server } from 'http'
import type { AddressInfo } from 'net'
import { randomBytes } from 'crypto'
import mongoose from 'mongoose'
import bcrypt from 'bcryptjs'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import samplePlan from '../../../docs/imports/finance-plan-2026-12.json'
import { createApp } from '../app'
import { TOOLS } from '@adminlife/shared'
import User from '../models/User'
import AuditLog from '../models/AuditLog'
import FinanceEntry from '../models/FinanceEntry'
import Meal from '../models/Meal'
import MealPlanEntry from '../models/MealPlanEntry'
import { applyFinance } from '../imports/finance'
import { connect as connectAs, form, mcpClient as mcpClientAt, textOf } from './testClient'

/**
 * The whole remote connector, over HTTP, the way Claude uses it: discover
 * auth from a 401, register, sign in on the consent page, swap the code for
 * tokens (PKCE), then initialize MCP and call both tools.
 */
let mongo: MongoMemoryReplSet
let server: Server
let base: string
const EMAIL = 'me@example.test'
const PASSWORD = 'correct horse battery staple'

beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
    await mongoose.connect(mongo.getUri())
    await FinanceEntry.syncIndexes()
    process.env.OAUTH_SECRET = randomBytes(32).toString('hex')
    const user = await User.create({ name: 'Me', email: EMAIL, password: await bcrypt.hash(PASSWORD, 4) })
    await applyFinance(
        { userId: String(user._id), auth: { kind: 'session' }, source: 'web', method: 'POST', route: '/api/finances/import' },
        samplePlan,
        { dryRun: false }
    )
    server = createApp().listen(0)
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    process.env.PUBLIC_BASE_URL = base
}, 120_000)

afterAll(async () => {
    server?.close()
    delete process.env.PUBLIC_BASE_URL
    await mongoose.disconnect()
    await mongo?.stop()
})

const target = () => ({ base, email: EMAIL, password: PASSWORD })
const connect = (opts: { allowWrite: boolean }) => connectAs(target(), opts)
const mcpClient = (token: string) => mcpClientAt(base, token)


describe('remote MCP over OAuth', () => {
    it('answers an unauthenticated call with 401 and where to find auth', async () => {
        const res = await fetch(`${base}/mcp`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
        })
        expect(res.status).toBe(401)
        const challenge = res.headers.get('www-authenticate')!
        expect(challenge).toContain(`resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`)

        const prm = await (await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).json()
        expect(prm).toMatchObject({ resource: `${base}/mcp`, authorization_servers: [base] })
        const as = await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()
        expect(as).toMatchObject({ issuer: base, code_challenge_methods_supported: ['S256'], registration_endpoint: `${base}/register` })
    })

    it('refuses a made-up token with invalid_token', async () => {
        const res = await fetch(`${base}/mcp`, { method: 'POST', headers: { Authorization: 'Bearer aloat_madeup', 'Content-Type': 'application/json' }, body: '{}' })
        expect(res.status).toBe(401)
        expect(res.headers.get('www-authenticate')).toContain('error="invalid_token"')
    })

    it('after OAuth: initialize, list and call both tools; applying is audited as mcp', async () => {
        const tokens = await connect({ allowWrite: true })
        expect(tokens.scope).toBe('read write')
        const client = await mcpClient(tokens.access_token)
        expect(client.getServerVersion()?.name).toBe('adminlife')

        const { tools } = await client.listTools()
        expect(tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name))

        const month = textOf(await client.callTool({ name: 'get_finance_month', arguments: { month: '2026-12' } }))
        expect(month.groups.map((g: { name: string }) => g.name)).toEqual(['Income', 'Bills', 'Spending', 'Savings'])
        expect(month.totals.income).toBe(4523.9)

        const plan = { month: '2027-01', groups: [{ name: 'Income', rows: [{ name: 'Salary', amount: 4000 }] }] }
        const dry = await client.callTool({ name: 'apply_finance_plan', arguments: { plan } })
        expect(textOf(dry)).toMatchObject({ dryRun: true, ok: true, summary: { updated: 1 } })
        expect(await AuditLog.countDocuments({ source: 'mcp' })).toBe(0)

        const applied = textOf(await client.callTool({ name: 'apply_finance_plan', arguments: { plan, dry_run: false } }))
        expect(applied).toMatchObject({ dryRun: false, ok: true })
        const audit = await AuditLog.findById(applied.auditId).lean()
        expect(audit).toMatchObject({ source: 'mcp', tool: 'apply_finance_plan', action: 'finance.import' })

        const jan = textOf(await client.callTool({ name: 'get_finance_month', arguments: { month: '2027-01' } }))
        expect(jan.groups[0].rows[0]).toMatchObject({ name: 'Salary', amount: 4000 })
        const dec = textOf(await client.callTool({ name: 'get_finance_month', arguments: { month: '2026-12' } }))
        expect(dec.groups[0].rows[0]).toMatchObject({ name: 'Salary', amount: 3879.9 })
        await client.close()
    })

    it('nutrition and blocks: preview, apply, read back; all audited as mcp', async () => {
        const tokens = await connect({ allowWrite: true })
        const client = await mcpClient(tokens.access_token)
        const meals = [{ name: 'Turkey chilli', types: ['dinner'], macros: { calories: 550, protein: 50, carbs: 45, fat: 15 } }]
        expect(textOf(await client.callTool({ name: 'save_meals', arguments: { meals } }))).toMatchObject({ dryRun: true, ok: true, summary: { created: 1 } })
        expect(await Meal.countDocuments()).toBe(0)
        const saved = textOf(await client.callTool({ name: 'save_meals', arguments: { meals, dry_run: false } }))
        expect(await AuditLog.findById(saved.auditId).lean()).toMatchObject({ source: 'mcp', tool: 'save_meals' })

        const library = textOf(await client.callTool({ name: 'get_meal_library', arguments: { types: ['dinner'] } }))
        expect(library).toEqual([{ id: expect.any(String), name: 'Turkey chilli', types: ['dinner'], macros: meals[0].macros, ingredients: [] }])

        const placements = [{ date: '2027-01-04', slot: 'dinner', meal: 'turkey chilli' }]
        const bad = await client.callTool({ name: 'plan_meals', arguments: { placements: [{ date: '2027-01-04', slot: 'dinner', meal: 'Lasagne' }] } })
        expect(bad.isError).toBe(true)
        const placed = textOf(await client.callTool({ name: 'plan_meals', arguments: { placements, dry_run: false } }))
        expect(placed).toMatchObject({ ok: true, summary: { created: 1 } })
        expect(await MealPlanEntry.countDocuments()).toBe(1)

        const week = textOf(await client.callTool({ name: 'get_meal_planner', arguments: { start: '2027-01-04' } }))
        expect(week.days).toHaveLength(7)
        expect(week.days[0]).toMatchObject({ weekday: 'Monday', slots: { dinner: [{ name: 'Turkey chilli', status: 'planned' }] }, total: { calories: 550 } })
        expect(textOf(await client.callTool({ name: 'get_nutrition_plans', arguments: {} }))).toEqual([])

        // Blocks, on the same connection (each sign-in counts against the consent page's limiter).
        const add = [{ name: 'Rugby and running base', start_date: '2027-01-04', end_date: '2027-04-30' }]
        expect(textOf(await client.callTool({ name: 'edit_blocks', arguments: { add } }))).toMatchObject({ dryRun: true, ok: true, summary: { created: 1 } })
        expect(textOf(await client.callTool({ name: 'get_blocks', arguments: {} }))).toEqual([])
        const applied = textOf(await client.callTool({ name: 'edit_blocks', arguments: { add, dry_run: false } }))
        expect(await AuditLog.findById(applied.auditId).lean()).toMatchObject({ source: 'mcp', tool: 'edit_blocks', action: 'calendar.edit_blocks' })
        expect(textOf(await client.callTool({ name: 'get_blocks', arguments: { start: '2027-04-30', end: '2027-05-31' } }))).toMatchObject([{ name: 'Rugby and running base', color: 'neutral' }])
        const clash = await client.callTool({ name: 'edit_blocks', arguments: { add, dry_run: false } })
        expect(clash.isError).toBe(true)
        await client.close()
    })

    it('a read-only connection can read but not apply', async () => {
        const tokens = await connect({ allowWrite: false })
        expect(tokens.scope).toBe('read')
        const client = await mcpClient(tokens.access_token)
        const read = await client.callTool({ name: 'get_finance_month', arguments: { month: '2026-12' } })
        expect(read.isError).toBe(false)
        const write = await client.callTool({ name: 'apply_finance_plan', arguments: { plan: samplePlan } })
        expect(write.isError).toBe(true)
        expect((write as { content: { text: string }[] }).content[0].text).toContain('"write" scope')
        await client.close()
    })

    it('refreshed tokens keep working; OAuth tokens are refused on /api; GET /mcp is 405', async () => {
        const tokens = await connect({ allowWrite: true })
        const refreshed = await (await fetch(`${base}/token`, form({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: tokens.clientId }))).json() as Record<string, string>
        const client = await mcpClient(refreshed.access_token)
        expect((await client.listTools()).tools).toHaveLength(TOOLS.length)
        await client.close()

        const api = await fetch(`${base}/api/export/finance-month?month=2026-12`, { headers: { Authorization: `Bearer ${refreshed.access_token}` } })
        expect(api.status).toBe(401)
        const get = await fetch(`${base}/mcp`, { headers: { Authorization: `Bearer ${refreshed.access_token}` } })
        expect(get.status).toBe(405)
    })
})
