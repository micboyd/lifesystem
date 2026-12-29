import { BarButton, FigureStrip, PageHero, SectionTitle } from '../components/Blok'
import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import Container from '../components/Container'
import { Card } from '../components/Card'
import Spinner from '../components/Spinner'
import Tabs from '../components/Tabs'
import EmptyState from '../components/EmptyState'
import ConfirmModal from '../components/ConfirmModal'
import DropdownMenu, { type MenuEntry } from '../components/DropdownMenu'
import HabitRow from '../components/goals/HabitRow'
import HabitModal from '../components/goals/HabitModal'
import AddLine from '../components/goals/AddLine'
import TieredGoals from '../components/goals/TieredGoals'
import TierField from '../components/goals/TierField'
import { useActiveGoals } from '../components/goals/useActiveGoals'
import FitnessGoals from '../components/fitnessGoals/FitnessGoals'
import { useGoalsData } from '../components/goals/useGoalsData'
import { MoreTrigger, SectionLabel } from '../components/goals/ui'
import { createGoal } from '../services/goals'
import { iconForHabit } from '../lib/habitIcons'
import { GOALS_TABS, goalsTab, type GoalsTab } from '../lib/goalLinks'
import { goalsFedBy, lastDays, streakFor } from '../lib/habitSystem'
import type { GoalTier } from '@adminlife/shared/goals/tiers'
import type { Goal, HabitDef } from '../types'

const DOT_DAYS = 14
const TAB_LABEL: Record<GoalsTab, string> = {
    active: 'Active',
    fitness: 'Fitness',
    done: 'Done',
}

type Confirm = { kind: 'goal'; goal: Goal } | { kind: 'habit'; habit: HabitDef }

/**
 * Every active goal, life and fitness, by tier, then the daily habits that feed
 * them, ticked right there in the row. Fitness goals also have a tab of their own, judged from the logs. The tab is in the URL.
 */
