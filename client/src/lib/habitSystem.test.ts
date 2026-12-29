import { describe, it, expect } from 'vitest'
import { completedDates, goalsFedBy, lastDays, linkChange, streakFor } from './habitSystem'
import type { Goal, HabitLog } from '../types'

function goal(id: string, linkedHabits: string[], extra: Partial<Goal> = {}): Goal {
    return {
        _id: id,
        title: id,
        progress: 0,
        status: 'active',
        milestones: [],
        progressMode: linkedHabits.length ? 'auto' : 'manual',
        linkedHabits,
        createdAt: '',
        updatedAt: '',
        ...extra,
    }
}

function log(habitId: string, date: string, completed = true): HabitLog {
    return { _id: `${habitId}-${date}`, habit: habitId, date, completed }
}

describe('streakFor', () => {
    const done = completedDates([
        log('run', '2026-10-15'),
        log('run', '2026-10-16'),
        log('run', '2026-10-17'),
    ]).get('run')

    it('counts the run ending today', () => {
        expect(streakFor(done, '2026-10-17')).toBe(3)
    })

    it("doesn't break on an unticked today", () => {
        expect(streakFor(done, '2026-10-18')).toBe(3)
    })

    it('resets after a missed day', () => {
        expect(streakFor(done, '2026-10-19')).toBe(0)
    })

    it('ignores logs that were unticked', () => {
        const unticked = completedDates([log('run', '2026-10-17', false)]).get('run')
        expect(streakFor(unticked, '2026-10-17')).toBe(0)
    })
})

describe('lastDays', () => {
    it('ends on today, oldest first', () => {
        expect(lastDays('2026-10-17', 3)).toEqual(['2026-10-15', '2026-10-16', '2026-10-17'])
    })
})

describe('goalsFedBy', () => {
    it('names every active goal a habit feeds, soonest deadline first', () => {
        const goals = [
            goal('later', ['a'], { targetDate: '2027-01-01' }),
            goal('undated', ['a']),
            goal('sooner', ['a', 'b'], { targetDate: '2026-11-01' }),
            goal('done', ['a'], { status: 'completed' }),
        ]
        expect(goalsFedBy('a', goals)).toEqual(['sooner', 'later', 'undated'])
        expect(goalsFedBy('b', goals)).toEqual(['sooner'])
        expect(goalsFedBy('c', goals)).toEqual([])
    })
})

describe('linkChange', () => {
    it('switches progress to the habits on the first link', () => {
        expect(linkChange(goal('g', []), 'a', true)).toEqual({ linkedHabits: ['a'], progressMode: 'auto' })
    })

    it('hands progress back to manual when the last habit leaves', () => {
        expect(linkChange(goal('g', ['a']), 'a', false)).toEqual({ linkedHabits: [], progressMode: 'manual' })
    })

    it('leaves the mode alone otherwise', () => {
        expect(linkChange(goal('g', ['a']), 'b', true)).toEqual({ linkedHabits: ['a', 'b'] })
    })
})
