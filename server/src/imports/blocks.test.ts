import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Server } from 'http'
import type { AddressInfo } from 'net'
import jwt from 'jsonwebtoken'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { createApp } from '../app'
import AuditLog from '../models/AuditLog'
import Block from '../models/Block'
import type { AuditContext } from '../lib/audit'
import { applyEditBlocks, readBlocks } from './blocks'

let mongo: MongoMemoryReplSet
let server: Server
let base: string
const oldSecret = process.env.JWT_SECRET
beforeAll(async () => {
    process.env.JWT_SECRET = 'blocks-test'
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
    // The app loads every model; only blocks and the audit log are needed here.
    await mongoose.connect(mongo.getUri(), { autoIndex: false, autoCreate: false })
    await Promise.all([Block.createCollection(), AuditLog.createCollection()])
    server = createApp().listen(0)
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}, 120_000)
afterAll(async () => {
    server?.close()
    if (oldSecret === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = oldSecret
    await mongoose.disconnect()
    await mongo?.stop()
})

const me = new Types.ObjectId().toHexString()
const other = new Types.ObjectId().toHexString()
const ctxFor = (userId: string): AuditContext => ({
    userId,
    auth: { kind: 'oauth', tokenId: new Types.ObjectId().toHexString(), clientId: 'claude', scopes: ['read', 'write'] },
    source: 'mcp',
    tool: 'edit_blocks',
    method: 'TOOL',
    route: '/mcp',
})
const apply = (p: unknown, dryRun = false, user = me) => applyEditBlocks(ctxFor(user), p, { dryRun })
const names = async (user = me) => (await readBlocks(user, {})).map((b) => `${b.name} ${b.startDate} ${b.endDate}`)
const snapshot = async () => JSON.stringify([await Block.find().lean(), await AuditLog.find().lean()])

let rugby: string, summer: string, theirs: string
beforeEach(async () => {
    await Promise.all([Block.deleteMany({}), AuditLog.deleteMany({})])
    rugby = String((await Block.create({ user: me, name: 'Rugby', startDate: '2027-01-04', endDate: '2027-04-30', color: 'blue', note: 'Base' }))._id)
    summer = String((await Block.create({ user: me, name: 'Summer', startDate: '2027-06-01', endDate: '2027-08-31' }))._id)
    theirs = String((await Block.create({ user: other, name: 'Theirs', startDate: '2027-01-01', endDate: '2027-12-31' }))._id)
})

describe('readBlocks', () => {
    it('returns blocks touching the range, ends included', async () => {
        const read = async (start?: string, end?: string) => (await readBlocks(me, { start, end })).map((b) => b.name)
        expect(await read()).toEqual(['Rugby', 'Summer'])
        expect(await read('2027-04-30', '2027-06-01')).toEqual(['Rugby', 'Summer'])
        expect(await read('2027-05-01', '2027-05-31')).toEqual([])
        expect(await read('2027-05-01')).toEqual(['Summer'])
        expect(await read(undefined, '2027-05-31')).toEqual(['Rugby'])
    })

    it('marks the current block on its first and last day only', async () => {
        const current = async (today: string) => (await readBlocks(me, {}, today)).filter((b) => b.current).map((b) => b.name)
        expect(await current('2027-01-03')).toEqual([])
        expect(await current('2027-01-04')).toEqual(['Rugby'])
        expect(await current('2027-04-30')).toEqual(['Rugby'])
        expect(await current('2027-05-01')).toEqual([])
    })
})

describe('applyEditBlocks', () => {
    it('a dry run reports the changes and writes nothing', async () => {
        const before = await snapshot()
        const r = await apply({ add: [{ name: 'May', start_date: '2027-05-01', end_date: '2027-05-31' }], update: [{ id: rugby, note: null }], remove: [{ id: summer }] }, true)
        expect(r).toMatchObject({ dryRun: true, ok: true, summary: { created: 1, updated: 1, deleted: 1 } })
        expect(r.auditId).toBeUndefined()
        expect(await snapshot()).toBe(before)
    })

    it('applies adds, updates and removes together, with one audit entry holding the removed block', async () => {
        const r = await apply({ add: [{ name: ' May ', start_date: '2027-05-01', end_date: '2027-05-31' }], update: [{ id: rugby, note: null }], remove: [{ id: summer }] })
        expect(r.ok).toBe(true)
        expect(await names()).toEqual(['Rugby 2027-01-04 2027-04-30', 'May 2027-05-01 2027-05-31'])
        expect((await Block.findById(rugby).lean())!.note).toBeUndefined()
        const audits = await AuditLog.find().lean()
        expect(audits).toHaveLength(1)
        expect(audits[0]).toMatchObject({ source: 'mcp', tool: 'edit_blocks', action: 'calendar.edit_blocks', summary: { created: 1, updated: 1, deleted: 1 } })
        expect((audits[0].changes as { op: string; before: unknown }[]).find((c) => c.op === 'delete')!.before).toMatchObject({ name: 'Summer', endDate: '2027-08-31' })
    })

    it('writes nothing if any item fails', async () => {
        const before = await snapshot()
        const r = await apply({
            add: [
                { name: 'Fine', start_date: '2027-05-01', end_date: '2027-05-31' },
                { name: 'Backwards', start_date: '2027-10-02', end_date: '2027-10-01' },
                { name: 'Not a day', start_date: '2027-09-31', end_date: '2027-10-01' },
            ],
            remove: [{ id: summer }, { id: summer }],
        })
        expect(r.ok).toBe(false)
        expect(r.errors.map((e) => e.path)).toEqual(['add.1', 'add.2', 'remove.1'])
        expect(await snapshot()).toBe(before)
    })

    it('rolls back every write if the audit entry fails', async () => {
        const audit = async (...args: unknown[]) => {
            if (args[5]) throw new Error('audit down')
            return 'x'
        }
        await expect(
            applyEditBlocks(ctxFor(me), { add: [{ name: 'May', start_date: '2027-05-01', end_date: '2027-05-31' }], remove: [{ id: rugby }] }, { dryRun: false }, { audit, newAuditId: () => new Types.ObjectId().toHexString() })
        ).rejects.toThrow('audit down')
        expect(await names()).toEqual(['Rugby 2027-01-04 2027-04-30', 'Summer 2027-06-01 2027-08-31'])
    })

    it('checks the name, note and colour', async () => {
        const add = (o: object) => apply({ add: [{ name: 'May', start_date: '2027-05-01', end_date: '2027-05-31', ...o }] }, true)
        expect((await add({ name: 'x'.repeat(80), note: 'x'.repeat(500), color: 'teal' })).ok).toBe(true)
        for (const bad of [{ name: 'x'.repeat(81) }, { name: '  ' }, { note: 'x'.repeat(501) }, { color: 'red' }, { start_date: '1/5/2027' }, { end_date: undefined }])
            expect((await add(bad)).ok).toBe(false)
        expect((await apply({}, true)).ok).toBe(false)
    })

    it('refuses an overlap and names the block it clashes with; back to back is fine', async () => {
        const r = await apply({ add: [{ name: 'Clash', start_date: '2027-04-30', end_date: '2027-05-10' }] })
        expect(r.errors).toEqual([{ path: 'add.0', message: '“Clash” overlaps “Rugby” (4 January to 30 April 2027).' }])
        expect((await apply({ add: [{ name: 'Next', start_date: '2027-05-01', end_date: '2027-05-31' }] })).ok).toBe(true)
        const both = await apply({ add: [{ name: 'A', start_date: '2028-01-01', end_date: '2028-01-10' }, { name: 'B', start_date: '2028-01-10', end_date: '2028-01-20' }] })
        expect(both.errors).toEqual([{ path: 'add.1', message: '“B” overlaps “A” (1 January to 10 January 2028).' }])
    })

    it('judges overlaps on the final result, so two blocks can swap places', async () => {
        expect((await apply({ update: [{ id: rugby, start_date: '2027-06-01', end_date: '2027-08-31' }] })).ok).toBe(false)
        const r = await apply({
            update: [
                { id: rugby, start_date: '2027-06-01', end_date: '2027-08-31' },
                { id: summer, start_date: '2027-01-04', end_date: '2027-04-30' },
            ],
        })
        expect(r.ok).toBe(true)
        expect(await names()).toEqual(['Summer 2027-01-04 2027-04-30', 'Rugby 2027-06-01 2027-08-31'])
    })

    it('can take the place of a block removed in the same call', async () => {
        expect((await apply({ add: [{ name: 'New', start_date: '2027-02-01', end_date: '2027-03-01' }], remove: [{ id: rugby }] })).ok).toBe(true)
    })

    it('never sees, clashes with or changes another user’s blocks', async () => {
        expect(await names(other)).toEqual(['Theirs 2027-01-01 2027-12-31'])
        for (const p of [{ update: [{ id: theirs, name: 'Mine' }] }, { remove: [{ id: theirs }] }])
            expect((await apply(p)).errors[0].message).toBe(`No block has the id ${theirs}.`)
        expect((await Block.findById(theirs).lean())!.name).toBe('Theirs')
    })
})

describe('/api/blocks', () => {
    const call = (path: string, user: string | null, body?: unknown) =>
        fetch(`${base}/api/blocks${path}`, {
            method: body ? 'POST' : 'GET',
            headers: { 'Content-Type': 'application/json', ...(user && { Authorization: `Bearer ${jwt.sign({ userId: user }, 'blocks-test')}` }) },
            body: body ? JSON.stringify(body) : undefined,
        })

    it('needs a signed-in user, and only reads and changes their own', async () => {
        expect((await call('', null)).status).toBe(401)
        expect((await call('/apply', null, { remove: [{ id: rugby }] })).status).toBe(401)
        const mine = (await (await call('?start=2027-01-01&end=2027-12-31', me)).json()) as { data: { name: string }[] }
        expect(mine.data.map((b) => b.name)).toEqual(['Rugby', 'Summer'])
        expect((await call('/apply', other, { remove: [{ id: rugby }] })).status).toBe(400)
        expect(await Block.countDocuments()).toBe(3)
    })

    it('refuses bad ranges, answers a clash with its message, and audits an app write once', async () => {
        expect((await call('?start=2027-02-30', me)).status).toBe(400)
        expect((await call('?start=2027-02-02&end=2027-02-01', me)).status).toBe(400)
        const clash = await call('/apply', me, { add: [{ name: 'Clash', start_date: '2027-04-30', end_date: '2027-05-10' }] })
        expect(clash.status).toBe(400)
        expect(((await clash.json()) as { message: string }).message).toContain('overlaps “Rugby”')
        expect((await call('/apply', me, { remove: [{ id: summer }] })).status).toBe(200)
        const audits = await AuditLog.find().lean()
        expect(audits).toHaveLength(1)
        expect(audits[0]).toMatchObject({ source: 'web', action: 'calendar.edit_blocks' })
    })
})
