import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { useDataVersion, useInvalidate } from '../../context/DataSyncContext'
import {
    addDays,
    eventCoversAllDay,
    eventCoversSlot,
    isPartPast,
    todayKey,
} from '../../lib/calendar'
import { useDayEvents } from '../dashboard/TodayWidget'
import { walkDayItems } from '../../lib/walking'
import {
    yourDay,
    isTask,
    DAY_PARTS,
    type DayPart,
    type DayStep,
    type StepKind,
    type YourDay,
} from '../../lib/yourDay'
import { checkHabit, uncheckHabit } from '../../services/habits'
import { listPlanEntries } from '../../services/fitnessPlan'
import { listPlanEntries as listMealPlanEntries } from '../../services/mealPlan'
import { listEvents } from '../../services/events'
import { listWalks } from '../../services/walks'
import { listDaysUntil } from '../../services/daysUntil'
import { listReminders } from '../../services/reminders'
import { listBirthdays } from '../../services/birthdays'
import { upcomingBirthdays } from '../../lib/birthdays'
import { daysUntil } from '../../lib/daysUntil'
import { fetchForecast, weatherInfo, type Forecast } from '../../lib/weather'
import { useDayRecords, useMinutes } from '../dashboard/YourDayWidget'
import { useNutritionToday } from '../dashboard/useNutritionToday'
import { useBudgetToday } from '../dashboard/useBudgetToday'
import { useSteps } from '../dashboard/useSteps'
import { useCaloriesBurned } from '../dashboard/useCaloriesBurned'
import { BedtimeWidget, useBedtime } from '../dashboard/BedtimeWidget'
import type { Bedtime } from '../../lib/bedtime'
import { AreaRow, CAPS, DoneTick, FigureStrip, NextAction, RowText, TickBox } from '../Blok'
import type { Birthday, DaysUntilItem, Event, Part, Reminder } from '../../types'
import TodoSnapshot from '../todos/TodoSnapshot'

/* AdminLife 3.0 Today. The day's progress, the one next thing in black, the
   numbers that matter, what's left today, a peek at tomorrow, and a single grey
   context panel beside it (safe to spend, weather, weight, steps, countdowns). */

const PART_LABEL = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' } as const

export const KIND: Record<
    StepKind,
    { area: string; color: string; tint: string; to: string; action: string }
> = {
    weigh: {
        area: 'Health',
        color: '#8c9bb5',
        tint: '#d5dae3',
        to: '/fitness?tab=body',
        action: 'Weigh in',
    },
    training: {
        area: 'Fitness',
        color: '#a08cb5',
        tint: '#d5cce0',
        to: '/fitness',
        action: 'Start session',
    },
    rest: {
        area: 'Fitness',
        color: '#a08cb5',
        tint: '#d5cce0',
        to: '/fitness',
        action: 'Open the planner',
    },
    walk: {
        area: 'Walking',
        color: '#8fa79a',
        tint: '#c9d6ce',
        to: '/walking',
        action: 'Start walk',
    },
    meal: {
        area: 'Nutrition',
        color: '#b5a08c',
        tint: '#e0d6cb',
        to: '/nutrition',
        action: 'Open meals',
    },
    protein: {
        area: 'Nutrition',
        color: '#b5a08c',
        tint: '#e0d6cb',
        to: '/nutrition',
        action: 'Open meals',
    },
    calories: {
        area: 'Nutrition',
        color: '#b5a08c',
        tint: '#e0d6cb',
        to: '/nutrition',
        action: 'Open meals',
    },
    habit: {
        area: 'Habit',
        color: '#9e9e9e',
        tint: '#e6e6e6',
        to: '/goals',
        action: 'Tick it off',
    },
}

function lengthLabel(minutes: number | null | undefined): string {
    if (!minutes) return '—'
    if (minutes < 60) return `${minutes} min`
    const h = Math.floor(minutes / 60)
    const m = minutes % 60
    return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`
}

function greeting(): string {
    const h = new Date().getHours()
    return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

function longDate(key: string): string {
    const d = new Date(`${key}T00:00:00`)
    return `${d.toLocaleDateString('en-GB', { weekday: 'long' })} ${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'long' })}`
}

const n = (x: number) => Math.round(x).toLocaleString('en-GB')

/** A grey pulsing block standing in for a figure that's still loading. */
function Skel({ className = '', style }: { className?: string; style?: CSSProperties }) {
    return (
        <span
            aria-hidden="true"
            style={style}
            className={`block animate-pulse bg-[#e9e9e9] ${className}`}
        />
    )
}

