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

/**
 * The level field for an imported item, or nothing when the file doesn't give
 * one, so re-importing over an existing item keeps the level already set.
 */
export function readLevel(item: Record<string, unknown>): { level?: WorkoutLevel | null } {
    const level = toLevel(item.level)
    return level === undefined ? {} : { level }
}

/** What a session is to the week beyond training: a match, or club training. Always a hard day for nutrition. */
export const SESSION_DAY_ROLES = ['match', 'club'] as const
export type SessionDayRole = (typeof SESSION_DAY_ROLES)[number]

/** Read a day role as toLevel reads a level: known (any case) kept, null or "" clears, else not sent. */
export function toDayRole(v: unknown): SessionDayRole | null | undefined {
    if (v === null || v === '') return null
    if (typeof v !== 'string') return undefined
    const key = v.trim().toLowerCase()
    return (SESSION_DAY_ROLES as readonly string[]).includes(key) ? (key as SessionDayRole) : undefined
}

/** The day-role field for an imported session, or nothing when the file doesn't give one. */
export function readDayRole(item: Record<string, unknown>): { dayRole?: SessionDayRole | null } {
    const dayRole = toDayRole(item.dayRole)
    return dayRole === undefined ? {} : { dayRole }
}
