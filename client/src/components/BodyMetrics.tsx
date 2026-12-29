import { useEffect, useMemo, useState, type PointerEvent, type ReactNode } from 'react'
import { AreaRow, BarButton, FigureStrip, PageHero, RowText, SectionTitle, type Figure } from './Blok'
import PillToggle from './PillToggle'
import { Surface, PanelHeader } from './stats/ui'
import Button from './Button'
import Input from './Input'
import Spinner from './Spinner'
import ConfirmModal from './ConfirmModal'
import Drawer from './Drawer'
import WeighInDrawer, { type WeighInSaved } from './body/WeighInDrawer'
import { listPhotos, photosConfigured } from '../services/progressPhotos'
import Library from './Library'
import { bulkDeleteWeightLogs } from '../services/bulkDelete'
import { useBoxWidth } from './useBoxWidth'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { todayKey, parseDateKey, MONTHS } from '../lib/calendar'
import { updateSettings } from '../services/users'
import { listWeightLogs, deleteWeightLog } from '../services/weightLogs'
import {
    trendSeries,
    bodyFatSeries,
    weeklyRate,
    ratePercent,
    rateStatus,
    projectTargetDate,
    daysBetween,
    weightChanges,
    type TrendPoint,
    type WeightChange,
    type BodyFatPoint,
    type RateStatus,
} from '../lib/weightTrend'
import { listNutritionPhases } from '../services/nutritionPhases'
import { phaseFor } from '../lib/nutrition'
import {
    planPace,
    valueOn,
    PACE_LABELS,
    type LineCheck,
    type PaceVerdict,
    type PlanLine,
    type PlanPace,
} from '../lib/planPace'
import { MEASUREMENT_FIELDS, MEASUREMENT_LABELS } from '../types'
import { readingsOf } from '../lib/bodyMeasurements'
import type {
    BodyGoals,
    NutritionPhase,
    ProgressPhoto,
    WeightLog,
} from '../types'

/** Windows the rate of change can be measured over. */
const WINDOWS = [
    { label: '2 weeks', days: 14 },
    { label: '4 weeks', days: 28 },
    { label: '8 weeks', days: 56 },
] as const

/** How far back the chart plots. Kept generous — the trend is the long game. */
const HISTORY_DAYS = 365