/** Tile placeholders for a count section (Tomorrow, This week) while it loads. */
function TilesSkeleton({ title, tiles, grid }: { title: string; tiles: number; grid: string }) {
    return (
        <section aria-busy="true" aria-label={`${title}, loading`} className="mt-2 sm:mt-6">
            <h2 className="mb-3.5 text-[24px] font-normal leading-[1.1] tracking-[-0.025em] sm:text-[30px]">
                {title}
            </h2>
            <div className={`grid gap-1.5 ${grid}`}>
                {Array.from({ length: tiles }, (_, i) => (
                    <Skel key={i} className="h-[76px] bg-[#f4f4f4] sm:h-[88px]" />
                ))}
            </div>
        </section>
    )
}
const money = (x: number) =>
    `£${x.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** A day built from its records, or null while loading. */
export function useYourDay(
    date: string,
    nowMin: number
): { day: YourDay | null; toggleHabit: (id: string) => void } {
    const nutrition = useNutritionToday(date)
    const { records, setRecords } = useDayRecords(date)
    const selection = useAuth().user?.settings?.perfectDay
    const invalidate = useInvalidate()
    const today = todayKey()
    const day = useMemo<YourDay | null>(() => {
        if (!records || nutrition.loading) return null
        return yourDay({
            date,
            today,
            nowMin,
            ...records,
            walks: walkDayItems(
                records.walks,
                nutrition.weightLogs[nutrition.weightLogs.length - 1]?.weight ?? null
            ),
            meals: nutrition.entries,
            goals: nutrition.goals,
            eaten: nutrition.eaten,
            weightLogs: nutrition.weightLogs,
            weightRate: nutrition.ratePerWeek,
            selection,
        })
    }, [records, nutrition, date, today, nowMin, selection])

    async function toggleHabit(habitId: string) {
        if (!records) return
        const wasDone = records.habitsDone.has(habitId)
        const flip = (done: boolean) =>
            setRecords((prev) => {
                if (!prev) return prev
                const next = new Set(prev.records.habitsDone)
                if (done) next.add(habitId)
                else next.delete(habitId)
                return { date: prev.date, records: { ...prev.records, habitsDone: next } }
            })
        flip(!wasDone)
        try {
            if (wasDone) await uncheckHabit(habitId, date)
            else await checkHabit(habitId, date)
            invalidate('habits')
        } catch {
            flip(wasDone)
        }
    }
    return { day, toggleHabit }
}

/** The seven days after today, in plain counts: what's planned across the week to come. */
function useWeekAhead(today: string) {
    const [state, setState] = useState<{
        sessions: number
        events: number
        walks: number
        meals: number
    } | null>(null)
    useEffect(() => {
        const from = addDays(today, 1)
        const to = addDays(today, 7)
        let active = true
        Promise.all([
            listPlanEntries(from, to).catch(() => []),
            listEvents(from, to).catch(() => []),
            listWalks(from, to).catch(() => []),
            listMealPlanEntries(from, to).catch(() => []),
        ]).then(([training, events, walks, meals]) => {
            if (!active) return
            setState({
                sessions: training.filter((e) => !e.skipped).length,
                // A repeating event comes back once per day it falls on.
                events: new Set(events.map((e) => `${e._id}|${e.startDate}`)).size,
                walks: walks.length,
                // One meal per slot per day, however many foods are in it.
                meals: new Set(
                    meals
                        .filter((m) => !m.away && m.slot !== 'snack')
                        .map((m) => `${m.date}|${m.slot}`)
                ).size,
            })
        })
        return () => {
            active = false
        }
    }, [today])
    return state
}

function useForecast() {
    const location = useAuth().user?.settings?.weatherLocation ?? null
    const key = location ? `${location.latitude},${location.longitude}` : null
    const [result, setResult] = useState<{ key: string; forecast: Forecast | null } | null>(null)
    useEffect(() => {
        if (!location || !key) return
        let active = true
        fetchForecast(location)
            .then((f) => active && setResult({ key, forecast: f }))
            .catch(() => active && setResult({ key, forecast: null }))
        return () => {
            active = false
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key])
    return {
        hasLocation: !!location,
        loading: !!key && result?.key !== key,
        forecast: result?.key === key ? result.forecast : null,
    }
}

function useCountdowns(today: string) {
    const [items, setItems] = useState<DaysUntilItem[] | null>(null)
    useEffect(() => {
        listDaysUntil()
            .then(setItems)
            .catch(() => setItems([]))
    }, [])
    const list = (items ?? [])
        .map((i) => ({ label: i.label, days: daysUntil(i.targetDate, today) }))
        .filter((i) => i.days >= 0)
        .sort((a, b) => a.days - b.days)
        .slice(0, 3)
    return { loading: items === null, list }
}

// ─── The page ────────────────────────────────────────────────────────────────

export default function Today() {
    const today = todayKey()
    const nowMin = useMinutes()
    const { user } = useAuth()
    const { day, toggleHabit } = useYourDay(today, nowMin)
    const tomorrow = useYourDay(addDays(today, 1), nowMin).day
    const nutrition = useNutritionToday(today)
    const steps = useSteps(today)
    const bed = useBedtime(today, nowMin)
    const weekAhead = useWeekAhead(today)
    const budget = useBudgetToday(today)
    const dayEvents = useDayEvents(today)
    const tomorrowEvents = useDayEvents(addDays(today, 1))
    const [showDone, setShowDone] = useState(false)
    const [movedOn, moveOn] = useMovedOn(today)

    const stepGoal = user?.settings?.stepGoal || 10000
    const todaySteps = steps.days?.find((d) => d.date === today)?.steps ?? null
    const firstName = (user?.name ?? '').split(' ')[0]

    const tasks = day ? day.steps.filter(isTask) : []
    // The black block holds the one next thing; Later today holds the rest still to come.
    // Parts already gone are over, done or not: they never show.
    const nowPart = day?.nowPart ?? null
    const nowIndex = nowPart ? DAY_PARTS.indexOf(nowPart) : -1
    const listed = day
        ? mergeMeals(
              day.steps.filter(
                  (s) => s.kind !== 'protein' && s.kind !== 'calories' && s.kind !== 'rest'
              )
          )
        : []
    const done = listed.filter((s) => s.state === 'done')
    const pending = listed.filter(
        (s) =>
            s.state !== 'done' &&
            s.state !== 'handled' &&
            (!s.part || DAY_PARTS.indexOf(s.part) >= nowIndex)
    )
    const goals = nutrition.goals
    // Items passed with the small Done button drop off the rest of today's page.
    const events = upcomingEvents(dayEvents.events, today).filter(
        (e) => !movedOn.includes(`e:${e.id}`)
    )
    const [next, then] = pickNextItems(
        pending.filter((s) => !movedOn.includes(s.id)),
        events
    )
    const later = pending.filter((s) => s.id !== next?.step?.id && !movedOn.includes(s.id))
    const laterEvents = events.filter((e) => `e:${e.id}` !== next?.id)

    return (
        <div className="mx-auto max-w-[1360px] px-5 pb-24 pt-4 sm:px-10 sm:pt-8">
            {/* Greeting and the day's progress */}
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
                <div className="min-w-0">
                    <p className={`${CAPS} hidden text-neutral-600 sm:block`}>{longDate(today)}</p>
                    <h1 className="text-[30px] font-normal leading-[1.05] tracking-[-0.035em] sm:mt-3.5 sm:text-[56px]">
                        {greeting()}
                        {firstName ? `, ${firstName}` : ''}.
                    </h1>
                </div>
                {!day ? (
                    <div aria-hidden="true" className="w-full sm:w-[360px]">
                        <Skel className="mb-2 hidden h-[15px] w-40 sm:block" />
                        <Skel className="h-2.5 w-full" />
                    </div>
                ) : (
                    day.total > 0 && <Progress day={day} />
                )}
            </div>

            <div className="mt-5 grid grid-cols-1 items-start gap-6 sm:mt-9 lg:grid-cols-[minmax(0,1fr)_400px]">
                <div className="flex min-w-0 flex-col gap-6">
                    <NowBlock
                        day={day}
                        next={next}
                        then={then}
                        onDone={(item) =>
                            item.step?.habitId ? toggleHabit(item.step.habitId) : moveOn(item.id)
                        }
                    />

                    <DontForget today={today} />
                    <ReviewPrompt today={today} />

                    <FigureStrip
                        cols={3}
                        figures={[
                            {
                                label: 'Protein',
                                value: nutrition.loading ? (
                                    <Skel className="h-[24px] w-16 sm:h-[32px]" />
                                ) : (
                                    n(nutrition.eaten.protein)
                                ),
                                unit: goals?.protein ? `of ${n(goals.protein)} g` : 'g',
                                pct: goals?.protein
                                    ? (nutrition.eaten.protein / goals.protein) * 100
                                    : nutrition.loading
                                      ? 0
                                      : undefined,
                                color: '#8a6440',
                            },
                            {
                                label: 'Calories',
                                value: nutrition.loading ? (
                                    <Skel className="h-[24px] w-20 sm:h-[32px]" />
                                ) : (
                                    n(nutrition.eaten.calories)
                                ),
                                unit: goals?.calories ? `of ${n(goals.calories)}` : 'kcal',
                                pct: goals?.calories
                                    ? (nutrition.eaten.calories / goals.calories) * 100
                                    : nutrition.loading
                                      ? 0
                                      : undefined,
                                color:
                                    goals?.calories && nutrition.eaten.calories > goals.calories
                                        ? '#8e3b46'
                                        : '#b08a5e',
                            },
                            {
                                label: 'Steps',
                                value:
                                    steps.days === null ? (
                                        <Skel className="h-[24px] w-20 sm:h-[32px]" />
                                    ) : todaySteps !== null ? (
                                        n(todaySteps)
                                    ) : (
                                        '—'
                                    ),
                                unit: `of ${n(stepGoal)}`,
                                pct: todaySteps !== null ? (todaySteps / stepGoal) * 100 : 0,
                                color: '#4f7a63',
                            },
                        ]}
                    />

                    <section aria-labelledby="later" className="mt-2 sm:mt-6">
                        <div className="mb-3.5 flex items-baseline justify-between gap-4">
                            <h2
                                id="later"
                                className="text-[24px] font-normal leading-[1.1] tracking-[-0.025em] sm:text-[30px]"
                            >
                                Later today
                            </h2>
                            <TodoSnapshot date={today} />
                        </div>
                        {!day ? (
                            <div className="flex flex-col gap-1">
                                {[0, 1, 2].map((i) => (
                                    <div key={i} className="h-[60px] animate-pulse bg-[#f4f4f4]" />
                                ))}
                            </div>
                        ) : later.length === 0 && laterEvents.length === 0 ? (
                            <p className="bg-[#f7f7f7] px-5 py-5 text-neutral-600">
                                Nothing else planned today.
                            </p>
                        ) : (
                            <div className="flex flex-col gap-5 sm:gap-6">
                                {daySections(later, laterEvents).map((sec) => (
                                    <div key={sec.key}>
                                        <h3 className="mb-2 flex items-baseline gap-2.5">
                                            <span className={CAPS}>{sec.label}</span>
                                            {sec.key === day.nowPart && (
                                                <span className="text-[13px] text-neutral-600">
                                                    Now
                                                </span>
                                            )}
                                        </h3>
                                        <div className="flex flex-col gap-1.5">
                                            {sec.boxes.map((box) => (
                                                <AreaBox
                                                    key={box.area}
                                                    box={box}
                                                    today={today}
                                                    onTick={toggleHabit}
                                                />
                                            ))}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                        {done.length > 0 && (
                            <div className="mt-1">
                                <button
                                    type="button"
                                    aria-expanded={showDone}
                                    onClick={() => setShowDone((v) => !v)}
                                    className="flex min-h-12 w-full items-center gap-3 text-left text-neutral-600"
                                >
                                    <DoneTick size={18} />
                                    <span className="min-w-0 flex-1 truncate">
                                        {done.length} done today
                                        <span className="hidden sm:inline">
                                            : {done.map((s) => s.title.toLowerCase()).join(', ')}
                                        </span>
                                    </span>
                                    <span className={`${CAPS} text-neutral-900`}>
                                        {showDone ? 'Hide' : 'Show'}
                                    </span>
                                </button>
                                {showDone && (
                                    <div className="flex flex-col gap-1.5">
                                        {areaBoxes(done.map(stepItem), []).map((box) => (
                                            <AreaBox
                                                key={box.area}
                                                box={box}
                                                today={today}
                                                onTick={toggleHabit}
                                            />
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </section>

                    {/* Phones: safe to spend as one line; the full context panel sits beside on desktop. */}
                    {budget.loading && !budget.summary.hasBudgets ? (
                        <div
                            aria-hidden="true"
                            className="flex items-baseline justify-between gap-4 lg:hidden"
                        >
                            <Skel className="h-[13px] w-32" />
                            <Skel className="h-[26px] w-24" />
                        </div>
                    ) : (
                        budget.summary.hasBudgets && (
                            <Link
                                to="/finances"
                                className="flex items-baseline justify-between gap-4 lg:hidden"
                            >
                                <span className="text-[13px] text-neutral-600">
                                    Safe to spend today
                                </span>
                                <span className="text-[26px] tracking-[-0.03em]">
                                    {money(budget.summary.today.safe)}
                                </span>
                            </Link>
                        )
                    )}

                    <BedtimeWidget b={bed} nowMin={nowMin} className="lg:hidden" />

                    <Tomorrow
                        day={tomorrow}
                        date={addDays(today, 1)}
                        events={tomorrowEvents.events.length}
                    />

                    <ThisWeek today={today} counts={weekAhead} />
                </div>

                <Context
                    today={today}
                    steps={steps.days}
                    stepGoal={stepGoal}
                    budget={budget}
                    weightLogs={nutrition.weightLogs}
                    weightLoading={nutrition.loading}
                    bed={bed}
                    nowMin={nowMin}
                />
            </div>
            {tasks.length === 0 && day && (
                <p className="sr-only" role="status">
                    Nothing planned today.
                </p>
            )}
        </div>
    )
}

/** "3 of 8 done" over a bar of eight squares: done in black, the next one in its colour. */
function Progress({ day }: { day: YourDay }) {
    const nextColor = day.next ? KIND[day.next.kind].color : '#e6e6e6'
    // One square per task, in the bar's own order: done first, then the next one, then the rest.
    const items = useMemo(() => {
        const tasks = day.steps.filter(isTask)
        const done = tasks.filter((s) => s.state === 'done')
        const next = day.next && tasks.find((s) => s.id === day.next!.id)
        const rest = tasks.filter((s) => s.state !== 'done' && s !== next)
        return [...done, ...(next ? [next] : []), ...rest]
    }, [day])
    const segs = Math.max(1, items.length)
    // The square whose tooltip shows: hovered with a mouse, or tapped on touch.
    const [active, setActive] = useState<number | null>(null)
    const barRef = useRef<HTMLDivElement>(null)
    useEffect(() => {
        if (active === null) return
        const close = (e: PointerEvent) => {
            if (!barRef.current?.contains(e.target as Node)) setActive(null)
        }
        document.addEventListener('pointerdown', close)
        return () => document.removeEventListener('pointerdown', close)
    }, [active])
    return (
        <div className="flex w-full items-center gap-2.5 sm:block sm:w-[360px]">
            <p className="order-2 flex shrink-0 items-baseline gap-2.5 text-[13px] font-medium sm:mb-2 sm:justify-between sm:font-normal">
                <span className="hidden text-neutral-600 sm:inline">
                    Your day
                    <Link
                        to="/perfect-day"
                        className="ml-2.5 text-neutral-900 underline decoration-neutral-300 underline-offset-[3px] hover:decoration-neutral-900"
                    >
                        Perfect day
                    </Link>
                </span>
                <span className="sm:font-medium">
                    {day.done} of {day.total}
                    <span className="hidden sm:inline"> done</span>
                </span>
            </p>
            <div
                ref={barRef}
                className="grid flex-1 gap-[3px]"
                style={{ gridTemplateColumns: `repeat(${segs}, minmax(0, 1fr))` }}
                onMouseLeave={() => setActive(null)}
            >
                {Array.from({ length: segs }, (_, i) => {
                    const step = items[i]
                    const status = step ? stepStatus(step, step.id === day.next?.id) : ''
                    const label = step
                        ? step.kind === 'protein'
                            ? `Get to ${step.title}`
                            : step.kind === 'calories'
                              ? `Stay under ${step.title}`
                              : step.title
                        : ''
                    // Keep the tooltip on screen at the ends of the bar.
                    const align =
                        i < segs / 4
                            ? 'left-0'
                            : i >= (segs * 3) / 4
                              ? 'right-0'
                              : 'left-1/2 -translate-x-1/2'
                    return (
                        <button
                            key={step?.id ?? i}
                            type="button"
                            disabled={!step}
                            aria-label={step ? `${label}: ${status}` : undefined}
                            className="relative -my-2 block py-2 outline-none"
                            onPointerEnter={(e) => e.pointerType === 'mouse' && setActive(i)}
                            onClick={() => setActive(i)}
                            onFocus={() => setActive(i)}
                            onBlur={() => setActive(null)}
                        >
                            <span
                                className="block h-1.5 sm:h-2"
                                style={{
                                    background:
                                        i < day.done
                                            ? '#111111'
                                            : i === day.done && day.next
                                              ? nextColor
                                              : '#e6e6e6',
                                }}
                            />
                            {active === i && step && (
                                <span
                                    role="tooltip"
                                    className={`pointer-events-none absolute bottom-full z-50 mb-1 whitespace-nowrap rounded-lg bg-neutral-900 px-2.5 py-1.5 text-left text-xs font-medium text-neutral-50 shadow-md ${align}`}
                                >
                                    {label}
                                    <span className="ml-1.5 font-normal text-neutral-400">
                                        {status}
                                    </span>
                                </span>
                            )}
                        </button>
                    )
                })}
            </div>
        </div>
    )
}

/** A square's state in a word or two, for its tooltip. */
function stepStatus(step: DayStep, isNext: boolean): string {
    if (step.state === 'done') return 'Done'
    if (step.state === 'missed') return 'Missed'
    if (step.state === 'over') return 'Over'
    return isNext ? 'Next up' : 'To do'
}

/**
 * Meals come one step per food; show one row per meal slot (Breakfast, Lunch…)
 * in the same part of the day. To do while anything in it is still to eat.
 */
function mergeMeals(steps: DayStep[]): DayStep[] {
    const out: DayStep[] = []
    const groups = new Map<string, DayStep[]>()
    for (const s of steps) {
        if (s.kind !== 'meal') {
            out.push(s)
            continue
        }
        const key = `${s.part ?? ''}|${s.title}`
        const group = groups.get(key)
        if (group) {
            group.push(s)
            continue
        }
        const list = [s]
        groups.set(key, list)
        out.push(s) // placeholder, swapped below
    }
    const order: DayStep['state'][] = ['todo', 'done', 'missed', 'handled']
    return out.map((s) => {
        if (s.kind !== 'meal') return s
        const group = groups.get(`${s.part ?? ''}|${s.title}`)!
        if (group.length === 1) return s
        const state = order.find((st) => group.some((g) => g.state === st)) ?? s.state
        return { ...s, state, detail: `${group.length} items` }
    })
}

const PART_HOURS: Record<DayPart, string> = {
    morning: '05:00–12:00',
    afternoon: '12:00–17:00',
    evening: '17:00–05:00',
}

/** Where an item sits in the day: its part, then any time; all-day events never come next. */
const partOrder = (part: DayPart | 'allday' | null) =>
    part ? DAY_PARTS.indexOf(part as DayPart) : 3

/** The next two things: the first to-dos or timed events still ahead, by part then time. */
function pickNextItems(
    steps: DayStep[],
    events: LaterEvent[]
): [LaterItem | null, LaterItem | null] {
    const items = [
        // Any-time items sit in no slot, so they're not part of the schedule.
        ...steps
            .filter((s) => s.state === 'todo' && s.part)
            .map((s) => ({ item: stepItem(s), part: partOrder(s.part) })),
        ...events
            .filter((e) => e.part !== 'allday')
            .map((e) => ({ item: eventItem(e), part: partOrder(e.part) })),
    ]
    items.sort((a, b) => a.part - b.part || a.item.rank - b.item.rank)
    const first = items[0]?.item ?? null
    // "And then" is only ever something with a set time, never an any-time to-do.
    const then =
        items.slice(1).find(({ item }) => item.step?.time ?? item.event?.time)?.item ?? null
    return [first, then]
}

/** One line on when and where an item sits: its time (or part, if not now), its area, any detail. */
function itemMeta(item: LaterItem, part: DayPart): string {
    if (item.step) {
        const s = item.step
        const when = s.part && s.part !== part ? PART_LABEL[s.part] : !s.part ? 'Any time' : null
        return [
            s.time ?? when,
            KIND[s.kind].area,
            s.minutes ? lengthLabel(s.minutes) : null,
            s.detail,
        ]
            .filter(Boolean)
            .join(' · ')
    }
    const e = item.event!
    const when = e.part !== part && e.part !== 'allday' ? PART_LABEL[e.part] : null
    return [e.time ?? when, 'Calendar', e.location].filter(Boolean).join(' · ')
}

/**
 * Items moved past on the Today page, kept for the day on this device.
 * Habits tick for real instead; anything else just steps aside.
 */
function useMovedOn(today: string): [string[], (id: string) => void] {
    const key = `today-moved-on:${today}`
    const [ids, setIds] = useState<string[]>(() => {
        try {
            return JSON.parse(localStorage.getItem(key) ?? '[]')
        } catch {
            return []
        }
    })
    useEffect(() => {
        try {
            setIds(JSON.parse(localStorage.getItem(key) ?? '[]'))
        } catch {
            setIds([])
        }
        // Clear out older days.
        for (let i = localStorage.length - 1; i >= 0; i--) {
            const k = localStorage.key(i)
            if (k?.startsWith('today-moved-on:') && k !== key) localStorage.removeItem(k)
        }
    }, [key])
    const add = (id: string) =>
        setIds((prev) => {
            const nextIds = prev.includes(id) ? prev : [...prev, id]
            localStorage.setItem(key, JSON.stringify(nextIds))
            return nextIds
        })
    return [ids, add]
}

/** The black block: just the next thing to do, with one way to do it. */
function NowBlock({
    day,
    next,
    then,
    onDone,
}: {
    day: YourDay | null
    next: LaterItem | null
    then: LaterItem | null
    onDone: (item: LaterItem) => void
}) {
    if (!day) return <div className="h-[180px] animate-pulse bg-neutral-200" />
    const part = day.nowPart ?? 'morning'
    const step = next?.step
    const event = next?.event

    let title: ReactNode
    let body: string | undefined
    let action: ReactNode = null
    if (step) {
        const k = KIND[step.kind]
        title = step.title
        body = itemMeta(next!, part)
        // Habits tick with the small Done button, so they need no big one.
        action = step.habitId ? null : (
            <NextAction primary to={step.to ?? k.to}>
                {k.action} <span aria-hidden="true">→</span>
            </NextAction>
        )
    } else if (event) {
        title = event.title
        body = itemMeta(next!, part)
    } else {
        title = 'Nothing coming up'
        body = day.perfect ? 'Enjoy the rest of it.' : undefined
    }

    return (
        <section className="flex flex-col gap-4 bg-neutral-900 p-5 text-white sm:gap-[18px] sm:p-7">
            <p
                className={`${CAPS} flex justify-between gap-4 text-[10px] text-[#bdbdbd] sm:text-[11px]`}
            >
                <span className="text-white">{next ? 'Up next' : `Now · ${PART_LABEL[part]}`}</span>
                <span>
                    {PART_LABEL[part]} · {PART_HOURS[part]}
                </span>
            </p>
            <div className="-mt-1 flex items-start justify-between gap-4 sm:mt-0">
                <div className="min-w-0">
                    <p className="text-[28px] leading-[1.1] tracking-[-0.03em] sm:text-[36px] sm:leading-[1.05]">
                        {title}
                    </p>
                    {body && (
                        <p className="mt-1.5 text-[14px] text-[#bdbdbd] sm:mt-2 sm:text-[15px]">
                            {body}
                        </p>
                    )}
                </div>
                {next && (
                    <button
                        type="button"
                        onClick={() => onDone(next)}
                        className={`${CAPS} mt-1 h-8 shrink-0 px-3 text-[10px] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.4)] hover:bg-white/10 sm:mt-1.5`}
                    >
                        Done
                    </button>
                )}
            </div>
            {action && <div className="grid grid-cols-[2fr_1fr] gap-2 sm:flex">{action}</div>}
            {then && (
                <div className="border-t border-white/15 pt-4 sm:pt-[18px]">
                    <p className={`${CAPS} text-[10px] text-[#bdbdbd] sm:text-[11px]`}>And then</p>
                    <p className="mt-1.5 text-[17px] leading-[1.2] tracking-[-0.01em] sm:text-[19px]">
                        {then.step?.title ?? then.event?.title}
                    </p>
                    <p className="mt-1 text-[13px] text-[#bdbdbd] sm:text-[14px]">
                        {itemMeta(then, part)}
                    </p>
                </div>
            )}
        </section>
    )
}

