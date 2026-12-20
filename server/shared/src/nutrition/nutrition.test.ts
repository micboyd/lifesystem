import { describe, expect, it } from 'vitest'
import { buildMealLibrary, buildMealPlanner, buildNutritionPlans } from './read'
import { nutritionApplyResult, planMealPlacements, planSaveMeals, planTargetAdjustment } from './plan'
import { targetsOn, type MealDoc, type NutritionPlanDoc, type NutritionState, type PlannerEntryDoc } from './state'

const m = (calories: number, protein: number, carbs = 0, fat = 0) => ({ calories, protein, carbs, fat })

const meals: MealDoc[] = [
    { _id: 'oats', name: 'Protein oats', types: ['breakfast'], macros: m(450, 40, 50, 10), ingredients: [{ name: 'Oats', grams: 60 }], order: 0 },
    { _id: 'tray', name: 'Chicken tray', types: ['lunch', 'dinner'], macros: m(600, 55, 60, 12), ingredients: [], batchOf: 5, method: ['Roast'], order: 1 },
    { _id: 'yog', name: 'Greek yoghurt', types: ['snack'], macros: m(150, 20, 8, 3), ingredients: [], order: 2 },
]

const cut: NutritionPlanDoc = {
    _id: 'p1',
    name: 'Winter cut',
    startDate: '2026-12-01',
    endDate: '2027-02-28',
    kind: 'cut',
    targets: { calories: 2200, protein: 180 },
    adjustments: [{ effectiveFrom: '2026-12-15', targets: { calories: 2000, protein: 180 }, reason: 'Stalled', source: 'manual' }],
    weeklyRate: -0.5,
    menu: [{ day: 0, slot: 'breakfast', meal: 'oats' }],
}

const entry = (over: Partial<PlannerEntryDoc>): PlannerEntryDoc => ({
    _id: Math.random().toString(36).slice(2),
    date: '2026-12-21',
    slot: 'lunch',
    meal: 'tray',
    name: 'Chicken tray',
    macros: m(600, 55, 60, 12),
    status: 'planned',
    extra: false,
    order: 0,
    ...over,
})

const state = (entries: PlannerEntryDoc[] = []): NutritionState => ({ meals, plans: [cut], entries })
const TODAY = '2026-12-20'

describe('targetsOn', () => {
    it('uses the latest change on or before the date, else the opening targets', () => {
        expect(targetsOn(cut, '2026-12-10')).toEqual({ calories: 2200, protein: 180 })
        expect(targetsOn(cut, '2026-12-15')).toEqual({ calories: 2000, protein: 180 })
    })
})

