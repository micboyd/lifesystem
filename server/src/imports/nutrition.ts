import { Types, type ClientSession } from 'mongoose'
import {
    buildMealLibrary,
    planClearPlanner,
    planCreatePlan,
    planDeleteMeals,
    planDeletePlan,
    planEditPlan,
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
    judging,
} from '@adminlife/shared'
type PlannedSession = judging.judgingTypes.FitnessPlanEntry
import Meal from '../models/Meal'
import FitnessPlanEntryModel from '../models/FitnessPlanEntry'
import MealPlanEntry from '../models/MealPlanEntry'
import NutritionPhase from '../models/NutritionPhase'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import type { SoftDeleteBy } from '../lib/softDelete'
import { inTransaction } from '../lib/transaction'

/**
 * The nutrition MCP tools' server side (docs/mcp-plan.md §3.2): load the
 * state → plan (pure, shared) → if it's a real run, execute the ops and write
 * one audit entry. The REST routes (for the stdio build) and the in-process
 * MCP server both come through here. A real run is one transaction: the
 * writes and their audit entry land together or not at all. Deletes put each
 * removed document, whole, in the audit entry.
 */

const id = (v: unknown) => String(v)

/** What to load: planner entries on a date range, on some dates, or for some meals. */
export interface EntryQuery {
    start?: string
    end?: string
    dates?: string[]
    /** Every still-planned entry of a library meal, any date. */
    plannedMeals?: boolean
    /** Every entry of a library meal, any date and status. */
    mealEntries?: boolean
}

/** How a real run writes: in this transaction, deleting on behalf of this audit entry. */
export interface ExecuteContext {
    session: ClientSession
    by: SoftDeleteBy
}

export interface NutritionStore {
    load(userId: string, q: EntryQuery): Promise<NutritionState>
    /** Run the ops; returns each removed document, whole, by id. */
    execute(userId: string, ops: NutritionOp[], x: ExecuteContext): Promise<Map<string, Record<string, unknown>>>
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
        ...(p.goal ? { goal: JSON.parse(JSON.stringify(p.goal)) as NutritionPlanDoc['goal'] } : {}),
        ...(p.strategy ? { strategy: JSON.parse(JSON.stringify(p.strategy)) as NutritionPlanDoc['strategy'] } : {}),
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
        if (q.mealEntries) or.push({ meal: { $exists: true, $ne: null } })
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

    async execute(userId, ops, { session, by }) {
        const removed = new Map<string, Record<string, unknown>>()
        const keep = (docs: unknown[]) => {
            for (const d of docs) removed.set(id((d as Lean)._id), JSON.parse(JSON.stringify(d)))
        }
        for (const op of ops) {
            switch (op.kind) {
                case 'createEntry':
                    await MealPlanEntry.create(
                        [
                            {
                                user: userId,
                                date: op.date,
                                slot: op.slot,
                                ...(op.meal ? { meal: op.meal } : {}),
                                name: op.name,
                                macros: op.macros,
                                status: 'planned',
                                extra: false,
                                order: op.order,
                            },
                        ],
                        { session }
                    )
                    break
                case 'createMeal':
                    await Meal.create([{ user: userId, ...op.fields, batchCook: !!op.fields.batchOf, order: op.order }], { session })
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
                    await Meal.updateOne({ _id: op.id, user: userId }, { $set, ...(Object.keys($unset).length ? { $unset } : {}) }, { session })
                    break
                }
                case 'syncPlanned':
                    await MealPlanEntry.updateMany({ user: userId, meal: op.meal, status: 'planned' }, { $set: { name: op.name, macros: op.macros } }, { session })
                    break
                case 'setAdjustments':
                    await NutritionPhase.updateOne({ _id: op.plan, user: userId }, { $set: { adjustments: op.adjustments } }, { session })
                    break
                case 'deleteMeals': {
                    const filter = { user: userId, _id: { $in: op.ids } }
                    keep(await Meal.find(filter).session(session).lean())
                    await Meal.softDeleteMany(filter, by, { session })
                    break
                }
                case 'deleteEntries': {
                    const filter = { user: userId, _id: { $in: op.ids } }
                    keep(await MealPlanEntry.find(filter).session(session).lean())
                    await MealPlanEntry.deleteMany(filter, { session })
                    break
                }
                case 'createPlan':
                    await NutritionPhase.create([{ user: userId, ...op.fields }], { session })
                    break
                case 'updatePlan': {
                    const $unset = Object.fromEntries(op.unset.map((k) => [k, 1]))
                    await NutritionPhase.updateOne(
                        { _id: op.id, user: userId },
                        { ...(Object.keys(op.set).length ? { $set: op.set } : {}), ...(op.unset.length ? { $unset } : {}) },
                        { session, runValidators: true }
                    )
                    break
                }
                case 'deletePlan': {
                    const filter = { user: userId, _id: op.id }
                    keep(await NutritionPhase.find(filter).session(session).lean())
                    await NutritionPhase.deleteOne(filter, { session })
                    break
                }
            }
        }
        return removed
    },
}

