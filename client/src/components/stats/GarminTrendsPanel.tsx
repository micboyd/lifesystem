import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import EmptyState from '../EmptyState'
import PillToggle from '../PillToggle'
import Spinner from '../Spinner'
import TrendChart from './TrendChart'
import { longDate, shortDate } from './format'
import { PanelHeader, Surface } from './ui'
import type { useGarminHistory } from './useGarminHistory'
import { todayKey } from '../../lib/calendar'
import {
    addDaysIso,
    bucketAverages,
    bucketFor,
    edgeDaysFor,
    metricDays,
    summarise,
    type TrendMetric,
    type WatchDay,
} from '../../lib/garminTrends'
import { trendRoundUp, type RoundUp, type RoundUpMeasure } from '../../lib/trendRoundUp'

const RANGES = [
    { label: '1 year', days: 365, period: 'over the last year' },
    { label: '6 months', days: 182, period: 'over the last 6 months' },
    { label: '4 weeks', days: 28, period: 'over the last 4 weeks' },
] as const
type Range = (typeof RANGES)[number]
/** Data starting this many days into the range is described by its own start date instead. */
const LATE_START_DAYS = 14

const whole = (v: number) => Math.round(v).toLocaleString('en-GB')
/** Hours as "7h 12m". */
const hoursMins = (h: number) => {
    const mins = Math.round(h * 60)
    return mins % 60 === 0 ? `${mins / 60}h` : `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`
}

interface Measure extends Omit<RoundUpMeasure, 'say' | 'bare'> {
    /** The value as the round-up says it, when `format` alone doesn't read as a daily figure. */
    say?: (v: number) => string
    key: string
    title: string
    metric: TrendMetric
    /** Stored value → the value charted (sleep is stored in minutes, read in hours). */
    scale?: number
    format: (v: number) => string
    formatTick?: (v: number) => string
    /** How a change across the range reads: "+1,240 steps". */
    formatChange: (v: number) => string
    minSpan: number
}

/** A change with its sign, unless it rounds to nothing. */
const signed = (v: number, text: string) => (/^0\b/.test(text) ? text : `${v > 0 ? '+' : '−'}${text}`)

const MEASURES: Record<string, Measure> = {
    kcal: {
        key: 'kcal',
        better: 'up',
        steady: 75,
        say: (v) => `${whole(v)} kcal a day`,
        title: 'Calories burned',
        metric: 'kcal',
        format: (v) => `${whole(v)} kcal`,
        formatTick: whole,
        formatChange: (v) => signed(v, `${whole(Math.abs(v))} kcal`),
        minSpan: 300,
    },
    activeKcal: {
        key: 'activeKcal',
        better: 'up',
        steady: 75,
        say: (v) => `${whole(v)} kcal a day`,
        title: 'Calories burned',
        metric: 'activeKcal',
        format: (v) => `${whole(v)} kcal`,
        formatTick: whole,
        formatChange: (v) => signed(v, `${whole(Math.abs(v))} kcal`),
        minSpan: 300,
    },
    steps: {
        key: 'steps',
        better: 'up',
        steady: 500,
        say: (v) => `${whole(v)} steps a day`,
        title: 'Steps',
        metric: 'steps',
        format: (v) => `${whole(v)} steps`,
        formatTick: whole,
        formatChange: (v) => signed(v, `${whole(Math.abs(v))} steps`),
        minSpan: 2000,
    },
    sleep: {
        key: 'sleep',
        better: 'up',
        steady: 1 / 6,
        say: (v) => `${hoursMins(v)} a night`,
        title: 'Sleep',
        metric: 'sleepMin',
        scale: 1 / 60,
        format: hoursMins,
        formatChange: (v) => signed(v, `${Math.round(Math.abs(v) * 60)} min`),
        minSpan: 1.5,
    },
    sleepScore: {
        key: 'sleepScore',
        better: 'up',
        steady: 2,
        title: 'Sleep score',
        metric: 'sleepScore',
        format: whole,
        formatChange: (v) => signed(v, whole(Math.abs(v))),
        minSpan: 15,
    },
    restingHr: {
        key: 'restingHr',
        better: 'down',
        steady: 1.5,
        title: 'Resting heart rate',
        metric: 'restingHr',
        format: (v) => `${whole(v)} bpm`,
        formatTick: whole,
        formatChange: (v) => signed(v, `${whole(Math.abs(v))} bpm`),
        minSpan: 8,
    },
}

/**
 * Trends from the watch: calories burned, steps, sleep and resting heart rate
 * over the last year, 6 months or 4 weeks, each as one line with a one-sentence
 * round-up of the chosen range. Read-only; the Coach page owns the history fetch.
 */
