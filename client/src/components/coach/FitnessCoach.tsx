import { useMemo, useState } from 'react'
import { FIELD_BASE, FIELD_IDLE } from '../fieldStyles'
import { Link } from 'react-router-dom'
import Drawer from '../Drawer'
import EmptyState from '../EmptyState'
import Spinner from '../Spinner'
import { AreaRow, BarButton, CAPS, PageHero, SectionTitle, Tag, TextTabs, TickBox } from '../Blok'
import FitnessGoals from '../fitnessGoals/FitnessGoals'
import CoachReportPanel from './CoachReportPanel'
import { useCoachData } from './useCoachData'
import { TIER_STYLE } from './tierStyle'
import GarminTrendsPanel from '../stats/GarminTrendsPanel'
import TrendChart from '../stats/TrendChart'
import { latestSession, type SessionWins } from '../../lib/latestSession'
import { progressTrend, type ProgressTrend } from '../../lib/progressTrend'
import { dailyBenefits } from '../../lib/dailyBenefits'
import FiveKDrawer from './FiveKDrawer'
import type { BodyGoals } from '../../types'
import { updateSettings } from '../../services/users'
import { useAuth } from '../../context/AuthContext'
import { todayKey } from '../../lib/calendar'
import {
    TIERS,
    buildOverallReport,
    eta,
    shortDate,
    type Area,
    type DailyTask,
    type Tier,
    type TodayPlan,
} from '../../lib/fitnessCoach'

const styleOf = (a: Area) => TIER_STYLE[a.tier ?? 'none']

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

export const COACH_VIEWS = ['today', 'progress', 'trends'] as const
export type CoachView = (typeof COACH_VIEWS)[number]
const VIEW_LABEL: Record<CoachView, string> = { today: 'Today', progress: 'Progress', trends: 'Trends' }

/**
 * Coach: what your Garmin watch knows, in plain words. Today is the call and
 * its to-do list; Progress is your latest session, the last 4 weeks, every area,
 * wins first, and the goals you're nearest to; Trends is the watch's long history. Advice only: nothing
 * here changes the planner. All the judging is in lib/fitnessCoach.
 */
