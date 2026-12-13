import { useCallback, useEffect, useState } from 'react'
import { addToShopping, getShopping } from '../../services/shopping'
import { trayOf } from '../../lib/shopping'
import { useToast } from '../../context/ToastContext'
import type { ShoppingGroup, ShoppingList } from '../../types'

/**
 * The shopping list's shared pieces: the hook that holds it (shared by the
 * Meals tab's "Add to shopping" and the Shopping list tab) and a couple of
 * labels. The tab itself is ShoppingTab.tsx.
 */

export type ShopKind = 'meal'

const EMPTY: ShoppingList = { groups: [], ticked: [] }

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The list, and adding to it from anywhere. A tray goes on a whole tray at a time. */
export function useShopping() {
    const toast = useToast()
    const [list, setList] = useState<ShoppingList>(EMPTY)
    useEffect(() => {
        getShopping()
            .then(setList)
            .catch(() => {})
    }, [])

    const add = useCallback(
        async (kind: ShopKind, id: string, name: string, batchOf?: number | null) => {
            const tray = batchOf && batchOf > 1 ? batchOf : null
            try {
                const next = await addToShopping(kind, id, tray ?? 1)
                setList(next)
                const g = next.groups.find((x) => x.ref === id)
                toast.show(g ? `${name}: ${countLabel(g)} on the shopping list.` : `Added ${name} to the shopping list.`)
            } catch {
                toast.show('Could not add that to the shopping list.', 'danger')
            }
        },
        [toast]
    )

    return { list, setList, add }
}

/** "7 portions" — a tray meal's are its boxes. */
export function countLabel(g: ShoppingGroup): string {
    return plural(g.count, trayOf(g) ? 'box' : 'portion', trayOf(g) ? 'boxes' : 'portions')
}
