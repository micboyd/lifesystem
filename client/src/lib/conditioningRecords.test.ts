import { describe, expect, it } from 'vitest'
import { comparisons, effortsByGroup, hardest, isRecoveryLog, NO_GROUP, recordsOf, scoreOf, type RecordRun } from './conditioningRecords'
import { allRuns } from './fitnessGoals'
import type { ConditioningGroup, ConditioningLog, ConditioningSession } from '../types'

const group = (id: string, name: string) => ({ _id: id, name, color: 'sky', order: 0 }) as ConditioningGroup
const session = (o: Partial<ConditioningSession>) =>
    ({ _id: 's1', name: 'Easy run', duration: 30, category: 'Endurance', group: 'run', level: 'easy', ...o }) as ConditioningSession
const log = (id: string, date: string, o: Partial<ConditioningLog> = {}) =>
    ({ _id: id, session: 's1', name: 'Easy run', category: 'Endurance', date, duration: 30, createdAt: date, updatedAt: date, ...o }) as ConditioningLog
const run = (logId: string, date: string, o: Partial<RecordRun> = {}): RecordRun => ({
    log: logId, date, typeKey: 'treadmill_running', distanceM: 5000, durationS: 1800, movingS: 1800, avgHr: 150, zoneS: [0, 600, 0, 960, 0], ...o,
})
const groups = [group('run', 'Running'), group('rec', 'Recovery')]
const running = (logs: ConditioningLog[], runs: RecordRun[] = [], sessions = [session({})]) =>
    effortsByGroup(logs, sessions, groups, runs).get('run') ?? []

describe('scoreOf', () => {
    it('adds minutes in each zone times the zone', () => {
        expect(scoreOf([0, 600, 0, 960, 0], 9, 26)).toMatchObject({ total: 84, from: 'heart' })
    })
    it('estimates from effort without heart rate, and gives nothing with neither', () => {
        expect(scoreOf(null, 8, 30)).toEqual({ total: 120, perMin: 4, from: 'effort' })
        expect(scoreOf([0, 0, 0, 0, 0], undefined, 30)).toBeNull()
        expect(scoreOf(null, 8, 0)).toBeNull()
    })
})

describe('effortsByGroup', () => {
    it('leaves out recovery, by type or category', () => {
        const out = effortsByGroup(
            [log('a', '2026-12-01', { category: 'Recovery' }), log('b', '2026-12-02', { session: 's2' })],
            [session({}), session({ _id: 's2', group: 'rec' })],
            groups,
            []
        )
        expect(out.size).toBe(0)
    })
    it('keeps a deleted session’s logs in the category it had, and the rest under none', () => {
        const out = effortsByGroup(
            [log('a', '2026-12-01', { session: null, group: 'run' }), log('b', '2026-12-02', { session: null })],
            [],
            groups,
            []
        )
        expect(out.get('run')).toHaveLength(1)
        expect(out.get(NO_GROUP)).toHaveLength(1)
    })
})

it('spots recovery by type, by category, and on a deleted session', () => {
    const sessions = new Map([session({}), session({ _id: 's2', group: 'rec' })].map((s) => [s._id, s]))
    const byId = new Map(groups.map((g) => [g._id, g]))
    const is = (o: Partial<ConditioningLog>) => isRecoveryLog(log('a', '2026-12-01', o), sessions, byId)
    expect(is({})).toBe(false)
    expect(is({ category: 'Recovery' })).toBe(true)
    expect(is({ session: 's2' })).toBe(true)
    expect(is({ session: null, group: 'rec' })).toBe(true)
})

it('ranks by score and leaves out sessions without one', () => {
    const list = hardest(running([log('a', '2026-12-01', { rpe: 3 }), log('b', '2026-12-02', { rpe: 9 }), log('c', '2026-12-03')]))
    expect(list.map((e) => e.log._id)).toEqual(['b', 'a'])
})

describe('recordsOf', () => {
    it('gives the best and what it beat', () => {
        const recs = recordsOf(
            running([log('a', '2026-12-01'), log('b', '2026-12-08')], [run('a', '2026-12-01', { durationS: 2000, movingS: 2000 }), run('b', '2026-12-08')])
        )
        expect(recs.find((r) => r.label === 'Fastest 5 km')).toEqual({
            label: 'Fastest 5 km',
            value: '30:00',
            date: '2026-12-08',
            before: { value: '33:20', date: '2026-12-01' },
        })
        expect(recs.find((r) => r.label === 'Most time in zones 4–5')?.value).toBe('16 min')
        expect(recs.some((r) => r.label === 'Fastest 10 km')).toBe(false)
    })
    it('doesn’t give a walk a fastest time', () => {
        const recs = recordsOf(running([log('a', '2026-12-01')], [run('a', '2026-12-01', { typeKey: 'walking' })]))
        expect(recs.some((r) => /Fastest/.test(r.label))).toBe(false)
    })
})

describe('comparisons', () => {
    const logs = [log('a', '2026-12-01'), log('b', '2026-12-08')]
    const line = (now: Partial<RecordRun>) => comparisons(running(logs, [run('a', '2026-12-01'), run('b', '2026-12-08', now)]))[0]

    it('reads pace and heart rate together', () => {
        expect(line({ avgHr: 140 })).toMatchObject({ verdict: 'better', line: 'Same pace at a lower heart rate.' })
        expect(line({ movingS: 1700 })).toMatchObject({ verdict: 'better', line: 'Faster at the same heart rate.' })
        expect(line({ movingS: 1700, avgHr: 165 }).verdict).toBe('unclear')
        expect(line({ movingS: 1900 }).verdict).toBe('worse')
    })
    it('aims for a lower heart rate on easy sessions, and a faster pace on hard ones', () => {
        expect(line({}).next).toBe('Hold 6:00/km with your heart rate under 150.')
        const hard = comparisons(running(logs, [run('a', '2026-12-01'), run('b', '2026-12-08', { movingS: 1900 })], [session({ level: 'hard' })]))
        expect(hard[0].next).toContain('Beat 6:00/km')
    })
    it('skips a go with nothing measured to compare', () => {
        const [c] = comparisons(running([...logs, log('c', '2026-12-10')], [run('a', '2026-12-01'), run('b', '2026-12-08', { avgHr: 140 })]))
        expect([c.now.log._id, c.then.log._id, c.verdict]).toEqual(['b', 'a', 'better'])
    })
    it('doesn’t compare a session cut short', () => {
        const all = running([...logs, log('c', '2026-12-10', { duration: 7 })])
        const [c] = comparisons(all)
        expect(c.now.log._id).toBe('b')
        expect(c.all).toHaveLength(3)
        expect(comparisons(running([logs[0], log('c', '2026-12-10', { duration: 7 })]))).toEqual([])
    })
})

it('doesn’t count a logged ride as a run', () => {
    const typed = { distanceKm: 20, session: null }
    const runs = allRuns({ runs: [], conditioning: [log('a', '2026-12-01', { ...typed, name: 'Outdoor cycling' }), log('b', '2026-12-02', { ...typed, name: 'Long one' })] })
    expect(runs.map((r) => r.typeKey)).toEqual(['cycling', 'running'])
})
