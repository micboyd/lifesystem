import { isNew, sortLibrary, type LibrarySort } from './librarySort'

/**
 * The pure half of the shared library (components/Library.tsx): search,
 * category, "new this week", sort, paging and the ticked selection. Every
 * library in the app runs its list through these, so they all behave alike.
 */

export interface LibraryItemBase {
    name: string
    createdAt?: string
    updatedAt?: string
}

/** One option in a library's category filter. `match` says which items are in it. */
export interface LibraryCategory<T> {
    value: string
    label: string
    /** The colour on its rows, when the category decides it. */
    color?: string
    match: (item: T) => boolean
}

/** A sort a library adds on top of the shared ones (e.g. "Most protein"). */
export interface LibraryExtraSort<T> {
    value: string
    label: string
    compare: (a: T, b: T) => number
}

/** Each category with how many items it holds — the empty ones left out. */
export function categoryCounts<T>(items: T[], categories: LibraryCategory<T>[]): (LibraryCategory<T> & { count: number })[] {
    return categories.map((c) => ({ ...c, count: items.filter(c.match).length })).filter((c) => c.count > 0)
}

/** Lower-cased words of a query; an item matches when its text holds every one. */
export function matchesQuery(text: string, query: string): boolean {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return true
    const hay = text.toLowerCase()
    return words.every((w) => hay.includes(w))
}

export function filterLibrary<T extends LibraryItemBase>(
    items: T[],
    opts: {
        query: string
        text: (item: T) => string
        category: string
        categories: LibraryCategory<T>[]
        newOnly: boolean
        now?: number
    }
): T[] {
    const cat = opts.category === 'all' ? null : opts.categories.find((c) => c.value === opts.category)
    return items.filter(
        (i) =>
            (!cat || cat.match(i)) &&
            (!opts.newOnly || isNew(i, opts.now)) &&
            matchesQuery(opts.text(i), opts.query)
    )
}

/** The shared sorts, or one of the library's own. `library` keeps the order given. */
export function sortItems<T extends LibraryItemBase>(items: T[], sort: string, extra: LibraryExtraSort<T>[] = []): T[] {
    const own = extra.find((s) => s.value === sort)
    if (own) return [...items].sort(own.compare)
    return sortLibrary(items, sort as LibrarySort)
}

export interface LibraryPage<T> {
    items: T[]
    page: number
    pageCount: number
    /** 1-based, for "21–40 of 64"; 0 when empty. */
    from: number
    to: number
}

export function pageOf<T>(items: T[], page: number, size: number): LibraryPage<T> {
    const pageCount = Math.max(1, Math.ceil(items.length / size))
    const p = Math.min(Math.max(1, page), pageCount)
    const start = (p - 1) * size
    const slice = items.slice(start, start + size)
    return { items: slice, page: p, pageCount, from: slice.length ? start + 1 : 0, to: start + slice.length }
}

/** Tick or untick several ids at once. */
export function setTicked(selected: ReadonlySet<string>, ids: string[], on: boolean): Set<string> {
    const next = new Set(selected)
    for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
    }
    return next
}

/**
 * Only what's still in view stays ticked: a search, filter or delete that hides
 * an item unticks it, so a delete never takes anything you can't see listed.
 * Hands back the same set when nothing changed.
 */
export function keepVisible(selected: ReadonlySet<string>, visible: ReadonlySet<string>): ReadonlySet<string> {
    for (const id of selected) if (!visible.has(id)) return new Set([...selected].filter((x) => visible.has(x)))
    return selected
}

/** "3 meals", "1 workout". */
export function countOf(n: number, noun: string, plural = `${noun}s`): string {
    return `${n.toLocaleString('en-GB')} ${n === 1 ? noun : plural}`
}
