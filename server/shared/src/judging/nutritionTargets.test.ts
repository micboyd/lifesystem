import { describe, it, expect } from 'vitest'
import {
    macrosForCalories,
    caloriesOf,
    retargetCalories,
    classifyDay,
    activityModifier,
    effectiveTargetsFor,
    proteinFloorOf,
    DEFAULT_HARD_KCAL,
    DEFAULT_REST_KCAL,
} from './nutritionTargets'
import { phaseTargetsOn, currentPhaseTargets, targetsFor } from './nutrition'
import type { FitnessPlanEntry, MacroGoals, NutritionPhase } from './types'

/** A phase carrying only the fields the target maths reads. */
function phase(over: Partial<NutritionPhase> = {}): NutritionPhase {
    return {
        _id: 'p1',
        name: 'Recomp',
        startDate: '2026-08-21',
        endDate: '2027-05-31',
        kind: 'cut',
        targets: { calories: 2950, protein: 210, carbs: 325, fat: 90 },
        createdAt: '',
        updatedAt: '',
        ...over,
    } as NutritionPhase
}

/** A planner entry carrying only what the classifier reads. */
function fit(
    date: string,
    kind: FitnessPlanEntry['kind'],
    category?: string,
    more: Record<string, unknown> = {}
): FitnessPlanEntry {
    return {
        _id: `${date}-${kind}-${category ?? ''}-${Object.keys(more).join()}`,
        date,
        part: 'morning',
        kind,
        workout: null,
        session: category ? ({ name: category, duration: 30, category, ...more } as unknown as FitnessPlanEntry['session']) : null,
        plan: null,
        order: 0,
        createdAt: '',
        updatedAt: '',
    } as FitnessPlanEntry
}

describe('macrosForCalories', () => {
    it('holds protein and fat, giving the remainder to carbs', () => {
        const m = macrosForCalories(2950, 210, 90)
        expect(m.protein).toBe(210)
        expect(m.fat).toBe(90)
        // 2950 − 840 − 810 = 1300 kcal of carbs → 325 g.
        expect(m.carbs).toBe(325)
    })

    it('reconciles to within rounding of the calorie target', () => {
        for (const kcal of [2100, 2825, 2950, 3050, 3417]) {
            const m = macrosForCalories(kcal, 210, 90)
            expect(Math.abs(caloriesOf(m) - kcal)).toBeLessThanOrEqual(2)
        }
    })

    it('never returns negative carbs when the target is below its own floors', () => {
        // 210 g protein and 90 g fat is 1,650 kcal on its own.
        const m = macrosForCalories(1200, 210, 90)
        expect(m.carbs).toBe(0)
        expect(m.protein).toBe(210)
        expect(m.fat).toBe(90)
    })

    it('rounds grams to whole numbers', () => {
        const m = macrosForCalories(2933, 207.4, 88.6)
        expect(Number.isInteger(m.protein)).toBe(true)
        expect(Number.isInteger(m.carbs)).toBe(true)
        expect(Number.isInteger(m.fat)).toBe(true)
    })
})

describe('retargetCalories', () => {
    const current: MacroGoals = { calories: 2950, protein: 210, carbs: 325, fat: 90 }

    it('takes a reduction out of carbohydrate alone', () => {
        const next = retargetCalories(current, 2825, 210)
        expect(next.protein).toBe(210)
        expect(next.fat).toBe(90)
        // 125 kcal off is 31.25 g of carbs, rounded to whole grams.
        expect(next.carbs).toBe(294)
        expect(next.calories).toBe(2825)
    })

    it('puts an increase into carbohydrate alone', () => {
        const next = retargetCalories(current, 3075, 210)
        expect(next.protein).toBe(210)
        expect(next.fat).toBe(90)
        expect(next.carbs).toBeGreaterThan(325)
    })

    it('never lets the protein floor be eroded', () => {
        const thin: MacroGoals = { calories: 2400, protein: 150, carbs: 250, fat: 90 }
        expect(retargetCalories(thin, 2300, 210).protein).toBe(210)
    })

    it('keeps the existing protein when it is above the floor', () => {
        expect(retargetCalories(current, 2800, 180).protein).toBe(210)
    })
})

