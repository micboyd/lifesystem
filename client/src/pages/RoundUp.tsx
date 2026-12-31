import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Alert from '../components/Alert'
import Container from '../components/Container'
import Spinner from '../components/Spinner'
import { AreaRow, Bar, NextAction, NextBlock, PageHero, RowText, SectionTitle, Tag, TickBox } from '../components/Blok'
import { KIND, useYourDay } from '../components/today/Today'
import { useMinutes } from '../components/dashboard/YourDayWidget'
import { useNutritionToday } from '../components/dashboard/useNutritionToday'
import { useSteps } from '../components/dashboard/useSteps'
import { useBudgetToday } from '../components/dashboard/useBudgetToday'
import { useDayEvents } from '../components/dashboard/TodayWidget'
import { loadGoals } from '../components/review/reviewData'
import { useLoaded, type Loaded } from '../components/review/useLoaded'
import { VERDICT } from '../components/goals/verdict'
import { useMoneyHidden } from '../components/useMoneyHidden'
import { useAuth } from '../context/AuthContext'
import { useDataVersion, useInvalidate } from '../context/DataSyncContext'
import { useToast } from '../context/ToastContext'
import { addDays, todayKey } from '../lib/calendar'
import { formatMoney } from '../lib/money'
import { dayLabel } from '../lib/todos'
import { isTask, type DayStep, type YourDay } from '../lib/yourDay'
import { listOverdue, listTodos, updateTodo } from '../services/todos'
import type { GoalView } from '@adminlife/shared/goals/read'
import type { Todo } from '../types'

/**
 * The round-up: one page that gathers the whole day — what's done, what's
 * still open, how the numbers stand, and where every goal is — so nothing
 * slips. Everything is read from what's already recorded; ticking a habit or
 * a to-do here is the same tick as anywhere else.
 */

const COLOR = {
    todos: '#9e9e9e',
    money: '#b58c93',
    steps: '#4f7a63',
    goals: '#7f93ab',
}

const n = (x: number) => Math.round(x).toLocaleString('en-GB')

function longDate(key: string): string {
    const [y, m, d] = key.split('-').map(Number)
    return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
}

