import { NextAction, NextBlock, SectionTitle } from '../Blok'
import { addDays, formatDateLong, getWeekStart, MONTHS, parseDateKey, todayKey } from '../../lib/calendar'
import type { PlanPhase, TrainingPlan } from '../../types'

const MONTH_SHORT = MONTHS.map((m) => m.slice(0, 3).toLowerCase())

function mondayOf(date: string): string {
    const sunday = getWeekStart(date)
    return sunday === date ? addDays(date, -6) : addDays(sunday, 1)
}

function key(y: number, m: number, d: number): string {
    return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

function lastDay(y: number, m: number): number {
    return new Date(y, m + 1, 0).getDate()
}

/** "August 2026 to May 2027". */
export function planRange(plan: TrainingPlan): string {
    const a = parseDateKey(plan.planStart)
    const b = parseDateKey(plan.planEnd)
    if (a.year === b.year && a.month === b.month) return `${MONTHS[a.month]} ${a.year}`
    return `${MONTHS[a.month]}${a.year === b.year ? '' : ` ${a.year}`} to ${MONTHS[b.month]} ${b.year}`
}

/** Whole weeks a plan spans. */
export function planWeeks(plan: TrainingPlan): number {
    const ms = new Date(plan.planEnd).getTime() - new Date(plan.planStart).getTime()
    return Math.max(1, Math.ceil((ms / 86_400_000 + 1) / 7))
}

/**
 * A phase's dates, read from its free-form `dates` text ("2026-11-02 to
 * 2026-12-13", "Nov–Dec", "Aug"), placed inside the plan's own years. Null
 * when nothing in it reads as a date.
 */
function phaseSpan(phase: PlanPhase, plan: TrainingPlan, prevEnd: string | null): { start: string; end: string } | null {
    // Real dates win: what the planner and the MCP place a day by (judging.trainingPlans.phaseOn).
    if (phase.start && phase.end) return { start: phase.start, end: phase.end }
    const text = phase.dates ?? ''
    const iso = text.match(/\d{4}-\d{2}-\d{2}/g)
    if (iso?.length) return { start: iso[0], end: iso[iso.length - 1] }
    const months = [...text.toLowerCase().matchAll(/[a-z]{3,}/g)]
        .map((m) => MONTH_SHORT.indexOf(m[0].slice(0, 3)))
        .filter((i) => i >= 0)
    if (!months.length) return null
    const from = parseDateKey(prevEnd ? addDays(prevEnd, 1) : plan.planStart)
    // The first month is the next one on or after where the last phase ended.
    let y = from.year
    if (months[0] < from.month) y++
    const startKey = months[0] === from.month && y === from.year ? key(y, from.month, from.day) : key(y, months[0], 1)
    let endY = y
    const endM = months[months.length - 1]
    if (endM < months[0]) endY++
    let endKey = key(endY, endM, lastDay(endY, endM))
    if (endKey > plan.planEnd) endKey = plan.planEnd
    return { start: startKey, end: endKey < startKey ? startKey : endKey }
}

interface PhaseRow {
    phase: PlanPhase
    start: string
    end: string
}

/** The plan's phases with dates, when every one can be placed; else evenly spread. */
function phaseRows(plan: TrainingPlan): PhaseRow[] {
    const rows: PhaseRow[] = []
    let prev: string | null = null
    for (const ph of plan.phases) {
        const span = phaseSpan(ph, plan, prev)
        if (!span) break
        rows.push({ phase: ph, ...span })
        prev = span.end
    }
    if (rows.length === plan.phases.length) return rows
    // Evenly across the plan when the dates can't be read.
    const n = plan.phases.length
    const days = Math.max(1, Math.round((new Date(plan.planEnd).getTime() - new Date(plan.planStart).getTime()) / 86_400_000) + 1)
    return plan.phases.map((phase, i) => ({
        phase,
        start: addDays(plan.planStart, Math.floor((days * i) / n)),
        end: addDays(plan.planStart, Math.floor((days * (i + 1)) / n) - 1),
    }))
}

function daysIn(a: string, b: string): number {
    return Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86_400_000) + 1
}

