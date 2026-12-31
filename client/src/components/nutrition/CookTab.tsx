import { useMemo, useState } from 'react'
import { BarButton, FigureStrip, NextAction, NextBlock, PageHero, SectionTitle, Segmented } from '../Blok'
import EmptyState from '../EmptyState'
import Spinner from '../Spinner'
import CookKit from './CookKit'
import CookSession from './CookSession'
import RunningOrder from './RunningOrder'
import { mealColours } from './cookColours'
import { clearSession, loadSession, saveSession, type SavedSession } from './savedCook'
import { useWeekEntries } from './useWeekEntries'
import { addDays, formatWeekRange, todayKey } from '../../lib/calendar'
import {
    buildCookPlan,
    cookBatches,
    cookDayFor,
    dayLabel,
    daysLabel,
    inBatch,
    roughTime,
    shortName,
    sortMeals,
    type KitCount,
    type PlannedMeal,
} from '../../lib/cookPlan'
import { daysAhead, weekFood } from '../../lib/weekFood'
import type { Meal } from '../../types'

const SHELVES_KEY = 'nutrition.cookShelves'
const MOVED_KEY = 'nutrition.cookMoved'
const KIT_KEY = 'nutrition.cookKit'
type Moved = Record<string, 'cook' | 'day'>
function loadMoved(): Moved {
    try {
        return (JSON.parse(localStorage.getItem(MOVED_KEY) ?? '{}') as Moved | null) ?? {}
    } catch {
        return {}
    }
}

function loadKit(): Partial<KitCount> {
    try {
        return (JSON.parse(localStorage.getItem(KIT_KEY) ?? '{}') as Partial<KitCount> | null) ?? {}
    } catch {
        return {}
    }
}

/**
 * Cook the week on show: the same meals its shopping list buys for, as one
 * cooking session. How long it takes, what's being made, then every step;
 * Start cooking opens it a step at a time (CookSession).
 */
