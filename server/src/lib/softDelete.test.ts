import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import FinanceEntry from '../models/FinanceEntry'

let mongo: MongoMemoryServer
beforeAll(async () => {
    mongo = await MongoMemoryServer.create()
    await mongoose.connect(mongo.getUri())
    await FinanceEntry.syncIndexes()
}, 120_000)
afterAll(async () => {
    await mongoose.disconnect()
    await mongo?.stop()
})

const user = new Types.ObjectId()
const row = new Types.ObjectId()
beforeEach(async () => {
    await FinanceEntry.collection.deleteMany({})
})

describe('soft deletes on FinanceEntry', () => {
    it('deleteOne hides the entry from every read but keeps it', async () => {
        await FinanceEntry.create({ user, row, month: '2026-12', amount: 700 })
        const r = await FinanceEntry.deleteOne({ user, row, month: '2026-12' })
        expect(r.deletedCount).toBe(1)
        expect(await FinanceEntry.find({ user })).toHaveLength(0)
        expect(await FinanceEntry.findOne({ user, row })).toBeNull()
        expect(await FinanceEntry.countDocuments({ user })).toBe(0)
        expect(await FinanceEntry.find({ user }).lean()).toHaveLength(0)
        expect(await FinanceEntry.aggregate([{ $match: { user } }])).toHaveLength(0)
        const raw = await FinanceEntry.collection.find({}).toArray()
        expect(raw).toHaveLength(1)
        expect(raw[0].deletedAt).toBeInstanceOf(Date)
        expect(await FinanceEntry.find({ user }, null, { withDeleted: true } as never)).toHaveLength(1)
    })

    it('deleteMany reports what it removed, as before', async () => {
        await FinanceEntry.create([
            { user, row, month: '2026-11', amount: 1 },
            { user, row, month: '2026-12', amount: 2 },
        ])
        const r = await FinanceEntry.deleteMany({ user })
        expect(r.deletedCount).toBe(2)
        expect(await FinanceEntry.deleteMany({ user })).toMatchObject({ deletedCount: 0 })
    })

    it('an upsert on the same key revives the deleted entry instead of colliding', async () => {
        await FinanceEntry.create({ user, row, month: '2026-12', amount: 700 })
        await FinanceEntry.deleteOne({ user, row, month: '2026-12' })
        const revived = await FinanceEntry.findOneAndUpdate(
            { user, row, month: '2026-12' },
            { $set: { amount: 650 } },
            { upsert: true, new: true }
        )
        expect(revived?.amount).toBe(650)
        expect(revived?.deletedAt).toBeNull()
        expect(await FinanceEntry.collection.countDocuments({})).toBe(1)
    })

    it('records who deleted it and can be put back', async () => {
        await FinanceEntry.create({ user, row, month: '2026-12', amount: 700 })
        await FinanceEntry.softDeleteOne({ user, row, month: '2026-12' }, { source: 'mcp', tokenId: 't1', auditId: 'a1' })
        const raw = await FinanceEntry.collection.findOne({})
        expect(raw?.deletedBy).toEqual({ source: 'mcp', tokenId: 't1', auditId: 'a1' })
        expect(await FinanceEntry.restoreDeleted({ user })).toBe(1)
        expect((await FinanceEntry.findOne({ user }))?.amount).toBe(700)
    })

    it('updates skip deleted entries', async () => {
        await FinanceEntry.create({ user, row, month: '2026-12', amount: 700 })
        await FinanceEntry.deleteOne({ user, row })
        const r = await FinanceEntry.updateMany({ user }, { $set: { amount: 1 } })
        expect(r.modifiedCount).toBe(0)
    })
})