export default function Goals() {
    const navigate = useNavigate()
    const data = useGoalsData()
    const { today, goals, habits, loading, done, busy } = data
    const [params, setParams] = useSearchParams()
    const tab = goalsTab(params.get('tab'))
    const setTab = (t: GoalsTab, replace = false) =>
        setParams(t === 'active' ? {} : { tab: t }, { replace })
    const [habitEditor, setHabitEditor] = useState<{
        habit: HabitDef | null
        presetGoalIds: string[]
    } | null>(null)
    const [confirm, setConfirm] = useState<Confirm | null>(null)
    const newGoalRef = useRef<HTMLInputElement>(null)
    const [newTier, setNewTier] = useState<GoalTier | null>(null)

    const days = useMemo(() => lastDays(today, DOT_DAYS), [today])
    const activeHabits = habits.filter((h) => h.active)
    const doneToday = activeHabits.filter((h) => done.get(h._id)?.has(today)).length
    const bestStreak = Math.max(0, ...activeHabits.map((h) => streakFor(done.get(h._id), today)))
    // Read again when a life goal changes here, or on coming back from the Fitness tab.
    const all = useActiveGoals(goals, tab !== 'fitness')
    const goalCount = all.goals?.length ?? null
    const finishedGoals = goals.filter((g) => g.status !== 'active')
    const archivedHabits = habits.filter((h) => !h.active)
    const open = (g: Goal) => navigate(`/goals/${g._id}`)

    /** A new goal starts as a title and a tier; everything else is filled in on its page. */
    async function addGoal(title: string) {
        const created = await createGoal({ title, progressMode: 'manual', goalTier: newTier })
        data.setGoals((prev) => [created, ...prev])
        open(created)
    }

    function startNewGoal(tier: GoalTier | null = null) {
        setTab('active')
        setNewTier(tier)
        // The box is only there on the Active tab; wait a frame for it.
        requestAnimationFrame(() => {
            newGoalRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
            newGoalRef.current?.focus()
        })
    }

    async function handleConfirm() {
        if (!confirm) return
        if (confirm.kind === 'goal') await data.removeGoal(confirm.goal)
        else await data.removeHabit(confirm.habit)
        setConfirm(null)
    }

    // ─── Menus ──────────────────────────────────────────────────────────────

    function habitMenu(habit: HabitDef): MenuEntry[] {
        return [
            {
                label: 'Edit',
                icon: 'fa-solid fa-pen',
                onClick: () => setHabitEditor({ habit, presetGoalIds: [] }),
            },
            {
                label: 'Archive',
                icon: 'fa-solid fa-box-archive',
                onClick: () => data.setHabitActive(habit, false),
            },
            'divider',
            {
                label: 'Delete',
                icon: 'fa-solid fa-trash-can',
                danger: true,
                onClick: () => setConfirm({ kind: 'habit', habit }),
            },
        ]
    }

    function goalMenu(goal: Goal): MenuEntry[] {
        const status: MenuEntry[] =
            goal.status === 'active'
                ? [
                      {
                          label: 'Mark achieved',
                          icon: 'fa-solid fa-check',
                          onClick: () => data.setGoalStatus(goal, 'completed'),
                      },
                      {
                          label: 'Drop it',
                          icon: 'fa-solid fa-ban',
                          onClick: () => data.setGoalStatus(goal, 'abandoned'),
                      },
                  ]
                : [
                      {
                          label: 'Make active again',
                          icon: 'fa-solid fa-rotate-left',
                          onClick: () => data.setGoalStatus(goal, 'active'),
                      },
                  ]
        return [
            { label: 'Open', icon: 'fa-solid fa-arrow-right', onClick: () => open(goal) },
            ...status,
            'divider',
            {
                label: 'Delete',
                icon: 'fa-solid fa-trash-can',
                danger: true,
                onClick: () => setConfirm({ kind: 'goal', goal }),
            },
        ]
    }

    function archivedHabitMenu(habit: HabitDef): MenuEntry[] {
        return [
            {
                label: 'Restore',
                icon: 'fa-solid fa-rotate-left',
                onClick: () => data.setHabitActive(habit, true),
            },
            'divider',
            {
                label: 'Delete',
                icon: 'fa-solid fa-trash-can',
                danger: true,
                onClick: () => setConfirm({ kind: 'habit', habit }),
            },
        ]
    }

    // ─── Render ─────────────────────────────────────────────────────────────

    const actions = (
        <>
            <BarButton onClick={() => setHabitEditor({ habit: null, presetGoalIds: [] })}>
                New habit
            </BarButton>
            <BarButton solid onClick={() => startNewGoal()}>
                New goal
            </BarButton>
        </>
    )

    return (
        <Container as="main" className="py-10">
            <PageHero
                eyebrow={`${goalCount === null ? '' : `${goalCount} active ${goalCount === 1 ? 'goal' : 'goals'} · `}${activeHabits.length} ${activeHabits.length === 1 ? 'habit' : 'habits'}`}
                title="Goals and habits"
                actions={tab === 'fitness' ? undefined : actions}
            />
            {tab !== 'fitness' && <div className="mt-4 flex flex-wrap gap-2 sm:hidden">{actions}</div>}
            <div className="mb-6 sm:mb-8" />

            {loading ? (
                <div className="grid place-items-center py-20">
                    <Spinner />
                </div>
            ) : (
                <>
                    <Tabs
                        tabs={GOALS_TABS.map((t) => TAB_LABEL[t])}
                        value={TAB_LABEL[tab]}
                        onChange={(label) => setTab(GOALS_TABS.find((t) => TAB_LABEL[t] === label) ?? 'active')}
                        className="mb-6"
                    />

                    {/* Today at a glance; the Fitness tab has figures of its own. */}
                    {tab !== 'fitness' && (
                        <div className="mb-10">
                            <FigureStrip
                                cols={3}
                                figures={[
                                    {
                                        label: 'Today',
                                        value: String(doneToday),
                                        unit: `of ${activeHabits.length} habits`,
                                        ...(activeHabits.length
                                            ? {
                                                  pct: (doneToday / activeHabits.length) * 100,
                                                  color: '#111111',
                                              }
                                            : {}),
                                    },
                                    {
                                        label: 'Best streak',
                                        value: String(bestStreak),
                                        unit: bestStreak === 1 ? 'day' : 'days',
                                        note: 'Running now',
                                    },
                                    {
                                        label: 'Goals',
                                        value: goalCount === null ? '—' : String(goalCount),
                                        note: 'In progress',
                                    },
                                ]}
                            />
                        </div>
                    )}

                    {tab === 'active' ? (
                        <>
                            {all.failed && !all.goals ? (
                                <EmptyState
                                    icon="fa-solid fa-triangle-exclamation"
                                    title="Couldn’t load your goals"
                                    description="Try again in a moment."
                                />
                            ) : !all.goals ? (
                                <div className="grid place-items-center py-16">
                                    <Spinner />
                                </div>
                            ) : (
                                <TieredGoals
                                    goals={all.goals}
                                    menuFor={(g) => {
                                        const own = goals.find((x) => x._id === g.id)
                                        return own ? goalMenu(own) : []
                                    }}
                                    onAddGoal={startNewGoal}
                                    onChanged={all.reload}
                                />
                            )}
                            <div className="mt-8 max-w-3xl">
                                <AddLine
                                    placeholder="Add a goal…"
                                    onAdd={addGoal}
                                    inputRef={newGoalRef}
                                />
                                <TierField
                                    value={newTier}
                                    onChange={setNewTier}
                                    goal={{ name: 'the new one', active: true }}
                                    className="mt-3 sm:max-w-sm"
                                />
                            </div>
                            {activeHabits.length > 0 && (
                                <section aria-labelledby="daily-habits" className="mt-12">
                                    <div className="mb-3.5">
                                        <SectionTitle id="daily-habits">Daily habits</SectionTitle>
                                    </div>
                                    <div className="flex flex-col gap-1 bg-[#f4f4f4] p-1.5">
                                        {activeHabits.map((h) => (
                                            <HabitRow
                                                key={h._id}
                                                habit={h}
                                                feeds={goalsFedBy(h._id, goals)}
                                                done={done.get(h._id)}
                                                days={days}
                                                today={today}
                                                busy={busy.has(h._id)}
                                                onToggle={() => data.toggle(h)}
                                                menu={habitMenu(h)}
                                            />
                                        ))}
                                    </div>
                                </section>
                            )}
                        </>
                    ) : tab === 'fitness' ? (
                        <FitnessGoals
                            openId={params.get('goal')}
                            // Drop the goal from the URL, so a refresh doesn't open it again.
                            onDrawerClosed={() => params.has('goal') && setTab('fitness', true)}
                        />
                    ) : (
                        <DoneTab
                            goals={finishedGoals}
                            habits={archivedHabits}
                            goalMenu={goalMenu}
                            habitMenu={archivedHabitMenu}
                        />
                    )}
                </>
            )}

            {habitEditor && (
                <HabitModal
                    habit={habitEditor.habit}
                    presetGoalIds={habitEditor.presetGoalIds}
                    goals={goals}
                    onClose={() => setHabitEditor(null)}
                    onSave={async (draft) => {
                        await data.saveHabit(draft, habitEditor.habit)
                        setHabitEditor(null)
                    }}
                />
            )}
            <ConfirmModal
                open={confirm !== null}
                danger
                title={confirm?.kind === 'goal' ? 'Delete goal?' : 'Delete habit?'}
                message={
                    confirm?.kind === 'goal'
                        ? `"${confirm.goal.title}" and its milestones will be gone. Its habits stay.`
                        : confirm
                          ? `"${confirm.habit.name}" and every tick it has will be gone. Archive it instead to keep the history.`
                          : ''
                }
                confirmLabel="Delete"
                onConfirm={handleConfirm}
                onClose={() => setConfirm(null)}
            />
        </Container>
    )
}

