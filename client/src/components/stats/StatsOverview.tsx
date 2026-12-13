import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { FigureStrip, SectionTitle, type Figure } from '../Blok'
import { listPlanEntries } from '../../services/fitnessPlan'
import { addDays, getWeekStart, MONTHS, parseDateKey } from '../../lib/calendar'
import { logVolume } from '../../lib/trainingLoad'
import type { ConditioningLog, FitnessPlanEntry, WorkoutLog } from '../../types'

const FIT_TINT = '#A08CB5'
const FIT_PALE = '#D5CCE0'
const FIT_SHADE = '#6F57A0'

function mondayOf(date: string): string {
    const sunday = getWeekStart(date)
    return sunday === date ? addDays(date, -6) : addDays(sunday, 1)
}

/** "21 Sep". */
function dayMonth(date: string): string {
    const { day, month } = parseDateKey(date)
    return `${day} ${MONTHS[month].slice(0, 3)}`
}

/** Epley: a set's estimated one-rep max. */
function e1rm(weight: number, reps: number): number {
    return reps <= 1 ? weight : weight * (1 + reps / 30)
}

/** A conditioning log's colour by what kind of work it was. */
function condColor(l: ConditioningLog): string {
    if (l.category === 'Recovery' || l.category === 'Mobility') return '#8FA79A'
    if (l.category === 'HIIT') return '#B58C93'
    return '#8C9BB5'
}

/** "11 h 40", "58 min". */
function hoursLabel(min: number): { value: string; unit: string } {
    if (min < 60) return { value: String(Math.round(min)), unit: 'min' }
    const h = Math.floor(min / 60)
    const m = Math.round(min % 60)
    return { value: m ? `${h} h ${m}` : String(h), unit: m ? '' : 'h' }
}

/**
 * The top of Stats: four figures for the range (sessions against plan, strength
 * tonnes against the range before, conditioning time, skipped), then two weekly
 * charts and the main lifts' estimated maxes. No keys: each chart says in a line
 * what its colours are.
 */
