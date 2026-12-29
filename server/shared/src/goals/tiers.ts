/**
 * How much a goal matters to the year, chosen by hand and never worked out
 * from its dates. No tier means a supporting goal. A tier changes where a goal
 * is shown, never how it is judged. Stored as `goalTier` in both goal models:
 * a fitness goal's own `tier` is its Coach level.
 *
 * Pure, with no zod, so the app can import it.
 */
export const GOAL_TIERS = ['half_year', 'full_year', 'stretch'] as const
export type GoalTier = (typeof GOAL_TIERS)[number]

/** The order goals are shown in, supporting goals last. */
export const TIER_ORDER = [...GOAL_TIERS, 'supporting'] as const
export type TierGroup = (typeof TIER_ORDER)[number]

export const TIER_LABEL: Record<TierGroup, string> = {
    half_year: 'Half year',
    full_year: 'Full year',
    stretch: 'Stretch',
    supporting: 'Supporting',
}

/** How many active goals a half-year or full-year tier aims for, life and fitness together. */
export const TIER_AIM = 2

/** The tiers that define the year: the ones with an aim, and a prompt when empty. */
export const MAIN_TIERS = ['half_year', 'full_year'] as const

const isMain = (tier: GoalTier | null | undefined): tier is (typeof MAIN_TIERS)[number] => tier === 'half_year' || tier === 'full_year'

export const isGoalTier = (v: unknown): v is GoalTier => (GOAL_TIERS as readonly unknown[]).includes(v)

/** A stored or sent tier; anything else is no tier. */
export const readTier = (v: unknown): GoalTier | null => (isGoalTier(v) ? v : null)

export const tierGroup = (tier: GoalTier | null | undefined): TierGroup => tier ?? 'supporting'

/** Tier order. Sorting is stable, so goals keep the order they had inside a tier. */
export const byTier = (a: { tier: GoalTier | null }, b: { tier: GoalTier | null }) =>
    TIER_ORDER.indexOf(tierGroup(a.tier)) - TIER_ORDER.indexOf(tierGroup(b.tier))

/** "half-year", as in "a half-year goal". */
export const tierAdjective = (tier: TierGroup) => TIER_LABEL[tier].toLowerCase().replace(' ', '-')

/** A gentle note when a tier holds more active goals than its aim; null when it doesn't, or has no aim. */
export function tierWarning(tier: GoalTier | null | undefined, activeNames: string[]): string | null {
    if (!isMain(tier) || activeNames.length <= TIER_AIM) return null
    const names = activeNames.map((n) => `“${n}”`).join(', ')
    return `That makes ${activeNames.length} active ${tierAdjective(tier)} goals, more than the ${TIER_AIM} to aim for: ${names}. It still saves.`
}

/** Goals that need attention, in tier order. Stretch goals are a bonus, so they never count. */
export function goalsAtRisk<G extends { tier: GoalTier | null; verdict: string }>(goals: G[]): G[] {
    return goals.filter((g) => g.tier !== 'stretch' && (g.verdict === 'at_risk' || g.verdict === 'missed')).sort(byTier)
}
