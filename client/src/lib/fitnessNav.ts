/**
 * Where you are in Fitness: one of five tabs and, in three of them, a view.
 * Both live in the URL (`/fitness?tab=library&view=plans`), so Back, a refresh
 * and links from other pages all land in the right place. Fitness goals are on
 * the Goals page; see lib/goalLinks.
 */

export const FITNESS_TABS = ['planner', 'library', 'history', 'coach', 'body'] as const
export type FitnessTab = (typeof FITNESS_TABS)[number]

/** Each tab's views, the one it opens on first. */
export const FITNESS_VIEWS = {
    planner: [],
    library: ['workouts', 'conditioning', 'exercises', 'plans'],
    history: ['strength', 'conditioning', 'records'],
    coach: ['today', 'progress', 'trends'],
    body: [],
} as const satisfies Record<FitnessTab, readonly string[]>

export interface FitnessPlace {
    tab: FitnessTab
    /** Empty on tabs with no views. */
    view: string
}

/** The tabs Fitness used to have, for links and bookmarks made before they were grouped. */
const OLD_TABS = new Map<string, FitnessPlace>(Object.entries<FitnessPlace>({
    strength: { tab: 'library', view: 'workouts' },
    conditioning: { tab: 'library', view: 'conditioning' },
    records: { tab: 'history', view: 'records' },
    plans: { tab: 'library', view: 'plans' },
    stats: { tab: 'coach', view: 'today' },
}))

/** Read a place from the URL's `tab` and `view`. Anything unknown opens the planner, or the tab's first view. */
export function fitnessPlace(tab: string | null, view: string | null): FitnessPlace {
    const name = (tab ?? '').toLowerCase()
    const old = OLD_TABS.get(name)
    if (old) return old
    const known = FITNESS_TABS.find((t) => t === name) ?? 'planner'
    const views: readonly string[] = FITNESS_VIEWS[known]
    return { tab: known, view: views.find((v) => v === view) ?? views[0] ?? '' }
}

/** The URL parameters for a place; the planner is plain `/fitness`. */
export function fitnessParams({ tab, view }: FitnessPlace): Record<string, string> {
    if (tab === 'planner') return {}
    return view && view !== FITNESS_VIEWS[tab][0] ? { tab, view } : { tab }
}