export default function StatsOverview({
    weeks,
    today,
    workoutLogs,
    conditioningLogs,
}: {
    weeks: number
    today: string
    workoutLogs: WorkoutLog[]
    conditioningLogs: ConditioningLog[]
}) {
    const thisMonday = mondayOf(today)
    const start = addDays(thisMonday, -7 * (weeks - 1))
    const prevStart = addDays(start, -7 * weeks)
    const [plan, setPlan] = useState<FitnessPlanEntry[] | null>(null)
    useEffect(() => {
        let live = true
        listPlanEntries(start, addDays(thisMonday, 6))
            .then((es) => live && setPlan(es))
            .catch(() => live && setPlan([]))
        return () => {
            live = false
        }
    }, [start, thisMonday])

    const data = useMemo(() => {
        const inRange = <T extends { date: string }>(xs: T[], a: string, b: string) => xs.filter((x) => x.date >= a && x.date <= b)
        const wl = inRange(workoutLogs, start, today)
        const cl = inRange(conditioningLogs, start, today)
        const prevWl = inRange(workoutLogs, prevStart, addDays(start, -1))
        const tonnes = wl.reduce((n, l) => n + logVolume(l), 0) / 1000
        const prevTonnes = prevWl.reduce((n, l) => n + logVolume(l), 0) / 1000
        const condMin = cl.reduce((n, l) => n + (l.duration || 0), 0)
        const plannedPast = (plan ?? []).filter((e) => e.date <= today)
        const skipped = plannedPast.filter((e) => e.skipped)
        const skippedCond = skipped.filter((e) => e.kind === 'conditioning').length

        const weekStarts = Array.from({ length: weeks }, (_, i) => addDays(start, 7 * i))
        const perWeek = weekStarts.map((ws) => {
            const we = addDays(ws, 6)
            const w = inRange(workoutLogs, ws, we)
            const c = inRange(conditioningLogs, ws, we)
            const strengthMin = w.reduce((n, l) => n + (l.durationMin || 60), 0)
            const byColor = new Map<string, number>()
            for (const l of c) byColor.set(condColor(l), (byColor.get(condColor(l)) ?? 0) + (l.duration || 0))
            return {
                start: ws,
                tonnes: w.reduce((n, l) => n + logVolume(l), 0) / 1000,
                parts: [{ color: FIT_TINT, min: strengthMin }, ...['#8C9BB5', '#B58C93', '#8FA79A'].map((color) => ({ color, min: byColor.get(color) ?? 0 }))].filter((p) => p.min > 0),
            }
        })

        // Estimated maxes: best this range against best the range before.
        const best = (logs: WorkoutLog[]) => {
            const m = new Map<string, number>()
            for (const l of logs)
                for (const ex of l.exercises) {
                    if ((ex.phase ?? 'main') !== 'main') continue
                    for (const s of ex.loggedSets ?? [])
                        if ((s.weight ?? 0) > 0 && (s.reps ?? 0) > 0) m.set(ex.name, Math.max(m.get(ex.name) ?? 0, e1rm(s.weight!, s.reps!)))
                }
            return m
        }
        const now = best(wl)
        const before = best(prevWl)
        const lifts = [...now.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4)
            .map(([name, max]) => ({
                name,
                max,
                delta: before.has(name) ? max - before.get(name)! : null,
                trend: weekStarts.map((ws) => best(inRange(workoutLogs, ws, addDays(ws, 6))).get(name) ?? 0),
            }))

        return { wl, cl, tonnes, prevTonnes, condMin, plannedPast, skipped, skippedCond, perWeek, lifts }
    }, [workoutLogs, conditioningLogs, plan, start, prevStart, today, weeks])

    const done = data.wl.length + data.cl.length
    const change = data.prevTonnes > 0 ? Math.round(((data.tonnes - data.prevTonnes) / data.prevTonnes) * 100) : null
    const cond = hoursLabel(data.condMin)
    const figures: Figure[] = [
        { label: 'Sessions', value: String(done), unit: plan && data.plannedPast.length ? `of ${data.plannedPast.length} planned` : undefined },
        {
            label: 'Strength volume',
            value: data.tonnes.toFixed(1),
            unit: 'tonnes',
            note: change === null ? 'Nothing the weeks before' : `${change >= 0 ? '+' : '−'}${Math.abs(change)}% on the ${weeks} before`,
        },
        { label: 'Conditioning', value: cond.value, unit: cond.unit || undefined, note: `${Math.round(data.condMin / weeks)} min a week` },
        {
            label: 'Skipped',
            value: String(data.skipped.length),
            note: data.skipped.length ? (data.skippedCond * 2 > data.skipped.length ? 'Mostly conditioning' : 'Mostly strength') : 'Nothing skipped',
        },
    ]

    const maxTonnes = Math.max(0.001, ...data.perWeek.map((w) => w.tonnes))
    const maxMin = Math.max(1, ...data.perWeek.map((w) => w.parts.reduce((n, p) => n + p.min, 0)))
    const every = Math.max(1, Math.round(weeks / 4))
    const labels = data.perWeek.map((w, i) => (i === weeks - 1 ? 'Now' : i % every === 0 && i < weeks - Math.ceil(every / 2) ? dayMonth(w.start) : ''))
    const grid = { gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }

    return (
        <div>
            <FigureStrip figures={figures} />

            <section aria-label="Weekly charts" className="mt-12 grid gap-4 sm:mt-14 lg:grid-cols-2 lg:gap-8">
                <div className="bg-[#f7f7f7] p-5 sm:p-6">
                    <h2 className="text-[17px] font-medium sm:text-[19px]">Strength volume by week</h2>
                    <p className="mb-[18px] mt-0.5 text-[13px] text-neutral-600">Tonnes lifted. This week is the darkest bar.</p>
                    <div role="img" aria-label={`Weekly volume over ${weeks} weeks, up to ${maxTonnes.toFixed(1)} tonnes`} className="grid h-40 items-end gap-1.5" style={grid}>
                        {data.perWeek.map((w, i) => (
                            <div
                                key={w.start}
                                style={{
                                    height: `${Math.max(2, (w.tonnes / maxTonnes) * 100)}%`,
                                    background: i === weeks - 1 ? FIT_SHADE : i < weeks / 3 ? FIT_PALE : FIT_TINT,
                                }}
                            />
                        ))}
                    </div>
                    <Labels labels={labels} grid={grid} />
                </div>
                <div className="bg-[#f7f7f7] p-5 sm:p-6">
                    <h2 className="text-[17px] font-medium sm:text-[19px]">Minutes by type</h2>
                    <p className="mb-[18px] mt-0.5 text-[13px] text-neutral-600">Strength at the top, then runs and intervals, hard sessions and recovery.</p>
                    <div role="img" aria-label={`Weekly training minutes by type over ${weeks} weeks`} className="grid h-40 items-end gap-1.5" style={grid}>
                        {data.perWeek.map((w) => {
                            const total = w.parts.reduce((n, p) => n + p.min, 0)
                            return total ? (
                                <div key={w.start} className="flex flex-col" style={{ height: `${(total / maxMin) * 100}%` }}>
                                    {w.parts.map((p) => (
                                        <span key={p.color} style={{ flex: p.min, background: p.color }} />
                                    ))}
                                </div>
                            ) : (
                                <div key={w.start} className="h-[2%] bg-[#e2e2e2]" />
                            )
                        })}
                    </div>
                    <Labels labels={labels} grid={grid} />
                </div>
            </section>

            {data.lifts.length > 0 && (
                <section aria-labelledby="stats-lifts" className="mt-12">
                    <div className="mb-3.5">
                        <SectionTitle id="stats-lifts">Main lifts</SectionTitle>
                    </div>
                    <div className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-[repeat(auto-fit,minmax(220px,1fr))] sm:gap-8">
                        {data.lifts.map((l) => {
                            const top = Math.max(...l.trend, 1)
                            const recent = l.trend.slice(-6)
                            return (
                                <div key={l.name} className="min-w-0">
                                    <p className="truncate text-[13px] text-neutral-600">{l.name}, estimated max</p>
                                    <p className="mt-2 text-[26px] leading-none tracking-[-0.03em] sm:text-[32px]">
                                        {Math.round(l.max)}
                                        <span className="ml-1.5 text-[13px] tracking-normal text-neutral-600">
                                            kg{l.delta !== null && Math.round(l.delta) !== 0 ? ` · ${l.delta > 0 ? '+' : '−'}${Math.abs(Math.round(l.delta))}` : ''}
                                        </span>
                                    </p>
                                    <div aria-hidden="true" className="mt-3.5 flex h-8 items-end gap-[3px]">
                                        {recent.map((v, i) => (
                                            <span
                                                key={i}
                                                className="flex-1"
                                                style={{
                                                    height: `${Math.max(4, (v / top) * 100)}%`,
                                                    background: i === recent.length - 1 ? FIT_SHADE : i < recent.length / 2 ? FIT_PALE : FIT_TINT,
                                                }}
                                            />
                                        ))}
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                </section>
            )}
        </div>
    )
}

function Labels({ labels, grid }: { labels: string[]; grid: CSSProperties }) {
    return (
        <div aria-hidden="true" className="mt-2 grid gap-1.5 text-center text-[11px] text-neutral-600" style={grid}>
            {labels.map((t, i) => (
                <span key={i} className={`whitespace-nowrap ${t === 'Now' ? 'font-medium text-neutral-900' : ''}`}>
                    {t}
                </span>
            ))}
        </div>
    )
}
