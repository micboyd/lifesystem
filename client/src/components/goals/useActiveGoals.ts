import { useCallback, useEffect, useState } from 'react'
import type { GoalView } from '@adminlife/shared/goals/read'
import { listAllGoals } from '../../services/goals'

/**
 * Every active goal, life and fitness, judged on the server. Read again when
 * `changed` does, while `on`; the last list stays up meanwhile.
 */
export function useActiveGoals(changed: unknown, on: boolean) {
    const [goals, setGoals] = useState<GoalView[] | null>(null)
    const [failed, setFailed] = useState(false)
    const [asked, setAsked] = useState(0)

    useEffect(() => {
        if (!on) return
        let live = true
        listAllGoals()
            .then((v) => {
                if (!live) return
                setGoals(v.goals.filter((g) => g.status === 'active'))
                setFailed(false)
            })
            .catch(() => live && setFailed(true))
        return () => {
            live = false
        }
    }, [changed, on, asked])

    const reload = useCallback(() => setAsked((n) => n + 1), [])
    return { goals, failed, reload }
}
