import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FIELD_BASE, FIELD_IDLE } from '../fieldStyles'
import { Link } from 'react-router-dom'
import Drawer from '../Drawer'
import EmptyState from '../EmptyState'
import Spinner from '../Spinner'
import {
    BarButton,
    CAPS,
    PageHero,
    Segmented,
    SectionTitle,
    Tag,
    TextTabs,
    TickBox,
} from '../Blok'
import CoachReportPanel from './CoachReportPanel'
import { TIER_STYLE } from './tierStyle'
import GarminTrendsPanel from '../stats/GarminTrendsPanel'
import TrendChart from '../stats/TrendChart'
import { useGarminHistory } from '../stats/useGarminHistory'
import { listSessions } from '../../services/conditioning'
import { listWorkouts } from '../../services/workouts'
import { listPlanEntries } from '../../services/fitnessPlan'
import { addDaysIso } from '../../lib/garminTrends'
import { progressTrend, type ProgressTrend } from '../../lib/progressTrend'
import { dailyBenefits } from '../../lib/dailyBenefits'
import { fiveKGuidance, type GuideItem as TargetItem } from '../../lib/fiveKGuidance'
import FiveKDrawer from './FiveKDrawer'
import { suggestWeek, type WeekSlot } from '../../lib/weeklyWorkouts'
import { guideWeek, summarise, type GuideChange, type GuideDay, type GuideItem, type GuideSummary } from '../../lib/guideWeek'
import type {
    BodyGoals,
    ConditioningSession,
    FitnessPlanEntry,
    WeightLog,
    Workout,
} from '../../types'
import { listWeightLogs } from '../../services/weightLogs'
import { updateSettings } from '../../services/users'
import { useAuth } from '../../context/AuthContext'
import { todayKey } from '../../lib/calendar'
import {
    TIERS,
    buildCoachReport,
    buildOverallReport,
    eta,
    shortDate,
    type Area,
    type DailyTask,
    type Tier,
    type TodayPlan,
} from '../../lib/fitnessCoach'
import {
    garminError,
    getCoachSnapshot,
    refreshCoachSnapshot,
    type StoredCoachSnapshot,
} from '../../services/garmin'

/** A stored snapshot older than this is read again from Garmin when the page opens. */
const STALE_MS = 30 * 60 * 1000
/** Parts every snapshot should have; one missing means it predates them. */
const NEEDED_PARTS = ['body'] as const

const styleOf = (a: Area) => TIER_STYLE[a.tier ?? 'none']

/** One job per screen: what to do today, this week, how each area stands, the long view. */
const COACH_TABS = ['Today', 'Week', 'Progress', 'History'] as const
type CoachTab = (typeof COACH_TABS)[number]
/** Remembered for the visit, so coming back from the planner lands on the same tab. */
const TAB_KEY = 'coach-tab'

type Filter = 'All' | Tier
/** Worst first, so the list reads as a to-do. */
const ORDER: (Tier | 'none')[] = ['Poor', 'Fair', 'Good', 'Excellent', 'none']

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

const ADJUST_KEY = 'coach-week-adjust'

/** "Too easy" / "too hard" per kind of session, kept on this device so later weeks remember. */
function useWeekAdjust() {
    const [adjust, setAdjust] = useState<Record<string, number>>(() => {
        try {
            return JSON.parse(localStorage.getItem(ADJUST_KEY) ?? '{}') as Record<string, number>
        } catch {
            return {}
        }
    })
    const save = (next: Record<string, number>) => {
        setAdjust(next)
        try {
            localStorage.setItem(ADJUST_KEY, JSON.stringify(next))
        } catch {
            // Private mode: the swap still works until a reload.
        }
    }
    const nudge = (key: string, by: number) => save({ ...adjust, [key]: (adjust[key] ?? 0) + by })
    const reset = (key: string) => {
        const next = { ...adjust }
        delete next[key]
        save(next)
    }
    return { adjust, nudge, reset }
}

/** Ticks on today's to-do list, kept on this device for the day. */
function useTicks(today: string) {
    const key = `coach-ticks-${today}`
    const [ticks, setTicks] = useState<string[]>(() => {
        try {
            return JSON.parse(localStorage.getItem(key) ?? '[]') as string[]
        } catch {
            return []
        }
    })
    const toggle = (id: string) =>
        setTicks((prev) => {
            const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
            try {
                localStorage.setItem(key, JSON.stringify(next))
            } catch {
                // Private mode: ticks just won't survive a reload.
            }
            return next
        })
    return { ticks, toggle }
}

/**
 * Coach: what your Garmin watch knows, in plain words. What to do today, a
 * short to-do list, the three things to focus on, and every area rated Poor to
 * Excellent with how long each level takes. Advice only: nothing here changes
 * the planner. All the judging is in lib/fitnessCoach.
 */
