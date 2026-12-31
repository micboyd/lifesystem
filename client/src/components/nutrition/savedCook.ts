import type { CookPlan, Done } from '../../lib/cookPlan'

/**
 * The cooking session under way, kept on this device: the plan as it was when
 * you started (so editing the planner mid-cook doesn't move the steps) and which
 * steps are done.
 */
export interface SavedSession {
    /** The week being cooked: its Monday. */
    from: string
    /** When the week's cooking is split, the days this cook feeds. */
    batch?: { from: string; to: string }
    plan: CookPlan
    done: Done
    /** Ingredients ticked as got out, by their place in the list. */
    got?: number[]
    startedAt: number
}

const KEY = 'nutrition.cookSession'
/** After this it's a session someone forgot to finish. */
const STALE = 12 * 60 * 60 * 1000

export function loadSession(): SavedSession | null {
    try {
        const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SavedSession | null
        if (!saved?.from || !saved.plan?.steps?.length || !saved.done) return null
        return Date.now() - saved.startedAt < STALE ? saved : null
    } catch {
        return null
    }
}

export function saveSession(session: SavedSession) {
    try {
        localStorage.setItem(KEY, JSON.stringify(session))
    } catch {
        // Storage full or blocked: the session still works, it just won't survive a reload.
    }
}

export function clearSession() {
    try {
        localStorage.removeItem(KEY)
    } catch {
        // Nothing saved to clear.
    }
}