// ─── Later today: by part of the day, one box per area ──────────────────────

const CALENDAR_COLOR = '#7f93ab'

/** Untimed items fall in this area order: calendar, then each area. */
const AREA_ORDER: StepKind[] = ['weigh', 'training', 'rest', 'walk', 'meal', 'habit']

const PART_ORDER: Part[] = ['morning', 'afternoon', 'evening']

const toMin = (t?: string | null) => {
    if (!t) return null
    const [h, m] = t.split(':').map(Number)
    return Number.isNaN(h) ? null : h * 60 + (m || 0)
}

interface LaterEvent {
    id: string
    title: string
    /** Which section it sits in: a part of the day, or all day. */
    part: DayPart | 'allday'
    time?: string
    location?: string
}

/** Today's events that aren't over yet, each in the first part of the day still to come. */
function upcomingEvents(events: Event[], today: string): LaterEvent[] {
    const now = new Date()
    const out: LaterEvent[] = []
    for (const e of events) {
        if (e.startDate > today || e.endDate < today) continue
        const location = e.location?.trim() || undefined
        if (eventCoversAllDay(e, today)) {
            out.push({ id: e._id, title: e.title, part: 'allday', location })
            continue
        }
        const left = PART_ORDER.filter(
            (p) => eventCoversSlot(e, today, p) && !isPartPast(today, p, now)
        )
        if (left.length === 0) continue
        out.push({ id: e._id, title: e.title, part: left[0] as DayPart, time: e.time, location })
    }
    return out
}

