import { describe, expect, it } from 'vitest'
import { buyKey, byAisle, lineAmount, lineKey, maybeHave, packAmount, packCount, packFor, packKey, shoppingLines, type PackSize, twoColumns } from './shopping'
import type { WeekMeal } from './weekFood'
import type { Meal, MealIngredient } from '../types'

const g = (name: string, grams: number, items?: number): MealIngredient => ({ name, grams, ...(items ? { items } : {}) })
/** `ahead` portions still to eat, of `portions` over the week. */
const making = (name: string, ingredients: MealIngredient[], ahead: number, portions = ahead, batchOf?: number): WeekMeal => ({
    meal: { _id: name, name, ingredients, batchOf } as Meal,
    dates: Array.from({ length: ahead }, () => '2027-01-04'),
    portions,
})
const find = (lines: ReturnType<typeof shoppingLines>, key: string) => lines.find((l) => l.key === key)!

describe('shoppingLines', () => {
    it('makes one line of a thing across meals, however the recipe notes it', () => {
        const lines = shoppingLines(
            [making('Curry', [g('Chicken breast (raw)', 200), g('Red onion', 40)], 7), making('Fajitas', [g('chicken breasts', 100), g('Red onions, sliced', 60)], 2)],
            [],
            []
        )
        expect(lines.map((l) => [l.name, l.grams, l.from])).toEqual([
            ['Chicken breast', 1600, ['Curry', 'Fajitas']],
            ['Red onion', 400, ['Curry', 'Fajitas']],
        ])
    })

    it('keeps a tin apart from fresh', () => {
        const lines = shoppingLines([making('A', [g('Tomatoes', 100), g('Tomatoes (tin, drained)', 50)], 1)], [], [])
        expect(lines.map((l) => l.name)).toEqual(['Tomatoes', 'Tomatoes (tin)'])
        expect(buyKey(buyKey('Black beans (tin, drained)'))).toBe(buyKey('Black beans (tin, drained)'))
    })

    it('counts what’s bought by count, and rounds up once at the end', () => {
        const lines = shoppingLines(
            [making('Tray', [g('Limes', 0, 2)], 2, 2, 5), making('Salsa', [g('Lime', 0, 1)], 1, 1, 5), making('Snack', [g('Banana', 120, 1)], 7)],
            [],
            []
        )
        expect(find(lines, 'lime').qty).toBe(1) // 0.8 + 0.2, not 1 + 1
        expect(find(lines, 'banana')).toMatchObject({ qty: 7, grams: 0 })
    })

    it('buys a share of a tray’s ingredients', () => {
        expect(shoppingLines([making('Tray', [g('Mince', 1000)], 2, 2, 5)], [], [])[0].grams).toBe(400)
    })

    it('buys a meal with no ingredients as itself, and adds typed-in things', () => {
        const lines = shoppingLines([making('Protein bar', [], 3)], [{ id: 'i', name: 'Milk', count: 1 }], [])
        expect(lines.map((l) => [l.name, l.qty])).toEqual([['Protein bar', 3], ['Milk', 1]])
        expect(lines[1].item?.id).toBe('i')
    })
})

describe('ticks', () => {
    const week = (ahead: number, portions = ahead) => [making('Curry', [g('Chicken breast (raw)', 200)], ahead, portions)]
    const got = [{ key: 'chicken breast', grams: 1000, qty: 0 }]

    it('stay as the planner is, or if it needs less', () => {
        expect(shoppingLines(week(5), [], got)[0]).toMatchObject({ done: true, more: false })
        expect(shoppingLines(week(3), [], got)[0].done).toBe(true)
    })
    it('stay as you eat through the week', () => {
        expect(shoppingLines(week(1, 5), [], got)[0].done).toBe(true)
    })
    it('ask for only the extra when a meal is added', () => {
        expect(shoppingLines(week(7), [], got)[0]).toMatchObject({ done: false, more: true, grams: 400 })
        // Even once some has been eaten.
        expect(shoppingLines(week(4, 7), [], got)[0]).toMatchObject({ more: true, grams: 400 })
    })
    it('from before amounts were kept count as enough', () => {
        expect(shoppingLines(week(7), [], [{ key: 'chicken breast', grams: null, qty: null }])[0].done).toBe(true)
    })
})

describe('byAisle', () => {
    it('runs in walking order, A to Z', () => {
        const lines = shoppingLines([making('A', [g('Olive oil', 5), g('Carrot', 50), g('Chicken breast (raw)', 200), g('Broccoli', 100)], 1)], [], [])
        expect(byAisle(lines).map((a) => [a.aisle, a.lines.map((l) => l.name)])).toEqual([
            ['Fruit and veg', ['Broccoli', 'Carrot']],
            ['Meat and fish', ['Chicken breast']],
            ['Check you have', ['Olive oil']],
        ])
    })
})

