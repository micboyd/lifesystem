import { describe, expect, it } from 'vitest'
import { legacyWeek, weekOf } from './shoppingController'

describe('weekOf', () => {
    it('names a week by its Monday', () => {
        expect(weekOf('2026-12-23')).toBe('2026-12-21') // Wednesday
        expect(weekOf('2026-12-27')).toBe('2026-12-21') // Sunday ends the week
        expect(weekOf('2027-01-01')).toBe('2026-12-28') // across a year
    })
    it('is this week when none is given, or it is not a date', () => {
        expect(weekOf(undefined, '2026-12-23')).toBe('2026-12-21')
        expect(weekOf('next week', '2026-12-23')).toBe('2026-12-21')
        expect(weekOf(['2026-12-30'], '2026-12-23')).toBe('2026-12-21')
    })
})

describe('legacyWeek', () => {
    it('takes the week Prep was cooking for', () => {
        expect(legacyWeek({ prep: { from: '2026-12-15' }, updatedAt: new Date('2026-12-23T10:00:00Z') })).toBe('2026-12-14')
    })
    it('else the week it was last changed in', () => {
        expect(legacyWeek({ prep: null, updatedAt: new Date('2026-12-23T10:00:00Z') })).toBe('2026-12-21')
    })
})
