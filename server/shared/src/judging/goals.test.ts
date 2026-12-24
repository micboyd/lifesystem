import { describe, expect, it } from 'vitest'
import { judgeFitnessGoal, judgeLifeGoal, project } from './goals'
import type { GoalData } from './fitnessGoals'
import type { FitnessGoal, WorkoutLog } from './types'

const empty: GoalData = { workouts: [], conditioning: [], sessionGroup: {}, runs: [], restingHr: [], body: [] }

function goal(g: Partial<FitnessGoal>): FitnessGoal {
    return { _id: 'g', kind: 'lift', startDate: '2027-01-01', createdAt: '', updatedAt: '', ...g } as FitnessGoal
}

function bench(date: string, weight: number, reps = 5): WorkoutLog {
    return { _id: date, date, name: 'Push', exercises: [{ name: 'Bench press', phase: 'main', loggedSets: [{ weight, reps }] }] } as unknown as WorkoutLog
}

describe('project', () => {
    it('needs three points over two weeks', () => {
        expect(project([{ date: '2027-01-01', value: 1 }, { date: '2027-01-20', value: 2 }], '2027-01-20', '2027-02-01')).toBeNull()
        const v = project(
            [
                { date: '2027-01-01', value: 100 },
                { date: '2027-01-08', value: 101 },
                { date: '2027-01-15', value: 102 },
            ],
            '2027-01-15',
            '2027-01-22'
        )
        expect(v).toBeCloseTo(103)
    })
})

describe('judgeFitnessGoal', () => {
    const g = goal({
        exercise: 'Bench press',
        weightKg: 130,
        reps: 1,
        deadline: '2027-12-31',
        checkpoints: [
            { due: '2027-01-20', label: '110 kg × 5', weightKg: 110, reps: 5 },
            { due: '2027-06-30', label: '120 kg × 3', weightKg: 120, reps: 3 },
        ],
    })

    it('is at risk once a checkpoint passes unmet', () => {
        const data = { ...empty, workouts: [bench('2027-01-05', 100), bench('2027-01-12', 102.5), bench('2027-01-19', 105)] }
        const j = judgeFitnessGoal(g, data, '2027-01-25')
        expect(j.checkpoints[0].state).toBe('missed')
        expect(j.checkpoints[1].state).toBe('next')
        expect(j.verdict).toBe('at_risk')
        expect(j.reason).toMatch(/110 kg × 5/)
    })

    it('is on track when the trend meets the next checkpoint', () => {
        const data = { ...empty, workouts: [bench('2027-01-02', 105), bench('2027-01-09', 108), bench('2027-01-16', 110)] }
        const j = judgeFitnessGoal(g, data, '2027-01-18')
        expect(j.checkpoints[0].state).toBe('met')
        expect(j.verdict).toBe('on_track')
    })

    it('says no_data rather than guess', () => {
        const j = judgeFitnessGoal(g, { ...empty, workouts: [bench('2027-01-05', 100)] }, '2027-01-06')
        expect(j.verdict).toBe('no_data')
    })

    it('a race goal counts only the day’s run, though earlier runs meet checkpoints', () => {
        const race = goal({ kind: 'run', distanceKm: 10, onDate: '2027-05-29', deadline: '2027-05-29', checkpoints: [{ due: '2027-04-01', label: '10 km', distanceKm: 10 }] })
        const run = (date: string) => ({ date, typeKey: 'running', distanceM: 10050, durationS: 3000, movingS: 2950 })
        const before = judgeFitnessGoal(race, { ...empty, runs: [run('2027-03-10')] }, '2027-04-02')
        expect(before.verdict).not.toBe('done')
        expect(before.checkpoints[0].state).toBe('met')
        expect(judgeFitnessGoal(race, { ...empty, runs: [run('2027-03-10'), run('2027-05-29')] }, '2027-05-29').verdict).toBe('done')
    })

    it('a scan goal ignores scale readings', () => {
        const fat = goal({ kind: 'body', targetBodyFatPct: 22, needsScan: true })
        const scale = { date: '2027-02-01', weight: 88, bodyFat: 21.5, bodyFatMethod: 'scale' as const }
        expect(judgeFitnessGoal(fat, { ...empty, body: [scale] }, '2027-02-02').verdict).not.toBe('done')
        const scan = { date: '2027-02-03', weight: 88, bodyFat: 22, bodyFatMethod: 'scan' as const }
        expect(judgeFitnessGoal(fat, { ...empty, body: [scale, scan] }, '2027-02-04').verdict).toBe('done')
    })

    it('a scan goal read only from scales says why the reading doesn’t count', () => {
        const fat = goal({ kind: 'body', targetBodyFatPct: 22, needsScan: true })
        const scale = { date: '2027-02-01', weight: 88, bodyFat: 23, bodyFatMethod: 'scale' as const }
        expect(judgeFitnessGoal(fat, { ...empty, body: [scale] }, '2027-02-02').note).toBe('23% on scale doesn’t count: this goal needs a scan.')
    })
})

describe('judgeLifeGoal', () => {
    const base = { title: 'Raise £1,000', status: 'active' as const, progress: 0, startDate: '2027-01-01', targetDate: '2027-09-30' }

    it('progress comes from the latest entry; a missed milestone puts it at risk', () => {
        const j = judgeLifeGoal(
            {
                ...base,
                milestones: [{ title: '£250', completed: false, dueDate: '2027-03-31', targetValue: 250 }],
                measure: { unit: '£', start: 0, target: 1000, entries: [{ date: '2027-02-01', value: 100 }, { date: '2027-03-15', value: 200 }] },
            },
            '2027-04-02'
        )
        expect(j.pct).toBe(20)
        expect(j.verdict).toBe('at_risk')
    })

    it('is done once an entry reaches the target', () => {
        const j = judgeLifeGoal({ ...base, milestones: [], measure: { unit: '£', start: 0, target: 1000, entries: [{ date: '2027-06-01', value: 1010 }] } }, '2027-06-02')
        expect(j.verdict).toBe('done')
    })
})

describe('logged runs', () => {
    it('a run logged with a distance counts, and one linked to a watch run counts once', () => {
        const total = goal({ kind: 'total', metric: 'runKm', amount: 20, deadline: '2027-03-31' })
        const log = (id: string, date: string, km: number, linked = false) =>
            ({ _id: id, session: null, name: 'Run', category: 'Cardio', date, duration: 30, distanceKm: km, garminActivity: linked ? 'g' : null }) as never
        const watch = { date: '2027-02-01', typeKey: 'running', distanceM: 10000, durationS: 3000, movingS: 3000, log: 'l1' }
        const data = { ...empty, runs: [watch], conditioning: [log('l1', '2027-02-01', 10), log('l2', '2027-02-08', 10)] }
        expect(judgeFitnessGoal(total, data, '2027-02-10').verdict).toBe('done')
        const onlyLinked = { ...empty, runs: [watch], conditioning: [log('l1', '2027-02-01', 10)] }
        expect(judgeFitnessGoal(total, onlyLinked, '2027-02-10').verdict).not.toBe('done')
        const race = goal({ kind: 'run', distanceKm: 10, onDate: '2027-02-08', deadline: '2027-02-08' })
        expect(judgeFitnessGoal(race, { ...empty, conditioning: [log('l2', '2027-02-08', 10)] }, '2027-02-08').verdict).toBe('done')
    })
})
