import { Types } from 'mongoose'
import {
    buildMealLibrary,
    buildMealPlanner,
    buildNutritionPlans,
    nutritionApplyResult,
    planMealPlacements,
    planSaveMeals,
    planTargetAdjustment,
    type ApplyResult,
    type MealDoc,
    type MealLibraryItem,
    type MealPlanner,
    type MealSlot,
    type NutritionOp,
    type NutritionPlanDoc,
    type NutritionPlanOutput,
    type NutritionPlanView,
    type NutritionState,
    type PlannerEntryDoc,
} from '@adminlife/shared'
import Meal from '../models/Meal'
import MealPlanEntry from '../models/MealPlanEntry'
import NutritionPhase from '../models/NutritionPhase'
import { recordAuditFor, type AuditContext } from '../lib/audit'

/**
 * The nutrition MCP tools' server side (docs/mcp-plan.md §3.2): load the
 * state → plan (pure, shared) → if it's a real run, execute the ops and write
 * one audit entry. The REST routes (for the stdio build) and the in-process
 * MCP server both come through here. None of these writes removes anything.
 */

const id = (v: unknown) => String(v)

/** What to load: planner entries on a date range, on some dates, or for some meals. */
export interface EntryQuery {
    start?: string
    end?: string
    dates?: string[]
    /** Every still-planned entry of a library meal, any date. */
    plannedMeals?: boolean
}

export interface NutritionStore {
    load(userId: string, q: EntryQuery): Promise<NutritionState>
    execute(userId: string, ops: NutritionOp[]): Promise<void>
}

type Lean = Record<string, unknown> & { _id: unknown }

function toMeal(m: Lean): MealDoc {
    return {
        _id: id(m._id),
        name: m.name as string,
        types: (m.types as MealSlot[]) ?? [],
        macros: m.macros as MealDoc['macros'],
        ingredients: ((m.ingredients as MealDoc['ingredients']) ?? []).map((i) => ({ name: i.name, grams: i.grams ?? 0, ...(i.items ? { items: i.items } : {}) })),
        batchOf: (m.batchOf as number | null) ?? null,
        method: (m.method as string[]) ?? [],
        ...(m.notes ? { notes: m.notes as string } : {}),
        order: (m.order as number) ?? 0,
    }
}

function toPlan(p: Lean): NutritionPlanDoc {
    return {
        _id: id(p._id),
        name: p.name as string,
        startDate: p.startDate as string,
        endDate: p.endDate as string,
        kind: p.kind as NutritionPlanDoc['kind'],
        targets: (p.targets as NutritionPlanDoc['targets']) ?? {},
        adjustments: (p.adjustments as NutritionPlanDoc['adjustments']) ?? [],
        ...(typeof p.weeklyRate === 'number' ? { weeklyRate: p.weeklyRate } : {}),
        ...(p.goalMode ? { goalMode: p.goalMode as string } : {}),
        ...(p.notes ? { notes: p.notes as string } : {}),
        menu: ((p.menu as { day: number; slot: MealSlot; meal: unknown }[]) ?? []).map((x) => ({ day: x.day, slot: x.slot, meal: id(x.meal) })),
    }
}

function toEntry(e: Lean): PlannerEntryDoc {
    return {
        _id: id(e._id),
        date: e.date as string,
        slot: e.slot as MealSlot,
        meal: e.meal ? id(e.meal) : null,
        name: e.name as string,
        macros: (e.macros as PlannerEntryDoc['macros']) ?? { calories: 0, protein: 0, carbs: 0, fat: 0 },
        status: e.status as PlannerEntryDoc['status'],
        extra: !!e.extra,
        ...(e.away ? { away: true } : {}),
        order: (e.order as number) ?? 0,
    }
}