export default function CookTab({
    meals,
    week,
    cookDays,
    onPlanner,
    onOpenMeal,
}: {
    meals: Meal[]
    /** The week's Monday. */
    week: string
    /** The days the week's cooking is split across, as cookBatches takes them. */
    cookDays: number[]
    onPlanner: () => void
    onOpenMeal: (id: string) => void
}) {
    const today = todayKey()
    const { entries, failed, retry } = useWeekEntries(week)
    const [shelves, setShelves] = useState(() => (localStorage.getItem(SHELVES_KEY) === '1' ? 1 : 2))
    // Which meals you'd rather make ahead or fresh, kept for next time.
    const [moved, setMoved] = useState<Moved>(loadMoved)
    // The pans and trays you have, kept for next time. Ones you haven't said are taken as enough.
    const [own, setOwn] = useState(loadKit)
    // A session under way opens straight back up, so a reload mid-cook costs nothing.
    const [session, setSession] = useState<SavedSession | null>(loadSession)
    const [cooking, setCooking] = useState(() => session?.from === week)
    // The cook you've picked to look at, by its day. Unpicked, it's the next one with anything in it.
    const [picked, setPicked] = useState<string | null>(null)

    const food = useMemo(() => weekFood(entries ?? [], meals, week, today), [entries, meals, week, today])
    const all = useMemo(() => sortMeals(food.meals, moved), [food, moved])
    // Only the batch-cooked meals are split between the cooks. Make-on-the-day ones are made on their day whichever cooks you do.
    const batches = useMemo(
        () => cookBatches(week, cookDays).map((b) => ({ ...b, meals: inBatch(all.filter((p) => p.bucket === 'cook'), b) })),
        [week, cookDays, all],
    )
    const batch = batches.find((b) => b.day === picked) ?? batches.find((b) => b.meals.length > 0) ?? batches[batches.length - 1]
    const cookDay = cookDayFor(batch, today)
    const split = batches.length > 1
    const sorted = batch.meals
    const plan = useMemo(() => buildCookPlan(sorted, { cookDay, shelves, own }), [sorted, cookDay, shelves, own])
    const roomy = useMemo(() => buildCookPlan(sorted, { cookDay, shelves }), [sorted, cookDay, shelves])
    const colour = useMemo(() => mealColours(plan?.steps ?? []), [plan])

    const change = (next: SavedSession) => {
        saveSession(next)
        setSession(next)
    }
    const start = () => {
        // Fridge or freezer goes by the day it's really cooked, which is now.
        const now = buildCookPlan(sorted, { cookDay: today, shelves, own })
        if (!now) return
        change({ from: week, ...(split ? { batch: { from: batch.from, to: batch.to } } : {}), plan: now, done: {}, startedAt: Date.now() })
        setCooking(true)
    }
    const changeOwn = (next: Partial<KitCount>) => {
        setOwn(next)
        try {
            localStorage.setItem(KIT_KEY, JSON.stringify(next))
        } catch {
            // It still counts, it just won't be remembered.
        }
        // Opened but not started: the steps are worked out again for what you have.
        if (session?.from !== week || Object.keys(session.done).length > 0) return
        const again = buildCookPlan(sorted, { cookDay: today, shelves, own: next })
        if (again) change({ ...session, plan: again })
    }
    const finish = () => {
        clearSession()
        setSession(null)
        setCooking(false)
    }
    const move = (id: string, to: 'cook' | 'day') => {
        const next = { ...moved, [id]: to }
        setMoved(next)
        try {
            localStorage.setItem(MOVED_KEY, JSON.stringify(next))
        } catch {
            // It still moves, it just won't be remembered.
        }
    }

    const inBucket = (b: PlannedMeal['bucket']) => all.filter((p) => p.bucket === b)
    const cook = sorted
    const day = inBucket('day')
    const none = inBucket('none')
    const noRecipe = inBucket('noRecipe')
    const doneCount = session ? session.plan.steps.filter((s) => session.done[s.id] !== undefined).length : 0
    const over = daysAhead(week, today) === null
    const left = food.meals.reduce((n, m) => n + m.dates.length, 0)
    const eyebrow = split
        ? `${batches.length} cooks this week`
        : all.length
          ? `${all.length} ${all.length === 1 ? 'meal' : 'meals'} still to eat`
          : 'One big cook'

    const kit = plan && roomy && <CookKit plan={plan} roomy={roomy} own={own} onOwn={changeOwn} />

    return (
        <div>
            <PageHero eyebrow={eyebrow} title="Cook" />

            {session && (
                <NextBlock
                    className="mt-6 sm:mt-8"
                    label="Still cooking"
                    meta={
                        session.from !== week
                            ? formatWeekRange(session.from, addDays(session.from, 6))
                            : session.batch
                              ? `For ${spanLabel(session.batch)}`
                              : undefined
                    }
                    title={`${doneCount} of ${session.plan.steps.length} steps done`}
                    actions={
                        <>
                            <NextAction primary onClick={() => setCooking(true)}>
                                Carry on
                            </NextAction>
                            <NextAction onClick={finish}>Stop</NextAction>
                        </>
                    }
                />
            )}

            {failed ? (
                <EmptyState
                    className="mt-6"
                    title="Couldn’t load your meals"
                    description="Check your signal and try again."
                    action={
                        <BarButton solid onClick={retry}>
                            Try again
                        </BarButton>
                    }
                />
            ) : !entries ? (
                <div className="grid place-items-center py-16">
                    <Spinner />
                </div>
            ) : left === 0 ? (
                <EmptyState
                    className="mt-6"
                    title={over ? 'This week is over' : 'No meals planned'}
                    description={over ? 'There’s nothing left to cook for it.' : 'Plan some meals for this week and how to cook them shows up here.'}
                    action={over ? undefined : <BarButton solid onClick={onPlanner}>Open the planner</BarButton>}
                />
            ) : (
                <>
                    {split && (
                        <Segmented
                            className="mt-6 sm:mt-8"
                            label="Which cook"
                            value={batch.day}
                            onChange={setPicked}
                            options={batches.map((b) => {
                                const n = b.meals.reduce((sum, m) => sum + m.dates.length, 0)
                                return {
                                    value: b.day,
                                    label: (
                                        <>
                                            {dayLabel(b.day)}
                                            <span className="font-normal text-neutral-500 max-sm:hidden"> · {n ? `${n} ${n === 1 ? 'portion' : 'portions'}` : 'nothing left'}</span>
                                        </>
                                    ),
                                }
                            })}
                        />
                    )}

                    {sorted.length === 0 && (
                        <EmptyState
                            className="mt-6"
                            title="Nothing to batch cook"
                            description={split ? `No batch-cooked meals left to eat ${spanLabel(batch)}.` : 'There are no batch-cooked meals left to eat this week.'}
                        />
                    )}

                    {plan && !session && (
                        <div className="mt-6 grid gap-6 sm:mt-8 lg:grid-cols-2">
                            <NextBlock
                                label={split ? `Ready to cook · ${dayLabel(cookDay)}` : 'Ready to cook'}
                                title={`About ${roughTime(plan.total)}`}
                                body={split ? `For ${spanLabel(batch)}. Start to finish, one step at a time.` : 'Start to finish, one step at a time.'}
                                actions={
                                    <NextAction primary onClick={start}>
                                        Start cooking
                                    </NextAction>
                                }
                            />
                            <div className="content-center">
                                <FigureStrip
                                    cols={2}
                                    figures={[
                                        { label: 'Meals', value: cook.length },
                                        { label: 'Boxes', value: plan.boxes },
                                        { label: 'Hands-on', value: roughTime(plan.hands) },
                                        { label: 'Washing up', value: roughTime(plan.washing) },
                                    ]}
                                />
                            </div>
                        </div>
                    )}

                    {cook.length > 0 && <MealRows title="Cook now" rows={cook} colour={colour} action="Make on the day" onMove={(id) => move(id, 'day')} />}
                    {day.length > 0 && <MealRows title="Make on the day" rows={day} action="Cook now" onMove={(id) => move(id, 'cook')} />}
                    {none.length > 0 && (
                        <p className="mt-5 text-[14px] text-neutral-600">Nothing to make: {none.map((p) => `${p.meal.name} ×${p.dates.length}`).join(', ')}.</p>
                    )}
                    {food.unknown.length > 0 && (
                        <p className="mt-2 text-[14px] text-neutral-600">Not included, as they’re not in your meals: {food.unknown.join(', ')}.</p>
                    )}
                    {noRecipe.length > 0 && (
                        <div className="mt-5 bg-[#f4e9da] px-4 py-3 text-[14px] text-[#7a4e14]">
                            <p>These have no recipe steps, so they’re not in the plan. Open one to add them.</p>
                            <ul className="mt-1">
                                {noRecipe.map((p) => (
                                    <li key={p.meal._id}>
                                        <button type="button" onClick={() => onOpenMeal(p.meal._id)} className="min-h-10 text-left font-medium underline underline-offset-4">
                                            {p.meal.name}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {plan && (
                        <section className="mt-10 sm:mt-12">
                            <SectionTitle>Pans and trays</SectionTitle>
                            <div className="mt-5">{kit}</div>
                            <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
                                <p className="text-[14px] text-neutral-600">Large trays your oven fits at once</p>
                                <Segmented
                                    label="Large trays your oven fits at once"
                                    options={[
                                        { value: '1', label: 'One' },
                                        { value: '2', label: 'Two' },
                                    ]}
                                    value={String(shelves)}
                                    onChange={(v) => {
                                        localStorage.setItem(SHELVES_KEY, v)
                                        setShelves(Number(v))
                                    }}
                                />
                            </div>
                        </section>
                    )}

                    {plan && (
                        <section className="mt-10 sm:mt-12">
                            <SectionTitle>Every step</SectionTitle>
                            <RunningOrder plan={plan} colour={colour} />
                            <p className="pt-3 text-[13px] text-neutral-500">Oven times come from your recipes. Chopping, rice, washing up and boxing times are estimates.</p>
                        </section>
                    )}
                </>
            )}

            {cooking && session && <CookSession session={session} kit={session.from === week && session.batch?.from === (split ? batch.from : undefined) ? kit : undefined} onChange={change} onClose={() => setCooking(false)} onFinish={finish} />}
        </div>
    )
}

/** Meals with their days, and a way to move each to the other list. */
function MealRows({
    title,
    rows,
    action,
    onMove,
    colour,
}: {
    title: string
    rows: PlannedMeal[]
    action: string
    onMove: (id: string) => void
    colour?: (meal: string) => string
}) {
    return (
        <section className="mt-10 sm:mt-12">
            <SectionTitle>{title}</SectionTitle>
            <ul className="mt-5 grid gap-1.5 lg:grid-cols-2">
                {rows.map((p) => (
                    <li key={p.meal._id} className="flex min-h-[64px] items-stretch gap-4 bg-[#f4f4f4] pr-2">
                        <span
                            className="grid w-14 shrink-0 place-items-center bg-[#e6e6e6] text-[17px] tabular-nums text-neutral-900"
                            style={colour && { background: colour(shortName(p.meal.name)) }}
                        >
                            ×{p.dates.length}
                        </span>
                        {/* Phones: the move button goes under the name, so neither is squeezed. */}
                        <div className="flex min-w-0 flex-1 flex-col justify-center max-sm:pt-2.5 sm:flex-row sm:items-center sm:gap-4">
                            <div className="min-w-0 flex-1 sm:py-2.5">
                                <p className="text-[15px] font-medium leading-snug">{shortName(p.meal.name)}</p>
                                <p className="text-[13px] text-neutral-600">{new Set(p.dates).size === 7 ? 'Every day' : daysLabel(p.dates)}</p>
                            </div>
                            <button
                                type="button"
                                aria-label={`${action}: ${shortName(p.meal.name)}`}
                                onClick={() => onMove(p.meal._id)}
                                className="min-h-11 shrink-0 self-start text-[13px] text-neutral-600 underline underline-offset-4 hover:text-neutral-900 sm:self-auto sm:px-3 sm:no-underline sm:hover:underline"
                            >
                                {action}
                            </button>
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    )
}

/** "Mon 28 – Tue 29", or the one day. */
function spanLabel({ from, to }: { from: string; to: string }): string {
    return from === to ? dayLabel(from) : `${dayLabel(from)} – ${dayLabel(to)}`
}
