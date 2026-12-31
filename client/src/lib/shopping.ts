import { AISLES, aisleOf, type Aisle } from './aisles'
import { parseDateKey } from './calendar'
import { basePortions } from './recipe'
import type { WeekMeal } from './weekFood'
import type { ShoppingGot, ShoppingItem } from '../types'

/**
 * The shopping list you shop from: everything a week's meals still need, one
 * line per thing, plus what you've typed in. It's worked out from the planner
 * every time, so it can't fall behind it; only the ticks are saved. Names
 * mirror the server's lib/ingredientNames.ts.
 */

/** One word, singular: berries → berry, tomatoes → tomato, peaches → peach, eggs → egg. Leaves hummus, couscous, grass alone. */
function singular(word: string): string {
    if (word.length <= 3) return word
    if (word.endsWith('ies')) return `${word.slice(0, -3)}y`
    if (/(o|ch|sh|x)es$/.test(word)) return word.slice(0, -2)
    if (word.endsWith('s') && !/(ss|us|is)$/.test(word)) return word.slice(0, -1)
    return word
}

/**
 * What a line is merged and ticked by: lower case, spaces tidied, the last
 * word made singular — so "Onions", "onion" and "red  onions " land on the
 * right lines and a name typed two ways still makes one line.
 */
export function lineKey(name: string): string {
    const words = name.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (words.length === 0) return ''
    words[words.length - 1] = singular(words[words.length - 1])
    return words.join(' ')
}

/**
 * A line's key: the thing without its recipe notes ("Chicken breast (raw)" is
 * chicken breast), though a tin stays apart from fresh, and 5% fat from 12%.
 */
export function buyKey(name: string): string {
    const sold = soldAs(name)
    const key = packKey(name) || lineKey(name)
    return sold ? `${key} (${sold.toLowerCase()})` : key
}

/** What to look for on the shelf: "Black beans (tin)". */
function shelfName(name: string): string {
    const sold = soldAs(name)
    const base = baseName(name) || name.trim()
    return sold ? `${base} (${sold})` : base
}

/** Notes for the kitchen, not the shop. */
const RECIPE_ONLY = /^(?:raw|uncooked|dry|dried|drained|podded|kernels|weighed .*|chopped|sliced|diced|peeled)$/i

/** The notes that change what you pick up: a tin, 5% fat, a 200 g pot. */
function soldAs(name: string): string {
    const notes = [...name.matchAll(/\(([^)]*)\)?/g)].flatMap((m) => m[1].split(','))
    const kept = notes.map((n) => n.trim()).filter((n) => n && !RECIPE_ONLY.test(n))
    // Written after a comma instead: "Peas, frozen".
    const after = name.replace(/\([^)]*\)?/g, ' ').split(',').slice(1).join(' ')
    for (const how of ['tin', 'frozen']) if (new RegExp(`\\b${how}(?:ned)?\\b`, 'i').test(after) && !kept.includes(how)) kept.push(how)
    return kept.join(', ')
}

export interface ShoppingLine {
    key: string
    name: string
    aisle: Aisle
    /** What to buy: what's still to be eaten needs, or just the extra when some's been bought. */
    grams: number
    qty: number
    /**
     * What the whole week comes to, saved with a tick to tell later if the planner
     * has grown. On one shop of a split week, what the week comes to by the end of it.
     */
    week: { grams: number; qty: number }
    /** On one shop of a split week, what the shops before it come to. A tick this far has bought those, not this one. */
    before: { grams: number; qty: number }
    /** The meals it's for. */
    from: string[]
    /** Bought, or already in the cupboard. */
    done: boolean
    /** Ticked before, but the planner needs more now. */
    more: boolean
    /** The typed-in thing behind it, so it can be taken off. */
    item?: ShoppingItem
}

/** Counted things come in whole ones: a share of a lime is still a lime. */
const whole = (n: number) => Math.ceil(n - 1e-6)

/**
 * The list for the week, or with `part` one shop of it: what's eaten from `from`
 * to `to`. A tick keeps how much of the week it's bought up to, so the shops add
 * up: ticking the first shop's chicken leaves the next shop's still to get.
 */
