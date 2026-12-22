import {
    MEAL_SLOTS,
    cleanTargets,
    dayTotals,
    datesBetween,
    leftOf,
    nameKey,
    planFor,
    targetsOn,
    weekdayFromIndex,
    weekdayName,
    type Ingredient,
    type Macros,
    type MealDoc,
    type MealSlot,
    type NutritionPlanDoc,
    type PlannerEntryDoc,
    type Targets,
} from './state'

/**
 * Compact read views for the nutrition MCP tools and GET /api/export/...:
 * no Mongo ids, names instead, shapes close to what the write tools take.
 */

export interface MealLibraryItem {
    /** What delete_meals takes when two meals share a name. */
    id: string
    name: string
    types: MealSlot[]
    /** One serving's macros (a tray: one box's). */
    macros: Macros
    ingredients: Ingredient[]
    /** A tray: how many boxes one makes. */
    batchOf?: number
    method?: string[]
    notes?: string
}

export function buildMealLibrary(meals: MealDoc[], opts: { query?: string; types?: MealSlot[] } = {}): MealLibraryItem[] {
    const q = opts.query ? nameKey(opts.query) : ''
    const types = opts.types?.length ? new Set(opts.types) : null
    return [...meals]
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .filter((m) => (!q || nameKey(m.name).includes(q)) && (!types || m.types.some((t) => types.has(t))))
        .map((m) => {
            const item: MealLibraryItem = { id: m._id, name: m.name, types: m.types, macros: m.macros, ingredients: m.ingredients }
            if (m.batchOf) item.batchOf = m.batchOf
            if (m.method?.length) item.method = m.method
            if (m.notes) item.notes = m.notes
            return item
        })
}

export interface NutritionPlanView {
    name: string
    kind: NutritionPlanDoc['kind']
    startDate: string
    endDate: string
    /** Relative to the date asked about (today unless given). */
    status: 'running' | 'upcoming' | 'finished'
    /** The targets in force on that date (for an upcoming Plan: its first day; finished: its last). */
    targets: Targets
    /** The Plan's opening targets, before any change. */
    openingTargets: Targets
    /** Dated target changes, oldest first. */
    changes?: { effectiveFrom: string; targets: Targets; reason?: string; source: string }[]
    /** Intended kg per week, signed (negative = loss). */
    weeklyRateKg?: number
    goalMode?: string
    notes?: string
    /** The Plan's repeating meal week: weekday → slot → meal names. */
    menu?: Record<string, Partial<Record<MealSlot, string[]>>>
}

export function buildNutritionPlans(
    plans: NutritionPlanDoc[],
    meals: MealDoc[],
    opts: { date: string; activeOnly?: boolean }
): NutritionPlanView[] {
    const mealNames = new Map(meals.map((m) => [m._id, m.name]))
    const date = opts.date
    return [...plans]
        .sort((a, b) => a.startDate.localeCompare(b.startDate))
        .filter((p) => !opts.activeOnly || (p.startDate <= date && date <= p.endDate))
        .map((p) => {
            const status = date < p.startDate ? 'upcoming' : date > p.endDate ? 'finished' : 'running'
            const asOf = status === 'upcoming' ? p.startDate : status === 'finished' ? p.endDate : date
            const view: NutritionPlanView = {
                name: p.name,
                kind: p.kind,
                startDate: p.startDate,
                endDate: p.endDate,
                status,
                targets: targetsOn(p, asOf),
                openingTargets: cleanTargets(p.targets),
            }
            const changes = (p.adjustments ?? [])
                .filter((a) => a.targets)
                .map((a) => ({ effectiveFrom: a.effectiveFrom, targets: cleanTargets(a.targets), ...(a.reason ? { reason: a.reason } : {}), source: a.source }))
            if (changes.length) view.changes = changes
            if (typeof p.weeklyRate === 'number') view.weeklyRateKg = p.weeklyRate
            if (p.goalMode) view.goalMode = p.goalMode
            if (p.notes) view.notes = p.notes
            if (p.menu?.length) {
                const menu: NonNullable<NutritionPlanView['menu']> = {}
                for (const item of [...p.menu].sort((a, b) => a.day - b.day || MEAL_SLOTS.indexOf(a.slot) - MEAL_SLOTS.indexOf(b.slot))) {
                    const day = (menu[weekdayFromIndex(item.day)] ??= {})
                    ;(day[item.slot] ??= []).push(mealNames.get(item.meal) ?? '(deleted meal)')
                }
                view.menu = menu
            }
            return view
        })
}

export interface PlannerMeal {
    name: string
    macros?: Macros
    status: PlannerEntryDoc['status']
    /** Logged with "Log more" rather than planned. */
    extra?: true
    /** An away note: at an event, no meal in this slot. */
    away?: true
    /** Not from the meal library (a one-off). */
    oneOff?: true
}

export interface PlannerDay {
    date: string
    weekday: string
    /** The Plan covering the day. */
    plan?: string
    /** Its targets in force that day. */
    targets?: Targets
    slots: Partial<Record<MealSlot, PlannerMeal[]>>
    /** Everything planned or eaten (skipped meals and away notes left out). */
    total: Macros
    eaten: Macros
    /** Target minus total, for the macros the Plan sets. */
    left?: Targets
}

export interface MealPlanner {
    start: string
    end: string
    days: PlannerDay[]
}

/** The planner for start..end, inclusive. Every day is listed, empty or not. */
export function buildMealPlanner(state: { plans: NutritionPlanDoc[]; entries: PlannerEntryDoc[] }, start: string, end: string): MealPlanner {
    const byDate = new Map<string, PlannerEntryDoc[]>()
    for (const e of state.entries) {
        if (e.date < start || e.date > end) continue
        const list = byDate.get(e.date) ?? []
        list.push(e)
        byDate.set(e.date, list)
    }
    const days = datesBetween(start, end).map((date) => {
        const entries = (byDate.get(date) ?? []).sort((a, b) => MEAL_SLOTS.indexOf(a.slot) - MEAL_SLOTS.indexOf(b.slot) || a.order - b.order)
        const slots: PlannerDay['slots'] = {}
        for (const e of entries) {
            const meal: PlannerMeal = { name: e.name, status: e.status }
            if (e.away) meal.away = true
            else meal.macros = e.macros
            if (e.extra) meal.extra = true
            if (!e.away && !e.meal) meal.oneOff = true
            ;(slots[e.slot] ??= []).push(meal)
        }
        const { planned, eaten } = dayTotals(entries)
        const day: PlannerDay = { date, weekday: weekdayName(date), slots, total: planned, eaten }
        const plan = planFor(date, state.plans)
        if (plan) {
            day.plan = plan.name
            day.targets = targetsOn(plan, date)
            day.left = leftOf(day.targets, planned)
        }
        return day
    })
    return { start, end, days }
}
