import { describe, expect, it } from 'vitest'
import { FITNESS_GOALS, GOALS_TABS, goalLink, goalsTab, isOldFitnessGoalsLink } from './goalLinks'

describe('goal links', () => {
    it('reads the tab, opening the first on nothing or nonsense', () => {
        for (const t of GOALS_TABS) expect(goalsTab(t)).toBe(t)
        expect(goalsTab(null)).toBe('active')
        expect(goalsTab('nope')).toBe('active')
        // By date was a tab of its own; Active lists every goal now.
        expect(goalsTab('date')).toBe('active')
    })

    it('sends each kind of goal to its own place', () => {
        expect(goalLink({ model: 'life', id: 'a1' })).toBe('/goals/a1')
        expect(goalLink({ model: 'fitness', id: 'b2' })).toBe('/goals?tab=fitness&goal=b2')
        expect(goalsTab(new URLSearchParams(FITNESS_GOALS.split('?')[1]).get('tab'))).toBe('fitness')
    })

    it('knows the old Fitness addresses', () => {
        expect(isOldFitnessGoalsLink('goals', null)).toBe(true)
        expect(isOldFitnessGoalsLink('coach', 'goals')).toBe(true)
        expect(isOldFitnessGoalsLink('coach', 'progress')).toBe(false)
        expect(isOldFitnessGoalsLink(null, null)).toBe(false)
    })
})