/** "7–13 Dec", "30 Nov – 6 Dec". */
function weekLabel(monday: string): string {
    return rangeLabel(monday, addDays(monday, 6))
}

/** "7–13 Dec", "21 Dec – 28 Feb". */
function rangeLabel(from: string, to: string): string {
    const a = parseDateKey(from)
    const b = parseDateKey(to)
    return a.month === b.month
        ? `${a.day}–${b.day} ${MONTHS[a.month].slice(0, 3)}`
        : `${a.day} ${MONTHS[a.month].slice(0, 3)} – ${b.day} ${MONTHS[b.month].slice(0, 3)}`
}

/**
 * The running plan, as the boards draw it: the black "now" block (phase, week,
 * what it's for), the phases as one strip with the current one tinted, then
 * the current phase week by week with what each week holds.
 */
export default function PlanOverview({ plan, onOpenWeek }: { plan: TrainingPlan; onOpenWeek: (monday: string) => void }) {
    const today = todayKey()
    const rows = phaseRows(plan)
    const live = today >= plan.planStart && today <= plan.planEnd
    const currentIdx = rows.findIndex((r) => today >= r.start && today <= r.end)
    const current = currentIdx >= 0 ? rows[currentIdx] : null
    const nextRow = rows.find((r) => r.start > today) ?? null

    // Week by week through the current phase (or the first, before it starts).
    const focus = current ?? (today < plan.planStart ? rows[0] : null)
    const weeks: { monday: string; strength: number; conditioning: number; other: number }[] = []
    if (focus) {
        for (let m = mondayOf(focus.start); m <= focus.end && weeks.length < 12; m = addDays(m, 7)) {
            const end = addDays(m, 6)
            const inWeek = (plan.schedule ?? []).filter((e) => e.date >= m && e.date <= end)
            weeks.push({
                monday: m,
                strength: inWeek.filter((e) => e.kind === 'workout').length,
                conditioning: inWeek.filter((e) => e.kind === 'conditioning').length,
                other: inWeek.filter((e) => e.kind !== 'workout' && e.kind !== 'conditioning').length,
            })
        }
    }
    const weekIdx = focus ? weeks.findIndex((w) => today >= w.monday && today <= addDays(w.monday, 6)) : -1
    const planWeek = Math.floor(daysIn(plan.planStart, today) / 7) + 1

    const label = live ? 'Now' : today < plan.planStart ? 'Next' : 'Finished'
    const meta = live
        ? [current?.phase.name, weekIdx >= 0 ? `Week ${weekIdx + 1} of ${weeks.length}` : `Week ${planWeek} of ${planWeeks(plan)}`].filter(Boolean).join(' · ')
        : today < plan.planStart
          ? `Starts ${formatDateLong(plan.planStart)}`
          : `Ended ${formatDateLong(plan.planEnd)}`
    const title = current?.phase.focus || current?.phase.name || (today < plan.planStart ? rows[0]?.phase.name ?? plan.name : plan.name)
    const body = [
        current?.phase.strength,
        current && nextRow ? `${nextRow.phase.name} starts ${formatDateLong(nextRow.start).replace(/ \d{4}$/, '')}.` : null,
    ]
        .filter(Boolean)
        .join(' ')

    const total = rows.reduce((n, r) => n + daysIn(r.start, r.end), 0) || 1

    return (
        <div>
            <NextBlock
                label={label}
                meta={meta}
                title={title}
                body={body || undefined}
                actions={live || today < plan.planStart ? <NextAction primary onClick={() => onOpenWeek(mondayOf(live ? today : plan.planStart))}>Open this week</NextAction> : undefined}
            />

            {rows.length > 0 && (
                <section aria-labelledby="plan-phases" className="mt-10 sm:mt-12">
                    <div className="mb-3.5">
                        <SectionTitle id="plan-phases">Phases</SectionTitle>
                    </div>
                    <div
                        role="img"
                        aria-label={`Plan phases${current ? `; currently in ${current.phase.name}` : ''}`}
                        className="flex flex-col gap-1 sm:grid"
                        style={{ gridTemplateColumns: rows.map((r) => `${Math.max(1, daysIn(r.start, r.end) / total * 100)}fr`).join(' ') }}
                    >
                        {rows.map((r, i) => {
                            const past = r.end < today
                            const now = i === currentIdx
                            const pct = now ? Math.round((daysIn(r.start, today) / daysIn(r.start, r.end)) * 100) : 0
                            return (
                                <div
                                    key={i}
                                    className={`min-w-0 px-3 py-3 ${now ? 'bg-[#d5cce0]' : past ? 'bg-[#f4f4f4] text-neutral-600' : 'bg-[#f7f7f7]'}`}
                                >
                                    <p className="label-caps truncate text-[11px]">{r.phase.start && r.phase.end ? rangeLabel(r.start, r.end) : r.phase.dates?.trim() || weekLabel(mondayOf(r.start))}</p>
                                    <p className={`mt-1 truncate ${now ? 'font-semibold' : 'font-medium'}`}>{r.phase.name}</p>
                                    {(r.phase.focus || now) && (
                                        <p className="text-[12px] sm:truncate">{[r.phase.focus, now ? 'now' : null].filter(Boolean).join(' · ')}</p>
                                    )}
                                    {now && (
                                        <div className="mt-2 h-1 bg-white">
                                            <div className="h-1 bg-[#6f57a0]" style={{ width: `${pct}%` }} />
                                        </div>
                                    )}
                                </div>
                            )
                        })}
                    </div>
                </section>
            )}

            {focus && weeks.length > 0 && (
                <section aria-labelledby="plan-weeks" className="mt-10 sm:mt-12">
                    <div className="mb-3.5">
                        <SectionTitle id="plan-weeks">{focus.phase.name}, week by week</SectionTitle>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]">
                        {weeks.map((w, i) => {
                            const now = i === weekIdx
                            const done = addDays(w.monday, 6) < today
                            const what = [
                                w.strength ? `${w.strength} strength` : null,
                                w.conditioning ? `${w.conditioning} conditioning` : null,
                                w.other ? `${w.other} other` : null,
                            ].filter(Boolean)
                            return (
                                <button
                                    key={w.monday}
                                    type="button"
                                    onClick={() => onOpenWeek(w.monday)}
                                    className={`min-w-0 p-4 text-left transition-colors ${now ? 'bg-white shadow-[inset_0_0_0_2px_#111111]' : 'bg-[#f7f7f7] hover:bg-[#efefef]'}`}
                                >
                                    <p className={`label-caps text-[11px] ${now ? '' : 'text-neutral-600'}`}>
                                        Week {i + 1}
                                        {now ? ' · now' : done ? ' · done' : ''}
                                    </p>
                                    <p className="mt-1.5 font-medium">{weekLabel(w.monday)}</p>
                                    <p className="mt-0.5 text-[13px] text-neutral-600">{what.join(' · ') || 'Nothing planned'}</p>
                                </button>
                            )
                        })}
                    </div>
                </section>
            )}
        </div>
    )
}

/** Which plan the page leads with: the one running today, else the next, else the latest. */
export function currentPlan(plans: TrainingPlan[]): TrainingPlan | null {
    const today = todayKey()
    return (
        plans.find((p) => p.planStart <= today && p.planEnd >= today) ??
        [...plans].filter((p) => p.planStart > today).sort((a, b) => (a.planStart < b.planStart ? -1 : 1))[0] ??
        [...plans].sort((a, b) => (a.planEnd < b.planEnd ? 1 : -1))[0] ??
        null
    )
}

/** A plan's state in a word, for the other plans list. */
export function planState(plan: TrainingPlan): string {
    const today = todayKey()
    if (today > plan.planEnd) return 'Finished'
    if (today < plan.planStart) return plan.appliedEntries > 0 ? 'On the planner' : 'Not started'
    return plan.appliedEntries > 0 ? 'Running' : 'Not applied'
}
