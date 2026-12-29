import { useCallback, useEffect, useState } from 'react'
import { listPlanEntries } from '../../services/mealPlan'
import { addDays } from '../../lib/calendar'
import type { MealPlanEntry } from '../../types'

/** Calls `fn` when you come back to the app: the planner may have changed on another device. */
export function useOnReturn(fn: () => void) {
    useEffect(() => {
        const back = () => {
            if (document.visibilityState === 'visible') fn()
        }
        document.addEventListener('visibilitychange', back)
        return () => document.removeEventListener('visibilitychange', back)
    }, [fn])
}

/** The planner for `week` (its Monday). `entries` is null until that week's have been read. */
export function useWeekEntries(week: string): { entries: MealPlanEntry[] | null; failed: boolean; retry: () => void } {
    const [held, setHeld] = useState<{ week: string; entries: MealPlanEntry[] | null }>({ week: '', entries: null })
    const [reads, setReads] = useState(0)
    const retry = useCallback(() => setReads((n) => n + 1), [])
    useEffect(() => {
        let live = true
        listPlanEntries(week, addDays(week, 6))
            .then((entries) => live && setHeld({ week, entries }))
            // A failed re-read keeps what's already showing.
            .catch(() => live && setHeld((h) => (h.week === week && h.entries ? h : { week, entries: null })))
        return () => {
            live = false
        }
    }, [week, reads])
    useOnReturn(retry)
    const current = held.week === week
    return { entries: current ? held.entries : null, failed: current && !held.entries, retry }
}