interface LaterItem {
    id: string
    rank: number
    step?: DayStep
    event?: LaterEvent
}

interface Box {
    area: string
    color: string
    to: string | null
    items: LaterItem[]
}

const stepItem = (s: DayStep): LaterItem => ({
    id: s.id,
    step: s,
    rank: toMin(s.time) ?? 2001 + AREA_ORDER.indexOf(s.kind),
})

const eventItem = (e: LaterEvent): LaterItem => ({
    id: `e:${e.id}`,
    event: e,
    rank: toMin(e.time) ?? 2000,
})

/** Items gathered into one box per area, boxes in the order their first item comes. */
function areaBoxes(steps: LaterItem[], events: LaterItem[]): Box[] {
    const boxes = new Map<string, Box>()
    for (const item of [...events, ...steps].sort((a, b) => a.rank - b.rank)) {
        const k = item.step ? KIND[item.step.kind] : null
        const area = k ? k.area : 'Calendar'
        let box = boxes.get(area)
        if (!box) {
            box = { area, color: k ? k.color : CALENDAR_COLOR, to: k ? k.to : null, items: [] }
            boxes.set(area, box)
        }
        box.items.push(item)
    }
    return [...boxes.values()]
}

/** All day, Morning, Afternoon, Evening, Any time — in order, empty ones left out. */
function daySections(steps: DayStep[], events: LaterEvent[]) {
    const sections = [
        { key: 'allday', label: 'All day' },
        { key: 'morning', label: 'Morning' },
        { key: 'afternoon', label: 'Afternoon' },
        { key: 'evening', label: 'Evening' },
        { key: 'any', label: 'Any time' },
    ]
    return sections
        .map((sec) => ({
            ...sec,
            boxes: areaBoxes(
                steps.filter((s) => (s.part ?? 'any') === sec.key).map(stepItem),
                events.filter((e) => e.part === sec.key).map(eventItem)
            ),
        }))
        .filter((sec) => sec.boxes.length > 0)
}

