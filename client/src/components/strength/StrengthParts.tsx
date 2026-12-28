import { useEffect, useMemo, useState } from 'react'
import { FigureStrip, SectionTitle, type Figure } from '../Blok'
import { listPlanEntries } from '../../services/fitnessPlan'
import { addDays, getWeekStart, MONTHS, parseDateKey, todayKey, WEEKDAYS_LONG } from '../../lib/calendar'
import { daysBetween } from '../../lib/weightTrend'
import { logVolume } from '../../lib/trainingLoad'
import { estimateWorkoutMinutes } from '../../lib/phases'
import type { Workout, WorkoutLog } from '../../types'

/** The fitness area's tint, for the bar on each workout row. */
export const STRENGTH_TINT = '#A08CB5'
const STRENGTH_SHADE = '#6F57A0'

/** "Mon 30 Nov". */
export function shortDate(date: string): string {
    const { year, month, day } = parseDateKey(date)
    return `${WEEKDAYS_LONG[new Date(year, month, day).getDay()].slice(0, 3)} ${day} ${MONTHS[month].slice(0, 3)}`
}

/** "today", "yesterday", "8 days ago". */
export function agoLabel(date: string, today = todayKey()): string {
    const n = daysBetween(date, today)
    if (n <= 0) return 'today'
    if (n === 1) return 'yesterday'
    return `${n} days ago`
}

/** The Monday of the week holding `date`. */
function mondayOf(date: string): string {
    const sunday = getWeekStart(date)
    return sunday === date ? addDays(date, -6) : addDays(sunday, 1)
}

/** Minutes a workout is planned to take, estimated from its sets when unset. */
export function workoutMins(w: Workout): number {
    return w.duration > 0 ? w.duration : estimateWorkoutMinutes(w)
}

/** Upper / lower / full body, read from the workout's name, or null. */
export type BodySplit = 'upper' | 'lower' | 'full'
export function bodySplit(w: Workout): BodySplit | null {
    const n = w.name.toLowerCase()
    if (/\bfull\b|total/.test(n)) return 'full'
    if (/upper|push|pull|chest|back|arms?\b|shoulder/.test(n)) return 'upper'
    if (/lower|legs?\b|squat|deadlift|posterior/.test(n)) return 'lower'
    return null
}
export const SPLIT_LABEL: Record<BodySplit, string> = { upper: 'Upper', lower: 'Lower', full: 'Full body' }

/** The heaviest main-work set of a log, "Bench press 105 × 5". */
export function topLift(log: WorkoutLog | undefined): string | null {
    if (!log) return null
    let best: { name: string; weight: number; reps: number } | null = null
    for (const ex of log.exercises) {
        if ((ex.phase ?? 'main') !== 'main') continue
        for (const s of ex.loggedSets ?? []) {
            const w = s.weight ?? 0
            if (w > 0 && (!best || w > best.weight || (w === best.weight && (s.reps ?? 0) > best.reps)))
                best = { name: ex.name, weight: w, reps: s.reps ?? 0 }
        }
    }
    if (!best) return null
    return `${best.name} ${best.weight.toLocaleString('en-GB')}${best.reps ? ` × ${best.reps}` : ''}`
}

/** The newest log of each workout, by workout id. */
export function latestByWorkout(logs: WorkoutLog[]): Map<string, WorkoutLog> {
    const m = new Map<string, WorkoutLog>()
    for (const l of logs) {
        if (!l.workout) continue
        const had = m.get(l.workout)
        if (!had || l.date > had.date) m.set(l.workout, l)
    }
    return m
}

/** Planned strength sessions over the last four weeks, fetched once. */
function usePlannedStrength(start: string, end: string): number | null {
    const [n, setN] = useState<number | null>(null)
    useEffect(() => {
        let live = true
        listPlanEntries(start, end)
            .then((es) => live && setN(es.filter((e) => e.kind === 'workout' && !e.skipped).length))
            .catch(() => {})
        return () => {
            live = false
        }
    }, [start, end])
    return n
}

/**
 * The four figures over the strength log: kilograms moved this week (its
 * workouts and minutes, and last week, under it), sessions done against planned over the last four weeks, and
 * the two heaviest best sets.
 */
