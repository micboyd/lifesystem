import { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react'
import type { ReactNode } from 'react'
import { useToast } from './ToastContext'
import { restoreDeleted, type RestoreItem } from '../services/restore'
import { isEditableTarget, isUndoShortcut, pushCapped } from '../lib/undoStack'

/** One delete that can be undone. */
export interface TrackedDelete {
    /** The item's name, for "Deleted [name] · Undo". */
    label: string
    /**
     * The delete request, resolving to what it takes to put the item back. A
     * promise so the toast and the undo stack don't wait on the network: undo
     * pressed while the delete is still in flight waits for it, then restores.
     * If it rejects, the delete didn't happen and the entry is dropped.
     */
    deleted: Promise<RestoreItem[]>
    /**
     * Called once the item is back on the server, to show it again — put the
     * snapshot back into local state, or reload. Harmless if the planner that
     * deleted it has since unmounted: it loads fresh from the server next time.
     */
    onRestored?: () => void
}

interface Entry extends TrackedDelete {
    id: number
}

interface UndoDeleteValue {
    /** Record a delete: pushes it on the undo stack and shows the Undo toast. */
    track: (del: TrackedDelete) => void
}

const UndoDeleteContext = createContext<UndoDeleteValue | undefined>(undefined)

/**
 * Undo-delete for every planner. Holds an in-memory stack of the last 20
 * deletes (it clears on reload), owns the single "Deleted X · Undo" toast and
 * listens for Cmd/Ctrl+Z. Each press restores the newest delete still on the
 * stack, so repeated presses walk back through earlier deletes in order. In a
 * text field the shortcut is left to the browser's own text undo.
 */
export function UndoDeleteProvider({ children }: { children: ReactNode }) {
    const toast = useToast()
    const stack = useRef<Entry[]>([])
    const nextId = useRef(0)
    // Restores run one after another, so fast repeated presses land in order.
    const queue = useRef<Promise<void>>(Promise.resolve())
    // The entry the toast on screen belongs to, and that toast's id.
    const toastFor = useRef<{ entry: number; toast: number } | null>(null)

    const take = useCallback((id?: number): Entry | undefined => {
        const s = stack.current
        const i = id === undefined ? s.length - 1 : s.findIndex((e) => e.id === id)
        if (i < 0) return undefined
        const [entry] = s.splice(i, 1)
        return entry
    }, [])

    const undo = useCallback(
        (id?: number) => {
            const entry = take(id)
            if (!entry) return
            if (toastFor.current?.entry === entry.id) {
                toast.dismissAction(toastFor.current.toast)
                toastFor.current = null
            }
            queue.current = queue.current.then(async () => {
                try {
                    const items = await entry.deleted
                    await restoreDeleted(items)
                    entry.onRestored?.()
                    toast.show(`Restored ${entry.label}`, 'success')
                } catch {
                    // Back on top, so the next press tries again.
                    stack.current = pushCapped(stack.current, entry)
                    toast.error(`Couldn’t restore ${entry.label} — try again.`)
                }
            })
        },
        [take, toast]
    )

    const track = useCallback(
        (del: TrackedDelete) => {
            const entry: Entry = { ...del, id: nextId.current++ }
            stack.current = pushCapped(stack.current, entry)
            const toastId = toast.showAction({
                message: `Deleted ${del.label}`,
                actionLabel: 'Undo',
                onAction: () => undo(entry.id),
            })
            toastFor.current = { entry: entry.id, toast: toastId }
            // A failed delete never happened: nothing to undo. The planner
            // reports the failure itself.
            del.deleted.catch(() => {
                take(entry.id)
                if (toastFor.current?.entry === entry.id) {
                    toast.dismissAction(toastId)
                    toastFor.current = null
                }
            })
        },
        [take, toast, undo]
    )

    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (!isUndoShortcut(e) || e.defaultPrevented) return
            if (isEditableTarget(e.target) || isEditableTarget(document.activeElement)) return
            if (stack.current.length === 0) return
            e.preventDefault()
            undo()
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [undo])

    const value = useMemo(() => ({ track }), [track])
    return <UndoDeleteContext.Provider value={value}>{children}</UndoDeleteContext.Provider>
}

/** The shared undo-delete hook every planner uses: `track({ label, deleted, onRestored })`. */
export function useUndoDelete(): UndoDeleteValue {
    const ctx = useContext(UndoDeleteContext)
    if (!ctx) throw new Error('useUndoDelete must be used within an UndoDeleteProvider')
    return ctx
}