export default function BodyMetrics() {
    const { user, updateUser } = useAuth()
    const toast = useToast()

    const [logs, setLogs] = useState<WeightLog[] | null>(null)
    const [windowDays, setWindowDays] = useState<number>(28)
    // The weigh-in drawer: a new reading (maybe on a given day), or one to correct.
    const [entry, setEntry] = useState<{ log: WeightLog | null; date?: string } | null>(null)
    const [confirmDelete, setConfirmDelete] = useState<WeightLog | null>(null)
    const [goalsOpen, setGoalsOpen] = useState(false)
    /** Which of the detail rows is open in its drawer. */
    const [detail, setDetail] = useState<'plan' | 'change' | 'measurements' | null>(null)
    const [phases, setPhases] = useState<NutritionPhase[]>([])
    // Progress photos live in weigh-ins (by date) and only show inside one.
    const [photosOn, setPhotosOn] = useState<boolean | null>(null)
    const [photos, setPhotos] = useState<ProgressPhoto[] | null>(null)
    /** Each day's progress photos — a weigh-in's photos are the ones on its day. */
    const photosByDate = useMemo(() => {
        const byDate = new Map<string, ProgressPhoto[]>()
        for (const p of photos ?? []) {
            if (p.kind !== 'progress') continue
            if (!byDate.has(p.date)) byDate.set(p.date, [])
            byDate.get(p.date)!.push(p)
        }
        return byDate
    }, [photos])

    useEffect(() => {
        listWeightLogs()
            .then(setLogs)
            .catch(() => setLogs([]))
        // No Plan (or a failed load) just means the tab falls back to its own targets.
        listNutritionPhases()
            .then(setPhases)
            .catch(() => setPhases([]))
        photosConfigured()
            .then((ok) => {
                setPhotosOn(ok)
                if (!ok) return setPhotos([])
                // A failed list is a load error, not missing setup — say so.
                return listPhotos()
                    .then(setPhotos)
                    .catch(() => {
                        setPhotos([])
                        toast.error('Could not load your photos')
                    })
            })
            .catch(() => {
                setPhotosOn(false)
                setPhotos([])
            })
        // Runs once on mount; toast is stable.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const phase = useMemo(() => phaseFor(todayKey(), phases), [phases])

    const bodyGoals = user?.settings?.bodyGoals
    const points = useMemo(() => trendSeries(logs ?? []), [logs])
    const fatPoints = useMemo(() => bodyFatSeries(logs ?? []), [logs])
    const pace = useMemo(() => planPace(phase, points, fatPoints), [phase, points, fatPoints])
    // The running Plan's numbers win; the tab's own Targets cover the gaps between Plans.
    const goals: BodyGoals | undefined = phase
        ? {
              targetWeight: phase.goal?.targetWeightKg ?? bodyGoals?.targetWeight,
              weeklyRate:
                  pace?.weight?.line.ratePerWeek ??
                  phase.weeklyRate ??
                  phase.goal?.targetWeeklyRateKg ??
                  bodyGoals?.weeklyRate,
              targetBodyFat: phase.goal?.targetBodyFatPct ?? bodyGoals?.targetBodyFat,
          }
        : bodyGoals
    const latestFat = fatPoints.length ? fatPoints[fatPoints.length - 1] : null
    const rate = useMemo(() => weeklyRate(points, windowDays), [points, windowDays])
    const pct = ratePercent(points, rate)
    const status = rateStatus(rate, goals?.weeklyRate)
    // A Plan under a fortnight old isn't judged yet: the rate is water and the weeks before it.
    const tooEarly = pace && !pace.settled ? pace.settlesOn : null

    const latest = points.length ? points[points.length - 1] : null
    const eta =
        goals?.targetWeight != null ? projectTargetDate(points, goals.targetWeight, rate) : null

    function handleSaved({ log, previousDate, added, removed }: WeighInSaved) {
        setLogs((prev) => {
            const rest = (prev ?? []).filter((l) => l._id !== log._id && l.date !== log.date)
            return [...rest, log].sort((a, b) => a.date.localeCompare(b.date))
        })
        // Photos follow their weigh-in to a new date; removed ones go, new ones land.
        const gone = new Set(removed)
        setPhotos((prev) =>
            [
                ...(prev ?? [])
                    .filter((p) => !gone.has(p._id))
                    .map((p) =>
                        p.kind === 'progress' && previousDate && p.date === previousDate
                            ? { ...p, date: log.date }
                            : p
                    ),
                ...added,
            ].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))
        )
        setEntry(null)
    }

    /** Take a weigh-in's photos off the page with it (the server deleted them). */
    function dropPhotosOn(dates: Set<string>) {
        setPhotos((prev) =>
            (prev ?? []).filter((p) => !(p.kind === 'progress' && dates.has(p.date)))
        )
    }

    async function handleBulkDelete(ids: string[]) {
        await bulkDeleteWeightLogs(ids)
        const gone = new Set(ids)
        dropPhotosOn(new Set((logs ?? []).filter((l) => gone.has(l._id)).map((l) => l.date)))
        setLogs((prev) => (prev ?? []).filter((l) => !gone.has(l._id)))
    }

    async function handleDelete(log: WeightLog) {
        setLogs((prev) => (prev ?? []).filter((l) => l._id !== log._id))
        try {
            await deleteWeightLog(log._id)
            dropPhotosOn(new Set([log.date]))
        } catch {
            toast.error('Could not delete that weigh-in')
            setLogs(await listWeightLogs())
        }
    }

    async function handleSaveGoals(next: BodyGoals) {
        // Keep what this form doesn't edit (Coach's lowest weight).
        const lowestWeight = user?.settings?.bodyGoals?.lowestWeight
        const updated = await updateSettings({ bodyGoals: lowestWeight ? { ...next, lowestWeight } : next })
        updateUser(updated)
        setGoalsOpen(false)
    }

    if (!logs) {
        return (
            <div className="grid place-items-center py-16">
                <Spinner />
            </div>
        )
    }

    const lastLog = logs.length ? logs[logs.length - 1] : null
    const windowLabel = WINDOWS.find((w) => w.days === windowDays)?.label ?? ''
    const toGo =
        goals?.targetWeight != null && latest ? Math.abs(latest.trend - goals.targetWeight) : null

    const actions = <BarButton onClick={() => setGoalsOpen(true)}>Targets</BarButton>
    const logButton = (
        <BarButton solid onClick={() => setEntry({ log: null })}>
            Log weigh-in
        </BarButton>
    )

    // The running Plan, as the hero's caps line: "Cut · week 14 of 30".
    const eyebrow = phase
        ? `${phase.name} · week ${Math.floor(daysBetween(phase.startDate, todayKey()) / 7) + 1} of ${Math.max(1, Math.ceil((daysBetween(phase.startDate, phase.endDate) + 1) / 7))}`
        : 'Weight, measurements and photos'
    const first = points.length ? points[0] : null
    const weekAgo = points.length ? [...points].reverse().find((p) => daysBetween(p.date, latest!.date) >= 7) ?? null : null
    const figures: Figure[] = latest
        ? [
              {
                  label: 'Weight, 7-day',
                  value: latest.trend.toFixed(1),
                  unit: 'kg',
                  note: weekAgo ? `${signed(latest.trend - weekAgo.trend)} kg this week` : lastLog ? `Last weighed ${longDate(lastLog.date)}` : undefined,
              },
              {
                  label: 'Since the start',
                  value: first ? signed(latest.trend - first.trend).replace('-', '−') : '–',
                  unit: 'kg',
                  note: first ? `From ${longDate(first.date)}` : undefined,
              },
              goals?.targetWeight != null
                  ? {
                        label: 'Goal',
                        value: String(goals.targetWeight),
                        unit: eta ? `kg by ${longDate(eta)}` : 'kg',
                        note: rate !== null ? RATE_LABELS[status] : toGo !== null ? `${toGo.toFixed(1)} kg to go` : undefined,
                    }
                  : { label: 'Goal', value: '–', note: 'Set a target weight' },
              latestFat || goals?.targetBodyFat
                  ? { label: 'Body fat', value: latestFat ? latestFat.trend.toFixed(1) : '–', unit: '%', note: bodyFatSub(latestFat, goals?.targetBodyFat) }
                  : {
                        label: 'Rate',
                        value: rate !== null ? signed(rate).replace('-', '−') : '–',
                        unit: 'kg a week',
                        note: pct !== null ? `Over ${windowLabel}` : 'Needs two weigh-ins',
                    },
          ]
        : []

    // Progress photos on a day with no weigh-in — from before photos lived in
    // weigh-ins. Logging a weigh-in that day takes them in.
    const loggedDates = new Set(logs.map((l) => l.date))
    const looseDates = [...photosByDate.keys()].filter((d) => !loggedDates.has(d)).sort().reverse()

    const weighIns = (
        <WeighInLibrary
            logs={logs}
            points={points}
            photosByDate={photosByDate}
            looseDates={looseDates}
            action={logButton}
            onOpen={(log) => setEntry({ log })}
            onLogOn={(date) => setEntry({ log: null, date })}
            onDelete={handleBulkDelete}
        />
    )
    const changes = weightChanges(points)
    const measured = MEASUREMENT_FIELDS.filter((f) => readingsOf(logs, f).length > 0).length
    const confirmPhotos = confirmDelete ? (photosByDate.get(confirmDelete.date)?.length ?? 0) : 0

    return (
        <div className="flex flex-col gap-8">
            <PageHero
                eyebrow={eyebrow}
                title="Body"
                phone
                actions={
                    <>
                        {actions}
                        {points.length > 0 && logButton}
                    </>
                }
            />
            {points.length === 0 ? (
                weighIns
            ) : (
                <>
                    <FigureStrip figures={figures} />

                    <Surface className="flex min-w-0 flex-col gap-4">
                            <PanelHeader
                                title="Weight trend"
                                hint="Dots are the scale; the line is what’s really happening."
                                aside={
                                    <PillToggle
                                        label="Rate window"
                                        options={WINDOWS.map((w) => ({
                                            value: w.days,
                                            label: w.label,
                                        }))}
                                        value={windowDays}
                                        onChange={setWindowDays}
                                    />
                                }
                            />
                            <TrendChart
                                points={points.filter(
                                    (p) => daysBetween(p.date, todayKey()) <= HISTORY_DAYS
                                )}
                                target={goals?.targetWeight}
                                plan={pace?.weight?.line}
                            />
                            <RateVerdict
                                status={status}
                                rate={rate}
                                intended={goals?.weeklyRate}
                                tooEarly={tooEarly}
                            />
                    </Surface>

                    {weighIns}

                    <section aria-labelledby="body-more" className="flex flex-col gap-3.5">
                        <SectionTitle id="body-more">More detail</SectionTitle>
                        <div className="flex flex-col gap-1.5">
                            {pace && (
                                <DetailRow title="On plan?" meta={pace.phase.name} onOpen={() => setDetail('plan')}>
                                    {pace.settled && pace.weight ? (
                                        <Pill tone={PACE_TONE[pace.weight.verdict]}>{PACE_LABELS[pace.weight.verdict]}</Pill>
                                    ) : null}
                                </DetailRow>
                            )}
                            {changes.length > 0 && (
                                <DetailRow
                                    title="Weight change"
                                    meta={`${changes[0].label}: ${changeText(changes[0].change).toLowerCase()}`}
                                    onOpen={() => setDetail('change')}
                                />
                            )}
                            <DetailRow
                                title="Measurements"
                                meta={measured ? `${measured} measured` : 'None yet'}
                                onOpen={() => setDetail('measurements')}
                            />
                        </div>
                    </section>
                </>
            )}

            <Drawer open={detail === 'plan'} onClose={() => setDetail(null)} size="2xl" title="On plan?">
                {pace && <PlanCheck pace={pace} />}
            </Drawer>
            <Drawer open={detail === 'change'} onClose={() => setDetail(null)} size="2xl" title="Weight change">
                <ChangePanel rows={changes} />
            </Drawer>
            <Drawer open={detail === 'measurements'} onClose={() => setDetail(null)} size="2xl" title="Measurements">
                <MeasurementsPanel
                    logs={logs}
                    onAdd={() => {
                        setDetail(null)
                        setEntry({ log: null })
                    }}
                />
            </Drawer>

            <WeighInDrawer
                // Remounted per reading so the fields start from it.
                key={entry ? `weighin-${entry.log?._id ?? `new-${entry.date ?? ''}`}` : 'weighin-closed'}
                open={!!entry}
                initial={entry?.log ?? null}
                startDate={entry?.date}
                photos={photos ?? []}
                photosOn={!!photosOn}
                onSaved={handleSaved}
                onDelete={(log) => setConfirmDelete(log)}
                onClose={() => setEntry(null)}
            />

            <GoalsModal
                key={goalsOpen ? 'goals-open' : 'goals-closed'}
                open={goalsOpen}
                initial={bodyGoals}
                onClose={() => setGoalsOpen(false)}
                onSave={handleSaveGoals}
            />

            <ConfirmModal
                open={!!confirmDelete}
                title="Delete this weigh-in?"
                message={
                    confirmDelete
                        ? `Remove the ${confirmDelete.weight} kg reading from ${longDate(confirmDelete.date)}${
                              confirmPhotos
                                  ? ` and its ${confirmPhotos === 1 ? 'photo' : `${confirmPhotos} photos`}`
                                  : ''
                          }? The trend is worked out again without it. This can’t be undone.`
                        : ''
                }
                confirmLabel="Delete"
                danger
                onConfirm={() => {
                    if (!confirmDelete) return
                    setEntry(null)
                    void handleDelete(confirmDelete)
                }}
                onClose={() => setConfirmDelete(null)}
            />
        </div>
    )
}

