/**
 * Where you are in Nutrition: a tab and a week. Both live in the URL
 * (`/nutrition?tab=shopping&week=2027-01-04`), so Back, a refresh and links
 * all land on the same week. The Planner, Shopping list and Cook share it.
 */

export const NUTRITION_TABS = ['planner', 'shopping', 'cook', 'meals', 'plans'] as const
export type NutritionTab = (typeof NUTRITION_TABS)[number]

export interface NutritionPlace {
    tab: NutritionTab
    /** The week's Monday. */
    week: string
}

/** Names the tabs used to have. */
const OLD_TABS = new Map<string, NutritionTab>([
    ['phases', 'plans'],
    ['library', 'meals'],
])

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s))

/** Anything unknown opens the planner, this week. */
export function nutritionPlace(params: URLSearchParams, today: string, mondayOf: (date: string) => string): NutritionPlace {
    const tab = params.get('tab') ?? ''
    const week = params.get('week') ?? ''
    return {
        tab: OLD_TABS.get(tab) ?? NUTRITION_TABS.find((t) => t === tab) ?? 'planner',
        week: mondayOf(isDate(week) ? week : today),
    }
}

/** The planner this week is plain `/nutrition`. */
export function nutritionParams({ tab, week }: NutritionPlace, thisMonday: string): Record<string, string> {
    return { ...(tab === 'planner' ? {} : { tab }), ...(week === thisMonday ? {} : { week }) }
}