/** One area's items for a part of the day: its colour down the left, its name on top. */
function AreaBox({
    box,
    today,
    onTick,
}: {
    box: Box
    today: string
    onTick: (id: string) => void
}) {
    const to = box.to ?? `/calendar?date=${today}`
    const allQuiet = box.items.every(
        (i) => i.step && (i.step.state === 'done' || i.step.state === 'handled')
    )
    return (
        <BoxShell
            area={box.area}
            color={allQuiet ? '#dce3de' : box.color}
            to={to}
            count={box.items.length}
        >
            {box.items.map((item) => (
                <li key={item.id} className="border-t border-black/[0.07]">
                    {item.event ? (
                        <ItemRow
                            title={item.event.title}
                            meta={[item.event.time, item.event.location]}
                            length={null}
                            to={to}
                            end={<Chevron />}
                        />
                    ) : (
                        <StepItem step={item.step!} onTick={onTick} />
                    )}
                </li>
            ))}
        </BoxShell>
    )
}

/** The box itself: a colour bar, the area's name linking to its page, and a list of rows. */
function BoxShell({
    area,
    color,
    to,
    count,
    children,
}: {
    area: string
    color: string
    to: string
    count: number
    children: ReactNode
}) {
    return (
        <div className="grid grid-cols-[5px_minmax(0,1fr)] bg-[#f4f4f4] sm:grid-cols-[6px_minmax(0,1fr)]">
            <span style={{ background: color }} aria-hidden="true" />
            <div className="min-w-0">
                <Link
                    to={to}
                    className="flex min-h-10 items-center justify-between gap-3 pl-3.5 pr-4 pt-1 no-underline sm:pl-4"
                >
                    <span className={CAPS}>{area}</span>
                    {count > 1 && <span className="text-[13px] text-neutral-600">{count}</span>}
                </Link>
                <ul>{children}</ul>
            </div>
        </div>
    )
}

/** Sunday and Monday, either side of the new week, point at the weekly review. */
function ReviewPrompt({ today }: { today: string }) {
    const weekday = new Date(`${today}T00:00:00`).getDay()
    const isReviewDay = weekday === 0 || weekday === 1
    if (!isReviewDay) return null
    return (
        <AreaRow color="#111111" to="/review">
            <RowText title="Weekly review" meta="How the week went, and what next week needs" />
            <Chevron />
        </AreaRow>
    )
}

// ─── Reminders and birthdays ─────────────────────────────────────────────────

const REMINDER_COLOR = '#c2a35c'
const BIRTHDAY_COLOR = '#b58c93'