// ─── Chart ──────────────────────────────────────────────────────────────────────


const DEFAULT_CHART_W = 720
const CHART_H = 200
const PAD_X = 8
const PAD_Y = 12

/**
 * The trend line over the raw readings, drawn to a fixed viewBox and scaled to
 * fit its container. The x-axis is real elapsed time, not point index, so a
 * fortnight's gap reads as a gap rather than a straight run of daily weigh-ins.
 */
function TrendChart({
    points,
    target,
    plan,
}: {
    points: TrendPoint[]
    target?: number
    /** The running Plan's line, drawn over the stretch of the chart it covers. */
    plan?: PlanLine
}) {
    // Draw at the box's real width, so on a phone the chart fills its height and
    // the labels stay legible instead of the whole 720-wide drawing shrinking.
    const [box, setBox] = useState<HTMLDivElement | null>(null)
    const measured = useBoxWidth(box)
    const CHART_W = measured || DEFAULT_CHART_W
    // Index of the weigh-in under the pointer (mouse or finger), for the readout.
    const [hover, setHover] = useState<number | null>(null)
    if (points.length < 2) {
        return (
            <p className="py-10 text-center text-sm text-neutral-500">
                One more weigh-in and the trend line appears.
            </p>
        )
    }

    const first = points[0].date
    const span = Math.max(1, daysBetween(first, points[points.length - 1].date))

    // Include the target line in the vertical extent so it never falls off-chart.
    const values = points.flatMap((p) => [p.weight, p.trend])
    if (target) values.push(target)

    // Only the part of the Plan inside the chart's dates — stretching the axis to
    // the Plan's end would squash the history into a corner.
    const last = points[points.length - 1].date
    const planFrom = plan && plan.startDate > first ? plan.startDate : first
    const planSpan =
        plan && planFrom < last
            ? { from: planFrom, to: last, a: valueOn(plan, planFrom), b: valueOn(plan, last) }
            : null
    if (planSpan) values.push(planSpan.a, planSpan.b)
    const min = Math.min(...values)
    const max = Math.max(...values)
    const range = Math.max(0.5, max - min)

    const x = (date: string) => PAD_X + (daysBetween(first, date) / span) * (CHART_W - PAD_X * 2)
    const y = (v: number) => PAD_Y + (1 - (v - min) / range) * (CHART_H - PAD_Y * 2)

    const trendPath = points
        .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.date)},${y(p.trend)}`)
        .join(' ')

    /** Snap to the weigh-in nearest the pointer horizontally. */
    function pick(e: PointerEvent<SVGSVGElement>) {
        const rect = e.currentTarget.getBoundingClientRect()
        const px = ((e.clientX - rect.left) / rect.width) * CHART_W
        let best = 0
        for (let i = 1; i < points.length; i++) {
            if (Math.abs(x(points[i].date) - px) < Math.abs(x(points[best].date) - px)) best = i
        }
        setHover(best)
    }

    const hovered = hover !== null ? points[hover] : null
    const hx = hovered ? x(hovered.date) : 0
    const planThen =
        hovered && planSpan && hovered.date >= planSpan.from ? valueOn(plan!, hovered.date) : null

    return (
        <div ref={setBox} className="relative">
            <svg
                viewBox={`0 0 ${CHART_W} ${CHART_H}`}
                height={CHART_H}
                className="block w-full touch-pan-y"
                role="img"
                aria-label="Bodyweight trend over time"
                onPointerMove={pick}
                onPointerDown={pick}
                onPointerLeave={() => setHover(null)}
            >
                {target != null && (
                    <>
                        <line
                            x1={PAD_X}
                            x2={CHART_W - PAD_X}
                            y1={y(target)}
                            y2={y(target)}
                            className="stroke-emerald-500"
                            strokeWidth={1}
                            strokeDasharray="4 4"
                        />
                        <text
                            x={CHART_W - PAD_X}
                            y={y(target) - 5}
                            textAnchor="end"
                            className="fill-emerald-600 text-[11px] font-semibold"
                        >
                            Target {target} kg
                        </text>
                    </>
                )}

                {planSpan && (
                    <>
                        <line
                            x1={x(planSpan.from)}
                            x2={x(planSpan.to)}
                            y1={y(planSpan.a)}
                            y2={y(planSpan.b)}
                            className="stroke-neutral-400"
                            strokeWidth={1.5}
                            strokeDasharray="2 4"
                            strokeLinecap="round"
                        />
                        <text
                            x={x(planSpan.to) - 4}
                            y={y(planSpan.b) + 14}
                            textAnchor="end"
                            className="fill-neutral-500 text-[11px] font-semibold"
                        >
                            Plan
                        </text>
                    </>
                )}

                {points.map((p) => (
                    <circle
                        key={p.date}
                        cx={x(p.date)}
                        cy={y(p.weight)}
                        r={2}
                        className="fill-neutral-300"
                    />
                ))}

                <path
                    d={trendPath}
                    fill="none"
                    className="stroke-coral-500"
                    strokeWidth={2.5}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                />

                {hovered && (
                    <g pointerEvents="none">
                        <line
                            x1={hx}
                            x2={hx}
                            y1={PAD_Y / 2}
                            y2={CHART_H - PAD_Y / 2}
                            className="stroke-neutral-300"
                            strokeWidth={1}
                        />
                        <circle
                            cx={hx}
                            cy={y(hovered.weight)}
                            r={4}
                            className="fill-neutral-500 stroke-white"
                            strokeWidth={2}
                        />
                        <circle
                            cx={hx}
                            cy={y(hovered.trend)}
                            r={5}
                            className="fill-coral-500 stroke-white"
                            strokeWidth={2}
                        />
                    </g>
                )}
            </svg>

            {hovered && (
                <div
                    className="pointer-events-none absolute top-0 z-10 rounded-lg border border-hairline bg-white px-3 py-2 text-[12px] shadow-md"
                    style={
                        // Sit beside the guide line, flipping sides past the middle.
                        hx > CHART_W / 2
                            ? { right: CHART_W - hx + 10 }
                            : { left: hx + 10 }
                    }
                >
                    <p className="font-medium text-neutral-900">{longDate(hovered.date)}</p>
                    <dl className="nums mt-1 grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5">
                        <dt className="text-neutral-500">Scale</dt>
                        <dd className="text-right font-semibold text-neutral-900">
                            {hovered.weight.toFixed(1)} kg
                        </dd>
                        <dt className="text-neutral-500">Trend</dt>
                        <dd className="text-right font-semibold text-coral-600">
                            {hovered.trend.toFixed(1)} kg
                        </dd>
                        {planThen !== null && (
                            <>
                                <dt className="text-neutral-500">Plan</dt>
                                <dd className="text-right text-neutral-700">
                                    {planThen.toFixed(1)} kg
                                </dd>
                            </>
                        )}
                        {hover! > 0 && (
                            <>
                                <dt className="text-neutral-500">vs previous</dt>
                                <dd className="text-right text-neutral-700">
                                    {signed(hovered.trend - points[hover! - 1].trend)} kg
                                </dd>
                            </>
                        )}
                    </dl>
                </div>
            )}

            <div className="flex justify-between px-1 text-[11px] text-neutral-500">
                <span>{longDate(first)}</span>
                <span>{longDate(points[points.length - 1].date)}</span>
            </div>
        </div>
    )
}

// ─── Plan check ─────────────────────────────────────────────────────────────────

const PACE_TONE: Record<PaceVerdict, Tone> = {
    'on-track': 'good',
    'slightly-ahead': 'good',
    ahead: 'good',
    'slightly-behind': 'warn',
    behind: 'bad',
    above: 'warn',
    below: 'warn',
}

const RATE_LABELS: Record<RateStatus, string> = {
    'no-goal': 'No rate set',
    'no-data': 'Needs weigh-ins',
    'on-track': 'On pace',
    slow: 'Slower than plan',
    fast: 'Faster than plan',
    stalled: 'Holding steady',
    'wrong-way': 'Moving away',
}

const TONE_PILL: Record<Tone, string> = {
    good: 'bg-emerald-50 text-emerald-700',
    warn: 'bg-amber-50 text-amber-800',
    bad: 'bg-red-50 text-red-700',
    neutral: 'bg-neutral-100 text-neutral-600',
}

/**
 * Where the running Plan says you should be by now, against where the trend
 * actually is — weight, pace and body fat, each with its own verdict.
 */
function PlanCheck({ pace }: { pace: PlanPace }) {
    const { phase, weight, bodyFat, settled } = pace
    const planRate = weight?.line.ratePerWeek ?? phase.weeklyRate ?? phase.goal?.targetWeeklyRateKg
    const by = phase.goal?.targetDate ?? phase.endDate
    // The pace of the Plan is the pace since it began — not the weeks before it.
    const rate = pace.rateSince
    const status = rateStatus(rate, planRate ?? undefined)

    return (
        <Surface className="flex flex-col gap-3">
            <PanelHeader
                title={phase.name}
                hint={`${longDate(phase.startDate)} – ${longDate(by)}`}
            />
            <ul className="divide-y divide-[#ededed]">
                <PlanRow
                    label="Weight"
                    check={weight}
                    settled={settled}
                    unit="kg"
                    missing="Needs a weigh-in near the Plan’s start, or a start weight on the Plan."
                />
                <li className="flex items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-neutral-900">Pace</p>
                        <p className="nums mt-0.5 text-[13px] text-neutral-500">
                            {planRate == null
                                ? 'The Plan doesn’t set a rate or a target weight.'
                                : rate === null
                                  ? `Needs a week of weigh-ins on the Plan · plan ${signed(planRate, 2)} kg/wk`
                                  : `${signed(rate)} kg/wk since the Plan began · plan ${signed(planRate, 2)} kg/wk`}
                        </p>
                    </div>
                    {planRate != null &&
                        rate !== null &&
                        (settled ? (
                            <Pill tone={STATUS_TONE[status]}>{RATE_LABELS[status]}</Pill>
                        ) : (
                            <Pill tone="neutral">Too early</Pill>
                        ))}
                </li>
                {phase.goal?.targetBodyFatPct !== undefined && (
                    <PlanRow
                        label="Body fat"
                        check={bodyFat}
                        settled={settled}
                        unit="%"
                        missing="Needs a body-fat reading since the Plan began, and one near its start (or a start figure on the Plan)."
                    />
                )}
            </ul>
            {!settled && (
                <p className="text-[13px] text-neutral-500">
                    The first two weeks of a Plan are mostly water, so nothing is judged until{' '}
                    {longDate(pace.settlesOn)}.
                </p>
            )}
        </Surface>
    )
}

function PlanRow({
    label,
    check,
    settled,
    unit,
    missing,
}: {
    label: string
    check: LineCheck | null
    settled: boolean
    unit: 'kg' | '%'
    missing: string
}) {
    const fmt = (n: number) => (unit === 'kg' ? `${n.toFixed(1)} kg` : `${n.toFixed(1)}%`)
    const gap = check ? (unit === 'kg' ? `${Math.abs(check.gap).toFixed(1)} kg` : `${Math.abs(check.gap).toFixed(1)} pts`) : ''
    const side = check && (check.gap < 0 ? 'under' : 'over')

    return (
        <li className="flex items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-neutral-900">{label}</p>
                <p className="nums mt-0.5 text-[13px] text-neutral-500">
                    {check
                        ? `${fmt(check.actual)} on ${longDate(check.date)} · plan ${fmt(check.expected)}${
                              check.verdict === 'on-track' ? '' : ` · ${gap} ${side}`
                          }${check.line.target != null ? ` · aiming for ${fmt(check.line.target)}` : ''}`
                        : missing}
                </p>
            </div>
            {check &&
                (settled ? (
                    <Pill tone={PACE_TONE[check.verdict]}>{PACE_LABELS[check.verdict]}</Pill>
                ) : (
                    <Pill tone="neutral">Too early</Pill>
                ))}
        </li>
    )
}

/** One line of detail kept off the page: tap it for the drawer. */
function DetailRow({ title, meta, onOpen, children }: { title: string; meta: string; onOpen: () => void; children?: ReactNode }) {
    return (
        <AreaRow color="#7E9C8A" onClick={onOpen} className="w-full py-2">
            <RowText title={title} meta={meta} />
            <span className="flex items-center gap-3">
                {children}
                <i className="fa-solid fa-chevron-right text-[11px] text-neutral-500" aria-hidden="true" />
            </span>
        </AreaRow>
    )
}

function Pill({ tone, children }: { tone: Tone; children: string }) {
    return (
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-medium ${TONE_PILL[tone]}`}>
            {children}
        </span>
    )
}

