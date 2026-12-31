import { describe, expect, it } from 'vitest'
import { ALL_MEALS, BBQ, BOXED, busyWeek, CREAMY, EGGS, entry, FAJITA, GREEK, MOZZARELLA, THAI, TIKKA, YOGURT } from './__cookFixtures'
import { bucketOf, buildCookPlan, cookBatches, cookDayFor, inBatch, inOneGo, minutesLeft, onTheGo, roughTime, sortMeals, stepNumbers, type CookPlan, type KitCount } from './cookPlan'
import { spoons, wholeOnes } from './cookMeasures'
import type { Meal, MealPlanEntry } from '../types'
import { minutesIn, parseMethod, prepClauses } from './cookRecipe'

const SUN = '2026-12-27'
const plan = (entries = busyWeek(), shelves = 2): CookPlan =>
    buildCookPlan(planned(entries), { cookDay: SUN, shelves })!
const planned = (entries: MealPlanEntry[]) => {
    const by = new Map<string, { meal: Meal; dates: string[] }>()
    for (const e of [...entries].sort((a, b) => a.date.localeCompare(b.date))) {
        const meal = ALL_MEALS.find((m) => m._id === e.meal)!
        by.set(meal._id, { meal, dates: [...(by.get(meal._id)?.dates ?? []), e.date] })
    }
    return sortMeals([...by.values()])
}
const find = (p: CookPlan, text: RegExp) => p.steps.filter((s) => text.test(s.text))
const last = <T,>(list: T[]): T => list[list.length - 1]
const times = <T,>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i))

describe('reading a method', () => {
    it('takes the longer end of a range, and hours', () => {
        expect(minutesIn('Roast for another 10-15 minutes')).toBe(15)
        expect(minutesIn('Bake for 1 hour 20 minutes')).toBe(80)
        expect(minutesIn('Cook until done')).toBeNull()
    })

    it('splits chopping into jobs that can be shared', () => {
        const text = (s: string) => prepClauses(s)?.map((c) => c.text)
        expect(text('Cut the chicken into 3 cm chunks and slice the peppers and onion.')).toEqual([
            'Cut the chicken into 3 cm chunks',
            'Slice the peppers',
            'Slice the onion',
        ])
        expect(text('Cut the chicken into 3 cm chunks and the broccoli into florets.')).toEqual([
            'Cut the chicken into 3 cm chunks',
            'Cut the broccoli into florets',
        ])
        expect(text('Wash the spinach, then wilt it in a pan.')).toBeUndefined()
    })

    it('leaves slicing something already cooked in the recipe', () => {
        const r = parseMethod(['Roast the chicken for 40 minutes.', 'Slice the chicken.'])
        expect(r.prep).toEqual([])
        expect(r.steps.map((s) => s.text)).toEqual(['Roast the chicken for 40 minutes.', 'Slice the chicken.'])
    })

    it('keeps every line somewhere, even ones it can’t place', () => {
        const r = parseMethod(['Do something unusual with the tofu.', 'Simmer gently for 25 minutes.'])
        expect(r.steps[0]).toMatchObject({ text: 'Do something unusual with the tofu.', kind: 'do' })
        expect(r.steps[1].passive).toEqual({ mins: 25, heat: 'hob' })
    })
})

