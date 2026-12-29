import { aisleOf } from './aisles'
import { lineKey } from './shopping'
import type { MealIngredient } from '../types'

/**
 * Reads a meal's written method ("Toss the chicken… Roast for 20 minutes.")
 * into pieces a cooking plan can be scheduled from: what's chopping, what's in
 * the oven and for how long, what can be cooked once for several meals, and
 * what's only for the day it's eaten. Anything it doesn't recognise stays in
 * the recipe's own words as a few minutes of hands-on work, so nothing written
 * in a method is ever dropped.
 */

export type Heat = 'oven' | 'hob' | 'rest'

export interface PrepClause {
    /** "Cut the chicken into 3 cm chunks". */
    text: string
    /** Equal keys are the same job, whichever recipe they came from. */
    key: string
}

export interface RecipeStep {
    kind: 'do' | 'box'
    text: string
    /** Minutes you're busy, for one tray or pot. */
    hands: number
    /** Then it looks after itself. */
    passive?: { mins: number; heat: Heat; /** No time was written, so this is a guess. */ guess?: boolean }
    /** "the thickest chicken is 75°C" — what "until" said. */
    until?: string
    /** Made in its own pan while the rest cooks, like a sauce. Steps with the same number follow each other. */
    aside?: number
}

export interface Staple {
    /** "rice" */
    word: string
    /** "Cook the rice to the packet instructions" */
    start: string
    /** "Drain, and spread it out to cool quickly" */
    finish: string
    mins: number
    key: string
}

export interface ParsedRecipe {
    /** What the oven dial says, and the fan-equivalent used to compare recipes. */
    oven: { label: string; fan: number } | null
    prep: PrepClause[]
    steps: RecipeStep[]
    staples: Staple[]
    /** Boxes to a large tray, when the recipe says how many trays it takes. */
    perTray?: number
    /** Reheating and serving, for the day. */
    toEat: string[]
}

const PREP_VERBS =
    'cut|slice|chop|dice|trim|halve|quarter|peel|grate|mince|crush|shred|wash|rinse|deseed|core|cube|drain'
const PREP_START = new RegExp(`^(?:finely |roughly |thinly )?(?:${PREP_VERBS})\\b`, 'i')
const STAPLE =
    /\b(?:cook|boil|simmer|steam)\s+the\s+(?:[a-z-]+\s+){0,2}?(rice|pasta|penne|spaghetti|noodles|quinoa|couscous|potatoes)\b/i
/** Including bringing the water to the boil. */
const STAPLE_MINS: Record<string, number> = { rice: 20, pasta: 20, penne: 20, spaghetti: 20, potatoes: 20, noodles: 12, quinoa: 22, couscous: 10 }
const OVEN = /\b(?:roast|bake|air[- ]fry)\b|\b(?:in|into|to) the oven\b/i
const SIMMER = /\b(?:simmer|boil|steam|poach|slow[- ]cook|pressure[- ]cook)\b/i
const REST = /\b(?:marinate|rest|chill|soak|stand|leave|cool)\b/i
const BOXES = /\b(?:box(?:es)?|containers?|tubs?)\b/i
const SHARE = /\b(?:divide|split|portion|share|pack|spoon|box)\b/i
const HALFWAY = /\b(?:stir|turn|shak|toss|flip)[a-z]*\b[^.]*\bhalfway\b/i

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const bare = (s: string) => s.trim().replace(/[.,;\s]+$/, '')

export function sentences(line: string): string[] {
    return line
        .replace(/([.!?])\s+/g, '$1\n')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
}

/** The minutes written in a sentence: the longer end of a range. Null when there are none. */
export function minutesIn(text: string): number | null {
    const m = text.match(/(\d+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:\.\d+)?))?\s*(hours?|hrs?|minutes?|mins?)\b(?!\s+less)/i)
    if (!m) return null
    const n = Number(m[2] ?? m[1])
    if (!/^h/i.test(m[3])) return Math.round(n)
    const rest = text.slice(m.index! + m[0].length).match(/^\s*(?:and\s*)?(\d+)\s*(?:minutes?|mins?)\b/i)
    return Math.round(n * 60) + (rest ? Number(rest[1]) : 0)
}

