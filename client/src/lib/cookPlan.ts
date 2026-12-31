import { addDays, parseDateKey, WEEKDAYS_LONG } from './calendar'
import { amountLabel, handy, spoons } from './cookMeasures'
import { ingredientsIn, mentions, refersTo, parseMethod, plainName, withAmounts, withTrays, type Heat, type ParsedRecipe, type RecipeStep } from './cookRecipe'
import { basePortions } from './recipe'
import { lineKey } from './shopping'
import type { WeekMeal } from './weekFood'
import type { Meal, MealIngredient } from '../types'

/**
 * "Cook the week": what's left of a week on the planner, turned into one
 * cooking session. Same meals become one batch, the same chopping is done once
 * for every recipe, the rice is one pot, and the trays are fitted into the oven
 * around it all. One person cooks, so only one hands-on job happens at a time;
 * everything else is the oven's or the hob's. Times are estimates.
 */

// ─── What's on the plan ─────────────────────────────────────────────────────────

/**
 * `cook`: made in this session. `day`: made fresh when it's eaten.
 * `none`: nothing to make. `noRecipe`: no steps saved, so it can't be guided.
 */
export type Bucket = 'cook' | 'day' | 'none' | 'noRecipe'

export interface PlannedMeal {
    meal: Meal
    /** One per portion, in date order — a day twice over is two. */
    dates: string[]
    bucket: Bucket
}

/** The meal without its side, for labels: "Tikka chicken & cauliflower". */
export const shortName = (name: string) => name.replace(/\s+with\s+(?:\w+\s+)?(?:rice|pasta|noodles)$/i, '')

/** Where a meal goes unless you say otherwise. */
export function bucketOf(meal: Meal): Bucket {
    const method = (meal.method ?? []).filter((s) => s.trim())
    if (method.length === 0) return 'noRecipe'
    if (method.every((s) => /^(?:no (?:prep|cooking)|none|ready to eat)\b/i.test(s.trim()))) return 'none'
    const text = method.join(' ')
    const boxed = /\b(?:box(?:es)?|containers|tubs|freeze|batch(?:es)? cook)\b/i.test(text)
    return meal.batchCook || basePortions(meal) > 1 || boxed ? 'cook' : 'day'
}

/** Which of the week's meals are cooked now, made fresh, or need nothing. `moved`: the ones you've put elsewhere. */
export function sortMeals(meals: Pick<WeekMeal, 'meal' | 'dates'>[], moved: Record<string, 'cook' | 'day'> = {}): PlannedMeal[] {
    return meals.map(({ meal, dates }) => {
        const own = bucketOf(meal)
        return { meal, dates, bucket: own === 'cook' || own === 'day' ? (moved[meal._id] ?? own) : own }
    })
}

// ─── The plan ───────────────────────────────────────────────────────────────────

export type StepKind = 'gather' | 'preheat' | 'prep' | 'cook' | 'staple' | 'out' | 'wash' | 'box' | 'store'

export interface CookAmount {
    name: string
    amount: string
    /** "about 2 tbsp", "about 3 peppers". */
    handy?: string
    /** Each meal's share, when it's for more than one. */
    shares?: { meal: string; amount: string }[]
    /** A line under it: the days, or how much per pan or tray. */
    split?: string
    /** Heading it sits under (Fridge / Freezer / In each box). */
    group?: string
}

export interface CookStep {
    id: string
    kind: StepKind
    /** The meals it's for, short names. Empty for the whole session's jobs. */
    meals: string[]
    text: string
    amounts: CookAmount[]
    notes: string[]
    /** Minutes from the start of the session. */
    start: number
    hands: number
    /** What it leaves going once your part is done. */
    passive?: { mins: number; heat: Heat; label: string }
    /** The step whose oven or hob time has to finish first. */
    after?: string
    /** Minutes with nothing to do before this one. */
    free: number
    /** Done in one go with the other steps that have the same one: two trays into the oven, say. */
    together?: string
}

/** The steps as you do them: ones that go together are one, everything else is on its own. */
export function inOneGo(steps: CookStep[]): CookStep[][] {
    const out: CookStep[][] = []
    for (const s of steps) {
        const was = out[out.length - 1]
        if (s.together && was?.[0].together === s.together) was.push(s)
        else out.push([s])
    }
    return out
}

/** Each step's number on screen. Getting everything out comes before step 1; ones done together share theirs. */
export function stepNumbers(steps: CookStep[]): Map<string, number> {
    return new Map(inOneGo(steps.filter((s) => s.kind !== 'gather')).flatMap((go, n) => go.map((s) => [s.id, n + 1] as const)))
}

export interface CookPlan {
    steps: CookStep[]
    total: number
    hands: number
    boxes: number
    kit: string[]
    /** How many of each it takes to never wash one mid-cook, given the kit it was planned for. */
    needs: KitCount
    /** Minutes spent washing up. */
    washing: number
}

/** What there's only so many of. */
export type KitItem = 'largeTray' | 'smallTray' | 'largePan' | 'smallPan'
export type KitCount = Record<KitItem, number>
export const KIT_ITEMS: KitItem[] = ['largeTray', 'smallTray', 'largePan', 'smallPan']
export const KIT_NAMES: Record<KitItem, string> = {
    largeTray: 'large roasting tray',
    smallTray: 'small roasting tray',
    largePan: 'large pan',
    smallPan: 'small pan',
}

export interface CookOptions {
    cookDay: string
    /** Large trays the oven takes at once. */
    shelves: number
    /** How many of each you own. Anything left out is taken as plenty. */
    own?: Partial<KitCount>
}

/** A large roasting tray holds about this many portions (his 7-box recipes use one). */
const PER_TRAY = 7
/** Up to this many fit a small tray, two to a shelf. */
const SMALL_TRAY = 3
const PREHEAT = 15
/** Grams per large pan: dry, or raw for potatoes. */
const PER_PAN = 750
const POTATOES_PER_PAN = 2000
/** Litres of water per kg of dry rice, boiled and drained. */
const WATER = 4
/** Cooked weight from raw or dry. */
const COOKED_RICE = 2.7
const COOKED_MEAT = 0.72
const RAW_MEAT = /\b(?:chicken|turkey|beef|pork|lamb|mince|steak|sausages?|bacon|fish|salmon|cod|prawns?)\b/i

/** "Mon 28" */
export function dayLabel(date: string): string {
    const { year, month, day } = parseDateKey(date)
    return `${WEEKDAYS_LONG[new Date(year, month, day).getDay()].slice(0, 3)} ${day}`
}

/** "Mon 28, Tue 29 ×2" */
export const daysLabel = (dates: string[]) =>
    [...new Set(dates)]
        .map((d) => {
            const n = dates.filter((x) => x === d).length
            return n > 1 ? `${dayLabel(d)} ×${n}` : dayLabel(d)
        })
        .join(', ')