/** Today's reminders, and birthdays from today to ten days ahead. Nothing at all on a quiet day. */
function DontForget({ today }: { today: string }) {
    const version = useDataVersion('reminders')
    const [reminders, setReminders] = useState<Reminder[]>([])
    const [birthdays, setBirthdays] = useState<Birthday[]>([])
    const [failed, setFailed] = useState<{ reminders?: boolean; birthdays?: boolean }>({})

    useEffect(() => {
        let active = true
        const settle = (list: Reminder[], bad: boolean) => {
            if (!active) return
            setReminders(list)
            setFailed((f) => ({ ...f, reminders: bad }))
        }
        listReminders(today, today)
            .then((list) => settle(list, false))
            .catch(() => settle([], true))
        return () => {
            active = false
        }
    }, [today, version])

    useEffect(() => {
        let active = true
        listBirthdays()
            .then((list) => active && setBirthdays(list))
            .catch(() => active && setFailed((f) => ({ ...f, birthdays: true })))
        return () => {
            active = false
        }
    }, [])

    const coming = upcomingBirthdays(birthdays, today)
    const missing = [failed.reminders && 'reminders', failed.birthdays && 'birthdays'].filter(
        Boolean
    )
    if (reminders.length === 0 && coming.length === 0 && missing.length === 0) return null
    const calendar = `/calendar?date=${today}`

    return (
        <section aria-label="Reminders and birthdays" className="flex flex-col gap-1.5">
            {reminders.length > 0 && (
                <BoxShell
                    area="Reminders"
                    color={REMINDER_COLOR}
                    to={calendar}
                    count={reminders.length}
                >
                    {reminders.map((r) => (
                        <li key={r._id} className="border-t border-black/[0.07]">
                            <ItemRow
                                title={r.text}
                                meta={[]}
                                length={null}
                                to={calendar}
                                end={<Chevron />}
                            />
                        </li>
                    ))}
                </BoxShell>
            )}
            {coming.length > 0 && (
                <BoxShell
                    area="Birthdays"
                    color={BIRTHDAY_COLOR}
                    to="/birthdays"
                    count={coming.length}
                >
                    {coming.map((b) => (
                        <li key={b.id} className="border-t border-black/[0.07]">
                            <ItemRow
                                title={b.name}
                                meta={[
                                    b.days === 0
                                        ? 'Today'
                                        : b.days === 1
                                          ? 'Tomorrow'
                                          : longDate(b.date),
                                ]}
                                length={b.days > 1 ? `${b.days} days` : null}
                                to="/birthdays"
                                end={<Chevron />}
                            />
                        </li>
                    ))}
                </BoxShell>
            )}
            {missing.length > 0 && (
                <p role="status" className="text-[13px] text-neutral-600">
                    Couldn’t load your {missing.join(' or ')}.
                </p>
            )}
        </section>
    )
}

/** A line inside a box: title with its time and detail under it, length, then › or a tick. */
function ItemRow({
    title,
    meta,
    length,
    quiet = false,
    to,
    end,
}: {
    title: string
    meta: (string | null | undefined)[]
    length: string | null
    quiet?: boolean
    to?: string
    end: ReactNode
}) {
    const desk = meta.filter(Boolean).join(' · ')
    // Phones have no length column, so it goes on the line under the title.
    const phone = [...meta, length].filter(Boolean).join(' · ')
    const cls = `grid min-h-[56px] grid-cols-[minmax(0,1fr)_44px] items-center gap-3 pl-3.5 transition-colors sm:grid-cols-[minmax(0,1fr)_72px_44px] sm:pl-4 ${
        to ? 'hover:bg-[#ededed]' : ''
    } ${quiet ? 'text-neutral-600' : ''}`
    const inner = (
        <>
            <RowText
                title={title}
                meta={
                    phone ? (
                        <>
                            <span className="sm:hidden">{phone}</span>
                            {desk && <span className="hidden sm:inline">{desk}</span>}
                        </>
                    ) : undefined
                }
                strike={quiet}
            />
            <span className="hidden text-right text-neutral-600 sm:block">{length ?? ''}</span>
            {end}
        </>
    )
    return to ? (
        <Link to={to} className={`${cls} no-underline`}>
            {inner}
        </Link>
    ) : (
        <div className={cls}>{inner}</div>
    )
}

const Chevron = ({ done = false }: { done?: boolean }) => (
    <span className="grid h-11 w-11 place-items-center text-neutral-600" aria-hidden="true">
        {done ? <DoneTick size={18} /> : '›'}
    </span>
)

function StepItem({ step, onTick }: { step: DayStep; onTick: (id: string) => void }) {
    const k = KIND[step.kind]
    const quiet = step.state === 'done' || step.state === 'handled'
    const flag = step.state === 'over' ? 'Over' : step.state === 'missed' ? 'Skipped' : null
    const props = {
        title: step.title,
        meta: [step.time, flag, step.detail !== step.title ? step.detail : null],
        length: step.minutes ? lengthLabel(step.minutes) : null,
        quiet,
    }
    if (step.habitId)
        return (
            <ItemRow
                {...props}
                end={
                    <TickBox
                        done={step.state === 'done'}
                        label={`Mark ${step.title} ${step.state === 'done' ? 'not done' : 'done'}`}
                        onToggle={() => onTick(step.habitId!)}
                    />
                }
            />
        )
    return (
        <ItemRow {...props} to={step.to ?? k.to} end={<Chevron done={step.state === 'done'} />} />
    )
}

/** Tomorrow at a glance: one tile per area with just a count — "Fitness, 3 sessions". */
function Tomorrow({ day, date, events }: { day: YourDay | null; date: string; events: number }) {
    if (!day) return <TilesSkeleton title="Tomorrow" tiles={4} grid="grid-cols-2 sm:grid-cols-4" />
    const live = day.steps.filter((s) => s.state !== 'handled')
    const count = (kind: StepKind) => live.filter((s) => s.kind === kind).length
    // Meals are one step per food; count the meals (breakfast, lunch…) instead.
    const meals = new Set(live.filter((s) => s.kind === 'meal').map((s) => s.title)).size
    const tiles = [
        {
            area: 'Calendar',
            n: events,
            noun: 'event',
            color: CALENDAR_COLOR,
            tint: '#d3dbe5',
            to: `/calendar?date=${date}`,
        },
        { ...KIND.training, n: count('training'), noun: 'session' },
        { ...KIND.walk, n: count('walk'), noun: 'walk' },
        { ...KIND.meal, n: meals, noun: 'meal' },
        { ...KIND.habit, area: 'Habits', n: count('habit'), noun: 'habit' },
    ].filter((t) => t.n > 0)
    if (tiles.length === 0) return null
    return (
        <section aria-labelledby="tomorrow" className="mt-2 sm:mt-6">
            <div className="mb-3.5 flex items-baseline justify-between gap-4">
                <h2
                    id="tomorrow"
                    className="text-[24px] font-normal leading-[1.1] tracking-[-0.025em] sm:text-[30px]"
                >
                    Tomorrow
                </h2>
                <span className="text-[13px] text-neutral-600">
                    {longDate(date).split(' ').slice(0, 2).join(' ')}
                </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-[repeat(auto-fit,minmax(140px,1fr))]">
                {tiles.map((t) => (
                    <Link
                        key={t.area}
                        to={t.to}
                        className="flex flex-col gap-1 p-4 no-underline sm:p-5"
                        style={{ background: t.tint }}
                    >
                        <span className={`${CAPS} text-[10px] sm:text-[11px]`}>{t.area}</span>
                        <span className="text-[15px] sm:text-[16px]">
                            <span className="text-[24px] tracking-[-0.03em] sm:text-[28px]">
                                {t.n}
                            </span>{' '}
                            {t.noun}
                            {t.n === 1 ? '' : 's'}
                        </span>
                    </Link>
                ))}
            </div>
        </section>
    )
}

