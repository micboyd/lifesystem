import { z } from 'zod'
import { DateString } from '../nutrition/schema'
import { ItemRef } from '../fitness/schema'
import { parseTime } from '../judging/fitnessGoals'

/** Tool inputs for save_fitness_logs and get_personal_bests. */

/** The app's workout feel scale (models/WorkoutLog). */
export const LOG_FEELS = ['easy', 'good', 'hard', 'max', 'bad'] as const

const LoggedSet = z.object({
    weight_kg: z.number().min(0).max(1000).optional(),
    reps: z.number().int().min(0).max(1000).optional(),
})

const ExerciseSets = z.object({
    exercise: z.string().min(1).max(200).describe('A line of the workout, by exercise name (ignoring case).'),
    sets: z.array(LoggedSet).max(30),
})

/** "25", "25:30" or "1:05:30" → seconds; or a number of seconds. */
export const RunTime = z.union([z.string().regex(/^\d{1,3}(:\d{2}){0,2}$/, 'Write the time as minutes, mm:ss or h:mm:ss.'), z.number().int().min(1)])

export const LogAdd = z.object({
    date: DateString,
    workout: ItemRef.optional().describe('A strength workout, by id or name: its lines are copied into the log, as the app does.'),
    session: ItemRef.optional().describe('Instead of workout: a conditioning session, by id or name.'),
    name: z.string().min(1).max(200).optional().describe('A conditioning log with no session, e.g. "Parkrun".'),
    duration_min: z.number().min(0).max(1440).optional(),
    distance_km: z.number().positive().max(1000).optional().describe('A run’s distance.'),
    time: RunTime.optional().describe('A run’s time: mm:ss, h:mm:ss, or seconds.'),
    rpe: z.number().int().min(1).max(10).optional(),
    feel: z.enum(LOG_FEELS).optional().describe('Strength only.'),
    notes: z.string().max(2000).optional(),
    sets: z.array(ExerciseSets).max(40).optional().describe('Strength only: what was lifted, by exercise.'),
})

export const LogUpdate = z.object({
    id: z.string().min(1).describe('The log id, from get_fitness_planner.'),
    date: DateString.optional(),
    duration_min: z.number().min(0).max(1440).optional(),
    distance_km: z.number().positive().max(1000).nullable().optional(),
    time: RunTime.nullable().optional(),
    rpe: z.number().int().min(1).max(10).nullable().optional(),
    feel: z.enum(LOG_FEELS).nullable().optional(),
    notes: z.string().max(2000).nullable().optional(),
    sets: z.array(ExerciseSets).max(40).optional().describe('Strength only: replaces the sets of each exercise named.'),
})

export const SaveFitnessLogsInput = z.object({
    add: z.array(LogAdd).max(100).optional(),
    update: z.array(LogUpdate).max(100).optional(),
    remove: z.array(z.string().min(1)).max(100).optional().describe('Log ids to delete. A run linked from the watch is let go, not deleted.'),
})
export type SaveFitnessLogsInputT = z.infer<typeof SaveFitnessLogsInput>

export const GetPersonalBestsInput = z.object({
    exercise: z.string().min(1).max(200).optional().describe('One exercise, by name. Leave out for every exercise.'),
    since: DateString.optional().describe('Only count logs from this day on.'),
})

/** A run time as sent: "25:30" (read as the app reads one) or seconds. */
export function runSeconds(t: string | number): number {
    return typeof t === 'number' ? t : Math.round((parseTime(t) ?? 0) * 60)
}