describe('phaseTargetsOn', () => {
    const adjusted = phase({
        adjustments: [
            {
                effectiveFrom: '2027-01-15',
                targets: { calories: 2825, protein: 210, carbs: 294, fat: 90 },
                source: 'adaptive',
            },
        ],
    })

    it('returns the opening prescription before the first revision', () => {
        expect(phaseTargetsOn(adjusted, '2027-01-05').calories).toBe(2950)
    })

    it('returns the revision from the day it takes effect', () => {
        expect(phaseTargetsOn(adjusted, '2027-01-15').calories).toBe(2825)
        expect(phaseTargetsOn(adjusted, '2027-02-01').calories).toBe(2825)
    })

    it('takes the latest revision on or before the date', () => {
        const twice = phase({
            adjustments: [
                { effectiveFrom: '2027-01-15', targets: { calories: 2825 }, source: 'adaptive' },
                { effectiveFrom: '2027-03-01', targets: { calories: 2700 }, source: 'adaptive' },
            ],
        })
        expect(phaseTargetsOn(twice, '2027-02-14').calories).toBe(2825)
        expect(phaseTargetsOn(twice, '2027-03-02').calories).toBe(2700)
        expect(currentPhaseTargets(twice).calories).toBe(2700)
    })

    it('leaves a phase with no revisions exactly as it was', () => {
        const plain = phase()
        expect(phaseTargetsOn(plain, '2026-12-01')).toBe(plain.targets)
        expect(currentPhaseTargets(plain)).toBe(plain.targets)
    })
})

describe('targetsFor with dated revisions', () => {
    const adjusted = phase({
        adjustments: [
            { effectiveFrom: '2027-01-15', targets: { calories: 2825, protein: 210 }, source: 'adaptive' },
        ],
    })

    it('judges a historical day against the target that was live then', () => {
        expect(targetsFor('2027-01-05', [adjusted]).goals?.calories).toBe(2950)
    })

    it('judges a later day against the revised target', () => {
        expect(targetsFor('2027-01-20', [adjusted]).goals?.calories).toBe(2825)
    })

    it('still falls back to settings outside any phase', () => {
        const r = targetsFor('2026-01-01', [adjusted], { calories: 2400 })
        expect(r.source).toBe('settings')
        expect(r.goals?.calories).toBe(2400)
    })

    it('reports no targets when there is neither a phase nor settings', () => {
        expect(targetsFor('2026-01-01', [], null).source).toBe('none')
    })

    it('keeps latest-start-wins for overlapping phases', () => {
        const older = phase({ _id: 'a', startDate: '2026-08-01', targets: { calories: 2500 } })
        const newer = phase({ _id: 'b', startDate: '2026-09-01', targets: { calories: 2200 } })
        expect(targetsFor('2026-09-15', [older, newer]).goals?.calories).toBe(2200)
        expect(targetsFor('2026-09-15', [newer, older]).goals?.calories).toBe(2200)
    })
})