/** "Cut the chicken into 3 cm chunks and slice the peppers and onion" → three jobs. Null if it isn't all chopping. */
export function prepClauses(sentence: string): PrepClause[] | null {
    if (minutesIn(sentence) !== null || OVEN.test(sentence) || SIMMER.test(sentence)) return null
    const verbAhead = `(?=(?:finely |roughly |thinly )?(?:${PREP_VERBS})\\b)`
    const parts = bare(sentence)
        .split(new RegExp(`,?\\s+(?:and|then)\\s+${verbAhead}|,\\s*${verbAhead}`, 'i'))
        .filter(Boolean)
    const out: string[] = []
    for (const part of parts) {
        // "it" and "them" point at the clause before, so the sentence has to stay whole.
        if (!PREP_START.test(part) || /\b(?:it|them|both)\b/i.test(part)) return null
        const verb = part.match(PREP_START)![0]
        // "Cut the chicken into chunks and the broccoli into florets"
        const shared = part.split(/\s+and\s+(?=the\s+[^,]+?\s+(?:into|in)\s)/i)
        shared.forEach((piece, i) => {
            const whole = i === 0 ? piece : `${verb} ${piece}`
            const list = whole.match(new RegExp(`^(${verb})\\s+the\\s+([a-z ,-]+)$`, 'i'))
            // "slice the peppers and onion" — but not "chop the onion and add to the pan".
            if (list && !/\b(?:into|in|off|from|with|to|add|then|until)\b/i.test(list[2])) {
                for (const thing of list[2].split(/\s*,\s*(?:and\s+)?|\s+and\s+/)) {
                    const name = thing.replace(/^the\s+/i, '').trim()
                    if (name) out.push(`${list[1]} the ${name}`)
                }
            } else out.push(whole)
        })
    }
    return out.map((t) => ({ text: capital(bare(t)), key: bare(t).toLowerCase().replace(/\s+/g, ' ') }))
}

function readOven(sentence: string): { oven: ParsedRecipe['oven']; rest: string } | null {
    const m = sentence.match(/^(?:pre-?heat|heat|turn on|set)\s+(?:the |your )?oven\b([^,.]*?)(?:,\s*|\s+and\s+(?:then\s+)?|\.|$)/i)
    if (!m) return null
    const t = m[1].match(/(\d{2,3})\s*(?:°|º|degrees)?\s*C?\s*(fan)?/i)
    const rest = bare(sentence.slice(m[0].length))
    return {
        oven: t ? { label: `${t[1]}°C${t[2] ? ' fan' : ''}`, fan: Number(t[1]) - (t[2] ? 0 : 20) } : null,
        rest: rest ? capital(rest) : '',
    }
}

function readStaple(sentence: string): Staple | null {
    const text = bare(sentence.replace(/^(?:while|as)\b[^,]*,\s*/i, '').replace(/^meanwhile,?\s*/i, ''))
    const m = text.match(STAPLE)
    // Only a pot of its own: rice cooked in the sauce belongs to its recipe.
    // Mashed, or finished off in the same breath, it's a step like any other.
    if (!m || m.index !== 0 || !/\b(?:packet|pack|drain)\b/i.test(text) || BOXES.test(text) || /\b(?:mash|adding)\b/i.test(text)) return null
    const word = m[1].toLowerCase()
    const cut = text.search(/(?:,\s*(?:and\s+|then\s+)?|\s+and\s+|\s+then\s+)drain\b/i)
    const start = cut < 0 ? text : text.slice(0, cut)
    const finish = cut < 0 ? `Drain the ${word}` : text.slice(cut).replace(/^[,\s]*(?:and\s+|then\s+)?/i, '')
    return {
        word,
        start: capital(start),
        finish: capital(finish).replace(/^Drain,\s*and\s+/, 'Drain and '),
        mins: minutesIn(start) ?? STAPLE_MINS[word],
        key: text.toLowerCase().replace(/\s+/g, ' '),
    }
}

/** How long a bit of hands-on work takes when the recipe doesn't say. */
const handsFor = (s: string) => (/^(?:stir|add|crumble|season|scatter|pour)\b/i.test(s) ? 2 : 3)

/** "Roast for 35 minutes, adding the broccoli for the last 15": in the wording, or as the next sentence. */
const LAST = /,?\s*(?:adding|add)\s+(.+?)\s+for the last (\d+)(?:\s*min(?:ute)?s?)?\b[,.]?/i