export interface NutritionDeps {
    store: NutritionStore
    audit: typeof recordAuditFor
    newAuditId(): string
    today(): string
    /** Defaults to a MongoDB transaction (lib/transaction). */
    transaction?: typeof inTransaction
}

/** The audit copy of a change list: each delete carries the whole removed document. */
import { withRemovedDocs } from './apply'
export { withRemovedDocs }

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
    const by: SoftDeleteBy = { source: ctx.source, tokenId: ctx.auth && ctx.auth.kind !== 'session' ? ctx.auth.tokenId : null, auditId }
    try {
        await (deps.transaction ?? inTransaction)(async (session) => {
            const removed = await deps.store.execute(ctx.userId, out.ops, { session, by })
            await deps.audit(ctx, action, summary, withRemovedDocs(result.changes, removed), auditId, session)
        })
    } catch (err) {
        // The transaction rolled back, so nothing was written; record the attempt.
        await deps.audit(ctx, action, { ...summary, failed: true, rolledBack: true, error: String((err as Error)?.message ?? err) }, result.changes, auditId)
        throw err
    }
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

/** delete_meals / POST /api/meals/delete */
export async function applyDeleteMeals(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: NutritionDeps = defaultDeps) {
    const state = await deps.store.load(ctx.userId, { mealEntries: true })
    return run(ctx, 'nutrition.delete_meals', planDeleteMeals(payload, state), opts, deps)
}

/** clear_meal_planner / POST /api/meal-plan/clear-range */
export async function applyClearPlanner(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: NutritionDeps = defaultDeps) {
    const p = (payload ?? {}) as { start?: unknown; end?: unknown }
    const range = typeof p.start === 'string' && typeof p.end === 'string' && p.start <= p.end ? { start: p.start, end: p.end } : {}
    const state = range.start ? await deps.store.load(ctx.userId, range) : { meals: [], plans: [], entries: [] }
    return run(ctx, 'nutrition.clear_meal_planner', planClearPlanner(payload, state), opts, deps)
}

/** create_nutrition_plan / POST /api/nutrition-phases/create */
export async function applyCreatePlan(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: NutritionDeps = defaultDeps) {
    const state = await deps.store.load(ctx.userId, {})
    return run(ctx, 'nutrition.create_nutrition_plan', planCreatePlan(payload, state, { today: deps.today() }), opts, deps)
}

/** edit_nutrition_plan / POST /api/nutrition-phases/edit */
export async function applyEditPlan(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: NutritionDeps = defaultDeps) {
    const state = await deps.store.load(ctx.userId, {})
    return run(ctx, 'nutrition.edit_nutrition_plan', planEditPlan(payload, state, { today: deps.today() }), opts, deps)
}

/** delete_nutrition_plan / POST /api/nutrition-phases/delete */
export async function applyDeletePlan(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: NutritionDeps = defaultDeps) {
    const state = await deps.store.load(ctx.userId, {})
    return run(ctx, 'nutrition.delete_nutrition_plan', planDeletePlan(payload, state), opts, deps)
}

export async function readMealLibrary(userId: string, q: { query?: string; types?: MealSlot[] }, store = mongoNutritionStore): Promise<MealLibraryItem[]> {
    return buildMealLibrary((await store.load(userId, {})).meals, q)
}

export async function readNutritionPlans(userId: string, q: { date: string; activeOnly: boolean }, store = mongoNutritionStore): Promise<NutritionPlanView[]> {
    const state = await store.load(userId, {})
    return buildNutritionPlans(state.plans, state.meals, q)
}

export async function readMealPlanner(
    userId: string,
    q: { start: string; end: string },
    store = mongoNutritionStore,
    /** The fitness planner for whole weeks, for day types. Defaults to the user's planner. */
    loadFitness: (userId: string, start: string, end: string) => Promise<PlannedSession[]> = plannerForDayTypes
): Promise<MealPlanner> {
    const state = await store.load(userId, q)
    const cycling = state.plans.some((p) => p.strategy?.type === 'activity' && p.startDate <= q.end && p.endDate >= q.start)
    const fitness = cycling ? await loadFitness(userId, judging.nutritionTargets.mondayOfIso(q.start), addIsoDays(judging.nutritionTargets.mondayOfIso(q.end), 6)) : null
    return buildMealPlanner(state, q.start, q.end, fitness)
}

function addIsoDays(date: string, n: number): string {
    const d = new Date(`${date}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
}

/** The fitness planner as the app's day-type rule reads it: each entry with its workout or session. */
export async function plannerForDayTypes(userId: string, start: string, end: string): Promise<PlannedSession[]> {
    const rows = await FitnessPlanEntryModel.find({ user: userId, date: { $gte: start, $lte: end } })
        .populate('workout', 'name level duration')
        .populate('session', 'name category duration level dayRole')
        .lean()
    return JSON.parse(JSON.stringify(rows)) as PlannedSession[]
}
