import { useCallback, useEffect, useMemo, useState } from 'react'
import { listGoals, updateGoal, deleteGoal } from '../../services/goals'
import {
    listHabits,
    listLogs,
    createHabit,
    updateHabit,
    deleteHabit,
    checkHabit,
    uncheckHabit,
} from '../../services/habits'
import { useInvalidate } from '../../context/DataSyncContext'
import { addDays, todayKey } from '../../lib/calendar'
import { completedDates, linkChange } from '../../lib/habitSystem'
import type { HabitDraft } from './HabitModal'
import type { Goal, HabitDef, HabitLog } from '../../types'

/** How far back logs are pulled — long enough for any realistic streak. */
const LOG_WINDOW_DAYS = 120

/**
 * Goals, habits and recent ticks, with the actions both the overview and a
 * goal's own page need: ticking today, saving a habit (and the goal links it
 * carries), archiving and deleting.
 */
export function useGoalsData() {
    const invalidate = useInvalidate()
    const today = todayKey()
    const [goals, setGoals] = useState<Goal[]>([])
    const [habits, setHabits] = useState<HabitDef[]>([])
    const [logs, setLogs] = useState<HabitLog[]>([])
    const [loading, setLoading] = useState(true)
    const [busy, setBusy] = useState<Set<string>>(new Set())

    useEffect(() => {
        Promise.all([listGoals(), listHabits(), listLogs(addDays(today, -LOG_WINDOW_DAYS), today)])
            .then(([g, h, l]) => {
                setGoals(g)
                setHabits(h)
                setLogs(l)
            })
            .finally(() => setLoading(false))
    }, [today])

    const done = useMemo(() => completedDates(logs), [logs])

    const replaceGoal = useCallback(
        (g: Goal) => setGoals((prev) => prev.map((x) => (x._id === g._id ? g : x))),
        []
    )

    async function toggle(habit: HabitDef) {
        if (busy.has(habit._id)) return
        setBusy((s) => new Set(s).add(habit._id))
        const isDone = done.get(habit._id)?.has(today) ?? false
        try {
            if (isDone) {
                await uncheckHabit(habit._id, today)
                setLogs((prev) => prev.filter((l) => !(l.habit === habit._id && l.date === today)))
            } else {
                const log = await checkHabit(habit._id, today)
                setLogs((prev) => [
                    ...prev.filter((l) => !(l.habit === habit._id && l.date === today)),
                    log,
                ])
            }
            invalidate('habits')
            // Habit-driven progress is computed server-side, so re-read it.
            if (
                goals.some((g) => g.progressMode === 'auto' && g.linkedHabits.includes(habit._id))
            ) {
                setGoals(await listGoals())
            }
        } finally {
            setBusy((s) => {
                const n = new Set(s)
                n.delete(habit._id)
                return n
            })
        }
    }

    /** Join or leave one goal. The first habit in switches it to follow habits; the last one out, back to manual. */
    async function linkHabit(goal: Goal, habitId: string, link: boolean) {
        replaceGoal(await updateGoal(goal._id, linkChange(goal, habitId, link)))
    }

    /** Create or update a habit, then join or leave each active goal whose membership changed. */
    async function saveHabit(draft: HabitDraft, existing: HabitDef | null): Promise<HabitDef> {
        const habit = existing
            ? await updateHabit(existing._id, {
                  name: draft.name,
                  description: draft.description || undefined,
                  icon: draft.icon ?? null,
                  part: draft.part ?? null,
              })
            : await createHabit(draft.name, draft.description || undefined, draft.icon, draft.part)
        setHabits((prev) =>
            existing ? prev.map((h) => (h._id === habit._id ? habit : h)) : [...prev, habit]
        )

        const changed = goals.filter(
            (g) =>
                g.status === 'active' &&
                g.linkedHabits.includes(habit._id) !== draft.goalIds.includes(g._id)
        )
        const updated = await Promise.all(
            changed.map((g) =>
                updateGoal(g._id, linkChange(g, habit._id, draft.goalIds.includes(g._id)))
            )
        )
        updated.forEach(replaceGoal)
        invalidate('habits')
        return habit
    }

    async function setHabitActive(habit: HabitDef, active: boolean) {
        const updated = await updateHabit(habit._id, { active })
        setHabits((prev) => prev.map((h) => (h._id === habit._id ? updated : h)))
        invalidate('habits')
    }

    async function removeHabit(habit: HabitDef) {
        await deleteHabit(habit._id)
        setHabits((prev) => prev.filter((h) => h._id !== habit._id))
        // The server unlinks it from every goal, which can change their progress.
        setGoals(await listGoals())
        invalidate('habits')
    }

    async function setGoalStatus(goal: Goal, status: Goal['status']) {
        replaceGoal(await updateGoal(goal._id, { status }))
    }

    async function removeGoal(goal: Goal) {
        await deleteGoal(goal._id)
        setGoals((prev) => prev.filter((g) => g._id !== goal._id))
    }

    return {
        today,
        goals,
        setGoals,
        habits,
        loading,
        done,
        busy,
        replaceGoal,
        toggle,
        linkHabit,
        saveHabit,
        setHabitActive,
        removeHabit,
        setGoalStatus,
        removeGoal,
    }
}
