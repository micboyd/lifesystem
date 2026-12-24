import type { ShoppingGroup } from '../types'

/**
 * The shopping list you shop from: everything added, merged into one line
 * per name. A box (or a meal with ingredients) adds each ingredient's grams ×
 * batches (or servings) — or its items, for things bought by count; a food, a typed-in thing or a meal without
 * ingredients adds itself, counted. Mirrors the server's line names.
 *
 * A tray meal's ingredients are the whole tray's and its count is in boxes.
 * Shopping by servings buys exactly that many boxes' worth; shopping by batch
 * buys whole trays — enough of them to cover the boxes.
 */

export type ShopMode = 'servings' | 'batch'

/** A tray meal on the list: how many boxes one tray makes. */
export const trayOf = (g: ShoppingGroup): number | null =>
    g.kind === 'meal' && (g.batchOf ?? 0) > 1 ? g.batchOf! : null

/** Whole trays to cook for `boxes`. */
export const traysFor = (boxes: number, batchOf: number) => Math.max(1, Math.ceil(boxes / batchOf))

/** How many times over a group's ingredients are bought. */
function times(g: ShoppingGroup, mode: ShopMode): number {
    const tray = trayOf(g)
    if (!tray) return g.count
    return mode === 'batch' ? traysFor(g.count, tray) : g.count / tray
}

export interface ShoppingLine {
    /** Lower-cased name — what ticks are kept by. */
    key: string
    name: string
    grams: number
    qty: number
    /** The boxes and meals it's for. */
    from: string[]
    /** The typed-in entry behind it, if any — removable from the line. */
    item?: ShoppingGroup
}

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

export function mergeLines(groups: ShoppingGroup[], mode: ShopMode = 'batch'): ShoppingLine[] {
    const lines = new Map<string, ShoppingLine>()
    const line = (name: string) => {
        const key = lineKey(name)
        let l = lines.get(key)
        if (!l) {
            l = { key, name: name.trim().replace(/\s+/g, ' '), grams: 0, qty: 0, from: [] }
            lines.set(key, l)
        }
        return l
    }
    for (const g of groups) {
        if ((g.kind === 'box' || g.kind === 'meal') && g.ingredients.length > 0) {
            const n = times(g, mode)
            for (const i of g.ingredients) {
                const l = line(i.name)
                // Counted things come in whole ones, even for a share of a tray.
                if (i.items) l.qty += Math.ceil(i.items * n - 1e-9)
                else l.grams += i.grams * n
                if (!l.from.includes(g.name)) l.from.push(g.name)
            }
        } else if (g.name.trim()) {
            const l = line(g.name)
            l.qty += g.count
            if (g.kind === 'item') l.item = g
        }
    }
    return [...lines.values()]
}

/** An ingredient's amount in a recipe: "400 g", "×5", or "×5 · 400 g". */
export function ingredientAmount(i: { grams: number; items?: number }): string {
    const grams = i.grams > 0 ? `${Math.round(i.grams * 10) / 10} g` : ''
    return [i.items ? `×${i.items}` : '', grams].filter(Boolean).join(' · ')
}

/** "1.2 kg · ×2", "500 g", "×3" — nothing for a single thing. */
export function lineAmount(l: ShoppingLine): string {
    const weight =
        l.grams <= 0
            ? ''
            : l.grams >= 1000
              ? `${Math.round(l.grams / 100) / 10} kg`
              : `${Math.round(l.grams)} g`
    const qty = l.qty > 1 || (l.qty > 0 && l.grams > 0) ? `×${l.qty}` : ''
    return [weight, qty].filter(Boolean).join(' · ')
}

/** The ticked names as line keys — older ticks were saved before names were made singular. */
export const tickedKeys = (ticked: string[]) => new Set(ticked.map(lineKey))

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