/** A name and its amount added up across recipes. */
function tally(rows: { name: string; grams: number; items: number; meal: string }[]): CookAmount[] {
    const lines = new Map<string, { name: string; grams: number; items: number; by: Map<string, { grams: number; items: number }> }>()
    for (const r of rows) {
        const key = lineKey(r.name)
        let l = lines.get(key)
        if (!l) lines.set(key, (l = { name: r.name, grams: 0, items: 0, by: new Map() }))
        l.grams += r.grams
        l.items += r.items
        const b = l.by.get(r.meal) ?? { grams: 0, items: 0 }
        l.by.set(r.meal, { grams: b.grams + r.grams, items: b.items + r.items })
    }
    return [...lines.values()].map((l) => ({
        name: l.name,
        amount: amountLabel(l.grams, l.items),
        ...(handy(l.name, l.grams) ? { handy: handy(l.name, l.grams)! } : {}),
        ...(l.by.size > 1 ? { shares: [...l.by].map(([meal, a]) => ({ meal, amount: amountLabel(a.grams, a.items) })) } : {}),
    }))
}

/** Rows added up, as the amounts to write into a sentence. */
function inWords(rows: { name: string; grams: number; items: number }[]) {
    const sum = new Map<string, { name: string; grams: number; items: number }>()
    for (const r of rows) {
        const was = sum.get(lineKey(r.name))
        sum.set(lineKey(r.name), { name: r.name, grams: (was?.grams ?? 0) + r.grams, items: (was?.items ?? 0) + r.items })
    }
    return [...sum.values()].map((r) => {
        const about = spoons(r.name, r.grams)
        return { name: r.name, items: r.items, label: [amountLabel(r.grams, r.items), about].filter(Boolean).join(', ') }
    })
}

// ─── Scheduling ─────────────────────────────────────────────────────────────────

interface Load {
    /** Half-shelves it takes up. */
    units: number
    trays: number
    fan: number | null
    lastOven: string
}

/** Some trays or pans in use, from the job that takes them until they're empty. */
interface Claim {
    item: KitItem
    n: number
    /** What's in it. */
    holds: string
    /** The job after which it's only holding finished food, so it could be tipped out. */
    cookedBy?: string
}

/** Washing and drying trays or pans, in minutes. A guess. */
const washMins = (n: number) => 2 + n * 2

/** Cooking that needs a pan of its own. */
const IN_A_PAN = /\b(?:pans?|saucepans?|fry|simmer|boil|wilt|saut[eé]|soften)\b/i

interface Job extends Omit<CookStep, 'start' | 'free' | 'after' | 'together'> {
    /** Finished, including any oven or hob time, before this can start. */
    needs: string[]
    /** Only their hands-on part has to be over: a sauce, once the tray's in. */
    once?: string[]
    /** Lower goes first when several could. */
    rank: number
    load?: Load
    /** Its oven or hob time ends with something that has to be done there and then. */
    watched?: boolean
    /** Trays or pans it can't start without. */
    takes?: Claim
    /** Ones that are empty, and dirty, once it's done. */
    frees?: Claim[]
    /** Jobs with the same one are doubled up when they're ready at the same time. */
    pairs?: 'in' | 'back' | 'out'
}

interface Placed {
    start: number
    handsEnd: number
    end: number
}

/** Something to do next. Washing up says what it empties and cleans. */
interface Option {
    job: Job
    rank: number
    wash?: { item: KitItem; n: number; tip: Claim[] }
}

/**
 * One pass: always the most pressing job that won't make a tray wait. When a
 * job is only waiting for a tray or pan, a dirty one is washed for it, tipped
 * out into a bowl first if there's finished food in it. Whatever else is dirty
 * gets washed in the waits, and the last of it while the boxes cool.
 *
 * The same oven job for several trays is doubled up: they go in, get stirred and
 * come out together, so one timer does for all that take as long.
 */
