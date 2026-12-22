import { useEffect, useMemo, useState } from 'react'
import { buildCoachReport, type CoachReport } from '../../lib/fitnessCoach'
import { addDaysIso, type WatchDay } from '../../lib/garminTrends'
import { getCoachSnapshot, getGarminHistory, type StoredCoachSnapshot } from '../../services/garmin'
import { listWeightLogs } from '../../services/weightLogs'
import { useAuth } from '../../context/AuthContext'
import type { WeightLog } from '../../types'

/**
 * The Coach report built from what's already stored — no call to Garmin. For
 * pages that read the Coach without being it (Goals). `undefined` while
 * loading, null when there's no Garmin data to judge.
 */
export function useCoachReport(today: string, enabled: boolean): CoachReport | null | undefined {
    const { user } = useAuth()
    const [raw, setRaw] = useState<{
        days: WatchDay[]
        snap: StoredCoachSnapshot | null
        weighIns: WeightLog[]
    } | null | undefined>(undefined)

    useEffect(() => {
        if (!enabled) return
        let live = true
        Promise.all([
            getGarminHistory().catch(() => null),
            getCoachSnapshot().catch(() => null),
            listWeightLogs(addDaysIso(today, -365)).catch(() => [] as WeightLog[]),
        ]).then(([history, snap, weighIns]) => {
            if (!live) return
            setRaw(history?.days?.length || snap ? { days: history?.days ?? [], snap, weighIns } : null)
        })
        return () => {
            live = false
        }
    }, [enabled, today])

    return useMemo(() => {
        if (raw === undefined || raw === null) return raw
        return buildCoachReport(raw.days, raw.snap?.snapshot ?? null, today, {
            stepGoal: user?.settings?.stepGoal || 10_000,
            weighIns: raw.weighIns,
            lowestWeight: user?.settings?.bodyGoals?.lowestWeight,
            trainingAge: user?.settings?.timelineQuiz?.trainingAge,
            wakeTime: user?.settings?.wakeTime,
        })
    }, [raw, today, user?.settings])
}