export default function FitnessCoach({
    view,
    onView,
    onOpenIdeas,
    onOpenPlanner,
}: {
    view: CoachView
    onView: (v: CoachView) => void
    /** The drawer of ideas for the next 7 days. */
    onOpenIdeas: () => void
    onOpenPlanner: () => void
}) {
    const today = todayKey()
    const { history, connected, snap, libraries, report } = useCoachData(today)
    const { ticks, toggle } = useTicks(today)
    const [open, setOpen] = useState<Area | null>(null)
    const [moreOpen, setMoreOpen] = useState(false)
    const [reportOpen, setReportOpen] = useState(false)

    const overall = useMemo(() => (report ? buildOverallReport(report) : null), [report])
    const trend = useMemo(
        () => (history.days ? progressTrend(history.days, today) : null),
        [history.days, today]
    )
    const session = useMemo(
        () => latestSession(snap.stored?.snapshot.activities ?? [], today),
        [snap.stored, today]
    )
    const benefits = useMemo(
        () => (history.days ? dailyBenefits(history.days, today) : []),
        [history.days, today]
    )

    const notConnected = history.status !== null && history.status !== 'connected'
    const updated = snap.stored ? updatedText(snap.stored.fetchedAt) : null
    const goals = <FitnessGoals compact />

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
                    <BarButton onClick={onOpenIdeas}>Ideas for the week</BarButton>
                    {connected && (
                        <BarButton onClick={() => void snap.refresh()} disabled={snap.refreshing}>
                            {snap.refreshing ? 'Updating…' : 'Update'}
                        </BarButton>
                    )}
                </>
            }
        />
    )

    // Goals don't need a watch, so they stay reachable without one.
    if (notConnected && !snap.stored && !history.days?.length)
        return (
            <div>
                <PageHero title="Coach" />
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
                <div className="mt-12">{goals}</div>
            </div>
        )

    const ready = report && snap.loaded
    const isPriority = (a: Area) => !!report?.priorities.some((p) => p.key === a.key)
    const goingWell = (report?.areas ?? []).filter((a) => a.verdict === 'good')
    const others = (report?.areas ?? []).filter((a) => a.verdict !== 'good' && !isPriority(a))

    return (
        <div>
            {hero}
            <div className="mt-5 sm:mt-6">
                <TextTabs<CoachView>
                    label="Coach"
                    value={view}
                    onChange={onView}
                    options={COACH_VIEWS.map((v) => ({ value: v, label: VIEW_LABEL[v] }))}
                />
            </div>
            <StatusLine
                refreshing={snap.refreshing}
                error={snap.error}
                syncing={!!history.sync?.running}
            />

            <div className="mt-6 flex flex-col gap-12 sm:mt-8 sm:gap-14">
                {!ready && (
                    <div className="grid place-items-center py-16">
                        <Spinner />
                    </div>
                )}
                {ready && view === 'today' && (
                    <TodayCard
                        plan={report.today}
                        tasks={report.tasks}
                        ticks={ticks}
                        onToggle={toggle}
                    />
                )}
                {view === 'progress' && (
                    <>
                        {ready && session && <SessionBlock session={session} />}
                        {ready && trend && <TrendBlock trend={trend} onMore={() => setMoreOpen(true)} />}
                        {ready && (
                            <section aria-labelledby="coach-areas">
                                <div className="flex flex-wrap items-end justify-between gap-4">
                                    <div>
                                        <SectionTitle id="coach-areas">Your fitness, area by area</SectionTitle>
                                        <p className="mt-2 text-[14px] text-neutral-600">
                                            {overall ? `${overall.headline} ` : ''}
                                            Tap one to see what helps.
                                        </p>
                                    </div>
                                    <BarButton onClick={() => setReportOpen(true)} disabled={!overall}>
                                        Full report
                                    </BarButton>
                                </div>
                                <AreaGroup label="Going well" areas={goingWell} onOpen={setOpen} note={(a) => a.headline} />
                                <AreaGroup
                                    label="Work on these next"
                                    areas={report.priorities}
                                    onOpen={setOpen}
                                    note={(a) => a.actions[0] ?? a.headline}
                                />
                                {others.length > 0 && (
                                    <details className="group mt-7">
                                        <summary className="flex min-h-11 cursor-pointer list-none items-center text-[14px] font-medium">
                                            <i
                                                className="fa-solid fa-chevron-right mr-2 text-[10px] transition-transform group-open:rotate-90"
                                                aria-hidden="true"
                                            />
                                            {others.length} more {others.length === 1 ? 'area' : 'areas'}
                                        </summary>
                                        <AreaGroup label="For later" areas={others} onOpen={setOpen} note={(a) => a.headline} />
                                    </details>
                                )}
                            </section>
                        )}
                        {goals}
                    </>
                )}
                {ready && view === 'trends' && (
                    <section aria-labelledby="coach-long">
                        <SectionTitle id="coach-long">Your watch over time</SectionTitle>
                        <div className="mt-5">
                            <GarminTrendsPanel history={history} />
                        </div>
                    </section>
                )}
            </div>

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
                    onSeeWeek={onOpenIdeas}
                />
            )}
            <Drawer open={reportOpen} onClose={() => setReportOpen(false)} size="3xl" title="Full report">
                {overall && (
                    <div className="pb-6">
                        <CoachReportPanel report={overall} />
                    </div>
                )}
            </Drawer>
            <AreaDrawer area={open} today={today} onClose={() => setOpen(null)} />
        </div>
    )
}

