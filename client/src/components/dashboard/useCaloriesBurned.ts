import { useEffect, useState } from 'react'
import { addDays } from '../../lib/calendar'
import { listDailyEnergy } from '../../services/dailyEnergy'
import { GARMIN_CALORIES_PULLED, getCaloriesToday, getGarminStatus, pullGarminCaloriesQuietly } from '../../services/garmin'
import type { DailyEnergy } from '../../types'

/** The watch's own figure for a day, ignoring anything typed over it. */
function watchFigure(e: DailyEnergy): number | null {
    if (e.source === 'garmin') return e.caloriesOut
    return e.garminCaloriesOut ?? null
}

/**
 * Calories burned each day of the week ending `today`, as the watch has them:
 * finished days from what's been copied from Garmin (filled in quietly in the
 * background), today's total so far straight from Garmin. A day with no
 * figure is null — unknown, not zero.
 */
export function useCaloriesBurned(today: string) {
    const [days, setDays] = useState<Map<string, number> | null>(null)
    const [todayKcal, setTodayKcal] = useState<number | null>(null)
    const [version, setVersion] = useState(0)

    useEffect(() => {
        const bump = () => setVersion((v) => v + 1)
        window.addEventListener(GARMIN_CALORIES_PULLED, bump)
        return () => window.removeEventListener(GARMIN_CALORIES_PULLED, bump)
    }, [])

    // Finished days, from what's stored; reloaded when a pull fills more in.
    useEffect(() => {
        let active = true
        listDailyEnergy(addDays(today, -6), addDays(today, -1))
            .then((rows) => {
                if (!active) return
                const out = new Map<string, number>()
                for (const r of rows) {
                    const kcal = watchFigure(r)
                    if (kcal !== null) out.set(r.date, kcal)
                }
                setDays(out)
            })
            .catch(() => active && setDays(new Map()))
        return () => {
            active = false
        }
    }, [today, version])

    // Ask Garmin for the missing finished days, and for today so far.
    useEffect(() => {
        let active = true
        void pullGarminCaloriesQuietly(addDays(today, -6), addDays(today, -1), today)
        getGarminStatus()
            .then((s) => {
                if (!active || s.status !== 'connected') return
                // A failed ask about today only leaves today's bar empty; the stored days stand.
                getCaloriesToday(today)
                    .then((kcal) => active && setTodayKcal(kcal))
                    .catch(() => undefined)
            })
            .catch(() => undefined)
        return () => {
            active = false
        }
    }, [today])

    const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6))
    const values = days ? week.map((d) => (d === today ? todayKcal : (days.get(d) ?? null))) : null
    return { week, values }
}
