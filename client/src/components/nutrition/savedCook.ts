import type { CookPlan, DoneAt } from '../../lib/cookPlan'

/**
 * The cooking session under way, kept on this device: the plan as it was when
 * you started (so editing the planner mid-cook doesn't move the steps) and when
 * each step was done.
 */
export interface SavedSession {
    /** First day of the stretch being cooked. */
    from: string
    plan: CookPlan
    done: DoneAt
    startedAt: number
}

const KEY = 'nutrition.cookSession'
/** After this it's a session someone forgot to finish. */
const STALE = 12 * 60 * 60 * 1000

export function loadSession(from: string): SavedSession | null {
    try {
        const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SavedSession | null
        if (!saved || saved.from !== from || !saved.plan?.steps?.length || !saved.done) return null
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