export default function GarminTrendsPanel({ history }: { history: ReturnType<typeof useGarminHistory> }) {
    const today = todayKey()
    const { days, sync, status, failed, startError, restart } = history
    const [rangeDays, setRangeDays] = useState<Range['days']>(365)
    const [calories, setCalories] = useState<'kcal' | 'activeKcal'>('kcal')

    const earliest = days?.[0]?.date ?? null
    const from = addDaysIso(today, -(rangeDays - 1))
    const range = RANGES.find((r) => r.days === rangeDays) ?? RANGES[0]

    if (days === null) {
        if (failed)
            return (
                <EmptyState
                    icon="fa-solid fa-triangle-exclamation"
                    title="Couldn’t load your watch history"
                    description="The stored days didn’t come back. Reload the page to try again."
                />
            )
        return (
            <div className="grid place-items-center py-16">
                <Spinner />
            </div>
        )
    }

    if (days.length === 0 && status !== null && status !== 'connected') {
        return (
            <EmptyState
                icon="fa-solid fa-stopwatch"
                title={status === 'expired' ? 'Reconnect Garmin to see your trends' : 'Connect Garmin to see your trends'}
                description="Once it’s connected, this reads back everything your watch has recorded — calories burned, steps, sleep and resting heart rate — and draws the long view."
                action={
                    <Link to="/profile#garmin" className="text-sm font-medium text-neutral-900 underline underline-offset-4">
                        {status === 'expired' ? 'Reconnect Garmin' : 'Connect Garmin'}
                    </Link>
                }
            />
        )
    }

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <SyncLine
                    earliest={earliest}
                    yearStart={addDaysIso(today, -364)}
                    sync={sync}
                    status={status}
                    startError={startError}
                    onRestart={restart}
                />
                <PillToggle
                    label="Time range"
                    options={RANGES.map((r) => ({ value: r.days, label: r.label }))}
                    value={rangeDays}
                    onChange={setRangeDays}
                />
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <TrendCard
                    measure={MEASURES[calories]}
                    days={days}
                    from={from}
                    today={today}
                    range={range}
                    aside={
                        <PillToggle
                            label="Which calories"
                            options={[
                                { value: 'kcal', label: 'Total' },
                                { value: 'activeKcal', label: 'Active' },
                            ]}
                            value={calories}
                            onChange={setCalories}
                        />
                    }
                />
                <TrendCard measure={MEASURES.steps} days={days} from={from} today={today} range={range} />
                <TrendCard measure={MEASURES.sleep} days={days} from={from} today={today} range={range} />
                <TrendCard measure={MEASURES.sleepScore} days={days} from={from} today={today} range={range} />
                <TrendCard measure={MEASURES.restingHr} days={days} from={from} today={today} range={range} />
            </div>
        </div>
    )
}

/** Where the history stands while there's less than a year of it, and anything that went wrong reading it. */
function SyncLine({
    earliest,
    yearStart,
    sync,
    status,
    startError,
    onRestart,
}: {
    earliest: string | null
    /** First day of the longest range on offer; older history isn't mentioned. */
    yearStart: string
    sync: ReturnType<typeof useGarminHistory>['sync']
    status: ReturnType<typeof useGarminHistory>['status']
    startError: string | null
    onRestart: () => void
}) {
    const reconnect = status === 'expired' || sync?.error?.code === 'session_expired'
    const problem = startError ?? sync?.error?.message ?? null
    let text: string | null
    if (earliest && earliest <= yearStart) text = null
    else if (sync?.running)
        text = sync.from
            ? `Reading your Garmin history — back to ${longDate(sync.from)} so far`
            : 'Reading your Garmin history…'
    else if (!earliest) text = 'No watch data yet.'
    else if (sync?.complete) text = `Everything Garmin has, from ${longDate(earliest)}.`
    else text = `Back to ${longDate(earliest)} so far.`

    return (
        <div className="flex min-w-0 flex-col gap-1 text-[13px] text-neutral-500">
            {text && (
                <p className="flex items-center gap-2">
                    {sync?.running && <Spinner size="sm" />}
                    <span>{text}</span>
                </p>
            )}
            {!sync?.running && problem && (
                <p className="text-neutral-700">
                    {problem}{' '}
                    {reconnect ? (
                        <Link to="/profile#garmin" className="font-medium text-neutral-900 underline underline-offset-4">
                            Reconnect Garmin
                        </Link>
                    ) : (
                        'It carries on from here next time you open this.'
                    )}
                </p>
            )}
            {!sync?.running && !problem && !!sync?.failed.length && (
                <p className="text-neutral-700">
                    Garmin didn’t answer for {sync.failed.map(measureName).join(', ')} on part of that.{' '}
                    <button
                        type="button"
                        onClick={onRestart}
                        className="font-medium text-neutral-900 underline underline-offset-4"
                    >
                        Read it all again
                    </button>
                </p>
            )}
        </div>
    )
}

