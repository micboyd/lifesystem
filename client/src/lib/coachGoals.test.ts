import { describe, it, expect } from 'vitest'
import { checkpoints, goalFromIdea, monthEnd, planCoachGoals, readCoachGoal, weeksBetween } from './coachGoals'
import { goalProgress } from './fitnessGoals'
import type { Area, AreaKey, CoachReport, Rung, Tier } from './fitnessCoach'
import type { FitnessGoal } from '../types'

const TODAY = '2026-12-20'

/** An area at `tier` with weeks to Fair, Good, Excellent (null = can't judge). */
function area(key: AreaKey, tier: Tier | null, weeks: (number | null)[], urgency = 0.5): Area {
    const stages = ['Fair', 'Good', 'Excellent'] as const
    const at = tier ? ['Poor', 'Fair', 'Good', 'Excellent'].indexOf(tier) : 0
    const ladder: Rung[] = stages.map((t, i) => {
        const reached = i < at
        const w = reached ? 0 : weeks[i]
        return { tier: t, target: `${t} target`, reached, weeks: w, weeksHalf: w === null ? null : w * 2 }
    })
    return {
        key,
        title: key[0].toUpperCase() + key.slice(1),
        verdict: 'ok',
        value: '42',
        headline: '',
        actions: [],
        why: '',
        facts: [],
        urgency,
        tier,
        ladder,
        route: ladder.filter((r) => !r.reached).map((r) => ({ tier: r.tier, target: r.target, when: '', weeks: r.weeks, steps: [`do ${r.tier}`] })),
    }
}

function report(areas: Area[]): CoachReport {
    return { today: null, tasks: [], sleepPlan: null, stepGoal: 10000, areas, priorities: [], fitnessAge: null }
}

describe('dates', () => {
    it('month end and weeks', () => {
        expect(monthEnd(2027, 1)).toBe('2027-02-28')
        expect(monthEnd(2027, 11)).toBe('2027-12-31')
        expect(weeksBetween(TODAY, '2027-01-31')).toBe(6)
    })
})

describe('planCoachGoals', () => {
    const r = report([
        area('sleep', 'Poor', [4, 8, 14], 0.9),
        area('vo2max', 'Fair', [0, 20, 60], 0.6),
        area('hills', 'Good', [0, 0, 80], 0.2),
        area('body', 'Excellent', [0, 0, 0]),
        area('stress', null, [null, null, null]),
    ])

    it('takes the highest level that fits by the date', () => {
        const plan = planCoachGoals(r, TODAY, '2027-06-30', 'full') // 27 weeks
        expect(plan.weeksAvailable).toBe(27)
        const sleep = plan.ideas.find((i) => i.area === 'sleep')!
        expect(sleep.tier).toBe('Excellent')
        expect(sleep.process.map((s) => s.tier)).toEqual(['Fair', 'Good', 'Excellent'])
        expect(sleep.process[0].due).toBe('2027-01-17')
        expect(sleep.process[0].steps).toEqual(['do Fair'])
        const vo2 = plan.ideas.find((i) => i.area === 'vo2max')!
        expect(vo2.tier).toBe('Good')
        expect(vo2.process.map((s) => s.tier)).toEqual(['Good'])
    })

    it('half effort takes twice as long', () => {
        const plan = planCoachGoals(r, TODAY, '2027-06-30', 'half')
        expect(plan.ideas.find((i) => i.area === 'sleep')!.tier).toBe('Good')
        expect(plan.ideas.find((i) => i.area === 'vo2max')).toBeUndefined()
    })

    it('says why areas are left out', () => {
        const plan = planCoachGoals(r, TODAY, '2027-06-30', 'full')
        const why = Object.fromEntries(plan.skipped.map((s) => [s.area, s.reason]))
        expect(why.hills).toMatch(/Excellent takes .* after your date/)
        expect(why.body).toMatch(/Already Excellent/)
        expect(why.stress).toMatch(/Not enough/)
    })

    it('puts the most useful first', () => {
        const plan = planCoachGoals(r, TODAY, '2028-12-31', 'full')
        expect(plan.ideas.map((i) => i.area)).toEqual(['sleep', 'vo2max', 'hills'])
    })

    it('lays every level on one timeline', () => {
        const plan = planCoachGoals(r, TODAY, '2027-06-30', 'full')
        const cps = checkpoints(plan.ideas)
        expect(cps.map((c) => c.due)).toEqual([...cps.map((c) => c.due)].sort())
        expect(cps[0].items[0]).toMatchObject({ area: 'sleep', tier: 'Fair' })
    })
})

describe('readCoachGoal', () => {
    const plan = planCoachGoals(report([area('sleep', 'Poor', [4, 8, 14])]), TODAY, '2027-06-30', 'full')
    const goal = { _id: 'g', createdAt: '', updatedAt: '', ...goalFromIdea(plan.ideas[0], TODAY, '2027-06-30', 'full') } as FitnessGoal

    it('counts down the weeks left', () => {
        const later = [area('sleep', 'Fair', [0, 3, 7])]
        const r = readCoachGoal(goal, later, '2027-01-20')
        expect(r.pct).toBe(50) // 7 of 14 weeks gone
        expect(r.stages.map((s) => s.state)).toEqual(['done', 'next', 'later'])
        expect(r.note).toMatch(/Next: Good by/)
    })

    it('flags a missed checkpoint', () => {
        const r = readCoachGoal(goal, [area('sleep', 'Poor', [2, 6, 12])], '2027-02-01')
        expect(r.stages[0].state).toBe('behind')
        expect(r.note).toMatch(/Behind: Fair was due/)
    })

    it('is hit once the level is reached', () => {
        const p = goalProgress(goal, { workouts: [], conditioning: [], sessionGroup: {}, runs: [], restingHr: [], readCoach: (g, day) => readCoachGoal(g, [area('sleep', 'Excellent', [0, 0, 0])], day) }, '2027-05-01')
        expect(p.status).toBe('hit')
        expect(p.hitOn).toBe('2027-05-01')
    })

    it('waits for Coach data', () => {
        const p = goalProgress(goal, { workouts: [], conditioning: [], sessionGroup: {}, runs: [], restingHr: [], readCoach: (g, day) => readCoachGoal(g, null, day) }, '2027-01-01')
        expect(p.status).toBe('none')
        expect(p.target).toBe('Sleep: Excellent (Excellent target)')
    })
})
