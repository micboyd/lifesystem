import { useEffect, useMemo, useRef, useState } from 'react'
import {
    AreaRow,
    Bar,
    BarButton,
    FigureStrip,
    NextAction,
    NextBlock,
    PageHero,
    SectionTitle,
    Tag,
    type Figure,
} from '../Blok'
import EmptyState from '../EmptyState'
import Spinner from '../Spinner'
import GoalDrawer from './GoalDrawer'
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
import { listFitnessGoals, updateFitnessGoal } from '../../services/fitnessGoals'
import { listLogs as listWorkoutLogs } from '../../services/workoutLogs'
import { listLogs as listConditioningLogs } from '../../services/conditioningLogs'
import { listSessions } from '../../services/conditioning'
import { getGarminHistory, listGarminRuns } from '../../services/garmin'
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

export interface GoalView {
    goal: FitnessGoal
    title: string
    progress: GoalProgress
}

/** Everything the goals read, loaded once. Garmin parts quietly come back empty when it isn't connected. */
function useGoalData(goals: FitnessGoal[] | null) {
    const [data, setData] = useState<GoalData | null>(null)
    const needsHr = !!goals?.some((g) => g.kind === 'restingHr')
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
        ]).then(([workouts, conditioning, sessions, runs, history]) => {
            if (!live) return
            setData({
                workouts,
                conditioning,
                sessionGroup: Object.fromEntries(sessions.map((s) => [s._id, s.group ?? null])),
                runs,
                restingHr: (history?.days ?? [])
                    .filter((d) => typeof d.restingHr === 'number' && d.restingHr > 0)
                    .map((d) => ({ date: d.date, bpm: d.restingHr! })),
            })
        })
        return () => {
            live = false
        }
        // Reload only when what's needed changes, not on every stamp of a goal.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [!!goals, earliest, needsHr])

    return data
}

/**
 * Fitness → Goals. Set a measurable target — a lift, a rep count, a run, a
 * habit of sessions, a running total, a resting heart rate — and the page
 * reads your logs to say how close you are. The first time the logs show a
 * goal met, it's stamped hit with the day and what did it.
 */
export default function FitnessGoals() {
    const [goals, setGoals] = useState<FitnessGoal[] | null>(null)
    const data = useGoalData(goals)
    const groups = useConditioningGroups()
    const today = todayKey()
    const [drawer, setDrawer] = useState<{ id: string | null; editing: boolean } | null>(null)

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
        setDrawer(null)
    }

    const newGoal = (
        <BarButton solid onClick={() => setDrawer({ id: null, editing: true })}>
            New goal
        </BarButton>
    )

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

    return (
        <div className="flex flex-col gap-8">
            <PageHero eyebrow="Fitness" title="Goals" actions={newGoal} />
            <div className="-mt-5 flex sm:hidden">{newGoal}</div>

            {!goals || (goals.length > 0 && !data) ? (
                <div className="grid place-items-center py-16">
                    <Spinner />
                </div>
            ) : goals.length === 0 ? (
                <EmptyState
                    icon="fa-solid fa-bullseye"
                    title="No goals yet"
                    description="Set something you can measure — squat 100 kg for 5, 10 pull-ups, 5 km under 25 minutes, three sessions a week for six weeks, 100 km in a month, a resting heart rate under 55. Your logs and watch do the checking: it tells you when you're close and when you've done it."
                    action={newGoal}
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

                    {open.length > 0 && (
                        <section aria-labelledby="goals-open" className="flex flex-col gap-3.5">
                            <SectionTitle id="goals-open" size="md">
                                Working on
                            </SectionTitle>
                            <div className="flex flex-col gap-1.5">
                                {open.map((v) => (
                                    <GoalRow
                                        key={v.goal._id}
                                        view={v}
                                        onOpen={() => setDrawer({ id: v.goal._id, editing: false })}
                                    />
                                ))}
                            </div>
                        </section>
                    )}

                    {hit.length > 0 && (
                        <section aria-labelledby="goals-hit" className="flex flex-col gap-3.5">
                            <SectionTitle id="goals-hit" size="md">
                                Hit
                            </SectionTitle>
                            <div className="flex flex-col gap-1.5">
                                {hit.map((v) => (
                                    <GoalRow
                                        key={v.goal._id}
                                        view={v}
                                        onOpen={() => setDrawer({ id: v.goal._id, editing: false })}
                                    />
                                ))}
                            </div>
                        </section>
                    )}
                </>
            )}

            <GoalDrawer
                open={!!drawer}
                editing={drawer?.editing ?? false}
                view={selected}
                workouts={data?.workouts ?? []}
                groups={groups}
                onEdit={() => setDrawer((d) => (d ? { ...d, editing: true } : d))}
                onCancelEdit={() =>
                    drawer?.id ? setDrawer({ id: drawer.id, editing: false }) : setDrawer(null)
                }
                onClose={() => setDrawer(null)}
                onSaved={saved}
                onDeleted={removed}
            />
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

function GoalRow({ view, onOpen }: { view: GoalView; onOpen: () => void }) {
    const { progress: p } = view
    return (
        <AreaRow color={STATUS_COLOR[p.status]} onClick={onOpen} className="py-3">
            <span className="flex min-w-0 flex-col gap-2">
                <span className="min-w-0">
                    <span className="block truncate font-medium">{view.title}</span>
                    <span className="block text-[12px] text-neutral-600 sm:text-[13px]">
                        {p.status === 'hit' ? (p.hitNote ?? p.note) : p.note}
                    </span>
                </span>
                {p.status !== 'hit' && (
                    <Bar
                        pct={p.pct}
                        color={STATUS_COLOR[p.status]}
                        track="bg-white"
                        className="max-w-md"
                    />
                )}
            </span>
            <span className="flex flex-col items-end gap-1.5">
                {p.status !== 'hit' && (
                    <span className="text-[20px] leading-none tracking-[-0.02em]">{p.pct}%</span>
                )}
                {statusTag(p)}
            </span>
        </AreaRow>
    )
}
