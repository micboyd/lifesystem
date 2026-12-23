import { useCallback, useEffect, useState } from 'react'
import { addToShopping, getShopping } from '../../services/shopping'
import { listPlanEntries } from '../../services/mealPlan'
import { trayOf } from '../../lib/shopping'
import { addDays, formatWeekRange, todayKey } from '../../lib/calendar'
import { mondayOf } from './NutritionPlanner'
import { useToast } from '../../context/ToastContext'
import type { ShoppingGroup, ShoppingList } from '../../types'

/**
 * The shopping list's shared pieces: the hook that holds it (shared by the
 * Meals tab's "Add to shopping" and the Shopping list tab) and a couple of
 * labels. The tab itself is ShoppingTab.tsx.
 */

export type ShopKind = 'meal'

const EMPTY: ShoppingList = { groups: [], ticked: [] }

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * `week`'s list (its Monday), and adding to it from anywhere. A tray goes on a
 * whole tray at a time. A list answered for another week is dropped, so a
 * slow reply can't show last week's list on this one.
 */
export function useShopping(week: string) {
    const toast = useToast()
    // The last list read, with its week ('' until the first one arrives).
    const [held, setHeld] = useState<ShoppingList & { week: string }>({ ...EMPTY, week: '' })
    const list: ShoppingList = held.week === week ? held : EMPTY
    const setList = useCallback((next: ShoppingList) => setHeld({ ...next, week: next.week ?? week }), [week])
    useEffect(() => {
        let live = true
        getShopping(week)
            .then((next) => live && setHeld({ ...next, week }))
            .catch(() => {})
        return () => {
            live = false
        }
    }, [week])

    const add = useCallback(
        async (kind: ShopKind, id: string, name: string, batchOf?: number | null) => {
            const tray = batchOf && batchOf > 1 ? batchOf : null
            try {
                const next = await addToShopping(week, kind, id, tray ?? 1)
                setList(next)
                const g = next.groups.find((x) => x.ref === id)
                const where = `the shopping list${week === mondayOf(todayKey()) ? '' : ` for ${formatWeekRange(week, addDays(week, 6))}`}`
                toast.show(g ? `${name}: ${countLabel(g)} on ${where}.` : `Added ${name} to ${where}.`)
            } catch {
                toast.show('Could not add that to the shopping list.', 'danger')
            }
        },
        [toast, week, setList]
    )

    /** `list` is `week`'s, read from the server (not the blank shown while it loads). */
    const ready = held.week === week
    return { list, setList, add, ready }
}

/**
 * The meals on the planner for `week` (its Monday, Mon–Sun), one portion per
 * planned slot — skipped ones and away notes left out — as the shopping list
 * counts them.
 */
export async function plannedMeals(week: string): Promise<{ id: string; count: number }[]> {
    const counts = new Map<string, number>()
    for (const e of await listPlanEntries(week, addDays(week, 6))) {
        if (!e.meal || e.away || e.status === 'skipped') continue
        counts.set(e.meal, (counts.get(e.meal) ?? 0) + 1)
    }
    return [...counts].map(([id, count]) => ({ id, count }))
}

/** "7 portions" — a tray meal's are its boxes. */
export function countLabel(g: ShoppingGroup): string {
    return plural(g.count, trayOf(g) ? 'box' : 'portion', trayOf(g) ? 'boxes' : 'portions')
}