/** Finished goals and archived habits — out of the way, but recoverable. */
function DoneTab({
    goals,
    habits,
    goalMenu,
    habitMenu,
}: {
    goals: Goal[]
    habits: HabitDef[]
    goalMenu: (g: Goal) => MenuEntry[]
    habitMenu: (h: HabitDef) => MenuEntry[]
}) {
    if (goals.length === 0 && habits.length === 0) {
        return (
            <EmptyState
                icon="fa-solid fa-box-archive"
                title="Nothing here yet"
                description="Achieved or dropped goals and archived habits land here."
            />
        )
    }
    return (
        <div className="flex flex-col gap-8">
            {goals.length > 0 && (
                <section>
                    <SectionLabel className="mb-3">Goals</SectionLabel>
                    <Card flush hover={false} className="flex flex-col gap-1 !bg-transparent">
                        {goals.map((g) => (
                            <div
                                key={g._id}
                                className="flex min-h-[60px] items-center gap-3 bg-[#f4f4f4] px-4 py-2"
                            >
                                <span
                                    className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
                                        g.status === 'completed'
                                            ? 'bg-herb-50 text-herb'
                                            : 'bg-neutral-100 text-neutral-500'
                                    }`}
                                >
                                    <i
                                        className={`fa-solid ${g.status === 'completed' ? 'fa-trophy' : 'fa-ban'}`}
                                        aria-hidden="true"
                                    />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <Link
                                        to={`/goals/${g._id}`}
                                        className="block truncate text-sm font-semibold text-neutral-900 hover:underline"
                                    >
                                        {g.title}
                                    </Link>
                                    <p className="text-xs text-neutral-500">
                                        {g.status === 'completed' ? 'Achieved' : 'Dropped'}
                                    </p>
                                </div>
                                <DropdownMenu
                                    align="right"
                                    trigger={<MoreTrigger />}
                                    items={goalMenu(g)}
                                />
                            </div>
                        ))}
                    </Card>
                </section>
            )}
            {habits.length > 0 && (
                <section>
                    <SectionLabel className="mb-3">Archived habits</SectionLabel>
                    <Card flush hover={false} className="flex flex-col gap-1 !bg-transparent">
                        {habits.map((h) => (
                            <div
                                key={h._id}
                                className="flex min-h-[60px] items-center gap-3 bg-[#f4f4f4] px-4 py-2"
                            >
                                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-neutral-100 text-neutral-500">
                                    <i
                                        className={iconForHabit(h.name, h.icon)}
                                        aria-hidden="true"
                                    />
                                </span>
                                <p className="min-w-0 flex-1 truncate text-sm font-semibold text-neutral-900">
                                    {h.name}
                                </p>
                                <DropdownMenu
                                    align="right"
                                    trigger={<MoreTrigger />}
                                    items={habitMenu(h)}
                                />
                            </div>
                        ))}
                    </Card>
                </section>
            )}
        </div>
    )
}
