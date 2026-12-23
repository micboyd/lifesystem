import { describe, expect, it } from 'vitest'
import type { Birthday } from '../types'
import { birthdayDaysAway, upcomingBirthdays } from './birthdays'

const bday = (name: string, date: string): Birthday => ({
    _id: name,
    name,
    date,
    createdAt: '',
    updatedAt: '',
})

describe('birthdayDaysAway', () => {
    it('counts today as 0 and rolls a past one into next year', () => {
        expect(birthdayDaysAway('12-23', '2026-12-23')).toBe(0)
        expect(birthdayDaysAway('12-22', '2026-12-23')).toBe(364)
        expect(birthdayDaysAway('01-02', '2026-12-23')).toBe(10)
    })
    it('is not thrown by the clocks changing', () => {
        expect(birthdayDaysAway('03-30', '2026-03-28')).toBe(2)
        expect(birthdayDaysAway('10-26', '2026-10-24')).toBe(2)
    })
    it('puts 29 February on 1 March outside leap years', () => {
        expect(birthdayDaysAway('02-29', '2027-02-28')).toBe(1)
        expect(birthdayDaysAway('02-29', '2027-03-01')).toBe(0)
        expect(birthdayDaysAway('02-29', '2028-02-29')).toBe(0)
    })
})

describe('upcomingBirthdays', () => {
    it('keeps the next ten days, soonest first, across the new year', () => {
        const list = [bday('Far', '01-03'), bday('Edge', '01-02'), bday('Now', '12-23')]
        expect(upcomingBirthdays(list, '2026-12-23')).toEqual([
            { id: 'Now', name: 'Now', days: 0, date: '2026-12-23' },
            { id: 'Edge', name: 'Edge', days: 10, date: '2027-01-02' },
        ])
    })
})