export default function RoundUp() {
    useMoneyHidden()
    const today = todayKey()
    const nowMin = useMinutes()
    const { user } = useAuth()
    const { day, toggleHabit } = useYourDay(today, nowMin)
    const tomorrow = useYourDay(addDays(today, 1), nowMin).day
    const tomorrowEvents = useDayEvents(addDays(today, 1))
    const nutrition = useNutritionToday(today)
    const steps = useSteps(today)
    const budget = useBudgetToday(today)
    const goals = useLoaded(loadGoals, today)
    const todos = useTodos(today)

    const stepGoal = user?.settings?.stepGoal || 10000
    const todaySteps = steps.days?.find((d) => d.date === today)?.steps ?? null

    return (
        <Container as="main" className="pb-24 pt-6 sm:pt-10">
            <PageHero
                eyebrow={longDate(today)}
                title="Round-up"
                meta={day && day.total > 0 ? `${day.done} of ${day.total} done` : undefined}
            />
            <p className="mt-2 text-[14px] text-neutral-600 sm:hidden">{longDate(today)}</p>

            <div className="mt-6 sm:mt-8">
                <Headline day={day} todos={todos.list} goals={goals} />
            </div>

            <Section id="numbers" title="The numbers">
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    <Figure
                        label="Calories"
                        value={nutrition.loading ? null : n(nutrition.eaten.calories)}
                        of={nutrition.goals?.calories ? `of ${n(nutrition.goals.calories)}` : 'kcal'}
                        pct={nutrition.goals?.calories ? (nutrition.eaten.calories / nutrition.goals.calories) * 100 : undefined}
                        color={
                            nutrition.goals?.calories && nutrition.eaten.calories > nutrition.goals.calories
                                ? '#8e3b46'
                                : KIND.calories.color
                        }
                        to="/nutrition"
                    />
                    <Figure
                        label="Protein"
                        value={nutrition.loading ? null : n(nutrition.eaten.protein)}
                        of={nutrition.goals?.protein ? `of ${n(nutrition.goals.protein)} g` : 'g'}
                        pct={nutrition.goals?.protein ? (nutrition.eaten.protein / nutrition.goals.protein) * 100 : undefined}
                        color="#8a6440"
                        to="/nutrition"
                    />
                    <Figure
                        label="Steps"
                        value={steps.days === null ? null : todaySteps !== null ? n(todaySteps) : '—'}
                        of={`of ${n(stepGoal)}`}
                        pct={todaySteps !== null ? (todaySteps / stepGoal) * 100 : 0}
                        color={COLOR.steps}
                        to="/walking"
                    />
                    {budget.summary.hasBudgets || budget.loading ? (
                        <Figure
                            label="Spent today"
                            value={budget.loading && !budget.summary.hasBudgets ? null : formatMoney(budget.summary.today.spent, 0)}
                            of={
                                budget.dayOff
                                    ? 'day off budget'
                                    : `${formatMoney(Math.max(0, budget.summary.today.safe), 0)} left`
                            }
                            pct={
                                budget.summary.today.allowance > 0
                                    ? (budget.summary.today.spent / budget.summary.today.allowance) * 100
                                    : 0
                            }
                            color={budget.summary.today.safe < 0 ? '#8e3b46' : COLOR.money}
                            to="/finances/budgets"
                        />
                    ) : (
                        <Figure label="Spent today" value="—" of="No budgets set" pct={0} color={COLOR.money} to="/finances/budgets" />
                    )}
                </div>
            </Section>

            <Section id="areas" title="Across the board">
                <AreaRows day={day} todos={todos.list} budget={budget} />
            </Section>

            <Section id="open" title="Still open">
                <StillOpen day={day} todos={todos} onTickHabit={toggleHabit} today={today} />
            </Section>

            <Section id="goals" title="Goals" aside={<SmallLink to="/goals">All goals</SmallLink>}>
                <Goals goals={goals} today={today} />
            </Section>

            <Section id="tomorrow" title="Tomorrow" aside={<SmallLink to={`/calendar?date=${addDays(today, 1)}`}>Calendar</SmallLink>}>
                <Tomorrow day={tomorrow} events={tomorrowEvents.events.length} />
            </Section>
        </Container>
    )
}

// ─── Loading the to-dos ──────────────────────────────────────────────────────

interface TodosState {
    list: { today: Todo[]; overdue: Todo[] } | null
    failed: boolean
    toggle: (todo: Todo) => void
}

/** Today's top-level to-dos and anything left from earlier, tickable in place. */
function useTodos(today: string): TodosState {
    const version = useDataVersion('todos')
    const invalidate = useInvalidate()
    const toast = useToast()
    const [list, setList] = useState<TodosState['list']>(null)
    const [failed, setFailed] = useState(false)

    useEffect(() => {
        let live = true
        Promise.all([listTodos(today), listOverdue(today)])
            .then(([t, o]) => {
                if (!live) return
                setList({ today: t.filter((x) => !x.parent), overdue: o.filter((x) => !x.parent) })
                setFailed(false)
            })
            .catch(() => live && setFailed(true))
        return () => {
            live = false
        }
    }, [today, version])

    const toggle = useCallback(
        async (todo: Todo) => {
            const flip = (done: boolean) =>
                setList((prev) =>
                    prev && {
                        today: prev.today.map((t) => (t._id === todo._id ? { ...t, done } : t)),
                        overdue: prev.overdue.map((t) => (t._id === todo._id ? { ...t, done } : t)),
                    }
                )
            flip(!todo.done)
            try {
                await updateTodo(todo._id, { done: !todo.done })
                invalidate('todos')
            } catch {
                flip(todo.done)
                toast.error('Couldn’t update that to-do.')
            }
        },
        [invalidate, toast]
    )
    return { list, failed, toggle }
}

// ─── Layout bits ─────────────────────────────────────────────────────────────

function Section({ id, title, aside, children }: { id: string; title: string; aside?: ReactNode; children: ReactNode }) {
    return (
        <section aria-labelledby={id} className="mt-10 sm:mt-12">
            <div className="mb-3.5 flex items-baseline justify-between gap-4">
                <SectionTitle id={id}>{title}</SectionTitle>
                {aside}
            </div>
            {children}
        </section>
    )
}

