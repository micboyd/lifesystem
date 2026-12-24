import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import WeightLog from '../models/WeightLog'
import ProgressPhoto from '../models/ProgressPhoto'
import AuditLog from '../models/AuditLog'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import { applySaveBodyLog, readBodyLog } from './body'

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
    tool: 'save_body_log',
    method: 'TOOL',
    route: '/mcp',
}
const deps = { audit: recordAuditFor, newAuditId: () => new Types.ObjectId().toHexString(), today: () => '2026-12-24' }
const MODELS = [WeightLog, ProgressPhoto, AuditLog]
const snapshot = async () => JSON.stringify(await Promise.all(MODELS.map((m) => (m as typeof AuditLog).collection.find({}).toArray())))

beforeEach(async () => {
    await Promise.all(MODELS.map((m) => (m as typeof AuditLog).collection.deleteMany({})))
    await WeightLog.create({ user: userId, date: '2026-12-20', weight: 95, waist: 98, bodyFat: 25, bodyFatMethod: 'scale', notes: 'Morning' })
})

describe('save_body_log', () => {
    it('a dry run writes nothing', async () => {
        const before = await snapshot()
        const r = await applySaveBodyLog(ctx, { readings: [{ date: '2026-12-21', weight_kg: 94.6 }] }, { dryRun: true }, deps)
        expect(r.ok).toBe(true)
        expect(r.changes).toHaveLength(1)
        expect(await snapshot()).toBe(before)
    })

    it('bad input writes nothing', async () => {
        const before = await snapshot()
        const r = await applySaveBodyLog(ctx, { readings: [{ date: '2026-12-21', waist_cm: 97 }, { date: '2026-12-20', weight_kg: 94 }] }, { dryRun: false }, deps)
        expect(r.ok).toBe(false)
        expect(r.errors[0].message).toMatch(/needs weight_kg/)
        expect(await snapshot()).toBe(before)
    })

    it('a real run writes once, with one audit entry, and again adds nothing', async () => {
        const input = { readings: [{ date: '2026-12-21', weight_kg: 94.6, body_fat_pct: 24.8, body_fat_method: 'scan' }] }
        const r = await applySaveBodyLog(ctx, input, { dryRun: false }, deps)
        expect(r.ok).toBe(true)
        expect(r.auditId).toBeTruthy()
        expect(await AuditLog.countDocuments()).toBe(1)
        const again = await applySaveBodyLog(ctx, input, { dryRun: false }, deps)
        expect(again.changes).toHaveLength(0)
        expect(await WeightLog.countDocuments({ user: userId })).toBe(2)
        expect(await AuditLog.countDocuments()).toBe(1)
    })

    it('keeps fields left out and clears fields sent as null', async () => {
        await applySaveBodyLog(ctx, { readings: [{ date: '2026-12-20', waist_cm: 97, notes: null }] }, { dryRun: false }, deps)
        const log = await WeightLog.findOne({ user: userId, date: '2026-12-20' }).lean()
        expect(log).toMatchObject({ weight: 95, waist: 97, bodyFat: 25, bodyFatMethod: 'scale' })
        expect(log?.notes).toBeUndefined()
    })

    it('clearing body fat clears its method too', async () => {
        await applySaveBodyLog(ctx, { readings: [{ date: '2026-12-20', body_fat_pct: null }] }, { dryRun: false }, deps)
        const log = await WeightLog.findOne({ user: userId, date: '2026-12-20' }).lean()
        expect(log?.bodyFat).toBeUndefined()
        expect(log?.bodyFatMethod).toBeUndefined()
    })

    it('refuses to remove a day with progress photos', async () => {
        await ProgressPhoto.collection.insertOne({ user: new Types.ObjectId(userId), kind: 'progress', pose: 'front', date: '2026-12-20', publicId: 'x' })
        const before = await snapshot()
        const r = await applySaveBodyLog(ctx, { remove: ['2026-12-20'] }, { dryRun: false }, deps)
        expect(r.ok).toBe(false)
        expect(r.errors[0].message).toMatch(/progress photo/)
        expect(await snapshot()).toBe(before)
    })

    it('removes a day without photos and keeps the whole document in the audit entry', async () => {
        const r = await applySaveBodyLog(ctx, { remove: ['2026-12-20'] }, { dryRun: false }, deps)
        expect(r.ok).toBe(true)
        expect(await WeightLog.countDocuments({ user: userId })).toBe(0)
        const audit = await AuditLog.findOne().lean()
        expect(JSON.stringify(audit)).toContain('Morning')
    })
})

describe('get_body_log', () => {
    it('returns readings, the trend and fortnight averages', async () => {
        for (let d = 1; d <= 19; d++) await WeightLog.create({ user: userId, date: `2026-12-${String(d).padStart(2, '0')}`, weight: 96 - d * 0.05 })
        const v = await readBodyLog(userId, { start: '2026-12-01', end: '2026-12-20' })
        expect(v.readings).toHaveLength(20)
        expect(v.readings[19]).toMatchObject({ date: '2026-12-20', weight_kg: 95, body_fat_pct: 25, body_fat_method: 'scale', waist_cm: 98 })
        expect(v.two_week_averages).toHaveLength(2)
        expect(v.two_week_averages[0].readings).toBe(14)
        expect(v.kg_per_week).toBeLessThan(0)
    })
})
