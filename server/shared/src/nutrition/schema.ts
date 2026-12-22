import { z } from 'zod'
import { DATE_RE, MEAL_SLOTS } from './state'

/**
 * Tool inputs for the nutrition MCP tools (Claude sees them as JSON Schema).
 * They check shape; the planners check meaning (does the meal exist, is the
 * date in the Plan) and explain every problem.
 */
export const DateString = z.string().regex(DATE_RE, 'Use "YYYY-MM-DD".')
export const MealSlotSchema = z.enum(MEAL_SLOTS)

const macro = z.number().min(0)
export const MacrosInput = z.object({
    calories: macro.optional().describe('kcal'),
    protein: macro.optional().describe('grams'),
    carbs: macro.optional().describe('grams'),
    fat: macro.optional().describe('grams'),
})

export const Placement = z.object({
    date: DateString,
    slot: MealSlotSchema,
    meal: z.string().min(1).optional().describe('A meal library name (matched ignoring case). Its macros are copied.'),
    name: z.string().min(1).max(120).optional().describe('Instead of "meal": a one-off that is not in the library.'),
    macros: MacrosInput.optional().describe('A one-off’s macros.'),
})

export const PlanMealsInput = z.object({
    placements: z.array(Placement).min(1).max(150),
})
export type PlanMealsInputT = z.infer<typeof PlanMealsInput>

export const MealInput = z.object({
    name: z.string().min(1).max(120).describe('Matched to the library ignoring case: an existing name is edited, a new one added.'),
    newName: z.string().min(1).max(120).optional().describe('Rename the existing meal "name" to this. Its planned days take the new name.'),
    types: z.array(MealSlotSchema).optional().describe('Which slots it is for.'),
    macros: MacrosInput.optional().describe('One serving’s macros (a tray: one box’s).'),
    ingredients: z
        .array(z.object({ name: z.string().min(1), grams: z.number().min(0).default(0), items: z.number().min(0).optional() }))
        .optional()
        .describe('One serving’s ingredients (a tray: the whole tray’s). What the shopping list buys.'),
    method: z.array(z.string()).max(50).optional().describe('Recipe steps, in order.'),
    notes: z.string().max(2000).optional(),
    batchOf: z.number().int().min(2).max(20).nullable().optional().describe('A tray: how many boxes it makes. null makes it a single meal.'),
})

export const SaveMealsInput = z.object({
    meals: z.array(MealInput).min(1).max(50),
})
export type SaveMealsInputT = z.infer<typeof SaveMealsInput>

export const AdjustTargetsInput = z.object({
    plan: z.string().min(1).describe('The Plan’s name (matched ignoring case).'),
    effective_from: DateString.describe('First day the new targets apply. Earlier days keep the targets they had.'),
    targets: MacrosInput.describe('The new daily targets. Calories are required; a macro left out keeps the figure in force that day.'),
    reason: z.string().max(400).optional().describe('Why, in a sentence. Shown in the Plan’s history.'),
})
export type AdjustTargetsInputT = z.infer<typeof AdjustTargetsInput>

export const DeleteMealsInput = z.object({
    meals: z.array(z.string().min(1).max(120)).min(1).max(500).optional().describe('Library meal names (matched ignoring case), or ids from get_meal_library.'),
    all: z.boolean().optional().describe('true: delete every meal in the library. Leave "meals" out.'),
})
export type DeleteMealsInputT = z.infer<typeof DeleteMealsInput>

export const ClearMealPlannerInput = z.object({
    start: DateString.describe('First day, inclusive.'),
    end: DateString.describe('Last day, inclusive.'),
    slots: z.array(MealSlotSchema).min(1).optional().describe('Only these slots. Leave out for every slot.'),
    meal: z.string().min(1).max(120).optional().describe('Only entries with this name (ignoring case).'),
    include_logged: z.boolean().default(false).describe('true: also remove eaten and skipped entries. By default only planned ones go.'),
})
export type ClearMealPlannerInputT = z.infer<typeof ClearMealPlannerInput>

export const NUTRITION_PLAN_KINDS = ['cut', 'maintain', 'gain'] as const

export const CreatePlanInput = z.object({
    name: z.string().min(1).max(120),
    type: z.enum(NUTRITION_PLAN_KINDS),
    start_date: DateString,
    end_date: DateString.describe('Last day, inclusive.'),
    targets: MacrosInput.describe('Daily targets. Calories are required.'),
    weekly_rate_kg: z.number().min(-2).max(2).optional().describe('Intended change in kg per week, e.g. -0.5 for a cut.'),
    notes: z.string().max(2000).optional(),
})
export type CreatePlanInputT = z.infer<typeof CreatePlanInput>

export const DeletePlanInput = z.object({
    plan: z.string().min(1).max(120).describe('The Plan’s name (matched ignoring case).'),
})
export type DeletePlanInputT = z.infer<typeof DeletePlanInput>