describe('what gets cooked', () => {
    it('cooks boxed meals now, leaves the rest for the day', () => {
        expect(bucketOf(BBQ)).toBe('cook')
        expect(bucketOf(EGGS)).toBe('day')
        expect(bucketOf(YOGURT)).toBe('none')
        expect(bucketOf({ ...BBQ, method: [] })).toBe('noRecipe')
    })

    it('goes where you put it, unless there’s nothing to make', () => {
        const rows = [BBQ, EGGS, YOGURT].map((meal) => ({ meal, dates: [SUN] }))
        const buckets = (moved = {}) => sortMeals(rows, moved).map((m) => m.bucket)
        expect(buckets()).toEqual(['cook', 'day', 'none'])
        expect(buckets({ [BBQ._id]: 'day', [EGGS._id]: 'cook', [YOGURT._id]: 'cook' })).toEqual(['day', 'cook', 'none'])
    })

    it('cooks the day before a week that’s still ahead', () => {
        const [sunday] = cookBatches('2026-12-28', [0])
        expect(sunday).toEqual({ day: '2026-12-27', from: '2026-12-28', to: '2027-01-03' })
        expect(cookDayFor(sunday, '2026-12-23')).toBe('2026-12-27')
        expect(cookDayFor(cookBatches('2026-12-21', [0])[0], '2026-12-23')).toBe('2026-12-23')
        expect(cookDayFor(sunday, '2026-12-28')).toBe('2026-12-28')
    })

    it('splits the week at each cook day', () => {
        expect(cookBatches('2026-12-28', [3, 0, 3])).toEqual([
            { day: '2026-12-27', from: '2026-12-28', to: '2026-12-30' },
            { day: '2026-12-30', from: '2026-12-31', to: '2027-01-03' },
        ])
        expect(cookBatches('2026-12-28', [])).toEqual(cookBatches('2026-12-28', [0]))
        expect(cookBatches('2026-12-28', [1, 6]).map((b) => [b.from, b.to])).toEqual([
            // With no Sunday cook, the first one still takes the week from Monday.
            ['2026-12-28', '2027-01-02'],
            ['2027-01-03', '2027-01-03'],
        ])
        const [, wed] = cookBatches('2026-12-28', [0, 3])
        const rows = [
            { meal: BBQ, dates: ['2026-12-28', '2026-12-30', '2026-12-31'] },
            { meal: EGGS, dates: ['2026-12-29'] },
        ]
        expect(inBatch(rows, wed)).toEqual([{ meal: BBQ, dates: ['2026-12-31'] }])
    })
})

describe('merging', () => {
    it('cuts all the chicken once, last, with each meal’s share', () => {
        const p = plan()
        const chicken = find(p, /^Cut the chicken/)
        expect(chicken).toHaveLength(1)
        expect(chicken[0].amounts[0]).toMatchObject({ amount: '3.2 kg' })
        expect(chicken[0].amounts[0].shares).toContainEqual({ meal: 'BBQ chicken & broccoli', amount: '457 g' })
        expect(chicken[0].text).toBe('Cut the chicken (3.2 kg) into 3 cm chunks.')
        const prep = p.steps.filter((s) => s.kind === 'prep')
        expect(prep[prep.length - 1]).toBe(chicken[0])
    })

    it('makes one lot of rice', () => {
        const rice = find(plan(), /^Cook the rice/)
        expect(rice).toHaveLength(1)
        expect(rice[0].amounts[0].amount).toBe('1.5 kg')
        expect(rice[0].text).toBe('Cook the rice (1.5 kg, 750 g in each of 2 pans) to the packet instructions.')
        expect(rice[0].amounts).toMatchObject([
            { split: '750 g in each of 2 pans' },
            { name: 'Boiling water', amount: 'about 3 litres a pan' },
        ])
    })

    it('splits "half the sauce… the rest of the sauce"', () => {
        const sauce = plan()
            .steps.filter((s) => s.kind === 'cook')
            .flatMap((s) => s.amounts)
            .filter((a) => a.name === 'BBQ sauce')
        expect(sauce.map((a) => a.amount)).toEqual(['30 g', '30 g'])
    })

    it('puts the right number of boxes in the wording', () => {
        expect(find(plan(), /between 6 boxes/)).toHaveLength(2)
        expect(find(plan(), /between 2 boxes/)).toHaveLength(1)
        expect(plan().boxes).toBe(14)
    })

    it('carries the allergy notes to the first step', () => {
        expect(plan().steps[0].notes.join()).toContain('check the BBQ sauce and rice labels')
    })

    it('freezes what won’t keep', () => {
        const store = last(plan().steps)
        const bbq = store.amounts.filter((a) => a.name.startsWith('BBQ'))
        expect(bbq.map((a) => [a.group, a.split])).toEqual([
            ['Fridge', 'Mon 28'],
            ['Freezer', 'Tue 29'],
        ])
    })
})

