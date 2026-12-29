import { describe, expect, it } from 'vitest'
import { byTier, goalsAtRisk, readTier, tierWarning, type GoalTier } from './tiers'

const goal = (name: string, tier: GoalTier | null, verdict = 'on_track') => ({ name, tier, verdict })
const names = (goals: { name: string }[]) => goals.map((g) => g.name)

describe('goal tiers', () => {
    it('orders half year, full year, stretch, supporting, keeping the order inside each', () => {
        const goals = [goal('support', null), goal('bonus', 'stretch'), goal('year 1', 'full_year'), goal('half', 'half_year'), goal('year 2', 'full_year')]
        expect(names(goals.sort(byTier))).toEqual(['half', 'year 1', 'year 2', 'bonus', 'support'])
    })

    it('reads anything unknown as no tier', () => {
        expect(readTier('full_year')).toBe('full_year')
        for (const v of [undefined, null, '', 'Good']) expect(readTier(v)).toBeNull()
    })

    it('warns past 2 half-year or full-year goals only', () => {
        expect(tierWarning('half_year', ['a', 'b'])).toBeNull()
        expect(tierWarning('half_year', ['a', 'b', 'c'])).toMatch(/3 active half-year goals.*still saves/)
        expect(tierWarning('stretch', ['a', 'b', 'c'])).toBeNull()
        expect(tierWarning(null, ['a', 'b', 'c'])).toBeNull()
    })

    it('never counts a stretch goal as at risk or missed', () => {
        const goals = [goal('support', null, 'missed'), goal('bonus', 'stretch', 'missed'), goal('bonus 2', 'stretch', 'at_risk'), goal('half', 'half_year', 'at_risk'), goal('fine', 'full_year')]
        expect(names(goalsAtRisk(goals))).toEqual(['half', 'support'])
    })
})
