/** How hard a strength workout or cardio session is, chosen by the user. */
export const WORKOUT_LEVELS = ['easy', 'moderate', 'hard'] as const
export type WorkoutLevel = (typeof WORKOUT_LEVELS)[number]

/**
 * Read a level from a request or import body. A known level (any case) is kept;
 * null or "" clears it; anything else reads as "not sent" (undefined).
 */
export function toLevel(v: unknown): WorkoutLevel | null | undefined {
    if (v === null || v === '') return null
    if (typeof v !== 'string') return undefined
    const key = v.trim().toLowerCase()
    return (WORKOUT_LEVELS as readonly string[]).includes(key) ? (key as WorkoutLevel) : undefined
}
