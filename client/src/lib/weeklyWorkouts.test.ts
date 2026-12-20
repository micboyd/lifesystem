import { describe, expect, it } from 'vitest'
import { difficulty, sessionType, suggestWeek } from './weeklyWorkouts'
import type { Area, AreaKey, CoachReport, SnapActivity, Tier } from './fitnessCoach'
import type { ConditioningSession, FitnessPlanEntry, Workout } from '../types'

const TODAY = '2026-12-20'

function session(name: string, category: string, level: string, duration: number): ConditioningSession {
    return { _id: name, name, category, level, duration, order: 0 } as unknown as ConditioningSession
}

const SESSIONS = [
    session('Treadmill | Easy Run | 30 min', 'Endurance', 'easy', 30),
    session('Treadmill | Easy Run | 45 min', 'Endurance', 'easy', 45),
    session('Outdoor | Easy Run | 40 min', 'Endurance', 'easy', 40),
    session('Treadmill | Norwegian 4 × 4 Intervals', 'HIIT', 'hard', 40),
    session('Treadmill | Hard Intervals | 8 × 30s / 1 min walk | 27 min', 'HIIT', 'hard', 27),
    session('Field Sprints | Acceleration & Repeat Efforts', 'HIIT', 'hard', 35),
    session('Treadmill | Hill Walk | 5 × 2 min climbs | 25 min', 'Cardio', 'moderate', 25),
    session('Treadmill | Recovery Walk | 20 min', 'Recovery', 'easy', 20),
    session('Treadmill | Tempo Run | 2 × 8 min | 35 min', 'Cardio', 'moderate', 35),
    session('Match Day', 'Cardio', 'hard', 105),
]
const WORKOUTS = [
    { _id: 'a', name: 'Full Body Strength A', duration: 0, order: 0 },
    { _id: 'b', name: 'Full Body Strength B', duration: 0, order: 1 },
    { _id: 'l', name: 'Lower Body Strength', duration: 0, order: 3 },
] as unknown as Workout[]

function report(tiers: Partial<Record<AreaKey, Tier>>, opts: { missingSprints?: boolean; rest?: boolean } = {}): CoachReport {
    const keys: AreaKey[] = ['sleep', 'recovery', 'vo2max', 'intensity', 'easyPace', 'load', 'balance', 'endurance', 'restingHr', 'body', 'stress', 'movement', 'hills']
    return {
        today: opts.rest ? ({ call: 'rest' } as CoachReport['today']) : null,
        tasks: [],
        sleepPlan: null,
        stepGoal: 10_000,
        priorities: [],
        fitnessAge: null,
        areas: keys.map(
            (key) =>
                ({
                    key,
                    tier: tiers[key] ?? 'Good',
                    actions: key === 'balance' && opts.missingSprints ? ['Not enough very hard work. Add 8 × 30-second sprints each week.'] : [],
                }) as unknown as Area
        ),
    }
}

/** `n` runs a week for 4 weeks. */
function runs(n: number): SnapActivity[] {
    return Array.from({ length: n * 4 }, (_, i) => ({
        activityId: String(i),
        name: 'Run',
        typeKey: 'running',
        startLocal: `2026-12-${String(19 - (i % 25)).padStart(2, '0')} 18:00:00`,
        durationS: 1800,
    }))
}

describe('sessionType', () => {
    it('reads the type from the name, category and level', () => {
        expect(SESSIONS.map(sessionType)).toEqual(['easy', 'easy', 'easy', 'intervals', 'sprints', 'sprints', 'hills', 'recovery', 'tempo', 'team'])
    })
})

