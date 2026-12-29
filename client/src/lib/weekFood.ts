import { addDays } from './calendar'
import type { Meal, MealPlanEntry } from '../types'

/**
 * What a week of the planner still asks of you. The shopping list and Cook the
 * week both start here, so they're always about the same meals.
 */

export interface WeekSpan {
    from: string
    to: string
}

/** The days of `week` (its Monday) still to come: all of it, or from today on. Null once it's over. */
export function daysAhead(week: string, today: string): WeekSpan | null {
    const to = addDays(week, 6)
    if (to < today) return null
    return { from: today > week ? today : week, to }
}

export interface WeekMeal {
    meal: Meal
    /** One per portion still to eat, in date order — a day twice over is two. */
    dates: string[]
    /** Portions over the whole week, eaten ones too. Doesn't drop as you eat, so it says if the planner has grown. */
    portions: number
}

export interface WeekFood {
    meals: WeekMeal[]
    /** Planned, but not a library meal (typed in, or since deleted), so there's nothing to buy or cook from. */
    unknown: string[]
}

export function weekFood(entries: MealPlanEntry[], library: Meal[], week: string, today: string): WeekFood {
    const span = daysAhead(week, today)
    if (!span) return { meals: [], unknown: [] }
    const byId = new Map(library.map((m) => [m._id, m]))
    const rows = new Map<string, WeekMeal>()
    const unknown = new Set<string>()
    const counted = entries
        .filter((e) => !e.away && !e.extra && e.status !== 'skipped' && e.date >= week && e.date <= span.to)
        .sort((a, b) => a.date.localeCompare(b.date))
    for (const e of counted) {
        const ahead = e.status === 'planned' && e.date >= span.from
        const meal = e.meal ? byId.get(e.meal) : undefined
        if (!meal) {
            if (ahead) unknown.add(e.name)
            continue
        }
        let row = rows.get(meal._id)
        if (!row) rows.set(meal._id, (row = { meal, dates: [], portions: 0 }))
        row.portions += 1
        if (ahead) row.dates.push(e.date)
    }
    return { meals: [...rows.values()].filter((r) => r.dates.length > 0), unknown: [...unknown] }
}
