import { useEffect, useState } from 'react'

export type Loaded<T> = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; data: T }

/**
 * Runs `load(key)` when `key` changes and reports where it's got to, so parts
 * of a page can load and fail on their own. `load` must be a stable function.
 */
export function useLoaded<T>(load: (key: string) => Promise<T>, key: string): Loaded<T> {
    const [settled, setSettled] = useState<{ key: string; result: Loaded<T> } | null>(null)
    useEffect(() => {
        let active = true
        const settle = (result: Loaded<T>) => active && setSettled({ key, result })
        load(key)
            .then((data) => settle({ status: 'ready', data }))
            .catch(() => settle({ status: 'failed' }))
        return () => {
            active = false
        }
    }, [load, key])
    return settled?.key === key ? settled.result : { status: 'loading' }
}