// ─── Verdict ────────────────────────────────────────────────────────────────────

const STATUS_TONE: Record<RateStatus, Tone> = {
    'no-goal': 'neutral',
    'no-data': 'neutral',
    'on-track': 'good',
    slow: 'warn',
    fast: 'warn',
    stalled: 'warn',
    'wrong-way': 'bad',
}

/**
 * A plain-English read on the rate. The point of the whole tab: not "here is a
 * number" but "here is what to do about it".
 */
function RateVerdict({
    status,
    rate,
    intended,
    tooEarly,
}: {
    status: RateStatus
    rate: number | null
    intended?: number
    /** Set while the running Plan is under a fortnight old: the day it can first be judged. */
    tooEarly: string | null
}) {
    if (status === 'no-data') return null

    const actual = rate === null ? '' : `${signed(rate)} kg/wk`
    if (tooEarly) {
        return (
            <VerdictLine tone="neutral">
                {actual} over this window, but your Plan is under two weeks old: that rate is early
                water and the weeks before it. It can be judged from {longDate(tooEarly)}.
            </VerdictLine>
        )
    }
    const goal = intended ? `${signed(intended)} kg/wk` : ''

    const copy: Record<RateStatus, string> = {
        'no-data': '',
        'no-goal': `You're moving ${actual}. Set a target rate to judge whether that's the pace you want.`,
        'on-track': `${actual} against a ${goal} target — this is working. Change nothing.`,
        slow: `${actual} against a ${goal} target. Before cutting calories further, check the intake log is honest — an unlogged snack is the usual culprit.`,
        fast: `${actual} against a ${goal} target. Faster isn't better: past about 1% of bodyweight a week you start paying in muscle. Consider eating a little more.`,
        stalled: `The trend is flat. Give it another week before reacting — but if it holds, the deficit has closed and intake or activity needs to change.`,
        'wrong-way': `You're moving ${actual} while aiming for ${goal}. Two weeks of this means the deficit isn't there, whatever the plan says.`,
    }

    return <VerdictLine tone={STATUS_TONE[status]}>{copy[status]}</VerdictLine>
}