/** One stretch of cooking as two, so there's a step (and a timer) for what goes in later. */
function splitLast(step: RecipeStep, what: string, last: number): RecipeStep[] | null {
    const p = step.passive
    if (!p || p.guess || p.mins <= last) return null
    const verb = [...step.text.matchAll(/\b(?:roast|bake|simmer|boil|steam)\b/gi)].pop()?.[0].toLowerCase() ?? 'cook'
    const first = step.text.replace(/(\d+)(?:\s*(?:-|–|to)\s*\d+)?(\s*(?:minutes?|mins?))\b.*$/i, `${p.mins - last}$2.`)
    return [
        { ...step, text: first, until: undefined, passive: { ...p, mins: p.mins - last } },
        {
            kind: 'do',
            text: `Add ${what} and ${verb} for another ${last} minutes${step.until ? `, until ${bare(step.until)}` : ''}.`,
            hands: 2,
            passive: { ...p, mins: last },
            ...(step.until ? { until: step.until } : {}),
        },
    ]
}

/** "on 2 large trays", and how many boxes the recipe is written for. */
const TRAYS = /\b(on|across|in) (\d+) large,?\s*(?:deep\s+)?(?:roasting\s+)?trays(?:\s*\([^)]*\))?/i
function boxesPerTray(method: string[]): number | undefined {
    const text = method.join(' ')
    const trays = Number(text.match(TRAYS)?.[2] ?? 0)
    return trays ? Number(text.match(/\b(\d+) boxes\b/i)?.[1] ?? 7) / trays : undefined
}
/** The recipe's trays swapped for this cook's, which may be more or fewer boxes. */
export const withTrays = (text: string, trays: string) =>
    text.replace(/\ba (?:large |big )?roasting tray\b/i, trays).replace(TRAYS, (_, at: string) => `${at} ${trays}`)

export function parseMethod(method: string[]): ParsedRecipe {
    const out: ParsedRecipe = { oven: null, prep: [], steps: [], staples: [], toEat: [] }
    const perTray = boxesPerTray(method)
    if (perTray) out.perTray = perTray
    // Everything handled so far. Chopping something already in the dish ("slice
    // the roast chicken") is part of the recipe, not prep to do up front.
    const handled = new Set<string>()
    const upFront = (clauses: PrepClause[]) =>
        clauses.every((c) => {
            const thing = c.text.replace(PREP_START, '').split(/\b(?:into|in|off|from)\b/i)[0]
            return !words(thing).some((w) => w !== 'the' && w !== 'and' && handled.has(w))
        })

    for (const [at, line] of method.entries()) {
        if (/^to (?:eat|serve|reheat)\b|^(?:reheat|defrost)\b|\bafter microwaving\b/i.test(line.trim())) {
            out.toEat.push(line.trim())
            continue
        }
        let held: string[] = []
        let heldHands = 0
        const from = out.steps.length
        const flush = () => {
            if (held.length) out.steps.push({ kind: 'do', text: held.join(' '), hands: heldHands })
            held = []
            heldHands = 0
        }
        for (let s of sentences(line)) {
            const oven = readOven(s)
            if (oven) {
                out.oven ??= oven.oven
                if (!oven.rest) continue
                s = `${oven.rest}.`
            }
            // Trays that don't fit go in as a later round, which the plan spells out.
            s = s.replace(/,\s*\d+ trays then the (?:third|rest|last)\b,?/i, ',').replace(/,\s*,/g, ',').replace(/,\s*\.$/, '.')
            const last = s.match(LAST)
            const before = out.steps[out.steps.length - 1]
            if (last?.index === 0 && !held.length && out.steps.length > from) {
                const two = splitLast(before, last[1], Number(last[2]))
                if (two) {
                    out.steps.splice(-1, 1, ...two)
                    continue
                }
            }
            // "Box the rice and chicken. Spoon the sauce over.": the sauce goes over what's boxed.
            if (before?.kind === 'box' && out.steps.length > from && !held.length) {
                before.text += ` ${s}`
                continue
            }
            const staple = readStaple(s)
            if (staple) {
                out.staples.push(staple)
                continue
            }
            const prep = prepClauses(s)
            if (prep && upFront(prep)) {
                out.prep.push(...prep)
                continue
            }
            if (BOXES.test(s) && SHARE.test(s)) {
                flush()
                out.steps.push({ kind: 'box', text: s, hands: 0 })
                continue
            }
            for (const w of words(s)) handled.add(w)
            // "Simmer for 10 minutes until thick, then stir in the cheese": the cheese waits for the timer.
            const timed = s.search(/\d+\s*(?:minutes?|mins?|hours?)\b/i)
            const next = timed < 0 ? null : s.slice(timed).match(/(?:,?\s+then|,?\s+and)\s+((?:stir in|crumble in|fold in|squeeze)\b.+)$/i)
            const later = next && (minutesIn(s) ?? 0) > 5 && (OVEN.test(s) || SIMMER.test(s)) ? capital(next[1]) : ''
            if (later) s = `${bare(s.slice(0, timed + next!.index!))}.`
            const mins = minutesIn(s)
            const until = s.match(/\buntil\s+([^.]+)/i)?.[1]
            const heat: Heat | null = OVEN.test(s) ? 'oven' : SIMMER.test(s) ? 'hob' : REST.test(s) && mins ? 'rest' : null
            // A few minutes on the hob is standing over it, not walking away.
            const walkAway = heat === 'oven' || (heat !== null && (mins ?? 15) > 5)
            if (heat && walkAway) {
                const own = /^(?:roast|bake|simmer|boil|steam|leave|rest|chill)\b/i.test(s) ? (held.length ? 0 : 1) : 2
                const step: RecipeStep = {
                    kind: 'do',
                    text: [...held, s].join(' '),
                    hands: heldHands + own,
                    passive: { mins: mins ?? (heat === 'oven' ? 25 : 15), heat, ...(mins === null ? { guess: true } : {}) },
                    ...(until ? { until } : {}),
                }
                held = []
                heldHands = 0
                const half = s.match(HALFWAY)
                if (half && step.passive!.mins >= 10) {
                    const total = step.passive!.mins
                    const first = Math.floor(total / 2)
                    out.steps.push({ ...step, until: undefined, passive: { ...step.passive!, mins: first } })
                    out.steps.push({
                        kind: 'do',
                        text: 'Halfway: give it a stir, then back in.',
                        hands: 1,
                        passive: { ...step.passive!, mins: total - first },
                        ...(until ? { until } : {}),
                    })
                } else {
                    const late = last && last.index! > 0 ? splitLast({ ...step, text: step.text.replace(LAST, ',') }, last[1], Number(last[2])) : null
                    out.steps.push(...(late ?? [step]))
                }
                if (later) {
                    held = [later]
                    heldHands = handsFor(later)
                }
                continue
            }
            held.push(s)
            // "Fry for 1 minute, add the milk and simmer until it coats a spoon": the simmering takes a while too.
            const thenSimmer = mins !== null && /\bsimmer\b(?![^.]*\d+\s*min)/i.test(s)
            heldHands += (mins ?? handsFor(s)) + (thenSimmer ? 5 : 0)
        }
        flush()
        // A sauce has its own pan, so it's made while the trays are in, unless it needs what's on them.
        if (/^sauce\b/i.test(line.trim()) && !/\b(?:roast(?:ed)?|trays?|juices)\b/i.test(line))
            for (const step of out.steps.slice(from)) if (step.kind === 'do') step.aside = at
    }
    return out
}

