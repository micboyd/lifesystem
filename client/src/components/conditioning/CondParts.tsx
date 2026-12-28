import { useEffect, useMemo, useState } from 'react'
import { FigureStrip, type Figure } from '../Blok'
import { listPlanEntries } from '../../services/fitnessPlan'
import { listLogs as listConditioningLogs } from '../../services/conditioningLogs'
import { addDays, getWeekStart, todayKey } from '../../lib/calendar'
import { agoLabel, shortDate } from '../strength/StrengthParts'
import type { ConditioningLog, ConditioningSession, FitnessPlanEntry } from '../../types'

const HEALTH_SHADE = '#56698C'

function mondayOf(date: string): string {
    const sunday = getWeekStart(date)
    return sunday === date ? addDays(date, -6) : addDays(sunday, 1)
}

/** This week's and the next fortnight's planned conditioning sessions, fetched once. */
export function usePlannedConditioning(): { planned: FitnessPlanEntry[]; monday: string } {
    const monday = mondayOf(todayKey())
    const [planned, setPlanned] = useState<FitnessPlanEntry[]>([])
    useEffect(() => {
        let live = true
        listPlanEntries(monday, addDays(monday, 20))
            .then((es) => live && setPlanned(es.filter((e) => e.kind === 'conditioning' && !!e.session)))
            .catch(() => {})
        return () => {
            live = false
        }
    }, [monday])
    return { planned, monday }
}

/** The same, with the conditioning logs to set against them. */
export function useConditioningWeek(): { logs: ConditioningLog[]; planned: FitnessPlanEntry[] } {
    const { planned } = usePlannedConditioning()
    const [logs, setLogs] = useState<ConditioningLog[]>([])
    useEffect(() => {
        let live = true
        listConditioningLogs()
            .then((l) => live && setLogs(l))
            .catch(() => {})
        return () => {
            live = false
        }
    }, [])
    return { logs, planned }
}

const PART_ORDER = { morning: 0, afternoon: 1, evening: 2 } as const

/** The next planned session that isn't done or skipped, from today on. */
export function nextPlanned(planned: FitnessPlanEntry[], logs: ConditioningLog[]): FitnessPlanEntry | null {
    const today = todayKey()
    const doneToday = new Set(logs.filter((l) => l.date === today).map((l) => l.session))
    return (
        [...planned]
            .filter((e) => e.date >= today && !e.skipped && !(e.date === today && doneToday.has(e.session?._id ?? null)))
            .sort((a, b) => (a.date === b.date ? PART_ORDER[a.part] - PART_ORDER[b.part] : a.date < b.date ? -1 : 1))[0] ?? null
    )
}

/** "Tonight", "This morning", "Tomorrow evening", "Thu 10 Dec · evening". */
export function whenLabel(e: FitnessPlanEntry): string {
    const today = todayKey()
    if (e.date === today) return e.part === 'evening' ? 'Tonight' : `This ${e.part}`
    if (e.date === addDays(today, 1)) return `Tomorrow ${e.part}`
    return `${shortDate(e.date)} · ${e.part}`
}

/** This week against plan, last week, average effort, and what's next. */
export function ConditioningFigures({ logs, planned, monday }: { logs: ConditioningLog[]; planned: FitnessPlanEntry[]; monday: string }) {
    const figures = useMemo((): Figure[] => {
        const today = todayKey()
        const sunday = addDays(monday, 6)
        const lastMonday = addDays(monday, -7)
        const thisWeek = logs.filter((l) => l.date >= monday && l.date <= today)
        const week = thisWeek.reduce((n, l) => n + (l.duration || 0), 0)
        const rated = thisWeek.filter((l) => l.rpe)
        const weekEffort = rated.length ? rated.reduce((n, l) => n + (l.rpe ?? 0), 0) / rated.length : null
        const last = logs.filter((l) => l.date >= lastMonday && l.date < monday).reduce((n, l) => n + (l.duration || 0), 0)
        const plan = planned
            .filter((e) => e.date >= monday && e.date <= sunday && !e.skipped)
            .reduce((n, e) => n + (e.session?.duration ?? 0), 0)
        const recent = logs.filter((l) => l.date > addDays(today, -28) && l.rpe)
        const effort = recent.length ? recent.reduce((n, l) => n + (l.rpe ?? 0), 0) / recent.length : null
        const next = nextPlanned(planned, logs)
        return [
            {
                label: 'This week',
                value: String(week),
                unit: plan ? `of ${plan} min` : 'min',
                note: `${thisWeek.length} ${thisWeek.length === 1 ? 'session' : 'sessions'}`,
                ...(plan ? { pct: Math.min(100, (week / plan) * 100), color: HEALTH_SHADE } : {}),
            },
            {
                label: 'Last week',
                value: String(last),
                unit: 'min',
                ...(plan ? { pct: Math.min(100, (last / Math.max(plan, 1)) * 100), color: HEALTH_SHADE } : {}),
            },
            { label: 'Average effort', value: effort ? effort.toFixed(1) : '–', unit: effort ? 'of 10' : undefined, note: effort ? `Last 4 weeks${weekEffort ? ` · ${weekEffort.toFixed(1)} this week` : ''}` : 'No efforts logged yet' },
            {
                label: 'Next',
                value: <span className="text-[19px] leading-[1.1] tracking-[-0.02em] sm:text-[22px]">{next?.session?.name ?? 'Nothing planned'}</span>,
                note: next ? whenLabel(next) : 'Add one on the planner',
            },
        ]
    }, [logs, planned, monday])
    return <FigureStrip figures={figures} />
}

/** The caps line for a session: planned this week, done recently, or its type. */
export function sessionStatus(session: ConditioningSession, planned: FitnessPlanEntry[], logs: ConditioningLog[], next: FitnessPlanEntry | null): string {
    if (next?.session?._id === session._id) return whenLabel(next)
    const today = todayKey()
    const upcoming = planned.find((e) => e.session?._id === session._id && e.date >= today && !e.skipped)
    if (upcoming) return whenLabel(upcoming)
    const done = logs.filter((l) => l.session === session._id).sort((a, b) => (a.date < b.date ? 1 : -1))[0]
    if (done) return `Done ${agoLabel(done.date)}`
    return session.category
}