const TONE_DOT: Record<Tone, string> = {
    good: 'bg-emerald-500',
    warn: 'bg-amber-500',
    bad: 'bg-red-500',
    neutral: 'bg-neutral-300',
}

/** The read on the chart: a coloured dot and a sentence, no filled box. */
function VerdictLine({ tone, children }: { tone: Tone; children: ReactNode }) {
    return (
        <p className="flex gap-2.5 text-[13px] leading-relaxed text-neutral-600">
            <span
                className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${TONE_DOT[tone]}`}
                aria-hidden="true"
            />
            <span>{children}</span>
        </p>
    )
}

/** One framing figure under the hero: label, value, a quiet line of context. */

// ─── Change over time ───────────────────────────────────────────────────────────

/**
 * How far the trend has moved over the last week, fortnight, month… and since
 * the very first weigh-in. Trend to trend, so one heavy morning can't fake it.
 */
function ChangePanel({ rows }: { rows: WeightChange[] }) {
    if (!rows.length) return null
    return (
        <Surface className="flex flex-col gap-2">
            <p className="text-[13px] text-neutral-600">
                Trend now against the trend back then — not single scale readings.
            </p>
            <ul className="divide-y divide-[#ededed]">
                {rows.map((r) => (
                    <li key={r.label} className="flex items-center gap-3 py-3">
                        <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-neutral-900">{r.label}</p>
                            <p className="nums mt-0.5 truncate text-[13px] text-neutral-500">
                                from {r.from.trend.toFixed(1)} kg on {longDate(r.from.date)}
                            </p>
                        </div>
                        <div className="shrink-0 text-right">
                            <p
                                className={`nums text-[15px] font-semibold ${
 r.change <= -0.05 ? 'text-emerald-700' : 'text-neutral-900'
 }`}
                            >
                                {changeText(r.change)}
                            </p>
                            <p className="nums mt-0.5 text-[12px] text-neutral-500">
                                {signed(r.percent)}%
                                {r.perWeek !== null && ` · ${signed(r.perWeek, 2)} kg/wk`}
                            </p>
                        </div>
                    </li>
                ))}
            </ul>
        </Surface>
    )
}

/** "Lost 2.4 kg" / "Gained 0.3 kg" / "No change". */
function changeText(kg: number): string {
    if (Math.abs(kg) < 0.05) return 'No change'
    return `${kg < 0 ? 'Lost' : 'Gained'} ${Math.abs(kg).toFixed(1)} kg`
}

// ─── Weigh-ins ──────────────────────────────────────────────────────────────────

/**
 * Every weigh-in as one record in the shared library: the reading, the trend
 * that day and the photos in it. Deleting weigh-ins deletes their photos.
 */
function WeighInLibrary({
    logs,
    points,
    photosByDate,
    looseDates,
    action,
    onOpen,
    onLogOn,
    onDelete,
}: {
    logs: WeightLog[]
    points: TrendPoint[]
    photosByDate: Map<string, ProgressPhoto[]>
    /** Days with progress photos but no weigh-in, newest first. */
    looseDates: string[]
    action: ReactNode
    onOpen: (log: WeightLog) => void
    /** Start a weigh-in on a day that already has photos. */
    onLogOn: (date: string) => void
    onDelete: (ids: string[]) => Promise<void>
}) {
    const trendByDate = useMemo(() => new Map(points.map((p) => [p.date, p.trend])), [points])
    const listed = useMemo(
        () => [...logs].reverse().map((l) => ({ ...l, name: shortDate(l.date) })),
        [logs]
    )

    return (
        <section aria-labelledby="body-weigh-ins" className="flex flex-col gap-3.5">
            <SectionTitle id="body-weigh-ins">Weigh-ins</SectionTitle>
            {looseDates.length > 0 && (
                <div className="flex flex-col gap-2 bg-[#f4f4f4] px-5 py-4">
                    <p className="text-[13px] text-neutral-600">
                        {looseDates.length === 1 ? 'One day has' : `${looseDates.length} days have`}{' '}
                        photos but no weigh-in. Log one for the day and the photos go in it.
                    </p>
                    <div className="flex flex-wrap gap-2">
                        {looseDates.map((d) => (
                            <BarButton key={d} onClick={() => onLogOn(d)}>
                                {`${shortDate(d)} · ${photosByDate.get(d)!.length} ${
                                    photosByDate.get(d)!.length === 1 ? 'photo' : 'photos'
                                }`}
                            </BarButton>
                        ))}
                    </div>
                </div>
            )}
            <Library
                id="weighIns"
                noun="weigh-in"
                items={listed}
                pageSize={8}
                dateOf={(l) => l.date}
                nameHead="Day"
                searchText={(l) => `${l.name} ${l.notes ?? ''}`}
                color={() => '#7E9C8A'}
                meta={(l) => {
                    // A count only: the photos themselves show inside the weigh-in.
                    const n = photosByDate.get(l.date)?.length ?? 0
                    return [n ? `${n} ${n === 1 ? 'photo' : 'photos'}` : null, l.notes?.trim()]
                        .filter(Boolean)
                        .join(' · ')
                }}
                action={action}
                columns={[
                    { head: 'Weight', width: '84px', align: 'right', phone: true, render: (l) => `${l.weight.toFixed(1)} kg` },
                    { head: 'Trend', width: '76px', align: 'right', render: (l) => trendByDate.get(l.date)?.toFixed(1) ?? '–' },
                    { head: 'Waist', width: '70px', align: 'right', render: (l) => (l.waist ? `${l.waist} cm` : '–') },
                    { head: 'Body fat', width: '76px', align: 'right', render: (l) => (l.bodyFat ? `${l.bodyFat.toFixed(1)}%` : '–') },
                ]}
                onOpen={onOpen}
                openLabel="Open"
                onDelete={onDelete}
                deleteNote="Their photos are deleted with them. The trend and pace are worked out again without them. This can’t be undone."
                empty={{
                    title: 'No weigh-ins yet',
                    body: 'Weigh first thing, before eating, and add front, side and back photos when you want them. One reading tells you nothing; two weeks of them tell you everything.',
                    actions: action,
                }}
            />
        </section>
    )
}

// ─── Targets ────────────────────────────────────────────────────────────────────

/**
 * Target weight, body fat and intended weekly rate. The rate is entered as a
 * positive number of kg per week alongside a direction, because "-0.5" is an
 * awkward thing to type; it's stored signed.
 */
function GoalsModal({
    open,
    initial,
    onClose,
    onSave,
}: {
    open: boolean
    initial?: BodyGoals
    onClose: () => void
    onSave: (next: BodyGoals) => Promise<void>
}) {
    const toast = useToast()
    // Seeded from settings on mount; the caller keys this component on `open` so
    // a cancelled edit is discarded by remounting rather than by an effect.
    const [target, setTarget] = useState(initial?.targetWeight ? String(initial.targetWeight) : '')
    const [rate, setRate] = useState(
        initial?.weeklyRate ? String(Math.abs(initial.weeklyRate)) : ''
    )
    const [losing, setLosing] = useState((initial?.weeklyRate ?? -0.5) < 0)
    const [fat, setFat] = useState(initial?.targetBodyFat ? String(initial.targetBodyFat) : '')
    const [saving, setSaving] = useState(false)

    async function submit() {
        const t = target.trim() ? Number(target) : undefined
        const r = rate.trim() ? Number(rate) : undefined
        if (t !== undefined && (!Number.isFinite(t) || t <= 0)) {
            toast.error('Target weight must be a positive number')
            return
        }
        if (r !== undefined && (!Number.isFinite(r) || r <= 0)) {
            toast.error('Weekly rate must be a positive number')
            return
        }
        const f = fat.trim() ? Number(fat) : undefined
        if (f !== undefined && (!Number.isFinite(f) || f <= 0 || f > 100)) {
            toast.error('Target body fat must be a percentage between 0 and 100')
            return
        }
        setSaving(true)
        try {
            await onSave({
                targetWeight: t,
                weeklyRate: r === undefined ? undefined : losing ? -r : r,
                targetBodyFat: f,
            })
        } catch {
            toast.error('Could not save your targets')
        } finally {
            setSaving(false)
        }
    }

    return (
        <Drawer
            size="2xl"
            open={open}
            onClose={onClose}
            title="Body targets"
            footer={
                <div className="flex w-full flex-wrap items-center justify-end gap-3">
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button icon="fa-solid fa-check" onClick={submit} disabled={saving}>
                        {saving ? 'Saving…' : 'Save'}
                    </Button>
                </div>
            }
        >
            <div className="flex flex-col gap-5">
                <p className="text-sm leading-relaxed text-neutral-500">
                    The Body tab judges your trend against these: how far there is to go, whether
                    the pace is right, and when you&rsquo;ll get there.
                </p>
                <Input
                    label="Target weight (kg)"
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    placeholder="e.g. 78"
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                />
                <Input
                    label="Target body fat (%)"
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    inputMode="decimal"
                    placeholder="e.g. 15"
                    value={fat}
                    onChange={(e) => setFat(e.target.value)}
                    hint="Judged on the trend, not one reading — measure the same way each time."
                />
                <div className="flex flex-col gap-1.5">
                    <span className="text-[13px] font-medium text-neutral-700">Direction</span>
                    <div
                        role="group"
                        aria-label="Direction"
                        className="grid grid-cols-2 gap-1 rounded-xl bg-neutral-100 p-1"
                    >
                        {[
                            { label: 'Losing', value: true, icon: 'fa-solid fa-arrow-trend-down' },
                            { label: 'Gaining', value: false, icon: 'fa-solid fa-arrow-trend-up' },
                        ].map((opt) => (
                            <button
                                key={opt.label}
                                type="button"
                                aria-pressed={losing === opt.value}
                                onClick={() => setLosing(opt.value)}
                                className={`inline-flex h-9 items-center justify-center gap-2 rounded-[9px] text-[13px] font-medium transition-colors ${
                                    losing === opt.value
                                        ? 'bg-white text-neutral-900 shadow-sm ring-1 ring-neutral-900/[0.04]'
                                        : 'text-neutral-600 hover:text-neutral-900'
                                }`}
                            >
                                <i className={`${opt.icon} text-[11px]`} aria-hidden="true" />
                                {opt.label}
                            </button>
                        ))}
                    </div>
                </div>
                <Input
                    label="Rate (kg per week)"
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    placeholder="e.g. 0.5"
                    value={rate}
                    onChange={(e) => setRate(e.target.value)}
                    hint="0.5–1% of bodyweight a week is the usual sustainable range for a cut."
                />
            </div>
        </Drawer>
    )
}

// ─── Bits ───────────────────────────────────────────────────────────────────────

type Tone = 'neutral' | 'good' | 'warn' | 'bad'

/** "-0.4" / "+0.4" — the sign carries the meaning, so it's always shown. */
function signed(n: number, dp = 1): string {
    return `${n > 0 ? '+' : ''}${n.toFixed(dp)}`
}

/** "Mon 4 Aug" — the year only when it isn't this one. */
function shortDate(date: string): string {
    const { year, month, day } = parseDateKey(date)
    const dow = new Date(year, month, day).toLocaleDateString('en-GB', { weekday: 'short' })
    const sameYear = year === parseDateKey(todayKey()).year
    return `${dow} ${day} ${MONTHS[month].slice(0, 3)}${sameYear ? '' : ` ${year}`}`
}

/** "4 Aug 2026" */
function longDate(date: string): string {
    const { year, month, day } = parseDateKey(date)
    return `${day} ${MONTHS[month].slice(0, 3)} ${year}`
}

/**
 * The line under the body-fat tile. The tile shows the smoothed trend, so the
 * last raw reading goes here — and the gap to the target when one is set, in
 * percentage points, since "% to go" would read as a percentage of a percentage.
 */
function bodyFatSub(latest: BodyFatPoint | null, target?: number): string {
    // The tile only shows when there's a reading or a target, so no reading here
    // always means a target is set and waiting for one.
    if (!latest) return `Target ${target}% · add a reading to a weigh-in`
    const reading = `Last reading ${latest.bodyFat.toFixed(1)}%`
    if (target == null) return reading
    const gap = latest.trend - target
    if (Math.abs(gap) < 0.05) return `At your ${target}% target`
    return `${Math.abs(gap).toFixed(1)} points ${gap > 0 ? 'to go' : 'past'} · target ${target}%`
}

/** Why there's no projection, phrased for the reason. */

/**
 * Every circumference with a reading: the latest, when it was taken, and the
 * change since the first one. Measured on a weigh-in, so Add opens that.
 */
function MeasurementsPanel({ logs, onAdd }: { logs: WeightLog[]; onAdd: () => void }) {
    const rows = MEASUREMENT_FIELDS.map((f) => ({ f, r: readingsOf(logs, f) })).filter((x) => x.r.length > 0)
    return (
        <Surface className="flex flex-col gap-3">
            <PanelHeader
                title={rows.length ? 'Tape measurements' : 'None yet'}
                hint={rows.length ? 'Latest reading against the first one.' : 'Add a tape measurement with your next weigh-in.'}
                aside={
                    <button type="button" onClick={onAdd} className="label-caps h-11 text-[11px]">
                        Add ›
                    </button>
                }
            />
            {rows.length > 0 && (
                <div className="flex flex-col gap-1">
                    <div aria-hidden="true" className="label-caps grid grid-cols-[minmax(0,1fr)_90px_80px] gap-3 px-3.5 text-[11px] text-neutral-600">
                        <span>Site</span>
                        <span className="text-right">{shortDate(rows.map((x) => x.r[x.r.length - 1].date).sort().pop()!)}</span>
                        <span className="text-right">Change</span>
                    </div>
                    {rows.map(({ f, r }) => {
                        const last = r[r.length - 1]
                        const d = last.cm - r[0].cm
                        return (
                            <div key={f} className="grid min-h-12 grid-cols-[minmax(0,1fr)_90px_80px] items-center gap-3 bg-white px-3.5">
                                <span className="truncate font-medium">{MEASUREMENT_LABELS[f]}</span>
                                <span className="text-right tabular-nums">{last.cm} cm</span>
                                <span className="text-right tabular-nums text-neutral-600">
                                    {r.length < 2 ? '–' : `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(Math.round(d * 10) / 10)} cm`}
                                </span>
                            </div>
                        )
                    })}
                </div>
            )}
        </Surface>
    )
}