describe('suggestWeek', () => {
    const base = { sessions: SESSIONS, workouts: WORKOUTS, entries: [] as FitnessPlanEntry[], today: TODAY, easyMax: 145 }

    it('closes the gaps first, one session more than usual', () => {
        const w = suggestWeek({ ...base, report: report({ vo2max: 'Poor', endurance: 'Poor', hills: 'Poor', body: 'Poor' }, { missingSprints: true }), activities: runs(3) })
        expect(w.slots.map((s) => s.key)).toEqual(['intervals', 'long', 'strength1', 'easy'])
        expect(w.slots[0].pick?.name).toBe('Treadmill | Norwegian 4 × 4 Intervals')
        // 30-minute runs → aim for 40: the outdoor 40 wins.
        expect(w.slots[1].pick?.name).toBe('Outdoor | Easy Run | 40 min')
        // Hills are weak, so legs first.
        expect(w.slots[2].pick?.name).toBe('Lower Body Strength')
        expect(w.slots[3].pick?.name).toBe('Treadmill | Easy Run | 30 min')
        expect(w.note).toBe('4 sessions over the next 7 days, one more than you usually do.')
    })

    it('never more than 6, and adds recovery when tired', () => {
        const w = suggestWeek({ ...base, report: report({ vo2max: 'Poor', endurance: 'Poor', hills: 'Poor', stress: 'Fair' }, { missingSprints: true, rest: true }), activities: runs(8) })
        expect(w.slots.length).toBe(7)
        expect(w.slots[w.slots.length - 1].key).toBe('recovery')
        expect(w.note).toContain('Today is a rest day, so start tomorrow.')
        expect(w.note).toContain('Leave an easy day between the hard ones.')
        expect(new Set(w.slots.map((s) => s.pick?.id)).size).toBe(7)
    })

    it('what’s already planned fills its slot, and a match covers the sprints', () => {
        const entries = [
            { date: '2026-12-22', kind: 'conditioning', session: SESSIONS[3], workout: null },
            { date: '2026-12-26', kind: 'conditioning', session: SESSIONS[9], workout: null },
            { date: '2026-12-24', kind: 'conditioning', session: SESSIONS[8], workout: null },
            { date: '2026-12-23', kind: 'conditioning', session: SESSIONS[0], workout: null, skipped: true },
            { date: '2027-01-05', kind: 'workout', workout: WORKOUTS[0], session: null },
        ] as unknown as FitnessPlanEntry[]
        const w = suggestWeek({ ...base, entries, report: report({ vo2max: 'Poor', endurance: 'Good', hills: 'Good' }, { missingSprints: true }), activities: runs(5) })
        const intervals = w.slots.find((s) => s.key === 'intervals')!
        expect(intervals.planned).toEqual({ date: '2026-12-22', name: 'Treadmill | Norwegian 4 × 4 Intervals' })
        expect(intervals.pick).toBeNull()
        expect(w.slots.find((s) => s.key === 'sprints')?.planned?.name).toBe('Match Day')
        expect(w.alsoPlanned).toEqual([{ date: '2026-12-24', name: 'Treadmill | Tempo Run | 2 × 8 min | 35 min', hard: false, label: 'Tempo' }])
    })

    it('planned sessions always show, even past the usual count; a short run isn’t the long run', () => {
        const entries = [
            { date: '2026-12-21', kind: 'conditioning', session: SESSIONS[0], workout: null },
            { date: '2026-12-21', kind: 'workout', workout: WORKOUTS[0], session: null },
            { date: '2026-12-23', kind: 'workout', workout: WORKOUTS[1], session: null },
            { date: '2026-12-24', kind: 'workout', workout: WORKOUTS[2], session: null },
        ] as unknown as FitnessPlanEntry[]
        const w = suggestWeek({ ...base, entries, report: report({ vo2max: 'Poor', endurance: 'Poor' }), activities: runs(2) })
        // 3 a week now → 3 ideas, but 3 of the slots are already planned, so they all show.
        expect(w.slots.find((s) => s.key === 'easy')?.planned?.name).toBe('Treadmill | Easy Run | 30 min')
        // The planner is full, but the biggest gap still gets one idea; the short run didn't fill the long run.
        expect(w.slots.find((s) => s.key === 'intervals')?.pick?.name).toBe('Treadmill | Norwegian 4 × 4 Intervals')
        expect(w.slots.find((s) => s.key === 'long')).toBeUndefined()
        expect(w.slots.filter((s) => s.planned).map((s) => s.key)).toEqual(['strength1', 'easy', 'strength2'])
        expect(w.alsoPlanned.map((p) => p.name)).toEqual(['Lower Body Strength'])
        expect(w.note).toContain('3 are already on your planner.')
    })

    it('ranks by level, then run-walks before runs, then minutes of work', () => {
        const order = [
            session('Treadmill | Run-Walk | 8 × 1 min run / 90s walk | 30 min', 'Endurance', 'easy', 30),
            session('Treadmill | Easy Run | 45 min', 'Endurance', 'easy', 45),
            session('Treadmill | Hard Intervals | 6 × 2 min / 1 min walk | 33 min', 'HIIT', 'hard', 33),
            session('Treadmill | Hard Intervals | 4 × 4 min / 2 min walk | 39 min', 'HIIT', 'hard', 39),
        ]
        const scores = order.map(difficulty)
        expect([...scores].sort((a, b) => a - b)).toEqual(scores)
    })

    it('too hard / too easy swaps to the next session of the same kind, and remembers', () => {
        const lib = [
            ...SESSIONS,
            session('Treadmill | Hard Intervals | 6 × 2 min / 1 min walk | 33 min', 'HIIT', 'hard', 33),
            session('Treadmill | Hard Intervals | 5 × 3 min / 2 min walk | 40 min', 'HIIT', 'hard', 40),
        ]
        const r = report({ vo2max: 'Poor', endurance: 'Good', hills: 'Good' })
        const first = suggestWeek({ ...base, sessions: lib, report: r, activities: runs(2) })
        expect(first.slots[0].pick?.name).toBe('Treadmill | Norwegian 4 × 4 Intervals')
        expect(first.slots[0].canEasier).toBe(true)

        const easier = suggestWeek({ ...base, sessions: lib, report: r, activities: runs(2), adjust: { intervals: -1 } })
        expect(easier.slots[0].pick?.name).toBe('Treadmill | Hard Intervals | 5 × 3 min / 2 min walk | 40 min')
        const muchEasier = suggestWeek({ ...base, sessions: lib, report: r, activities: runs(2), adjust: { intervals: -2 } })
        expect(muchEasier.slots[0].pick?.name).toBe('Treadmill | Hard Intervals | 6 × 2 min / 1 min walk | 33 min')

        // Nothing harder than the 4 × 4 in this library.
        const harder = suggestWeek({ ...base, sessions: lib, report: r, activities: runs(2), adjust: { intervals: 1 } })
        expect(harder.slots[0].canHarder).toBe(false)
        expect(harder.slots[0].atLimit).toBe(true)
        expect(harder.slots[0].pick?.name).toBe('Treadmill | Norwegian 4 × 4 Intervals')
    })

    it('a planned session isn’t changed: it gets an “instead” to swap to on the planner', () => {
        const entries = [{ date: '2026-12-22', kind: 'conditioning', session: SESSIONS[1], workout: null }] as unknown as FitnessPlanEntry[]
        const w = suggestWeek({ ...base, entries, report: report({ vo2max: 'Good', endurance: 'Good', hills: 'Good' }), activities: runs(2), adjust: { long: -1 } })
        const long = w.slots.find((s) => s.key === 'long')!
        expect(long.planned?.name).toBe('Treadmill | Easy Run | 45 min')
        expect(long.instead?.name).toBe('Treadmill | Easy Run | 30 min')
        expect(long.pick).toBeNull()
    })

    it('strength gets a weights tip rather than a different workout', () => {
        const w = suggestWeek({ ...base, report: report({}), activities: runs(2), adjust: { strength1: 1 } })
        const st = w.slots.find((s) => s.key === 'strength1')!
        expect(st.pick?.name).toBe('Full Body Strength A')
        expect(st.tip).toBe('Add a little weight, or one more set of each exercise.')
    })

    it('copes with an empty library', () => {
        const w = suggestWeek({ ...base, sessions: [], workouts: [], report: report({ vo2max: 'Poor' }), activities: [] })
        expect(w.slots.length).toBe(3)
        expect(w.slots.every((s) => s.pick === null)).toBe(true)
        expect(w.note).toBe('3 sessions over the next 7 days.')
    })
})
