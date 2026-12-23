import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowButton, BackLink, BarButton, NextAction, NextBlock, PageHero, SectionTitle, Segmented } from '../components/Blok'
import EmptyState from '../components/EmptyState'
import Spinner from '../components/Spinner'
import CookSession from '../components/nutrition/CookSession'
import { clearSession, loadSession, saveSession, type SavedSession } from '../components/nutrition/savedCook'
import { mealColours } from '../components/nutrition/cookColours'
import { StepAmounts, StepText, stepTitle, Swatch } from '../components/nutrition/cookParts'
import { addDays, formatWeekRange, getWeekStart, todayKey } from '../lib/calendar'
import {
    buildCookPlan,
    dayLabel,
    daysLabel,
    defaultCookDay,
    plannedMeals,
    roughTime,
    shortName,
    type CookPlan as Plan,
    type PlannedMeal,
} from '../lib/cookPlan'
import { listPlanEntries } from '../services/mealPlan'
import { listMeals } from '../services/meals'
import type { Meal, MealPlanEntry } from '../types'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const SHELVES_KEY = 'nutrition.cookShelves'

/** "0:00", "1:25": how far into the session a step starts. */
const offset = (mins: number) => `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`

/**
 * "Cook the plan": a week of the planner as one cooking session. What's being
 * cooked and how long it takes, then the whole running order; Start cooking
 * opens it a step at a time (CookSession).
 */
