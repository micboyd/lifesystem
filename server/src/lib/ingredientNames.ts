/**
 * What an ingredient is called for shopping. Mirrors the client's
 * lib/shopping.ts, so ticks and pack sizes land on its lines.
 */

/** One word, singular: berries → berry, tomatoes → tomato. Leaves hummus and couscous alone. */
function singular(word: string): string {
    if (word.length <= 3) return word
    if (word.endsWith('ies')) return `${word.slice(0, -3)}y`
    if (/(o|ch|sh|x)es$/.test(word)) return word.slice(0, -2)
    if (word.endsWith('s') && !/(ss|us|is)$/.test(word)) return word.slice(0, -1)
    return word
}

/** Lower case, spaces tidied, last word singular ("Red onions" → "red onion"). */
export function keyOf(name: string): string {
    const words = name.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (words.length === 0) return ''
    words[words.length - 1] = singular(words[words.length - 1])
    return words.join(' ')
}

/** What's bought, without the notes: "Broccoli, small florets" → "Broccoli", "Butter beans (tin, drained)" → "Butter beans". */
export function baseName(name: string): string {
    return name
        .replace(/\([^)]*\)?/g, ' ')
        .split(',')[0]
        .trim()
        .replace(/\s+/g, ' ')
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

/** A shopping line's key: the thing without its recipe notes, though a tin stays apart from fresh, and 5% fat from 12%. */
export function buyKey(name: string): string {
    const sold = soldAs(name)
    const key = keyOf(baseName(name)) || keyOf(name)
    return sold ? `${key} (${sold.toLowerCase()})` : key
}