describe('classifyDay', () => {
    it('reads an unread planner as unknown, and nothing planned as rest', () => {
        expect(classifyDay('2026-08-21', null)).toBeNull()
        expect(classifyDay('2026-08-21', [])).toBe('rest')
    })

    it('takes a rest override over what is planned', () => {
        expect(classifyDay('2026-08-21', [fit('2026-08-21', 'workout')], 'rest')).toBe('rest')
    })

    it('calls a single strength session a standard training day', () => {
        expect(classifyDay('2026-08-21', [fit('2026-08-21', 'workout')])).toBe('standard')
    })

    it('calls two hard sessions in a day a hard day', () => {
        const entries = [fit('2026-08-21', 'workout'), fit('2026-08-21', 'conditioning')]
        expect(classifyDay('2026-08-21', entries)).toBe('hard')
    })

    it('calls one ordinary conditioning session a standard day, whatever its category', () => {
        expect(classifyDay('2026-08-21', [fit('2026-08-21', 'conditioning', 'HIIT')])).toBe('standard')
        expect(classifyDay('2026-08-21', [fit('2026-08-21', 'conditioning', 'Cardio')])).toBe('standard')
    })

    it('calls a match, club training, an hour’s run or anything marked hard a hard day', () => {
        const d = '2026-08-21'
        expect(classifyDay(d, [fit(d, 'conditioning', 'HIIT', { dayRole: 'match' })])).toBe('hard')
        expect(classifyDay(d, [fit(d, 'conditioning', 'HIIT', { dayRole: 'club' })])).toBe('hard')
        expect(classifyDay(d, [fit(d, 'conditioning', 'Endurance', { duration: 60 })])).toBe('hard')
        expect(classifyDay(d, [fit(d, 'conditioning', 'Cardio', { duration: 59 })])).toBe('standard')
        expect(classifyDay(d, [fit(d, 'conditioning', 'HIIT', { duration: 75 })])).toBe('standard')
        expect(classifyDay(d, [fit(d, 'conditioning', 'Cardio', { level: 'hard' })])).toBe('hard')
        expect(classifyDay(d, [{ ...fit(d, 'workout'), workout: { name: 'Legs', level: 'hard' } as never }])).toBe('hard')
    })

    it('reads recovery-only days as rest, and leaves recovery and skipped sessions out of the count', () => {
        const d = '2026-08-21'
        expect(classifyDay(d, [fit(d, 'conditioning', 'Recovery'), fit(d, 'conditioning', 'Mobility')])).toBe('rest')
        expect(classifyDay(d, [fit(d, 'workout'), fit(d, 'conditioning', 'Mobility')])).toBe('standard')
        expect(classifyDay(d, [fit(d, 'workout'), { ...fit(d, 'conditioning', 'Cardio'), skipped: true }])).toBe('standard')
        expect(classifyDay(d, [{ ...fit(d, 'workout'), skipped: true }])).toBe('rest')
        expect(classifyDay(d, [{ ...fit(d, 'conditioning', 'Cardio', { dayRole: 'match' }), skipped: true }])).toBe('rest')
    })

    it('only reads the day asked for', () => {
        const entries = [fit('2026-08-20', 'workout'), fit('2026-08-20', 'conditioning')]
        expect(classifyDay('2026-08-21', entries)).toBe('rest')
    })

    it('lets a manual override win outright', () => {
        expect(classifyDay('2026-08-21', [], 'hard')).toBe('hard')
        expect(classifyDay('2026-08-21', [fit('2026-08-21', 'workout')], 'rest')).toBe('rest')
    })
})

describe('activityModifier', () => {
    const cycling = phase({ strategy: { type: 'activity' } })

    it('is zero on a flat phase whatever the day', () => {
        expect(activityModifier(phase(), 'hard')).toBe(0)
        expect(activityModifier(phase(), 'rest')).toBe(0)
    })

    it('adds on hard days and subtracts on rest days', () => {
        expect(activityModifier(cycling, 'hard')).toBe(DEFAULT_HARD_KCAL)
        expect(activityModifier(cycling, 'standard')).toBe(0)
        expect(activityModifier(cycling, 'rest')).toBe(-DEFAULT_REST_KCAL)
    })

    it('is zero when the day could not be classified', () => {
        expect(activityModifier(cycling, null)).toBe(0)
    })

    it('honours the phase’s own modifiers', () => {
        const custom = phase({ strategy: { type: 'activity', hardKcal: 100, restKcal: 150 } })
        expect(activityModifier(custom, 'hard')).toBe(100)
        expect(activityModifier(custom, 'rest')).toBe(-150)
    })
})

