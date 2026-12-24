import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AreaRow, Bar, SectionTitle, Tag, CAPS } from '../Blok'
import Spinner from '../Spinner'
import { VERDICT } from './verdict'
import { formatDateShort } from '../../lib/calendar'
import { listAllGoals } from '../../services/goals'
import type { GoalVerdict, GoalView } from '@adminlife/shared/goals/read'

const FITNESS_GOALS = '/fitness?tab=goals'

const VERDICT_COLOR: Record<GoalVerdict, string> = {
    done: '#111111',
    on_track: '#2f7a52',
    at_risk: '#b07a2c',
    missed: '#b5495b',
    no_data: '#cfcfcf',
}

/**
 * The fitness goals, read-only, at the foot of the Goals page: each open one
 * with its progress and verdict, soonest due first. They're set and edited on
 * the Fitness page; every row goes there.
 */
export default function FitnessGoalsPanel() {
    const [goals, setGoals] = useState<GoalView[] | null>(null)
    const [failed, setFailed] = useState(false)

    useEffect(() => {
        listAllGoals()
            .then((v) => setGoals(v.goals.filter((g) => g.model === 'fitness')))
            .catch(() => setFailed(true))
    }, [])

    const open = goals?.filter((g) => g.verdict !== 'done') ?? []
    const hit = (goals?.length ?? 0) - open.length

    return (
        <section aria-labelledby="fitness-goals-panel" className="mt-14 flex flex-col gap-3.5">
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
                <SectionTitle id="fitness-goals-panel" size="md">
                    Fitness goals
                </SectionTitle>
                <Link
                    to={FITNESS_GOALS}
                    className={`${CAPS} text-[11px] text-neutral-600 hover:text-neutral-900`}
                >
                    Manage on Fitness <i className="fa-solid fa-arrow-right ml-1" aria-hidden="true" />
                </Link>
            </div>

            {failed ? (
                <p className="text-[13px] text-neutral-600">Couldn’t load your fitness goals. Try again in a moment.</p>
            ) : !goals ? (
                <div className="grid place-items-center py-10">
                    <Spinner />
                </div>
            ) : open.length === 0 ? (
                <p className="bg-[#f4f4f4] px-4 py-4 text-[13px] text-neutral-600">
                    {hit > 0
                        ? `All ${hit} hit. Set the next one on the Fitness page.`
                        : 'No fitness goals yet. Set a lift, a run or a habit of sessions on the Fitness page and your logs do the checking.'}
                </p>
            ) : (
                <>
                    <div className="flex flex-col gap-1.5">
                        {open.map((g) => (
                            <FitnessGoalRow key={g.id} goal={g} />
                        ))}
                    </div>
                    {hit > 0 && (
                        <p className="text-[12px] text-neutral-600">
                            {hit} more already hit.
                        </p>
                    )}
                </>
            )}
        </section>
    )
}

function FitnessGoalRow({ goal }: { goal: GoalView }) {
    const v = VERDICT[goal.verdict]
    const color = VERDICT_COLOR[goal.verdict]
    return (
        <AreaRow color={color} to={FITNESS_GOALS} className="py-3">
            <span className="flex min-w-0 flex-col gap-1.5">
                <span className="block truncate font-medium">{goal.name}</span>
                <span className="flex items-center gap-2.5">
                    <Bar pct={goal.progress_pct} color={color} track="bg-white" className="max-w-[220px] flex-1" />
                    <span className="text-[12px] tabular-nums text-neutral-600">{goal.progress_pct}%</span>
                </span>
                <span className="block truncate text-[12px] text-neutral-600 sm:text-[13px]">
                    {goal.reason}
                </span>
            </span>
            <span className="flex flex-col items-end gap-1">
                <Tag tone={v.tone}>{v.label}</Tag>
                {goal.due && (
                    <span className="text-[11px] text-neutral-500">By {formatDateShort(goal.due)}</span>
                )}
            </span>
        </AreaRow>
    )
}
