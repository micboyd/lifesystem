import { describe, expect, it } from 'vitest'
import { guideWeek, summarise } from './guideWeek'
import type { CoachReport } from './fitnessCoach'
import type { WeekSlot, WeekSuggestions } from './weeklyWorkouts'

// Sunday 20 Dec: the week runs Sun 20 → Sat 26.
const TODAY = '2026-12-20'

function slot(key: string, hard = false, planned: string | null = null): WeekSlot {
    return {
        key,
        label: key,
        why: '',
        hard,
        pick: planned ? null : { kind: 'conditioning', id: key, name: `${key} session`, minutes: 30 },
        planned: planned ? { date: planned, name: `${key} (planned)` } : null,
        adjust: 0,
        canEasier: true,
        canHarder: true,
        atLimit: false,
        instead: null,
    }
}

function week(slots: WeekSlot[], alsoPlanned: WeekSuggestions['alsoPlanned'] = []): WeekSuggestions {
    return { from: TODAY, to: '2026-12-26', slots, alsoPlanned, note: '' }
}

function report(call: 'rest' | 'push' | null = null, sleepPlan: CoachReport['sleepPlan'] = { usual: 25 * 60, goal: 23 * 60 + 30 }): CoachReport {
    return {
        today: call ? ({ call } as CoachReport['today']) : null,
        tasks: [],
        areas: [],
        priorities: [],
        fitnessAge: null,
        sleepPlan,
        stepGoal: 10_000,
    }
}

const dayOf = (g: ReturnType<typeof guideWeek>, key: string) => g.find((d) => d.items.some((x) => x.key === key))?.date

