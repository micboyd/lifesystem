import { describe, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { ApiError, type ApiClient } from './api'
import { createAdminLifeMcpServer } from './server'
import { currentMonth } from './tools'
import type { FinanceApplyResult } from '../finance/changes'

const PLAN = { month: '2027-01', groups: [{ name: 'Income', type: 'income', rows: [{ name: 'Salary', amount: 4000 }] }] }

function okResult(dryRun: boolean): FinanceApplyResult {
    return {
        dryRun,
        ok: true,
        errors: [],
        warnings: [],
        summary: { created: 1, updated: 0, deleted: 0, month: '2027-01', totals: { income: 4000, expense: 0, savings: 0, leftOver: 4000 }, groupsCreated: [], rows: [], untouched: [] },
        changes: [{ op: 'create', entity: 'FinanceRow', key: 'Income → Salary', after: { recurringAmount: 4000 } }],
        ...(dryRun ? {} : { auditId: 'a1' }),
    }
}

/** An in-memory ApiClient that records what each tool asked for. */
function fakeApi(overrides: Partial<ApiClient> = {}) {
    const calls: { tool: string; method: string; args: unknown[] }[] = []
    const factory = (tool: string): ApiClient => ({
        async getFinanceMonth(month) {
            calls.push({ tool, method: 'getFinanceMonth', args: [month] })
            if (overrides.getFinanceMonth) return overrides.getFinanceMonth(month)
            return { month, groups: [], totals: { income: 0, expense: 0, savings: 0, leftOver: 0 } }
        },
        async applyFinancePlan(plan, opts) {
            calls.push({ tool, method: 'applyFinancePlan', args: [plan, opts] })
            if (overrides.applyFinancePlan) return overrides.applyFinancePlan(plan, opts)
            return okResult(opts.dryRun)
        },
    })
    return { factory, calls }
}

async function connect(factory: (tool: string) => ApiClient) {
    const server = createAdminLifeMcpServer(factory, { version: 'test' })
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test', version: '1' })
    await Promise.all([server.connect(serverSide), client.connect(clientSide)])
    return client
}

const textOf = (r: unknown) => ((r as { content: { text: string }[] }).content[0].text)

describe('AdminLife MCP tools', () => {
    it('lists both tools with their schemas and hints', async () => {
        const client = await connect(fakeApi().factory)
        const { tools } = await client.listTools()
        expect(tools.map((t) => t.name)).toEqual(['get_finance_month', 'apply_finance_plan'])
        const apply = tools.find((t) => t.name === 'apply_finance_plan')!
        expect(apply.annotations?.readOnlyHint).toBe(false)
        expect(Object.keys(apply.inputSchema.properties ?? {})).toEqual(['plan', 'dry_run'])
        expect(tools[0].annotations?.readOnlyHint).toBe(true)
    })

    it('get_finance_month defaults to this month and passes the tool name to the client', async () => {
        const { factory, calls } = fakeApi()
        const client = await connect(factory)
        const res = await client.callTool({ name: 'get_finance_month', arguments: {} })
        expect(calls).toEqual([{ tool: 'get_finance_month', method: 'getFinanceMonth', args: [currentMonth()] }])
        expect(JSON.parse(textOf(res)).month).toBe(currentMonth())
        await client.callTool({ name: 'get_finance_month', arguments: { month: '2026-11' } })
        expect(calls[1].args).toEqual(['2026-11'])
    })

    it('rejects a malformed month before calling the API', async () => {
        const { factory, calls } = fakeApi()
        const client = await connect(factory)
        const res = await client.callTool({ name: 'get_finance_month', arguments: { month: 'December' } })
        expect(res.isError).toBe(true)
        expect(calls).toHaveLength(0)
    })

    it('apply_finance_plan is a dry run unless dry_run is false', async () => {
        const { factory, calls } = fakeApi()
        const client = await connect(factory)
        const dry = await client.callTool({ name: 'apply_finance_plan', arguments: { plan: PLAN } })
        expect(calls[0]).toMatchObject({ tool: 'apply_finance_plan', args: [PLAN, { dryRun: true }] })
        expect(JSON.parse(textOf(dry))).toMatchObject({ dryRun: true, ok: true })
        expect(dry.isError).toBe(false)

        const applied = await client.callTool({ name: 'apply_finance_plan', arguments: { plan: PLAN, dry_run: false } })
        expect(calls[1].args[1]).toEqual({ dryRun: false })
        expect(JSON.parse(textOf(applied))).toMatchObject({ dryRun: false, auditId: 'a1' })
    })

    it('marks a plan with errors as a tool error, with the errors in the result', async () => {
        const bad: FinanceApplyResult = { ...okResult(true), ok: false, errors: [{ path: '', message: 'Group "X" is new, so it needs a "type".' }], changes: [] }
        const client = await connect(fakeApi({ applyFinancePlan: async () => bad }).factory)
        const res = await client.callTool({ name: 'apply_finance_plan', arguments: { plan: PLAN } })
        expect(res.isError).toBe(true)
        expect(textOf(res)).toContain('needs a \\"type\\"')
    })

    it('passes API refusals through and hides unexpected errors', async () => {
        const refused = await connect(
            fakeApi({ applyFinancePlan: async () => { throw new ApiError(403, 'This token doesn’t have the "write" scope.') } }).factory
        )
        const r1 = await refused.callTool({ name: 'apply_finance_plan', arguments: { plan: PLAN, dry_run: false } })
        expect(r1.isError).toBe(true)
        expect(textOf(r1)).toContain('"write" scope')

        const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
        const broken = await connect(fakeApi({ getFinanceMonth: async () => { throw new Error('mongo exploded at 10.0.0.1') } }).factory)
        const r2 = await broken.callTool({ name: 'get_finance_month', arguments: {} })
        expect(r2.isError).toBe(true)
        expect(textOf(r2)).not.toContain('mongo')
        spy.mockRestore()
    })
})
