import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import samplePlan from '../../../docs/imports/finance-plan-2026-12.json'
import FinanceGroup from '../models/FinanceGroup'
import FinanceRow from '../models/FinanceRow'
import FinancePot from '../models/FinancePot'
import FinanceEntry from '../models/FinanceEntry'
import AuditLog from '../models/AuditLog'
import type { AuditContext } from '../lib/audit'
import { applyFinance, readFinanceMonth } from './finance'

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

const userId = new Types.ObjectId().toHexString()
const web: AuditContext = { userId, auth: { kind: 'session' }, source: 'web', method: 'POST', route: '/api/finances/import' }
const mcp: AuditContext = {
    userId,
    auth: { kind: 'oauth', tokenId: new Types.ObjectId().toHexString(), clientId: 'claude', scopes: ['read', 'write'] },
    source: 'mcp',
    tool: 'apply_finance_plan',
    method: 'TOOL',
    route: '/mcp',
}

async function counts() {
    return {
        groups: await FinanceGroup.countDocuments({ user: userId }),
        rows: await FinanceRow.countDocuments({ user: userId }),
        pots: await FinancePot.countDocuments({ user: userId }),
        audits: await AuditLog.countDocuments({ user: userId }),
    }
}

beforeEach(async () => {
    await Promise.all([FinanceGroup, FinanceRow, FinancePot, AuditLog].map((m) => (m as typeof AuditLog).collection.deleteMany({})))
    await FinanceEntry.collection.deleteMany({})
})

describe('applyFinance', () => {
    it('a dry run writes nothing, not even an audit entry', async () => {
        const { result } = await applyFinance(web, samplePlan, { dryRun: true })
        expect(result.ok).toBe(true)
        expect(result.dryRun).toBe(true)
        expect(result.summary.created).toBeGreaterThan(20)
        expect(result.auditId).toBeUndefined()
        expect(await counts()).toEqual({ groups: 0, rows: 0, pots: 0, audits: 0 })
    })

    it('applying writes exactly what the dry run showed, with one audit entry', async () => {
        const dry = (await applyFinance(web, samplePlan, { dryRun: true })).result
        const { result } = await applyFinance(web, samplePlan, { dryRun: false })
        expect(result.dryRun).toBe(false)
        expect(result.changes).toEqual(dry.changes)
        expect(result.summary).toEqual(dry.summary)

        const c = await counts()
        expect(c.groups).toBe(dry.changes.filter((x) => x.entity === 'FinanceGroup').length)
        expect(c.rows).toBe(dry.changes.filter((x) => x.entity === 'FinanceRow').length)
        expect(c.pots).toBe(1)
        expect(c.audits).toBe(1)

        const audit = await AuditLog.findById(result.auditId).lean()
        expect(audit).toMatchObject({ source: 'web', action: 'finance.import', summary: { month: '2026-12', created: result.summary.created } })
        expect(audit?.changes).toHaveLength(result.changes.length)

        const month = await readFinanceMonth(userId, '2026-12')
        expect(month.totals).toEqual(result.summary.totals)
        expect(month.groups.find((g) => g.name === 'Spending')?.rows?.find((r) => r.name === 'Groceries')).toMatchObject({ budget: 'weekly' })
    })

    it('re-applying the same plan changes nothing', async () => {
        await applyFinance(web, samplePlan, { dryRun: false })
        const again = (await applyFinance(web, samplePlan, { dryRun: true })).result
        expect(again.summary.rows.every((r) => r.action === 'same' || r.action === 'missing')).toBe(true)
    })

    it('a cleared manual figure is soft-deleted under the MCP audit entry', async () => {
        await applyFinance(web, samplePlan, { dryRun: false })
        const rent = await FinanceRow.findOne({ user: userId, name: 'Rent' })
        await FinanceEntry.create({ user: userId, row: rent!._id, month: '2026-12', amount: 700 })

        const dry = (await applyFinance(mcp, samplePlan, { dryRun: true })).result
        expect(dry.changes.filter((c) => c.op === 'delete')).toEqual([
            expect.objectContaining({ entity: 'FinanceEntry', key: 'Bills → Rent (2026-12 manual figure)', before: expect.objectContaining({ amount: 700 }) }),
        ])
        expect(await FinanceEntry.countDocuments({ user: userId })).toBe(1)

        const { result } = await applyFinance(mcp, samplePlan, { dryRun: false })
        expect(await FinanceEntry.countDocuments({ user: userId })).toBe(0)
        const raw = await FinanceEntry.collection.findOne({ row: rent!._id })
        expect(raw?.deletedAt).toBeInstanceOf(Date)
        expect(raw?.deletedBy).toEqual({ source: 'mcp', tokenId: (mcp.auth as { tokenId: string }).tokenId, auditId: result.auditId })

        const audit = await AuditLog.findById(result.auditId).lean()
        expect(audit).toMatchObject({ source: 'mcp', tool: 'apply_finance_plan', tokenId: expect.anything() })
    })

    it('an invalid plan writes nothing and says why', async () => {
        const { result } = await applyFinance(web, { month: '2026-12', groups: [{ name: 'New', rows: [] }] }, { dryRun: false })
        expect(result.ok).toBe(false)
        expect(result.errors[0].message).toContain('needs a "type"')
        expect(await counts()).toEqual({ groups: 0, rows: 0, pots: 0, audits: 0 })
    })
})
