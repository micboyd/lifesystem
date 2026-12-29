import { z } from 'zod'
import { DateString } from '../nutrition/schema'

/**
 * Tool inputs for the fitness MCP tools. They check
 * shape; the server checks meaning (does the item exist, is a name shared by
 * two items) and explains every problem.
 */

export const FITNESS_PARTS = ['morning', 'afternoon', 'evening'] as const
export const FITNESS_FLAG_COLOURS = ['coral', 'amber', 'emerald', 'sky', 'violet', 'slate'] as const
export const FITNESS_LOCATION_COLOURS = ['blue', 'green', 'rust', 'purple', 'teal', 'red', 'gold', 'grey'] as const
/** At most this many training locations: one for each colour. */
export const MAX_FITNESS_LOCATIONS = FITNESS_LOCATION_COLOURS.length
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

/** Most planner entries one call may add, once repeats are expanded. */
export const MAX_PLANNER_ADDS = 400

export const PlannerRepeat = z.object({
    every_weeks: z.number().int().min(1).max(12).default(1).describe('1 for weekly, 2 for every other week.'),
    until: DateString.describe('The last day it may fall on, inclusive.'),
    except: z.array(DateString).max(200).optional().describe('Days to leave out, e.g. a holiday week’s Tuesday.'),
})

export const PlannerAdd = z.object({
    date: DateString.describe('The day, or with repeat the first day.'),
    part: z.enum(FITNESS_PARTS).default('morning'),
    workout: ItemRef.optional().describe('A strength workout: its id or name.'),
    session: ItemRef.optional().describe('Instead of workout: a conditioning session, by id or name.'),
    plan: ItemRef.optional().describe('A training plan, by id or name: the entry joins its schedule, so re-applying the plan keeps it.'),
    location: ItemRef.optional().describe('Where it’s done: a location’s id or name. Left out, it goes where that item is usually done, if known.'),
    repeat: PlannerRepeat.optional().describe('Place it again every so many weeks on the same weekday.'),
})

export type PlannerAddT = z.infer<typeof PlannerAdd>

const ItemSwap = z.object({
    workout: ItemRef.optional(),
    session: ItemRef.optional(),
})

export const PlannerUpdate = z.object({
    id: z.string().min(1).describe('The planner entry id, from get_fitness_planner.'),
    date: DateString.optional().describe('Move it to this day (it goes to the end of the slot).'),
    part: z.enum(FITNESS_PARTS).optional().describe('Move it to this part of the day.'),
    skipped: z.boolean().optional().describe('Mark it deliberately skipped (it stays on the plan), or unskip it.'),
    skip_reason: z.string().max(280).optional(),
    ignore_clash: z.boolean().optional().describe('Silence the calendar-clash warning for it.'),
    ignore_overload: z.boolean().optional().describe('Silence the doubled-up-slot warning for it.'),
    replace: ItemSwap.optional().describe('Swap in another workout or session on the same day and slot; it keeps its plan.'),
    location: ItemRef.nullable().optional().describe('Where it’s done: a location’s id or name, or null for none.'),
    plan: ItemRef.nullable().optional().describe('Attach it to a training plan (id or name), or null to detach it from its plan.'),
})

export const PlannerNote = z.object({
    scope: z.enum(['day', 'week']),
    date: DateString.describe('The day, or for a week note the week’s Monday.'),
    color: z.enum(FITNESS_FLAG_COLOURS).optional().describe('Flag colour. Defaults to coral.'),
    label: z.string().max(80).optional(),
    remove: z.boolean().optional().describe('true: take this day’s or week’s note off.'),
})

export const PlannerLocation = z.object({
    location: ItemRef.describe('A location’s id or name, ignoring case. A name not in use yet adds it.'),
    rename: z.string().trim().min(1).max(40).optional().describe('Its new name.'),
    color: z.enum(FITNESS_LOCATION_COLOURS).optional().describe('The colour of its pill on the planner. A new one takes the first unused colour.'),
    remove: z.boolean().optional().describe('true: delete the location. Entries there are left without one, past ones included.'),
})

