import { describe, expect, it } from 'vitest'
import { weekFromUrl, weekToUrl } from './weekInUrl'

const today = '2026-12-29' // a Tuesday

describe('the week in the URL', () => {
    it('is this week with nothing or nonsense there', () => {
        for (const w of [null, '', 'soon', '2026-99-99']) expect(weekFromUrl(w, today)).toBe('2026-12-28')
    })
    it('takes any day as its week', () => expect(weekFromUrl('2027-01-07', today)).toBe('2027-01-04'))
    it('only writes a week that is not this one', () => {
        expect(weekToUrl('2026-12-28', today)).toEqual({})
        expect(weekToUrl('2027-01-04', today)).toEqual({ week: '2027-01-04' })
    })
})
