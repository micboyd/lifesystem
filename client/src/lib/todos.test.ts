import { describe, expect, it } from 'vitest'
import {
    branchIds,
    branchProgress,
    buildTree,
    countLabel,
    dayLabel,
    hideDone,
    siblingsOf,
} from './todos'
import type { Todo } from '../types'

const t = (id: string, parent: string | null, order: number, extra: Partial<Todo> = {}): Todo => ({
    _id: id,
    date: '2026-12-18',
    text: id,
    done: false,
    flagged: false,
    parent,
    order,
    rolled: 0,
    createdAt: '2026-12-18T09:00:00Z',
    updatedAt: '2026-12-18T09:00:00Z',
    ...extra,
})

describe('buildTree', () => {
    it('nests children and sorts by order, starred first', () => {
        const tree = buildTree([
            t('b', null, 1),
            t('a', null, 0),
            t('c', null, 2, { flagged: true }),
            t('a2', 'a', 1),
            t('a1', 'a', 0),
        ])
        expect(tree.map((n) => n._id)).toEqual(['c', 'a', 'b'])
        expect(tree[1].children.map((n) => n._id)).toEqual(['a1', 'a2'])
    })

    it('shows orphans at the top level', () => {
        const tree = buildTree([t('x', 'gone', 0)])
        expect(tree.map((n) => n._id)).toEqual(['x'])
    })
})

describe('branch helpers', () => {
    const tree = buildTree([
        t('a', null, 0),
        t('a1', 'a', 0, { done: true }),
        t('a2', 'a', 1),
        t('a2x', 'a2', 0, { done: true }),
        t('b', null, 1, { done: true }),
    ])

    it('counts progress over the whole branch', () => {
        expect(branchProgress(tree[0])).toEqual({ done: 2, total: 3 })
    })

    it('lists branch ids', () => {
        expect(branchIds(tree[0])).toEqual(['a', 'a1', 'a2', 'a2x'])
    })

    it('finds siblings', () => {
        expect(siblingsOf(tree, 'a2').map((n) => n._id)).toEqual(['a1', 'a2'])
        expect(siblingsOf(tree, 'b').map((n) => n._id)).toEqual(['a', 'b'])
    })

    it('hides done items but keeps done parents with open children', () => {
        const shown = hideDone(tree)
        expect(shown.map((n) => n._id)).toEqual(['a'])
        expect(shown[0].children.map((n) => n._id)).toEqual(['a2'])
        expect(shown[0].children[0].children).toEqual([])
    })
})

describe('labels', () => {
    it('names nearby days', () => {
        expect(dayLabel('2026-12-18', '2026-12-18')).toBe('Today')
        expect(dayLabel('2026-12-19', '2026-12-18')).toBe('Tomorrow')
        expect(dayLabel('2026-12-17', '2026-12-18')).toBe('Yesterday')
        expect(dayLabel('2026-12-21', '2026-12-18')).toBe('Mon 21 Dec')
    })

    it('counts', () => {
        expect(countLabel(0)).toBe('Nothing to do')
        expect(countLabel(1)).toBe('1 to-do')
        expect(countLabel(4)).toBe('4 to-dos')
    })
})
