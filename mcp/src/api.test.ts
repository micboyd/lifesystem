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

describe('httpApi blocks', () => {
    it('reads the range asked for and writes as a dry run unless told otherwise', async () => {
        const { f, calls } = fakeFetch(200, { data: [], result })
        const api = httpApi({ baseUrl: 'https://x.test', token: 'alpat_t', version: '1', fetch: f })('edit_blocks')
        await api.getBlocks({})
        await api.getBlocks({ start: '2027-01-01', end: '2027-12-31' })
        await api.editBlocks({ remove: [] }, { dryRun: true })
        await api.editBlocks({ remove: [] }, { dryRun: false })
        expect(calls.map((c) => c.url)).toEqual([
            'https://x.test/api/blocks',
            'https://x.test/api/blocks?start=2027-01-01&end=2027-12-31',
            'https://x.test/api/blocks/apply?dryRun=1',
            'https://x.test/api/blocks/apply',
        ])
    })
})

describe('httpApi nutrition', () => {
    const make = (status: number, body: unknown, tool: string) => {
        const { f, calls } = fakeFetch(status, body)
        return { api: httpApi({ baseUrl: 'https://x.test', token: 'alpat_t', version: '1', fetch: f })(tool), calls }
    }

    it('reads the library, Plans and planner from the export endpoints', async () => {
        const lib = make(200, { data: [{ name: 'Oats' }] }, 'get_meal_library')
        expect(await lib.api.getMealLibrary({ query: 'oat', types: ['breakfast', 'snack'] })).toEqual([{ name: 'Oats' }])
        await lib.api.getMealLibrary({})
        expect(lib.calls.map((c) => c.url)).toEqual(['https://x.test/api/export/meals?query=oat&types=breakfast%2Csnack', 'https://x.test/api/export/meals'])

        const plans = make(200, { data: [] }, 'get_nutrition_plans')
        await plans.api.getNutritionPlans({ date: '2026-12-20', activeOnly: false })
        await plans.api.getNutritionPlans({ date: '2027-01-05', activeOnly: true })
        expect(plans.calls.map((c) => c.url)).toEqual(['https://x.test/api/export/nutrition-plans', 'https://x.test/api/export/nutrition-plans?active_on=2027-01-05'])

        const planner = make(200, { data: { start: '2026-12-21', end: '2026-12-27', days: [] } }, 'get_meal_planner')
        expect((await planner.api.getMealPlanner({ start: '2026-12-21', end: '2026-12-27' })).days).toEqual([])
        expect(planner.calls[0].url).toBe('https://x.test/api/export/meal-planner?start=2026-12-21&end=2026-12-27')
    })

    it('posts the write tools as dry runs unless told otherwise, and keeps results with errors', async () => {
        const w = make(200, { result }, 'plan_meals')
        await w.api.planMeals({ placements: [] }, { dryRun: true })
        await w.api.saveMeals({ meals: [] }, { dryRun: false })
        await w.api.adjustPlanTargets({ plan: 'Cut' }, { dryRun: true })
        expect(w.calls.map((c) => [c.init.method, c.url])).toEqual([
            ['POST', 'https://x.test/api/meal-plan/apply?dryRun=1'],
            ['POST', 'https://x.test/api/meals/save'],
            ['POST', 'https://x.test/api/nutrition-phases/adjust-targets?dryRun=1'],
        ])
        const bad = make(400, { message: 'No meal', result: { ...result, ok: false } }, 'plan_meals')
        expect((await bad.api.planMeals({}, { dryRun: true })).ok).toBe(false)
        const refused = make(403, { message: 'no write scope' }, 'save_meals')
        await expect(refused.api.saveMeals({}, { dryRun: false })).rejects.toBeInstanceOf(ApiError)
    })
})