export function shoppingLines(meals: WeekMeal[], items: ShoppingItem[], got: ShoppingGot[], part?: { from: string; to: string }): ShoppingLine[] {
    const lines = new Map<string, ShoppingLine>()
    const line = (name: string) => {
        const key = buyKey(name)
        let l = lines.get(key)
        if (!l) {
            l = {
                key,
                name: shelfName(name),
                aisle: aisleOf(name),
                grams: 0,
                qty: 0,
                week: { grams: 0, qty: 0 },
                before: { grams: 0, qty: 0 },
                from: [],
                done: false,
                more: false,
            }
            lines.set(key, l)
        }
        return l
    }
    for (const { meal, dates: ahead, portions, all = [] } of meals) {
        const dates = part ? ahead.filter((d) => d >= part.from && d <= part.to) : ahead
        const upTo = part ? all.filter((d) => d <= part.to).length : portions
        const before = part ? all.filter((d) => d < part.from).length : 0
        // No ingredients: it's bought as itself.
        const needs = meal.ingredients.length > 0 ? meal.ingredients : [{ name: meal.name, grams: 0, items: basePortions(meal) }]
        const each = 1 / basePortions(meal)
        for (const i of needs) {
            const l = line(i.name)
            // Things bought by count go by the count, whatever they weigh.
            const unit = i.items ? 'qty' : 'grams'
            const amount = (i.items || i.grams) * each
            l[unit] += amount * dates.length
            l.week[unit] += amount * upTo
            l.before[unit] += amount * before
            // Other shops' meals still count towards what's been bought, but aren't this shop's to get.
            if (dates.length && !l.from.includes(meal.name)) l.from.push(meal.name)
        }
    }
    for (const item of items) {
        const l = line(item.name)
        // Typed in for the week: on every shop till it's got.
        l.qty += item.count
        l.week.qty += item.count
        l.item = item
    }
    const ticks = new Map(got.map((g) => [buyKey(g.key), g]))
    for (const l of lines.values()) {
        const tick = ticks.get(l.key)
        if (tick) {
            // No amounts on a tick from before they were kept: take it as enough.
            // Spices and oils: having some is enough, however much the week needs.
            const enough = l.aisle === 'Check you have'
            const grams = enough || tick.grams === null ? 0 : l.week.grams - tick.grams
            const qty = enough || tick.qty === null ? 0 : l.week.qty - tick.qty
            l.done = grams < 1 && qty < 0.01
            if (!l.done) {
                l.grams = Math.min(l.grams, Math.max(0, grams))
                l.qty = Math.min(l.qty, Math.max(0, qty))
                // Some of this shop's got already, and the planner's asked for more since.
                // Just the shops before it got isn't that: this one's simply still to do.
                l.more = (tick.grams ?? 0) > l.before.grams + 1 || (tick.qty ?? 0) > l.before.qty + 0.01
            }
        }
        l.qty = whole(l.qty)
    }
    return [...lines.values()].filter((l) => l.from.length > 0 || l.item)
}

/** The lines by where they are in the shop, in walking order, A to Z in each. */
export function byAisle(lines: ShoppingLine[]): { aisle: Aisle; lines: ShoppingLine[] }[] {
    return AISLES.map((aisle) => ({
        aisle,
        lines: lines.filter((l) => l.aisle === aisle).sort((a, b) => a.name.localeCompare(b.name)),
    })).filter((g) => g.lines.length > 0)
}

// ─── Check for these first ──────────────────────────────────────────────────────

/** Weeks something's likely to last. Aisles not here are bought to be eaten that week. */
const LASTS: Partial<Record<Aisle, number>> = { Cupboard: 6, Frozen: 6, Other: 6, 'Check you have': 12 }
/** Fresh, but it sits around: a bag of onions outlives the recipe. */
const KEEPS = /\b(?:(?<!spring )onions?|garlic|ginger|potato(?:es)?|carrots?|lemons?|limes?|butter|cheddar|parmesan|eggs?)\b/i

export interface MaybeHave {
    line: ShoppingLine
    /** How many weeks back it was last on a list. */
    weeksAgo: number
}

/** Whole weeks between two Mondays. */
function weeksBetween(from: string, to: string): number {
    const day = (key: string) => {
        const { year, month, day } = parseDateKey(key)
        return Date.UTC(year, month, day)
    }
    return Math.round((day(to) - day(from)) / (7 * 86_400_000))
}

/**
 * The lines you may well still have, as you bought them not long ago and they
 * keep. A hunch, not an inventory: it knows nothing of how much is left, and
 * the lines stay on the list. Ones needing more than was got this week are
 * left out, as you've already looked.
 */
