import type { z } from 'zod'
import { DEFAULT_HARD_KCAL, DEFAULT_REST_KCAL } from '../judging/nutritionTargets'
import { countChanges, type ApplyError, type ApplyResult, type Change } from '../diff'
import { AdjustTargetsInput, ClearMealPlannerInput, CreatePlanInput, EditPlanInput, PlanGoalInput, TrainingDaysInput, DeleteMealsInput, DeletePlanInput, PlanMealsInput, SaveMealsInput } from './schema'
import {
    addMacros,
    cleanTargets,
    datesBetween,
    dayTotals,
    isRealDate,
    leftOf,
    nameKey,
    planFor,
    targetsOn,
    weekdayName,
    zeroMacros,
    type Ingredient,
    type Macros,
    type MealDoc,
    type MealSlot,
    type NutritionPlanDoc,
    type NutritionState,
    type PlanAdjustmentDoc,
    type PlanGoalDoc,
    type PlanStrategyDoc,
    type PlannerEntryDoc,
    type Targets,
} from './state'

/**
 * The pure planners behind the nutrition write tools: read the payload, check
 * it against the current state, and return the ops to run plus the change list
 * to show. Nothing here writes. The delete planners (delete_meals,
 * clear_meal_planner, delete_nutrition_plan) list every document they remove.
 */

export interface MealFields {
    name: string
    types: MealSlot[]
    macros: Macros
    ingredients: Ingredient[]
    batchOf: number | null
    method: string[]
    notes?: string
}

export type NutritionOp =
    | { kind: 'createEntry'; date: string; slot: MealSlot; meal: string | null; name: string; macros: Macros; order: number }
    | { kind: 'createMeal'; fields: MealFields; order: number }
    | { kind: 'updateMeal'; id: string; set: Partial<MealFields> }
    /** Days where the meal is still only planned take its new name and macros (as editing in the app does). */
    | { kind: 'syncPlanned'; meal: string; name: string; macros: Macros }
    | { kind: 'setAdjustments'; plan: string; adjustments: PlanAdjustmentDoc[] }
    /** Library meals go (kept hidden by the soft delete, so they can be put back). */
    | { kind: 'deleteMeals'; ids: string[] }
    /** Planner entries go; the audit entry keeps each whole document. */
    | { kind: 'deleteEntries'; ids: string[] }
    | { kind: 'createPlan'; fields: NewPlanFields }
    /** Fields set and fields removed on a Plan (edit_nutrition_plan). */
    | { kind: 'updatePlan'; id: string; set: Record<string, unknown>; unset: string[] }
    | { kind: 'deletePlan'; id: string }

export interface NewPlanFields {
    name: string
    kind: 'cut' | 'maintain' | 'gain'
    startDate: string
    endDate: string
    targets: Targets
    weeklyRate?: number
    goalMode?: string
    goal?: PlanGoalDoc
    strategy?: PlanStrategyDoc
    notes?: string
}

export interface NutritionPlanOutput<S> {
    errors: ApplyError[]
    warnings: string[]
    ops: NutritionOp[]
    changes: Change[]
    extra: S
}

/** The apply-contract result for a planner's output. */
export function nutritionApplyResult<S>(out: NutritionPlanOutput<S>, opts: { dryRun: boolean; auditId?: string }): ApplyResult<S> {
    const ok = out.errors.length === 0
    return {
        dryRun: opts.dryRun,
        ok,
        errors: out.errors,
        warnings: out.warnings,
        summary: { ...countChanges(ok ? out.changes : []), ...out.extra },
        changes: ok ? out.changes : [],
        ...(opts.auditId ? { auditId: opts.auditId } : {}),
    }
}

function parse<T extends z.ZodTypeAny>(schema: T, payload: unknown): { data?: z.infer<T>; errors: ApplyError[] } {
    const r = schema.safeParse(payload)
    if (r.success) return { data: r.data, errors: [] }
    return { errors: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) }
}

const label = (date: string, slot: string) => `${weekdayName(date).slice(0, 3)} ${date} ${slot}`

/** Library meals by lower-cased name; a name used twice maps to all of them. */
function mealIndex(meals: MealDoc[]): Map<string, MealDoc[]> {
    const index = new Map<string, MealDoc[]>()
    for (const m of meals) {
        const k = nameKey(m.name)
        index.set(k, [...(index.get(k) ?? []), m])
    }
    return index
}

function suggest(meals: MealDoc[], name: string): string {
    const words = nameKey(name).split(' ').filter((w) => w.length > 2)
    const close = meals.filter((m) => words.some((w) => nameKey(m.name).includes(w))).slice(0, 5).map((m) => `"${m.name}"`)
    return close.length ? ` Close matches: ${close.join(', ')}.` : ' Use get_meal_library to see the names, or save_meals to add it.'
}