describe('amounts in the instructions', () => {
    const seven = (m: (typeof BOXED)[number]) => plan(times(7, () => entry(m, '2026-12-28')))
    const cooking = (p: CookPlan) => p.steps.filter((s) => s.kind === 'cook').map((s) => s.text)

    it('spells them out where they go in', () => {
        expect(cooking(seven(TIKKA))[0]).toBe(
            'Toss both (chicken breast 1.6 kg, cauliflower 900 g) with the oil (20 g, about 1½ tbsp), spice powder (40 g, about 5½ tbsp) and half the yogurt (200 g) in a large roasting tray. Roast for 20 minutes.'
        )
        expect(cooking(seven(BBQ))[1]).toContain('the broccoli (900 g) and the rest of the sauce (105 g, about 6 tbsp) and roast')
        expect(cooking(seven(MOZZARELLA))[2]).toContain('the tomatoes (800 g) and spinach (from earlier), tear over the mozzarella (250 g)')
        const creamy = BOXED.find((m) => m.name.startsWith('Creamy'))!
        expect(cooking(seven(creamy))[1]).toContain('the soft cheese (300 g) and peas (400 g)')
    })

    // The one that matters: what the steps say to put in is exactly what was weighed out.
    it.each(BOXED.map((m) => [m.name, m] as const))('uses all of everything, once: %s', (_, m) => {
        const p = seven(m)
        const inKg = (a: string) => Number(a.match(/([\d.]+) k?g/)![1]) * (/kg/.test(a) ? 1000 : 1)
        const added = new Map<string, number>()
        for (const s of p.steps.filter((x) => x.kind === 'cook' || x.kind === 'staple'))
            for (const a of s.amounts.filter((x) => / k?g$/.test(x.amount))) {
                added.set(a.name, (added.get(a.name) ?? 0) + inKg(a.amount))
                expect(s.text).toContain(`${a.amount}`)
            }
        const toppings = p.steps.find((s) => s.kind === 'box')!.text
        for (const i of m.ingredients) {
            if (/feta/i.test(i.name) && /feta \(200 g\)/.test(toppings)) continue
            expect(Math.abs((added.get(i.name) ?? 0) - i.grams * 7), i.name).toBeLessThan(6)
        }
        expect(p.steps.flatMap((s) => s.notes).join()).not.toContain('doesn’t say when to add')
    })

    it('speaks up about an ingredient the recipe forgets', () => {
        const odd = { ...BBQ, ingredients: [...BBQ.ingredients, { name: 'Lime', grams: 20 }] }
        const p = buildCookPlan([{ meal: odd, dates: ['2026-12-28', '2026-12-28'], bucket: 'cook' }], { cookDay: SUN, shelves: 2 })!
        expect(p.steps.flatMap((s) => s.notes)).toContain('Your recipe doesn’t say when to add: lime 40 g.')
    })

    it('swaps a number already in the wording', () => {
        const p = buildCookPlan([{ meal: EGGS, dates: times(3, () => '2026-12-28'), bucket: 'cook' }], { cookDay: SUN, shelves: 2 })!
        expect(cooking(p).join(' ')).toContain('Beat the 12 eggs, pour in')
    })

    it('says how much per tray when it takes two', () => {
        const toss = plan(times(10, () => entry(FAJITA, '2026-12-28'))).steps.find((s) => s.kind === 'cook')!
        expect(toss.text).toContain('in 2 large roasting trays')
        expect(toss.amounts[0]).toMatchObject({ amount: '2.29 kg', split: '1.14 kg on each tray' })
    })

    it('says what goes in each box', () => {
        const box = seven(GREEK).steps.find((s) => s.kind === 'box')!
        expect(box.amounts.map((a) => [a.name, a.amount])).toEqual([
            ['Cooked rice', 'about 290 g'],
            ['Cooked chicken', 'about 165 g'],
            ['Feta', '29 g'],
            ['Everything else', '1/7 of the tray'],
        ])
    })

    it('gives spoons and whole veg where they help', () => {
        expect(spoons('Olive oil', 9)).toBe('about 2 tsp')
        expect(spoons('Passata', 400)).toBeNull()
        expect(wholeOnes('Mixed peppers', 514)).toBe('about 3½ peppers')
        expect(wholeOnes('Black beans (tin, drained)', 240)).toBe('about 1 tin')
    })
})