function measureName(m: string): string {
    const names: Record<string, string> = {
        restingHr: 'resting heart rate',
        hrv: 'HRV',
        bodyBattery: 'Body Battery',
        intensity: 'intensity minutes',
        load: 'training load',
        hill: 'hill score',
        vo2max: 'VO2 max',
    }
    return names[m] ?? m
}

function TrendCard({
    measure,
    days,
    from,
    today,
    range,
    aside,
}: {
    measure: Measure
    days: WatchDay[]
    from: string
    today: string
    range: Range
    aside?: ReactNode
}) {
    const { points, bucket, edgeDays, summary } = useMemo(() => {
        const k = measure.scale ?? 1
        const values = metricDays(days, measure.metric, from, today, today).map((v) => ({
            date: v.date,
            value: v.value * k,
        }))
        const b = bucketFor(from, today)
        const edge = edgeDaysFor(from, today)
        return { points: bucketAverages(values, b), bucket: b, edgeDays: edge, summary: summarise(values, today, edge) }
    }, [days, measure, from, today])

    const lateStart =
        summary.firstDate && summary.firstDate > addDaysIso(from, LATE_START_DAYS) ? summary.firstDate : null
    const period = lateStart ? `since ${longDate(lateStart)}` : range.period
    const roundUp = trendRoundUp(summary, { ...measure, say: measure.say ?? measure.format, bare: measure.formatTick ?? measure.format }, period)
    const edgeLabel = edgeDays === 7 ? 'week' : '4 weeks'

    return (
        <Surface className="flex flex-col gap-4">
            <PanelHeader
                title={measure.title}
                hint={`${bucket === 'day' ? 'Day by day' : 'A day, averaged by week'} · ${range.label}`}
                aside={aside}
            />
            {roundUp && <RoundUpLine roundUp={roundUp} />}
            <dl className="grid grid-cols-3 gap-3">
                <Figure label="Average" value={summary.average !== null ? measure.format(summary.average) : '—'} />
                <Figure label={`Last ${edgeLabel}`} value={summary.recent !== null ? measure.format(summary.recent) : '—'} />
                <Figure
                    label={lateStart ? `Since ${shortDate(lateStart)}` : `Over ${range.label}`}
                    value={summary.change !== null ? measure.formatChange(summary.change) : '—'}
                    title={
                        summary.start !== null && summary.firstDate
                            ? `First ${edgeLabel} from ${longDate(summary.firstDate)}: ${measure.format(summary.start)}`
                            : undefined
                    }
                />
            </dl>
            <TrendChart
                points={points}
                bucket={bucket}
                from={from}
                to={today}
                label={measure.title}
                format={measure.format}
                formatTick={measure.formatTick}
                minSpan={measure.minSpan}
            />
        </Surface>
    )
}

/** Clear traffic-light colours: the app's own yellow is a brown, too close to its red to tell apart this small. */
const VERDICT_ICON: Record<Exclude<RoundUp['verdict'], 'unknown'>, string> = {
    better: 'bg-[#2e8b57] text-white',
    worse: 'bg-[#c0392b] text-white',
    steady: 'bg-[#f2c230] text-neutral-900',
}

/** The one-line round-up, with an icon for how it's going: an arrow for the direction, a bar for steady. */
function RoundUpLine({ roundUp: { text, verdict, way } }: { roundUp: RoundUp }) {
    return (
        <p className="flex items-start gap-2 text-sm text-neutral-900">
            {verdict !== 'unknown' && (
                <span
                    className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] ${VERDICT_ICON[verdict]}`}
                    aria-hidden="true"
                >
                    <i className={`fa-solid ${way ? `fa-arrow-${way}` : 'fa-minus'}`} />
                </span>
            )}
            <span>
                {verdict === 'worse' && <span className="sr-only">Getting worse: </span>}
                {text}
            </span>
        </p>
    )
}

function Figure({ label, value, title }: { label: string; value: string; title?: string }) {
    return (
        <div className="min-w-0" title={title}>
            <dt className="truncate text-[13px] text-neutral-500">{label}</dt>
            <dd className="nums truncate text-[15px] font-semibold sm:text-[17px] tracking-tight text-neutral-900">{value}</dd>
        </div>
    )
}
