import { useEffect, useMemo, useRef, useState } from 'react'
import Drawer from '../Drawer'
import DatePicker, { type DatePickerValue } from '../DatePicker'
import { BarButton, CAPS, Segmented, Tag, TickBox } from '../Blok'
import { addDaysIso, weekStart } from '../../lib/garminTrends'
import { shortDate, type SnapActivity } from '../../lib/fitnessCoach'
import { fiveKGuidance, type GuideItem } from '../../lib/fiveKGuidance'
import { clock, fiveKTrend, gap, pep, projectFiveK, type FiveKTrend } from '../../lib/fiveKOutlook'
import type { Benefit } from '../../lib/dailyBenefits'
import type { WatchDay } from '../../lib/garminTrends'
import type { FitnessPlanEntry } from '../../types'

const GOOD = '#2f5a44'
const BAD = '#b07a2a'
const INK = '#111111'

const CHANGES = ['5', '10', '20', '30'] as const
type Change = (typeof CHANGES)[number]

const DAY_MS = 86_400_000
const dayNo = (d: string) => Date.parse(`${d}T00:00:00Z`) / DAY_MS

/** "faster" / "slower" against a reference time, or "the same". */
function versus(time: number, ref: number, what: string): string {
    const d = ref - time
    if (Math.round(Math.abs(d)) < 1) return `Same as ${what}`
    return `${gap(d)} ${d > 0 ? 'faster' : 'slower'} than ${what}`
}

export default function FiveKDrawer({
    open,
    onClose,
    days,
    today,
    benefits,
    activities,
    entries,
    onOpenPlanner,
    onSeeWeek,
}: {
    open: boolean
    onClose: () => void
    days: WatchDay[]
    today: string
    benefits: Benefit[]
    activities: SnapActivity[]
    /** The planner's next 7 days. */
    entries: FitnessPlanEntry[]
    onOpenPlanner?: () => void
    /** Close the drawer and show Coach's ideas for the week. */
    onSeeWeek?: () => void
}) {
    const trend = useMemo(() => fiveKTrend(days, today), [days, today])
    const [target, setTarget] = useState(() => addDaysIso(today, 84))
    const [change, setChange] = useState<Change>('10')
    const c = Number(change) / 100
    // Running items only: sleep and recovery live in Today's to-do.
    const guide = useMemo(
        () => fiveKGuidance(days, activities, today, c, entries).filter((i) => i.plan),
        [days, activities, today, c, entries]
    )

    return (
        <Drawer open={open} onClose={onClose} title="Your 5K trend" eyebrow="Last 4 weeks" size="3xl">
            <div className="flex flex-col gap-10 pb-6">
                {trend ? (
                    <>
                        <Summary t={trend} />
                        <section aria-labelledby="fivek-where" className="flex flex-col gap-5">
                            <h3 id="fivek-where" className="text-[18px] tracking-[-0.01em] sm:text-[20px]">
                                Where could you be?
                            </h3>
                            <div className="grid gap-4 sm:grid-cols-2">
                                <label className="flex flex-col gap-2">
                                    <span className={`${CAPS} text-neutral-600`}>By</span>
                                    <DatePicker
                                        value={target}
                                        clearable={false}
                                        minDate={addDaysIso(today, 7)}
                                        maxDate={addDaysIso(today, 365)}
                                        onChange={(v: DatePickerValue) => {
                                            if (typeof v === 'string' && v) setTarget(v)
                                        }}
                                    />
                                </label>
                                <div className="flex flex-col gap-2">
                                    <span className={`${CAPS} text-neutral-600`}>Change my training by</span>
                                    <Segmented<Change>
                                        label="Change in training"
                                        value={change}
                                        onChange={setChange}
                                        options={CHANGES.map((x) => ({ value: x, label: `${x}%` }))}
                                    />
                                </div>
                            </div>
                            <Scenarios t={trend} today={today} target={target} change={c} />
                            <Chart t={trend} today={today} target={target} change={c} />
                            <p className="border-l-2 border-neutral-900 pl-4 text-[15px] leading-snug text-neutral-800">
                                {pep(trend, c)}
                            </p>
                            <p className="text-[12px] leading-snug text-neutral-500">
                                Estimates from your Garmin 5K prediction over the last 4 weeks. We assume a change in
                                training changes your rate of progress by about the same share, and that progress slows as
                                you get fitter, so these level off over time.
                            </p>
                        </section>
                    </>
                ) : (
                    <p className="text-[15px] text-neutral-700">
                        Your watch needs about 4 weeks of 5K predictions to show a trend. They fill in as it syncs.
                    </p>
                )}
                <div className="grid gap-10 lg:grid-cols-2 lg:gap-8">
                    <Guide
                        list={guide}
                        today={today}
                        onSeeWeek={
                            onSeeWeek
                                ? () => {
                                      onClose()
                                      onSeeWeek()
                                  }
                                : undefined
                        }
                        onOpenPlanner={
                            onOpenPlanner
                                ? () => {
                                      onClose()
                                      onOpenPlanner()
                                  }
                                : undefined
                        }
                    />
                    <Benefits list={benefits} />
                </div>
            </div>
        </Drawer>
    )
}

