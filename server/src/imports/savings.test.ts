import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { judging } from '@adminlife/shared'
import SavingsTarget from '../models/SavingsTarget'
import AuditLog from '../models/AuditLog'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import { applySaveSavingsTarget, readSavingsTargets } from './savings'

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
    tool: 'save_savings_target',
    method: 'TOOL',
    route: '/mcp',
}
const deps = { audit: recordAuditFor, newAuditId: () => new Types.ObjectId().toHexString(), today: () => '2027-01-10' }
const snapshot = async () => JSON.stringify(await Promise.all([SavingsTarget, AuditLog].map((m) => (m as typeof AuditLog).collection.find({}).toArray())))

const deposit = { name: 'House deposit', target_amount: 20000, starting_balance: 5000, annual_interest_rate: 4, end_month: '2028-12' }

beforeEach(async () => {
    await Promise.all([SavingsTarget, AuditLog].map((m) => (m as typeof AuditLog).collection.deleteMany({})))
})

describe('save_savings_target', () => {
    it('a dry run writes nothing; bad input writes nothing', async () => {
        const before = await snapshot()
        expect((await applySaveSavingsTarget(ctx, deposit, { dryRun: true }, deps)).ok).toBe(true)
        expect((await applySaveSavingsTarget(ctx, { ...deposit, end_month: '2026-05' }, { dryRun: false }, deps)).errors[0].message).toMatch(/in the past/)
        expect((await applySaveSavingsTarget(ctx, { name: 'No end', target_amount: 100 }, { dryRun: false }, deps)).ok).toBe(false)
        expect((await applySaveSavingsTarget(ctx, { ...deposit, monthly_amount: 100 }, { dryRun: false }, deps)).ok).toBe(false)
        expect(await snapshot()).toBe(before)
    })

    it('stores what the app’s plan drawer would, with one audit entry; sending it again changes nothing', async () => {
        const r = await applySaveSavingsTarget(ctx, deposit, { dryRun: false }, deps)
        expect(r.ok).toBe(true)
        expect(await AuditLog.countDocuments()).toBe(1)
        const doc = await SavingsTarget.findOne().lean()
        const app = judging.savingsPlans.planFigures(
            { mode: 'target', targetAmount: 20000, monthlyAmount: 0, startingBalance: 5000, annualInterestRate: 4, startMonth: '2027-01', endMonth: '2028-12' },
            '2027-01'
        )
        expect(doc).toMatchObject({ name: 'House deposit', ...app })

        const again = await applySaveSavingsTarget(ctx, { target: 'house DEPOSIT', ...deposit, name: undefined }, { dryRun: false }, deps)
        expect(again.ok).toBe(true)
        expect(again.changes).toHaveLength(0)
        const dup = await applySaveSavingsTarget(ctx, deposit, { dryRun: false }, deps)
        expect(dup.ok).toBe(false)
        expect(dup.errors[0].message).toContain(String(doc!._id))
        expect(await SavingsTarget.countDocuments()).toBe(1)
        expect(await AuditLog.countDocuments()).toBe(1)
    })

    it('a change to the numbers works it out again from this month; a flag changes on its own', async () => {
        await applySaveSavingsTarget(ctx, deposit, { dryRun: false }, deps)
        const first = await SavingsTarget.findOne().lean()
        const later = { ...deps, today: () => '2027-06-02' }
        const r = await applySaveSavingsTarget(ctx, { target: 'House deposit', end_month: '2029-06' }, { dryRun: false }, later)
        expect(r.ok).toBe(true)
        const second = await SavingsTarget.findOne().lean()
        expect(second?.savedMonth).toBe('2027-06')
        expect(second?.targetMonth).toBe('2029-06')
        expect(second!.requiredMonthly).toBeLessThan(first!.requiredMonthly)
        const flag = await applySaveSavingsTarget(ctx, { target: 'House deposit', included: false }, { dryRun: false }, later)
        expect(flag.changes[0].after).toEqual({ included: false })
        expect((await SavingsTarget.findOne().lean())?.requiredMonthly).toBe(second!.requiredMonthly)
    })

    it('contribution mode projects the pot', async () => {
        const r = await applySaveSavingsTarget(ctx, { name: 'Holiday', mode: 'contribution', monthly_amount: 200, end_month: '2027-12' }, { dryRun: false }, deps)
        expect(r.ok).toBe(true)
        const doc = await SavingsTarget.findOne({ name: 'Holiday' }).lean()
        expect(doc).toMatchObject({ mode: 'contribution', requiredMonthly: 200, contributionMonths: 12, targetAmount: 2400 })
    })
})

describe('get_savings_targets', () => {
    it('lists plans with status and the combined monthly, leaving out excluded plans from the total', async () => {
        await applySaveSavingsTarget(ctx, { name: 'Holiday', mode: 'contribution', monthly_amount: 200, end_month: '2027-06' }, { dryRun: false }, deps)
        await applySaveSavingsTarget(ctx, { name: 'Car', mode: 'contribution', monthly_amount: 150, end_month: '2027-12', included: false }, { dryRun: false }, deps)
        await applySaveSavingsTarget(ctx, { name: 'Bike', mode: 'contribution', monthly_amount: 50, end_month: '2027-09', priority: true }, { dryRun: false }, deps)
        const v = await readSavingsTargets(userId, '2027-01-10')
        expect(v.plans.map((p) => p.name)).toEqual(['Bike', 'Holiday', 'Car'])
        expect(v.combined_monthly).toBe(250)
        expect(v.next_change).toMatchObject({ month: '2027-07', from: 250, to: 50, ending: ['Holiday'] })
        expect(v.plans[1].status).toBe('5 months to go')
    })
})