describe('timing', () => {
    const weeks: [string, CookPlan][] = [
        ['a full week', plan()],
        ['one shelf', plan(busyWeek(), 1)],
        ['one meal', plan([entry(TIKKA, '2026-12-28')])],
        ['more than the oven holds', plan(times(20, (i) => entry(FAJITA, `2026-12-${28 + (i % 4)}`)), 1)],
        ['five recipes', plan([BBQ, FAJITA, TIKKA, GREEK, MOZZARELLA].flatMap((m) => times(4, (i) => entry(m, `2026-12-${28 + i}`))))],
    ]

    it.each(weeks)('never needs two pairs of hands: %s', (_, p) => {
        for (let i = 1; i < p.steps.length; i++) {
            expect(p.steps[i].start).toBeGreaterThanOrEqual(p.steps[i - 1].start + p.steps[i - 1].hands)
        }
        expect(p.total).toBe(last(p.steps).start + last(p.steps).hands)
    })

    it.each(weeks)('waits for the oven and hob, without leaving them long: %s', (_, p) => {
        const byId = new Map(p.steps.map((s) => [s.id, s]))
        for (const s of p.steps) {
            const before = s.after && byId.get(s.after)
            if (!before) continue
            const ready = before.start + before.hands + before.passive!.mins
            expect(s.start).toBeGreaterThanOrEqual(ready)
            expect(s.start - ready).toBeLessThanOrEqual(12)
        }
    })

    it.each(weeks)('boxes the rice within the hour: %s', (_, p) => {
        const drained = p.steps.find((s) => s.id === 'pot-0-drain')!
        const boxed = last(p.steps.filter((s) => s.kind === 'box'))
        expect(boxed.start + boxed.hands - drained.start).toBeLessThanOrEqual(60)
    })

    it('says when a tray made up early goes in the oven', () => {
        const days = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']
        const p = plan([
            ...days.map((d) => entry(BBQ, d)),
            ...days.slice(0, 3).map((d) => entry(FAJITA, d)),
            ...days.slice(2).map((d) => entry(TIKKA, d)),
            ...days.slice(0, 2).map((d) => entry(GREEK, d)),
        ])
        const toss = p.steps.find((s) => s.meals[0] === 'Greek lemon & feta chicken' && /^Toss/.test(s.text))!
        const roast = p.steps.find((s) => s.meals[0] === 'Greek lemon & feta chicken' && s.passive?.heat === 'oven')!
        const numbers = stepNumbers(p.steps)
        const n = numbers.get(roast.id)
        expect(toss.text).toMatch(new RegExp(`Don’t put it in the oven yet: set it to one side until step ${n}\\.$`))
        expect(roast.text).toMatch(new RegExp(`^Put the tray from step ${numbers.get(toss.id)} in the oven\\. Roast`))
    })

    it('never has more in the oven than fits', () => {
        // Six and six are a large tray each: with one shelf they take turns.
        const p = plan([...times(6, (i) => entry(TIKKA, `2026-12-${27 + (i % 5)}`)), ...times(6, (i) => entry(FAJITA, `2026-12-${27 + (i % 5)}`))], 1)
        const oven = p.steps.filter((s) => s.kind === 'cook' && s.passive?.heat === 'oven').map((s) => s.meals[0])
        expect(oven[0]).toBe(oven[1])
        expect(oven[2]).toBe(oven[3])
        expect(oven[0]).not.toBe(oven[2])
    })

    it('has the oven hot when the first tray is ready', () => {
        const p = plan()
        const heat = p.steps.find((s) => s.kind === 'preheat')!
        const first = p.steps.find((s) => s.kind === 'cook')!
        expect(first.start - (heat.start + heat.hands)).toBeGreaterThanOrEqual(15)
        expect(first.free).toBe(0)
    })

    it('has nothing to say when nothing needs cooking', () => {
        expect(buildCookPlan(planned([entry(EGGS, '2026-12-28')]), { cookDay: SUN, shelves: 2 })).toBeNull()
    })
})

