import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
    AreaRow,
    Bar,
    BarButton,
    FigureStrip,
    NextAction,
    NextBlock,
    SectionTitle,
    Tag,
    CAPS,
    type Figure,
} from '../Blok'
import Library, { type LibraryCategory, type LibraryExtraSort } from '../Library'
import Spinner from '../Spinner'
import Modal from '../Modal'
import Button from '../Button'
import DatePicker from '../DatePicker'
import { useToast } from '../../context/ToastContext'
import GoalDrawer from './GoalDrawer'
import CoachGoalsDrawer from './CoachGoalsDrawer'
import { useCoachReport } from '../coach/useCoachReport'
import { readCoachGoal } from '../../lib/coachGoals'
import { TIER_STYLE } from '../coach/tierStyle'
import { FITNESS_GOALS, fitnessGoalLink } from '../../lib/goalLinks'
import { addDays, formatDateShort, todayKey } from '../../lib/calendar'
import { findGroup, useConditioningGroups } from '../../lib/conditioningGroups'
import {
    goalProgress,
    goalTitle,
    STATUS_ORDER,
    type GoalData,
    type GoalProgress,
    type GoalStatus,
} from '../../lib/fitnessGoals'
import {
    listFitnessGoals,
    setFitnessGoalsStartDate,
    updateFitnessGoal,
} from '../../services/fitnessGoals'
import { bulkDeleteFitnessGoals } from '../../services/bulkDelete'
import { listLogs as listWorkoutLogs } from '../../services/workoutLogs'
import { listLogs as listConditioningLogs } from '../../services/conditioningLogs'
import { listSessions } from '../../services/conditioning'
import { getGarminHistory, listGarminRuns } from '../../services/garmin'
import { listWeightLogs } from '../../services/weightLogs'
import type { FitnessGoal } from '../../types'

/** Status colours: the bar down each row and the progress bar. */
export const STATUS_COLOR: Record<GoalStatus, string> = {
    hit: '#111111',
    close: '#2f7a52',
    going: '#8C9BB5',
    none: '#cfcfcf',
    missed: '#b5495b',
}

/** A goal hit within this many days gets the black block at the top. */
const JUST_HIT_DAYS = 14
/** Goals shown in Coach's short section. */
const SHORT_LIST = 3

export interface GoalView {
    goal: FitnessGoal
    title: string
    progress: GoalProgress
}