describe('read views', () => {
    it('filters the library by name and slot, with no ids', () => {
        expect(buildMealLibrary(meals, { query: 'CHICK' }).map((x) => x.name)).toEqual(['Chicken tray'])
        expect(buildMealLibrary(meals, { types: ['snack', 'breakfast'] }).map((x) => x.name)).toEqual(['Protein oats', 'Greek yoghurt'])
        expect(buildMealLibrary(meals)[1]).toMatchObject({ batchOf: 5, method: ['Roast'] })
        expect(JSON.stringify(buildMealLibrary(meals))).not.toContain('_id')
    })

    it('shows Plans with the targets in force, history and the menu by name', () => {
        const [v] = buildNutritionPlans([cut], meals, { date: TODAY })
        expect(v).toMatchObject({ status: 'running', targets: { calories: 2000, protein: 180 }, openingTargets: { calories: 2200 }, weeklyRateKg: -0.5 })
        expect(v.changes).toEqual([{ effectiveFrom: '2026-12-15', targets: { calories: 2000, protein: 180 }, reason: 'Stalled', source: 'manual' }])
        expect(v.menu).toEqual({ Monday: { breakfast: ['Protein oats'] } })
        expect(buildNutritionPlans([cut], meals, { date: '2027-06-01', activeOnly: true })).toEqual([])
        expect(buildNutritionPlans([cut], meals, { date: '2026-11-01' })[0]).toMatchObject({ status: 'upcoming', targets: { calories: 2200 } })
    })

    it('lists every day with slots, totals and what is left', () => {
        const entries = [
            entry({ slot: 'dinner', order: 0 }),
            entry({ slot: 'breakfast', meal: 'oats', name: 'Protein oats', macros: m(450, 40), status: 'eaten' }),
            entry({ slot: 'snack', meal: null, name: 'Mince pie', macros: m(250, 3), status: 'skipped' }),
            entry({ date: '2026-12-22', slot: 'lunch', away: true, name: 'Work lunch', macros: m(0, 0), meal: null }),
        ]
        const p = buildMealPlanner({ plans: [cut], entries }, '2026-12-21', '2026-12-23')
        expect(p.days.map((d) => d.date)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23'])
        const mon = p.days[0]
        expect(mon.weekday).toBe('Monday')
        expect(Object.keys(mon.slots)).toEqual(['breakfast', 'dinner', 'snack'])
        expect(mon.total).toEqual(m(1050, 95, 60, 12))
        expect(mon.eaten.calories).toBe(450)
        expect(mon.left).toEqual({ calories: 950, protein: 85 })
        expect(mon.slots.snack![0]).toMatchObject({ oneOff: true, status: 'skipped' })
        expect(p.days[1].slots.lunch![0]).toEqual({ name: 'Work lunch', status: 'planned', away: true })
        expect(p.days[1].total.calories).toBe(0)
    })
})

describe('planMealPlacements', () => {
    it('adds library meals and one-offs, with day totals against targets', () => {
        const out = planMealPlacements(
            {
                placements: [
                    { date: '2026-12-21', slot: 'breakfast', meal: 'protein OATS' },
                    { date: '2026-12-21', slot: 'lunch', meal: 'Chicken tray' },
                    { date: '2026-12-21', slot: 'snack', name: 'Apple', macros: { calories: 80 } },
                ],
            },
            state([entry({ slot: 'lunch', order: 3 })]),
            { today: TODAY }
        )
        expect(out.errors).toEqual([])
        expect(out.ops).toEqual([
            { kind: 'createEntry', date: '2026-12-21', slot: 'breakfast', meal: 'oats', name: 'Protein oats', macros: m(450, 40, 50, 10), order: 0 },
            { kind: 'createEntry', date: '2026-12-21', slot: 'lunch', meal: 'tray', name: 'Chicken tray', macros: m(600, 55, 60, 12), order: 4 },
            { kind: 'createEntry', date: '2026-12-21', slot: 'snack', meal: null, name: 'Apple', macros: m(80, 0), order: 0 },
        ])
        expect(out.warnings.some((w) => w.includes('already has "Chicken tray"'))).toBe(true)
        expect(out.extra.days).toEqual([
            {
                date: '2026-12-21',
                weekday: 'Monday',
                plan: 'Winter cut',
                targets: { calories: 2000, protein: 180 },
                before: m(600, 55, 60, 12),
                after: m(1730, 150, 170, 34),
                left: { calories: 270, protein: 30 },
            },
        ])
        const result = nutritionApplyResult(out, { dryRun: true })
        expect(result).toMatchObject({ ok: true, dryRun: true, summary: { created: 3, updated: 0, deleted: 0 } })
    })

    it('refuses unknown meals, away slots and bad dates, and then plans nothing', () => {
        const out = planMealPlacements(
            {
                placements: [
                    { date: '2026-12-21', slot: 'dinner', meal: 'Chicken tray' },
                    { date: '2026-12-21', slot: 'lunch', meal: 'Chicken curry' },
                    { date: '2026-12-22', slot: 'lunch', meal: 'Chicken tray' },
                    { date: '2026-02-30', slot: 'lunch', meal: 'Chicken tray' },
                    { date: '2026-12-23', slot: 'lunch' },
                ],
            },
            state([entry({ date: '2026-12-22', away: true, name: 'Work lunch', meal: null })]),
            { today: TODAY }
        )
        expect(out.errors.map((e) => e.path)).toEqual(['placements.1.meal', 'placements.2', 'placements.3.date', 'placements.4'])
        expect(out.errors[0].message).toContain('"Chicken tray"')
        expect(out.errors[1].message).toContain('away note')
        expect(out.ops).toEqual([])
        expect(nutritionApplyResult(out, { dryRun: true })).toMatchObject({ ok: false, changes: [], summary: { created: 0 } })
    })

    it('reports schema problems with their path', () => {
        const out = planMealPlacements({ placements: [{ date: '21/12/2026', slot: 'tea', meal: 'x' }] }, state(), { today: TODAY })
        expect(out.errors.map((e) => e.path).sort()).toEqual(['placements.0.date', 'placements.0.slot'])
    })

    it('warns about past days', () => {
        const out = planMealPlacements({ placements: [{ date: '2026-12-19', slot: 'lunch', meal: 'Chicken tray' }] }, state(), { today: TODAY })
        expect(out.warnings[0]).toContain('in the past')
    })
})

describe('planSaveMeals', () => {
    it('creates new meals and edits only the given fields of existing ones', () => {
        const planned = [entry({ date: '2026-12-21' }), entry({ date: '2026-12-23' }), entry({ date: '2026-12-19', status: 'eaten' })]
        const out = planSaveMeals(
            {
                meals: [
                    { name: 'Turkey chilli', types: ['dinner'], macros: { calories: 550, protein: 50, carbs: 45, fat: 15 } },
                    { name: 'chicken tray', macros: { calories: 620, protein: 55, carbs: 60, fat: 13 } },
                    { name: 'Protein oats', types: ['breakfast'] },
                ],
            },
            state(planned)
        )
        expect(out.errors).toEqual([])
        expect(out.ops[0]).toMatchObject({ kind: 'createMeal', order: 3, fields: { name: 'Turkey chilli', batchOf: null, ingredients: [] } })
        expect(out.ops[1]).toEqual({ kind: 'updateMeal', id: 'tray', set: { macros: m(620, 55, 60, 13), name: 'chicken tray' } })
        expect(out.changes[1]).toMatchObject({ before: { macros: m(600, 55, 60, 12), name: 'Chicken tray' } })
        expect(out.ops[2]).toEqual({ kind: 'syncPlanned', meal: 'tray', name: 'chicken tray', macros: m(620, 55, 60, 13) })
        expect(out.changes[2].key).toBe('2 planned days of "Chicken tray" (2026-12-21 on)')
        expect(out.extra.plannedUpdated).toBe(2)
        expect(out.warnings).toContain('"Protein oats" is already saved like that; nothing to change.')
        expect(nutritionApplyResult(out, { dryRun: true }).summary).toMatchObject({ created: 1, updated: 2, deleted: 0, plannedUpdated: 2 })
    })

    it('refuses a name given twice', () => {
        const out = planSaveMeals({ meals: [{ name: 'Soup' }, { name: ' soup ' }] }, state())
        expect(out.errors[0]).toMatchObject({ path: 'meals.1.name' })
        expect(out.ops).toEqual([])
    })
})

describe('planTargetAdjustment', () => {
    it('adds a dated change, carrying macros that are not given', () => {
        const out = planTargetAdjustment({ plan: 'winter CUT', effective_from: '2027-01-04', targets: { calories: 1900 }, reason: 'Holidays over' }, state(), { today: TODAY })
        expect(out.errors).toEqual([])
        expect(out.extra).toEqual({ plan: 'Winter cut', effectiveFrom: '2027-01-04', before: { calories: 2000, protein: 180 }, after: { calories: 1900, protein: 180 } })
        expect(out.ops).toEqual([
            {
                kind: 'setAdjustments',
                plan: 'p1',
                adjustments: [
                    cut.adjustments![0],
                    { effectiveFrom: '2027-01-04', targets: { calories: 1900, protein: 180 }, previous: { calories: 2000, protein: 180 }, reason: 'Holidays over', source: 'manual' },
                ],
            },
        ])
    })

    it('replaces a same-day change and warns about past dates', () => {
        const out = planTargetAdjustment({ plan: 'Winter cut', effective_from: '2026-12-15', targets: { calories: 2050 } }, state(), { today: TODAY })
        expect(out.warnings.join(' ')).toContain('in the past')
        expect(out.warnings.join(' ')).toContain('replaces the change')
        const op = out.ops[0] as { adjustments: unknown[] }
        expect(op.adjustments).toHaveLength(1)
    })

    it('refuses unknown Plans, dates outside the Plan and missing calories', () => {
        expect(planTargetAdjustment({ plan: 'Bulk', effective_from: '2027-01-04', targets: { calories: 1900 } }, state(), { today: TODAY }).errors[0].message).toContain('Plans: "Winter cut"')
        expect(planTargetAdjustment({ plan: 'Winter cut', effective_from: '2027-04-01', targets: { calories: 1900 } }, state(), { today: TODAY }).errors[0].path).toBe('effective_from')
        expect(planTargetAdjustment({ plan: 'Winter cut', effective_from: '2027-01-04', targets: { protein: 190 } }, state(), { today: TODAY }).errors[0].path).toBe('targets.calories')
    })

    it('does nothing when the targets are already those', () => {
        const out = planTargetAdjustment({ plan: 'Winter cut', effective_from: '2027-01-04', targets: { calories: 2000 } }, state(), { today: TODAY })
        expect(out.ops).toEqual([])
        expect(out.warnings[0]).toContain('nothing to change')
    })
})