describe('doubling up', () => {
    const p = buildCookPlan(sortMeals([TIKKA, FAJITA].map((meal) => ({ meal, dates: times(6, () => '2026-12-28') }))), { cookDay: SUN, shelves: 2 })!
    const pairs = inOneGo(p.steps).filter((go) => go.length > 1)

    it('puts two trays in, stirs them and takes them out together', () => {
        expect(pairs.map((go) => go.map((s) => s.kind))).toEqual([['cook', 'cook'], ['cook', 'cook'], ['out', 'out']])
        for (const go of pairs) expect(new Set(go.map((s) => s.meals[0])).size).toBe(2)
    })

    it('counts them as one step', () => {
        const numbers = stepNumbers(p.steps)
        for (const go of pairs) expect(new Set(go.map((s) => numbers.get(s.id))).size).toBe(1)
        expect(numbers.has('gather')).toBe(false)
        expect(Math.max(...numbers.values())).toBe(p.steps.length - 1 - pairs.length)
    })

    it('leaves trays that can’t share the oven on their own', () => {
        const one = buildCookPlan(sortMeals([TIKKA, FAJITA].map((meal) => ({ meal, dates: times(6, () => '2026-12-28') }))), { cookDay: SUN, shelves: 1 })!
        expect(inOneGo(one.steps).every((go) => go.length === 1)).toBe(true)
    })
})

describe('cooking it', () => {
    it('says what’s on the go and about how long it takes', () => {
        const p = plan()
        const tray = p.steps.find((s) => s.kind === 'cook')!
        const going = onTheGo(p.steps, { [tray.id]: true })
        expect(going).toEqual([expect.objectContaining({ id: tray.id, mins: 20, heat: 'oven' })])
        expect(onTheGo(p.steps, { [tray.id]: true, [going[0].next!]: true }).map((g) => g.id)).toEqual([going[0].next])
    })

    it('counts down the plan', () => {
        const p = plan()
        expect(minutesLeft(p, {})).toBe(p.total)
        expect(minutesLeft(p, Object.fromEntries(p.steps.map((s) => [s.id, true as const])))).toBe(0)
    })

    it('rounds times to something believable', () => {
        expect([roughTime(162), roughTime(120), roughTime(12)]).toEqual(['2 h 40 min', '2 h', '12 min'])
    })
})