function Summary({ t }: { t: FiveKTrend }) {
    const perWeek = t.gain / 4
    const cells = [
        {
            key: 'was',
            label: (
                <>
                    <span className="sm:hidden">4 wks ago</span>
                    <span className="hidden sm:inline">4 weeks ago</span>
                </>
            ),
            value: clock(t.was),
            note: shortDate(t.points[0].date),
        },
        { key: 'now', label: 'Now', value: clock(t.now), note: 'Today' },
        {
            key: 'week',
            label: 'Each week',
            value: Math.abs(perWeek) < 1 ? 'Steady' : gap(perWeek),
            colour: perWeek >= 1 ? GOOD : perWeek <= -1 ? BAD : INK,
            note: perWeek >= 1 ? 'faster' : perWeek <= -1 ? 'slower' : 'no change',
        },
    ]
    return (
        <dl className="grid grid-cols-3 bg-[#f7f7f7]">
            {cells.map((x, i) => (
                <div key={x.key} className={`flex flex-col gap-2 p-4 sm:p-6 ${i < 2 ? 'border-r border-hairline' : ''}`}>
                    <dt className={`${CAPS} text-neutral-600`}>{x.label}</dt>
                    <dd className="flex flex-col gap-1.5">
                        <span
                            className="whitespace-nowrap text-[24px] leading-none tracking-[-0.03em] tabular-nums sm:text-[32px]"
                            style={x.colour ? { color: x.colour } : undefined}
                        >
                            {x.value}
                        </span>
                        <span className="text-[12px] text-neutral-600 sm:text-[13px]">{x.note}</span>
                    </dd>
                </div>
            ))}
        </dl>
    )
}

function Scenarios({ t, today, target, change }: { t: FiveKTrend; today: string; target: string; change: number }) {
    const pct = Math.round(change * 100)
    const same = projectFiveK(t, today, target, 0)
    const less = projectFiveK(t, today, target, -change)
    const more = projectFiveK(t, today, target, change)
    // Easing off and pushing on are each set against keeping going, so the cost and the reward are plain.
    const rows = [
        { key: 'less', label: `Ease off ${pct}%`, time: less, colour: BAD, note: versus(less, same, 'keeping going') },
        { key: 'same', label: 'Keep going as you are', time: same, colour: INK, note: versus(same, t.now, 'now') },
        { key: 'more', label: `Train ${pct}% more`, time: more, colour: GOOD, note: versus(more, same, 'keeping going') },
    ]
    return (
        <div className="grid gap-px bg-hairline sm:grid-cols-3">
            {rows.map((r) => (
                <div
                    key={r.key}
                    className={`flex items-center justify-between gap-3 p-4 sm:flex-col sm:items-start sm:p-5 ${r.key === 'more' ? 'bg-[#eef3ef]' : 'bg-[#f7f7f7]'}`}
                >
                    <span className="text-[13px] font-medium text-neutral-800">
                        {r.label}
                        <span className="block text-[12px] font-normal text-neutral-500">by {shortDate(target)}</span>
                    </span>
                    <span className="text-right sm:text-left">
                        <span
                            className="block text-[26px] leading-none tracking-[-0.03em] tabular-nums sm:text-[34px]"
                            style={{ color: r.colour }}
                        >
                            {clock(r.time)}
                        </span>
                        <span className="mt-1 block text-[12px] text-neutral-600">{r.note}</span>
                    </span>
                </div>
            ))}
        </div>
    )
}