/** The week to come (the seven days after today) in a few plain counts, styled like Tomorrow. */
function ThisWeek({ today, counts }: { today: string; counts: ReturnType<typeof useWeekAhead> }) {
    if (!counts)
        return <TilesSkeleton title="This week" tiles={4} grid="grid-cols-2 sm:grid-cols-4" />
    const from = addDays(today, 1)
    const to = addDays(today, 7)
    const tiles = [
        {
            area: 'Calendar',
            n: counts.events,
            noun: 'event',
            tint: '#d3dbe5',
            to: `/calendar?date=${from}`,
        },
        { ...KIND.training, n: counts.sessions, noun: 'session' },
        { ...KIND.walk, n: counts.walks, noun: 'walk' },
        { ...KIND.meal, n: counts.meals, noun: 'meal' },
    ]
    if (tiles.every((t) => t.n === 0)) return null
    const short = (d: string) => longDate(d).split(' ').slice(0, 2).join(' ')
    return (
        <section aria-labelledby="this-week" className="mt-2 sm:mt-6">
            <div className="mb-3.5 flex items-baseline justify-between gap-4">
                <h2
                    id="this-week"
                    className="text-[24px] font-normal leading-[1.1] tracking-[-0.025em] sm:text-[30px]"
                >
                    This week
                </h2>
                <span className="text-[13px] text-neutral-600">
                    {short(from)} – {short(to)}
                </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {tiles.map((t) => (
                    <Link
                        key={t.area}
                        to={t.to}
                        className="flex flex-col gap-1 p-4 no-underline sm:p-5"
                        style={{ background: t.tint }}
                    >
                        <span className={`${CAPS} text-[10px] sm:text-[11px]`}>{t.area}</span>
                        <span className="text-[15px] sm:text-[16px]">
                            <span className="text-[24px] tracking-[-0.03em] sm:text-[28px]">
                                {t.n}
                            </span>{' '}
                            {t.noun}
                            {t.n === 1 ? '' : 's'}
                        </span>
                    </Link>
                ))}
            </div>
        </section>
    )
}

// ─── The context panel ───────────────────────────────────────────────────────

function Context({
    today,
    steps,
    stepGoal,
    budget,
    weightLogs,
    weightLoading,
    bed,
    nowMin,
}: {
    today: string
    steps: { date: string; steps: number }[] | null
    stepGoal: number
    budget: ReturnType<typeof useBudgetToday>
    weightLogs: { date: string; weight: number }[]
    weightLoading: boolean
    bed: Bedtime | null
    nowMin: number
}) {
    const { hasLocation, loading: weatherLoading, forecast } = useForecast()
    const countdowns = useCountdowns(today)
    const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6))
    const values = week.map((d) => steps?.find((x) => x.date === d)?.steps ?? 0)
    const max = Math.max(stepGoal * 1.25, ...values)
    // Seven-day average weight and its change on the week before.
    const avg = (from: string, to: string) => {
        const xs = weightLogs.filter((l) => l.date > from && l.date <= to).map((l) => l.weight)
        return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
    }
    const w7 = avg(addDays(today, -7), today)
    const wPrev = avg(addDays(today, -14), addDays(today, -7))
    const month = budget.summary
    const todayDay = new Date(`${today}T00:00:00`).getDay()
    const dayLetters = week.map((d) =>
        new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short' })
    )
    const condition = forecast
        ? weatherInfo(forecast.current.code, forecast.current.isDay).label
        : null
    void todayDay
    const burned = useCaloriesBurned(today)
    // The average over finished days only: today's is still climbing.
    const finished = (burned.values ?? []).slice(0, 6).filter((v): v is number => v !== null)
    const burnedAvg = finished.length ? finished.reduce((a, b) => a + b, 0) / finished.length : null

    return (
        <div className="hidden flex-col gap-6 lg:flex">
            <aside aria-label="Details" className="flex flex-col gap-9 bg-[#f4f4f4] p-7">
                {budget.loading && !month.hasBudgets && (
                    <div aria-hidden="true">
                        <Skel className="h-[13px] w-32 bg-white/70" />
                        <Skel className="mt-2 h-[44px] w-48 bg-white/70" />
                        <Skel className="mt-2.5 h-[13px] w-56 bg-white/70" />
                    </div>
                )}
                {month.hasBudgets && (
                    <Link to="/finances" className="block">
                        <p className="text-[13px] text-neutral-600">Safe to spend today</p>
                        <p className="mt-2 text-[44px] leading-none tracking-[-0.035em]">
                            {budget.loading ? '—' : money(month.today.safe)}
                        </p>
                        <p className="mt-2.5 text-[13px] text-neutral-600">
                            {money(month.monthlyRemaining)} left for the rest of the month
                        </p>
                        {month.today.allowance > 0 && (
                            <span className="mt-3 block h-1 bg-white">
                                <span
                                    className="block h-1 bg-[#b58c93]"
                                    style={{
                                        width: `${Math.min(100, (month.today.spent / month.today.allowance) * 100)}%`,
                                    }}
                                />
                            </span>
                        )}
                    </Link>
                )}

                <div className="grid grid-cols-2 gap-6">
                    <Link to="/weather" className="block">
                        <p className="text-[13px] text-neutral-600">Weather</p>
                        <p className="mt-2 text-[32px] leading-none tracking-[-0.03em]">
                            {weatherLoading ? (
                                <Skel className="h-[32px] w-14 bg-white/70" />
                            ) : forecast ? (
                                `${Math.round(forecast.current.temperature)}°`
                            ) : (
                                '—'
                            )}
                        </p>
                        <p className="mt-2 text-[13px] text-neutral-600">
                            {!hasLocation
                                ? 'Set a location'
                                : weatherLoading
                                  ? 'Loading…'
                                  : (condition ?? 'Unavailable')}
                        </p>
                    </Link>
                    <Link to="/fitness?tab=body" className="block">
                        <p className="text-[13px] text-neutral-600">Weight, 7-day</p>
                        {weightLoading ? (
                            <Skel className="mt-2 h-[32px] w-20 bg-white/70" />
                        ) : (
                            <p className="mt-2 text-[32px] leading-none tracking-[-0.03em]">
                                {w7 !== null ? w7.toFixed(1) : '—'}
                                <span className="ml-1 text-[13px] tracking-normal text-neutral-600">
                                    kg
                                </span>
                            </p>
                        )}
                        {w7 !== null && wPrev !== null && (
                            <p className="mt-2 text-[13px] text-neutral-600">
                                {w7 - wPrev <= 0 ? '−' : '+'}
                                {Math.abs(w7 - wPrev).toFixed(1)} kg this week
                            </p>
                        )}
                    </Link>
                </div>

                <WeekBars
                    to="/walking"
                    title="Steps this week"
                    aside={`Target ${n(stepGoal)}`}
                    week={week}
                    labels={dayLetters}
                    values={values}
                    loading={steps === null}
                    max={max}
                    goal={stepGoal}
                    unit="steps"
                    color={(v, i) => (i === 6 ? '#2f5a44' : v >= stepGoal ? '#5e8a72' : '#a9c1b3')}
                />

                {burned.values === null && (
                    <WeekBars
                        to="/nutrition"
                        title="Calories burned"
                        week={burned.week}
                        labels={dayLetters}
                        values={burned.week.map(() => null)}
                        loading
                        max={1}
                        unit="kcal"
                        color={() => ''}
                    />
                )}
                {burned.values?.some((v) => v !== null) && (
                    <WeekBars
                        to="/nutrition"
                        title="Calories burned"
                        aside={burnedAvg !== null ? `Avg ${n(burnedAvg)} kcal` : undefined}
                        week={burned.week}
                        labels={dayLetters}
                        values={burned.values}
                        max={Math.max(1, ...burned.values.map((v) => v ?? 0)) * 1.1}
                        unit="kcal"
                        note={(i) => (i === 6 ? 'so far' : null)}
                        color={(_, i) => (i === 6 ? '#8a4f2c' : '#d2a98b')}
                    />
                )}

                {countdowns.loading && (
                    <div aria-hidden="true" className="grid grid-cols-3 gap-6">
                        {[0, 1, 2].map((i) => (
                            <div key={i}>
                                <Skel className="h-[28px] w-10 bg-white/70" />
                                <Skel className="mt-2 h-[12px] w-full bg-white/70" />
                            </div>
                        ))}
                    </div>
                )}
                {countdowns.list.length > 0 && (
                    <Link to="/days-until" className="grid grid-cols-3 gap-6">
                        {countdowns.list.map((c) => (
                            <div key={c.label}>
                                <p className="text-[28px] leading-none tracking-[-0.03em]">
                                    {c.days}
                                </p>
                                <p className="mt-2 text-[12px] leading-[1.35] text-neutral-600">
                                    {c.days === 1 ? 'day' : 'days'} to{' '}
                                    {c.label.charAt(0).toLowerCase() + c.label.slice(1)}
                                </p>
                            </div>
                        ))}
                    </Link>
                )}
            </aside>

            <BedtimeWidget b={bed} nowMin={nowMin} />
        </div>
    )
}