function place(jobs: Job[], shelves: number, notBefore: Map<string, number>, own: KitCount): { at: Map<string, Placed>; washes: Job[]; together: Map<string, string> } {
    const done = new Map<string, Placed>()
    const left = new Set(jobs)
    const holding = new Set<Load>()
    const washes: Job[] = []
    const together = new Map<string, string>()
    const clean = { ...own }
    const dirty: KitCount = { largeTray: 0, smallTray: 0, largePan: 0, smallPan: 0 }
    const inUse = new Set<Claim>()
    const freeAt = (l: Load) => done.get(l.lastOven)?.end ?? Infinity
    const doneNeeding = (id: string) => ![...left].some((j) => j.needs.includes(id))
    let t = 0

    const hasKit = (j: Job) => !j.takes || clean[j.takes.item] >= j.takes.n
    /** Everything but the trays and pans is there. */
    const canStart = (j: Job) => {
        if ((notBefore.get(j.id) ?? 0) > t) return false
        if (!j.needs.every((n) => (done.get(n)?.end ?? Infinity) <= t)) return false
        if (!(j.once ?? []).every((n) => (done.get(n)?.handsEnd ?? Infinity) <= t)) return false
        if (!j.load || holding.has(j.load)) return true
        const at = t + j.hands
        const inOven = [...holding].filter((l) => freeAt(l) > at)
        if (inOven.length === 0) return true
        const sameHeat = inOven.every((l) => l.fan === null || j.load!.fan === null || l.fan === j.load!.fan)
        return sameHeat && inOven.reduce((n, l) => n + l.units, 0) + j.load.units <= shelves * 2
    }
    /** How to get `j` the trays or pans it's short of, if there's a way yet. */
    const washFor = (j: Job, able: Job[], tipping: boolean): Option | null => {
        const { item, n: wanted } = j.takes!
        const n = wanted - clean[item]
        const tip: Claim[] = []
        let found = dirty[item]
        for (const c of tipping ? inUse : []) {
            if (found >= n) break
            if (c.item !== item || !c.cookedBy || (done.get(c.cookedBy)?.end ?? Infinity) > t) continue
            // If it can go straight into its boxes, that empties it without a bowl.
            const box = able.find((b) => b.frees?.includes(c))
            if (box) return { job: box, rank: j.rank }
            tip.push(c)
            found += c.n
        }
        if (found < n) return null
        const what = n > 1 ? `${n} ${KIT_NAMES[item]}s` : `a ${KIT_NAMES[item]}`
        const job: Job = {
            id: `wash-${washes.length}`,
            kind: 'wash',
            meals: j.meals,
            text: `${tip.map((c) => `Tip the ${c.holds} into a bowl and cover it. `).join('')}Wash and dry ${what}, ready for the ${j.takes!.holds}.`,
            amounts: [],
            notes: tip.length ? ['Once it’s cooled, it goes in the fridge if you won’t be boxing it within the hour.'] : [],
            hands: washMins(n) + tip.length,
            needs: [],
            rank: j.rank,
        }
        return { job, rank: j.rank, wash: { item, n, tip } }
    }

    /** Washes these for good, or for whatever needs them later. */
    const tidy = (items: KitCount, hands: number, text: string) => {
        const job: Job = { id: `tidy-${washes.length}`, kind: 'wash', meals: [], text, amounts: [], notes: [], hands, needs: [], rank: 0 }
        done.set(job.id, { start: t, handsEnd: t + hands, end: t + hands })
        washes.push(job)
        for (const i of KIT_ITEMS) {
            dirty[i] -= items[i]
            clean[i] += items[i]
        }
        t += hands
    }
    const named = (items: KitCount, one: 'a' | 'the') => KIT_ITEMS.filter((i) => items[i] > 0).map((i) => (items[i] > 1 ? `${items[i]} ${KIT_NAMES[i]}s` : `${one} ${KIT_NAMES[i]}`))
    const count = (items: KitCount) => KIT_ITEMS.reduce((n, i) => n + items[i], 0)
    let cleared = false
    /** Does a job now: your part of it, then whatever it leaves going. */
    const put = (job: Job, hands = job.hands) => {
        const handsEnd = t + hands
        done.set(job.id, { start: t, handsEnd, end: handsEnd + (job.passive?.mins ?? 0) })
        t = handsEnd
        left.delete(job)
        if (job.load) holding.add(job.load)
        if (job.takes) {
            clean[job.takes.item] -= job.takes.n
            inUse.add(job.takes)
        }
        for (const c of job.frees ?? []) if (inUse.delete(c)) dirty[c.item] += c.n
    }

    while (left.size > 0) {
        // Only putting the boxes away is left, and they have to cool first.
        if (!cleared && [...left].every((j) => j.kind === 'store')) {
            cleared = true
            tidy({ ...dirty }, 5 + count(dirty) * 2, `While the boxes cool, wash up what’s left: ${[...named(dirty, 'the'), 'the bowls and utensils'].join(', ')}. Then wipe down.`)
            continue
        }
        const able = [...left].filter(canStart)
        const options = able
            .map((job): Option | null => (hasKit(job) ? { job, rank: job.rank } : washFor(job, able, true)))
            .filter((o) => o !== null)
            .sort((a, b) => a.rank - b.rank)
        // The next thing that comes out whether you're ready or not.
        const due = Math.min(
            Infinity,
            ...jobs.filter((j) => j.watched && !left.has(j) && done.get(j.id)!.end > t && !doneNeeding(j.id)).map((j) => done.get(j.id)!.end)
        )
        const fits = (o: Option) => t + o.job.hands <= due + 1
        const next =
            options.find(fits) ??
            // Nothing to do, so get ahead on the washing up something later is waiting for.
            [...left]
                .filter((j) => !hasKit(j))
                .sort((a, b) => a.rank - b.rank)
                .map((j) => washFor(j, able, false))
                .find((o) => o !== null && fits(o))
        if (next) {
            const { job, wash } = next
            if (wash) {
                done.set(job.id, { start: t, handsEnd: t + job.hands, end: t + job.hands })
                t += job.hands
                washes.push(job)
                for (const c of wash.tip) {
                    inUse.delete(c)
                    dirty[c.item] += c.n
                }
                dirty[wash.item] -= wash.n
                clean[wash.item] += wash.n
                continue
            }
            put(job)
            if (!job.pairs) continue
            const group = [job]
            for (;;) {
                const mate = [...left]
                    .filter((j) => j.pairs === job.pairs && canStart(j) && hasKit(j) && t + j.hands <= due + 1)
                    .sort((a, b) => a.rank - b.rank)[0]
                if (!mate) break
                // The oven's open and the spoon's out already, so the second takes a bit less.
                put(mate, Math.max(1, mate.hands - 1))
                group.push(mate)
            }
            if (group.length === 1) continue
            // They go in the oven together, once the last one's ready.
            for (const j of group) {
                together.set(j.id, job.id)
                done.get(j.id)!.end = t + (j.passive?.mins ?? 0)
            }
            continue
        }
        const later = [...[...done.values()].map((p) => p.end), ...[...left].map((j) => notBefore.get(j.id) ?? 0)].filter((x) => x > t)
        if (later.length === 0) {
            // Nothing left to wait for: take the next in order rather than stall.
            const stuck = [...left].sort((a, b) => a.rank - b.rank)[0]
            for (const n of stuck.needs) if (!done.has(n)) stuck.needs = stuck.needs.filter((x) => x !== n)
            stuck.once = undefined
            notBefore.delete(stuck.id)
            if (stuck.load) holding.clear()
            if (stuck.takes) clean[stuck.takes.item] = Math.max(clean[stuck.takes.item], stuck.takes.n)
            continue
        }
        // A wait: wash as much of what's dirty as it has room for.
        const until = Math.min(...later)
        const wash: KitCount = { largeTray: 0, smallTray: 0, largePan: 0, smallPan: 0 }
        for (const i of KIT_ITEMS) while (wash[i] < dirty[i] && t + washMins(count(wash) + 1) <= until) wash[i]++
        if (count(wash) > 0) {
            tidy(wash, washMins(count(wash)), `While you wait, wash up ${named(wash, 'a').join(' and ')}.`)
            continue
        }
        t = until
    }
    return { at: done, washes, together }
}

// ─── Building ───────────────────────────────────────────────────────────────────

interface Dish {
    name: string
    meal: Meal
    portions: number
    dates: string[]
    recipe: ParsedRecipe
    /** For all the portions. */
    ingredients: MealIngredient[]
}