export const EditFitnessPlannerInput = z.object({
    add: z.array(PlannerAdd).max(MAX_PLANNER_ADDS).optional().describe(`At most ${MAX_PLANNER_ADDS} entries once repeats are expanded. Sending the same add again places nothing new, even where an entry has since been moved or swapped.`),
    update: z.array(PlannerUpdate).max(MAX_PLANNER_ADDS).optional(),
    remove: z.array(z.string().min(1)).max(300).optional().describe('Planner entry ids to take off the planner.'),
    notes: z.array(PlannerNote).max(60).optional(),
    locations: z.array(PlannerLocation).max(20).optional().describe(`The places the user trains, at most ${MAX_FITNESS_LOCATIONS}. Applied first, so add and update can name one added or renamed here.`),
})
export type EditFitnessPlannerInputT = z.infer<typeof EditFitnessPlannerInput>

export const DeleteFitnessItemsInput = z.object({
    exercises: z.array(ItemRef).max(300).optional(),
    workouts: z.array(ItemRef).max(300).optional(),
    sessions: z.array(ItemRef).max(300).optional(),
    categories: z.array(ItemRef).max(5).optional(),
})
export type DeleteFitnessItemsInputT = z.infer<typeof DeleteFitnessItemsInput>

// ---------------------------------------------------------------- training plans

export const GetTrainingPlansInput = z.object({
    plan: ItemRef.optional().describe('One plan, by id or name. Leave out for every plan.'),
    schedule: z.boolean().default(false).describe('Include each plan’s day-by-day schedule.'),
})
export type GetTrainingPlansInputT = z.infer<typeof GetTrainingPlansInput>

const Text = z.string().max(2000)

export const PhaseInput = z.object({
    name: z.string().min(1).max(120).describe('Matched ignoring case: a phase that exists is edited, a new name is added.'),
    start: DateString.optional(),
    end: DateString.optional(),
    focus: Text.optional(),
    strength: Text.optional(),
    conditioning: Text.optional(),
    recovery_priority: Text.optional(),
    remove: z.boolean().optional().describe('true: take this phase off the plan.'),
})

export const LoadInput = z.object({
    exercise: ItemRef.describe('A library exercise, by id or name.'),
    from: DateString.optional().describe('The first day it applies. Or give phase.'),
    to: DateString.optional().describe('The last day it applies; leave out to run until the next load or the plan’s end.'),
    phase: z.string().min(1).max(120).optional().describe('Instead of from and to: the phase’s dates.'),
    weight_kg: z.number().min(0).max(1000).nullable().optional(),
    sets: z.number().int().min(1).max(50).nullable().optional(),
    reps: z.number().int().min(1).max(200).nullable().optional(),
    notes: z.string().max(400).nullable().optional(),
    remove: z.boolean().optional().describe('true: take the load for this exercise and start day off.'),
})

export const SaveTrainingPlanInput = z.object({
    plan: ItemRef.optional().describe('The plan to edit, by id or name. Leave out, or give a new name, to make one.'),
    name: z.string().min(1).max(200).optional().describe('A new plan’s name, or a new name for the plan.'),
    start: DateString.optional(),
    end: DateString.optional(),
    goal: Text.nullable().optional().describe('What the plan is for, in a line or two.'),
    phases: z.array(PhaseInput).max(30).optional().describe('Merged by name; fields left out keep their value.'),
    loads: z.array(LoadInput).max(400).optional().describe('Merged by exercise and start day; fields left out keep their value, null clears one.'),
    readiness_rules: z.array(z.string().min(1).max(400)).max(30).optional().describe('Replaces the list.'),
    sessions: z.array(PlannerAdd.omit({ plan: true })).max(MAX_PLANNER_ADDS).optional().describe(`Workouts and conditioning sessions to put on the plan and the planner, each on a day or repeating. At most ${MAX_PLANNER_ADDS} entries once repeats are expanded. Adds only: one already placed isn’t placed twice.`),
})
export type SaveTrainingPlanInputT = z.infer<typeof SaveTrainingPlanInput>

export const DeleteTrainingPlanInput = z.object({
    plan: ItemRef.describe('The plan to delete, by id or name.'),
    keep_completed: z.boolean().default(true).describe('true (default): sessions already done stay on the planner, no longer tied to a plan. false: they go too. Logs always stay.'),
})
export type DeleteTrainingPlanInputT = z.infer<typeof DeleteTrainingPlanInput>
