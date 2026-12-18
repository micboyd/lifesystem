/**
 * Tree helpers for to-dos stored flat with a `parent` pointer. Pure, so the
 * controller can work on one day's items in memory.
 */

export interface TodoNode {
    id: string
    parent: string | null
    order: number
}

/** The ids of every descendant of `rootId` (not including it). */
export function descendantIds(items: TodoNode[], rootId: string): string[] {
    const byParent = new Map<string, TodoNode[]>()
    for (const item of items) {
        if (!item.parent) continue
        const list = byParent.get(item.parent) ?? []
        list.push(item)
        byParent.set(item.parent, list)
    }
    const out: string[] = []
    const stack = [rootId]
    const seen = new Set<string>([rootId])
    while (stack.length) {
        const id = stack.pop()!
        for (const child of byParent.get(id) ?? []) {
            if (seen.has(child.id)) continue
            seen.add(child.id)
            out.push(child.id)
            stack.push(child.id)
        }
    }
    return out
}

/**
 * Drop any id whose ancestor is also in the list, so acting on "a parent and
 * its child" acts on the branch once.
 */
export function topmostIds(items: TodoNode[], ids: string[]): string[] {
    const wanted = new Set(ids)
    const byId = new Map(items.map((i) => [i.id, i]))
    return ids.filter((id) => {
        let p = byId.get(id)?.parent ?? null
        const seen = new Set<string>()
        while (p && !seen.has(p)) {
            if (wanted.has(p)) return false
            seen.add(p)
            p = byId.get(p)?.parent ?? null
        }
        return true
    })
}

/** True if making `parentId` the parent of `id` would put `id` inside its own branch. */
export function wouldCycle(items: TodoNode[], id: string, parentId: string): boolean {
    return id === parentId || descendantIds(items, id).includes(parentId)
}

/** One past the largest `order` among the given parent's children. */
export function nextOrder(items: TodoNode[], parent: string | null): number {
    const siblings = items.filter((i) => (i.parent ?? null) === parent)
    return siblings.length ? Math.max(...siblings.map((s) => s.order)) + 1 : 0
}