// ─── Which ingredients a step is talking about ──────────────────────────────────

/** Words in an ingredient's name that don't identify it in a sentence. */
const VAGUE = new Set(
    (
        'raw dry dried fresh frozen light low plain mixed large small medium reduced salt free fat tin chopped cooked ' +
        'high protein pot and con slice red green black white brown smoked podded of the in with'
    ).split(' ')
)

const words = (s: string) =>
    s
        .toLowerCase()
        .split(/[^a-zà-ÿ]+/)
        .filter(Boolean)
        .map(lineKey)

function nameWords(name: string): string[] {
    const w = words(name.replace(/\([^)]*\)/g, ''))
    const telling = w.filter((x) => !VAGUE.has(x))
    return telling.length ? telling : w
}

/** The text with what isn't about adding food blanked out, keeping every position. */
const addingPart = (text: string) => text.replace(/\b(?:until|squash[a-z]*|leaving|keeping)\b(?:(?!,?\s+then\b)[^.])*/gi, (m) => ' '.repeat(m.length))

/** Words for several ingredients at once: "the veg", "the spices". */
const GROUPS: [RegExp, (name: string) => boolean][] = [
    [/\b(?:veg|vegetables|greens)\b/i, (n) => aisleOf(n) === 'Fruit and veg' && !/\b(?:garlic|ginger|lemon|lime|spinach|potato(?:es)?)\b/i.test(n)],
    [/\bspices\b/i, (n) => /\b(?:ground|powder|paprika|cumin|cinnamon|allspice|turmeric)\b/i.test(n)],
]

/** Named in the text, or one of "the veg" or "the spices" when it isn't named itself. */
export const refersTo = (text: string, ingredient: string): boolean =>
    mentions(text, ingredient) || GROUPS.some(([word, has]) => word.test(text) && has(ingredient))

export const mentions = (text: string, ingredient: string): boolean => {
    const said = new Set(words(text))
    return nameWords(ingredient).some((w) => said.has(w))
}