export default function FitnessCoach({
    onExport,
    onOpenPlanner,
}: {
    onExport?: () => void
    onOpenPlanner?: () => void
}) {
    const today = todayKey()
    const { user } = useAuth()
    const history = useGarminHistory(today)
    const connected = history.status === 'connected'
    const snap = useCoachSnapshot(today, connected)
    const { ticks, toggle } = useTicks(today)
    const [open, setOpen] = useState<Area | null>(null)
    const [filter, setFilter] = useState<Filter>('All')
    const [tab, setTab] = useState<CoachTab>(() => {
        const saved = sessionStorage.getItem(TAB_KEY)
        return COACH_TABS.includes(saved as CoachTab) ? (saved as CoachTab) : 'Today'
    })
    const pickTab = (t: CoachTab) => {
        setTab(t)
        sessionStorage.setItem(TAB_KEY, t)
    }
    /** The report sits at the top of Progress: go there and bring it into view. */
    const openReport = () => {
        pickTab('Progress')
        requestAnimationFrame(() =>
            document.getElementById('coach-report')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        )
    }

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
    const overall = useMemo(() => (report ? buildOverallReport(report) : null), [report])
    const trend = useMemo(
        () => (history.days ? progressTrend(history.days, today) : null),
        [history.days, today]
    )
    const benefits = useMemo(
        () => (history.days ? dailyBenefits(history.days, today) : []),
        [history.days, today]
    )
    const [moreOpen, setMoreOpen] = useState(false)
    const { adjust, nudge, reset } = useWeekAdjust()
    const week = useMemo(() => {
        if (!report || !libraries) return null
        const z3 = snap.stored?.snapshot.zones?.zone3Floor
        return suggestWeek({
            report,
            ...libraries,
            activities: snap.stored?.snapshot.activities ?? [],
            today,
            easyMax: z3 ? z3 - 1 : undefined,
            adjust,
        })
    }, [report, libraries, snap.stored, today, adjust])
    const guide = useMemo(
        () => (week && report ? guideWeek(week, report, today) : null),
        [week, report, today]
    )
    // Library ideas the guide didn't put on a day: listed under the week so none go missing.
    const unplaced = useMemo(() => {
        if (!week || !guide) return []
        const placed = new Set(guide.flatMap((d) => d.items.map((x) => x.key.replace(/-moved$/, ''))))
        return week.slots.filter((sl) => !placed.has(sl.key))
    }, [week, guide])
    // The 5K running targets (the same as See more's checklist), checked against the planner.
    const targets = useMemo(
        () =>
            history.days
                ? fiveKGuidance(
                      history.days,
                      snap.stored?.snapshot.activities ?? [],
                      today,
                      0.1,
                      libraries?.entries ?? []
                  ).filter((i) => i.plan)
                : [],
        [history.days, snap.stored, today, libraries?.entries]
    )

    const notConnected = history.status !== null && history.status !== 'connected'
    const updated = snap.stored ? updatedText(snap.stored.fetchedAt) : null

    const hero = (
        <PageHero
            eyebrow={
                snap.refreshing
                    ? 'Getting your latest Garmin data…'
                    : updated
                      ? `From your Garmin · ${updated}`
                      : 'From your Garmin'
            }
            title="Coach"
            phone
            actions={
                <>
                    <BarButton solid onClick={openReport} disabled={!overall}>
                        Report
                    </BarButton>
                    {connected && (
                        <BarButton onClick={() => void snap.refresh()} disabled={snap.refreshing}>
                            {snap.refreshing ? 'Updating…' : 'Update'}
                        </BarButton>
                    )}
                    {onExport && <BarButton onClick={onExport}>Export</BarButton>}
                </>
            }
        />
    )

    if (notConnected && !snap.stored && !history.days?.length)
        return (
            <div>
                {hero}
                <EmptyState
                    className="mt-10"
                    icon="fa-solid fa-stopwatch"
                    title={
                        history.status === 'expired'
                            ? 'Reconnect your Garmin'
                            : 'Connect your Garmin'
                    }
                    description="Coach reads your watch and tells you, in plain words, what to do to get fitter."
                    action={
                        <Link
                            to="/profile#garmin"
                            className="text-sm font-medium text-neutral-900 underline underline-offset-4"
                        >
                            {history.status === 'expired' ? 'Reconnect Garmin' : 'Connect Garmin'}
                        </Link>
                    }
                />
            </div>
        )

    if (!report || !snap.loaded)
        return (
            <div>
                {hero}
                <div className="grid place-items-center py-24">
                    <Spinner />
                </div>
            </div>
        )

    return (
        <div>
            {hero}
            <StatusLine
                refreshing={snap.refreshing}
                error={snap.error}
                syncing={!!history.sync?.running}
            />

            {trend && <TrendBlock trend={trend} onMore={() => setMoreOpen(true)} />}
            {history.days && (
                <FiveKDrawer
                    open={moreOpen}
                    onClose={() => setMoreOpen(false)}
                    days={history.days}
                    today={today}
                    benefits={benefits}
                    activities={snap.stored?.snapshot.activities ?? []}
                    entries={libraries?.entries ?? []}
                    onOpenPlanner={onOpenPlanner}
                    onSeeWeek={() => pickTab('Week')}
                />
            )}

            <div className="mt-5 sm:mt-6">
                <TextTabs<CoachTab>
                    label="Coach"
                    value={tab}
                    onChange={pickTab}
                    options={COACH_TABS.map((t) => ({ value: t, label: t }))}
                />
            </div>

            <div className="mt-6 flex flex-col gap-12 sm:mt-8 sm:gap-14">
                {tab === 'Today' && (
                    <>
                        {/* Today: the call, then the to-do list that carries it out */}
                        <TodayCard
                            plan={report.today}
                            tasks={report.tasks}
                            ticks={ticks}
                            onToggle={toggle}
                        />

                    </>
                )}
                {tab === 'Week' && (
                    <>
                        {/* Your week: targets, then each day with its session, why, and too hard / too easy */}
                        {guide && week && (
                            <section aria-labelledby="coach-week">
                                <div className="flex flex-wrap items-end justify-between gap-4">
                                    <div>
                                        <SectionTitle id="coach-week">Your week</SectionTitle>
                                        <p className="mt-2 max-w-[70ch] text-[14px] text-neutral-600">
                                            What to do each day for the next 7 days. {week.note}
                                        </p>
                                    </div>
                                    {onOpenPlanner && (
                                        <BarButton line arrow onClick={onOpenPlanner}>
                                            Open planner
                                        </BarButton>
                                    )}
                                </div>
                                {targets.length > 0 && <WeekTargets items={targets} />}
                                <GuideSummaryBar summary={summarise(guide)} />
                                <ol className="mt-4 flex flex-col border-t border-hairline">
                                    {guide.map((d) => (
                                        <GuideRow
                                            key={d.date}
                                            day={d}
                                            slots={week.slots}
                                            onEasier={(k) => nudge(k, -1)}
                                            onHarder={(k) => nudge(k, 1)}
                                            onUndo={reset}
                                        />
                                    ))}
                                </ol>
                                {unplaced.length > 0 && (
                                    <div className="mt-6">
                                        <p className={`${CAPS} mb-3 text-neutral-600`}>Also worth doing</p>
                                        <ul className="flex flex-col gap-2">
                                            {unplaced.map((slot) => (
                                                <WeekRow
                                                    key={slot.key}
                                                    slot={slot}
                                                    onEasier={() => nudge(slot.key, -1)}
                                                    onHarder={() => nudge(slot.key, 1)}
                                                    onUndo={() => reset(slot.key)}
                                                />
                                            ))}
                                        </ul>
                                    </div>
                                )}
                                <p className="mt-3 text-[12px] text-neutral-500">
                                    A guide, with sessions from your own library. Nothing is added to your planner.
                                </p>
                            </section>
                        )}
                    </>
                )}
                {tab === 'Progress' && (
                    <>
                        {overall && <CoachReportPanel report={overall} />}

                        {/* Start here: the three areas with the most to gain */}
                        {report.priorities.length > 0 && (
                            <section aria-labelledby="coach-focus">
                                <SectionTitle id="coach-focus">Start here</SectionTitle>
                                <p className="mt-2 text-[14px] text-neutral-600">
                                    The three areas with the most to gain right now.
                                </p>
                                <ol className="mt-5 grid gap-3 lg:grid-cols-3">
                                    {report.priorities.map((a, i) => (
                                        <li key={a.key}>
                                            <button
                                                type="button"
                                                onClick={() => setOpen(a)}
                                                className="flex h-full w-full flex-col gap-2.5 bg-[#f4f4f4] p-5 text-left transition-colors hover:bg-[#ededed] sm:p-6"
                                            >
                                                <span className="flex items-center justify-between gap-3">
                                                    <span className="text-[15px] font-medium">
                                                        {i + 1}. {a.title}
                                                    </span>
                                                    <Tag tone={styleOf(a).tone}>
                                                        {styleOf(a).label}
                                                    </Tag>
                                                </span>
                                                <span className="text-[18px] leading-snug tracking-[-0.01em]">
                                                    {a.headline}
                                                </span>
                                                <span className="text-[14px] leading-snug text-neutral-700">
                                                    <span className="font-medium text-neutral-900">
                                                        Start with:{' '}
                                                    </span>
                                                    {a.actions[0]}
                                                </span>
                                            </button>
                                        </li>
                                    ))}
                                </ol>
                            </section>
                        )}
                        {/* Every area */}
                        <section aria-labelledby="coach-areas">
                            <div className="flex flex-wrap items-end justify-between gap-4">
                                <div>
                                    <SectionTitle id="coach-areas">All areas</SectionTitle>
                                    <p className="mt-2 text-[14px] text-neutral-600">
                                        Tap one to see how to get it to Excellent.
                                    </p>
                                </div>
                                <Segmented<Filter>
                                    label="Show by level"
                                    value={filter}
                                    onChange={setFilter}
                                    options={(['All', ...TIERS] as Filter[]).map((t) => ({
                                        value: t,
                                        label: (
                                            <span className="text-[13px]">
                                                {t}{' '}
                                                <span className="text-neutral-500">
                                                    {t === 'All'
                                                        ? report.areas.length
                                                        : report.areas.filter((a) => a.tier === t)
                                                              .length}
                                                </span>
                                            </span>
                                        ),
                                    }))}
                                />
                            </div>
                            {ORDER.filter((t) => filter === 'All' || t === filter).map((t) => {
                                const group = report.areas.filter((a) => (a.tier ?? 'none') === t)
                                if (!group.length) return null
                                return (
                                    <div key={t} className="mt-7">
                                        <p
                                            className={`${CAPS} mb-3 flex items-center gap-2 text-neutral-600`}
                                        >
                                            <span
                                                className="h-2.5 w-2.5"
                                                style={{ background: TIER_STYLE[t].color }}
                                                aria-hidden="true"
                                            />
                                            {TIER_STYLE[t].label}
                                        </p>
                                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                                            {group.map((a) => (
                                                <AreaCard
                                                    key={a.key}
                                                    area={a}
                                                    onOpen={() => setOpen(a)}
                                                />
                                            ))}
                                        </div>
                                    </div>
                                )
                            })}
                            {filter !== 'All' && !report.areas.some((a) => a.tier === filter) && (
                                <p className="mt-7 text-[14px] text-neutral-600">
                                    Nothing at {filter} right now.
                                </p>
                            )}
                        </section>
                    </>
                )}
                {tab === 'History' && (
                    <>
                        <section aria-labelledby="coach-long">
                            <SectionTitle id="coach-long">Your watch over time</SectionTitle>
                            <div className="mt-5">
                                <GarminTrendsPanel history={history} />
                            </div>
                        </section>
                    </>
                )}
            </div>

            <AreaDrawer area={open} today={today} onClose={() => setOpen(null)} />
        </div>
    )
}