const SmallLink = ({ to, children }: { to: string; children: ReactNode }) => (
    <Link to={to} className="text-[13px] text-neutral-600 hover:text-neutral-900">
        {children} ›
    </Link>
)

const Chevron = () => (
    <span className="grid h-11 w-6 place-items-center text-neutral-600" aria-hidden="true">
        ›
    </span>
)

const Empty = ({ children }: { children: ReactNode }) => (
    <p className="bg-[#f7f7f7] px-5 py-5 text-neutral-600">{children}</p>
)

const Skeleton = ({ rows = 3 }: { rows?: number }) => (
    <div className="flex flex-col gap-1.5" aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="h-[60px] animate-pulse bg-[#f4f4f4]" />
        ))}
    </div>
)

function Figure({
    label,
    value,
    of,
    pct,
    color,
    to,
}: {
    label: string
    value: ReactNode | null
    of: string
    pct?: number
    color: string
    to: string
}) {
    return (
        <Link to={to} className="flex flex-col gap-2 bg-[#f4f4f4] p-4 no-underline hover:bg-[#ededed] sm:p-5">
            <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-600">{label}</span>
            {value === null ? (
                <span className="block h-[28px] w-20 animate-pulse bg-neutral-200" />
            ) : (
                <span className="text-[24px] leading-none tracking-[-0.03em] sm:text-[30px]">{value}</span>
            )}
            <span className="text-[13px] text-neutral-600">{of}</span>
            {pct !== undefined && <Bar pct={pct} color={color} track="bg-white" />}
        </Link>
    )
}

// ─── The headline ────────────────────────────────────────────────────────────

const isOpen = (s: DayStep) => s.state === 'todo' || s.state === 'missed'

