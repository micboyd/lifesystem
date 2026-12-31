import { MAX_COOK_DAYS } from '../../lib/cookPlan'

const KEY = 'nutrition.cookDays'

/**
 * The days the week's cooking is split across, as days on from the Sunday before
 * it (see cookBatches). Kept on this device; Sunday alone till you say. The Cook
 * tab sets them and the shopping list follows.
 */
export function loadCookDays(): number[] {
    try {
        const saved = JSON.parse(localStorage.getItem(KEY) ?? '[0]') as unknown
        const days = Array.isArray(saved) ? saved.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6) : []
        return days.length ? days.slice(0, MAX_COOK_DAYS) : [0]
    } catch {
        return [0]
    }
}

export function saveCookDays(days: number[]) {
    try {
        localStorage.setItem(KEY, JSON.stringify(days))
    } catch {
        // It still splits, it just won't be remembered.
    }
}
