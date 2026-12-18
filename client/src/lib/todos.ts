import type { Todo } from '../types'

/** A to-do with its sub-items, sorted. */
export interface TodoTree extends Todo {
    children: TodoTree[]
}

/** Starred first, then by order, then oldest first. */
function compare(a: Todo, b: Todo): number {
    if (a.flagged !== b.flagged) return a.flagged ? -1 : 1
    if (a.order !== b.order) return a.order - b.order
    return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0
}

/**
 * Nest a flat list by `parent`. An item whose parent isn't in the list (it sits
 * on another day, or was deleted) shows at the top level rather than vanishing.
 */
export function buildTree(items: Todo[]): TodoTree[] {
    const nodes = new Map<string, TodoTree>(items.map((t) => [t._id, { ...t, children: [] }]))
    const roots: TodoTree[] = []
    for (const node of nodes.values()) {
        const parent = node.parent ? nodes.get(node.parent) : undefined
        if (parent && parent !== node) parent.children.push(node)
        else roots.push(node)
    }
    const sort = (list: TodoTree[]) => {
        list.sort(compare)
        for (const n of list) sort(n.children)
    }
    sort(roots)
    return roots
}

/** Done and total counts over a node's whole branch (not counting itself). */
export function branchProgress(node: TodoTree): { done: number; total: number } {
    let done = 0
    let total = 0
    const walk = (list: TodoTree[]) => {
        for (const c of list) {
            total++
            if (c.done) done++
            walk(c.children)
        }
    }
    walk(node.children)
    return { done, total }
}

/** Every id in a node's branch, itself included. */
export function branchIds(node: TodoTree): string[] {
    return [node._id, ...node.children.flatMap(branchIds)]
}

/** Find a node anywhere in the tree. */
export function findNode(tree: TodoTree[], id: string): TodoTree | null {
    for (const n of tree) {
        if (n._id === id) return n
        const hit = findNode(n.children, id)
        if (hit) return hit
    }
    return null
}

/** The list a node sits in (its parent's children, or the roots). */
export function siblingsOf(tree: TodoTree[], id: string): TodoTree[] {
    if (tree.some((n) => n._id === id)) return tree
    for (const n of tree) {
        const hit = siblingsOf(n.children, id)
        if (hit.length) return hit
    }
    return []
}

/** Drop hidden-when-done items: done leaves and done branches with nothing open in them. */
export function hideDone(tree: TodoTree[]): TodoTree[] {
    return tree
        .map((n) => ({ ...n, children: hideDone(n.children) }))
        .filter((n) => !n.done || n.children.length > 0)
}

/** "Today", "Tomorrow", "Yesterday", else e.g. "Mon 21 Dec". */
export function dayLabel(date: string, today: string): string {
    const d = (k: string) => {
        const [y, m, day] = k.split('-').map(Number)
        return Date.UTC(y, m - 1, day)
    }
    const diff = Math.round((d(date) - d(today)) / 86_400_000)
    if (diff === 0) return 'Today'
    if (diff === 1) return 'Tomorrow'
    if (diff === -1) return 'Yesterday'
    const [y, m, day] = date.split('-').map(Number)
    return new Date(y, m - 1, day).toLocaleDateString('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
    })
}

/** "3 to-dos" / "1 to-do" / "Nothing to do". */
export function countLabel(n: number): string {
    if (n === 0) return 'Nothing to do'
    return `${n} to-do${n === 1 ? '' : 's'}`
}