/** The daily predictions, then the three paths to the target date. Faster is higher. */
function Chart({ t, today, target, change }: { t: FiveKTrend; today: string; target: string; change: number }) {
    // Drawn at its real width, so the labels are the same size on a phone as on a laptop.
    const box = useRef<HTMLElement>(null)
    const [W, setW] = useState(640)
    useEffect(() => {
        const el = box.current
        if (!el) return
        const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))))
        ro.observe(el)
        return () => ro.disconnect()
    }, [])
    const H = W < 480 ? 200 : 230
    const pad = { l: 44, r: 8, t: 10, b: 24 }
    const x0 = dayNo(t.points[0].date)
    const x1 = Math.max(dayNo(target), dayNo(today) + 1)
    const ahead = (c: number) => {
        const out: { d: number; v: number }[] = []
        const span = x1 - dayNo(today)
        const n = Math.max(2, Math.ceil(span / 7))
        for (let i = 0; i <= n; i++) {
            const d = dayNo(today) + (span * i) / n
            out.push({ d, v: projectFiveK(t, today, addDaysIso(today, Math.round(d - dayNo(today))), c) })
        }
        return out
    }
    const paths = [
        { c: -change, colour: BAD },
        { c: 0, colour: INK },
        { c: change, colour: GOOD },
    ].map((p) => ({ ...p, pts: ahead(p.c) }))
    const all = [...t.points.map((p) => p.value), ...paths.flatMap((p) => p.pts.map((q) => q.v))]
    const lo = Math.min(...all) - 15
    const hi = Math.max(...all) + 15
    const X = (d: number) => pad.l + ((d - x0) / (x1 - x0)) * (W - pad.l - pad.r)
    // Lower times sit higher: getting faster reads as going up.
    const Y = (v: number) => pad.t + ((v - lo) / (hi - lo)) * (H - pad.t - pad.b)
    const line = (pts: { d: number; v: number }[]) =>
        pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.d).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ')
    // Whole-minute (or half-minute, on a narrow range) lines.
    const step = hi - lo > 150 ? 60 : 30
    const ticks: number[] = []
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v)

    return (
        <figure ref={box} className="flex flex-col gap-2">
            <svg
                viewBox={`0 0 ${W} ${H}`}
                width={W}
                height={H}
                className="block max-w-full"
                role="img"
                aria-label={`5K prediction from ${clock(t.was)} four weeks ago to ${clock(t.now)} now, with three paths to ${shortDate(target)}`}
            >
                {ticks.map((v) => (
                    <g key={v}>
                        <line x1={pad.l} x2={W - pad.r} y1={Y(v)} y2={Y(v)} stroke="#e5e5e5" />
                        <text x={pad.l - 6} y={Y(v) + 4} textAnchor="end" fontSize="11" fill="#737373">
                            {clock(v)}
                        </text>
                    </g>
                ))}
                <line x1={X(dayNo(today))} x2={X(dayNo(today))} y1={pad.t} y2={H - pad.b} stroke="#bdbdbd" strokeDasharray="2 3" />
                <text x={X(dayNo(today))} y={H - 8} textAnchor="middle" fontSize="11" fill="#737373">
                    Today
                </text>
                <text x={pad.l} y={H - 8} fontSize="11" fill="#737373">
                    {shortDate(t.points[0].date)}
                </text>
                <text x={W - pad.r} y={H - 8} textAnchor="end" fontSize="11" fill="#737373">
                    {shortDate(target)}
                </text>
                {paths.map((p) => (
                    <path key={p.c} d={line(p.pts)} fill="none" stroke={p.colour} strokeWidth={2} strokeDasharray="5 4" />
                ))}
                <path
                    d={line(t.points.map((p) => ({ d: dayNo(p.date), v: p.value })))}
                    fill="none"
                    stroke={INK}
                    strokeWidth={2.5}
                    strokeLinejoin="round"
                />
            </svg>
            <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-neutral-600">
                <span>Faster is higher</span>
                <Key colour={GOOD} label="Train more" />
                <Key colour={INK} label="As you are" />
                <Key colour={BAD} label="Ease off" />
            </figcaption>
        </figure>
    )
}

function Key({ colour, label }: { colour: string; label: string }) {
    return (
        <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4" style={{ background: colour }} />
            {label}
        </span>
    )
}

/** Ticks for this week's to-dos, kept per Monday-week on this device. */
function useWeekTicks(today: string) {
    const key = `coach-5k-ticks-${weekStart(today)}`
    const [ticks, setTicks] = useState<string[]>(() => {
        try {
            return JSON.parse(localStorage.getItem(key) ?? '[]')
        } catch {
            return []
        }
    })
    const toggle = (k: string) =>
        setTicks((prev) => {
            const next = prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]
            localStorage.setItem(key, JSON.stringify(next))
            return next
        })
    return { ticks, toggle }
}

