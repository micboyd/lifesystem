import { describe, it, expect } from 'vitest'
import { findOverloads, findFreeSlot, isHardSession, slotOf, type SlotItem } from './overload'
import type { FitnessPlanKind, FitnessPlanPart } from '../types'

/** A planned thing on a day + slot; the date defaults so most cases can skip it. */
function item(
    kind: FitnessPlanKind,
    part?: FitnessPlanPart,
    date = '2026-08-17'
): SlotItem & { id: string } {
    return { id: `${date}-${part}-${kind}-${Math.random()}`, date, part, kind }
}

describe('isHardSession', () => {
    it('counts strength and conditioning', () => {
        expect(isHardSession('workout')).toBe(true)
        expect(isHardSession('conditioning')).toBe(true)
    })
})

describe('slotOf', () => {
    it('reads an item with no slot recorded as the morning', () => {
        expect(slotOf({ date: '2026-08-17', kind: 'workout' })).toBe('morning')
        expect(slotOf({ date: '2026-08-17', part: 'evening', kind: 'workout' })).toBe('evening')
    })
})

describe('findOverloads', () => {
    it('leaves two hard sessions in one slot alone', () => {
        expect(findOverloads([item('workout', 'morning'), item('conditioning', 'morning')])).toEqual([])
        expect(findOverloads([item('workout', 'morning'), item('workout', 'morning')])).toEqual([])
    })

    it('flags three hard sessions in one slot, any mix of kinds', () => {
        const found = findOverloads([
            item('workout', 'morning'),
            item('conditioning', 'morning'),
            item('conditioning', 'morning'),
        ])
        expect(found).toHaveLength(1)
        expect(found[0].part).toBe('morning')
        expect(found[0].entries).toHaveLength(3)
    })

    it('does not count recovery sessions towards the load', () => {
        const recovery = item('conditioning', 'morning')
        const isRecovery = (e: SlotItem) => e === recovery
        expect(
            findOverloads(
                [item('workout', 'morning'), item('conditioning', 'morning'), recovery],
                isRecovery
            )
        ).toEqual([])
        const four = findOverloads(
            [
                item('workout', 'morning'),
                item('conditioning', 'morning'),
                item('workout', 'morning'),
                recovery,
            ],
            isRecovery
        )
        expect(four).toHaveLength(1)
        expect(four[0].entries).not.toContain(recovery)
    })

    it('leaves hard sessions spread across slots of the same day alone', () => {
        expect(
            findOverloads([
                item('workout', 'morning'),
                item('conditioning', 'morning'),
                item('conditioning', 'afternoon'),
            ])
        ).toEqual([])
    })

    it('leaves hard sessions in the same slot of different days alone', () => {
        expect(
            findOverloads([
                item('workout', 'morning', '2026-08-17'),
                item('conditioning', 'morning', '2026-08-17'),
                item('conditioning', 'morning', '2026-08-18'),
            ])
        ).toEqual([])
    })

    it('reads items with no slot recorded as sharing the morning', () => {
        expect(
            findOverloads([
                { date: '2026-08-17', kind: 'workout' },
                { date: '2026-08-17', kind: 'workout' },
                { date: '2026-08-17', part: 'morning', kind: 'conditioning' },
            ])
        ).toHaveLength(1)
    })

    it('returns every overloaded slot in date then slot order', () => {
        const three = (part: FitnessPlanPart, date: string) => [
            item('workout', part, date),
            item('conditioning', part, date),
            item('conditioning', part, date),
        ]
        const found = findOverloads([
            ...three('evening', '2026-08-18'),
            ...three('afternoon', '2026-08-17'),
            ...three('morning', '2026-08-17'),
        ])
        expect(found.map((o) => [o.date, o.part])).toEqual([
            ['2026-08-17', 'morning'],
            ['2026-08-17', 'afternoon'],
            ['2026-08-18', 'evening'],
        ])
    })
})

