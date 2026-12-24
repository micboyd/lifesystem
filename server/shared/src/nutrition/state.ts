/**
 * The nutrition data the MCP tools read and plan against, as plain objects
 * (ids as strings). The server loads it from Mongo; tests build it by hand.
 */

export const MEAL_SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'] as const
export type MealSlot = (typeof MEAL_SLOTS)[number]

export interface Macros {
    calories: number
    protein: number
    carbs: number
    fat: number
}

/** A Plan's daily targets. A field left out means "no target". */
export interface Targets {
    calories?: number
    protein?: number
    carbs?: number
    fat?: number
}

export interface Ingredient {
    name: string
    grams: number
    items?: number
}

export interface MealDoc {
    _id: string
    name: string
    types: MealSlot[]
    macros: Macros
    ingredients: Ingredient[]
    /** A tray: how many boxes one makes. Null or absent for a single meal. */
    batchOf?: number | null
    method?: string[]
    notes?: string
    order?: number
}

export interface PlanAdjustmentDoc {
    effectiveFrom: string
    targets?: Targets
    previous?: Targets
    reason?: string
    source: 'manual' | 'adaptive'
    createdAt?: Date | string
}

/** A nutrition Plan (NutritionPhase in the code). */
export interface NutritionPlanDoc {
    _id: string
    name: string
    startDate: string
    endDate: string
    kind: 'cut' | 'maintain' | 'gain'
    targets: Targets
    adjustments?: PlanAdjustmentDoc[]
    weeklyRate?: number
    goalMode?: string
    goal?: PlanGoalDoc
    strategy?: PlanStrategyDoc
    notes?: string
    menu?: { day: number; slot: MealSlot; meal: string }[]
}

/** The parts of a Plan's goal (models/NutritionPhase IPhaseGoal) the tools read and write. */
export interface PlanGoalDoc {
    startWeightKg?: number
    startBodyFatPct?: number
    targetDate?: string
    targetWeightKg?: number
    targetBodyFatPct?: number
    proteinFloorG?: number
    [other: string]: unknown
}

/** Calorie cycling by training day (models/NutritionPhase ITargetStrategy). */
export interface PlanStrategyDoc {
    type: 'flat' | 'activity'
    hardKcal?: number
    restKcal?: number
    balanceWeek?: boolean
}

/** A meal on a planner day. */
export interface PlannerEntryDoc {
    _id: string
    date: string
    slot: MealSlot
    /** The library meal it came from, if any. */
    meal?: string | null
    name: string
    macros: Macros
    status: 'planned' | 'eaten' | 'skipped'
    extra: boolean
    /** "At an event, so no meal here": no macros, fills the slot. */
    away?: boolean
    order: number
}

export interface NutritionState {
    meals: MealDoc[]
    plans: NutritionPlanDoc[]
    /** Planner entries on the days being read or planned. */
    entries: PlannerEntryDoc[]
}

export const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

/** Lower-cased, trimmed, single-spaced: how names are matched. */
export function nameKey(name: string): string {
    return name.trim().replace(/\s+/g, ' ').toLowerCase()
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const

/** 0 = Monday … 6 = Sunday, as the Plan menu counts. */
export function weekdayIndex(date: string): number {
    const [y, m, d] = date.split('-').map(Number)
    return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7
}

export function weekdayName(date: string): string {
    return WEEKDAYS[weekdayIndex(date)]
}

export function weekdayFromIndex(i: number): string {
    return WEEKDAYS[i] ?? String(i)
}

/** Every "YYYY-MM-DD" from start to end, inclusive. */
export function datesBetween(start: string, end: string): string[] {
    const [y, m, d] = start.split('-').map(Number)
    const out: string[] = []
    for (let i = 0; ; i++) {
        const day = new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10)
        if (day > end) break
        out.push(day)
    }
    return out
}

/** Whether a "YYYY-MM-DD" string is a real calendar date. */
export function isRealDate(v: unknown): v is string {
    if (typeof v !== 'string' || !DATE_RE.test(v)) return false
    const [y, m, d] = v.split('-').map(Number)
    const dt = new Date(Date.UTC(y, m - 1, d))
    return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

/** The Plan covering a date: the latest-starting match wins (as in the app). */
export function planFor(date: string, plans: NutritionPlanDoc[]): NutritionPlanDoc | null {
    let best: NutritionPlanDoc | null = null
    for (const p of plans) {
        if (date < p.startDate || date > p.endDate) continue
        if (!best || p.startDate > best.startDate) best = p
    }
    return best
}

/** The targets a Plan prescribed on a date: the latest revision on or before it, else the opening set. */
export function targetsOn(plan: Pick<NutritionPlanDoc, 'targets' | 'adjustments'>, date: string): Targets {
    let best: PlanAdjustmentDoc | undefined
    for (const a of plan.adjustments ?? []) {
        if (!a.targets || a.effectiveFrom > date) continue
        if (!best || a.effectiveFrom > best.effectiveFrom) best = a
    }
    return cleanTargets(best?.targets ?? plan.targets)
}

/** Targets with unset fields dropped. */
export function cleanTargets(t: Targets | undefined): Targets {
    const out: Targets = {}
    for (const k of ['calories', 'protein', 'carbs', 'fat'] as const) {
        const v = t?.[k]
        if (typeof v === 'number' && Number.isFinite(v)) out[k] = v
    }
    return out
}

const round1 = (n: number) => Math.round(n * 10) / 10

export function zeroMacros(): Macros {
    return { calories: 0, protein: 0, carbs: 0, fat: 0 }
}

export function addMacros(a: Macros, b: Partial<Macros> | undefined): Macros {
    return {
        calories: round1(a.calories + (b?.calories ?? 0)),
        protein: round1(a.protein + (b?.protein ?? 0)),
        carbs: round1(a.carbs + (b?.carbs ?? 0)),
        fat: round1(a.fat + (b?.fat ?? 0)),
    }
}

/** A day's totals: everything on it that counts (not skipped, not an away note), and what's been eaten. */
export function dayTotals(entries: PlannerEntryDoc[]): { planned: Macros; eaten: Macros } {
    let planned = zeroMacros()
    let eaten = zeroMacros()
    for (const e of entries) {
        if (e.away || e.status === 'skipped') continue
        planned = addMacros(planned, e.macros)
        if (e.status === 'eaten') eaten = addMacros(eaten, e.macros)
    }
    return { planned, eaten }
}

/** Target minus the day's planned total, for the macros the target sets. */
export function leftOf(targets: Targets, total: Macros): Targets {
    const out: Targets = {}
    for (const k of ['calories', 'protein', 'carbs', 'fat'] as const) {
        if (targets[k] !== undefined) out[k] = round1(targets[k]! - total[k])
    }
    return out
}