export const mongoNutritionStore: NutritionStore = {
    async load(userId, q) {
        const or: Record<string, unknown>[] = []
        if (q.start && q.end) or.push({ date: { $gte: q.start, $lte: q.end } })
        if (q.dates?.length) or.push({ date: { $in: q.dates } })
        if (q.plannedMeals) or.push({ meal: { $exists: true, $ne: null }, status: 'planned' })
        const [meals, plans, entries] = await Promise.all([
            Meal.find({ user: userId }).sort({ order: 1, createdAt: 1 }).lean(),
            NutritionPhase.find({ user: userId }).sort({ startDate: 1 }).lean(),
            or.length ? MealPlanEntry.find({ user: userId, $or: or }).sort({ date: 1, order: 1, createdAt: 1 }).lean() : Promise.resolve([]),
        ])
        return {
            meals: (meals as unknown as Lean[]).map(toMeal),
            plans: (plans as unknown as Lean[]).map(toPlan),
            entries: (entries as unknown as Lean[]).map(toEntry),
        }
    },

    async execute(userId, ops) {
        for (const op of ops) {
            switch (op.kind) {
                case 'createEntry':
                    await MealPlanEntry.create({
                        user: userId,
                        date: op.date,
                        slot: op.slot,
                        ...(op.meal ? { meal: op.meal } : {}),
                        name: op.name,
                        macros: op.macros,
                        status: 'planned',
                        extra: false,
                        order: op.order,
                    })
                    break
                case 'createMeal':
                    await Meal.create({ user: userId, ...op.fields, batchCook: !!op.fields.batchOf, order: op.order })
                    break
                case 'updateMeal': {
                    const { notes, batchOf, ...rest } = op.set
                    const $set: Record<string, unknown> = { ...rest }
                    const $unset: Record<string, 1> = {}
                    if ('notes' in op.set) {
                        if (notes) $set.notes = notes
                        else $unset.notes = 1
                    }
                    if ('batchOf' in op.set) {
                        $set.batchOf = batchOf ?? null
                        $set.batchCook = !!batchOf
                        if (!batchOf) $set.box = []
                    }
                    await Meal.updateOne({ _id: op.id, user: userId }, { $set, ...(Object.keys($unset).length ? { $unset } : {}) })
                    break
                }
                case 'syncPlanned':
                    await MealPlanEntry.updateMany({ user: userId, meal: op.meal, status: 'planned' }, { $set: { name: op.name, macros: op.macros } })
                    break
                case 'setAdjustments':
                    await NutritionPhase.updateOne({ _id: op.plan, user: userId }, { $set: { adjustments: op.adjustments } })
                    break
            }
        }
    },
}

export interface NutritionDeps {
    store: NutritionStore
    audit: typeof recordAuditFor
    newAuditId(): string
    today(): string
}

/** Today in the UK, where the user lives (dynos run UTC). */
export function ukToday(now = new Date()): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

const defaultDeps: NutritionDeps = {
    store: mongoNutritionStore,
    audit: recordAuditFor,
    newAuditId: () => new Types.ObjectId().toHexString(),
    today: () => ukToday(),
}

/** Run a planner's output: nothing for a dry run or errors; else the ops, then one audit entry. */
async function run<S>(
    ctx: AuditContext,
    action: string,
    out: NutritionPlanOutput<S>,
    opts: { dryRun: boolean },
    deps: NutritionDeps
): Promise<ApplyResult<S>> {
    if (out.errors.length || opts.dryRun || out.ops.length === 0) return nutritionApplyResult(out, { dryRun: opts.dryRun })
    const auditId = deps.newAuditId()
    const result = nutritionApplyResult(out, { dryRun: false, auditId })
    const summary = { created: result.summary.created, updated: result.summary.updated, deleted: result.summary.deleted }
    try {
        await deps.store.execute(ctx.userId, out.ops)
    } catch (err) {
        await deps.audit(ctx, action, { ...summary, failed: true, error: String((err as Error)?.message ?? err) }, result.changes, auditId)
        throw err
    }
    await deps.audit(ctx, action, summary, result.changes, auditId)
    return result
}

const placementDates = (payload: unknown): string[] => {
    const list = (payload as { placements?: unknown } | null)?.placements
    if (!Array.isArray(list)) return []
    return [...new Set(list.map((p) => (p as { date?: unknown })?.date).filter((d): d is string => typeof d === 'string'))]
}

/** plan_meals / POST /api/meal-plan/apply */
export async function applyPlanMeals(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: NutritionDeps = defaultDeps) {
    const state = await deps.store.load(ctx.userId, { dates: placementDates(payload) })
    return run(ctx, 'nutrition.plan_meals', planMealPlacements(payload, state, { today: deps.today() }), opts, deps)
}

/** save_meals / POST /api/meals/save */
export async function applySaveMeals(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: NutritionDeps = defaultDeps) {
    const state = await deps.store.load(ctx.userId, { plannedMeals: true })
    return run(ctx, 'nutrition.save_meals', planSaveMeals(payload, state), opts, deps)
}

/** adjust_plan_targets / POST /api/nutrition-phases/adjust-targets */
export async function applyPlanTargets(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: NutritionDeps = defaultDeps) {
    const state = await deps.store.load(ctx.userId, {})
    return run(ctx, 'nutrition.adjust_plan_targets', planTargetAdjustment(payload, state, { today: deps.today() }), opts, deps)
}

export async function readMealLibrary(userId: string, q: { query?: string; types?: MealSlot[] }, store = mongoNutritionStore): Promise<MealLibraryItem[]> {
    return buildMealLibrary((await store.load(userId, {})).meals, q)
}

export async function readNutritionPlans(userId: string, q: { date: string; activeOnly: boolean }, store = mongoNutritionStore): Promise<NutritionPlanView[]> {
    const state = await store.load(userId, {})
    return buildNutritionPlans(state.plans, state.meals, q)
}

export async function readMealPlanner(userId: string, q: { start: string; end: string }, store = mongoNutritionStore): Promise<MealPlanner> {
    return buildMealPlanner(await store.load(userId, q), q.start, q.end)
}
