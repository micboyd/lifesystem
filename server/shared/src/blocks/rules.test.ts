import { describe, expect, it } from 'vitest'
import { blockDatesError, blockOn, blockRange, blocksOverlap } from './rules'

const span = (startDate: string, endDate: string) => ({ startDate, endDate })

describe('block rules', () => {
    it('accepts one-day and leap-day blocks; refuses made-up days and an end before the start', () => {
        expect(blockDatesError(span('2027-01-04', '2027-01-04'))).toBeNull()
        expect(blockDatesError(span('2028-02-29', '2028-03-01'))).toBeNull()
        expect(blockDatesError(span('2027-02-29', '2027-03-01'))).toMatch(/2027-02-29 is not a real date/)
        expect(blockDatesError(span('2027-01-05', '2027-01-04'))).toMatch(/before the start/)
    })

    it('counts both ends: sharing one day overlaps, back to back does not', () => {
        const base = span('2027-01-04', '2027-04-30')
        expect(blocksOverlap(base, span('2027-04-30', '2027-05-31'))).toBe(true)
        expect(blocksOverlap(base, span('2027-05-01', '2027-05-31'))).toBe(false)
        expect(blocksOverlap(span('2026-12-01', '2027-01-03'), base)).toBe(false)
        expect(blocksOverlap(base, span('2027-02-01', '2027-02-02'))).toBe(true)
    })

    it('finds the block on its first and last day, and none either side', () => {
        const base = span('2027-01-04', '2027-04-30')
        expect(blockOn([base], '2027-01-03')).toBeNull()
        expect(blockOn([base], '2027-01-04')).toBe(base)
        expect(blockOn([base], '2027-04-30')).toBe(base)
        expect(blockOn([base], '2027-05-01')).toBeNull()
    })

    it('writes ranges in words', () => {
        expect(blockRange(span('2027-01-04', '2027-04-30'))).toBe('4 January to 30 April 2027')
        expect(blockRange(span('2026-11-01', '2027-01-03'))).toBe('1 November 2026 to 3 January 2027')
        expect(blockRange(span('2027-01-04', '2027-01-04'))).toBe('4 January 2027')
    })
})