describe('guideWeek', () => {
    it('7 days from today, with weekday names', () => {
        const g = guideWeek(week([]), report(), TODAY)
        expect(g.map((d) => `${d.weekday} ${d.day}`)).toEqual(['Sun 20', 'Mon 21', 'Tue 22', 'Wed 23', 'Thu 24', 'Fri 25', 'Sat 26'])
        expect(g[0].isToday).toBe(true)
        expect(g.every((d) => d.note.startsWith('Rest'))).toBe(true)
    })

    it('planned sessions stay on their day', () => {
        const g = guideWeek(week([slot('intervals', true, '2026-12-22')], [{ date: '2026-12-24', name: 'Tempo', hard: false, label: 'Tempo' }]), report(), TODAY)
        expect(dayOf(g, 'intervals')).toBe('2026-12-22')
        expect(g[2].items[0].planned).toBe(true)
        expect(g[4].items[0].name).toBe('Tempo')
    })

    it('rest today means nothing today, and hard days never sit side by side', () => {
        const g = guideWeek(week([slot('intervals', true), slot('sprints', true), slot('easy'), slot('strength1')]), report('rest'), TODAY)
        expect(g[0].items).toEqual([])
        expect(g[0].note).toBe('Rest today. A gentle walk at most.')
        const hardDays = g.map((d, i) => (d.items.some((x) => x.hard) ? i : -1)).filter((i) => i >= 0)
        expect(hardDays).toHaveLength(2)
        expect(hardDays[1] - hardDays[0]).toBeGreaterThan(1)
    })

    it('the long run goes to the weekend; strength sessions aren’t on back-to-back days', () => {
        const g = guideWeek(week([slot('long'), slot('strength1'), slot('strength2')]), report('rest'), TODAY)
        expect(dayOf(g, 'long')).toBe('2026-12-26') // Saturday (Sunday is today, a rest day)
        const s1 = g.findIndex((d) => d.items.some((x) => x.key === 'strength1'))
        const s2 = g.findIndex((d) => d.items.some((x) => x.key === 'strength2'))
        expect(Math.abs(s1 - s2)).toBeGreaterThan(1)
    })

    it('recovery follows a hard day', () => {
        const g = guideWeek(week([slot('intervals', true, '2026-12-22'), slot('recovery')]), report(), TODAY)
        expect(dayOf(g, 'recovery')).toBe('2026-12-23')
        expect(g[1].note).toBe('Rest day, so you’re fresh for tomorrow.')
    })

    it('bedtime moves 15 minutes earlier, then another 15 every 4 days, never past the goal', () => {
        const g = guideWeek(week([]), report(), TODAY)
        expect(g.map((d) => d.bedtime)).toEqual(['00:45', '00:45', '00:45', '00:45', '00:30', '00:30', '00:30'])
        const close = guideWeek(week([]), report(null, { usual: 23 * 60 + 45, goal: 23 * 60 + 30 }), TODAY)
        expect(close.map((d) => d.bedtime)).toEqual(Array(7).fill('23:30'))
        expect(guideWeek(week([]), report(null, null), TODAY)[0].bedtime).toBeNull()
    })

    it('marks ideas as adds, and planned sessions as keeps', () => {
        const g = guideWeek(week([slot('intervals', true, '2026-12-22'), slot('easy')]), report(), TODAY)
        const kept = g[2].items[0]
        expect(kept.change).toBe('keep')
        const added = g.flatMap((d) => d.items).find((x) => x.key === 'easy')!
        expect(added.change).toBe('add')
        expect(summarise(g)).toEqual({ add: 1, swap: 0, move: 0, remove: 0 })
        expect(g[2].changed).toBe(false)
    })

    it('a planned session rated too hard becomes a swap', () => {
        const s = { ...slot('long', false, '2026-12-23'), adjust: -1, instead: { kind: 'conditioning' as const, id: 'x', name: 'Easy Run 30 min', minutes: 30 } }
        const g = guideWeek(week([s]), report(), TODAY)
        const item = g[3].items[0]
        expect(item.change).toBe('swap')
        expect(item.swapTo).toEqual({ name: 'Easy Run 30 min', minutes: 30 })
        expect(item.reason).toBe('You said it was too hard')
        expect(g[3].changed).toBe(true)
    })

    it('training planned on a rest day moves to another day', () => {
        const g = guideWeek(week([], [{ date: TODAY, name: 'Upper Body Strength', hard: false, label: 'Strength' }]), report('rest'), TODAY)
        expect(g[0].items[0]).toMatchObject({ change: 'movedAway', reason: 'Coach says rest today' })
        const moved = g.flatMap((d) => d.items).find((x) => x.change === 'move')!
        expect(moved.otherDay).toBe('Sun 20')
        expect(g[0].items[0].otherDay).toBe(g.find((d) => d.items.includes(moved))!.weekday + ' ' + g.find((d) => d.items.includes(moved))!.day)
        expect(g[0].note).toBe('Rest today. A gentle walk at most.')
        expect(summarise(g)).toEqual({ add: 0, swap: 0, move: 1, remove: 0 })
    })

    it('two hard days in a row: the second moves, and goes if there’s nowhere for it', () => {
        const g = guideWeek(week([slot('intervals', true, '2026-12-21')], [{ date: '2026-12-22', name: 'Match Day', hard: true, label: 'Team session' }]), report(), TODAY)
        const moved = g.flatMap((d) => d.items).find((x) => x.change === 'move')!
        expect(moved.name).toBe('Match Day')
        expect(moved.reason).toBe('Two hard days in a row')
        const dayIdx = g.findIndex((d) => d.items.includes(moved))
        expect(Math.abs(dayIdx - 1)).toBeGreaterThan(1)

        // Every other day already hard-adjacent: nowhere to go, so it's removed.
        const full = guideWeek(
            week([], [
                { date: '2026-12-21', name: 'A', hard: true, label: 'Hard intervals' },
                { date: '2026-12-22', name: 'B', hard: true, label: 'Hard intervals' },
                { date: '2026-12-24', name: 'C', hard: true, label: 'Hard intervals' },
                { date: '2026-12-26', name: 'D', hard: true, label: 'Hard intervals' },
            ]),
            report(),
            TODAY
        )
        expect(full[2].items[0]).toMatchObject({ name: 'B', change: 'remove', reason: 'Two hard days in a row' })
    })
})
