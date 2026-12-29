import { describe, expect, it } from 'vitest'
import { bandCells, untilLabel } from './blocks'
import type { Block } from '../types'

const block = (id: string, startDate: string, endDate: string): Block => ({ id, name: id, startDate, endDate, color: 'blue', current: false })
const shape = (cells: ReturnType<typeof bandCells>) => cells.map((c) => `${c.day}+${c.span}${c.block ? ` ${c.block.id}` : ''}`)

describe('bandCells', () => {
    it('is empty when no block touches the month', () => {
        expect(bandCells([block('a', '2027-03-01', '2027-03-31')], '2027-02-01', 28)).toEqual([])
    })

    it('fills the month for a block running through it, across a year end too', () => {
        const a = block('a', '2026-11-10', '2027-02-03')
        expect(shape(bandCells([a], '2026-12-01', 31))).toEqual(['1+31 a'])
        expect(shape(bandCells([a], '2027-02-01', 28)).slice(0, 2)).toEqual(['1+3 a', '4+1'])
    })

    it('puts back-to-back blocks side by side and covers every day once', () => {
        const cells = bandCells([block('b', '2027-04-11', '2027-04-29'), block('a', '2027-04-02', '2027-04-10')], '2027-04-01', 30)
        expect(shape(cells)).toEqual(['1+1', '2+9 a', '11+19 b', '30+1'])
        expect(cells.reduce((n, c) => n + c.span, 0)).toBe(30)
    })

    it('keeps a one-day block to one day', () => {
        expect(shape(bandCells([block('a', '2027-02-28', '2027-02-28')], '2027-02-01', 28))).toContain('28+1 a')
    })
})

describe('untilLabel', () => {
    it('adds the year only when it differs from today’s', () => {
        expect(untilLabel(block('a', '2027-01-04', '2027-04-30'), '2027-02-01')).toBe('until 30 April')
        expect(untilLabel(block('a', '2026-11-04', '2027-04-30'), '2026-12-29')).toBe('until 30 April 2027')
    })
})