/** Everything the goals read, loaded once. Garmin parts quietly come back empty when it isn't connected. */
function useGoalData(goals: FitnessGoal[] | null) {
    const [data, setData] = useState<GoalData | null>(null)
    const needsHr = !!goals?.some((g) => g.kind === 'restingHr')
    const needsBody = !!goals?.some((g) => g.kind === 'body')
    const earliest = goals?.length ? goals.map((g) => g.startDate).sort()[0] : undefined

    useEffect(() => {
        if (!goals) return
        let live = true
        Promise.all([
            listWorkoutLogs().catch(() => []),
            listConditioningLogs().catch(() => []),
            listSessions().catch(() => []),
            listGarminRuns(earliest).catch(() => []),
            needsHr ? getGarminHistory().catch(() => null) : Promise.resolve(null),
            needsBody ? listWeightLogs(earliest).catch(() => []) : Promise.resolve([]),
        ]).then(([workouts, conditioning, sessions, runs, history, weighIns]) => {
            if (!live) return
            setData({
                workouts,
                conditioning,
                sessionGroup: Object.fromEntries(sessions.map((s) => [s._id, s.group ?? null])),
                runs,
                restingHr: (history?.days ?? [])
                    .filter((d) => typeof d.restingHr === 'number' && d.restingHr > 0)
                    .map((d) => ({ date: d.date, bpm: d.restingHr! })),
                body: weighIns.map((w) => ({ date: w.date, weight: w.weight, bodyFat: w.bodyFat, bodyFatMethod: w.bodyFatMethod })),
            })
        })
        return () => {
            live = false
        }
        // Reload only when what's needed changes, not on every stamp of a goal.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [!!goals, earliest, needsHr, needsBody])

    return data
}

/**
 * The Fitness tab of the Goals page, or Coach's short read-only look at it. Set
 * a measurable target — a lift, a rep count, a run, a habit of sessions, a running total, a resting heart rate — and the page
 * reads your logs to say how close you are. The first time the logs show a
 * goal met, it's stamped hit with the day and what did it.
 */
export default function FitnessGoals({
    compact = false,
    openId = null,
    onDrawerClosed,
}: {
    /** A short section for Coach: the goals nearest to done, each a link to the Goals page. */
    compact?: boolean
    /** A goal to open straight away, from a link. */
    openId?: string | null
    onDrawerClosed?: () => void
}) {
    const [goals, setGoals] = useState<FitnessGoal[] | null>(null)
    const loaded = useGoalData(goals)
    const groups = useConditioningGroups()
    const today = todayKey()
    const [drawer, setDrawer] = useState<{ id: string | null; editing: boolean } | null>(
        openId ? { id: openId, editing: false } : null
    )
    // A link followed while already here (or Back to one) opens its goal too.
    const [lastOpenId, setLastOpenId] = useState(openId)
    if (openId !== lastOpenId) {
        setLastOpenId(openId)
        if (openId) setDrawer({ id: openId, editing: false })
    }
    const closeDrawer = () => {
        setDrawer(null)
        onDrawerClosed?.()
    }
    const [fromCoach, setFromCoach] = useState(false)
    // The Coach is only read when a goal needs it or the Coach drawer has been opened.
    const [askedCoach, setAskedCoach] = useState(false)
    const hasCoachGoals = !!goals?.some((g) => g.kind === 'coach')
    const coach = useCoachReport(today, askedCoach || hasCoachGoals)
    const data = useMemo(
        (): GoalData | null =>
            loaded && (!hasCoachGoals || coach !== undefined)
                ? { ...loaded, readCoach: (g, day) => readCoachGoal(g, coach?.areas ?? null, day) }
                : null,
        [loaded, coach, hasCoachGoals]
    )

    useEffect(() => {
        listFitnessGoals()
            .then(setGoals)
            .catch(() => setGoals([]))
    }, [])

    const views = useMemo((): GoalView[] => {
        if (!goals || !data) return []
        return goals.map((goal) => {
            const groupName =
                goal.scope === 'group' ? findGroup(groups, goal.group)?.name : undefined
            return {
                goal,
                title: goalTitle(goal, groupName),
                progress: goalProgress(goal, data, today, groupName),
            }
        })
    }, [goals, data, groups, today])

    // Stamp a goal the first time the logs show it met, so it stays hit.
    const stamping = useRef(new Set<string>())
    useEffect(() => {
        for (const v of views) {
            const { goal, progress } = v
            if (goal.achievedAt || !progress.logHitOn || stamping.current.has(goal._id)) continue
            stamping.current.add(goal._id)
            updateFitnessGoal(goal._id, {
                achievedAt: progress.logHitOn,
                achievedNote: progress.hitNote ?? undefined,
            })
                .then((saved) =>
                    setGoals((prev) => prev?.map((g) => (g._id === saved._id ? saved : g)) ?? prev)
                )
                .catch(() => stamping.current.delete(goal._id))
        }
    }, [views])

    const open = views.filter((v) => v.progress.status !== 'hit')
    const hit = views.filter((v) => v.progress.status === 'hit')
    open.sort(
        (a, b) =>
            STATUS_ORDER[a.progress.status] - STATUS_ORDER[b.progress.status] ||
            b.progress.pct - a.progress.pct
    )
    hit.sort((a, b) => (b.progress.hitOn ?? '').localeCompare(a.progress.hitOn ?? ''))

    const justHit = hit.find((v) => (v.progress.hitOn ?? '') >= addDays(today, -JUST_HIT_DAYS))
    const close = open.filter((v) => v.progress.status === 'close')
    const nextDeadline = open
        .filter((v) => v.progress.daysLeft !== null && v.progress.daysLeft >= 0)
        .sort((a, b) => a.progress.daysLeft! - b.progress.daysLeft!)[0]

    const selected = drawer?.id ? (views.find((v) => v.goal._id === drawer.id) ?? null) : null

    function saved(goal: FitnessGoal) {
        setGoals((prev) => {
            const list = prev ?? []
            return list.some((g) => g._id === goal._id)
                ? list.map((g) => (g._id === goal._id ? goal : g))
                : [...list, goal]
        })
        setDrawer({ id: goal._id, editing: false })
    }

    function removed(id: string) {
        setGoals((prev) => prev?.filter((g) => g._id !== id) ?? prev)
        closeDrawer()
    }

    async function removedMany(ids: string[]) {
        await bulkDeleteFitnessGoals(ids)
        const gone = new Set(ids)
        setGoals((prev) => prev?.filter((g) => !gone.has(g._id)) ?? prev)
        if (drawer?.id && gone.has(drawer.id)) closeDrawer()
    }

    async function startedMany(ids: string[], startDate: string) {
        const { updated, skipped, goals: fresh } = await setFitnessGoalsStartDate(ids, startDate)
        const byId = new Map(fresh.map((g) => [g._id, g]))
        setGoals((prev) => prev?.map((g) => byId.get(g._id) ?? g) ?? prev)
        return { updated, skipped }
    }

    function created(made: FitnessGoal[]) {
        setGoals((prev) => [...(prev ?? []), ...made])
        setFromCoach(false)
    }

    const openCoach = () => {
        setAskedCoach(true)
        setFromCoach(true)
    }

    const newGoal = (
        <BarButton solid onClick={() => setDrawer({ id: null, editing: true })}>
            New goal
        </BarButton>
    )
    const fromCoachButton = <BarButton onClick={openCoach}>Create goals from Coach</BarButton>

    // Every Coach goal's next level, on one list: the plan the goals add up to.
    const upcoming = views
        .filter((v) => v.goal.kind === 'coach' && v.progress.status !== 'hit' && v.progress.stages)
        .flatMap((v) =>
            v.progress
                .stages!.filter((s) => s.state === 'next' || s.state === 'behind')
                .map((s) => ({ ...s, view: v }))
        )
        .sort((a, b) => a.due.localeCompare(b.due))

    const figures: Figure[] = [
        {
            label: 'In progress',
            value: String(open.filter((v) => v.progress.status !== 'missed').length),
        },
        { label: 'Close', value: String(close.length), note: `${90}% of the way or more` },
        { label: 'Hit', value: String(hit.length) },
        {
            label: 'Next deadline',
            value: nextDeadline ? `${nextDeadline.progress.daysLeft}` : '—',
            unit: nextDeadline
                ? nextDeadline.progress.daysLeft === 1
                    ? 'day'
                    : 'days'
                : undefined,
            note: nextDeadline?.title,
        },
    ]

    const drawers = (
        <>
            <GoalDrawer
                // A linked goal waits for its figures; one that's been deleted never opens.
                open={!!drawer && (drawer.id === null || !!selected)}
                editing={drawer?.editing ?? false}
                view={selected}
                workouts={data?.workouts ?? []}
                groups={groups}
                onEdit={() => setDrawer((d) => (d ? { ...d, editing: true } : d))}
                onCancelEdit={() =>
                    drawer?.id ? setDrawer({ id: drawer.id, editing: false }) : closeDrawer()
                }
                onClose={closeDrawer}
                onSaved={saved}
                onDeleted={removed}
            />
            <CoachGoalsDrawer
                open={fromCoach}
                onClose={() => setFromCoach(false)}
                report={coach}
                today={today}
                goals={goals ?? []}
                onCreated={created}
            />
        </>
    )

    if (compact)
        return (
            <section aria-labelledby="goals-short">
                <div className="flex flex-wrap items-end justify-between gap-4">
                    <SectionTitle id="goals-short">What you’re aiming for</SectionTitle>
                    <Link
                        to={FITNESS_GOALS}
                        className="inline-flex min-h-11 items-center gap-2 text-[14px] font-medium underline-offset-4 hover:underline"
                    >
                        {goals?.length ? 'All fitness goals' : 'Set a goal'}
                        <i className="fa-solid fa-arrow-right text-[11px]" aria-hidden="true" />
                    </Link>
                </div>
                {!goals || (goals.length > 0 && !data) ? (
                    <div className="grid place-items-center py-10">
                        <Spinner />
                    </div>
                ) : goals.length === 0 ? (
                    <p className="mt-5 bg-[#f4f4f4] p-5 text-neutral-700">
                        No fitness goals yet. Set one, or let Coach suggest some from your watch.
                    </p>
                ) : (
                    <ul className="mt-5 flex flex-col gap-1.5">
                        {/* A goal just hit first, then the ones nearest to done. */}
                        {[...(justHit ? [justHit] : []), ...open].slice(0, SHORT_LIST).map((v) => (
                            <li key={v.goal._id}>
                                <AreaRow
                                    color={STATUS_COLOR[v.progress.status]}
                                    to={fitnessGoalLink(v.goal._id)}
                                    className="w-full py-3"
                                >
                                    <span className="min-w-0">
                                        <span className="block font-medium">{v.title}</span>
                                        <span className="mt-0.5 block text-[13px] leading-snug text-neutral-600">
                                            {v.progress.note}
                                        </span>
                                        <Bar pct={v.progress.pct} color={STATUS_COLOR[v.progress.status]} className="mt-2" />
                                    </span>
                                    <span className="flex flex-col items-end gap-1.5 pl-2">
                                        <span className="tabular-nums">{v.progress.pct}%</span>
                                        {statusTag(v.progress)}
                                    </span>
                                </AreaRow>
                            </li>
                        ))}
                        {!justHit && open.length === 0 && (
                            <li className="bg-[#f4f4f4] p-5 text-neutral-700">Every goal is hit. Time for a new one.</li>
                        )}
                    </ul>
                )}
            </section>
        )

    return (
        <div className="flex flex-col gap-8">
            {!goals || (goals.length > 0 && !data) ? (
                <div className="grid place-items-center py-16">
                    <Spinner />
                </div>
            ) : goals.length === 0 ? (
                <GoalLibrary
                    views={[]}
                    action={newGoal}
                    emptyActions={
                        <>
                            {newGoal}
                            {fromCoachButton}
                        </>
                    }
                    onOpen={() => {}}
                    onDelete={removedMany}
                />
            ) : (
                <>
                    {justHit ? (
                        <NextBlock
                            label="Goal hit"
                            meta={formatDateShort(justHit.progress.hitOn!)}
                            title={justHit.title}
                            body={justHit.progress.hitNote ?? undefined}
                            actions={
                                <NextAction
                                    onClick={() =>
                                        setDrawer({ id: justHit.goal._id, editing: false })
                                    }
                                >
                                    See goal
                                </NextAction>
                            }
                        />
                    ) : close[0] ? (
                        <NextBlock
                            label="Nearly there"
                            meta={`${close[0].progress.pct}%`}
                            title={close[0].title}
                            body={close[0].progress.note}
                            actions={
                                <NextAction
                                    onClick={() =>
                                        setDrawer({ id: close[0].goal._id, editing: false })
                                    }
                                >
                                    See goal
                                </NextAction>
                            }
                        />
                    ) : null}

                    <FigureStrip figures={figures} />

                    {upcoming.length > 0 && (
                        <section aria-labelledby="goals-road" className="flex flex-col gap-3.5">
                            <SectionTitle id="goals-road" size="md">
                                Coach checkpoints
                            </SectionTitle>
                            <div className="flex flex-col gap-1.5">
                                {upcoming.map((s) => (
                                    <AreaRow
                                        key={s.view.goal._id + s.tier}
                                        color={TIER_STYLE[s.tier].color}
                                        onClick={() =>
                                            setDrawer({ id: s.view.goal._id, editing: false })
                                        }
                                        className="py-3"
                                    >
                                        <span className="min-w-0">
                                            <span className="block truncate font-medium">
                                                {s.view.goal.areaTitle} reaches {s.tier}
                                            </span>
                                            <span className="block truncate text-[12px] text-neutral-600 sm:text-[13px]">
                                                {s.target}
                                                {s.steps[0] ? ` · ${s.steps[0]}` : ''}
                                            </span>
                                        </span>
                                        {s.state === 'behind' ? (
                                            <Tag tone="bad">Was due {formatDateShort(s.due)}</Tag>
                                        ) : (
                                            <Tag tone="grey">By {formatDateShort(s.due)}</Tag>
                                        )}
                                    </AreaRow>
                                ))}
                            </div>
                        </section>
                    )}

                    <section aria-labelledby="goals-list" className="flex flex-col gap-3.5">
                        <div className="flex flex-wrap items-end justify-between gap-4">
                            <SectionTitle id="goals-list" size="md">
                                Your goals
                            </SectionTitle>
                            {fromCoachButton}
                        </div>
                        <GoalLibrary
                            views={[...open, ...hit]}
                            action={newGoal}
                            onOpen={(id) => setDrawer({ id, editing: false })}
                            onDelete={removedMany}
                            onStartDate={startedMany}
                        />
                    </section>
                </>
            )}

            {drawers}
        </div>
    )
}

/** The tag on the right of a row: what state it's in, or how long is left. */
export function statusTag(p: GoalProgress) {
    if (p.status === 'hit')
        return <Tag tone="done">Hit {p.hitOn ? formatDateShort(p.hitOn) : ''}</Tag>
    if (p.status === 'missed') return <Tag tone="bad">Deadline passed</Tag>
    if (p.startsIn !== null)
        return (
            <Tag tone="grey">
                {p.startsIn === 1 ? 'Starts tomorrow' : `Starts in ${p.startsIn} days`}
            </Tag>
        )
    if (p.status === 'close') return <Tag tone="good">Close</Tag>
    if (p.daysLeft !== null)
        return (
            <Tag tone={p.daysLeft <= 7 ? 'warn' : 'grey'}>
                {p.daysLeft === 0 ? 'Due today' : `${p.daysLeft} days left`}
            </Tag>
        )
    return null
}

interface GoalItem {
    _id: string
    name: string
    createdAt?: string
    updatedAt?: string
    view: GoalView
}

const STATUS_LABEL: Record<GoalStatus, string> = {
    close: 'Close',
    going: 'Going',
    none: 'Not started',
    missed: 'Deadline passed',
    hit: 'Hit',
}

const CATEGORIES: LibraryCategory<GoalItem>[] = [
    { value: 'open', label: 'Working on', match: (i) => i.view.progress.status !== 'hit' },
    ...(['close', 'missed', 'hit'] as GoalStatus[]).map((st) => ({
        value: st,
        label: STATUS_LABEL[st],
        color: STATUS_COLOR[st],
        match: (i: GoalItem) => i.view.progress.status === st,
    })),
]

const EXTRA_SORTS: LibraryExtraSort<GoalItem>[] = [
    {
        value: 'closest',
        label: 'Closest first',
        compare: (a, b) => b.view.progress.pct - a.view.progress.pct,
    },
    {
        value: 'deadline',
        label: 'Soonest deadline',
        compare: (a, b) =>
            (a.view.progress.daysLeft ?? Infinity) - (b.view.progress.daysLeft ?? Infinity),
    },
]

/**
 * The goals as a library, like every other list in the app: tick boxes for
 * deleting several, search, a status filter, sort and pages. "Library order"
 * is open goals first (closest to done on top), then hit ones, newest first.
 */
function GoalLibrary({
    views,
    action,
    emptyActions,
    onOpen,
    onDelete,
    onStartDate,
}: {
    views: GoalView[]
    action: ReactNode
    emptyActions?: ReactNode
    onOpen: (id: string) => void
    onDelete: (ids: string[]) => Promise<void>
    onStartDate?: (
        ids: string[],
        startDate: string
    ) => Promise<{ updated: number; skipped: number }>
}) {
    const [moving, setMoving] = useState<{ ids: string[]; clear: () => void } | null>(null)
    const items = useMemo(
        (): GoalItem[] =>
            views.map((v) => ({
                _id: v.goal._id,
                name: v.title,
                createdAt: v.goal.createdAt,
                updatedAt: v.goal.updatedAt,
                view: v,
            })),
        [views]
    )
    return (
        <>
            <Library
                id="fitness-goals"
                noun="goal"
                items={items}
                categories={CATEGORIES}
                categoryLabel="Status"
                extraSorts={EXTRA_SORTS}
                color={(i) => STATUS_COLOR[i.view.progress.status]}
                meta={(i) => {
                    const p = i.view.progress
                    return p.status === 'hit' ? (p.hitNote ?? p.note) : p.note
                }}
                columns={[
                    {
                        head: 'Progress',
                        width: '160px',
                        phone: true,
                        render: (i) =>
                            i.view.progress.status === 'hit' ? (
                                <span className="text-neutral-600">Done</span>
                            ) : (
                                <span className="flex items-center gap-2.5">
                                    <Bar
                                        pct={i.view.progress.pct}
                                        color={STATUS_COLOR[i.view.progress.status]}
                                        track="bg-white"
                                        className="flex-1"
                                    />
                                    <span className="tabular-nums">{i.view.progress.pct}%</span>
                                </span>
                            ),
                    },
                    { head: 'Status', width: '150px', render: (i) => statusTag(i.view.progress) },
                ]}
                onOpen={(i) => onOpen(i._id)}
                onDelete={onDelete}
                selectionActions={
                    onStartDate &&
                    ((ids, clear) => (
                        <button
                            type="button"
                            onClick={() => setMoving({ ids, clear })}
                            className={`inline-flex h-9 items-center gap-2 px-4 text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.4)] hover:bg-white/10 ${CAPS}`}
                        >
                            <i className="fa-regular fa-calendar text-[11px]" aria-hidden="true" />
                            Start date
                        </button>
                    ))
                }
                deleteNote="Their progress isn’t lost — it lives in your logs — but the goals and their hit dates go. This can’t be undone."
                action={action}
                empty={{
                    title: 'No goals yet',
                    body: 'Set something you can measure — squat 100 kg for 5, 10 pull-ups, 5 km under 25 minutes, three sessions a week for six weeks, 100 km in a month, a resting heart rate under 55. Your logs and watch do the checking: it tells you when you’re close and when you’ve done it.',
                    actions: emptyActions ?? action,
                }}
            />
            {onStartDate && (
                <StartDateModal
                    count={moving?.ids.length ?? 0}
                    open={!!moving}
                    onClose={() => setMoving(null)}
                    onSave={async (startDate) => {
                        const result = await onStartDate(moving!.ids, startDate)
                        moving!.clear()
                        setMoving(null)
                        return result
                    }}
                />
            )}
        </>
    )
}

/** One start date for every ticked goal. Deadlines stay where they are. */
function StartDateModal({
    open,
    count,
    onClose,
    onSave,
}: {
    open: boolean
    count: number
    onClose: () => void
    onSave: (startDate: string) => Promise<{ updated: number; skipped: number }>
}) {
    const toast = useToast()
    const [date, setDate] = useState(todayKey())
    const [saving, setSaving] = useState(false)
    useEffect(() => {
        if (open) setDate(todayKey())
    }, [open])
    const goals = count === 1 ? 'goal' : 'goals'

    async function save() {
        setSaving(true)
        try {
            const { updated, skipped } = await onSave(date)
            toast.show(
                skipped > 0
                    ? `Moved ${updated} to ${formatDateShort(date)}. ${skipped} skipped — their deadline is before that.`
                    : `${count} ${goals} now start ${formatDateShort(date)}.`,
                'success'
            )
        } catch {
            toast.show('Couldn’t change the start date. Nothing was saved — try again.')
        } finally {
            setSaving(false)
        }
    }

    return (
        <Modal
            open={open}
            onClose={onClose}
            title={`Start date for ${count} ${goals}`}
            size="sm"
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button variant="primary" disabled={saving} onClick={() => void save()}>
                        {saving ? 'Saving…' : 'Save'}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-2">
                <DatePicker value={date} onChange={(v) => typeof v === 'string' && setDate(v)} />
                <p className="text-[13px] text-neutral-600">
                    Logs from this day on count. Deadlines don’t move, so a goal whose deadline is
                    before this day is left as it is.
                </p>
            </div>
        </Modal>
    )
}
