import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowButton, BarButton, CAPS, Eyebrow } from '../components/Blok'
import DatePicker from '../components/DatePicker'
import DropdownMenu, { type MenuEntry } from '../components/DropdownMenu'
import EmptyState from '../components/EmptyState'
import ConfirmModal from '../components/ConfirmModal'
import PillToggle from '../components/PillToggle'
import Slider from '../components/Slider'
import Spinner from '../components/Spinner'
import HabitRow from '../components/goals/HabitRow'
import HabitModal from '../components/goals/HabitModal'
import MilestoneList from '../components/goals/MilestoneList'
import AddLine from '../components/goals/AddLine'
import TierField from '../components/goals/TierField'
import EntryDrawer from '../components/goals/EntryDrawer'
import Input from '../components/Input'
import { measureProgress } from '@adminlife/shared/judging/goals'
import { readTier } from '@adminlife/shared/goals/tiers'
import { formatDateShort } from '../lib/calendar'
import { SectionLabel, deadlineLabel, deadlineTone } from '../components/goals/ui'
import { useGoalsData } from '../components/goals/useGoalsData'
import { updateGoal } from '../services/goals'
import { daysUntil, formatTargetDate } from '../lib/daysUntil'
import { lastDays } from '../lib/habitSystem'
import type { Goal, HabitDef } from '../types'

const DOT_DAYS = 14

type Confirm = { kind: 'goal' } | { kind: 'habit'; habit: HabitDef }

/**
 * One goal as a page you work in, like a day of to-dos: the title and date
 * edit in place, milestones are a list you tick and add to, and the habits
 * that feed it are ticked right here. The strip above moves between goals.
 */
