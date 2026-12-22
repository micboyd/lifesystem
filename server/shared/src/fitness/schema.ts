import { z } from 'zod'
import { DateString } from '../nutrition/schema'

/**
 * Tool inputs for the fitness MCP tools. They check
 * shape; the server checks meaning (does the item exist, is a name shared by
 * two items) and explains every problem.
 */

export const FITNESS_PARTS = ['morning', 'afternoon', 'evening'] as const
export const FITNESS_FLAG_COLOURS = ['coral', 'amber', 'emerald', 'sky', 'violet', 'slate'] as const
export const FITNESS_LIBRARY_SCOPES = ['strength', 'conditioning', 'both'] as const

/** An item named by its id (from a read tool) or its name, matched ignoring case. */
export const ItemRef = z.string().min(1).max(200)

const libraryItem = z.object({ name: z.string().min(1).max(200) }).passthrough()

export const SaveFitnessLibraryInput = z.object({
    exercises: z.array(libraryItem).max(200).optional(),
    workouts: z.array(libraryItem).max(100).optional(),
    categories: z.array(libraryItem).max(5).optional(),
    sessions: z.array(libraryItem).max(100).optional(),
    mode: z.enum(['add', 'merge']).default('merge'),
})
export type SaveFitnessLibraryInputT = z.infer<typeof SaveFitnessLibraryInput>

export const PlannerAdd = z.object({
    date: DateString,
    part: z.enum(FITNESS_PARTS).default('morning'),
    workout: ItemRef.optional().describe('A strength workout: its id or name.'),
    session: ItemRef.optional().describe('Instead of workout: a conditioning session, by id or name.'),
})

export const PlannerUpdate = z.object({
    id: z.string().min(1).describe('The planner entry id, from get_fitness_planner.'),
    date: DateString.optional().describe('Move it to this day (it goes to the end of the slot).'),
    part: z.enum(FITNESS_PARTS).optional().describe('Move it to this part of the day.'),
    skipped: z.boolean().optional().describe('Mark it deliberately skipped (it stays on the plan), or unskip it.'),
    skip_reason: z.string().max(280).optional(),
    ignore_clash: z.boolean().optional().describe('Silence the calendar-clash warning for it.'),
    ignore_overload: z.boolean().optional().describe('Silence the doubled-up-slot warning for it.'),
})

export const PlannerNote = z.object({
    scope: z.enum(['day', 'week']),
    date: DateString.describe('The day, or for a week note the week’s Monday.'),
    color: z.enum(FITNESS_FLAG_COLOURS).optional().describe('Flag colour. Defaults to coral.'),
    label: z.string().max(80).optional(),
    remove: z.boolean().optional().describe('true: take this day’s or week’s note off.'),
})

export const EditFitnessPlannerInput = z.object({
    add: z.array(PlannerAdd).max(150).optional(),
    update: z.array(PlannerUpdate).max(150).optional(),
    remove: z.array(z.string().min(1)).max(300).optional().describe('Planner entry ids to take off the planner.'),
    notes: z.array(PlannerNote).max(60).optional(),
})
export type EditFitnessPlannerInputT = z.infer<typeof EditFitnessPlannerInput>

export const DeleteFitnessItemsInput = z.object({
    exercises: z.array(ItemRef).max(300).optional(),
    workouts: z.array(ItemRef).max(300).optional(),
    sessions: z.array(ItemRef).max(300).optional(),
    categories: z.array(ItemRef).max(5).optional(),
})
export type DeleteFitnessItemsInputT = z.infer<typeof DeleteFitnessItemsInput>
