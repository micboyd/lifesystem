import { describe, expect, it } from 'vitest'
import { addDaysIso, type WatchDay } from './garminTrends'
import type { SnapActivity } from './fitnessCoach'
import { fiveKGuidance } from './fiveKGuidance'
import type { ConditioningSession, FitnessPlanEntry } from '../types'

const TODAY = '2026-12-23'

function run(ago: number, minutes: number, extra: Partial<SnapActivity> = {}): SnapActivity {
    return {
        activityId: String(ago),
        name: 'Run',
        typeKey: 'running',
        startLocal: `${addDaysIso(TODAY, -ago)} 07:00:00`,
        movingS: minutes * 60,
        ...extra,
    }
}

const days = (make: (ago: number) => Partial<WatchDay>): WatchDay[] =>
    Array.from({ length: 30 }, (_, k) => ({ date: addDaysIso(TODAY, -(29 - k)), ...make(29 - k) }))

describe('fiveKGuidance', () => {
    it('asks for runs when there are none', () => {
        const g = fiveKGuidance([], [], TODAY, 0.1)
        expect(g.map((i) => i.key)).toEqual(['volume'])
        expect(g[0].text).toBe('Get 2 or 3 runs in this week')
    })

    it('sizes the extra volume from your own weeks, and puts to-dos before what is on track', () => {
        // 3 runs a week of 30 min, one 50-min long run a week, one hard session a week.
        const runs = [0, 7, 14, 21].flatMap((w) => [
            run(w + 1, 30),
            run(w + 3, 30, { anaerobicTE: 2.5 }),
            run(w + 5, 50),
        ])
        const g = fiveKGuidance(days(() => ({ sleepMin: 450 })), runs, TODAY, 0.1)
        expect(g.map((i) => [i.key, i.onTrack])).toEqual([
            ['volume', false],
            ['easy', false],
            ['quality', true],
            ['long', true],
            ['sleep', true],
        ])
        expect(g[0].text).toBe('Run about 2h 00m this week')
        expect(g[0].detail).toMatch(/^You’ve averaged 1h 50m a week over 3 runs\. 10% more is about 10 extra minutes/)
    })

    it('flags missing quality, a short long run, short sleep and slipping recovery', () => {
        const runs = [2, 9, 16, 23].map((a) => run(a, 25))
        const g = fiveKGuidance(
            days((ago) => ({ sleepMin: 380, hrv: ago > 20 ? 55 : 50 })),
            runs,
            TODAY,
            0.2
        )
        const byKey = Object.fromEntries(g.map((i) => [i.key, i]))
        expect(byKey.quality.onTrack).toBe(false)
        expect(byKey.quality.detail).toMatch(/None in 4 weeks/)
        expect(byKey.long.text).toBe('Make one run longer and slower')
        expect(byKey.sleep.text).toBe('Aim for 7+ hours sleep')
        expect(byKey.recover.detail).toMatch(/^HRV is down 5 ms/)
        expect(g.every((i) => !i.onTrack)).toBe(true)
    })

    it('says whether each run item is in the planner for the next 7 days', () => {
        const runs = [2, 9, 16, 23].map((a) => run(a, 30))
        const entry = (inDays: number, name: string, duration: number, extra: Partial<ConditioningSession> = {}) =>
            ({
                _id: name,
                date: addDaysIso(TODAY, inDays),
                kind: 'conditioning',
                skipped: false,
                workout: null,
                session: { _id: name, name, duration, category: 'Cardio', level: null, ...extra },
            }) as unknown as FitnessPlanEntry
        const entries = [
            entry(1, '6 × 2 min', 35, { category: 'HIIT' }),
            entry(3, 'Easy run', 25, { level: 'easy' }),
            entry(9, 'Long run', 50, { level: 'easy' }), // beyond the 7 days
            entry(4, 'Hip mobility', 20, { category: 'Mobility' }),
        ]
        const g = Object.fromEntries(fiveKGuidance([], runs, TODAY, 0.1, entries).map((i) => [i.key, i.plan]))
        expect(g.quality).toEqual({ booked: true, text: 'Thu · 6 × 2 min' })
        expect(g.easy).toEqual({ booked: true, text: '1 easy run planned' })
        expect(g.long).toEqual({ booked: false, text: 'No 40+ minute run planned' })
        // 30 min a week + 10% → 35 min; 60 min of runs planned.
        expect(g.volume).toEqual({ booked: true, text: '1h 00m planned' })
    })

    it('ignores runs outside the 4 weeks and non-runs', () => {
        const g = fiveKGuidance([], [run(40, 30), run(3, 30, { typeKey: 'cycling' })], TODAY, 0.1)
        expect(g[0].text).toBe('Get 2 or 3 runs in this week')
    })
})
