/**
 * Where you are in Nutrition: a tab and a week. Both live in the URL
 * (`/nutrition?tab=shopping&week=2027-01-04`), so Back, a refresh and links
 * all land on the same week. The Planner, Shopping list and Cook share it.
 */

import { weekFromUrl, weekToUrl } from './weekInUrl'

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

/** Anything unknown opens the planner, this week. */
export function nutritionPlace(params: URLSearchParams, today: string): NutritionPlace {
    const tab = params.get('tab') ?? ''
    return {
        tab: OLD_TABS.get(tab) ?? NUTRITION_TABS.find((t) => t === tab) ?? 'planner',
        week: weekFromUrl(params.get('week'), today),
    }
}

/** The planner this week is plain `/nutrition`. */
export function nutritionParams({ tab, week }: NutritionPlace, today: string): Record<string, string> {
    return { ...(tab === 'planner' ? {} : { tab }), ...weekToUrl(week, today) }
}