/** A few areas under one small heading, a row each. Drawn only when there are any. */
function AreaGroup({
    label,
    areas,
    note,
    onOpen,
}: {
    label: string
    areas: Area[]
    /** The line under the area's name. */
    note: (a: Area) => string
    onOpen: (a: Area) => void
}) {
    if (!areas.length) return null
    return (
        <div className="mt-7">
            <h3 className={`${CAPS} mb-3 text-neutral-600`}>{label}</h3>
            <ul className="flex flex-col gap-1.5">
                {areas.map((a) => {
                    const next = a.ladder.find((r) => !r.reached)
                    return (
                        <li key={a.key}>
                            <AreaRow color={styleOf(a).color} onClick={() => onOpen(a)} className="w-full py-3">
                                <span className="min-w-0">
                                    <span className="block font-medium">{a.title}</span>
                                    <span className="mt-0.5 block text-[13px] leading-snug text-neutral-600">{note(a)}</span>
                                </span>
                                <span className="flex flex-col items-end gap-1.5 pl-2 text-right">
                                    <span className="whitespace-nowrap tabular-nums">
                                        {a.value}
                                        {a.unit && <span className="text-[12px] text-neutral-600"> {a.unit}</span>}
                                    </span>
                                    <Tag tone={styleOf(a).tone}>{styleOf(a).label}</Tag>
                                    {next && (
                                        <span className="hidden text-[12px] text-neutral-600 sm:block">
                                            {next.tier} in {eta(next.weeks)}
                                        </span>
                                    )}
                                </span>
                            </AreaRow>
                        </li>
                    )
                })}
            </ul>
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
    grey: '#bdbdbd',
}

/** The latest session's wins: what one good day did, which the 4-week trend can't show yet. */
function SessionBlock({ session: s }: { session: SessionWins }) {
    return (
        <section aria-labelledby="coach-session" className="bg-[#e3ebe6] p-5 sm:p-7">
            <p className={`${CAPS} text-[#2f5a44]`}>{s.eyebrow}</p>
            <h2 id="coach-session" className="mt-2 text-[22px] leading-tight tracking-[-0.02em] sm:text-[26px]">
                {s.headline}
            </h2>
            <ul className="mt-4 flex flex-col gap-2.5">
                {s.wins.map((w) => (
                    <li key={w} className="grid grid-cols-[20px_1fr] gap-2 text-[15px] leading-snug">
                        <i className="fa-solid fa-check mt-1 text-[13px] text-[#2f5a44]" aria-hidden="true" />
                        <span>{w}</span>
                    </li>
                ))}
            </ul>
            {s.note && <p className="mt-4 text-[13px] leading-snug text-neutral-700">{s.note}</p>}
        </section>
    )
}

/** Am I improving, judged on the last 4 weeks only. */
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
                  tint: o.dir > 0 ? TREND_BAR.good : o.dir < 0 ? TREND_BAR.warn : undefined,
              },
          ]
        : []
    return (
        <section
            aria-labelledby="coach-trend"
            className="grid border-t-4 bg-[#f7f7f7] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]"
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

/** Poor → Excellent as four blocks, filled up to the current level. */
function LevelStrip({ tier }: { tier: Tier }) {
    const at = TIERS.indexOf(tier)
    return (
        <span className="grid grid-cols-4 gap-1" aria-label={`Level: ${TIER_STYLE[tier].label}`}>
            {TIERS.map((t, i) => (
                <span key={t} className="flex flex-col gap-1">
                    <span
                        className="h-1.5"
                        style={{ background: i <= at ? TIER_STYLE[tier].color : '#e4e4e4' }}
                    />
                    <span
                        className={`text-[11px] ${i === at ? 'font-medium text-neutral-900' : 'text-neutral-500'}`}
                    >
                        {TIER_STYLE[t].label}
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
                                className={`${CAPS} flex min-h-11 cursor-pointer list-none items-center text-neutral-600 hover:text-neutral-900`}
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
                                <Tag tone={TIER_STYLE[r.tier].tone}>{TIER_STYLE[r.tier].label}</Tag>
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