function Headline({
    day,
    todos,
    goals,
}: {
    day: YourDay | null
    todos: TodosState['list']
    goals: Loaded<GoalView[]>
}) {
    if (!day || !todos) return <div className="h-[200px] animate-pulse bg-neutral-200" />

    const openSteps = day.steps.filter((s) => isTask(s) && isOpen(s) && s.kind !== 'calories' && s.kind !== 'protein')
    const openTodos = [...todos.overdue, ...todos.today].filter((t) => !t.done)
    const atRisk = goals.status === 'ready' ? goals.data.filter((g) => g.verdict === 'at_risk' || g.verdict === 'missed') : []
    const left = openSteps.length + openTodos.length

    const parts = [
        openSteps.length > 0 && `${openSteps.length} on the plan`,
        openTodos.length > 0 && `${openTodos.length} to-do${openTodos.length === 1 ? '' : 's'}`,
    ].filter(Boolean)
    const riskLine = atRisk.length > 0 ? `${atRisk.length} goal${atRisk.length === 1 ? '' : 's'} need attention.` : 'Every goal is on track or waiting on data.'

    if (left === 0)
        return (
            <NextBlock
                label="Round-up"
                meta={day.total > 0 ? `${day.done} of ${day.total} done` : undefined}
                title={day.total > 0 ? 'Everything’s done today' : 'Nothing was planned today'}
                body={riskLine}
                actions={
                    <NextAction primary to="/review">
                        Weekly review
                    </NextAction>
                }
            />
        )

    return (
        <NextBlock
            label="Round-up"
            meta={day.total > 0 ? `${day.done} of ${day.total} done` : undefined}
            title={`${left} thing${left === 1 ? '' : 's'} still open`}
            body={`${parts.join(' and ')}. ${riskLine}`}
            actions={
                <>
                    <NextAction
                        primary
                        onClick={() => document.getElementById('open')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                    >
                        See what’s left
                    </NextAction>
                    <NextAction to="/">Today</NextAction>
                </>
            }
        />
    )
}

// ─── Across the board ────────────────────────────────────────────────────────

type Status = { tone: 'done' | 'good' | 'warn' | 'bad' | 'grey'; label: string }

function countStatus(done: number, of: number, missed = 0): Status {
    if (of === 0) return { tone: 'grey', label: 'None' }
    if (done >= of) return { tone: 'done', label: 'Done' }
    if (missed > 0) return { tone: 'bad', label: `${missed} missed` }
    return { tone: 'warn', label: `${of - done} left` }
}

function AreaRows({
    day,
    todos,
    budget,
}: {
    day: YourDay | null
    todos: TodosState['list']
    budget: ReturnType<typeof useBudgetToday>
}) {
    if (!day) return <Skeleton rows={6} />

    const live = day.steps.filter((s) => s.state !== 'handled' && s.state !== 'info')
    const of = (kind: DayStep['kind']) => live.filter((s) => s.kind === kind)
    const done = (list: DayStep[]) => list.filter((s) => s.state === 'done').length
    const missed = (list: DayStep[]) => list.filter((s) => s.state === 'missed').length

    const training = of('training')
    const walks = of('walk')
    const habits = of('habit')
    const weigh = of('weigh')
    // Meals are one step per food; judge by the meal (breakfast, lunch…).
    const mealGroups = new Map<string, DayStep[]>()
    for (const s of of('meal')) mealGroups.set(s.title, [...(mealGroups.get(s.title) ?? []), s])
    const meals = [...mealGroups.values()]
    const mealsDone = meals.filter((g) => g.every((s) => s.state === 'done')).length
    const mealsMissed = meals.filter((g) => g.some((s) => s.state === 'missed')).length
    const calories = of('calories')[0]
    const protein = of('protein')[0]

    const rows: { key: string; color: string; to: string; area: string; title: string; status: Status }[] = []
    if (training.length)
        rows.push({
            key: 'training',
            color: KIND.training.color,
            to: KIND.training.to,
            area: 'Training',
            title: training.map((s) => s.title).join(', '),
            status: countStatus(done(training), training.length, missed(training)),
        })
    if (meals.length || calories || protein) {
        const targetBits = [
            calories && (calories.state === 'over' ? 'calories over' : calories.state === 'done' ? 'calories hit' : null),
            protein && (protein.state === 'done' ? 'protein hit' : 'protein short'),
        ].filter(Boolean)
        rows.push({
            key: 'food',
            color: KIND.meal.color,
            to: KIND.meal.to,
            area: 'Food',
            title: meals.length
                ? `${mealsDone} of ${meals.length} meals eaten${targetBits.length ? ` · ${targetBits.join(', ')}` : ''}`
                : targetBits.join(', ') || 'Targets set',
            status:
                calories?.state === 'over'
                    ? { tone: 'bad', label: 'Over' }
                    : countStatus(mealsDone, meals.length || 1, mealsMissed),
        })
    }
    if (walks.length)
        rows.push({
            key: 'walks',
            color: KIND.walk.color,
            to: KIND.walk.to,
            area: 'Walking',
            title: `${done(walks)} of ${walks.length} walk${walks.length === 1 ? '' : 's'} done`,
            status: countStatus(done(walks), walks.length),
        })
    if (habits.length)
        rows.push({
            key: 'habits',
            color: KIND.habit.color,
            to: KIND.habit.to,
            area: 'Habits',
            title: `${done(habits)} of ${habits.length} habits ticked`,
            status: countStatus(done(habits), habits.length),
        })
    if (weigh.length)
        rows.push({
            key: 'weigh',
            color: KIND.weigh.color,
            to: KIND.weigh.to,
            area: 'Weigh-in',
            title: weigh[0].state === 'done' ? 'Weighed in' : 'Weigh-in due',
            status: countStatus(done(weigh), weigh.length),
        })
    if (todos) {
        const all = todos.today
        const doneTodos = all.filter((t) => t.done).length
        const overdue = todos.overdue.filter((t) => !t.done).length
        rows.push({
            key: 'todos',
            color: COLOR.todos,
            to: '/todos',
            area: 'To-dos',
            title:
                all.length === 0 && overdue === 0
                    ? 'No to-dos today'
                    : `${doneTodos} of ${all.length} done${overdue ? ` · ${overdue} from earlier` : ''}`,
            status: overdue > 0 ? { tone: 'bad', label: `${overdue} overdue` } : countStatus(doneTodos, all.length),
        })
    }
    if (budget.summary.hasBudgets) {
        const { today: t, week } = budget.summary
        rows.push({
            key: 'money',
            color: COLOR.money,
            to: '/finances/budgets',
            area: 'Money',
            title: `${formatMoney(t.spent, 0)} spent today · ${formatMoney(week.safe, 0)} safe for the rest of the week`,
            status: budget.dayOff
                ? { tone: 'grey', label: 'Day off' }
                : t.safe < 0
                  ? { tone: 'bad', label: 'Over' }
                  : { tone: 'good', label: 'On budget' },
        })
    }

    if (rows.length === 0) return <Empty>Nothing on the plan today.</Empty>
    return (
        <div className="flex flex-col gap-1.5">
            {rows.map((r) => (
                <AreaRow key={r.key} color={r.color} to={r.to}>
                    <span className="py-3">
                        <RowText title={r.title} meta={r.area} />
                    </span>
                    <Tag tone={r.status.tone}>{r.status.label}</Tag>
                </AreaRow>
            ))}
        </div>
    )
}

// ─── Still open ──────────────────────────────────────────────────────────────

function StillOpen({
    day,
    todos,
    onTickHabit,
    today,
}: {
    day: YourDay | null
    todos: TodosState
    onTickHabit: (id: string) => void
    today: string
}) {
    if (!day || (!todos.list && !todos.failed)) return <Skeleton />

    const steps = day.steps.filter(
        (s) => isTask(s) && isOpen(s) && s.kind !== 'calories' && s.kind !== 'protein'
    )
    // One row per meal, however many foods are in it.
    const seenMeals = new Set<string>()
    const rows = steps.filter((s) => {
        if (s.kind !== 'meal') return true
        if (seenMeals.has(s.title)) return false
        seenMeals.add(s.title)
        return true
    })
    const openTodos = todos.list ? [...todos.list.overdue, ...todos.list.today].filter((t) => !t.done) : []

    if (rows.length === 0 && openTodos.length === 0 && !todos.failed)
        return <Empty>Nothing left. You’re all caught up.</Empty>

    return (
        <div className="flex flex-col gap-1.5">
            {rows.map((s) => {
                const k = KIND[s.kind]
                const meta = [k.area, s.part && s.part[0].toUpperCase() + s.part.slice(1), s.state === 'missed' ? 'Skipped' : null]
                    .filter(Boolean)
                    .join(' · ')
                return s.habitId ? (
                    <AreaRow key={s.id} color={k.color} cols="grid-cols-[5px_minmax(0,1fr)_auto]">
                        <span className="py-3">
                            <RowText title={s.title} meta={meta} />
                        </span>
                        <TickBox done={false} label={`Mark ${s.title} done`} onToggle={() => onTickHabit(s.habitId!)} />
                    </AreaRow>
                ) : (
                    <AreaRow key={s.id} color={k.color} to={s.to ?? k.to}>
                        <span className="py-3">
                            <RowText title={s.title} meta={meta} />
                        </span>
                        <Chevron />
                    </AreaRow>
                )
            })}
            {openTodos.map((t) => (
                <AreaRow key={t._id} color={COLOR.todos} cols="grid-cols-[5px_minmax(0,1fr)_auto]">
                    <span className="py-3">
                        <RowText
                            title={t.text}
                            meta={['To-do', t.date < today ? `from ${dayLabel(t.date, today)}` : null, t.flagged ? 'Flagged' : null]
                                .filter(Boolean)
                                .join(' · ')}
                        />
                    </span>
                    <TickBox done={t.done} label={`Mark ${t.text} done`} onToggle={() => todos.toggle(t)} />
                </AreaRow>
            ))}
            {todos.failed && (
                <p role="status" className="text-[13px] text-neutral-600">
                    Your to-dos didn’t load, so they aren’t listed here.
                </p>
            )}
        </div>
    )
}

// ─── Goals ───────────────────────────────────────────────────────────────────

const VERDICT_ORDER: GoalView['verdict'][] = ['missed', 'at_risk', 'on_track', 'no_data', 'done']

/** What's next for a goal: its next unmet checkpoint, else its own date. */
function nextStep(g: GoalView, today: string): string | null {
    const cp = g.checkpoints
        .filter((c) => c.state !== 'met' && c.due >= today)
        .sort((a, b) => a.due.localeCompare(b.due))[0]
    if (cp) return `Next: ${cp.target && !cp.target.startsWith(cp.label) ? `${cp.label}, ${cp.target}` : cp.label} · ${dayLabel(cp.due, today)}`
    if (g.due && g.due >= today) return `Due ${dayLabel(g.due, today)}`
    return null
}

function Goals({ goals, today }: { goals: Loaded<GoalView[]>; today: string }) {
    if (goals.status === 'loading')
        return (
            <div className="grid place-items-center py-10">
                <Spinner />
            </div>
        )
    if (goals.status === 'failed')
        return <Alert variant="danger">Couldn’t load your goals. Please try again shortly.</Alert>
    if (goals.data.length === 0) return <Empty>No active goals.</Empty>

    const sorted = [...goals.data].sort(
        (a, b) =>
            VERDICT_ORDER.indexOf(a.verdict) - VERDICT_ORDER.indexOf(b.verdict) ||
            (a.due ?? '9999').localeCompare(b.due ?? '9999')
    )
    return (
        <div className="flex flex-col gap-1.5">
            {sorted.map((g) => {
                const v = VERDICT[g.verdict]
                const next = nextStep(g, today)
                return (
                    <AreaRow
                        key={g.id}
                        color={COLOR.goals}
                        to={g.model === 'life' ? `/goals/${g.id}` : '/fitness?tab=goals'}
                        cols="grid-cols-[5px_minmax(0,1fr)_auto]"
                    >
                        <span className="flex min-w-0 flex-col gap-1.5 py-3.5">
                            <span className="flex items-baseline justify-between gap-3">
                                <span className="line-clamp-2 font-medium leading-snug">{g.name}</span>
                                <span className="shrink-0 text-[13px] text-neutral-600">{Math.round(g.progress_pct)}%</span>
                            </span>
                            <Bar pct={g.progress_pct} color={g.verdict === 'at_risk' || g.verdict === 'missed' ? '#c2a35c' : '#111111'} track="bg-white" />
                            <span className="block text-[13px] leading-snug text-neutral-600">
                                {[
                                    g.best && g.target ? `${g.best} → ${g.target}` : g.target !== g.name ? g.target : null,
                                    g.reason,
                                ]
                                    .filter(Boolean)
                                    .join(' · ')}
                            </span>
                            {next && <span className="block text-[12px] text-neutral-600">{next}</span>}
                        </span>
                        <Tag tone={v.tone}>{v.label}</Tag>
                    </AreaRow>
                )
            })}
        </div>
    )
}

// ─── Tomorrow ────────────────────────────────────────────────────────────────

function Tomorrow({ day, events }: { day: YourDay | null; events: number }) {
    if (!day) return <Skeleton rows={1} />
    const live = day.steps.filter((s) => s.state !== 'handled' && s.state !== 'info')
    const training = live.filter((s) => s.kind === 'training')
    const meals = new Set(live.filter((s) => s.kind === 'meal').map((s) => s.title)).size
    const habits = live.filter((s) => s.kind === 'habit').length
    const walks = live.filter((s) => s.kind === 'walk').length
    const weigh = live.some((s) => s.kind === 'weigh')

    const bits = [
        events > 0 && `${events} event${events === 1 ? '' : 's'}`,
        training.length > 0 && training.map((s) => s.title).join(', '),
        walks > 0 && `${walks} walk${walks === 1 ? '' : 's'}`,
        meals > 0 && `${meals} meal${meals === 1 ? '' : 's'} planned`,
        habits > 0 && `${habits} habit${habits === 1 ? '' : 's'}`,
        weigh && 'weigh-in',
    ].filter(Boolean) as string[]

    if (bits.length === 0) return <Empty>Nothing planned yet for tomorrow.</Empty>
    return <p className="bg-[#f7f7f7] px-5 py-5 leading-relaxed text-neutral-800">{bits.join(' · ')}</p>
}