export default function CookPlan() {
    const [params] = useSearchParams()
    const today = todayKey()
    const fromParam = params.get('from') ?? ''
    const toParam = params.get('to') ?? ''
    const from = DATE.test(fromParam) ? fromParam : getWeekStart(today)
    const to = DATE.test(toParam) && toParam >= from ? toParam : addDays(from, 6)

    const [entries, setEntries] = useState<MealPlanEntry[]>([])
    const [meals, setMeals] = useState<Meal[]>([])
    const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
    const [cookDay, setCookDay] = useState(() => defaultCookDay(from, today))
    const [shelves, setShelves] = useState(() => (localStorage.getItem(SHELVES_KEY) === '1' ? 1 : 2))
    const [moved, setMoved] = useState<Record<string, 'cook' | 'day'>>({})
    // A session under way opens straight back up, so a reload mid-cook costs nothing.
    const [session, setSession] = useState<SavedSession | null>(() => loadSession(from))
    const [cooking, setCooking] = useState(() => session !== null)

    useEffect(() => {
        let active = true
        Promise.all([listPlanEntries(from, to), listMeals()])
            .then(([rows, library]) => {
                if (!active) return
                setEntries(rows)
                setMeals(library)
                setState('ready')
            })
            .catch(() => active && setState('failed'))
        return () => {
            active = false
        }
    }, [from, to])

    const { meals: planned, unknown } = useMemo(() => plannedMeals(entries, meals, cookDay, to, moved), [entries, meals, cookDay, to, moved])
    const plan = useMemo(() => buildCookPlan(planned, { cookDay, shelves }), [planned, cookDay, shelves])

    const colour = useMemo(() => mealColours(plan?.steps ?? []), [plan])

    const start = (p: Plan) => {
        const next: SavedSession = { from, plan: p, done: {}, startedAt: Date.now() }
        saveSession(next)
        setSession(next)
        setCooking(true)
    }
    const change = (next: SavedSession) => {
        saveSession(next)
        setSession(next)
    }
    const finish = () => {
        clearSession()
        setSession(null)
        setCooking(false)
    }

    const inBucket = (b: PlannedMeal['bucket']) => planned.filter((p) => p.bucket === b)
    const cook = inBucket('cook')
    const day = inBucket('day')
    const none = inBucket('none')
    const noRecipe = [...inBucket('noRecipe').map((p) => p.meal.name), ...unknown]
    const doneCount = session ? session.plan.steps.filter((s) => session.done[s.id] !== undefined).length : 0

    return (
        <div className="mx-auto w-full max-w-5xl px-5 pb-24 pt-5 sm:px-10 sm:pt-8">
            <BackLink to="/nutrition" className="mb-5">
                Back to the planner
            </BackLink>
            <PageHero eyebrow={formatWeekRange(from, to)} title="Cook the plan" />

            {session && (
                <NextBlock
                    className="mt-6 sm:mt-8"
                    label="Still cooking"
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

            {state === 'loading' ? (
                <div className="grid place-items-center py-16">
                    <Spinner />
                </div>
            ) : state === 'failed' ? (
                <EmptyState title="Couldn’t load your meals" description="Check your connection and reload the page." />
            ) : (
                <>
                    {!session &&
                        (plan ? (
                            <NextBlock
                                className="mt-6 sm:mt-8"
                                label={cookDay === today ? 'Today' : `Cooking ${dayLabel(cookDay)}`}
                                meta={`${cook.length} ${cook.length === 1 ? 'meal' : 'meals'}, ${plan.boxes} ${plan.boxes === 1 ? 'box' : 'boxes'}`}
                                title={`About ${roughTime(plan.total)}`}
                                body={`That’s everything, from getting the food out to putting the boxes away. You’re busy for about ${roughTime(plan.hands)} of it.`}
                                actions={
                                    <NextAction primary onClick={() => start(plan)}>
                                        Start cooking
                                    </NextAction>
                                }
                            />
                        ) : (
                            <div className="mt-6 sm:mt-8">
                                <EmptyState
                                    title="Nothing to cook ahead"
                                    description={
                                        planned.length || unknown.length
                                            ? 'None of these meals are made in a batch. You can move one across below.'
                                            : `Nothing is planned from ${dayLabel(cookDay)} to ${dayLabel(to)}.`
                                    }
                                />
                            </div>
                        ))}

                    {plan && (
                        <p className="mt-5 text-[14px] text-neutral-600">You’ll need: {plan.kit.join(', ')}.</p>
                    )}

                    <div className="mt-8 flex flex-wrap gap-x-10 gap-y-5">
                        <div>
                            <p className="mb-2 text-[13px] text-neutral-600">Cooking on</p>
                            <div className="flex items-center gap-2">
                                <ArrowButton dir="prev" label="A day earlier" disabled={cookDay <= today} onClick={() => setCookDay((d) => addDays(d, -1))} />
                                <span className="min-w-20 text-center text-[15px] font-medium">{cookDay === today ? 'Today' : dayLabel(cookDay)}</span>
                                <ArrowButton dir="next" label="A day later" disabled={cookDay >= to} onClick={() => setCookDay((d) => addDays(d, 1))} />
                            </div>
                        </div>
                        <div>
                            <p className="mb-2 text-[13px] text-neutral-600">Large trays your oven fits at once</p>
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
                    </div>

                    {cook.length > 0 && (
                        <MealRows
                            title="Cooking now"
                            rows={cook}
                            colour={colour}
                            action="Make on the day"
                            onMove={(id) => setMoved((m) => ({ ...m, [id]: 'day' }))}
                        />
                    )}
                    {day.length > 0 && (
                        <MealRows title="Fresh on the day" rows={day} action="Cook now" onMove={(id) => setMoved((m) => ({ ...m, [id]: 'cook' }))} />
                    )}
                    {none.length > 0 && (
                        <p className="mt-6 text-[14px] text-neutral-600">Nothing to make: {none.map((p) => `${p.meal.name} ×${p.dates.length}`).join(', ')}.</p>
                    )}
                    {noRecipe.length > 0 && (
                        <p className="mt-3 bg-[#f4e9da] px-4 py-3 text-[14px] text-[#7a4e14]">
                            Not in this plan, as there are no recipe steps saved: {noRecipe.join(', ')}. Add steps in Meals to include them.
                        </p>
                    )}

                    {plan && (
                        <section className="mt-12">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <SectionTitle>Get these out</SectionTitle>
                                <BarButton to="/nutrition?tab=shopping">Shopping list</BarButton>
                            </div>
                            <div className="mt-5">
                                <StepAmounts amounts={plan.steps[0].amounts} colour={colour} />
                            </div>
                        </section>
                    )}

                    {plan && (
                        <section className="mt-12">
                            <SectionTitle>Running order</SectionTitle>
                            <SessionBar plan={plan} colour={colour} />
                            <ol className="mt-5">
                                {plan.steps.map((s) => (
                                    <li key={s.id}>
                                        {s.free >= 5 && (
                                            <p className="border-t border-hairline py-3 pl-14 text-[13px] text-neutral-500 sm:pl-20">
                                                {s.free} min free. Wash up, or sit down.
                                            </p>
                                        )}
                                        <div className="grid grid-cols-[3.5rem_minmax(0,1fr)_auto] border-t border-hairline py-3.5 sm:grid-cols-[5rem_minmax(0,1fr)_auto]">
                                            <span className="pt-px text-[14px] tabular-nums text-neutral-500">{offset(s.start)}</span>
                                            <div className="min-w-0">
                                                <p className="flex items-baseline gap-2 text-[12px] text-neutral-600">
                                                    <Swatch colour={colour(s.meals)} />
                                                    {stepTitle(s)}
                                                </p>
                                                <p className="mt-0.5 text-[15px] leading-snug text-neutral-900">
                                                    <StepText text={s.text} />
                                                </p>
                                            </div>
                                            <span className="pl-3 pt-px text-[13px] tabular-nums text-neutral-600">{s.hands} min</span>
                                        </div>
                                    </li>
                                ))}
                            </ol>
                            <p className="border-t border-hairline pt-4 text-[13px] text-neutral-500">
                                Oven times come from your recipes. Chopping, rice and boxing times are estimates.
                            </p>
                        </section>
                    )}

                </>
            )}

            {cooking && session && <CookSession session={session} onChange={change} onClose={() => setCooking(false)} onFinish={finish} />}
        </div>
    )
}

/** The whole session as one strip: each job in its meal's colour, gaps where you're free. */
function SessionBar({ plan, colour }: { plan: Plan; colour: (meals: string[]) => string }) {
    return (
        <div className="mt-5" aria-hidden="true">
            <div className="flex h-8 gap-px">
                {plan.steps.flatMap((s) => [
                    ...(s.free > 0 ? [<span key={`${s.id}-free`} className="min-w-0 bg-neutral-100" style={{ flex: `${s.free} 0 0` }} />] : []),
                    <span key={s.id} className="min-w-0" style={{ flex: `${s.hands} 0 0`, background: colour(s.meals) }} />,
                ])}
            </div>
            <p className="mt-2 flex justify-between text-[12px] tabular-nums text-neutral-600">
                <span>{offset(0)}</span>
                <span>Pale grey is free time</span>
                <span>{offset(plan.total)}</span>
            </p>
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
        <section className="mt-10">
            <SectionTitle size="md">{title}</SectionTitle>
            <ul className="mt-4 flex flex-col gap-1.5">
                {rows.map((p) => (
                    <li key={p.meal._id} className="flex min-h-[64px] items-stretch gap-4 bg-[#f4f4f4] pr-2">
                        <span
                            className="grid w-14 shrink-0 place-items-center bg-[#e6e6e6] text-[17px] tabular-nums text-neutral-900"
                            style={colour && { background: colour(shortName(p.meal.name)) }}
                        >
                            ×{p.dates.length}
                        </span>
                        <div className="min-w-0 flex-1 self-center py-2.5">
                            <p className="text-[15px] font-medium leading-snug">{shortName(p.meal.name)}</p>
                            <p className="text-[13px] text-neutral-600">{daysLabel(p.dates)}</p>
                        </div>
                        <button
                            type="button"
                            onClick={() => onMove(p.meal._id)}
                            className="min-h-11 shrink-0 px-3 text-[13px] text-neutral-600 underline-offset-4 hover:text-neutral-900 hover:underline"
                        >
                            {action}
                        </button>
                    </li>
                ))}
            </ul>
        </section>
    )
}