function updatedText(iso: string): string {
    const d = new Date(iso)
    const mins = Math.round((Date.now() - d.getTime()) / 60000)
    if (mins < 1) return 'updated just now'
    if (mins < 60) return `updated ${mins} min ago`
    return `updated ${d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
}

function StatusLine({
    refreshing,
    error,
    syncing,
}: {
    refreshing: boolean
    error: string | null
    syncing: boolean
}) {
    const text = error
        ? `${error} Showing your last saved data.`
        : syncing
          ? 'Loading your Garmin history. Some areas will fill in shortly.'
          : refreshing
            ? 'Getting today’s figures from Garmin…'
            : null
    if (!text) return null
    return (
        <p className="mt-4 flex items-center gap-2 text-[13px] text-neutral-600">
            {!error && <Spinner size="sm" />}
            {text}
        </p>
    )
}

const TREND_BAR: Record<ProgressTrend['tone'], string> = {
    good: '#2f5a44',
    warn: '#b07a2a',
    bad: '#8e3b46',
    grey: '#bdbdbd',
}

/** First thing on Coach: am I improving, judged on the last 4 weeks only. */
function TrendBlock({ trend: t, onMore }: { trend: ProgressTrend; onMore: () => void }) {
    const colour = TREND_BAR[t.tone]
    const o = t.outlooks[0]
    const cells = o
        ? [
              {
                  key: 'was',
                  label: (
                      <>
                          <span className="sm:hidden">4 wks ago</span>
                          <span className="hidden sm:inline">4 weeks ago</span>
                      </>
                  ),
                  value: o.was,
                  note: shortDate(o.from),
              },
              {
                  key: 'now',
                  label: 'Now',
                  value: o.now,
                  note: o.staleSince ? `Last changed ${shortDate(o.staleSince)}` : 'Today',
              },
              {
                  key: 'could',
                  label: `By ${o.when}`,
                  value: o.could,
                  note: o.dir === 0 ? 'If nothing changes' : 'If it holds',
                  tint: o.dir > 0 ? TREND_BAR.good : o.dir < 0 ? TREND_BAR.bad : undefined,
              },
          ]
        : []
    return (
        <section
            aria-labelledby="coach-trend"
            className="mt-5 grid border-t-4 bg-[#f7f7f7] sm:mt-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]"
            style={{ borderTopColor: colour }}
        >
            <div className="flex flex-col p-5 sm:p-7">
                <p className={`${CAPS} flex items-center gap-2 text-neutral-600`}>
                    <span className="inline-block size-2" style={{ background: colour }} />
                    Last 4 weeks{o ? ` · ${o.name}` : ''}
                </p>
                <h2 id="coach-trend" className="mt-2 text-[22px] leading-tight tracking-[-0.02em] sm:text-[26px]">
                    {t.headline}
                </h2>
                <p className="mt-2 text-[14px] leading-snug text-neutral-700 sm:text-[15px]">{t.why}</p>
                {!o && <p className="mt-2 text-[14px] leading-snug text-neutral-600">{t.ahead}</p>}
                <div className="mt-auto pt-5">
                    <BarButton onClick={onMore} arrow>
                        See more
                    </BarButton>
                </div>
            </div>
            {o && (
                <dl className="grid grid-cols-3 border-t border-hairline lg:border-l lg:border-t-0">
                    {cells.map((c, i) => (
                        <div
                            key={c.key}
                            className={`flex flex-col gap-2 lg:justify-center p-4 sm:p-7 ${i < 2 ? 'border-r border-hairline' : 'bg-white/60'}`}
                        >
                            <dt className={`${CAPS} text-neutral-600`}>{c.label}</dt>
                            <dd className="flex flex-col gap-1.5">
                                <span
                                    className="text-[26px] leading-none tracking-[-0.03em] tabular-nums sm:text-[36px]"
                                    style={c.tint ? { color: c.tint } : undefined}
                                >
                                    {c.value}
                                </span>
                                <span className="truncate text-[12px] text-neutral-600 sm:text-[13px]">{c.note}</span>
                            </dd>
                        </div>
                    ))}
                </dl>
            )}
        </section>
    )
}

/** Today: Coach's call for the day on top, and the to-do list that carries it out below. */
function TodayCard({
    plan,
    tasks,
    ticks,
    onToggle,
}: {
    plan: TodayPlan | null
    tasks: DailyTask[]
    ticks: string[]
    onToggle: (key: string) => void
}) {
    if (!plan && !tasks.length) return null
    const done = tasks.filter((t) => ticks.includes(t.key)).length
    return (
        <section aria-labelledby="coach-today" className="flex flex-col">
            {plan && (
                <div className="flex flex-col gap-2 bg-neutral-900 p-5 text-white sm:p-7">
                    <p className={`${CAPS} text-white`}>Today</p>
                    <h2 id="coach-today" className="text-[28px] leading-[1.1] tracking-[-0.03em] sm:text-[36px]">
                        {plan.title}
                    </h2>
                    <p className="text-[15px] text-white">{plan.why}</p>
                    {plan.reasons.length > 0 && (
                        <p className="text-[13px] text-[#bdbdbd]">{plan.reasons.join(' · ')}</p>
                    )}
                </div>
            )}
            {tasks.length > 0 && (
                <div className="bg-[#f7f7f7] p-5 sm:p-7">
                    <div className="flex items-baseline justify-between gap-3">
                        <h3
                            id={plan ? undefined : 'coach-today'}
                            className="text-[18px] tracking-[-0.01em] sm:text-[20px]"
                        >
                            To-do
                        </h3>
                        <span className="text-[13px] text-neutral-600">
                            {done} of {tasks.length} done
                        </span>
                    </div>
                    <ul className="mt-3 grid lg:grid-cols-2 lg:gap-x-8">
                        {tasks.map((t) => {
                            const ticked = ticks.includes(t.key)
                            return (
                                <li
                                    key={t.key}
                                    className="grid grid-cols-[44px_1fr] items-center border-t border-hairline"
                                >
                                    <TickBox done={ticked} label={t.text} onToggle={() => onToggle(t.key)} />
                                    <span className="py-2.5">
                                        <span
                                            className={`block text-[15px] font-medium ${ticked ? 'text-neutral-500 line-through' : ''}`}
                                        >
                                            {t.text}
                                        </span>
                                        {t.detail && (
                                            <span className="block text-[13px] text-neutral-600">{t.detail}</span>
                                        )}
                                    </span>
                                </li>
                            )
                        })}
                    </ul>
                    <p className="mt-3 text-[12px] text-neutral-500">Advice only. Your planner stays as it is.</p>
                </div>
            )}
        </section>
    )
}

function AreaCard({ area: a, onOpen }: { area: Area; onOpen: () => void }) {
    const v = styleOf(a)
    const next = a.ladder.find((r) => !r.reached)
    return (
        <button
            type="button"
            onClick={onOpen}
            className="flex w-full flex-col gap-3 bg-[#f7f7f7] p-5 text-left transition-colors hover:bg-[#efefef] sm:p-6"
            style={{ boxShadow: `inset 4px 0 0 ${v.color}` }}
        >
            <span className="flex items-center justify-between gap-3">
                <span className="text-[15px] font-medium sm:text-[16px]">{a.title}</span>
                <Tag tone={v.tone}>{v.label}</Tag>
            </span>
            <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-[30px] leading-none tracking-[-0.03em]">{a.value}</span>
                {a.unit && <span className="text-[13px] text-neutral-600">{a.unit}</span>}
            </span>
            <span className="text-[14px] leading-snug text-neutral-800">{a.headline}</span>
            {a.tier && <LevelStrip tier={a.tier} />}
            {next ? (
                <span className="text-[13px] text-neutral-700">
                    Next: <span className="font-medium">{next.tier}</span> in {eta(next.weeks)}
                </span>
            ) : a.tier === 'Excellent' ? (
                <span className="text-[13px] text-neutral-700">Top level. Keep it up.</span>
            ) : null}
        </button>
    )
}

/** Poor → Excellent as four blocks, filled up to the current level. */
function LevelStrip({ tier }: { tier: Tier }) {
    const at = TIERS.indexOf(tier)
    return (
        <span className="grid grid-cols-4 gap-1" aria-label={`Level: ${tier}`}>
            {TIERS.map((t, i) => (
                <span key={t} className="flex flex-col gap-1">
                    <span
                        className="h-1.5"
                        style={{ background: i <= at ? TIER_STYLE[tier].color : '#e4e4e4' }}
                    />
                    <span
                        className={`text-[11px] ${i === at ? 'font-medium text-neutral-900' : 'text-neutral-500'}`}
                    >
                        {t}
                    </span>
                </span>
            ))}
        </span>
    )
}

function AreaDrawer({
    area: a,
    today,
    onClose,
}: {
    area: Area | null
    today: string
    onClose: () => void
}) {
    // Keep the last area while the drawer slides shut.
    const [shown, setShown] = useState<Area | null>(a)
    if (a && a !== shown) setShown(a)
    const x = a ?? shown
    return (
        <Drawer
            open={!!a}
            onClose={onClose}
            title={x?.title ?? ''}
            eyebrow={x ? styleOf(x).label : undefined}
            size="3xl"
        >
            {x && (
                <div className="flex flex-col gap-8 pb-6">
                    <div>
                        <p className="flex flex-wrap items-baseline gap-x-2">
                            <span className="text-[40px] leading-none tracking-[-0.03em]">
                                {x.value}
                            </span>
                            {x.unit && (
                                <span className="text-[14px] text-neutral-600">{x.unit}</span>
                            )}
                        </p>
                        <p className="mt-3 text-[17px] leading-snug">{x.headline}</p>
                        <p className="mt-1.5 text-[14px] leading-snug text-neutral-600">{x.why}</p>
                        {x.callout && (
                            <p className="mt-4 bg-[#f4f4f4] p-4 text-[15px] leading-snug shadow-[inset_3px_0_0_#111111]">
                                {x.callout}
                            </p>
                        )}
                        {x.key === 'body' && <LowestWeightField />}
                        {x.tier && (
                            <div className="mt-4">
                                <LevelStrip tier={x.tier} />
                            </div>
                        )}
                    </div>

                    {x.actions.length > 0 && (
                        <section>
                            <p className={`${CAPS} text-neutral-600`}>Start with</p>
                            <ul className="mt-3 flex flex-col gap-2.5">
                                {x.actions.slice(0, 3).map((act) => (
                                    <li
                                        key={act}
                                        className="grid grid-cols-[16px_1fr] gap-2 text-[15px] leading-snug"
                                    >
                                        <i
                                            className="fa-solid fa-arrow-right mt-1 text-[11px]"
                                            aria-hidden="true"
                                        />
                                        <span>{act}</span>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}

                    {x.route.length > 0 && (
                        <section>
                            <p className={`${CAPS} text-neutral-600`}>
                                {x.tier === 'Excellent'
                                    ? 'Staying at Excellent'
                                    : 'How to get to Excellent'}
                            </p>
                            <ol className="mt-3 flex flex-col">
                                {x.route.map((r) => (
                                    <li
                                        key={r.tier + r.when}
                                        className="grid grid-cols-[14px_1fr] gap-3 pb-5 last:pb-0"
                                    >
                                        <span className="relative flex justify-center">
                                            <span
                                                className="mt-1 h-3 w-3"
                                                style={{ background: TIER_STYLE[r.tier].color }}
                                                aria-hidden="true"
                                            />
                                            <span
                                                className="absolute bottom-[-4px] top-5 w-px bg-[#dcdcdc]"
                                                aria-hidden="true"
                                            />
                                        </span>
                                        <div>
                                            <p className="text-[14px]">
                                                <span className="font-medium">{r.when}</span>
                                                <span className="text-neutral-600">
                                                    {r.target === 'Stay here'
                                                        ? ''
                                                        : ` · get to ${r.tier} (${r.target})`}
                                                </span>
                                            </p>
                                            <ul className="mt-1.5 flex list-disc flex-col gap-1 pl-4 text-[15px] leading-snug">
                                                {r.steps.map((st) => (
                                                    <li key={st}>{st}</li>
                                                ))}
                                            </ul>
                                        </div>
                                    </li>
                                ))}
                            </ol>
                        </section>
                    )}

                    {x.tier && x.ladder.length > 0 && <LevelsTable area={x} />}

                    {(x.facts.length > 0 || (x.chart && x.chart.points.length >= 2)) && (
                        <details className="group">
                            <summary
                                className={`${CAPS} cursor-pointer list-none text-neutral-600 hover:text-neutral-900`}
                            >
                                <i
                                    className="fa-solid fa-chevron-right mr-2 text-[9px] transition-transform group-open:rotate-90"
                                    aria-hidden="true"
                                />
                                More detail
                            </summary>
                            {x.facts.length > 0 && (
                                <dl className="mt-3 divide-y divide-hairline">
                                    {x.facts.map((f) => (
                                        <div
                                            key={f.label}
                                            className="flex items-baseline justify-between gap-4 py-2.5 text-[14px]"
                                        >
                                            <dt className="text-neutral-600">{f.label}</dt>
                                            <dd className="text-right font-medium">{f.value}</dd>
                                        </div>
                                    ))}
                                </dl>
                            )}
                            {x.chart && x.chart.points.length >= 2 && (
                                <div className="mt-5">
                                    <p className="mb-2 text-[13px] text-neutral-600">
                                        Each week since {shortDate(x.chart.points[0].date)}
                                    </p>
                                    <TrendChart
                                        points={x.chart.points}
                                        bucket="week"
                                        from={x.chart.points[0].date}
                                        to={today}
                                        label={x.chart.label}
                                        format={x.chart.format}
                                        minSpan={x.chart.minSpan}
                                    />
                                </div>
                            )}
                        </details>
                    )}
                </div>
            )}
        </Drawer>
    )
}

/** Each level's target and how long it takes, doing every session or about half. */
function LevelsTable({ area: a }: { area: Area }) {
    return (
        <section>
            <p className={`${CAPS} text-neutral-600`}>How long it takes</p>
            <table className="mt-3 w-full text-left text-[14px]">
                <thead>
                    <tr className="text-[12px] text-neutral-500">
                        <th className="pb-2 font-normal">Level</th>
                        <th className="pb-2 font-normal">Target</th>
                        <th className="pb-2 text-right font-normal">If you do it all</th>
                        <th className="pb-2 text-right font-normal">If you do half</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-hairline border-t border-hairline">
                    {a.ladder.map((r) => (
                        <tr key={r.tier}>
                            <td className="py-2.5 pr-2">
                                <Tag tone={TIER_STYLE[r.tier].tone}>{r.tier}</Tag>
                            </td>
                            <td className="py-2.5 pr-2">{r.target}</td>
                            <td className="py-2.5 text-right">
                                {r.reached ? (
                                    <span className="text-[#2f5a44]">Done ✓</span>
                                ) : (
                                    eta(r.weeks)
                                )}
                            </td>
                            <td className="py-2.5 text-right text-neutral-600">
                                {r.reached ? '' : eta(r.weeksHalf)}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {a.assumption && (
                <p className="mt-2 text-[12px] text-neutral-500">
                    Rough guide. Based on:{' '}
                    {a.assumption.charAt(0).toLowerCase() + a.assumption.slice(1)}
                </p>
            )}
        </section>
    )
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** "Tue 22" */
function dayName(date: string): string {
    return `${DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]} ${Number(date.slice(8, 10))}`
}

/** One idea for the week: what kind, which session, why, and "too easy / too hard". */
/** What your too hard / too easy taps have done to a slot, in a line; null when nothing. */
function slotFeedback(slot: WeekSlot): string | null {
    const swapped = !slot.planned && !slot.tip && slot.adjust !== 0 && !slot.atLimit
    return slot.tip
        ? slot.tip
        : slot.atLimit
          ? slot.adjust > 0
              ? 'That’s already the hardest one in your library.'
              : 'That’s already the easiest one in your library.'
          : slot.instead
            ? `Try this instead: ${slot.instead.name}${slot.instead.minutes ? ` (${slot.instead.minutes} min)` : ''}. Change it on your planner.`
            : swapped
              ? `Swapped for ${slot.adjust > 0 ? 'a harder' : 'an easier'} one.`
              : null
}

/** A session's why, your feedback so far, and the too hard / too easy buttons. */
function SlotControls({
    slot,
    onEasier,
    onHarder,
    onUndo,
}: {
    slot: WeekSlot
    onEasier: () => void
    onHarder: () => void
    onUndo: () => void
}) {
    const feedback = slotFeedback(slot)
    const canRate = !!(slot.pick || slot.planned)
    return (
        <span className="mt-1.5 flex flex-col gap-2">
            <span className="block text-[13px] text-neutral-600">{slot.why}</span>
            {feedback && (
                <span className="block text-[13px] text-neutral-900">
                    <i className="fa-solid fa-arrows-rotate mr-1.5 text-[11px]" aria-hidden="true" />
                    {feedback}{' '}
                    {slot.adjust !== 0 && (
                        <button type="button" onClick={onUndo} className="font-medium underline underline-offset-4">
                            Undo
                        </button>
                    )}
                </span>
            )}
            {canRate && (
                <span className="flex gap-1.5">
                    <RateButton
                        onClick={onEasier}
                        disabled={!slot.canEasier && !slot.tip}
                        label={`${slot.label}: too hard, show an easier one`}
                    >
                        Too hard
                    </RateButton>
                    <RateButton
                        onClick={onHarder}
                        disabled={!slot.canHarder && !slot.tip}
                        label={`${slot.label}: too easy, show a harder one`}
                    >
                        Too easy
                    </RateButton>
                </span>
            )}
        </span>
    )
}

/** A library idea the guide didn't place on a day. */
function WeekRow({
    slot,
    onEasier,
    onHarder,
    onUndo,
}: {
    slot: WeekSlot
    onEasier: () => void
    onHarder: () => void
    onUndo: () => void
}) {
    return (
        <li className="flex flex-col gap-1 bg-[#f7f7f7] px-5 py-4">
            <span className="flex flex-wrap items-center gap-2">
                <span className="text-[15px] font-medium">{slot.label}</span>
                {slot.hard && <Tag tone="warn">Hard</Tag>}
                {slot.planned && <Tag tone="good">On your planner · {dayName(slot.planned.date)}</Tag>}
            </span>
            <span className="block text-[15px]">
                {slot.planned?.name ?? slot.pick?.name ?? 'Nothing in your library fits yet'}
                {!slot.planned && slot.pick?.minutes ? (
                    <span className="text-neutral-500"> · {slot.pick.minutes} min</span>
                ) : null}
            </span>
            <SlotControls slot={slot} onEasier={onEasier} onHarder={onHarder} onUndo={onUndo} />
        </li>
    )
}

/** This week's running targets from the 5K trend, each marked booked or missing on the planner. */
function WeekTargets({ items }: { items: TargetItem[] }) {
    return (
        <div className="mt-5">
            <p className={`${CAPS} mb-2 text-neutral-600`}>This week’s targets</p>
            <ul className="grid gap-px bg-hairline sm:grid-cols-2 xl:grid-cols-4">
                {items.map((i) => (
                    <li key={i.key} className="flex flex-col gap-1 bg-[#f7f7f7] px-4 py-3">
                        <span className="text-[14px] font-medium leading-snug">{i.text}</span>
                        {i.plan && (
                            <span
                                className={`flex items-center gap-1.5 text-[12px] font-medium ${i.plan.booked ? 'text-[#2f5a44]' : 'text-[#b07a2a]'}`}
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
                    </li>
                ))}
            </ul>
        </div>
    )
}

function RateButton({
    children,
    onClick,
    disabled,
    label,
}: {
    children: string
    onClick: () => void
    disabled: boolean
    label: string
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            title={disabled ? 'Nothing further that way in your library' : undefined}
            className="h-9 whitespace-nowrap bg-[#f4f4f4] px-3 text-[13px] text-neutral-900 transition-colors hover:bg-[#ebebeb] disabled:cursor-not-allowed disabled:opacity-40"
        >
            {children}
        </button>
    )
}

/** "The lowest you'd want to weigh": Coach never sets a target below it. Saved with your body goals. */
function LowestWeightField() {
    const { user, updateUser } = useAuth()
    const saved = user?.settings?.bodyGoals?.lowestWeight
    const [value, setValue] = useState(saved ? String(saved) : '')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const n = Number(value)
    const valid = value.trim() === '' || (Number.isFinite(n) && n >= 30 && n <= 250)
    const changed = (value.trim() === '' ? undefined : n) !== saved

    async function save() {
        if (!valid) return
        setBusy(true)
        setError(null)
        try {
            const goals = { ...(user?.settings?.bodyGoals ?? {}) }
            if (value.trim() === '') delete goals.lowestWeight
            else goals.lowestWeight = Math.round(n * 10) / 10
            // null clears the goals on the server when nothing is left in them.
            updateUser(
                await updateSettings({
                    bodyGoals: (Object.keys(goals).length ? goals : null) as BodyGoals,
                })
            )
        } catch {
            setError('Couldn’t save that. Try again.')
        } finally {
            setBusy(false)
        }
    }

    return (
        <div className="mt-4">
            <label htmlFor="coach-lowest" className="text-[14px] font-medium">
                The lowest you’d want to weigh
            </label>
            <p className="text-[13px] text-neutral-600">
                Targets never go below this. Leave it empty for no limit.
            </p>
            <div className="mt-2 flex items-center gap-2">
                <input
                    id="coach-lowest"
                    inputMode="decimal"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    placeholder="e.g. 90"
                    className={`h-11 w-28 px-3 lg:h-10 ${FIELD_BASE} ${FIELD_IDLE}`}
                />
                <span className="text-[14px] text-neutral-600">kg</span>
                <BarButton solid onClick={() => void save()} disabled={busy || !valid || !changed}>
                    {busy ? 'Saving…' : 'Save'}
                </BarButton>
            </div>
            {!valid && (
                <p className="mt-1 text-[13px] text-[#8e3b46]">
                    Enter a weight between 30 and 250 kg.
                </p>
            )}
            {error && <p className="mt-1 text-[13px] text-[#8e3b46]">{error}</p>}
        </div>
    )
}

/** How each kind of change looks: one colour and one word, used everywhere. */
const CHANGE_STYLE: Record<Exclude<GuideChange, 'keep' | 'movedAway'>, { tone: 'good' | 'warn' | 'done' | 'bad'; word: string; color: string }> = {
    add: { tone: 'good', word: 'Add', color: '#2f5a44' },
    swap: { tone: 'warn', word: 'Swap', color: '#b07a2a' },
    move: { tone: 'done', word: 'Move here', color: '#111111' },
    remove: { tone: 'bad', word: 'Remove', color: '#8e3b46' },
}

/** "Changes to your planner: 1 to add · 1 swap": or that there's nothing to change. */
function GuideSummaryBar({ summary: c }: { summary: GuideSummary }) {
    const parts = [
        c.add && { key: 'add' as const, text: `${c.add} to add` },
        c.swap && { key: 'swap' as const, text: `${c.swap} to swap` },
        c.move && { key: 'move' as const, text: `${c.move} to move` },
        c.remove && { key: 'remove' as const, text: `${c.remove} to remove` },
    ].filter((x): x is { key: keyof typeof CHANGE_STYLE; text: string } => !!x)
    return (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 bg-[#f7f7f7] px-4 py-3 text-[14px]">
            {parts.length ? (
                <>
                    <span className="font-medium">Changes to your planner:</span>
                    {parts.map((p) => (
                        <span key={p.key} className="flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5" style={{ background: CHANGE_STYLE[p.key].color }} aria-hidden="true" />
                            {p.text}
                        </span>
                    ))}
                </>
            ) : (
                <span>
                    <span className="font-medium">No changes.</span> Your planner already matches this week.
                </span>
            )}
        </div>
    )
}

/** One session in a Guide week day, showing what's different from the planner. */
function GuideEntry({
    x,
    slot,
    onEasier,
    onHarder,
    onUndo,
}: {
    x: GuideItem
    slot?: WeekSlot
    onEasier: () => void
    onHarder: () => void
    onUndo: () => void
}) {
    const gone = x.change === 'remove' || x.change === 'movedAway'
    const style = x.change === 'keep' || x.change === 'movedAway' ? null : CHANGE_STYLE[x.change]
    const minutes = x.minutes ? ` · ${x.minutes} min` : ''
    return (
        <li className="min-w-0 pl-3" style={{ boxShadow: `inset 3px 0 0 ${style?.color ?? (gone ? '#d4d4d4' : 'transparent')}` }}>
            <span className="flex flex-wrap items-center gap-2">
                <span className={`text-[15px] font-medium ${gone ? 'text-neutral-500 line-through' : ''}`}>{x.label}</span>
                {style && <Tag tone={style.tone}>{style.word}</Tag>}
                {x.hard && !gone && <Tag tone="grey">Hard</Tag>}
                {x.change === 'keep' && <span className="text-[12px] text-neutral-500">On your planner</span>}
            </span>
            {x.change === 'swap' && x.swapTo ? (
                <span className="block text-[13px]">
                    <span className="text-neutral-500 line-through">{x.name}</span>
                    <span className="block text-neutral-900">
                        <i className="fa-solid fa-arrow-right mr-1.5 text-[10px]" aria-hidden="true" />
                        {x.swapTo.name}
                        {x.swapTo.minutes ? ` · ${x.swapTo.minutes} min` : ''}
                    </span>
                </span>
            ) : (
                <span className={`block truncate text-[13px] ${gone ? 'text-neutral-500 line-through' : 'text-neutral-600'}`}>
                    {x.name ?? 'Nothing in your library fits yet'}
                    {minutes}
                </span>
            )}
            {x.change === 'move' && <span className="block text-[13px] text-neutral-900">Moved from {x.otherDay}. {x.reason}.</span>}
            {x.change === 'movedAway' && <span className="block text-[13px] text-neutral-700">Moved to {x.otherDay}. {x.reason}.</span>}
            {x.change === 'remove' && <span className="block text-[13px] text-[#8e3b46]">Drop it: {x.reason?.toLowerCase()}.</span>}
            {x.change === 'swap' && x.reason && <span className="block text-[13px] text-neutral-700">{x.reason}.</span>}
            {slot && !gone && <SlotControls slot={slot} onEasier={onEasier} onHarder={onHarder} onUndo={onUndo} />}
        </li>
    )
}

/** One day of the Guide week: the day, what to do, when to be asleep, steps. */
function GuideRow({
    day: d,
    slots,
    onEasier,
    onHarder,
    onUndo,
}: {
    day: GuideDay
    slots: WeekSlot[]
    onEasier: (key: string) => void
    onHarder: (key: string) => void
    onUndo: (key: string) => void
}) {
    const resting = !d.items.some((x) => x.change !== 'remove' && x.change !== 'movedAway')
    return (
        <li
            className={`grid grid-cols-[56px_minmax(0,1fr)] gap-x-4 gap-y-2 border-b border-hairline px-3 py-4 sm:grid-cols-[72px_minmax(0,1fr)_200px] sm:px-4 ${
                d.isToday ? 'bg-[#f7f7f7]' : ''
            }`}
        >
            <span className="leading-tight">
                <span className="block text-[13px] text-neutral-600">{d.isToday ? 'Today' : d.weekday}</span>
                <span className="block text-[24px] tracking-[-0.02em]">{d.day}</span>
                {d.changed && <span className="mt-1 block text-[11px] font-medium uppercase tracking-[0.08em] text-neutral-900">Changes</span>}
            </span>
            <span className="min-w-0">
                {d.items.length > 0 && (
                    <ul className="flex flex-col gap-2.5">
                        {d.items.map((x) => {
                            const key = x.key.replace(/-moved$/, '')
                            return (
                                <GuideEntry
                                    key={x.key}
                                    x={x}
                                    slot={slots.find((sl) => sl.key === key)}
                                    onEasier={() => onEasier(key)}
                                    onHarder={() => onHarder(key)}
                                    onUndo={() => onUndo(key)}
                                />
                            )
                        })}
                    </ul>
                )}
                {resting && <span className={`block text-[15px] font-medium text-neutral-600 ${d.items.length ? 'mt-2.5' : ''}`}>Rest</span>}
                <span className="mt-1.5 block text-[13px] text-neutral-700">{d.note}</span>
            </span>
            <span className="col-start-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-neutral-700 sm:col-start-3 sm:flex-col sm:items-end sm:text-right">
                {d.bedtime && (
                    <span>
                        <i className="fa-solid fa-moon mr-1.5 text-[11px] text-neutral-500" aria-hidden="true" />
                        In bed by {d.bedtime}
                    </span>
                )}
                <span>
                    <i className="fa-solid fa-shoe-prints mr-1.5 text-[11px] text-neutral-500" aria-hidden="true" />
                    {d.steps.toLocaleString('en-GB')} steps
                </span>
            </span>
        </li>
    )
}
