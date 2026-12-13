import { describe, expect, it } from 'vitest'
import { categoryCounts, countOf, filterLibrary, keepVisible, matchesQuery, pageOf, setTicked, sortItems, type LibraryCategory } from './libraryView'

interface Item {
    _id: string
    name: string
    kind: 'a' | 'b'
    kcal: number
    createdAt?: string
}

const NOW = Date.parse('2026-12-13T12:00:00Z')
const items: Item[] = [
    { _id: '1', name: 'Chicken rice', kind: 'a', kcal: 600, createdAt: '2026-12-12T10:00:00Z' },
    { _id: '2', name: 'Oats', kind: 'b', kcal: 350, createdAt: '2026-10-01T10:00:00Z' },
    { _id: '3', name: 'Beef chilli rice', kind: 'a', kcal: 700, createdAt: '2026-11-01T10:00:00Z' },
]
const cats: LibraryCategory<Item>[] = [
    { value: 'a', label: 'A', match: (i) => i.kind === 'a' },
    { value: 'b', label: 'B', match: (i) => i.kind === 'b' },
    { value: 'c', label: 'C', match: () => false },
]
const base = { query: '', text: (i: Item) => i.name, category: 'all', categories: cats, newOnly: false, now: NOW }

describe('library view', () => {
    it('matches every word of the search, in any order', () => {
        expect(matchesQuery('Beef chilli rice', 'rice beef')).toBe(true)
        expect(matchesQuery('Beef chilli rice', 'rice pork')).toBe(false)
        expect(matchesQuery('anything', '  ')).toBe(true)
    })

    it('filters by search, category and new this week together', () => {
        expect(filterLibrary(items, { ...base, query: 'rice' }).map((i) => i._id)).toEqual(['1', '3'])
        expect(filterLibrary(items, { ...base, category: 'b' }).map((i) => i._id)).toEqual(['2'])
        expect(filterLibrary(items, { ...base, newOnly: true }).map((i) => i._id)).toEqual(['1'])
        expect(filterLibrary(items, { ...base, category: 'a', query: 'beef' }).map((i) => i._id)).toEqual(['3'])
    })

    it('counts categories and drops the empty ones', () => {
        expect(categoryCounts(items, cats).map((c) => [c.value, c.count])).toEqual([
            ['a', 2],
            ['b', 1],
        ])
    })

    it('sorts by the shared sorts or a library’s own', () => {
        expect(sortItems(items, 'name').map((i) => i._id)).toEqual(['3', '1', '2'])
        expect(sortItems(items, 'library').map((i) => i._id)).toEqual(['1', '2', '3'])
        const extra = [{ value: 'lightest', label: 'Lightest', compare: (a: Item, b: Item) => a.kcal - b.kcal }]
        expect(sortItems(items, 'lightest', extra).map((i) => i._id)).toEqual(['2', '1', '3'])
    })

    it('pages and clamps past the end', () => {
        const list = Array.from({ length: 45 }, (_, i) => i)
        expect(pageOf(list, 3, 20)).toMatchObject({ page: 3, pageCount: 3, from: 41, to: 45 })
        expect(pageOf(list, 9, 20).page).toBe(3)
        expect(pageOf([], 1, 20)).toMatchObject({ page: 1, pageCount: 1, from: 0, to: 0 })
    })

    it('ticks, unticks and keeps only what is visible', () => {
        const s = setTicked(new Set(['1']), ['2', '3'], true)
        expect([...s]).toEqual(['1', '2', '3'])
        expect([...setTicked(s, ['1', '3'], false)]).toEqual(['2'])
        const same = new Set(['1'])
        expect(keepVisible(same, new Set(['1', '2']))).toBe(same)
        expect([...keepVisible(s, new Set(['2']))]).toEqual(['2'])
    })

    it('says counts in words', () => {
        expect(countOf(1, 'meal')).toBe('1 meal')
        expect(countOf(1200, 'meal')).toBe('1,200 meals')
        expect(countOf(2, 'activity', 'activities')).toBe('2 activities')
    })
})