const fullMacros = (m: Partial<Macros> | undefined): Macros => ({
    calories: m?.calories ?? 0,
    protein: m?.protein ?? 0,
    carbs: m?.carbs ?? 0,
    fat: m?.fat ?? 0,
})

// ---------------------------------------------------------------- plan_meals

export interface PlanMealsExtra {
    /** Each day the plan touches: its totals before and after, against the Plan's targets. */
    days: { date: string; weekday: string; plan?: string; targets?: Targets; before: Macros; after: Macros; left?: Targets }[]
}

/**
 * Put meals on planner slots as planned meals. Adds only: what's already on a
 * slot stays. A slot with an away note is refused (adding there in the app
 * removes the note, and MCP writes never remove anything).
 */
export function planMealPlacements(payload: unknown, state: NutritionState, opts: { today: string }): NutritionPlanOutput<PlanMealsExtra> {
    const empty = { errors: [] as ApplyError[], warnings: [] as string[], ops: [] as NutritionOp[], changes: [] as Change[], extra: { days: [] } as PlanMealsExtra }
    const { data, errors } = parse(PlanMealsInput, payload)
    if (!data) return { ...empty, errors }

    const out = { ...empty, errors: [] as ApplyError[] }
    const index = mealIndex(state.meals)
    const bySlot = new Map<string, PlannerEntryDoc[]>()
    for (const e of state.entries) bySlot.set(`${e.date}|${e.slot}`, [...(bySlot.get(`${e.date}|${e.slot}`) ?? []), e])
    const nextOrder = new Map<string, number>()
    const added = new Map<string, Macros>()
    const warnedSlots = new Set<string>()

    data.placements.forEach((p, i) => {
        const path = `placements.${i}`
        if (!isRealDate(p.date)) {
            out.errors.push({ path: `${path}.date`, message: `${p.date} is not a real date.` })
            return
        }
        const key = `${p.date}|${p.slot}`
        const there = bySlot.get(key) ?? []
        const away = there.find((e) => e.away)
        if (away) {
            out.errors.push({ path, message: `${label(p.date, p.slot)} has an away note ("${away.name}"). Remove it in the app first, or pick another slot.` })
            return
        }

        let meal: MealDoc | null = null
        let name: string
        let macros: Macros
        if (p.meal) {
            const found = index.get(nameKey(p.meal)) ?? []
            if (found.length === 0) {
                out.errors.push({ path: `${path}.meal`, message: `No meal called "${p.meal}" in the library.${suggest(state.meals, p.meal)}` })
                return
            }
            if (found.length > 1) {
                out.errors.push({ path: `${path}.meal`, message: `${found.length} library meals are called "${p.meal}". Rename one in the app first.` })
                return
            }
            meal = found[0]
            name = meal.name
            macros = fullMacros(meal.macros)
        } else if (p.name) {
            name = p.name.trim()
            macros = fullMacros(p.macros)
            if (!p.macros) out.warnings.push(`${label(p.date, p.slot)}: "${name}" has no macros, so it counts as 0 kcal.`)
        } else {
            out.errors.push({ path, message: 'Give "meal" (a library name) or "name" (a one-off).' })
            return
        }

        if (there.length && !warnedSlots.has(key)) {
            warnedSlots.add(key)
            out.warnings.push(`${label(p.date, p.slot)} already has ${there.map((e) => `"${e.name}"`).join(', ')}; this adds alongside it.`)
        }
        if (p.date < opts.today) out.warnings.push(`${label(p.date, p.slot)} is in the past; "${name}" goes on as planned, not eaten.`)

        const order = nextOrder.get(key) ?? Math.max(-1, ...there.map((e) => e.order)) + 1
        nextOrder.set(key, order + 1)
        added.set(p.date, addMacros(added.get(p.date) ?? zeroMacros(), macros))
        out.ops.push({ kind: 'createEntry', date: p.date, slot: p.slot, meal: meal?._id ?? null, name, macros, order })
        out.changes.push({ op: 'place', entity: 'MealPlanEntry', key: `${label(p.date, p.slot)}: ${name}`, after: { date: p.date, slot: p.slot, name, macros, ...(meal ? {} : { oneOff: true }) } })
    })

    if (out.errors.length) return { ...out, ops: [], changes: [] }

    for (const date of [...added.keys()].sort()) {
        const before = dayTotals(state.entries.filter((e) => e.date === date)).planned
        const after = addMacros(before, added.get(date))
        const day: PlanMealsExtra['days'][number] = { date, weekday: weekdayName(date), before, after }
        const plan = planFor(date, state.plans)
        if (plan) {
            day.plan = plan.name
            day.targets = targetsOn(plan, date)
            day.left = leftOf(day.targets, after)
        }
        out.extra.days.push(day)
    }
    return out
}

// ---------------------------------------------------------------- save_meals

