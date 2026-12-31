import { useCallback, useEffect, useRef, useState } from 'react'
import { addShoppingItem, deleteShoppingItem, getShopping, tickShopping } from '../../services/shopping'
import { useToast } from '../../context/ToastContext'
import { buyKey, type ShoppingLine } from '../../lib/shopping'
import type { ShoppingList } from '../../types'
import { useOnReturn } from './useWeekEntries'

/**
 * What you've done to `week`'s shopping list, and doing more. A tick shows at
 * once and saves behind; changes go one at a time, and the server's answer is
 * only taken once nothing's waiting, so ticking fast never flickers back.
 */
export function useShopping(week: string) {
    const toast = useToast()
    const [held, setHeld] = useState<ShoppingList | null>(null)
    const [failed, setFailed] = useState(false)
    const list = held?.week === week ? held : null

    const queue = useRef(Promise.resolve())
    const waiting = useRef(0)
    const shown = useRef(week)
    useEffect(() => {
        shown.current = week
    }, [week])

    const load = useCallback(() => {
        if (waiting.current > 0) return
        getShopping(week)
            .then((next) => {
                if (shown.current !== week || waiting.current > 0) return
                setHeld(next)
                setFailed(false)
            })
            .catch(() => shown.current === week && setFailed(true))
    }, [week])
    useEffect(load, [load])
    useOnReturn(load)

    const save = useCallback(
        (change: () => Promise<ShoppingList>, wrong: string) => {
            waiting.current += 1
            queue.current = queue.current.then(async () => {
                let next: ShoppingList | null = null
                try {
                    next = await change()
                } catch {
                    toast.show(wrong, 'danger')
                }
                waiting.current -= 1
                if (waiting.current > 0) return
                if (next) setHeld((h) => (h && h.week !== next.week ? h : next))
                // It didn't save, so show what did.
                else load()
            })
        },
        [toast, load]
    )

    const tick = useCallback(
        (line: ShoppingLine, done: boolean) => {
            // On a later shop of a split week, untaking a line goes back to the earlier
            // shops being got (if they were), not to none of it.
            const old = list?.got.find((g) => buyKey(g.key) === line.key)
            const { before } = line
            const hadBefore = !!old && (before.grams > 0 || before.qty > 0) && (old.grams ?? Infinity) >= before.grams - 1 && (old.qty ?? Infinity) >= before.qty - 0.01
            const keep = done || hadBefore
            const got = { key: line.key, ...(done ? line.week : before) }
            setHeld((h) => h && { ...h, got: [...h.got.filter((g) => buyKey(g.key) !== line.key), ...(keep ? [got] : [])] })
            save(() => tickShopping(week, got, keep), `Couldn’t save ${line.name}. Check your signal and tap it again.`)
        },
        [week, save, list]
    )
    const add = useCallback((name: string) => save(() => addShoppingItem(week, name), `Couldn’t add ${name}. Check your signal and try again.`), [week, save])
    const remove = useCallback(
        (id: string) => {
            setHeld((h) => h && { ...h, items: h.items.filter((i) => i.id !== id) })
            save(() => deleteShoppingItem(week, id), 'Couldn’t take that off. Check your signal and try again.')
        },
        [week, save]
    )

    return { list, failed: failed && !list, retry: load, tick, add, remove }
}
