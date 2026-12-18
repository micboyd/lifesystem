import { describe, expect, it } from 'vitest'
import { descendantIds, nextOrder, topmostIds, wouldCycle, type TodoNode } from './todoTree'

const items: TodoNode[] = [
    { id: 'a', parent: null, order: 0 },
    { id: 'a1', parent: 'a', order: 0 },
    { id: 'a2', parent: 'a', order: 1 },
    { id: 'a1x', parent: 'a1', order: 0 },
    { id: 'b', parent: null, order: 1 },
]

describe('todoTree', () => {
    it('finds every descendant', () => {
        expect(descendantIds(items, 'a').sort()).toEqual(['a1', 'a1x', 'a2'])
        expect(descendantIds(items, 'b')).toEqual([])
    })

    it('keeps only the topmost of nested ids', () => {
        expect(topmostIds(items, ['a1x', 'a', 'b'])).toEqual(['a', 'b'])
        expect(topmostIds(items, ['a1', 'a2'])).toEqual(['a1', 'a2'])
    })

    it('spots cycles', () => {
        expect(wouldCycle(items, 'a', 'a1x')).toBe(true)
        expect(wouldCycle(items, 'a', 'a')).toBe(true)
        expect(wouldCycle(items, 'a1x', 'b')).toBe(false)
    })

    it('places new items after their siblings', () => {
        expect(nextOrder(items, null)).toBe(2)
        expect(nextOrder(items, 'a')).toBe(2)
        expect(nextOrder(items, 'a2')).toBe(0)
    })
})