export function maybeHave(lines: ShoppingLine[], recent: { key: string; week: string }[], week: string): MaybeHave[] {
    const last = new Map(recent.map((r) => [buyKey(r.key), r.week]))
    return lines
        .flatMap((line) => {
            const got = last.get(line.key)
            if (!got || line.more) return []
            const weeksAgo = weeksBetween(got, week)
            const lasts = LASTS[line.aisle] ?? (KEEPS.test(line.name) ? 2 : 0)
            return weeksAgo >= 1 && weeksAgo <= lasts ? [{ line, weeksAgo }] : []
        })
        .sort((a, b) => a.weeksAgo - b.weeksAgo || a.line.name.localeCompare(b.line.name))
}

/** An ingredient's amount in a recipe: "400 g", "×5", or "×5 · 400 g". */
export function ingredientAmount(i: { grams: number; items?: number }): string {
    const grams = i.grams > 0 ? `${Math.round(i.grams * 10) / 10} g` : ''
    return [i.items ? `×${i.items}` : '', grams].filter(Boolean).join(' · ')
}

/** "1.2 kg · ×2", "500 g", "×3" — nothing for a single thing. */
export function lineAmount(l: Pick<ShoppingLine, 'grams' | 'qty'>): string {
    const weight =
        l.grams <= 0
            ? ''
            : l.grams >= 999.5
              ? `${Math.round(l.grams / 100) / 10} kg`
              : `${Math.max(1, Math.round(l.grams))} g`
    const qty = l.qty > 1 || (l.qty > 0 && l.grams > 0) ? `×${l.qty}` : ''
    return [weight, qty].filter(Boolean).join(' · ')
}

/** How one ingredient is sold — what the "≈ 3 heads" on a line is worked out from. */
export interface PackSize {
    _id?: string
    key: string
    name: string
    unit: string
    grams: number
}

/**
 * What's bought, without the notes: "Broccoli, small florets" → "Broccoli",
 * "Butter beans (tin, drained)" → "Butter beans". Brackets go first, then
 * anything after a comma. Mirrors the server.
 */
export const baseName = (name: string) =>
    name
        .replace(/\([^)]*\)?/g, ' ')
        .split(',')[0]
        .trim()
        .replace(/\s+/g, ' ')

/** The key a pack size is saved under for a line of this name. */
export const packKey = (name: string) => lineKey(baseName(name))

/**
 * The pack size for a line: its own ("broccoli" for "Broccoli, small florets"),
 * else the longest one its name ends with, word for word ("tenderstem broccoli"
 * takes broccoli's). None if nothing fits.
 */
export function packFor(name: string, sizes: PackSize[]): PackSize | undefined {
    const key = packKey(name)
    if (!key) return undefined
    let best: PackSize | undefined
    for (const s of sizes) {
        if (s.key === key) return s
        if (key.endsWith(` ${s.key}`) && (!best || s.key.length > best.key.length)) best = s
    }
    return best
}

/** head → heads, bunch → bunches, box → boxes. */
export function unitPlural(unit: string, n: number): string {
    if (n === 1) return unit
    if (/(s|x|z|ch|sh)$/.test(unit)) return `${unit}es`
    return `${unit}s`
}

/**
 * How many to pick up for `grams`, whole ones: rounded up, but a sliver over
 * (under a tenth of one) doesn't buy another. Never less than one.
 */
export function packCount(grams: number, size: number): number {
    if (grams <= 0 || size <= 0) return 0
    return Math.max(1, Math.ceil(grams / size - 0.1))
}

/** "≈ 3 heads" for a weighed line with a pack size — nothing otherwise. */
export function packAmount(l: Pick<ShoppingLine, 'name' | 'grams'>, sizes: PackSize[]): string {
    if (l.grams <= 0) return ''
    const s = packFor(l.name, sizes)
    if (!s) return ''
    const n = packCount(l.grams, s.grams)
    return `≈ ${n} ${unitPlural(s.unit, n)}`
}

/**
 * The aisles in two columns of about the same length, still in shop order: down
 * the first, then the second. Goes by every line, ticked or not, so ticking
 * never moves an aisle across.
 */
export function twoColumns<T extends { lines: unknown[] }>(aisles: T[]): [T[], T[]] {
    // A heading takes about as much room as a line.
    const size = (some: T[]) => some.reduce((n, a) => n + a.lines.length + 1, 0)
    let cut = aisles.length
    for (let i = aisles.length - 1; i > 0; i--) {
        const longest = (at: number) => Math.max(size(aisles.slice(0, at)), size(aisles.slice(at)))
        if (longest(i) < longest(cut)) cut = i
    }
    return [aisles.slice(0, cut), aisles.slice(cut)]
}
