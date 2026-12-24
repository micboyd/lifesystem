import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarButton, Tag, CAPS } from '../Blok'
import Spinner from '../Spinner'
import EmptyState from '../EmptyState'
import EntryDrawer from './EntryDrawer'
import { VERDICT } from './verdict'
import { formatDateShort } from '../../lib/calendar'
import { listAllGoals } from '../../services/goals'
import type { GoalView, GoalsView } from '@adminlife/shared/goals/read'

const TRACK_LABEL: Record<string, string> = {
    lift: 'Lift',
    reps: 'Reps',
    run: 'Run',
    body: 'Body',
    number: 'Number',
    milestones: 'Milestones',
    frequency: 'Sessions a week',
    total: 'Running total',
    restingHr: 'Resting heart rate',
    coach: 'Coach',
}

/**
 * Every goal in both kinds — life goals and fitness goals — in one list,
 * soonest due first. Judged on the server by the same code the MCP uses, so
 * what Claude reads and what this shows can't disagree.
 */
export default function AllGoalsList() {
    const [view, setView] = useState<GoalsView | null>(null)
    const [failed, setFailed] = useState(false)
    const [adding, setAdding] = useState<GoalView | null>(null)

    const load = useCallback(() => {
        listAllGoals()
            .then(setView)
            .catch(() => setFailed(true))
    }, [])
    useEffect(load, [load])

    if (failed)
        return (
            <EmptyState
                icon="fa-solid fa-triangle-exclamation"
                title="Couldn’t load your goals"
                description="Try again in a moment."
            />
        )
    if (!view)
        return (
            <div className="grid place-items-center py-16">
                <Spinner />
            </div>
        )
    if (!view.goals.length)
        return (
            <EmptyState
                icon="fa-solid fa-bullseye"
                title="No goals yet"
                description="Add a goal here, or a fitness goal on the Fitness page."
            />
        )

    return (
        <>
            <ul className="flex max-w-3xl flex-col gap-[2px]">
                {view.goals.map((g) => (
                    <GoalLine key={g.id} goal={g} onAddEntry={() => setAdding(g)} />
                ))}
            </ul>
            {adding && (
                <EntryDrawer
                    open
                    goalId={adding.id}
                    title={adding.name}
                    unit={adding.unit ?? ''}
                    entries={adding.entries ?? []}
                    onClose={() => setAdding(null)}
                    onSaved={() => load()}
                />
            )}
        </>
    )
}

function GoalLine({ goal, onAddEntry }: { goal: GoalView; onAddEntry: () => void }) {
    const v = VERDICT[goal.verdict]
    const next = goal.checkpoints.find((c) => c.state === 'next')
    const to = goal.model === 'life' ? `/goals/${goal.id}` : '/fitness?tab=goals'
    return (
        <li className="flex flex-col gap-2 bg-[#f4f4f4] px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Link
                    to={to}
                    className="min-w-0 flex-1 basis-[60%] text-[15px] font-medium text-neutral-900 hover:underline"
                >
                    {goal.name}
                </Link>
                <Tag tone={v.tone}>{v.label}</Tag>
            </div>
            <div className={`${CAPS} flex flex-wrap gap-x-3 text-[10px] text-neutral-600`}>
                <span>{TRACK_LABEL[goal.track] ?? goal.track}</span>
                <span>{goal.due ? `Due ${formatDateShort(goal.due)}` : 'No date'}</span>
                <span>{goal.progress_pct}%</span>
            </div>
            <Bar
                pct={goal.progress_pct}
                color={
                    goal.verdict === 'at_risk'
                        ? '#b07a2c'
                        : goal.verdict === 'missed'
                          ? '#b5495b'
                          : '#111111'
                }
            />
            <p className="text-[13px] text-neutral-700">{goal.reason}</p>
            {(() => {
                const sb = goal.served_by
                const names = [...sb.training_plans.map((x) => x.name), ...sb.nutrition_plans.map((x) => x.name), ...sb.areas]
                return names.length ? <p className="text-[12px] text-neutral-600">Serves: {names.join(', ')}</p> : null
            })()}
            {next && (
                <p className="text-[13px] text-neutral-600">
                    Next: {next.label} · {formatDateShort(next.due)}
                </p>
            )}
            {goal.track === 'number' && goal.status === 'active' && (
                <div>
                    <BarButton line onClick={onAddEntry}>
                        Add entry
                    </BarButton>
                </div>
            )}
        </li>
    )
}