function Guide({
    list,
    today,
    onOpenPlanner,
    onSeeWeek,
}: {
    list: GuideItem[]
    today: string
    onOpenPlanner?: () => void
    onSeeWeek?: () => void
}) {
    const { ticks, toggle } = useWeekTicks(today)
    const todo = list.filter((i) => !i.onTrack)
    const done = todo.filter((i) => ticks.includes(i.key)).length
    const missing = list.filter((i) => i.plan && !i.plan.booked).length
    return (
        <section aria-labelledby="fivek-todo" className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-3">
                <h3 id="fivek-todo" className="text-[18px] tracking-[-0.01em] sm:text-[20px]">
                    What to do this week
                </h3>
                {todo.length > 0 && (
                    <span className="shrink-0 text-[13px] text-neutral-600">
                        {done} of {todo.length} done
                    </span>
                )}
            </div>
            <ul className="flex flex-col">
                {list.map((i) => {
                    const ticked = ticks.includes(i.key)
                    return (
                        <li
                            key={i.key}
                            className="grid grid-cols-[44px_1fr] items-start border-t border-hairline first:border-t-0"
                        >
                            {i.onTrack ? (
                                <span className="grid h-11 w-11 place-items-center">
                                    <TickBox done label={i.text} />
                                </span>
                            ) : (
                                <TickBox done={ticked} label={i.text} onToggle={() => toggle(i.key)} />
                            )}
                            <span className="flex flex-col gap-1 py-2.5">
                                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                    <span
                                        className={`text-[15px] font-medium leading-snug ${ticked ? 'text-neutral-500 line-through' : ''}`}
                                    >
                                        {i.text}
                                    </span>
                                    {i.onTrack && <Tag tone="good">On track</Tag>}
                                </span>
                                <span className="text-[13px] leading-snug text-neutral-600">{i.detail}</span>
                                {i.plan && (
                                    <span
                                        className={`mt-0.5 flex items-center gap-1.5 text-[12px] font-medium ${i.plan.booked ? 'text-[#2f5a44]' : 'text-[#b07a2a]'}`}
                                    >
                                        <i
                                            className={`fa-solid ${i.plan.booked ? 'fa-calendar-check' : 'fa-calendar-xmark'}`}
                                            aria-hidden
                                        />
                                        <span>
                                            <span className="sr-only">Planner: </span>
                                            {i.plan.text}
                                        </span>
                                    </span>
                                )}
                            </span>
                        </li>
                    )
                })}
            </ul>
            {(onSeeWeek || (missing > 0 && onOpenPlanner)) && (
                <div className="flex flex-col gap-3 border-t border-hairline pt-4">
                    {missing > 0 && (
                        <span className="text-[13px] text-neutral-600">
                            {missing} {missing === 1 ? 'thing isn’t' : 'things aren’t'} in your planner for the next 7
                            days.
                        </span>
                    )}
                    <div className="flex flex-wrap gap-2">
                        {onSeeWeek && (
                            <BarButton arrow onClick={onSeeWeek}>
                                See the week’s ideas
                            </BarButton>
                        )}
                        {missing > 0 && onOpenPlanner && (
                            <BarButton line arrow onClick={onOpenPlanner}>
                                Open planner
                            </BarButton>
                        )}
                    </div>
                </div>
            )}
        </section>
    )
}

function Benefits({ list }: { list: Benefit[] }) {
    return (
        <section aria-labelledby="fivek-daily" className="flex flex-col gap-3">
            <h3 id="fivek-daily" className="text-[18px] tracking-[-0.01em] sm:text-[20px]">
                What’s changed day to day
            </h3>
            {list.length === 0 ? (
                <p className="text-[14px] text-neutral-600">Nothing has shifted much in 4 weeks yet.</p>
            ) : (
                <ul className="flex flex-col">
                    {list.map((b) => (
                        <li
                            key={b.field}
                            className="grid grid-cols-[44px_1fr] items-start border-t border-hairline first:border-t-0"
                        >
                            <span
                                className="grid h-11 w-11 place-items-center text-[18px]"
                                style={{ color: b.better ? GOOD : BAD }}
                                aria-label={b.better ? 'Better' : 'To watch'}
                            >
                                <i className={`fa-solid ${b.better ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down'}`} aria-hidden />
                            </span>
                            <span className="py-2.5 text-[15px] leading-snug text-neutral-800">{b.text}</span>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    )
}