export default function GoalPage() {
    const { id } = useParams<{ id: string }>()
    const navigate = useNavigate()
    const data = useGoalsData()
    const { today, goals, habits, loading, done, busy, replaceGoal } = data
    const goal = goals.find((g) => g._id === id) ?? null
    const activeGoals = goals.filter((g) => g.status === 'active')
    const index = activeGoals.findIndex((g) => g._id === id)

    const [habitEditor, setHabitEditor] = useState<HabitDef | null>(null)
    const [confirm, setConfirm] = useState<Confirm | null>(null)

    if (loading) {
        return (
            <div className="grid place-items-center py-24">
                <Spinner />
            </div>
        )
    }

    if (!goal) {
        return (
            <div className="mx-auto max-w-[1360px] px-5 pb-24 pt-10 sm:px-10">
                <EmptyState
                    icon="fa-solid fa-bullseye"
                    title="Goal not found"
                    description="It may have been deleted."
                    action={<BarButton to="/goals">All goals</BarButton>}
                />
            </div>
        )
    }

    const go = (g: Goal) => navigate(`/goals/${g._id}`)
    const days = goal.targetDate ? daysUntil(goal.targetDate, today) : null
    const linked = goal.linkedHabits
        .map((hid) => habits.find((h) => h._id === hid))
        .filter((h): h is HabitDef => !!h && h.active)
    const linkable = habits.filter((h) => h.active && !goal.linkedHabits.includes(h._id))

    const goalMenu: MenuEntry[] = [
        ...(goal.status === 'active'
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
              ]),
        'divider',
        {
            label: 'Delete goal',
            icon: 'fa-solid fa-trash-can',
            danger: true,
            onClick: () => setConfirm({ kind: 'goal' }),
        },
    ]

    function habitMenu(habit: HabitDef): MenuEntry[] {
        return [
            { label: 'Edit', icon: 'fa-solid fa-pen', onClick: () => setHabitEditor(habit) },
            {
                label: 'Unlink from this goal',
                icon: 'fa-solid fa-link-slash',
                onClick: () => data.linkHabit(goal!, habit._id, false),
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

    async function addHabit(name: string) {
        const habit = await data.saveHabit(
            { name, description: '', icon: undefined, part: undefined, goalIds: [] },
            null
        )
        await data.linkHabit(goal!, habit._id, true)
    }

    async function handleConfirm() {
        if (!confirm) return
        if (confirm.kind === 'goal') {
            await data.removeGoal(goal!)
            navigate('/goals')
        } else {
            await data.removeHabit(confirm.habit)
        }
        setConfirm(null)
    }

    return (
        <div className="mx-auto max-w-[1360px] px-5 pb-24 pt-6 sm:px-10 sm:pt-8">
            {/* Header: what it is and when it's due, both editable in place. */}
            <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
                <div className="min-w-0 flex-1 basis-full sm:basis-0">
                    <Eyebrow>
                        <Link to="/goals" className="hover:text-neutral-900">
                            Goals
                        </Link>
                        {index >= 0 && ` · ${index + 1} of ${activeGoals.length}`}
                        {goal.status === 'completed' && ' · Achieved'}
                        {goal.status === 'abandoned' && ' · Dropped'}
                    </Eyebrow>
                    <div className="mt-2 flex items-start gap-5">
                        <GoalTitle key={goal._id} goal={goal} onChange={replaceGoal} />
                        {activeGoals.length > 1 && index >= 0 && (
                            <div className="mt-1 flex shrink-0 gap-1.5 sm:mt-2">
                                <ArrowButton
                                    dir="prev"
                                    label="Previous goal"
                                    onClick={() =>
                                        go(
                                            activeGoals[
                                                (index - 1 + activeGoals.length) %
                                                    activeGoals.length
                                            ]
                                        )
                                    }
                                />
                                <ArrowButton
                                    dir="next"
                                    label="Next goal"
                                    onClick={() =>
                                        go(activeGoals[(index + 1) % activeGoals.length])
                                    }
                                />
                            </div>
                        )}
                    </div>
                    {goal.targetDate && days !== null && (
                        <p className="mt-2 text-[13px]">
                            <span className="text-neutral-600">
                                Target {formatTargetDate(goal.targetDate)}
                            </span>
                            <span className={`ml-1.5 font-semibold ${deadlineTone(days)}`}>
                                · {deadlineLabel(days)}
                            </span>
                        </p>
                    )}
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
                    <DatePicker
                        value={goal.targetDate ?? null}
                        onChange={async (v) =>
                            replaceGoal(
                                await updateGoal(goal._id, {
                                    targetDate: typeof v === 'string' ? v : '',
                                })
                            )
                        }
                        displayLabel={goal.targetDate ? 'Change target date' : 'Set a target date'}
                        placeholder="No deadline"
                        look="button"
                    />
                    <DropdownMenu
                        align="right"
                        size="large"
                        items={goalMenu}
                        trigger={
                            <button
                                type="button"
                                aria-label="Goal options"
                                className="grid h-11 w-11 place-items-center bg-[#f4f4f4] hover:bg-[#ebebeb] lg:h-10 lg:w-10"
                            >
                                <i
                                    className="fa-solid fa-ellipsis text-[14px]"
                                    aria-hidden="true"
                                />
                            </button>
                        }
                    />
                </div>
            </div>

            {/* Every active goal: its progress at a glance; tap one to open it. */}
            {activeGoals.length > 1 && (
                <nav
                    aria-label="Active goals"
                    className="mt-6 grid auto-cols-[minmax(150px,1fr)] grid-flow-col gap-[2px] overflow-x-auto bg-[#ededed] p-[2px] sm:mt-8"
                >
                    {activeGoals.map((g) => {
                        const on = g._id === goal._id
                        return (
                            <Link
                                key={g._id}
                                to={`/goals/${g._id}`}
                                aria-current={on ? 'page' : undefined}
                                className={`flex min-h-[84px] flex-col justify-between gap-2 px-3 py-2 ${
                                    on ? 'bg-neutral-900 text-white' : 'bg-white hover:bg-[#fafafa]'
                                }`}
                            >
                                <span className="line-clamp-2 text-[13px] leading-snug">
                                    {g.title}
                                </span>
                                <span>
                                    <span
                                        className={`block h-1 w-full ${on ? 'bg-white/20' : 'bg-[#ededed]'}`}
                                    >
                                        <span
                                            className={`block h-full ${on ? 'bg-white' : 'bg-neutral-900'}`}
                                            style={{ width: `${Math.min(100, g.progress)}%` }}
                                        />
                                    </span>
                                    <span
                                        className={`${CAPS} mt-1.5 block text-[10px] ${on ? 'text-white/70' : 'text-neutral-600'}`}
                                    >
                                        {g.progress}%
                                    </span>
                                </span>
                            </Link>
                        )
                    })}
                </nav>
            )}

            {goal.status !== 'active' && (
                <div className="mt-6 flex flex-wrap items-center justify-between gap-3 bg-[#f4f4f4] px-4 py-3 text-[14px]">
                    <span>
                        {goal.status === 'completed'
                            ? 'You achieved this one. It stays here for the record.'
                            : 'You dropped this one. Bring it back any time.'}
                    </span>
                    <BarButton line onClick={() => data.setGoalStatus(goal, 'active')}>
                        Make active again
                    </BarButton>
                </div>
            )}

            <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-16">
                <div className="flex min-w-0 flex-col gap-12">
                    <section>
                        <div className="mb-2 flex items-baseline justify-between gap-3">
                            <SectionLabel>Milestones</SectionLabel>
                            {goal.milestones.length > 0 && (
                                <span className="text-[12px] tabular-nums text-neutral-600">
                                    {goal.milestones.filter((m) => m.completed).length} of{' '}
                                    {goal.milestones.length} done
                                </span>
                            )}
                        </div>
                        <MilestoneList goal={goal} onChange={replaceGoal} />
                    </section>

                    <section>
                        <div className="mb-2 flex items-baseline justify-between gap-3">
                            <SectionLabel>Daily habits</SectionLabel>
                            {linkable.length > 0 && (
                                <DropdownMenu
                                    align="right"
                                    items={linkable.map((h) => ({
                                        label: h.name,
                                        onClick: () => data.linkHabit(goal, h._id, true),
                                    }))}
                                    trigger={
                                        <button
                                            type="button"
                                            className="text-[12px] text-neutral-600 underline underline-offset-4 hover:text-neutral-900"
                                        >
                                            Link an existing habit
                                        </button>
                                    }
                                />
                            )}
                        </div>
                        {linked.length === 0 && (
                            <p className="border-b border-hairline py-3 text-[14px] text-neutral-500">
                                Nothing feeding this yet. What will you do each day to get there?
                            </p>
                        )}
                        <div className="flex flex-col gap-[2px]">
                            {linked.map((h) => (
                                <HabitRow
                                    key={h._id}
                                    habit={h}
                                    done={done.get(h._id)}
                                    days={lastDays(today, DOT_DAYS)}
                                    today={today}
                                    busy={busy.has(h._id)}
                                    onToggle={() => data.toggle(h)}
                                    menu={habitMenu(h)}
                                />
                            ))}
                        </div>
                        <AddLine placeholder="Add a daily habit…" onAdd={addHabit} />
                    </section>
                </div>

                <aside className="flex flex-col gap-12">
                    <TierField
                        key={`tier-${goal._id}`}
                        value={readTier(goal.goalTier)}
                        onChange={async (goalTier) => replaceGoal(await updateGoal(goal._id, { goalTier }))}
                        goal={{ id: goal._id, name: goal.title, active: goal.status === 'active' }}
                    />
                    <NumberPanel key={`num-${goal._id}`} goal={goal} onChange={replaceGoal} />
                    {!goal.measure && (
                        <ProgressPanel
                            key={goal._id}
                            goal={goal}
                            habits={habits}
                            onChange={replaceGoal}
                        />
                    )}
                    <GoalNotes key={`notes-${goal._id}`} goal={goal} onChange={replaceGoal} />
                </aside>
            </div>

            {habitEditor && (
                <HabitModal
                    habit={habitEditor}
                    goals={goals}
                    onClose={() => setHabitEditor(null)}
                    onSave={async (draft) => {
                        await data.saveHabit(draft, habitEditor)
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
                        ? `"${goal.title}" and its milestones will be gone. Its habits stay.`
                        : confirm
                          ? `"${confirm.habit.name}" and every tick it has will be gone. Archive it instead to keep the history.`
                          : ''
                }
                confirmLabel="Delete"
                onConfirm={handleConfirm}
                onClose={() => setConfirm(null)}
            />
        </div>
    )
}

/** The page title; click it to rename. */
function GoalTitle({ goal, onChange }: { goal: Goal; onChange: (g: Goal) => void }) {
    const [editing, setEditing] = useState(false)
    const [draft, setDraft] = useState(goal.title)
    const cls = 'text-[30px] font-normal leading-[1.1] tracking-[-0.03em] sm:text-[48px]'

    async function save() {
        setEditing(false)
        const title = draft.trim()
        if (!title || title === goal.title) {
            setDraft(goal.title)
            return
        }
        onChange(await updateGoal(goal._id, { title }))
    }

    if (editing) {
        return (
            <input
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={save}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') void save()
                    if (e.key === 'Escape') {
                        setDraft(goal.title)
                        setEditing(false)
                    }
                }}
                aria-label="Goal title"
                className={`${cls} min-w-0 flex-1 border-b border-neutral-900 bg-transparent outline-none`}
            />
        )
    }
    return (
        <h1 className={`${cls} min-w-0 flex-1 break-words`}>
            <button
                type="button"
                onClick={() => {
                    setDraft(goal.title)
                    setEditing(true)
                }}
                title="Rename"
                className="text-left hover:underline hover:decoration-neutral-300 hover:underline-offset-8"
            >
                {goal.title}
            </button>
        </h1>
    )
}

/** How it's going, read from habits or set by hand. */
function ProgressPanel({
    goal,
    habits,
    onChange,
}: {
    goal: Goal
    habits: HabitDef[]
    onChange: (g: Goal) => void
}) {
    // The slider fires on every step of a drag; save once it settles.
    const [pending, setPending] = useState<number | null>(null)
    useEffect(() => {
        if (pending === null) return
        const t = setTimeout(() => {
            updateGoal(goal._id, { progress: pending }).then((g) => {
                onChange(g)
                setPending(null)
            })
        }, 400)
        return () => clearTimeout(t)
    }, [pending, goal._id, onChange])

    const fromHabits = goal.progressMode === 'auto' && !!goal.derived
    const value = pending ?? goal.progress
    const nameOf = (id: string) => habits.find((h) => h._id === id)?.name

    return (
        <section>
            <SectionLabel className="mb-3">Progress</SectionLabel>
            <p className="text-[48px] leading-none tracking-[-0.03em] tabular-nums">
                {value}
                <span className="ml-1 text-[20px] text-neutral-500">%</span>
            </p>
            <p className="mt-1 text-[13px] text-neutral-600">
                {fromHabits ? 'Consistency on the habits' : 'Done, by your reckoning'}
            </p>
            <div
                className="mt-4 h-1 w-full bg-[#ededed]"
                role="progressbar"
                aria-valuenow={value}
                aria-valuemin={0}
                aria-valuemax={100}
            >
                <div
                    className="h-full bg-neutral-900 transition-all"
                    style={{ width: `${Math.min(100, value)}%` }}
                />
            </div>

            {goal.linkedHabits.length > 0 && (
                <PillToggle
                    label="Progress source"
                    value={goal.progressMode}
                    onChange={async (mode) =>
                        onChange(await updateGoal(goal._id, { progressMode: mode }))
                    }
                    options={[
                        { value: 'auto', label: 'From habits' },
                        { value: 'manual', label: 'Set by hand' },
                    ]}
                    className="mt-5"
                />
            )}

            {fromHabits ? (
                <div className="mt-4 flex flex-col gap-2">
                    {goal.derived!.habits.map((d) => (
                        <div key={d.habit} className="flex items-center gap-3 text-[13px]">
                            <span className="min-w-0 flex-1 truncate text-neutral-700">
                                {nameOf(d.habit) ?? 'Removed habit'}
                            </span>
                            <span className="tabular-nums text-neutral-500">
                                {d.completedDays}/{goal.derived!.elapsedDays}d
                            </span>
                            <span className="w-10 text-right font-semibold tabular-nums">
                                {Math.round(d.rate * 100)}%
                            </span>
                        </div>
                    ))}
                    <p className="mt-1 text-[12px] text-neutral-500">
                        How consistently the habits have been done, not whether the goal is met.
                        Milestones are for that.
                    </p>
                </div>
            ) : (
                <div className="mt-5">
                    <Slider min={0} max={100} step={5} value={value} onChange={setPending} />
                </div>
            )}
        </section>
    )
}

/** Why it matters: free notes, saved when you click away. */
function GoalNotes({ goal, onChange }: { goal: Goal; onChange: (g: Goal) => void }) {
    const [text, setText] = useState(goal.description ?? '')
    return (
        <section>
            <SectionLabel className="mb-3">Why it matters</SectionLabel>
            <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onBlur={async () => {
                    if (text.trim() === (goal.description ?? '')) return
                    onChange(await updateGoal(goal._id, { description: text }))
                }}
                placeholder="What getting there will change, how you'll know…"
                rows={Math.max(4, text.split('\n').length + 1)}
                className="w-full resize-y bg-[#f7f7f7] px-3 py-2.5 text-[14px] leading-relaxed outline-none focus:shadow-[inset_0_0_0_1px_#111111]"
            />
        </section>
    )
}

/**
 * A number to reach, such as £ raised or app users: entries are the running
 * total on a day, and the goal is as far along as the latest one.
 */
function NumberPanel({ goal, onChange }: { goal: Goal; onChange: (g: Goal) => void }) {
    const [adding, setAdding] = useState(false)
    const [setting, setSetting] = useState(false)
    const [unit, setUnit] = useState(goal.measure?.unit ?? '')
    const [start, setStart] = useState(String(goal.measure?.start ?? 0))
    const [target, setTarget] = useState(goal.measure ? String(goal.measure.target) : '')
    const [error, setError] = useState<string | null>(null)
    const m = goal.measure

    async function saveMeasure(clear = false) {
        if (clear) {
            onChange(await updateGoal(goal._id, { measure: null }))
            setSetting(false)
            return
        }
        const s = Number(start)
        const t = Number(target)
        if (!unit.trim() || !Number.isFinite(s) || !target.trim() || !Number.isFinite(t)) {
            setError('Give a unit, a starting figure and a target.')
            return
        }
        onChange(
            await updateGoal(goal._id, { measure: { unit: unit.trim(), start: s, target: t } })
        )
        setSetting(false)
        setError(null)
    }

    if (setting) {
        return (
            <section>
                <SectionLabel className="mb-3">A number to reach</SectionLabel>
                <div className="flex flex-col gap-3">
                    <Input
                        label="Unit"
                        placeholder="e.g. £ or users"
                        value={unit}
                        onChange={(e) => setUnit(e.target.value)}
                    />
                    <div className="grid grid-cols-2 gap-3">
                        <Input
                            label="Starting at"
                            type="number"
                            inputMode="decimal"
                            step="any"
                            value={start}
                            onChange={(e) => setStart(e.target.value)}
                        />
                        <Input
                            label="Target"
                            type="number"
                            inputMode="decimal"
                            step="any"
                            value={target}
                            onChange={(e) => setTarget(e.target.value)}
                        />
                    </div>
                    {error && (
                        <p role="alert" className="text-[13px] text-red-700">
                            {error}
                        </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                        <BarButton solid onClick={() => void saveMeasure()}>
                            Save
                        </BarButton>
                        <BarButton line onClick={() => setSetting(false)}>
                            Cancel
                        </BarButton>
                        {m && (
                            <BarButton line onClick={() => void saveMeasure(true)}>
                                Stop tracking a number
                            </BarButton>
                        )}
                    </div>
                </div>
            </section>
        )
    }

    if (!m) {
        return (
            <section>
                <SectionLabel className="mb-3">A number to reach</SectionLabel>
                <p className="text-[13px] text-neutral-600">
                    For a goal with a figure, such as £ raised. Its progress then comes from the
                    entries you add.
                </p>
                <div className="mt-3">
                    <BarButton line onClick={() => setSetting(true)}>
                        Track a number
                    </BarButton>
                </div>
            </section>
        )
    }

    const p = measureProgress(m)
    const fmt = (n: number) =>
        m.unit === '£' ? `£${n.toLocaleString('en-GB')}` : `${n.toLocaleString('en-GB')} ${m.unit}`
    return (
        <section>
            <SectionLabel className="mb-3">Progress</SectionLabel>
            <p className="text-[48px] leading-none tracking-[-0.03em] tabular-nums">
                {p.pct}
                <span className="ml-1 text-[20px] text-neutral-500">%</span>
            </p>
            <p className="mt-1 text-[13px] text-neutral-600">
                {p.latest === null
                    ? `Nothing logged yet · target ${fmt(m.target)}`
                    : `${fmt(p.latest)} of ${fmt(m.target)} · ${formatDateShort(p.latestOn!)}`}
            </p>
            <div
                className="mt-4 h-1 w-full bg-[#ededed]"
                role="progressbar"
                aria-valuenow={p.pct}
                aria-valuemin={0}
                aria-valuemax={100}
            >
                <div className="h-full bg-neutral-900" style={{ width: `${p.pct}%` }} />
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
                <BarButton solid onClick={() => setAdding(true)}>
                    Add entry
                </BarButton>
                <BarButton line onClick={() => setSetting(true)}>
                    Change the number
                </BarButton>
            </div>
            <EntryDrawer
                open={adding}
                goalId={goal._id}
                title={goal.title}
                unit={m.unit}
                entries={m.entries}
                onClose={() => setAdding(false)}
                onSaved={onChange}
            />
        </section>
    )
}