describe('trays, sauces and late additions', () => {
    const dates = (n: number) => times(n, () => '2027-01-04')
    const cook = (meals: [Meal, number][], shelves = 2) => buildCookPlan(sortMeals(meals.map(([meal, n]) => ({ meal, dates: dates(n) }))), { cookDay: SUN, shelves })!
    const one = (p: CookPlan, text: RegExp) => {
        expect(find(p, text)).toHaveLength(1)
        return find(p, text)[0]
    }
    const end = (s: CookPlan['steps'][number]) => s.start + s.hands + (s.passive?.mins ?? 0)

    it('works out a quarter now and the rest later', () => {
        const p = cook([[THAI, 7]])
        expect(one(p, /^Toss/).text).toContain('a quarter of the curry paste (44 g')
        expect(one(p, /^Sauce/).text).toContain('the rest of the paste (131 g')
    })

    it('makes the sauce and rice while the tray is in, and spoons it over what’s boxed', () => {
        const p = cook([[THAI, 7]])
        const roast = one(p, /^Toss/)
        const sauce = one(p, /^Sauce/)
        expect(sauce.start).toBeGreaterThanOrEqual(roast.start + roast.hands)
        expect(end(sauce)).toBeLessThanOrEqual(end(roast))
        expect(one(p, /^Boil the rice/).start).toBeLessThan(end(roast))
        expect(one(p, /Spoon the sauce over/).kind).toBe('box')
    })

    it('gives what goes in later its own step and timer', () => {
        const p = cook([[CREAMY, 7]])
        const first = one(p, /^Toss/)
        expect(first).toMatchObject({ passive: { mins: 20 } })
        expect(first.text).not.toMatch(/broccoli|until/)
        expect(one(p, /^Add the broccoli \(1\.05 kg\) and roast for another 15 minutes, until/)).toMatchObject({ after: first.id, passive: { mins: 15 } })
        const cheese = one(p, /^Stir in the soft cheese \(630 g\) off the heat/)
        expect(cheese.start).toBeGreaterThanOrEqual(end(one(p, /^Sauce/)))
    })

    it('counts the potatoes once, halved before they’re boiled', () => {
        const p = cook([[CREAMY, 7]])
        expect(end(one(p, /^Halve the potatoes \(3\.01 kg\)/))).toBeLessThanOrEqual(one(p, /^Boil the halved/).start)
        expect(find(p, /potato water/)[0].amounts.map((a) => a.name)).toEqual(['Light soft cheese'])
        expect(one(p, /^Potatoes are done/)).toBeTruthy()
    })

    it('goes by the trays the recipe needs, so two dishes take turns in the oven', () => {
        const p = cook([[THAI, 7], [CREAMY, 7]])
        const oven = p.steps.filter((s) => s.passive?.heat === 'oven' && s.kind === 'cook')
        const [a, b] = [THAI, CREAMY].map((m) => oven.filter((s) => m.name.startsWith(s.meals[0])))
        const [first, second] = a[0].start < b[0].start ? [a, b] : [b, a]
        expect(second[0].start + second[0].hands).toBeGreaterThanOrEqual(end(last(first)))
        // One shelf: two rounds or more, the sauce still made once.
        expect(find(cook([[THAI, 7]], 1), /^Toss/).length).toBeGreaterThan(1)
        one(cook([[THAI, 7]], 1), /^Sauce/)
    })
})