describe('effectiveTargetsFor', () => {
    const flat = phase()
    const cycling = phase({ strategy: { type: 'activity', hardKcal: 100, restKcal: 150 } })

    it('returns the phase target untouched on a flat phase', () => {
        const r = effectiveTargetsFor('2026-09-01', [flat], null, [fit('2026-09-01', 'workout')])
        expect(r.goals?.calories).toBe(2950)
        expect(r.modifier).toBe(0)
        expect(r.dayType).toBe('standard')
    })

    it('lifts the target on a hard day and drops it on a rest day', () => {
        const hard = effectiveTargetsFor('2026-09-01', [cycling], null, [
            fit('2026-09-01', 'workout'),
            fit('2026-09-01', 'conditioning'),
        ])
        expect(hard.goals?.calories).toBe(3050)
        expect(hard.baseGoals?.calories).toBe(2950)

        const rest = effectiveTargetsFor('2026-09-01', [cycling], null, [fit('2026-09-02', 'workout')])
        expect(rest.goals?.calories).toBe(2800)
        expect(rest.dayType).toBe('rest')

        // Planner not read yet: the flat baseline, not a guessed rest day.
        expect(effectiveTargetsFor('2026-09-01', [cycling], null, null).goals?.calories).toBe(2950)
    })

    it('moves carbohydrate and leaves protein and fat where they were', () => {
        const hard = effectiveTargetsFor('2026-09-01', [cycling], null, [
            fit('2026-09-01', 'conditioning', 'HIIT', { level: 'hard' }),
        ])
        expect(hard.goals?.protein).toBe(210)
        expect(hard.goals?.fat).toBe(90)
        expect(hard.goals?.carbs).toBe(350)
    })

    it('falls back to the flat target when there is no fitness data', () => {
        const r = effectiveTargetsFor('2026-09-01', [cycling], null, null)
        expect(r.dayType).toBeNull()
        expect(r.goals?.calories).toBe(2950)
    })

    it('applies the revision in force on the day, then the modifier', () => {
        const revised = phase({
            strategy: { type: 'activity', hardKcal: 100, restKcal: 150 },
            adjustments: [
                {
                    effectiveFrom: '2027-01-15',
                    targets: { calories: 2825, protein: 210, carbs: 294, fat: 90 },
                    source: 'adaptive',
                },
            ],
        })
        const before = effectiveTargetsFor('2027-01-05', [revised], null, [], 'rest')
        expect(before.goals?.calories).toBe(2800)

        const after = effectiveTargetsFor('2027-01-20', [revised], null, [], 'rest')
        expect(after.goals?.calories).toBe(2675)
    })

    it('never shifts a settings-sourced target', () => {
        const r = effectiveTargetsFor('2020-01-01', [cycling], { calories: 2400 }, [], 'rest')
        expect(r.source).toBe('settings')
        expect(r.modifier).toBe(0)
        expect(r.goals?.calories).toBe(2400)
    })
})

describe('proteinFloorOf', () => {
    it('prefers the goal’s floor', () => {
        expect(proteinFloorOf(phase({ goal: { proteinFloorG: 210 } }))).toBe(210)
    })

    it('falls back to the current target’s protein', () => {
        expect(proteinFloorOf(phase())).toBe(210)
    })

    it('is undefined without a phase', () => {
        expect(proteinFloorOf(null)).toBeUndefined()
    })
})

describe('balance_week', () => {
    // A cut at 2400 a day, Monday 2027-03-01 to Sunday 2027-03-07, cycling ±300/250.
    const cut = phase({
        startDate: '2027-01-04',
        endDate: '2027-06-27',
        targets: { calories: 2400, protein: 200, fat: 70 },
        strategy: { type: 'activity', hardKcal: 300, restKcal: 250, balanceWeek: true },
    })
    const week = ['2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05', '2027-03-06', '2027-03-07']
    const training = [
        fit('2027-03-02', 'workout'),
        fit('2027-03-02', 'conditioning', 'Cardio'),
        fit('2027-03-03', 'workout'),
        fit('2027-03-04', 'conditioning', 'HIIT', { dayRole: 'club' }),
        fit('2027-03-06', 'conditioning', 'HIIT', { dayRole: 'match' }),
        fit('2027-03-07', 'conditioning', 'Recovery'),
    ]

    it('keeps the Monday-to-Sunday week averaging the target, hard days above it and rest days below', () => {
        const days = week.map((d) => effectiveTargetsFor(d, [cut], null, training))
        const kcal = days.map((d) => d.goals!.calories!)
        expect(kcal.reduce((a, b) => a + b, 0)).toBe(2400 * 7)
        expect(days.map((d) => d.dayType)).toEqual(['rest', 'hard', 'standard', 'hard', 'rest', 'hard', 'rest'])
        const rest = kcal[0]
        const hard = kcal[1]
        expect(hard).toBeGreaterThan(2400)
        expect(rest).toBeLessThan(2400)
        expect(hard - rest).toBe(550)
        expect(days[1].goals?.protein).toBe(200)
    })

    it('balances a week the Plan only partly covers over the days it covers', () => {
        const short = phase({ ...cut, startDate: '2027-03-03', endDate: '2027-03-31' })
        const kcal = week.slice(2).map((d) => effectiveTargetsFor(d, [short], null, training).goals!.calories!)
        expect(kcal.reduce((a, b) => a + b, 0)).toBe(2400 * 5)
    })

    it('leaves an unbalanced Plan as it was', () => {
        const plain = phase({ ...cut, strategy: { type: 'activity', hardKcal: 300, restKcal: 250 } })
        expect(effectiveTargetsFor('2027-03-02', [plain], null, training).goals?.calories).toBe(2700)
    })
})