describe('lineAmount', () => {
    it('reads naturally', () => {
        expect(lineAmount({ grams: 1250, qty: 0 })).toBe('1.3 kg')
        expect(lineAmount({ grams: 400, qty: 0 })).toBe('400 g')
        expect(lineAmount({ grams: 0, qty: 1 })).toBe('')
        expect(lineAmount({ grams: 0, qty: 2 })).toBe('×2')
        expect(lineAmount({ grams: 400, qty: 1 })).toBe('400 g · ×1')
    })
})

describe('lineKey', () => {
    it('makes one line of a name written two ways', () => {
        expect(lineKey('Onions')).toBe('onion')
        expect(lineKey(' red  onions ')).toBe('red onion')
        expect(lineKey('Cherry tomatoes')).toBe('cherry tomato')
        expect(lineKey('Berries')).toBe('berry')
        expect(lineKey('Peaches')).toBe('peach')
        expect(lineKey('Chicken breasts')).toBe(lineKey('chicken breast'))
    })

    it('leaves words that only look plural alone', () => {
        expect(lineKey('Hummus')).toBe('hummus')
        expect(lineKey('Couscous')).toBe('couscous')
        expect(lineKey('Gas')).toBe('gas')
        expect(lineKey('Rice')).toBe('rice')
    })

})

describe('pack sizes', () => {
    const sizes: PackSize[] = [
        { key: 'broccoli', name: 'Broccoli', unit: 'head', grams: 380 },
        { key: 'onion', name: 'Onion', unit: 'onion', grams: 150 },
        { key: 'red onion', name: 'Red onion', unit: 'onion', grams: 120 },
        { key: 'spinach', name: 'Spinach', unit: 'bag', grams: 200 },
        { key: 'coriander', name: 'Coriander', unit: 'bunch', grams: 30 },
    ]

    it('finds a line’s own size, ignoring prep notes and plurals', () => {
        expect(packFor('Broccoli, small florets', sizes)?.key).toBe('broccoli')
        expect(packFor('Red onions', sizes)?.key).toBe('red onion')
        expect(packKey('Red onions, sliced')).toBe('red onion')
        expect(packKey('Butter beans (tin, drained)')).toBe('butter bean')
        expect(packKey('High protein yogurt pot (200 g)')).toBe('high protein yogurt pot')
        expect(packKey('Chicken breast (raw)')).toBe('chicken breast')
    })

    it('falls back to the longest size the name ends with, whole words only', () => {
        expect(packFor('Tenderstem broccoli', sizes)?.key).toBe('broccoli')
        expect(packFor('large red onion', sizes)?.key).toBe('red onion')
        expect(packFor('Spring onions', sizes)?.key).toBe('onion')
        expect(packFor('Babyspinach', sizes)).toBeUndefined()
        expect(packFor('Carrots', sizes)).toBeUndefined()
    })

    it('rounds up to whole ones, letting a sliver over go', () => {
        expect(packCount(1200, 380)).toBe(4) // 3.16
        expect(packCount(780, 380)).toBe(2) // 2.05
        expect(packCount(50, 380)).toBe(1)
        expect(packCount(0, 380)).toBe(0)
    })

    it('says it in the unit, pluralised', () => {
        expect(packAmount({ name: 'Broccoli, small florets', grams: 1200 }, sizes)).toBe('≈ 4 heads')
        expect(packAmount({ name: 'Coriander', grams: 50 }, sizes)).toBe('≈ 2 bunches')
        expect(packAmount({ name: 'Spinach', grams: 150 }, sizes)).toBe('≈ 1 bag')
        expect(packAmount({ name: 'Carrots', grams: 500 }, sizes)).toBe('')
        expect(packAmount({ name: 'Broccoli', grams: 0 }, sizes)).toBe('')
    })
})

describe('buyKey', () => {
    // The same cases are tested on the other side: ticks only stick if client and server agree.
    it('drops recipe notes, keeps what changes what you buy, and gives itself back', () => {
        for (const [name, key] of [
            ['Chicken breast (raw)', 'chicken breast'],
            ['Broccoli, small florets', 'broccoli'],
            ['Black beans (tin, drained)', 'black bean (tin)'],
            ['Peas, frozen', 'pea (frozen)'],
            ['Lean beef mince (5% fat)', 'lean beef mince (5% fat)'],
            ['High protein yogurt pot (200 g)', 'high protein yogurt pot (200 g)'],
        ]) {
            expect(buyKey(name)).toBe(key)
            expect(buyKey(key)).toBe(key)
        }
    })
})

