import { useCallback, useSyncExternalStore } from 'react'

/**
 * The to-do clipboard: items copied on one day, ready to paste on any other.
 * Kept in localStorage so it survives moving between the module, the calendar
 * and a reload; a window event keeps every open list in step.
 */

export interface TodoClip {
    ids: string[]
    /** What the paste button says, e.g. "Call the bank" or "3 items". */
    label: string
}

const KEY = 'todoClipboard'
const EVENT = 'todo-clipboard'

function read(): string | null {
    try {
        return localStorage.getItem(KEY)
    } catch {
        return null
    }
}

function subscribe(cb: () => void) {
    window.addEventListener(EVENT, cb)
    window.addEventListener('storage', cb)
    return () => {
        window.removeEventListener(EVENT, cb)
        window.removeEventListener('storage', cb)
    }
}

export function useTodoClipboard(): [TodoClip | null, (clip: TodoClip | null) => void] {
    const raw = useSyncExternalStore(subscribe, read)
    let clip: TodoClip | null = null
    try {
        clip = raw ? (JSON.parse(raw) as TodoClip) : null
    } catch {
        clip = null
    }
    const set = useCallback((next: TodoClip | null) => {
        if (next) localStorage.setItem(KEY, JSON.stringify(next))
        else localStorage.removeItem(KEY)
        window.dispatchEvent(new Event(EVENT))
    }, [])
    return [clip, set]
}
