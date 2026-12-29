import { describe, expect, it } from 'vitest'
import { getCalendarFilters, setRowHidden, showAllCalendarFilters, toggleBlocks } from './calendarFilters'

describe('calendar filters: blocks', () => {
    it('starts off, toggles, and is left alone by Show all', () => {
        expect(getCalendarFilters().blocks).toBe(false)
        toggleBlocks()
        setRowHidden('leave', true)
        showAllCalendarFilters()
        expect(getCalendarFilters().blocks).toBe(true)
        expect(getCalendarFilters().rows.size).toBe(0)
        toggleBlocks()
        expect(getCalendarFilters().blocks).toBe(false)
    })
})
