import { describe, expect, it } from 'vitest'
import { FITNESS_TABS, FITNESS_VIEWS, fitnessParams, fitnessPlace } from './fitnessNav'

describe('fitnessPlace', () => {
    it('opens the planner with nothing or nonsense in the URL', () => {
        expect(fitnessPlace(null, null)).toEqual({ tab: 'planner', view: '' })
        expect(fitnessPlace('nope', 'plans')).toEqual({ tab: 'planner', view: '' })
        expect(fitnessPlace('constructor', null)).toEqual({ tab: 'planner', view: '' })
    })

    it('opens a tab on its first view unless a real one is named', () => {
        expect(fitnessPlace('library', null).view).toBe('workouts')
        expect(fitnessPlace('library', 'plans').view).toBe('plans')
        expect(fitnessPlace('library', 'records').view).toBe('workouts')
    })

    it('sends links to the old tabs to where they went', () => {
        expect(fitnessPlace('strength', null)).toEqual({ tab: 'library', view: 'workouts' })
        expect(fitnessPlace('conditioning', null)).toEqual({ tab: 'library', view: 'conditioning' })
        expect(fitnessPlace('records', null)).toEqual({ tab: 'history', view: 'records' })
        expect(fitnessPlace('plans', null)).toEqual({ tab: 'library', view: 'plans' })
        expect(fitnessPlace('goals', null)).toEqual({ tab: 'coach', view: 'goals' })
        expect(fitnessPlace('stats', null)).toEqual({ tab: 'coach', view: 'today' })
        expect(fitnessPlace('body', null)).toEqual({ tab: 'body', view: '' })
    })

    it('reads back every place it writes', () => {
        for (const tab of FITNESS_TABS)
            for (const view of FITNESS_VIEWS[tab].length ? FITNESS_VIEWS[tab] : ['']) {
                const p = fitnessParams({ tab, view })
                expect(fitnessPlace(p.tab ?? null, p.view ?? null)).toEqual({ tab, view })
            }
    })
})