/**
 * The ingredients going in at this step and how much of each (1 = all of it).
 * `used` carries between a recipe's steps, so something already in the tray
 * isn't listed again, and "half the sauce… the rest of the sauce" adds up.
 */
export function ingredientsIn(
    text: string,
    ingredients: MealIngredient[],
    used: Map<string, number>,
    prepped: Set<string>
): { ingredient: MealIngredient; share: number }[] {
    const said = addingPart(text)
    const all = /\b(?:both|everything)\b/i.test(said)
    const out: { ingredient: MealIngredient; share: number }[] = []
    for (const i of ingredients) {
        const before = used.get(i.name) ?? 0
        if (before >= 1) continue
        if (!refersTo(said, i.name) && !(all && prepped.has(i.name))) continue
        const near = (lead: string) =>
            nameWords(i.name).some((w) => {
                const m = said.match(new RegExp(`${lead}\\s+(?:of\\s+)?(?:the\\s+)?([a-z\\s-]{0,40})`, 'i'))
                return !!m && words(m[1]).slice(0, 4).includes(w)
            })
        const part = near('\\bhalf') ? 1 / 2 : near('\\ba third') ? 1 / 3 : near('\\ba quarter') ? 1 / 4 : 1
        const share = Math.min(part, 1 - before)
        used.set(i.name, before + share)
        out.push({ ingredient: i, share })
    }
    return out
}

/**
 * Writes the amounts into the sentence, right after the thing they're for:
 * "Toss the chicken (1.37 kg) with the oil (17 g, about 1½ tbsp)". "Both" gets
 * the two spelled out, and a number already in the wording ("the 4 eggs") is
 * swapped for the right one.
 */
export function withAmounts(
    text: string,
    parts: { name: string; label: string; items?: number }[]
): { text: string; swapped: boolean } {
    const said = addingPart(text)
    const tokens = [...said.matchAll(/[a-zà-ÿ]+/gi)].map((m) => ({ word: lineKey(m[0]), start: m.index!, end: m.index! + m[0].length }))
    const edits: { start: number; end: number; put: string }[] = []
    const after = new Map<number, string[]>()
    const unplaced: typeof parts = []
    let swapped = false
    for (const p of parts) {
        const telling = nameWords(p.name)
        const any = new Set(words(p.name))
        let i = tokens.findIndex((t) => telling.includes(t.word))
        if (i < 0) {
            unplaced.push(p)
            continue
        }
        const start = tokens[i].start
        // On to the end of its name: "garlic and ginger paste", "soft cheese".
        for (;;) {
            if (tokens[i + 1]?.word !== 'and' && any.has(tokens[i + 1]?.word) && /^\s+$/.test(said.slice(tokens[i].end, tokens[i + 1].start))) i++
            else if (tokens[i + 1]?.word === 'and' && any.has('and') && any.has(tokens[i + 2]?.word)) i += 2
            else break
        }
        const number = said.slice(0, start).match(/(\d+(?:\.\d+)?)\s*(g|kg|ml)?\s*(?:of\s+)?((?:the|large|medium|small|fresh)\s+)*$/i)
        if (number && (number[2] || p.items)) {
            const put = number[2] ? `${p.label} ` : `${Math.round((p.items ?? 0) * 2) / 2} `
            edits.push({ start: number.index!, end: start, put })
            swapped = true
            continue
        }
        after.set(tokens[i].end, [...(after.get(tokens[i].end) ?? []), p.label])
    }
    for (const [at, labels] of after) edits.push({ start: at, end: at, put: ` (${labels.join(' + ')})` })
    // What isn't named goes after the word that covers it: "the spices", "the veg", "both".
    let rest = unplaced
    for (const [word, has] of [...GROUPS, [/\b(?:both|everything)\b/i, () => true] as (typeof GROUPS)[number]]) {
        const said1 = said.match(word)
        const these = said1 ? rest.filter((p) => has(p.name)) : []
        if (!said1 || !these.length) continue
        rest = rest.filter((p) => !these.includes(p))
        const at = said1.index! + said1[0].length
        edits.push({ start: at, end: at, put: ` (${these.map((p) => `${plainName(p.name)} ${p.label}`).join(', ')})` })
    }
    let out = text
    for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.put + out.slice(e.end)
    return { text: out, swapped }
}

/** "Chicken breast (raw)" → "chicken breast". */
export const plainName = (name: string) => {
    const n = name.replace(/\s*\([^)]*\)/g, '').trim()
    return /^[A-Z][a-z]/.test(n) ? n.charAt(0).toLowerCase() + n.slice(1) : n
}
