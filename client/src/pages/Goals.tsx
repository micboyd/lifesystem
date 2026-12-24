import { BarButton, FigureStrip, PageHero } from '../components/Blok'
import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Container from '../components/Container'
import { Card } from '../components/Card'
import Spinner from '../components/Spinner'
import Tabs from '../components/Tabs'
import EmptyState from '../components/EmptyState'
import ConfirmModal from '../components/ConfirmModal'
import DropdownMenu, { type MenuEntry } from '../components/DropdownMenu'
import SystemCard from '../components/goals/SystemCard'
import HabitRow from '../components/goals/HabitRow'
import HabitModal from '../components/goals/HabitModal'
import AddLine from '../components/goals/AddLine'
import AllGoalsList from '../components/goals/AllGoalsList'
import FitnessGoalsPanel from '../components/goals/FitnessGoalsPanel'
import { useGoalsData } from '../components/goals/useGoalsData'
import { MoreTrigger, SectionLabel } from '../components/goals/ui'
import { createGoal } from '../services/goals'
import { iconForHabit } from '../lib/habitIcons'
import { buildSystems, lastDays, streakFor } from '../lib/habitSystem'
import type { Goal, HabitDef } from '../types'

const DOT_DAYS = 14
const TABS = ['Active', 'By date', 'Done'] as const
type Tab = (typeof TABS)[number]

type Confirm = { kind: 'goal'; goal: Goal } | { kind: 'habit'; habit: HabitDef }

/**
 * Habits and the goals they build toward, as systems: each goal sits beside the
 * daily habits that feed it, and today's ticks happen right there in the row.
 */
export default function Goals() {
    const navigate = useNavigate()
    const data = useGoalsData()
    const { today, goals, habits, loading, done, busy } = data
    const [tab, setTab] = useState<Tab>('Active')
    const [habitEditor, setHabitEditor] = useState<{
        habit: HabitDef | null
        presetGoalIds: string[]
    } | null>(null)
    const [confirm, setConfirm] = useState<Confirm | null>(null)
    const newGoalRef = useRef<HTMLInputElement>(null)

    const days = useMemo(() => lastDays(today, DOT_DAYS), [today])
    const systems = useMemo(() => buildSystems(goals, habits), [goals, habits])
    const activeHabits = habits.filter((h) => h.active)
    const doneToday = activeHabits.filter((h) => done.get(h._id)?.has(today)).length
    const bestStreak = Math.max(0, ...activeHabits.map((h) => streakFor(done.get(h._id), today)))
    const activeGoals = goals.filter((g) => g.status === 'active')
    const finishedGoals = goals.filter((g) => g.status !== 'active')
    const archivedHabits = habits.filter((h) => !h.active)
    const open = (g: Goal) => navigate(`/goals/${g._id}`)

    /** A new goal starts as just a title; everything else is filled in on its page. */
    async function addGoal(title: string) {
        const created = await createGoal({ title, progressMode: 'manual' })
        data.setGoals((prev) => [created, ...prev])
        open(created)
    }

    function startNewGoal() {
        setTab('Active')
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
            <BarButton solid onClick={startNewGoal}>
                New goal
            </BarButton>
        </>
    )

    return (
        <Container as="main" className="py-10">
            <PageHero
                eyebrow={`${activeGoals.length} active ${activeGoals.length === 1 ? 'goal' : 'goals'} · ${activeHabits.length} ${activeHabits.length === 1 ? 'habit' : 'habits'}`}
                title="Goals and habits"
                actions={actions}
            />
            <div className="mt-4 flex flex-wrap gap-2 sm:hidden">{actions}</div>
            <div className="mb-6 sm:mb-8" />

            {loading ? (
                <div className="grid place-items-center py-20">
                    <Spinner />
                </div>
            ) : (
                <>
                    {/* Today at a glance */}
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
                                    value: String(activeGoals.length),
                                    note: 'In progress',
                                },
                            ]}
                        />
                    </div>

                    <Tabs
                        tabs={[...TABS]}
                        value={tab}
                        onChange={(t) => setTab(t as Tab)}
                        className="mb-6"
                    />

                    {tab === 'Active' ? (
                        <>
                            <div className="mb-8 max-w-3xl">
                                <AddLine
                                    placeholder="Add a goal…"
                                    onAdd={addGoal}
                                    inputRef={newGoalRef}
                                />
                                <p className="mt-2 hidden text-[12px] text-neutral-500 sm:block">
                                    Enter to add it and open its page, where milestones, habits and
                                    the date go.
                                </p>
                            </div>
                            {systems.length === 0 ? (
                                <EmptyState
                                    icon="fa-solid fa-diagram-project"
                                    title="Nothing set up yet"
                                    description="Start with a goal above and the daily habits that get you there, or just a habit."
                                />
                            ) : (
                                <div className="flex flex-col gap-5">
                                    {systems.map(({ goal, habits: own }) => (
                                        <SystemCard
                                            key={goal?._id ?? 'standalone'}
                                            goal={goal}
                                            today={today}
                                            habitCount={own.length}
                                            onOpenGoal={goal ? () => open(goal) : undefined}
                                            onAddHabit={() =>
                                                setHabitEditor({
                                                    habit: null,
                                                    presetGoalIds: goal ? [goal._id] : [],
                                                })
                                            }
                                            goalMenu={goal ? goalMenu(goal) : undefined}
                                        >
                                            {own.map((h) => (
                                                <HabitRow
                                                    key={h._id}
                                                    habit={h}
                                                    done={done.get(h._id)}
                                                    days={days}
                                                    today={today}
                                                    busy={busy.has(h._id)}
                                                    onToggle={() => data.toggle(h)}
                                                    menu={habitMenu(h)}
                                                />
                                            ))}
                                        </SystemCard>
                                    ))}
                                </div>
                            )}
                        </>
                    ) : tab === 'By date' ? (
                        <>
                            <p className="mb-4 max-w-3xl text-[13px] text-neutral-600">
                                Every goal here and on the Fitness page, soonest due first.
                            </p>
                            <AllGoalsList />
                        </>
                    ) : (
                        <DoneTab
                            goals={finishedGoals}
                            habits={archivedHabits}
                            goalMenu={goalMenu}
                            habitMenu={archivedHabitMenu}
                        />
                    )}

                    {tab !== 'By date' && <FitnessGoalsPanel />}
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
