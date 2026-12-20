import { describe, expect, it } from 'vitest'
import { ApiError } from '@adminlife/shared'
import { httpApi, normaliseBaseUrl } from './api'

function fakeFetch(status: number, body: unknown) {
    const calls: { url: string; init: RequestInit }[] = []
    const f = (async (url: string, init: RequestInit) => {
        calls.push({ url, init })
        return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    }) as unknown as typeof fetch
    return { f, calls }
}

const result = { dryRun: true, ok: true, errors: [], warnings: [], summary: {}, changes: [] }

describe('httpApi', () => {
    it('normalises the base URL', () => {
        expect(normaliseBaseUrl('https://x.test/api/')).toBe('https://x.test')
        expect(normaliseBaseUrl(' https://x.test ')).toBe('https://x.test')
    })

    it('reads a month with the token and tool headers', async () => {
        const { f, calls } = fakeFetch(200, { data: { month: '2026-12', groups: [], totals: {} } })
        const api = httpApi({ baseUrl: 'https://x.test', token: 'alpat_t', version: '9.9.9', fetch: f })('get_finance_month')
        expect((await api.getFinanceMonth('2026-12')).month).toBe('2026-12')
        expect(calls[0].url).toBe('https://x.test/api/export/finance-month?month=2026-12')
        expect(calls[0].init.headers).toMatchObject({
            Authorization: 'Bearer alpat_t',
            'X-AdminLife-Client': 'mcp/9.9.9',
            'X-AdminLife-Tool': 'get_finance_month',
        })
    })

    it('dry runs unless told otherwise, and returns the result even for a plan with errors', async () => {
        const ok = fakeFetch(200, { data: {}, result })
        const api = httpApi({ baseUrl: 'https://x.test', token: 'alpat_t', version: '1', fetch: ok.f })('apply_finance_plan')
        await api.applyFinancePlan({ month: '2027-01' }, { dryRun: true })
        await api.applyFinancePlan({ month: '2027-01' }, { dryRun: false })
        expect(ok.calls.map((c) => c.url)).toEqual(['https://x.test/api/finances/import?dryRun=1', 'https://x.test/api/finances/import'])
        expect(JSON.parse(String(ok.calls[0].init.body))).toEqual({ month: '2027-01' })

        const bad = fakeFetch(400, { message: 'Import failed.', result: { ...result, ok: false } })
        const r = await httpApi({ baseUrl: 'https://x.test', token: 'alpat_t', version: '1', fetch: bad.f })('apply_finance_plan').applyFinancePlan({}, { dryRun: true })
        expect(r.ok).toBe(false)
    })

    it('turns refusals into ApiErrors with the server message', async () => {
        const { f } = fakeFetch(403, { message: 'This token doesn’t have the "write" scope.' })
        const api = httpApi({ baseUrl: 'https://x.test', token: 'alpat_t', version: '1', fetch: f })('apply_finance_plan')
        const err = await api.applyFinancePlan({}, { dryRun: false }).catch((e) => e)
        expect(err).toBeInstanceOf(ApiError)
        expect(err.status).toBe(403)
        expect(err.message).toContain('"write" scope')
    })
})
