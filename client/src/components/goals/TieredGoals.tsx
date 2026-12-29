import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { MAIN_TIERS, TIER_LABEL, TIER_ORDER, tierAdjective, tierGroup, type GoalTier } from '@adminlife/shared/goals/tiers'
import type { GoalView } from '@adminlife/shared/goals/read'
import { Bar, BarButton, SectionTitle, Tag } from '../Blok'
import DropdownMenu, { type MenuEntry } from '../DropdownMenu'
import EntryDrawer from './EntryDrawer'
import { MoreTrigger } from './ui'
import { VERDICT } from './verdict'
import { formatDateShort } from '../../lib/calendar'
import { goalLink } from '../../lib/goalLinks'

const BAR_COLOR: Partial<Record<GoalView['verdict'], string>> = { at_risk: '#b07a2c', missed: '#b5495b' }
const barColor = (g: GoalView) => BAR_COLOR[g.verdict] ?? '#111111'
const dueText = (g: GoalView) => (g.due ? `Due ${formatDateShort(g.due)}` : 'No date')

/**
 * Every active goal, life and fitness, by how much it matters to the year:
 * half-year and full-year goals large, stretch lighter, supporting a compact
 * list. Judged on the server by the same code the MCP uses.
 */
export default function TieredGoals({
    goals,
    menuFor,
    onAddGoal,
    onChanged,
}: {
    /** Active goals, soonest due first. */
    goals: GoalView[]
    /** A goal's own actions; none for a goal managed elsewhere. */
    menuFor: (goal: GoalView) => MenuEntry[]
    onAddGoal: (tier: GoalTier) => void
    onChanged: () => void
}) {
    const [logging, setLogging] = useState<GoalView | null>(null)

    const menu = (g: GoalView) => {
        const items: MenuEntry[] = [
            ...(g.track === 'number' ? [{ label: 'Add entry', icon: 'fa-solid fa-plus', onClick: () => setLogging(g) }] : []),
            ...menuFor(g),
        ]
        return items.length > 0 ? <DropdownMenu align="right" trigger={<MoreTrigger label={`${g.name} options`} />} items={items} /> : null
    }

    return (
        <div className="flex flex-col gap-10">
            {TIER_ORDER.map((group) => {
                const own = goals.filter((g) => tierGroup(g.tier) === group)
                const main = MAIN_TIERS.find((t) => t === group)
                if (own.length === 0 && !main) return null
                return (
                    <section key={group} aria-labelledby={`tier-${group}`}>
                        <div className="mb-3.5">
                            <SectionTitle id={`tier-${group}`} size={main ? 'lg' : 'md'}>
                                {TIER_LABEL[group]}
                            </SectionTitle>
                        </div>
                        {own.length === 0 && main ? (
                            <div className="flex flex-wrap items-center justify-between gap-3 bg-[#f4f4f4] px-5 py-5">
                                <p className="text-neutral-700">No {tierAdjective(main)} goal yet.</p>
                                <BarButton line onClick={() => onAddGoal(main)}>
                                    Add a goal
                                </BarButton>
                            </div>
                        ) : (
                            <ul className={main ? 'grid gap-1.5 lg:grid-cols-2' : 'flex flex-col gap-1.5'}>
                                {own.map((g) =>
                                    main ? (
                                        <MainGoal key={g.id} goal={g} menu={menu(g)} />
                                    ) : group === 'stretch' ? (
                                        <StretchGoal key={g.id} goal={g} menu={menu(g)} />
                                    ) : (
                                        <SupportingGoal key={g.id} goal={g} menu={menu(g)} />
                                    )
                                )}
                            </ul>
                        )}
                    </section>
                )
            })}
            {logging && (
                <EntryDrawer
                    open
                    goalId={logging.id}
                    title={logging.name}
                    unit={logging.unit ?? ''}
                    entries={logging.entries ?? []}
                    onClose={() => setLogging(null)}
                    onSaved={onChanged}
                />
            )}
        </div>
    )
}

interface RowProps {
    goal: GoalView
    menu: ReactNode
}

const Verdict = ({ goal }: { goal: GoalView }) => (
    <Tag tone={VERDICT[goal.verdict].tone}>{VERDICT[goal.verdict].label}</Tag>
)

function MainGoal({ goal, menu }: RowProps) {
    const next = goal.checkpoints.find((c) => c.state === 'next') ?? goal.checkpoints.find((c) => c.state === 'upcoming')
    const slipping = goal.verdict === 'at_risk' || goal.verdict === 'missed'
    return (
        <li className="flex min-w-0 flex-col bg-[#f4f4f4] px-5 py-5 sm:px-6">
            <div className="flex items-start justify-between gap-3">
                <Link
                    to={goalLink(goal)}
                    className="min-w-0 text-[22px] leading-[1.15] tracking-[-0.02em] text-neutral-950 [overflow-wrap:anywhere] hover:underline sm:text-[26px]"
                >
                    {goal.name}
                </Link>
                {menu && <div className="-mr-2 -mt-1 shrink-0">{menu}</div>}
            </div>
            <p className="mt-2 text-[14px] text-neutral-700">
                {goal.target !== goal.name && `${goal.target} · `}
                {dueText(goal)}
            </p>
            <div className="mt-auto pt-6">
                <div className="flex items-end justify-between gap-3">
                    <span className="text-[32px] leading-none tracking-[-0.03em] tabular-nums">{goal.progress_pct}%</span>
                    <Verdict goal={goal} />
                </div>
                <Bar pct={goal.progress_pct} color={barColor(goal)} track="bg-white" className="mt-3" />
                {slipping && <p className="mt-3 text-[14px] leading-snug text-neutral-700">{goal.reason}</p>}
                {next && (
                    <p className="mt-3 text-[14px] leading-snug text-neutral-700">
                        Next: {next.label}, by {formatDateShort(next.due)}
                    </p>
                )}
            </div>
        </li>
    )
}

function StretchGoal({ goal, menu }: RowProps) {
    return (
        <li className="flex items-center gap-3 bg-[#f7f7f7] px-5 py-3.5">
            <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <Link to={goalLink(goal)} className="min-w-0 font-medium leading-snug [overflow-wrap:anywhere] hover:underline">
                        {goal.name}
                    </Link>
                    <Verdict goal={goal} />
                </div>
                <p className="mt-1 text-[13px] text-neutral-600">
                    {goal.target !== goal.name && `${goal.target} · `}
                    {dueText(goal)}
                </p>
                <Bar pct={goal.progress_pct} color="#8a8a8a" track="bg-[#e4e4e4]" className="mt-2.5" />
            </div>
            <span className="shrink-0 tabular-nums">{goal.progress_pct}%</span>
            {menu}
        </li>
    )
}

function SupportingGoal({ goal, menu }: RowProps) {
    return (
        <li className="flex min-h-[52px] items-center gap-3 bg-[#f4f4f4] py-2 pl-5 pr-3">
            <Link to={goalLink(goal)} className="group min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium group-hover:underline">{goal.name}</span>
                <span className="block text-[12px] text-neutral-600">
                    {dueText(goal)} · {VERDICT[goal.verdict].label}
                </span>
            </Link>
            <span className="shrink-0 text-[14px] tabular-nums">{goal.progress_pct}%</span>
            {/* Keeps the figures in one column whether or not a row has a menu. */}
            <span className="grid w-8 shrink-0 place-items-center">{menu}</span>
        </li>
    )
}
