import { describe, expect, it } from 'vitest'
import { isUndoShortcut, pushCapped, UNDO_LIMIT } from './undoStack'

describe('pushCapped', () => {
    it('keeps the newest items, dropping the oldest past the cap', () => {
        let stack: number[] = []
        for (let i = 1; i <= UNDO_LIMIT + 5; i++) stack = pushCapped(stack, i)
        expect(stack).toHaveLength(UNDO_LIMIT)
        expect(stack[0]).toBe(6)
        expect(stack[stack.length - 1]).toBe(UNDO_LIMIT + 5)
    })
})

describe('isUndoShortcut', () => {
    const key = (over: Partial<KeyboardEvent>) =>
        isUndoShortcut({
            key: 'z',
            metaKey: false,
            ctrlKey: false,
            shiftKey: false,
            altKey: false,
            ...over,
        })

    it('takes Cmd+Z and Ctrl+Z, either case', () => {
        expect(key({ metaKey: true })).toBe(true)
        expect(key({ ctrlKey: true })).toBe(true)
        expect(key({ ctrlKey: true, key: 'Z' })).toBe(true)
    })

    it('leaves redo, a bare Z and other keys alone', () => {
        expect(key({ metaKey: true, shiftKey: true })).toBe(false)
        expect(key({})).toBe(false)
        expect(key({ metaKey: true, key: 'y' })).toBe(false)
    })
})