describe('findFreeSlot', () => {
    it('sends a morning session to the afternoon when it is clear', () => {
        const strength = item('workout', 'morning')
        const day = [strength, item('conditioning', 'morning')]
        expect(findFreeSlot(strength, day)).toBe('afternoon')
    })

    it('prefers the later slot when two are the same distance away', () => {
        const strength = item('workout', 'afternoon')
        const day = [strength, item('conditioning', 'afternoon')]
        expect(findFreeSlot(strength, day)).toBe('evening')
    })

    it('prefers a slot with no hard session over a nearer one with one', () => {
        const strength = item('workout', 'morning')
        const day = [strength, item('conditioning', 'morning'), item('workout', 'afternoon')]
        expect(findFreeSlot(strength, day)).toBe('evening')
    })

    it('refuses a slot already holding two items', () => {
        const strength = item('workout', 'morning')
        const day = [
            strength,
            item('conditioning', 'morning'),
            item('workout', 'afternoon'),
            item('conditioning', 'afternoon'),
        ]
        expect(findFreeSlot(strength, day)).toBe('evening')
    })

    it('honours a caller ruling a slot out', () => {
        const strength = item('workout', 'morning')
        const day = [strength, item('conditioning', 'morning')]
        expect(findFreeSlot(strength, day, (part) => part === 'afternoon')).toBe('evening')
        expect(findFreeSlot(strength, day, () => true)).toBeNull()
    })

    it('settles beside one hard session when no slot is clear of them', () => {
        const strength = item('workout', 'morning')
        const day = [
            strength,
            item('conditioning', 'morning'),
            item('workout', 'afternoon'),
            item('conditioning', 'evening'),
        ]
        expect(findFreeSlot(strength, day)).toBe('afternoon')
    })

    it('reads a slot holding only recovery as clear', () => {
        const strength = item('workout', 'morning')
        const recovery = item('conditioning', 'afternoon')
        const day = [strength, item('conditioning', 'morning'), recovery, item('workout', 'evening')]
        expect(findFreeSlot(strength, day, undefined, (e) => e === recovery)).toBe('afternoon')
    })

    it('returns null when the day has nowhere free', () => {
        const strength = item('workout', 'morning')
        const day = [
            strength,
            item('conditioning', 'morning'),
            item('workout', 'afternoon'),
            item('conditioning', 'afternoon'),
            item('workout', 'evening'),
            item('conditioning', 'evening'),
        ]
        expect(findFreeSlot(strength, day)).toBeNull()
    })

    it('ignores other days when weighing a slot', () => {
        const strength = item('workout', 'morning', '2026-08-17')
        const day = [strength, item('conditioning', 'morning', '2026-08-17')]
        // Another day's afternoon being busy is beside the point — the caller
        // passes one day's items, and only those are weighed.
        expect(findFreeSlot(strength, day)).toBe('afternoon')
    })
})

describe('a lowered slot limit (work-day afternoons)', () => {
    // 17 Aug is a work day here; 22 Aug (a Saturday) isn't.
    const workAfternoon = (date: string, part: FitnessPlanPart) =>
        date === '2026-08-17' && part === 'afternoon' ? 2 : 3

    it('flags two hard sessions in a lowered slot, and says what the limit was', () => {
        const found = findOverloads(
            [item('workout', 'afternoon'), item('conditioning', 'afternoon')],
            undefined,
            workAfternoon
        )
        expect(found).toHaveLength(1)
        expect(found[0].part).toBe('afternoon')
        expect(found[0].limit).toBe(2)
    })

    it('leaves the same pair alone on other slots and other days', () => {
        expect(
            findOverloads(
                [
                    item('workout', 'morning'),
                    item('conditioning', 'morning'),
                    item('workout', 'afternoon', '2026-08-22'),
                    item('conditioning', 'afternoon', '2026-08-22'),
                ],
                undefined,
                workAfternoon
            )
        ).toEqual([])
    })

    it('still ignores recovery in a lowered slot', () => {
        const recovery = item('conditioning', 'afternoon')
        expect(
            findOverloads([item('workout', 'afternoon'), recovery], (e) => e === recovery, workAfternoon)
        ).toEqual([])
    })

    it('keeps the default limit on an untouched overload', () => {
        const found = findOverloads([
            item('workout', 'morning'),
            item('workout', 'morning'),
            item('workout', 'morning'),
        ])
        expect(found[0].limit).toBe(3)
    })

    it('will not move a session into a lowered slot that already holds a hard one', () => {
        const strength = item('workout', 'morning')
        const day = [
            strength,
            item('conditioning', 'morning'),
            item('workout', 'morning'),
            item('conditioning', 'afternoon'),
            item('conditioning', 'evening'),
            item('conditioning', 'evening'),
        ]
        // Afternoon would make two on a work afternoon; evening is full.
        expect(findFreeSlot(strength, day, undefined, undefined, workAfternoon)).toBeNull()
        // Without the lowered limit, the afternoon takes it.
        expect(findFreeSlot(strength, day)).toBe('afternoon')
    })
})