/**
 * A week of daily figures as seven bars, today last and darkest. Hover a day
 * (or tap it on touch) for its figure; on touch the next tap opens `to`. A day
 * with no figure (null) is a stub, not a zero.
 */
function WeekBars({
    to,
    title,
    aside,
    week,
    labels,
    values,
    max,
    goal,
    unit,
    note,
    color,
    loading = false,
}: {
    to: string
    title: string
    aside?: string
    week: string[]
    labels: string[]
    values: (number | null)[]
    /** Still fetching: pulsing placeholder bars, no tooltips. */
    loading?: boolean
    max: number
    /** A dashed line across at the target, when there is one. */
    goal?: number
    unit: string
    /** A word after the figure in a day's tooltip ("so far"). */
    note?: (i: number) => string | null
    color: (v: number, i: number) => string
}) {
    // The day whose figure shows: hovered with a mouse, or tapped on touch.
    const [active, setActive] = useState<number | null>(null)
    const pointer = useRef('mouse')
    const ref = useRef<HTMLDivElement>(null)
    useEffect(() => {
        if (active === null) return
        const close = (e: PointerEvent) => {
            if (!ref.current?.contains(e.target as Node)) setActive(null)
        }
        document.addEventListener('pointerdown', close)
        return () => document.removeEventListener('pointerdown', close)
    }, [active])

    if (loading) {
        return (
            <Link to={to} className="block" aria-busy="true" aria-label={`${title}, loading`}>
                <p className="flex justify-between text-[13px] text-neutral-600">
                    <span>{title}</span>
                    {aside && <span>{aside}</span>}
                </p>
                <div
                    aria-hidden="true"
                    className="mt-4 grid h-[110px] grid-cols-7 items-end gap-1.5"
                >
                    {week.map((d, i) => (
                        <Skel
                            key={d}
                            className="bg-white/70"
                            style={{ height: `${[45, 60, 35, 70, 50, 65, 40][i]}%` }}
                        />
                    ))}
                </div>
                <div
                    aria-hidden="true"
                    className="mt-2 grid grid-cols-7 gap-1.5 text-center text-[11px] text-neutral-600"
                >
                    {labels.map((d, i) => (
                        <span
                            key={week[i]}
                            className={i === 6 ? 'font-medium text-neutral-900' : ''}
                        >
                            {d}
                        </span>
                    ))}
                </div>
            </Link>
        )
    }

    return (
        <Link to={to} className="block">
            <p className="flex justify-between text-[13px] text-neutral-600">
                <span>{title}</span>
                {aside && <span>{aside}</span>}
            </p>
            <div
                ref={ref}
                role="img"
                aria-label={`${title}: ${labels.map((d, i) => `${d} ${values[i] === null ? 'no figure' : n(values[i]!)}`).join(', ')}`}
                className="relative mt-4 grid h-[110px] grid-cols-7 gap-1.5"
                onMouseLeave={() => setActive(null)}
            >
                {values.map((v, i) => {
                    const height = v === null ? 2 : Math.max(2, (v / max) * 100)
                    const extra = note?.(i)
                    // Keep the tooltip inside the panel at either end of the week.
                    const align = i < 2 ? 'left-0' : i > 4 ? 'right-0' : 'left-1/2 -translate-x-1/2'
                    return (
                        // The whole column answers, so a short day is as easy to hover as a long one.
                        <div
                            key={week[i]}
                            className="relative flex flex-col justify-end"
                            onPointerEnter={(e) => e.pointerType === 'mouse' && setActive(i)}
                            onPointerDown={(e) => (pointer.current = e.pointerType)}
                            onClick={(e) => {
                                // On touch, the first tap on a day shows its figure; the next opens the page.
                                if (pointer.current !== 'mouse' && active !== i) {
                                    e.preventDefault()
                                    setActive(i)
                                }
                            }}
                        >
                            <div
                                className="transition-opacity"
                                style={{
                                    height: `${height}%`,
                                    opacity: active === null || active === i ? 1 : 0.55,
                                    background: v === null ? '#dcdcdc' : color(v, i),
                                }}
                            />
                            {active === i && (
                                <span
                                    aria-hidden="true"
                                    className={`pointer-events-none absolute z-50 mb-1.5 whitespace-nowrap rounded-lg bg-neutral-900 px-2.5 py-1.5 text-xs font-medium text-neutral-50 shadow-md ${align}`}
                                    style={{ bottom: `${height}%` }}
                                >
                                    {v === null ? 'No figure' : `${n(v)} ${unit}`}
                                    {v !== null && extra ? ` ${extra}` : ''}
                                    <span className="ml-1.5 font-normal text-neutral-400">
                                        {i === 6 ? 'Today' : labels[i]}
                                    </span>
                                </span>
                            )}
                        </div>
                    )
                })}
                {goal !== undefined && (
                    <span
                        aria-hidden="true"
                        className="absolute inset-x-0 border-t border-dashed border-neutral-400"
                        style={{ bottom: `${(goal / max) * 100}%` }}
                    />
                )}
            </div>
            <div
                aria-hidden="true"
                className="mt-2 grid grid-cols-7 gap-1.5 text-center text-[11px] text-neutral-600"
            >
                {labels.map((d, i) => (
                    <span key={week[i]} className={i === 6 ? 'font-medium text-neutral-900' : ''}>
                        {d}
                    </span>
                ))}
            </div>
        </Link>
    )
}
