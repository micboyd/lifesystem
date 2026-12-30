import { describe, expect, it } from 'vitest'
import {
    moveSection,
    newBlock,
    newSection,
    readPlan,
    schedule,
    sectionSeconds,
    writePlan,
    type Plan,
} from './sessionEdit'
import type { Phased, SessionPart } from '../types'

const interval = { do: 'Run', seconds: 30, effort: 'Easy', rest: { do: 'Walk', seconds: 60 } }
const session: Phased<SessionPart> = {
    warmUp: [{ name: 'Ease in', startMin: 0, endMin: 5, reps: [{ do: 'Walk', seconds: 300 }] }],
    main: [{ name: 'Run and walk', startMin: 5, endMin: 20, roundLabel: 'run', reps: Array(10).fill(interval) }],
    coolDown: [{ name: 'Wind down', startMin: 20, endMin: 25, reps: [{ do: 'Walk', seconds: 300 }] }],
}

const editMain = (plan: Plan, patch: object): Plan => ({
    ...plan,
    main: plan.main.map((s, i) => (i === 0 ? { ...s, ...patch } : s)),
})

describe('reading a session', () => {
    it('folds identical reps into one block and works the length out', () => {
        const plan = readPlan(session)
        expect(plan.main[0].blocks.map((b) => b.times)).toEqual([10])
        expect(plan.main[0].minutes).toBeUndefined()
        expect(schedule(plan).total).toBe(25 * 60)
    })
    it('keeps a length the reps do not add up to', () => {
        const plan = readPlan({
            ...session,
            main: [{ name: 'Run', detail: '5 km', startMin: 5, endMin: 38 }],
        })
        expect(plan.main[0].minutes).toBe(33)
    })
})

describe('saving', () => {
    it('gives an untouched session back as it was', () => {
        expect(writePlan(readPlan(session))).toEqual(session)
    })
    it('moves every later section when one changes length', () => {
        const plan = readPlan(session)
        const block = plan.main[0].blocks[0]
        const out = writePlan(editMain(plan, { blocks: [{ ...block, times: 12 }] }))
        expect(out.main[0].reps).toHaveLength(12)
        expect([out.main[0].endMin, out.coolDown[0].startMin, out.coolDown[0].endMin]).toEqual([23, 23, 28])
        // The old counter wording went with the old reps.
        expect(out.main[0].roundLabel).toBeUndefined()
    })
    it('names an unnamed section rather than dropping it, and drops empty ones', () => {
        const plan = readPlan()
        const row = { ...newSection(), blocks: [newBlock({ do: 'Row', metres: 500, effort: ' ' }), newBlock()] }
        const out = writePlan({ ...plan, main: [row, newSection()] })
        expect(out.main).toEqual([{ name: 'Row', reps: [{ do: 'Row', metres: 500 }] }])
    })
})

describe('times', () => {
    it('stops after a section with no length, until it is given one', () => {
        const plan = readPlan(session)
        const open = editMain(plan, { blocks: [newBlock({ do: 'Run', metres: 400 })] })
        expect(sectionSeconds(open.main[0])).toBeUndefined()
        expect(schedule(open).total).toBeUndefined()
        expect(writePlan(open).coolDown[0].startMin).toBeUndefined()
        expect(schedule(editMain(open, { minutes: 4 })).total).toBe(14 * 60)
    })
})

describe('moving a section', () => {
    it('steps into the next phase at the edge, and stops at the ends', () => {
        const plan = readPlan(session)
        const key = plan.main[0].key
        const up = moveSection(plan, key, -1)
        expect([up.warmUp.length, up.main.length]).toEqual([2, 0])
        expect(up.warmUp[1].key).toBe(key)
        expect(moveSection(plan, plan.warmUp[0].key, -1)).toBe(plan)
    })
})