describe('twoColumns', () => {
    const aisles = (...sizes: number[]) => sizes.map((n, i) => ({ aisle: i, lines: Array(n).fill(0) }))
    const split = (...sizes: number[]) => twoColumns(aisles(...sizes)).map((c) => c.map((a) => a.aisle))
    it('evens out the columns and keeps shop order', () => {
        expect(split(7, 1, 3, 8, 5)).toEqual([[0, 1, 2], [3, 4]])
        expect(split(1, 1, 12)).toEqual([[0, 1], [2]])
    })
    it('copes with one aisle or none', () => {
        expect(split(4)).toEqual([[0], []])
        expect(split()).toEqual([[], []])
    })
})

describe('what you may still have', () => {
    const WEEK = '2027-01-04'
    const names = ['Basmati rice (dry)', 'Chicken breast (raw)', 'Spring onions', 'Red onions', 'Broccoli', 'Paprika', 'Passata']
    const lines = (got: Parameters<typeof shoppingLines>[2] = []) => shoppingLines([making('A', names.map((n) => g(n, 100)), 1)], [], got)
    const on = (week: string) => names.map((n) => ({ key: buyKey(n), week }))
    const have = (week: string) => maybeHave(lines(), on(week), WEEK).map((m) => m.line.name)

    it('is things that keep, not what was bought to be eaten', () => {
        expect(have('2026-12-28')).toEqual(['Basmati rice', 'Paprika', 'Passata', 'Red onions'])
    })

    it('forgets them in time, spices last', () => {
        expect(have('2026-12-07')).toEqual(['Basmati rice', 'Paprika', 'Passata'])
        expect(have('2026-11-02')).toEqual(['Paprika'])
        expect(have('2026-09-28')).toEqual([])
    })

    it('says how long ago, latest first, and only what’s on the list', () => {
        const recent = [{ key: 'passata', week: '2026-12-14' }, { key: 'paprika', week: '2026-12-28' }, { key: 'honey', week: '2026-12-28' }]
        expect(maybeHave(lines(), recent, WEEK).map((m) => [m.line.name, m.weeksAgo])).toEqual([['Paprika', 1], ['Passata', 3]])
    })

    it('keeps one you’ve ticked, but not one you’re already getting more of', () => {
        const got = [{ key: 'passata', grams: 100, qty: 0 }, { key: buyKey('Basmati rice (dry)'), grams: 50, qty: 0 }]
        const m = maybeHave(lines(got), on('2026-12-28'), WEEK)
        expect(m.find((x) => x.line.name === 'Passata')?.line.done).toBe(true)
        expect(m.some((x) => x.line.name === 'Basmati rice')).toBe(false)
    })

    it('only asks whether there’s some of a spice, never how much', () => {
        const paprika = lines([{ key: 'paprika', grams: 50, qty: 0 }]).find((l) => l.name === 'Paprika')
        expect(paprika).toMatchObject({ done: true, more: false })
    })
})

describe('a week split into shops', () => {
    const days = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10']
    const curry = (ahead = days): WeekMeal => ({
        meal: { _id: 'Curry', name: 'Curry', ingredients: [g('Chicken breast (raw)', 200)] } as Meal,
        dates: ahead,
        portions: days.length,
        all: days,
    })
    const first = { from: '2027-01-04', to: '2027-01-06' }
    const second = { from: '2027-01-07', to: '2027-01-10' }
    const chicken = (part: typeof first, got: { key: string; grams: number; qty: number }[] = [], meals = [curry()]) => shoppingLines(meals, [], got, part)[0]

    it('buys just what each shop’s days eat', () => {
        expect(chicken(first)).toMatchObject({ grams: 600, week: { grams: 600 }, before: { grams: 0 } })
        expect(chicken(second)).toMatchObject({ grams: 800, week: { grams: 1400 }, before: { grams: 600 } })
    })

    it('leaves the next shop to get once the first is ticked', () => {
        const got = [{ key: 'chicken breast', grams: 600, qty: 0 }]
        expect(chicken(first, got).done).toBe(true)
        expect(chicken(second, got)).toMatchObject({ done: false, more: false, grams: 800 })
        expect(chicken(second, [{ key: 'chicken breast', grams: 1400, qty: 0 }]).done).toBe(true)
    })

    it('still counts the first shop’s days once they’re eaten', () => {
        const got = [{ key: 'chicken breast', grams: 600, qty: 0 }]
        expect(chicken(second, got, [curry(days.slice(4))])).toMatchObject({ done: false, more: false, grams: 600 })
    })

    it('leaves out a meal with nothing in this shop', () => {
        const lunch: WeekMeal = { meal: { _id: 'Wrap', name: 'Wrap', ingredients: [g('Tortilla', 60)] } as Meal, dates: [days[0]], portions: 1, all: [days[0]] }
        expect(shoppingLines([curry(), lunch], [], [], second).map((l) => l.name)).toEqual(['Chicken breast'])
    })
})
