import { describe, it, expect } from 'vitest'
import { clock, fastestStretch, goalProgress, mondayOf, periodEnd, periodOf, periodStart, type GoalData, type GoalRun } from './fitnessGoals'
import type { ConditioningLog, FitnessGoal, LoggedSet, WorkoutLog } from '../types'

const TODAY = '2026-12-13' // a Sunday

function goal(over: Partial<FitnessGoal>): FitnessGoal {
    return { _id: 'g', kind: 'lift', startDate: '2026-11-01', createdAt: '', updatedAt: '', ...over } as FitnessGoal
}

function lift(date: string, name: string, sets: LoggedSet[]): WorkoutLog {
    return { _id: date + name, workout: null, name: 'S', date, exercises: [{ name, loggedSets: sets }], createdAt: '', updatedAt: '' } as WorkoutLog
}

function cond(date: string, session: string | null = null, duration = 30): ConditioningLog {
    return { _id: date, session, name: 'C', category: 'Cardio', date, duration, createdAt: '', updatedAt: '' } as ConditioningLog
}

function data(over: Partial<GoalData> = {}): GoalData {
    return { workouts: [], conditioning: [], sessionGroup: {}, runs: [], restingHr: [], ...over }
}

describe('lift goals', () => {
    const g = goal({ kind: 'lift', exercise: 'Back Squat', weightKg: 100, reps: 5 })

    it('is hit by a set at the weight for the reps, matching the name loosely', () => {
        const p = goalProgress(g, data({ workouts: [lift('2026-12-01', 'back squats', [{ weight: 100, reps: 5 }])] }), TODAY)
        expect(p.status).toBe('hit')
        expect(p.hitOn).toBe('2026-12-01')
        expect(p.hitNote).toBe('100 kg × 5')
    })

    it('reads close when the estimated max is nearly there', () => {
        const p = goalProgress(g, data({ workouts: [lift('2026-12-01', 'Back Squat', [{ weight: 95, reps: 5 }])] }), TODAY)
        expect(p.status).toBe('close')
        expect(p.note).toMatch(/5 kg to go at 5 reps/)
    })

    it('ignores sets before the start date', () => {
        const p = goalProgress(g, data({ workouts: [lift('2026-10-01', 'Back Squat', [{ weight: 120, reps: 5 }])] }), TODAY)
        expect(p.status).toBe('none')
    })

    it('keeps a stamped hit whatever the logs say now', () => {
        const p = goalProgress({ ...g, achievedAt: '2026-11-20', achievedNote: '100 kg × 5' }, data(), TODAY)
        expect(p.status).toBe('hit')
        expect(p.hitOn).toBe('2026-11-20')
    })

    it('is missed once the deadline passes unmet', () => {
        const p = goalProgress({ ...g, deadline: '2026-12-01' }, data(), TODAY)
        expect(p.status).toBe('missed')
        expect(p.daysLeft).toBe(-12)
    })
})

describe('rep goals', () => {
    it('counts the best single set', () => {
        const g = goal({ kind: 'reps', exercise: 'Pull-up', reps: 10 })
        const p = goalProgress(g, data({ workouts: [lift('2026-12-02', 'Pull ups', [{ reps: 6 }, { reps: 8 }])] }), TODAY)
        expect(p.pct).toBe(80)
        expect(p.best).toBe('8 reps')
        expect(p.status).toBe('going')
    })
})

describe('run goals', () => {
    // 10 km at an even 5:00/km, with a fast 5 km in the middle (4:30/km).
    function run(date: string): GoalRun {
        const t: number[] = []
        const d: number[] = []
        let secs = 0
        for (let k = 0; k <= 10; k++) {
            t.push(secs)
            d.push(k * 1000)
            secs += k >= 3 && k < 8 ? 270 : 300
        }
        return { date, typeKey: 'running', distanceM: 10000, durationS: secs - 300, movingS: null, t, d }
    }

    it('finds the fastest stretch inside a longer run', () => {
        expect(fastestStretch(run('2026-12-01'), 5000)).toBe(1350)
    })

    it('falls back to average pace without a series', () => {
        expect(fastestStretch({ date: 'x', typeKey: 'running', distanceM: 5000, durationS: 1500, movingS: null }, 5000)).toBe(1500)
        expect(fastestStretch({ date: 'x', typeKey: 'running', distanceM: 3000, durationS: 900, movingS: null }, 5000)).toBeNull()
    })

    it('is hit when a stretch beats the time', () => {
        const g = goal({ kind: 'run', distanceKm: 5, timeMin: 23 })
        const p = goalProgress(g, data({ runs: [run('2026-12-01')] }), TODAY)
        expect(p.status).toBe('hit')
        expect(p.hitNote).toBe(`5 km in ${clock(1350)}`)
    })

    it('says how much time is left to find', () => {
        const g = goal({ kind: 'run', distanceKm: 5, timeMin: 22 })
        const p = goalProgress(g, data({ runs: [run('2026-12-01')] }), TODAY)
        expect(p.status).toBe('close')
        expect(p.note).toMatch(/^0:30 to take off/)
    })

    it('leaves out walks', () => {
        const g = goal({ kind: 'run', distanceKm: 5 })
        const p = goalProgress(g, data({ runs: [{ ...run('2026-12-01'), typeKey: 'walking' }] }), TODAY)
        expect(p.status).toBe('none')
    })
})