export function StrengthFigures({ logs }: { logs: WorkoutLog[] }) {
    const today = todayKey()
    const monday = mondayOf(today)
    const lastMonday = addDays(monday, -7)
    const blockStart = addDays(today, -27)
    const planned = usePlannedStrength(blockStart, today)

    const figures = useMemo((): Figure[] => {
        const thisWeek = logs.filter((l) => l.date >= monday && l.date <= today)
        const week = thisWeek.reduce((n, l) => n + logVolume(l), 0)
        const mins = thisWeek.reduce((n, l) => n + (l.durationMin || 0), 0)
        const last = logs.filter((l) => l.date >= lastMonday && l.date < monday).reduce((n, l) => n + logVolume(l), 0)
        const done = logs.filter((l) => l.date >= blockStart && l.date <= today).length
        const target = Math.max(planned ?? 0, done)

        // Best set per exercise: the heaviest, then the most reps at it.
        const bests = new Map<string, { weight: number; reps: number; date: string }>()
        for (const l of logs)
            for (const ex of l.exercises) {
                if ((ex.phase ?? 'main') !== 'main') continue
                for (const s of ex.loggedSets ?? []) {
                    const w = s.weight ?? 0
                    if (w <= 0) continue
                    const b = bests.get(ex.name)
                    if (!b || w > b.weight || (w === b.weight && (s.reps ?? 0) > b.reps))
                        bests.set(ex.name, { weight: w, reps: s.reps ?? 0, date: l.date })
                }
            }
        const top = [...bests.entries()].sort((a, b) => b[1].weight - a[1].weight).slice(0, 2)

        return [
            {
                label: 'Volume this week',
                value: Math.round(week).toLocaleString('en-GB'),
                unit: 'kg',
                note: [
                    `${thisWeek.length} ${thisWeek.length === 1 ? 'workout' : 'workouts'}`,
                    mins ? `${mins} min` : null,
                    `${Math.round(last).toLocaleString('en-GB')} kg last week`,
                ]
                    .filter(Boolean)
                    .join(' · '),
            },
            {
                label: 'Sessions, last 4 weeks',
                value: String(done),
                unit: target ? `of ${target}` : undefined,
                ...(target ? { pct: Math.min(100, (done / target) * 100), color: STRENGTH_SHADE } : {}),
            },
            ...top.map(([name, b]) => {
                const { day, month } = parseDateKey(b.date)
                return {
                    label: `${name}, best set`,
                    value: b.weight.toLocaleString('en-GB'),
                    unit: b.reps ? `kg × ${b.reps}` : 'kg',
                    note: `Set on ${day} ${MONTHS[month]}`,
                }
            }),
        ]
    }, [logs, monday, lastMonday, blockStart, today, planned])

    return <FigureStrip figures={figures} />
}

/** The last four sessions, side by side: day, name, kilograms and minutes. */
export function RecentSessions({ logs, onAll }: { logs: WorkoutLog[]; onAll: () => void }) {
    const recent = [...logs].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, 4)
    if (!recent.length) return null
    return (
        <section aria-labelledby="strength-recent" className="mt-12 sm:mt-14">
            <div className="mb-3.5 flex items-baseline justify-between gap-4">
                <SectionTitle id="strength-recent">Recent sessions</SectionTitle>
                <button type="button" onClick={onAll} className="label-caps h-11 text-[11px]">
                    All sessions ›
                </button>
            </div>
            <div className="grid grid-cols-2 gap-x-5 gap-y-6 sm:grid-cols-[repeat(auto-fit,minmax(220px,1fr))] sm:gap-6">
                {recent.map((l) => {
                    const vol = logVolume(l)
                    return (
                        <div key={l._id} className="min-w-0">
                            <p className="label-caps text-[11px] text-neutral-600">{shortDate(l.date)}</p>
                            <p className="mt-1.5 truncate text-[17px] font-medium sm:text-[19px]">{l.name}</p>
                            <p className="mt-0.5 text-neutral-600">
                                {[vol ? `${Math.round(vol).toLocaleString('en-GB')} kg` : null, l.durationMin ? `${l.durationMin} min` : null]
                                    .filter(Boolean)
                                    .join(' · ') || 'Logged'}
                            </p>
                        </div>
                    )
                })}
            </div>
        </section>
    )
}
