/**
 * Where goals live: all on the Goals page, `/goals`. Its tab is in the URL
 * (`/goals?tab=fitness`), and a fitness goal opens in its drawer there with
 * `&goal=<id>`. A life goal has a page of its own.
 */

export const GOALS_TABS = ['active', 'fitness', 'date', 'done'] as const
export type GoalsTab = (typeof GOALS_TABS)[number]

export const FITNESS_GOALS = '/goals?tab=fitness'

/** The tab named in the URL; anything unknown opens the first. */
export function goalsTab(param: string | null): GoalsTab {
    return GOALS_TABS.find((t) => t === param) ?? 'active'
}

export const fitnessGoalLink = (id: string) => `${FITNESS_GOALS}&goal=${encodeURIComponent(id)}`

/** The way to one goal of either kind. */
export const goalLink = (g: { model: 'life' | 'fitness'; id: string }) =>
    g.model === 'life' ? `/goals/${g.id}` : fitnessGoalLink(g.id)

/** Whether a Fitness URL is one of the places its goals used to be: a tab of their own, then a view of Coach. */
export const isOldFitnessGoalsLink = (tab: string | null, view: string | null) =>
    tab?.toLowerCase() === 'goals' || (tab === 'coach' && view === 'goals')