describe('frequency goals', () => {
    const g = goal({ kind: 'frequency', perWeek: 2, weeks: 3, startDate: '2026-11-16' })

    it('builds a streak of weeks that met the count', () => {
        const logs = ['2026-11-17', '2026-11-19', '2026-11-24', '2026-11-27', '2026-12-08']
        const p = goalProgress(g, data({ conditioning: logs.map((d) => cond(d)) }), TODAY)
        // Weeks of 16th and 23rd met, 30th missed, 7th has one.
        expect(p.status).toBe('none')
        expect(p.note).toBe('0 of 3 weeks in a row · 1 of 2 this week.')
    })

    it('is hit on the day the last week is made', () => {
        const logs = ['2026-11-17', '2026-11-19', '2026-11-24', '2026-11-27', '2026-12-01', '2026-12-03']
        const p = goalProgress(g, data({ workouts: logs.map((d) => lift(d, 'Squat', [])) }), TODAY)
        expect(p.status).toBe('hit')
        expect(p.hitOn).toBe('2026-12-03')
    })

    it('counts only the chosen category', () => {
        const logs = [cond('2026-12-08', 'a'), cond('2026-12-09', 'b')]
        const p = goalProgress(
            { ...g, scope: 'group', group: 'run', perWeek: 1, weeks: 1 },
            data({ conditioning: logs, sessionGroup: { a: 'run', b: 'rugby' } }),
            TODAY
        )
        expect(p.status).toBe('hit')
        expect(p.hitOn).toBe('2026-12-08')
    })

    it('does not break the streak on an unfinished week', () => {
        const logs = ['2026-11-30', '2026-12-02', '2026-12-04']
        const p = goalProgress({ ...g, startDate: '2026-11-30', perWeek: 2, weeks: 2 }, data({ conditioning: logs.map((d) => cond(d)) }), '2026-12-08')
        expect(p.note).toBe('1 of 2 weeks in a row · 0 of 2 this week.')
    })
})

describe('total goals', () => {
    it('adds minutes and judges pace against the deadline', () => {
        const g = goal({ kind: 'total', metric: 'minutes', amount: 600, startDate: '2026-12-01', deadline: '2026-12-30' })
        const p = goalProgress(g, data({ conditioning: [cond('2026-12-02', null, 60), cond('2026-12-05', null, 60)] }), TODAY)
        expect(p.best).toBe('120 min')
        expect(p.note).toMatch(/480 min to go\. \d+ min behind pace\./)
    })

    it('adds running kilometres', () => {
        const g = goal({ kind: 'total', metric: 'runKm', amount: 10 })
        const runs: GoalRun[] = [6, 5].map((k, i) => ({ date: `2026-12-0${i + 1}`, typeKey: 'running', distanceM: k * 1000, durationS: 1, movingS: null }))
        const p = goalProgress(g, data({ runs }), TODAY)
        expect(p.status).toBe('hit')
        expect(p.hitOn).toBe('2026-12-02')
    })
})

describe('resting heart rate goals', () => {
    it('uses the 7-day average', () => {
        const days = Array.from({ length: 10 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, bpm: 60 - i }))
        const g = goal({ kind: 'restingHr', bpm: 54, startDate: '2026-12-01' })
        const p = goalProgress(g, data({ restingHr: days }), TODAY)
        // Last 7 days: 57..51 → 54.
        expect(p.status).toBe('hit')
        expect(p.hitOn).toBe('2026-12-10')
    })
})

describe('mondayOf', () => {
    it('goes back to the Monday', () => {
        expect(mondayOf('2026-12-13')).toBe('2026-12-07')
        expect(mondayOf('2026-12-07')).toBe('2026-12-07')
    })
})

describe('time frames', () => {
    it('ends a week, month and year on the right day', () => {
        expect(periodEnd('week', '2027-01-04')).toBe('2027-01-10')
        expect(periodEnd('month', '2027-02-01')).toBe('2027-02-28')
        expect(periodEnd('year', '2027-01-01')).toBe('2027-12-31')
        expect(periodEnd('year', '2027-03-15')).toBe('2028-03-14')
    })
    it('reads the time frame back from the dates', () => {
        expect(periodOf('2027-01-01', '2027-12-31')).toBe('year')
        expect(periodOf('2027-01-01', '2027-01-31')).toBe('month')
        expect(periodOf('2027-01-04', '2027-01-10')).toBe('week')
        expect(periodOf('2027-01-01', null)).toBe('custom')
        expect(periodOf('2027-01-01', '2027-05-01')).toBe('custom')
    })
    it('snaps to the start of a week, month and year', () => {
        expect(periodStart('week', '2026-12-17')).toBe('2026-12-14')
        expect(periodStart('month', '2026-12-17')).toBe('2026-12-01')
        expect(periodStart('year', '2026-12-17')).toBe('2026-01-01')
    })
})

describe('a goal that starts later', () => {
    it('says when it starts instead of judging it', () => {
        const data = { workouts: [], conditioning: [], runs: [], restingHr: [] } as unknown as GoalData
        const p = goalProgress(goal({ kind: 'total', metric: 'sessions', amount: 200, startDate: '2027-01-01', deadline: '2027-12-31' }), data, TODAY)
        expect(p.note).toBe('Starts 1 Jan 2027.')
        expect(p.status).toBe('none')
    })
})