describe('the pans and trays you have', () => {
    const dates = (n: number) => times(n, (i) => `2026-12-${28 + (i % 4)}`)
    const cook = (meals: [Meal, number][], own: Partial<KitCount> = {}, shelves = 2) =>
        buildCookPlan(sortMeals(meals.map(([meal, n]) => ({ meal, dates: dates(n) }))), { cookDay: SUN, shelves, own })!
    const washes = (p: CookPlan) => p.steps.filter((s) => /^wash-\d/.test(s.id))
    const three: [Meal, number][] = [[TIKKA, 6], [FAJITA, 6], [GREEK, 6]]
    const everyWay: [string, CookPlan][] = [
        ['one tray', cook(three, { largeTray: 1 })],
        ['two trays', cook(three, { largeTray: 2 })],
        ['one of each', cook([[THAI, 7], [CREAMY, 7]], { largeTray: 1, smallTray: 0, largePan: 1, smallPan: 0 })],
        ['one pan', cook([[BBQ, 7], [MOZZARELLA, 7]], { largePan: 1 })],
        ['one tray, more than one round', cook([[FAJITA, 20]], { largeTray: 1, largePan: 1 })],
        ['no small trays', cook([[BBQ, 2], [TIKKA, 3], [GREEK, 2]], { smallTray: 0, largeTray: 1 })],
        ['everything, one of each', cook(BOXED.map((m) => [m, 3]), { largeTray: 1, smallTray: 1, largePan: 1, smallPan: 1 })],
    ]

    it('washes nothing up when there’s plenty', () => {
        const p = cook(three)
        expect(p.needs).toEqual({ largeTray: 3, smallTray: 0, largePan: 3, smallPan: 0 })
        expect(washes(p)).toEqual([])
        expect(cook(three, { largeTray: 3, largePan: 3 })).toEqual(p)
    })

    it('washes a tray for the next dish, and that takes time', () => {
        const p = cook(three, { largeTray: 1 })
        expect(washes(p)).toHaveLength(2)
        expect(washes(p)[0].text).toMatch(/Wash and dry a large roasting tray/)
        expect(p.washing).toBeGreaterThan(0)
        expect(p.total).toBeGreaterThan(cook(three).total)
        expect(p.kit[0]).toBe('1 large roasting tray')
    })

    it('boils the rice in lots when it won’t all fit', () => {
        const rice = find(cook(three, { largePan: 1 }), /^(?:Cook|Boil) the rice/)
        expect(rice.length).toBe(3)
        expect(rice[0].text).not.toMatch(/each of/)
    })

    it('uses a large one when there’s no small one', () => {
        const p = cook([[BBQ, 2]], { smallTray: 0 })
        expect(p.needs).toMatchObject({ smallTray: 0, largeTray: 1 })
        expect(find(p, /in a large roasting tray/)).toHaveLength(1)
    })

    it.each(everyWay)('does everything, one job at a time, nothing left to burn: %s', (_, p) => {
        expect(p.steps.filter((s) => s.kind === 'box').length).toBeGreaterThan(0)
        for (let i = 1; i < p.steps.length; i++) expect(p.steps[i].start).toBeGreaterThanOrEqual(p.steps[i - 1].start + p.steps[i - 1].hands)
        for (const s of p.steps) {
            const before = p.steps.find((x) => x.id === s.after)
            if (!before) continue
            const ready = before.start + before.hands + before.passive!.mins
            expect(s.start).toBeGreaterThanOrEqual(ready)
            expect(s.start - ready).toBeLessThanOrEqual(12)
        }
    })

    it('says where cooked food goes while its tray is washed', () => {
        const wash = washes(cook(three, { largeTray: 1 }))[0]
        expect(wash.text).toBe('Tip the Tikka chicken & cauliflower into a bowl and cover it. Wash and dry a large roasting tray, ready for the Fajita chicken & black beans.')
        expect(wash.notes[0]).toContain('fridge')
    })

    it('doesn’t count on small trays when there aren’t the large ones', () => {
        const p = cook([[THAI, 7]], { largeTray: 1 })
        expect(p.needs).toMatchObject({ largeTray: 2, smallTray: 0 })
        expect(find(p, /^Toss/)).toHaveLength(2)
    })

    it('doesn’t send the spinach to the oven', () => {
        const p = cook([[MOZZARELLA, 7]])
        expect(find(p, /spinach \(800 g\)/)[0].text).not.toContain('oven')
        expect(find(p, /Toss the chicken/)[0].text).toMatch(/^Toss/)
    })

    it('washes the board straight after the raw meat', () => {
        const p = cook(three)
        const n = p.steps.findIndex((s) => /^Cut the chicken/.test(s.text))
        expect(p.steps[n + 1]).toMatchObject({ kind: 'wash', hands: 3, free: 0 })
        expect(p.steps[n + 1].text).toContain('raw meat')
    })

    it.each(everyWay)('washes everything that got dirty, the last of it while the boxes cool: %s', (_, p) => {
        expect(p.steps[p.steps.length - 2].text).toMatch(/^While the boxes cool, wash up/)
        expect(last(p.steps).kind).toBe('store')
        expect(p.washing).toBe(p.steps.filter((s) => s.kind === 'wash').reduce((n, s) => n + s.hands, 0))
    })

    it('uses a wait to wash up, without making it longer', () => {
        const p = cook([[THAI, 7], [CREAMY, 7]])
        const waits = p.steps.filter((s) => /^While you wait/.test(s.text))
        expect(waits.length).toBeGreaterThan(0)
        for (const s of waits) expect(p.steps[p.steps.indexOf(s) + 1].start).toBeGreaterThanOrEqual(s.start + s.hands)
    })

    it('never fills a tray that’s still in use', () => {
        // One tray: between one dish going in and the next, it's always been washed.
        const p = cook(three, { largeTray: 1 })
        const order = p.steps.filter((s) => /^wash-\d/.test(s.id) || /^Toss/.test(s.text)).map((s) => s.kind)
        expect(order).toEqual(['cook', 'wash', 'cook', 'wash', 'cook'])
    })
})
