import { describe, expect, it } from 'vitest'
import { nutritionParams, nutritionPlace } from './nutritionNav'

const mondayOf = (d: string) => (d >= '2027-01-04' ? '2027-01-04' : '2026-12-28')
const place = (q: string) => nutritionPlace(new URLSearchParams(q), '2026-12-29', mondayOf)

describe('nutrition places', () => {
    it('reads a tab and any day of its week', () => {
        expect(place('tab=cook&week=2027-01-06')).toEqual({ tab: 'cook', week: '2027-01-04' })
        expect(place('tab=library')).toEqual({ tab: 'meals', week: '2026-12-28' })
        expect(place('tab=nope&week=2027-99-99')).toEqual({ tab: 'planner', week: '2026-12-28' })
    })
    it('round trips, leaving out the usual', () => {
        expect(nutritionParams({ tab: 'planner', week: '2026-12-28' }, '2026-12-28')).toEqual({})
        expect(nutritionParams({ tab: 'shopping', week: '2027-01-04' }, '2026-12-28')).toEqual({ tab: 'shopping', week: '2027-01-04' })
    })
})