const prepMins = (grams: number, meat: boolean) =>
    Math.max(2, Math.round(meat ? 2 + (grams / 1000) * 5 : 1 + (grams / 1000) * 7))

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function buildCookPlan(planned: PlannedMeal[], { cookDay, shelves, own: owned = {} }: CookOptions): CookPlan | null {
    // It takes at least one large tray and one large pan; a small one can be stood in for.
    const own: KitCount = {
        largeTray: Math.max(1, owned.largeTray ?? Infinity),
        smallTray: owned.smallTray ?? Infinity,
        largePan: Math.max(1, owned.largePan ?? Infinity),
        smallPan: owned.smallPan ?? Infinity,
    }
    const smallPan: KitItem = own.smallPan > 0 ? 'smallPan' : 'largePan'
    /** Trays of one dish that go in together. */
    const together = Math.min(shelves, own.largeTray)
    const dishes: Dish[] = planned
        .filter((p) => p.bucket === 'cook')
        .map((p) => {
            const factor = p.dates.length / basePortions(p.meal)
            return {
                name: shortName(p.meal.name),
                meal: p.meal,
                portions: p.dates.length,
                dates: p.dates,
                recipe: parseMethod(p.meal.method ?? []),
                ingredients: p.meal.ingredients.map((i) => ({
                    ...i,
                    grams: i.grams * factor,
                    ...(i.items ? { items: i.items * factor } : {}),
                })),
            }
        })
    if (dishes.length === 0) return null

    // Longest in the oven first, dishes at the same heat kept together.
    const ovenMins = (d: Dish) => d.recipe.steps.reduce((n, s) => n + (s.passive?.heat === 'oven' ? s.passive.mins : 0), 0)
    dishes.sort((a, b) => (b.recipe.oven?.fan ?? 0) - (a.recipe.oven?.fan ?? 0) || ovenMins(b) - ovenMins(a) || b.portions - a.portions)

    const jobs: Job[] = []
    const boxes = dishes.reduce((n, d) => n + d.portions, 0)
    const row = (d: Dish, i: MealIngredient, share = 1) => ({ name: i.name, grams: i.grams * share, items: (i.items ?? 0) * share, meal: d.name })

    // ── Get everything out ──
    const everything = tally(dishes.flatMap((d) => d.ingredients.map((i) => row(d, i))))
    const allergy = new Map<string, string[]>()
    for (const d of dishes)
        for (const s of (d.meal.notes ?? '').match(/[^.]*allerg[^.]*\./gi) ?? []) {
            const note = s.trim()
            allergy.set(note, [...(allergy.get(note) ?? []), d.name])
        }
    jobs.push({
        id: 'gather',
        kind: 'gather',
        meals: [],
        text: 'Get everything out.',
        amounts: everything,
        notes: [...allergy].map(([note, names]) => `${names.join(', ')}: ${note}`),
        hands: Math.min(15, 4 + Math.ceil(everything.length / 2)),
        needs: [],
        rank: 0,
    })

    // ── Chopping, once for every recipe that needs it: veg first, raw meat last ──
    const prep = new Map<string, { text: string; rows: ReturnType<typeof row>[]; dishes: Dish[]; meat: boolean }>()
    for (const d of dishes)
        for (const c of d.recipe.prep) {
            let p = prep.get(c.key)
            if (!p) prep.set(c.key, (p = { text: c.text, rows: [], dishes: [], meat: RAW_MEAT.test(c.text) }))
            if (p.dishes.includes(d)) continue
            p.dishes.push(d)
            p.rows.push(...d.ingredients.filter((i) => refersTo(c.text, i.name)).map((i) => row(d, i)))
        }
    const prepIds = new Map<Dish, string[]>()
    const chopping = [...prep.values()].sort((a, b) => Number(a.meat) - Number(b.meat))
    chopping.forEach((p, n) => {
        const id = `prep-${n}`
        jobs.push({
            id,
            kind: 'prep',
            meals: p.dishes.map((d) => d.name),
            text: `${withAmounts(p.text, inWords(p.rows)).text}.`,
            amounts: tally(p.rows),
            notes: p.meat
                ? [
                      ...(p.dishes.length > 1 ? [`Weigh it into ${p.dishes.length} bowls as you go, one for each meal, using the amounts in the list.`] : []),
                      'Raw meat goes last.',
                  ]
                : p.dishes.length > 1
                  ? ['Keep each meal’s share in its own bowl.']
                  : [],
            hands: prepMins(p.rows.reduce((g, r) => g + r.grams, 0), p.meat),
            needs: ['gather'],
            rank: (p.meat ? 260 : 200) + n,
        })
        for (const d of p.dishes) prepIds.set(d, [...(prepIds.get(d) ?? []), id])
    })

    if (chopping.length)
        jobs.push({
            id: 'wash-board',
            kind: 'wash',
            meals: [],
            text: chopping.some((p) => p.meat) ? 'Wash the board, the knife and your hands in hot soapy water. They’ve had raw meat on them.' : 'Wash the board and knife.',
            amounts: [],
            notes: [],
            hands: 3,
            needs: chopping.map((_, n) => `prep-${n}`),
            // Straight after the chopping, before anything else gets touched.
            rank: 2,
        })

    // ── Rice and the like: one pot for every recipe that asks for the same ──
    const pots = new Map<string, { dishes: Dish[]; staple: ParsedRecipe['staples'][number]; item: MealIngredient | undefined }>()
    for (const d of dishes)
        for (const staple of d.recipe.staples) {
            const item = d.ingredients.find((i) => mentions(staple.word, i.name))
            const key = `${staple.key}|${item ? lineKey(item.name) : ''}`
            const pot = pots.get(key)
            if (!pot) pots.set(key, { dishes: [d], staple, item })
            else if (!pot.dishes.includes(d)) pot.dishes.push(d)
        }
    const potIds = new Map<Dish, string[]>()
    const kit: string[] = []
    /** For each pot, a lot at a time when there aren't the pans for it all: start, then drain. */
    const potLots = new Map<number, { start: string; drain: string }[]>()
    const cookedRice = new Map<Dish, number>()
    ;[...pots.values()].forEach((pot, n) => {
        const rows = pot.dishes.flatMap((d) => {
            const i = d.ingredients.find((x) => pot.item && lineKey(x.name) === lineKey(pot.item.name))
            return i ? [{ ...row(d, i), dish: d }] : []
        })
        const grams = rows.reduce((g, r) => g + r.grams, 0)
        const pans = Math.max(1, Math.ceil(grams / (pot.staple.word === 'potatoes' ? POTATOES_PER_PAN : PER_PAN) - 0.05))
        const names = pot.dishes.map((d) => d.name)
        const rice = pot.staple.word === 'rice'
        // White rice only: brown takes over twice as long, so that's left to the packet.
        const white = rice && !!pot.item && !/\b(?:brown|wild|red|black)\b/i.test(pot.item.name)
        const litres = (g: number) => `${Math.max(0.5, Math.ceil((g / 1000) * WATER * 2 - 0.1) / 2)} litres`
        // "Boil the halved potatoes": someone has to halve them first, along with the other chopping.
        const cut = pot.staple.start.match(/\b(halved|cubed|diced|sliced|quartered)\b/i)?.[1].toLowerCase()
        if (cut && rows.length) {
            const verb = capital(cut.replace(/^halved$/, 'halve').replace(/^(cube|dice|slice)d$/, '$1').replace(/ed$/, ''))
            jobs.push({
                id: `pot-${n}-cut`,
                kind: 'prep',
                meals: names,
                text: `${withAmounts(`${verb} the ${pot.staple.word}`, inWords(rows)).text}.`,
                amounts: tally(rows),
                notes: [],
                hands: prepMins(grams / 2, false),
                needs: ['gather'],
                rank: 190 + n,
            })
        }
        const atOnce = Math.min(pans, own.largePan)
        const lots = Math.ceil(pans / atOnce)
        const drains: string[] = []
        for (let lot = 0; lot < lots; lot++) {
            const lotPans = Math.min(atOnce, pans - lot * atOnce)
            const part = lotPans / pans
            const lotRows = rows.map((r) => ({ ...r, grams: r.grams * part, items: r.items * part }))
            const lotGrams = grams * part
            const id = lots > 1 ? `pot-${n}-lot-${lot}` : `pot-${n}`
            const claim: Claim = { item: 'largePan', n: lotPans, holds: pot.staple.word }
            const eachPan = lotPans > 1 ? ` in each of ${lotPans} pans` : ''
            jobs.push({
                id,
                kind: 'staple',
                meals: names,
                text: `${
                    withAmounts(
                        pot.staple.start,
                        inWords(lotRows).map((r) => (lotPans > 1 ? { ...r, label: `${r.label}, ${amountLabel(lotGrams / lotPans)}${eachPan}` } : r))
                    ).text
                }.`,
                amounts: [
                    ...tally(lotRows).map(({ name, amount }) => ({ name, amount, ...(lotPans > 1 ? { split: `${amountLabel(lotGrams / lotPans)}${eachPan}` } : {}) })),
                    ...(rice && lotGrams > 0
                        ? [
                              {
                                  name: 'Boiling water',
                                  amount: `about ${litres(lotGrams / lotPans)}${lotPans > 1 ? ' a pan' : ''}`,
                                  split: 'It gets drained, so it doesn’t need to be exact. Leave room at the top.',
                              },
                          ]
                        : []),
                ],
                notes: [
                    ...(lots > 1 ? [`Lot ${lot + 1} of ${lots}. It won’t all fit in the pans you have.`] : pot.dishes.length > 1 ? [`This is all the ${pot.staple.word} for ${plural(pot.dishes.length, 'meal')}, cooked as one lot.`] : []),
                    ...(white ? ['Once it’s boiling, about 10 to 12 minutes. If your packet says different, go with the packet.'] : []),
                ],
                hands: 3 + lotPans,
                passive: { mins: pot.staple.mins, heat: 'hob', label: capital(pot.staple.word) },
                needs: ['gather', ...(cut && rows.length ? [`pot-${n}-cut`] : []), ...drains.slice(-1)],
                takes: claim,
                rank: 40 + n,
                watched: true,
            })
            jobs.push({
                id: `${id}-drain`,
                frees: [claim],
                kind: 'staple',
                meals: names,
                text: `${capital(pot.staple.word)} ${/(?:oe|dle)s$/.test(pot.staple.word) ? 'are' : 'is'} done. ${pot.staple.finish}.`,
                amounts: [],
                notes: rice
                    ? [
                          ...(lotGrams > 0 ? [`You’ll have about ${amountLabel(Math.round((lotGrams * COOKED_RICE) / 50) * 50)} cooked. The boxing steps say how much goes in each box.`] : []),
                          lots > 1 && lot < lots - 1 ? 'Cool it quickly, then keep it in the fridge until you box up.' : 'Get it cooled and boxed within an hour.',
                      ]
                    : [],
                hands: 3 + lotPans,
                needs: [id],
                rank: 10 + n,
            })
            drains.push(`${id}-drain`)
            potLots.set(n, [...(potLots.get(n) ?? []), { start: id, drain: `${id}-drain` }])
        }
        if (rice) for (const r of rows) cookedRice.set(r.dish, (r.grams / r.dish.portions) * COOKED_RICE)
        for (const d of pot.dishes) potIds.set(d, [...(potIds.get(d) ?? []), ...drains])
    })

    // ── Each dish, split into rounds when it won't fit the oven in one ──
    const lastCook = new Map<Dish, string[]>()
    const asides = new Map<Dish, string[]>()
    const firstOven: string[] = []
    dishes.forEach((d, dn) => {
        const usesOven = ovenMins(d) > 0
        /** Everything it cooks in, empty once it's boxed. */
        const claims: Claim[] = []
        const claim = (item: KitItem, n: number, holds: string) => {
            const c: Claim = { item, n, holds }
            claims.push(c)
            return c
        }
        const perTrayful = d.recipe.perTray ?? PER_TRAY
        const perRound = usesOven ? Math.max(1, Math.round(together * perTrayful)) : Infinity
        const rounds = Math.ceil(d.portions / perRound) || 1
        const prepped = new Set(d.ingredients.filter((i) => d.recipe.prep.some((c) => refersTo(c.text, i.name))).map((i) => i.name))
        const base = basePortions(d.meal)
        // Boiled in a pot of its own, so "a splash of the potato water" isn't more potatoes.
        const here = d.ingredients.filter((i) => !d.recipe.staples.some((x) => mentions(x.word, i.name)))
        for (let r = 0; r < rounds; r++) {
            const portions = Math.floor(d.portions / rounds) + (r < d.portions % rounds ? 1 : 0)
            const share = portions / d.portions
            // Split up for want of large trays, it still goes in the large ones there are.
            const small = portions <= SMALL_TRAY && own.smallTray > 0 && (together === shelves || d.portions <= SMALL_TRAY)
            const load: Load | undefined = usesOven
                ? {
                      units: small ? 1 : Math.min(together, Math.ceil(portions / perTrayful)) * 2,
                      trays: small ? 1 : Math.min(together, Math.ceil(portions / perTrayful)),
                      fan: d.recipe.oven?.fan ?? null,
                      lastOven: '',
                  }
                : undefined
            const roundLabel = rounds > 1 ? `${d.name} (${r + 1} of ${rounds})` : d.name
            const used = new Map<string, number>()
            const ready = [...(prepIds.get(d) ?? []), 'gather']
            let before = ready
            // In the recipe's order, so "the rest of the paste" is worked out right. A
            // sauce is made once, for every round, so it waits for the last one.
            const doing = d.recipe.steps.filter((s) => s.kind === 'do' && (s.aside === undefined || r === rounds - 1))
            const boxing = d.recipe.steps.find((s) => s.kind === 'box')?.text ?? ''
            const firstJob = jobs.length
            // What the main dish has got to, kept while a sauce is written out.
            let main = before
            let trayIn: string | undefined
            // What the main dish is in: its trays from when they're filled, or a pan.
            let vessel: Claim | undefined
            let sauce: Claim | undefined
            const inPan = (s: RecipeStep) => s.passive?.heat === 'hob' || IN_A_PAN.test(s.text)
            const filled = doing.findIndex((s) => s.aside === undefined && (s.passive?.heat === 'oven' || /\btrays?\b|\btoss\b/i.test(s.text)))
            const follows = (s: RecipeStep, n: number) => doing.slice(n + 1).find((x) => x.aside === s.aside)
            doing.forEach((s, n) => {
                const id = `dish-${dn}-${r}-${n}`
                const aside = s.aside !== undefined
                const startsAside = aside && doing[n - 1]?.aside !== s.aside
                if (startsAside) {
                    main = before
                    before = ready
                }
                const label = aside ? d.name : roundLabel
                const makes = aside ? 1 : share
                const inOven = s.passive?.heat === 'oven'
                const isFirstOven = inOven && !!load && !load.lastOven
                if (isFirstOven) firstOven.push(id)
                // Wilted, soaked or browned in an earlier step and now going back in.
                const already = here.filter((i) => (used.get(i.name) ?? 0) >= 1)
                const rows = ingredientsIn(s.text, here, used, prepped).map((x) => row(d, x.ingredient, x.share * makes))
                const again = already.filter((i) => mentions(s.text.replace(/\b(?:until|squash[a-z]*)\b[^.]*/gi, ''), i.name))
                const perTray = load && load.trays > 1
                const tray = small ? 'a small roasting tray' : perTray ? `${load.trays} large roasting trays` : 'a large roasting tray'
                const told = withAmounts(withTrays(s.text, tray), [
                    ...inWords(rows),
                    ...again.map((i) => ({ name: i.name, label: 'from earlier' })),
                ])
                const amounts = tally(rows).map((a, i) => ({
                    ...a,
                    // It's chopped by now, so "about 3 peppers" is no help; spoons still are.
                    handy: spoons(a.name, rows[i].grams) ?? undefined,
                    ...(perTray && !aside ? { split: `${amountLabel(rows[i].grams / load.trays, rows[i].items / load.trays)} on each tray` } : {}),
                }))
                const written = (aside ? d.portions : portions) !== base && !told.swapped && /\b\d+(?:\.\d+)?\s*(?:g|kg|ml|l|tbsp|tsp|eggs?)\b/i.test(s.text)
                let takes: Claim | undefined
                // A pan just for this, like wilting spinach before the tray's filled.
                let passing: Claim | undefined
                if (startsAside) {
                    sauce = undefined
                    if (doing.slice(n).some((x) => x.aside === s.aside && inPan(x))) takes = sauce = claim(smallPan, 1, `sauce for the ${d.name}`)
                } else if (!aside && load && n === filled) takes = vessel = claim(small ? 'smallTray' : 'largeTray', load.trays, roundLabel)
                else if (!aside && load && !inOven && !/\btrays?\b/i.test(s.text) && inPan(s))
                    takes = passing = claim(/\blarge\b/i.test(s.text) ? 'largePan' : smallPan, 1, roundLabel)
                else if (!aside && !load && !vessel && inPan(s)) takes = vessel = claim(d.portions > SMALL_TRAY ? 'largePan' : smallPan, 1, roundLabel)
                const comesOff = !!s.passive && s.passive.heat !== 'rest' && !follows(s, n)?.passive
                jobs.push({
                    id,
                    kind: 'cook',
                    meals: [label],
                    text: told.text,
                    amounts,
                    notes: [
                        ...(isFirstOven && load!.trays > 1 ? ['Put the same on each tray. The amounts per tray are in the list.'] : []),
                        ...(isFirstOven && small ? ['It can share a shelf with another small tray.'] : []),
                        ...(s.passive?.guess ? ['The recipe gives no time here, so this one is a guess.'] : []),
                        ...(written ? [`Amounts in the wording are for ${plural(base, 'portion')}. Go by the list.`] : []),
                    ],
                    hands: Math.ceil(s.hands * (1 + Math.max(0, (aside ? d.portions : portions) - PER_TRAY) / (PER_TRAY * 2))),
                    ...(s.passive ? { passive: { mins: s.passive.mins, heat: s.passive.heat, label } } : {}),
                    needs: isFirstOven && d.recipe.oven ? [...before, 'preheat'] : before,
                    // Something already on the go comes before starting anything new.
                    ...(startsAside && trayIn ? { once: [trayIn] } : {}),
                    rank: aside ? 30 + dn : n > 0 ? 20 + dn : 400 + dn * 10 + r,
                    ...(load && inOven ? { load, pairs: isFirstOven ? ('in' as const) : ('back' as const) } : {}),
                    watched: !!s.passive,
                    ...(takes ? { takes } : {}),
                    ...(passing && !comesOff ? { frees: [passing] } : {}),
                })
                if (load && inOven) load.lastOven = id
                if (inOven && !aside) trayIn ??= id
                before = [id]
                // Coming off the heat for good is a job of its own, with the check that it's done.
                if (comesOff) {
                    const out = `${id}-out`
                    jobs.push({
                        id: out,
                        kind: 'out',
                        meals: [label],
                        text: inOven ? 'Take it out of the oven.' : 'Take it off the heat.',
                        ...(inOven ? { pairs: 'out' as const } : {}),
                        amounts: [],
                        ...(passing ? { frees: [passing] } : {}),
                        notes: s.until ? [`Check first: ${s.until}. If not, give it a few more minutes.`] : [],
                        hands: 1,
                        needs: [id],
                        rank: 5 + dn,
                    })
                    before = [out]
                }
                if (aside && doing[n + 1]?.aside !== s.aside) {
                    if (sauce) sauce.cookedBy = before[0]
                    asides.set(d, [...(asides.get(d) ?? []), ...before])
                    before = main
                }
            })
            // Never leave something weighed out with nowhere to go.
            const forgotten = d.ingredients.filter(
                (i) =>
                    (used.get(i.name) ?? 0) < 1 &&
                    // Going in the sauce, which is made with the last round.
                    !(r < rounds - 1 && d.recipe.steps.some((x) => x.aside !== undefined && mentions(x.text, i.name))) &&
                    !mentions(boxing, i.name) &&
                    !d.recipe.toEat.some((x) => mentions(x, i.name)) &&
                    !d.recipe.staples.some((x) => mentions(x.word, i.name)) &&
                    !(prepped.has(i.name) && used.size === 0)
            )
            if (forgotten.length && jobs[firstJob])
                jobs[firstJob].notes.push(
                    `Your recipe doesn’t say when to add: ${forgotten
                        .map((i) => `${plainName(i.name)} ${amountLabel(i.grams * share * (1 - (used.get(i.name) ?? 0)), (i.items ?? 0) * share)}`)
                        .join(', ')}.`
                )
            if (vessel) vessel.cookedBy = before[0]
            lastCook.set(d, [...(lastCook.get(d) ?? []), ...before])
        }

        // ── Into boxes ──
        const written = d.recipe.steps.find((s) => s.kind === 'box')?.text
        const rice = cookedRice.get(d)
        // Kept back for the end, like the feta crumbled over the top.
        const topping = written?.match(/\b(?:crumble|scatter|top|sprinkle)\b.*$/i)?.[0]
        const toppings = topping ? d.ingredients.filter((i) => mentions(topping, i.name)) : []
        const meat = d.ingredients.find((i) => RAW_MEAT.test(i.name) && i.grams > 0 && !/\bcooked\b/i.test(i.name))
        const near = (g: number) => `about ${Math.round(g / 5) * 5} g`
        const saved = (d.meal.box ?? []).filter((p) => p.grams > 0)
        const each: CookAmount[] = saved.length
            ? saved.map((p) => ({ name: p.name, amount: p.approx ? near(p.grams) : amountLabel(p.grams), group: 'In each box' }))
            : [
                  ...(rice ? [{ name: 'Cooked rice', amount: near(rice), group: 'In each box' }] : []),
                  ...(meat ? [{ name: `Cooked ${plainName(meat.name).replace(/\s+breasts?$/, '')}`, amount: near((meat.grams / d.portions) * COOKED_MEAT), group: 'In each box' }] : []),
                  ...toppings.map((i) => ({ name: i.name, amount: amountLabel(i.grams / d.portions, (i.items ?? 0) / d.portions), group: 'In each box' })),
                  ...(d.portions > 1 ? [{ name: 'Everything else', amount: `1/${d.portions} of the tray`, group: 'In each box' }] : []),
              ]
        const wording = written
            ? written.replace(/\b\d+\s+(box(?:es)?|containers?|tubs?)\b/i, () => plural(d.portions, 'box', 'boxes'))
            : `Divide between ${plural(d.portions, 'box', 'boxes')}.`
        const told = topping ? wording.replace(topping, withAmounts(topping, inWords(toppings.map((i) => row(d, i)))).text) : wording
        jobs.push({
            id: `box-${dn}`,
            kind: 'box',
            meals: [d.name],
            text: told,
            amounts: each,
            notes: d.portions > 1 && !saved.length ? [`To get them spot on, weigh what’s in the tray and divide by ${d.portions}. That much goes in each box${rice ? ', plus the rice' : ''}.`] : [],
            hands: 2 + Math.ceil(d.portions * 0.75),
            needs: [...(lastCook.get(d) ?? []), ...(asides.get(d) ?? []), ...(potIds.get(d) ?? [])],
            rank: 500 + dn,
            frees: claims,
        })
    })
    const needs: KitCount = { largeTray: 0, smallTray: 0, largePan: 0, smallPan: 0 }
    for (const j of jobs) if (j.takes) needs[j.takes.item] += j.takes.n
    for (const item of KIT_ITEMS)
        if (needs[item]) kit.push(`${plural(Math.min(needs[item], own[item]), KIT_NAMES[item])}${item === 'largePan' ? ' (5 litres or more)' : ''}`)
    kit.push(plural(boxes, 'box', 'boxes'))

    const dial = dishes.find((d) => d.recipe.oven && ovenMins(d) > 0)?.recipe.oven
    if (dial)
        jobs.push({
            id: 'preheat',
            kind: 'preheat',
            meals: [],
            text: `Turn the oven on to ${dial.label}.`,
            amounts: [],
            notes: [],
            hands: 1,
            passive: { mins: PREHEAT, heat: 'oven', label: 'Oven heating' },
            needs: [],
            rank: 1,
        })
    else for (const j of jobs) j.needs = j.needs.filter((n) => n !== 'preheat')

    // ── Fridge or freezer, by when each box is eaten ──
    const amounts: CookAmount[] = []
    for (const group of ['Fridge', 'Freezer'])
        for (const d of dishes) {
            // Cooked rice keeps a day in the fridge, everything else two.
            const keeps = addDays(cookDay, cookedRice.has(d) ? 1 : 2)
            const dates = d.dates.filter((x) => (group === 'Fridge' ? x <= keeps : x > keeps))
            if (dates.length)
                amounts.push({ name: d.name, amount: plural(dates.length, 'box', 'boxes'), split: daysLabel(dates), group })
        }
    const freezing = amounts.some((a) => a.group === 'Freezer')
    jobs.push({
        id: 'store',
        kind: 'store',
        meals: [],
        text: 'Label the boxes with their day, then put them away once they’ve cooled.',
        amounts,
        notes: [
            ...(freezing ? ['Move a frozen box to the fridge the night before, and eat it within 24 hours.'] : []),
            ...new Set(dishes.flatMap((d) => d.recipe.toEat)),
        ],
        hands: 5,
        needs: dishes.map((_, n) => `box-${n}`),
        rank: 900,
    })

    // The oven only needs to be hot for the first tray, and the rice should land
    // with the trays. Both depend on when those turn out to be, so go round a few times.
    const notBefore = new Map<string, number>()
    let { at, washes, together: doubled } = place(jobs, shelves, new Map(), own)
    const ends = (d: Dish) => Math.max(...(lastCook.get(d) ?? []).map((id) => at.get(id)!.end))
    for (let n = 0; n < 4; n++) {
        if (dial) {
            // When the first tray would be ready to go in, then back to the last
            // point between jobs that still leaves the oven time to heat.
            const ready = Math.min(
                ...firstOven.map((id) =>
                    Math.max(
                        ...jobs
                            .find((j) => j.id === id)!
                            .needs.filter((x) => x !== 'preheat')
                            .map((x) => at.get(x)!.end)
                    )
                )
            )
            const gaps = [...at].filter(([id, p]) => id !== 'preheat' && p.start <= ready - PREHEAT).map(([, p]) => p.start)
            notBefore.set('preheat', Math.max(0, ...gaps))
        }
        ;[...pots.values()].forEach((pot, i) => {
            const out = pot.dishes.map(ends)
            const first = Math.min(...out)
            const last = Math.max(...out)
            // Boxed with the first tray if the last isn't far behind, or it'd sit out too long.
            const want = last - first <= 35 ? first : last - 15
            // Working back from the last lot, with the pans washed in between.
            let by = want
            for (const lot of [...(potLots.get(i) ?? [])].reverse()) {
                const start = jobs.find((j) => j.id === lot.start)!
                const drain = jobs.find((j) => j.id === lot.drain)!
                by -= drain.hands + pot.staple.mins + start.hands
                notBefore.set(start.id, Math.max(0, by))
                by -= washMins(start.takes!.n)
            }
        })
        ;({ at, washes, together: doubled } = place(jobs, shelves, new Map(notBefore), own))
    }

    // ── In order, with the gaps ──
    const passiveOf = new Map(jobs.filter((j) => j.passive).map((j) => [j.id, j]))
    const ordered = [...jobs, ...washes].sort((a, b) => at.get(a.id)!.start - at.get(b.id)!.start)
    let busyUntil = 0
    const dialSet = { fan: dial?.fan ?? null }
    const inTurn = ordered.map((j) => ({ ...j, start: 0, free: 0, together: doubled.get(j.id) }))
    const numbers = stepNumbers(inTurn)
    const steps: CookStep[] = ordered.map((j) => {
        const { start, handsEnd } = at.get(j.id)!
        const free = Math.max(0, start - busyUntil)
        busyUntil = handsEnd
        const notes = [...j.notes]
        if (j.load && firstOven.includes(j.id) && j.load.fan !== null && j.load.fan !== dialSet.fan) {
            notes.unshift(`Change the oven to ${dishes.find((d) => d.recipe.oven?.fan === j.load!.fan)!.recipe.oven!.label} first.`)
            dialSet.fan = j.load.fan
        }
        if (j.kind === 'prep' && RAW_MEAT.test(j.text)) {
            const late = firstOven.some((id) => at.get(id)!.start - handsEnd > 30)
            if (late) notes.push('Not everything fits in the oven at once, so keep the later trays’ share in the fridge.')
        }
        const after = j.needs.find((n) => n !== 'preheat' && passiveOf.has(n))
        let text = j.text
        // A tray made up in one step and roasted in the next: say plainly when it goes in.
        const roast = j.kind === 'cook' && !j.load ? ordered.find((k) => firstOven.includes(k.id) && !k.takes && k.needs.includes(j.id)) : undefined
        if (roast) {
            const wait = at.get(roast.id)!.start - handsEnd
            const n = numbers.get(roast.id)
            if (wait >= 5) {
                text += ` Don’t put it in the oven yet: set it to one side until step ${n}.`
                if (wait > 30 && RAW_MEAT.test(j.text)) notes.unshift('Cover it and keep it in the fridge until then.')
            } else text += ' It goes in the oven next.'
        }
        if (j.load && firstOven.includes(j.id) && !j.takes && !/\b(?:in(?:to)? the oven|put|pop|place)\b/i.test(text)) {
            const made = ordered.find((k) => j.needs.includes(k.id) && k.kind === 'cook' && !k.load)
            if (made) text = `Put the tray from step ${numbers.get(made.id)} in the oven. ${text}`
        }
        return {
            id: j.id,
            kind: j.kind,
            meals: j.meals,
            text,
            amounts: j.amounts,
            notes,
            start,
            hands: handsEnd - start,
            ...(j.passive ? { passive: j.passive } : {}),
            ...(after ? { after } : {}),
            free,
            ...(doubled.has(j.id) ? { together: doubled.get(j.id) } : {}),
        }
    })
    return { steps, total: busyUntil, hands: steps.reduce((n, s) => n + s.hands, 0), boxes, kit, needs, washing: steps.reduce((n, s) => n + (s.kind === 'wash' ? s.hands : 0), 0) }
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

// ─── Cooking it ─────────────────────────────────────────────────────────────────

/** Which steps are done, kept so a locked phone picks up where it was. Not when: you go at your own pace. */
export type Done = Record<string, true>

export interface OnTheGo {
    /** The step that started it. */
    id: string
    label: string
    heat: Heat
    /** About how long it takes, in minutes. */
    mins: number
    /** The step to do when it's ready. */
    next?: string
}

/** What's in the oven and on the hob right now, in the order the plan has them ready. */
export function onTheGo(steps: CookStep[], done: Done): OnTheGo[] {
    const out: OnTheGo[] = []
    const ends = (s: CookStep) => s.start + s.hands + (s.passive?.mins ?? 0)
    for (const s of [...steps].sort((a, b) => ends(a) - ends(b))) {
        if (!s.passive || done[s.id] === undefined) continue
        const next = steps.find((x) => x.after === s.id)
        // The oven heating up is over once the first tray's in.
        const over = next
            ? done[next.id] !== undefined
            : steps.some((x) => x.kind === 'cook' && x.passive?.heat === 'oven' && done[x.id] !== undefined)
        if (over) continue
        out.push({ id: s.id, label: s.passive.label, heat: s.passive.heat, mins: s.passive.mins, ...(next ? { next: next.id } : {}) })
    }
    return out
}

/** Minutes left on the plan from the first step not done. */
export function minutesLeft(plan: CookPlan, done: Done): number {
    const next = plan.steps.find((s) => done[s.id] === undefined)
    return next ? plan.total - next.start : 0
}

/** The day a cook is done on: its own day, or today once that's been and gone. */
export function cookDayFor(batch: CookBatch, today: string): string {
    return batch.day > today ? batch.day : today
}

/**
 * Days you can cook a week on, as days on from the Sunday before it: 0 is that
 * Sunday, 1 the Monday, up to 6 the Saturday. The week's own Sunday is the next
 * week's 0.
 */
export const COOK_DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const MAX_COOK_DAYS = 3

/** One cook of the week: the day it's done on, and the days it feeds. */
export interface CookBatch {
    day: string
    from: string
    to: string
}

/** The week (its Monday) split at each cook day. Each cook feeds from the day after it to the next cook's day. */
export function cookBatches(week: string, offsets: number[]): CookBatch[] {
    const days = [...new Set(offsets.filter((o) => o >= 0 && o <= 6))].sort((a, b) => a - b)
    if (!days.length) days.push(0)
    return days.map((o, n) => {
        const day = addDays(week, o - 1)
        const next = days[n + 1]
        // A cook feeds the days after it, up to and including the next cook's day. The
        // first one takes the week from Monday, so no day goes without.
        return { day, from: n === 0 ? week : addDays(week, o), to: next === undefined ? addDays(week, 6) : addDays(week, next - 1) }
    })
}

/** Just the portions a cook feeds. Meals with none left out. */
export function inBatch<T extends { dates: string[] }>(meals: T[], batch: CookBatch): T[] {
    return meals
        .map((m) => ({ ...m, dates: m.dates.filter((d) => d >= batch.from && d <= batch.to) }))
        .filter((m) => m.dates.length > 0)
}

/** "1 h 50 min", to the nearest five once it's over half an hour. */
export function roughTime(mins: number): string {
    const m = mins > 30 ? Math.round(mins / 5) * 5 : Math.max(1, Math.round(mins))
    const h = Math.floor(m / 60)
    return [h ? `${h} h` : '', m % 60 ? `${m % 60} min` : ''].filter(Boolean).join(' ')
}
