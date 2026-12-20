import type { z } from 'zod'
import { countChanges, type ApplyError, type ApplyResult, type Change } from '../diff'
import { AdjustTargetsInput, PlanMealsInput, SaveMealsInput } from './schema'
import {
    addMacros,
    cleanTargets,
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
    type PlannerEntryDoc,
    type Targets,
} from './state'

/**
 * The pure planners behind the nutrition write tools: read the payload, check
 * it against the current state, and return the ops to run plus the change list
 * to show. Nothing here writes. None of these ever removes anything.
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
        // Same name, different capitalisation: take the new spelling.
        if (name !== existing.name) {
            set.name = name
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
