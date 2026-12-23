import { itemsLabel } from './recipe'

/**
 * Amounts the way you'd measure them in a kitchen: rounded to what scales can
 * show, with spoons for small things and a rough count for whole veg and tins.
 * Spoons and counts are always "about"; the grams are the recipe's.
 */

export function amountLabel(grams: number, items = 0): string {
    const small = grams >= 3 ? Math.round(grams) : Math.max(0.5, Math.round(grams * 2) / 2)
    const g = grams <= 0 ? '' : grams >= 999.5 ? `${Number((grams / 1000).toFixed(2))} kg` : `${small} g`
    const n = items > 0 ? `×${itemsLabel(Math.max(0.5, Math.round(items * 2) / 2))}` : ''
    return [n, g].filter(Boolean).join(' · ')
}

/** Level-teaspoon weights. */
const SPOONS: [RegExp, number][] = [
    [/\boil\b/i, 4.5],
    [/\bhoney\b|\bsyrup\b/i, 7],
    [/\bsoy sauce\b|\bjuice\b|\bvinegar\b/i, 5],
    [/\bpaste\b|\bbutter\b/i, 5],
    [/\bsauce\b/i, 6],
    [/\bdried\b.*\b(?:oregano|basil|thyme|parsley|herbs?|rosemary|coriander)\b/i, 1],
    [/\b(?:seasoning|spice|powder|paprika|cumin|turmeric|cinnamon)\b/i, 2.5],
]

/** "about 4 tsp", "about 2½ tbsp". Null when it isn't something you'd spoon. */
export function spoons(name: string, grams: number): string | null {
    const each = SPOONS.find(([r]) => r.test(name))?.[1]
    if (!each || grams <= 0) return null
    const tsp = grams / each
    if (tsp > 30) return null
    const half = (n: number) => Math.max(0.5, Math.round(n * 2) / 2)
    return tsp < 3 ? `about ${itemsLabel(half(tsp))} tsp` : `about ${itemsLabel(half(tsp / 3))} tbsp`
}

/** What one weighs, or holds. */
const WHOLE: [RegExp, number, string, string][] = [
    [/\((?:[^)]*\b)?tin\b[^)]*\bdrained\b/i, 240, 'tin', 'tins'],
    [/\btin(?:ned)?\b/i, 400, 'tin', 'tins'],
    [/\bpeppers?\b/i, 160, 'pepper', 'peppers'],
    [/\bonions?\b/i, 150, 'onion', 'onions'],
    [/\bcourgettes?\b/i, 250, 'courgette', 'courgettes'],
    [/\bbroccoli\b/i, 350, 'head', 'heads'],
    [/\bcauliflower\b/i, 700, 'head', 'heads'],
]

/** "about 3½ peppers", rounded up so there's enough. */
export function wholeOnes(name: string, grams: number): string | null {
    const w = WHOLE.find(([r]) => r.test(name))
    if (!w || grams <= 0) return null
    const n = Math.max(0.5, Math.ceil((grams / w[1]) * 2 - 0.1) / 2)
    return `about ${itemsLabel(n)} ${n > 1 ? w[3] : w[2]}`
}

export const handy = (name: string, grams: number) => spoons(name, grams) ?? wholeOnes(name, grams)
