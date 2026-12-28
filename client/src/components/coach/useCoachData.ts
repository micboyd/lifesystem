import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { useGarminHistory } from '../stats/useGarminHistory'
import { addDaysIso } from '../../lib/garminTrends'
import { buildCoachReport } from '../../lib/fitnessCoach'
import { listSessions } from '../../services/conditioning'
import { listWorkouts } from '../../services/workouts'
import { listPlanEntries } from '../../services/fitnessPlan'
import { listWeightLogs } from '../../services/weightLogs'
import {
    garminError,
    getCoachSnapshot,
    refreshCoachSnapshot,
    type StoredCoachSnapshot,
} from '../../services/garmin'
import type { ConditioningSession, FitnessPlanEntry, WeightLog, Workout } from '../../types'

/** A stored snapshot older than this is read again from Garmin when the page opens. */
const STALE_MS = 30 * 60 * 1000
/** Parts every snapshot should have; one missing means it predates them. */
const NEEDED_PARTS = ['body'] as const

/** The stored snapshot, refreshed from Garmin in the background when it's old. */
function useCoachSnapshot(today: string, connected: boolean) {
    const [stored, setStored] = useState<StoredCoachSnapshot | null>(null)
    const [loaded, setLoaded] = useState(false)
    const [refreshing, setRefreshing] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const alive = useRef(true)

    const refresh = useCallback(async () => {
        setRefreshing(true)
        setError(null)
        try {
            const fresh = await refreshCoachSnapshot(today)
            if (alive.current) setStored(fresh)
        } catch (err) {
            if (alive.current) setError(garminError(err).message)
        } finally {
            if (alive.current) setRefreshing(false)
        }
    }, [today])

    useEffect(() => {
        alive.current = true
        getCoachSnapshot()
            .then((s) => {
                if (!alive.current) return
                setStored(s)
                setLoaded(true)
            })
            .catch(() => alive.current && setLoaded(true))
        return () => {
            alive.current = false
        }
    }, [])

    // Once we know Garmin is connected and what's stored, top it up if it's old.
    const asked = useRef(false)
    useEffect(() => {
        if (!loaded || !connected || asked.current) return
        const age = stored ? Date.now() - Date.parse(stored.fetchedAt) : Infinity
        // A snapshot saved before a part was added (e.g. scale readings) is read again straight away.
        const complete = !!stored && NEEDED_PARTS.every((k) => k in stored.snapshot)
        if (age <= STALE_MS && stored?.snapshot.today === today && complete) return
        const t = window.setTimeout(() => {
            asked.current = true
            void refresh()
        }, 0)
        return () => window.clearTimeout(t)
    }, [loaded, connected, stored, today, refresh])

    return { stored, loaded, refreshing, error, refresh }
}

/** The two libraries and the next 7 days of the planner, for the weekly ideas. */
function useLibraries(today: string) {
    const [data, setData] = useState<{
        sessions: ConditioningSession[]
        workouts: Workout[]
        entries: FitnessPlanEntry[]
        weighIns: WeightLog[]
    } | null>(null)
    useEffect(() => {
        let alive = true
        Promise.all([
            listSessions(),
            listWorkouts(),
            listPlanEntries(today, addDaysIso(today, 6)),
            listWeightLogs(addDaysIso(today, -365)).catch(() => [] as WeightLog[]),
        ])
            .then(
                ([sessions, workouts, entries, weighIns]) =>
                    alive && setData({ sessions, workouts, entries, weighIns })
            )
            .catch(
                () => alive && setData({ sessions: [], workouts: [], entries: [], weighIns: [] })
            )
        return () => {
            alive = false
        }
    }, [today])
    return data
}

/**
 * Everything Coach judges from: the watch history, the stored Garmin snapshot,
 * the libraries and the next 7 days of the planner, and the report built on
 * them. Shared by the Coach tab and the week's ideas drawer.
 */
export function useCoachData(today: string) {
    const { user } = useAuth()
    const history = useGarminHistory(today)
    const connected = history.status === 'connected'
    const snap = useCoachSnapshot(today, connected)
    const libraries = useLibraries(today)
    const report = useMemo(
        () =>
            history.days
                ? buildCoachReport(history.days, snap.stored?.snapshot ?? null, today, {
                      stepGoal: user?.settings?.stepGoal || 10_000,
                      weighIns: libraries?.weighIns,
                      lowestWeight: user?.settings?.bodyGoals?.lowestWeight,
                      trainingAge: user?.settings?.timelineQuiz?.trainingAge,
                      wakeTime: user?.settings?.wakeTime,
                  })
                : null,
        [history.days, snap.stored, today, user?.settings, libraries?.weighIns]
    )
    return { history, connected, snap, libraries, report }
}