export interface SaveMealsExtra {
    /** Planner days still only planned that take an edited meal's new name or macros. */
    plannedUpdated: number
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Add meals to the library, or edit them, matched by name. An edit changes
 * only the fields given. Editing name or macros flows into days where the
 * meal is still only planned; eaten days keep what they were logged with.
 */
export function planSaveMeals(payload: unknown, state: NutritionState): NutritionPlanOutput<SaveMealsExtra> {
    const empty = { errors: [] as ApplyError[], warnings: [] as string[], ops: [] as NutritionOp[], changes: [] as Change[], extra: { plannedUpdated: 0 } }
    const { data, errors } = parse(SaveMealsInput, payload)
    if (!data) return { ...empty, errors }

    const out = { ...empty, errors: [] as ApplyError[], extra: { plannedUpdated: 0 } }
    const index = mealIndex(state.meals)
    const seen = new Set<string>()
    let nextOrder = Math.max(-1, ...state.meals.map((m) => m.order ?? 0)) + 1

    data.meals.forEach((m, i) => {
        const path = `meals.${i}`
        const name = m.name.trim().replace(/\s+/g, ' ')
        const k = nameKey(name)
        if (seen.has(k)) {
            out.errors.push({ path: `${path}.name`, message: `"${name}" is in the list twice.` })
            return
        }
        seen.add(k)
        const newName = m.newName?.trim().replace(/\s+/g, ' ')
        if (newName !== undefined && nameKey(newName) !== k) {
            const nk = nameKey(newName)
            if (seen.has(nk)) {
                out.errors.push({ path: `${path}.newName`, message: `"${newName}" is used twice in this list.` })
                return
            }
            if (index.get(nk)?.length) {
                out.errors.push({ path: `${path}.newName`, message: `A meal called "${index.get(nk)![0].name}" already exists. Pick another name.` })
                return
            }
            seen.add(nk)
        }
        const given: Partial<MealFields> = {}
        if (m.types) given.types = [...new Set(m.types)]
        if (m.macros) given.macros = fullMacros(m.macros)
        if (m.ingredients) given.ingredients = m.ingredients.map((g) => ({ name: g.name.trim(), grams: g.grams, ...(g.items ? { items: g.items } : {}) }))
        if (m.method) given.method = m.method.map((s) => s.trim()).filter(Boolean)
        if (m.notes !== undefined) given.notes = m.notes.trim() || undefined
        if (m.batchOf !== undefined) given.batchOf = m.batchOf

        const found = index.get(k) ?? []
        if (found.length > 1) {
            out.errors.push({ path: `${path}.name`, message: `${found.length} library meals are called "${name}". Rename one in the app first.` })
            return
        }
        if (found.length === 0 && newName !== undefined) {
            out.errors.push({ path: `${path}.name`, message: `No meal called "${name}" to rename.${suggest(state.meals, name)}` })
            return
        }
        if (found.length === 0) {
            const fields: MealFields = {
                name,
                types: given.types ?? [],
                macros: given.macros ?? zeroMacros(),
                ingredients: given.ingredients ?? [],
                batchOf: given.batchOf ?? null,
                method: given.method ?? [],
                ...(given.notes ? { notes: given.notes } : {}),
            }
            if (!m.macros) out.warnings.push(`"${name}" has no macros, so it counts as 0 kcal until they're added.`)
            out.ops.push({ kind: 'createMeal', fields, order: nextOrder++ })
            out.changes.push({ op: 'create', entity: 'Meal', key: name, after: { ...fields } })
            return
        }

        const existing = found[0]
        const current: Record<string, unknown> = {
            types: existing.types,
            macros: fullMacros(existing.macros),
            ingredients: existing.ingredients,
            batchOf: existing.batchOf ?? null,
            method: existing.method ?? [],
            notes: existing.notes || undefined,
        }
        const set: Partial<MealFields> = {}
        const before: Record<string, unknown> = {}
        for (const [field, value] of Object.entries(given) as [keyof MealFields, unknown][]) {
            if (sameJson(current[field], value)) continue
            ;(set as Record<string, unknown>)[field] = value
            before[field] = current[field] ?? null
        }
        // A rename, or the same name with different capitalisation: take the new spelling.
        const finalName = newName ?? name
        if (finalName !== existing.name) {
            set.name = finalName
            before.name = existing.name
        }
        if (Object.keys(set).length === 0) {
            out.warnings.push(`"${existing.name}" is already saved like that; nothing to change.`)
            return
        }
        out.ops.push({ kind: 'updateMeal', id: existing._id, set })
        out.changes.push({ op: 'update', entity: 'Meal', id: existing._id, key: existing.name, before, after: { ...set } })

        if (set.name || set.macros) {
            const planned = state.entries.filter((e) => e.meal === existing._id && e.status === 'planned' && !e.away)
            if (planned.length) {
                const macros = set.macros ?? fullMacros(existing.macros)
                const newName = set.name ?? existing.name
                out.ops.push({ kind: 'syncPlanned', meal: existing._id, name: newName, macros })
                out.changes.push({
                    op: 'update',
                    entity: 'MealPlanEntry',
                    key: `${planned.length} planned ${planned.length === 1 ? 'day' : 'days'} of "${existing.name}" (${planned.map((e) => e.date).sort()[0]} on)`,
                    before: { name: existing.name, macros: fullMacros(existing.macros) },
                    after: { name: newName, macros },
                })
                out.extra.plannedUpdated += planned.length
            }
        }
    })

    if (out.errors.length) return { ...out, ops: [], changes: [], extra: { plannedUpdated: 0 } }
    return out
}

// ---------------------------------------------------------------- adjust_plan_targets

export interface AdjustTargetsExtra {
    plan?: string
    effectiveFrom?: string
    before?: Targets
    after?: Targets
}

/**
 * A dated target change on a Plan, kept in its history the way the app keeps
 * it: days before `effective_from` are still judged against what they had. A
 * second change on the same day replaces the first.
 */
export function planTargetAdjustment(payload: unknown, state: NutritionState, opts: { today: string }): NutritionPlanOutput<AdjustTargetsExtra> {
    const empty = { errors: [] as ApplyError[], warnings: [] as string[], ops: [] as NutritionOp[], changes: [] as Change[], extra: {} as AdjustTargetsExtra }
    const { data, errors } = parse(AdjustTargetsInput, payload)
    if (!data) return { ...empty, errors }

    const fail = (path: string, message: string) => ({ ...empty, errors: [{ path, message }] })
    if (!isRealDate(data.effective_from)) return fail('effective_from', `${data.effective_from} is not a real date.`)
    if (data.targets.calories === undefined) return fail('targets.calories', 'Calories are required.')

    const found = state.plans.filter((p) => nameKey(p.name) === nameKey(data.plan))
    if (found.length === 0) {
        const names = state.plans.map((p) => `"${p.name}"`).join(', ')
        return fail('plan', `No Plan called "${data.plan}".${names ? ` Plans: ${names}.` : ' There are no Plans yet.'}`)
    }
    if (found.length > 1) return fail('plan', `${found.length} Plans are called "${data.plan}". Rename one in the app first.`)
    const plan: NutritionPlanDoc = found[0]
    if (data.effective_from < plan.startDate || data.effective_from > plan.endDate) {
        return fail('effective_from', `"${plan.name}" runs ${plan.startDate} to ${plan.endDate}; ${data.effective_from} is outside it.`)
    }

    const before = targetsOn(plan, data.effective_from)
    const after = cleanTargets({ ...before, ...data.targets })
    const out = { ...empty, extra: { plan: plan.name, effectiveFrom: data.effective_from, before, after } }
    if (sameJson(before, after)) {
        out.warnings.push(`"${plan.name}" already has those targets on ${data.effective_from}; nothing to change.`)
        return out
    }
    if (data.effective_from < opts.today) {
        out.warnings.push(`${data.effective_from} is in the past: days from then on will be judged against the new targets.`)
    }
    if ((plan.adjustments ?? []).some((a) => a.effectiveFrom === data.effective_from && a.targets)) {
        out.warnings.push(`This replaces the change already made for ${data.effective_from}.`)
    }
    if ((plan.adjustments ?? []).some((a) => a.targets && a.effectiveFrom > data.effective_from)) {
        out.warnings.push(`A later change on "${plan.name}" still takes over from its own date.`)
    }

    const revision: PlanAdjustmentDoc = {
        effectiveFrom: data.effective_from,
        targets: after,
        previous: before,
        ...(data.reason?.trim() ? { reason: data.reason.trim() } : {}),
        source: 'manual',
    }
    const kept = (plan.adjustments ?? []).filter((a) => a.effectiveFrom !== data.effective_from)
    const adjustments = [...kept, revision].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
    out.ops.push({ kind: 'setAdjustments', plan: plan._id, adjustments })
    out.changes.push({
        op: 'update',
        entity: 'NutritionPhase',
        id: plan._id,
        key: `${plan.name} from ${data.effective_from}`,
        before: { targets: before },
        after: { targets: after, ...(revision.reason ? { reason: revision.reason } : {}) },
    })
    return out
}

// ---------------------------------------------------------------- deletes

/** A planner entry as a delete lists it: date, slot, name and status. */
function entryChange(e: PlannerEntryDoc): Change {
    return {
        op: 'delete',
        entity: 'MealPlanEntry',
        id: e._id,
        key: `${label(e.date, e.slot)}: ${e.name} (${e.status})`,
        before: { date: e.date, slot: e.slot, meal: e.name, status: e.status, macros: e.macros, ...(e.extra ? { extra: true } : {}) },
    }
}

const ID_RE = /^[a-f0-9]{24}$/i

export interface DeleteMealsExtra {
    meals: string[]
    /** Planned entries removed with them. */
    plannedRemoved: number
    /** Eaten and skipped entries kept as history. */
    loggedKept: number
}

/**
 * Delete library meals, as the app's delete does: entries still only planned
 * go with them; eaten and skipped entries stay, with the name and macros they
 * were logged with. `state.entries` must hold every entry of the library's meals.
 */
export function planDeleteMeals(payload: unknown, state: NutritionState): NutritionPlanOutput<DeleteMealsExtra> {
    const extra = (): DeleteMealsExtra => ({ meals: [], plannedRemoved: 0, loggedKept: 0 })
    const empty = { errors: [] as ApplyError[], warnings: [] as string[], ops: [] as NutritionOp[], changes: [] as Change[], extra: extra() }
    const { data, errors } = parse(DeleteMealsInput, payload)
    if (!data) return { ...empty, errors }
    if (data.all && data.meals?.length) return { ...empty, errors: [{ path: 'all', message: 'Send either "meals" or "all": true, not both.' }] }
    if (!data.all && !data.meals?.length) return { ...empty, errors: [{ path: 'meals', message: 'Name the meals to delete, or send "all": true.' }] }

    const out = { ...empty, errors: [] as ApplyError[], extra: extra() }
    let chosen: MealDoc[]
    if (data.all) {
        chosen = [...state.meals]
        if (!chosen.length) out.warnings.push('The meal library is already empty.')
    } else {
        const index = mealIndex(state.meals)
        const picked = new Map<string, MealDoc>()
        data.meals!.forEach((ref, i) => {
            const path = `meals.${i}`
            const r = ref.trim()
            if (ID_RE.test(r)) {
                const m = state.meals.find((x) => x._id === r.toLowerCase())
                if (!m) out.errors.push({ path, message: `No library meal has the id ${r}.` })
                else picked.set(m._id, m)
                return
            }
            const found = index.get(nameKey(r)) ?? []
            if (found.length === 0) out.errors.push({ path, message: `No meal called "${r}" in the library.${suggest(state.meals, r)}` })
            else if (found.length > 1)
                out.errors.push({ path, message: `${found.length} library meals are called "${r}": name each by id (${found.map((m) => m._id).join(', ')}).` })
            else picked.set(found[0]._id, found[0])
        })
        if (out.errors.length) return { ...out, ops: [], changes: [], extra: extra() }
        chosen = [...picked.values()]
    }
    if (!chosen.length) return out

    const ids = new Set(chosen.map((m) => m._id))
    const planned = state.entries.filter((e) => e.meal && ids.has(e.meal) && e.status === 'planned' && !e.away)
    const logged = state.entries.filter((e) => e.meal && ids.has(e.meal) && e.status !== 'planned')

    for (const m of chosen) out.changes.push({ op: 'delete', entity: 'Meal', id: m._id, key: m.name, before: { ...m } })
    for (const e of [...planned].sort((a, b) => a.date.localeCompare(b.date))) out.changes.push(entryChange(e))
    out.ops.push({ kind: 'deleteMeals', ids: [...ids] })
    if (planned.length) out.ops.push({ kind: 'deleteEntries', ids: planned.map((e) => e._id) })

    if (logged.length) out.warnings.push(`${logged.length} eaten or skipped ${logged.length === 1 ? 'entry stays' : 'entries stay'} as history, with the name and macros logged.`)
    const menus = state.plans.filter((p) => (p.menu ?? []).some((x) => ids.has(x.meal)))
    if (menus.length) out.warnings.push(`The meal week of ${menus.map((p) => `"${p.name}"`).join(', ')} names some of these meals; those menu slots will be empty.`)
    out.extra = { meals: chosen.map((m) => m.name), plannedRemoved: planned.length, loggedKept: logged.length }
    return out
}

/** The most days clear_meal_planner clears at once. */
export const MAX_CLEAR_DAYS = 366

export interface ClearPlannerExtra {
    start?: string
    end?: string
    removed: number
    /** Away notes in the range, always left alone. */
    awayKept: number
    /** Eaten or skipped entries left because include_logged was not set. */
    loggedKept: number
}

/** Take entries off the meal planner between two dates (both included). `state.entries` holds that range. */
export function planClearPlanner(payload: unknown, state: NutritionState): NutritionPlanOutput<ClearPlannerExtra> {
    const extra = (): ClearPlannerExtra => ({ removed: 0, awayKept: 0, loggedKept: 0 })
    const empty = { errors: [] as ApplyError[], warnings: [] as string[], ops: [] as NutritionOp[], changes: [] as Change[], extra: extra() }
    const { data, errors } = parse(ClearMealPlannerInput, payload)
    if (!data) return { ...empty, errors }
    const fail = (path: string, message: string) => ({ ...empty, errors: [{ path, message }] })
    if (!isRealDate(data.start)) return fail('start', `${data.start} is not a real date.`)
    if (!isRealDate(data.end)) return fail('end', `${data.end} is not a real date.`)
    if (data.end < data.start) return fail('end', 'end is before start.')
    if (datesBetween(data.start, data.end).length > MAX_CLEAR_DAYS) return fail('end', `Clear at most ${MAX_CLEAR_DAYS} days at once.`)

    const slots = data.slots ? new Set(data.slots) : null
    const meal = data.meal ? nameKey(data.meal) : null
    const inScope = state.entries.filter(
        (e) => e.date >= data.start && e.date <= data.end && (!slots || slots.has(e.slot)) && (!meal || nameKey(e.name) === meal)
    )
    const away = inScope.filter((e) => e.away)
    const logged = inScope.filter((e) => !e.away && e.status !== 'planned')
    const removing = inScope
        .filter((e) => !e.away && (data.include_logged || e.status === 'planned'))
        .sort((a, b) => a.date.localeCompare(b.date) || MEAL_SLOT_ORDER[a.slot] - MEAL_SLOT_ORDER[b.slot] || a.order - b.order)

    const out = { ...empty, extra: { start: data.start, end: data.end, removed: removing.length, awayKept: away.length, loggedKept: data.include_logged ? 0 : logged.length } }
    if (away.length) out.warnings.push(`${away.length} away ${away.length === 1 ? 'note stays' : 'notes stay'}.`)
    if (!data.include_logged && logged.length)
        out.warnings.push(`${logged.length} eaten or skipped ${logged.length === 1 ? 'entry stays' : 'entries stay'}; send include_logged: true to remove ${logged.length === 1 ? 'it' : 'them'} too.`)
    if (data.include_logged && logged.length) out.warnings.push(`This removes ${logged.length} eaten or skipped ${logged.length === 1 ? 'entry' : 'entries'}: logged history.`)
    if (meal && !inScope.length) out.warnings.push(`Nothing called "${data.meal}" is on the planner in that range.`)
    if (!removing.length) return out
    out.changes = removing.map(entryChange)
    out.ops.push({ kind: 'deleteEntries', ids: removing.map((e) => e._id) })
    return out
}

const MEAL_SLOT_ORDER: Record<MealSlot, number> = { breakfast: 0, lunch: 1, dinner: 2, snack: 3 }

// ---------------------------------------------------------------- Plans

export interface CreatePlanExtra {
    plan?: string
}

/** Create a nutrition Plan. It may not overlap another Plan (dates inclusive). */
export function planCreatePlan(payload: unknown, state: NutritionState, opts: { today: string }): NutritionPlanOutput<CreatePlanExtra> {
    const empty = { errors: [] as ApplyError[], warnings: [] as string[], ops: [] as NutritionOp[], changes: [] as Change[], extra: {} as CreatePlanExtra }
    const { data, errors } = parse(CreatePlanInput, payload)
    if (!data) return { ...empty, errors }
    const fail = (path: string, message: string) => ({ ...empty, errors: [{ path, message }] })
    if (!isRealDate(data.start_date)) return fail('start_date', `${data.start_date} is not a real date.`)
    if (!isRealDate(data.end_date)) return fail('end_date', `${data.end_date} is not a real date.`)
    if (data.end_date < data.start_date) return fail('end_date', 'end_date is before start_date.')
    if (data.targets.calories === undefined) return fail('targets.calories', 'Calories are required.')
    const name = data.name.trim().replace(/\s+/g, ' ')
    const same = state.plans.find((p) => nameKey(p.name) === nameKey(name))
    if (same) return fail('name', `A Plan called "${same.name}" already exists.`)
    const overlap = overlapError(state.plans, data.start_date, data.end_date)
    if (overlap) return fail('start_date', overlap)
    const goal = goalFrom(data.goal, undefined)

    const fields: NewPlanFields = {
        name,
        kind: data.type,
        startDate: data.start_date,
        endDate: data.end_date,
        targets: cleanTargets(data.targets),
        ...(data.weekly_rate_kg !== undefined ? { weeklyRate: data.weekly_rate_kg } : {}),
        ...(data.goal?.mode ? { goalMode: data.goal.mode } : {}),
        ...(goal ? { goal } : {}),
        ...(data.training_days ? { strategy: strategyFrom(data.training_days, undefined)! } : {}),
        ...(data.notes?.trim() ? { notes: data.notes.trim() } : {}),
    }
    const out = { ...empty, extra: { plan: name } }
    out.warnings.push(...goalWarnings(data.type, fields))
    if (data.end_date < opts.today) out.warnings.push('The whole Plan is in the past.')
    if (data.weekly_rate_kg !== undefined) {
        const r = data.weekly_rate_kg
        if ((data.type === 'cut' && r > 0) || (data.type === 'gain' && r < 0))
            out.warnings.push(`A ${data.type} with ${r} kg a week: check the sign (negative is a loss).`)
    }
    out.ops.push({ kind: 'createPlan', fields })
    out.changes.push({ op: 'create', entity: 'NutritionPhase', key: name, after: { ...fields } })
    return out
}

export interface DeletePlanExtra {
    plan?: string
}

/** Delete a nutrition Plan. Meals and planner entries are not touched. */
export function planDeletePlan(payload: unknown, state: NutritionState): NutritionPlanOutput<DeletePlanExtra> {
    const empty = { errors: [] as ApplyError[], warnings: [] as string[], ops: [] as NutritionOp[], changes: [] as Change[], extra: {} as DeletePlanExtra }
    const { data, errors } = parse(DeletePlanInput, payload)
    if (!data) return { ...empty, errors }
    const found = state.plans.filter((p) => nameKey(p.name) === nameKey(data.plan))
    if (found.length === 0) {
        const names = state.plans.map((p) => `"${p.name}"`).join(', ')
        return { ...empty, errors: [{ path: 'plan', message: `No Plan called "${data.plan}".${names ? ` Plans: ${names}.` : ' There are no Plans.'}` }] }
    }
    if (found.length > 1) return { ...empty, errors: [{ path: 'plan', message: `${found.length} Plans are called "${data.plan}". Rename one in the app first.` }] }
    const plan = found[0]
    return {
        ...empty,
        extra: { plan: plan.name },
        ops: [{ kind: 'deletePlan', id: plan._id }],
        changes: [{ op: 'delete', entity: 'NutritionPhase', id: plan._id, key: `${plan.name} (${plan.startDate} to ${plan.endDate})`, before: { ...plan } }],
    }
}

// ── edit_nutrition_plan ──────────────────────────────────────────────────────

/** The error for dates that overlap another Plan, or null. Plans may not overlap (create and edit). */
export function overlapError(plans: NutritionPlanDoc[], start: string, end: string, exceptId?: string): string | null {
    const overlap = plans.find((p) => p._id !== exceptId && p.startDate <= end && p.endDate >= start)
    return overlap ? `It overlaps "${overlap.name}" (${overlap.startDate} to ${overlap.endDate}). Pick dates outside it, or move that Plan first.` : null
}

const GOAL_KEYS = {
    target_weight_kg: 'targetWeightKg',
    target_body_fat_pct: 'targetBodyFatPct',
    target_date: 'targetDate',
    start_weight_kg: 'startWeightKg',
    start_body_fat_pct: 'startBodyFatPct',
    protein_floor_g: 'proteinFloorG',
} as const

/** A goal as sent laid over the one there: a field sent sets it, null clears it. Undefined when nothing is left. */
function goalFrom(sent: z.infer<typeof PlanGoalInput> | undefined, current: PlanGoalDoc | undefined): PlanGoalDoc | undefined {
    const goal: PlanGoalDoc = { ...(current ?? {}) }
    delete goal._id
    for (const [k, field] of Object.entries(GOAL_KEYS)) {
        const v = sent?.[k as keyof typeof GOAL_KEYS]
        if (v === null) delete goal[field]
        else if (v !== undefined) (goal as Record<string, unknown>)[field] = v
    }
    return Object.values(goal).some((v) => v !== undefined && v !== null) ? goal : undefined
}

/** Training-day settings as sent laid over the ones there. */
function strategyFrom(sent: Partial<z.infer<typeof TrainingDaysInput>>, current: PlanStrategyDoc | undefined): PlanStrategyDoc {
    const base = current?.type === 'activity' ? current : undefined
    return {
        type: 'activity',
        hardKcal: sent.hard_kcal ?? base?.hardKcal ?? DEFAULT_HARD_KCAL,
        restKcal: sent.rest_kcal ?? base?.restKcal ?? DEFAULT_REST_KCAL,
        ...((sent.balance_week ?? base?.balanceWeek) ? { balanceWeek: true } : {}),
    }
}


function goalWarnings(kind: NutritionPlanDoc['kind'], p: { goal?: PlanGoalDoc; startDate: string; endDate: string }): string[] {
    const out: string[] = []
    const g = p.goal
    if (g?.targetDate && (g.targetDate < p.startDate || g.targetDate > p.endDate)) out.push(`The goal’s date ${g.targetDate} is outside the Plan (${p.startDate} to ${p.endDate}).`)
    if (g?.targetWeightKg && g.startWeightKg) {
        if (kind === 'cut' && g.targetWeightKg > g.startWeightKg) out.push('A cut aiming above its starting weight: check the figures.')
        if (kind === 'gain' && g.targetWeightKg < g.startWeightKg) out.push('A gain aiming below its starting weight: check the figures.')
    }
    return out
}

export interface EditPlanExtra {
    plan?: string
}

/**
 * Edit a nutrition Plan: only the fields sent change. Dates may not overlap
 * another Plan, and may not leave a dated target change outside the Plan (it
 * would stop applying without saying so). Targets change through
 * adjust_plan_targets, which keeps their history.
 */
export function planEditPlan(payload: unknown, state: NutritionState, opts: { today: string }): NutritionPlanOutput<EditPlanExtra> {
    const empty = { errors: [] as ApplyError[], warnings: [] as string[], ops: [] as NutritionOp[], changes: [] as Change[], extra: {} as EditPlanExtra }
    const { data, errors } = parse(EditPlanInput, payload)
    if (!data) return { ...empty, errors }
    const fail = (path: string, message: string) => ({ ...empty, errors: [{ path, message }] })
    const found = state.plans.filter((p) => nameKey(p.name) === nameKey(data.plan) || p._id === data.plan)
    if (found.length === 0) {
        const names = state.plans.map((p) => `"${p.name}"`).join(', ')
        return fail('plan', `No Plan called "${data.plan}".${names ? ` Plans: ${names}.` : ' There are no Plans.'}`)
    }
    if (found.length > 1) return fail('plan', `${found.length} Plans are called "${data.plan}": name one by id (${found.map((p) => p._id).join(', ')}).`)
    const plan = found[0]

    for (const k of ['start_date', 'end_date', 'goal.target_date'] as const) {
        const v = k === 'goal.target_date' ? data.goal?.target_date : data[k]
        if (v && !isRealDate(v)) return fail(k, `${v} is not a real date.`)
    }
    const start = data.start_date ?? plan.startDate
    const end = data.end_date ?? plan.endDate
    if (end < start) return fail('end_date', `The Plan would end (${end}) before it starts (${start}).`)
    const overlap = overlapError(state.plans, start, end, plan._id)
    if (overlap) return fail(data.start_date ? 'start_date' : 'end_date', overlap)
    const stranded = (plan.adjustments ?? []).filter((a) => a.effectiveFrom < start || a.effectiveFrom > end)
    if (stranded.length)
        return fail(
            data.start_date && stranded.some((a) => a.effectiveFrom < start) ? 'start_date' : 'end_date',
            `The Plan has a target change from ${stranded.map((a) => a.effectiveFrom).join(', ')}, which the new dates leave outside it. Keep the dates around it.`
        )
    if (data.name) {
        const name = data.name.trim().replace(/\s+/g, ' ')
        const clash = state.plans.find((p) => p._id !== plan._id && nameKey(p.name) === nameKey(name))
        if (clash) return fail('name', `A Plan called "${clash.name}" already exists.`)
    }

    const next: Record<string, unknown> = {
        name: data.name ? data.name.trim().replace(/\s+/g, ' ') : plan.name,
        kind: data.type ?? plan.kind,
        startDate: start,
        endDate: end,
        weeklyRate: data.weekly_rate_kg === undefined ? plan.weeklyRate : (data.weekly_rate_kg ?? undefined),
        notes: data.notes === undefined ? plan.notes : data.notes?.trim() || undefined,
        goalMode: data.goal === null ? undefined : (data.goal?.mode ?? plan.goalMode),
        goal: data.goal === null ? undefined : data.goal === undefined ? plan.goal : goalFrom(data.goal, plan.goal),
        strategy: data.training_days === null ? undefined : data.training_days === undefined ? plan.strategy : strategyFrom(data.training_days, plan.strategy),
    }
    const now: Record<string, unknown> = { name: plan.name, kind: plan.kind, startDate: plan.startDate, endDate: plan.endDate, weeklyRate: plan.weeklyRate, notes: plan.notes, goalMode: plan.goalMode, goal: plan.goal, strategy: plan.strategy }
    const set: Record<string, unknown> = {}
    const unset: string[] = []
    const before: Record<string, unknown> = {}
    const after: Record<string, unknown> = {}
    const canon = (v: unknown) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter(([k, y]) => y !== undefined && y !== null && k !== '_id').sort(([a], [b]) => a.localeCompare(b))) : x))
    for (const k of Object.keys(next)) {
        if (canon(next[k] ?? null) === canon(now[k] ?? null)) continue
        before[k] = now[k] ?? null
        after[k] = next[k] ?? null
        if (next[k] === undefined) unset.push(k)
        else set[k] = next[k]
    }
    const out = { ...empty, extra: { plan: (next.name as string) } }
    if (!unset.length && !Object.keys(set).length) {
        out.warnings.push(`"${plan.name}" is already like that.`)
        return out
    }
    out.warnings.push(...goalWarnings(next.kind as NutritionPlanDoc['kind'], { goal: next.goal as PlanGoalDoc | undefined, startDate: start, endDate: end }))
    if (start < plan.startDate && start < opts.today) out.warnings.push(`Days from ${start} are in the past: they will be judged against this Plan’s targets.`)
    out.ops.push({ kind: 'updatePlan', id: plan._id, set, unset })
    out.changes.push({ op: 'update', entity: 'NutritionPhase', id: plan._id, key: plan.name, before, after })
    return out
}
