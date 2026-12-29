import { useState, type ReactNode } from 'react'
import Alert from '../components/Alert'
import { AreaRow, NextAction, NextBlock, PageHero, RowText, SectionTitle, Tag } from '../components/Blok'
import Container from '../components/Container'
import Spinner from '../components/Spinner'
import ConsistencySection from '../components/consistency/ConsistencySection'
import { useConsistency, type ConsistencyData } from '../components/consistency/useConsistency'
import { loadAhead, loadGoals, loadPastEvents, loadSpend, loadWatchDays } from '../components/review/reviewData'
import { VERDICT } from '../components/goals/verdict'
import { goalLink } from '../lib/goalLinks'
import type { GoalView } from '@adminlife/shared/goals/read'
import { byTier, goalsAtRisk } from '@adminlife/shared/goals/tiers'
import { useLoaded, type Loaded } from '../components/review/useLoaded'
import { useMoneyHidden } from '../components/useMoneyHidden'
import { useInvalidate } from '../context/DataSyncContext'
import { useToast } from '../context/ToastContext'
import { addDays, formatWeekLong } from '../lib/calendar'
import { summarise, type Consistency } from '../lib/consistency'
import { formatMoney } from '../lib/money'
import { dayLabel } from '../lib/todos'
import type { ToSortArea, WeekAhead } from '../lib/weekAhead'
import {
    pickFocus,
    reviewWindow,
    sleepBetween,
    sleepLabel,
    type Focus,
    type ReviewFacts,
    type ReviewWindow,
    type SleepWeek,
} from '../lib/weeklyReview'
import { findPatterns } from '../lib/weekPatterns'
import { createTodo } from '../services/todos'

/**
 * The weekly review: how the week went across training, food, weight, sleep and
 * money, one thing to change, and what next week needs sorting. Everything is
 * worked out from what's already recorded; nothing is entered or stored here.
 */

const COLOR = {
    fitness: '#a08cb5',
    nutrition: '#b5a08c',
    health: '#8c9bb5',
    money: '#b58c93',
    calendar: '#7f93ab',
    plain: '#9e9e9e',
}

const TO_SORT_COLOR: Record<ToSortArea, string> = {
    Fitness: COLOR.fitness,
    Nutrition: COLOR.nutrition,
    'To-dos': COLOR.plain,
}

export default function WeeklyReview() {
    const { data, error } = useConsistency()
    return (
        <Container as="main" className="py-8 sm:py-10">
            {error ? (
                <Alert variant="danger">
                    Couldn’t load your training and meals. Please try again shortly.
                </Alert>
            ) : data ? (
                <Review data={data} />
            ) : (
                <Loading />
            )}
        </Container>
    )
}

function Loading() {
    return (
        <div className="grid place-items-center py-16">
            <Spinner />
        </div>
    )
}

function Review({ data }: { data: ConsistencyData }) {
    useMoneyHidden()
    const { today, records } = data
    const week = reviewWindow(today)
    const beforeStart = addDays(week.start, -7)
    const beforeEnd = addDays(week.start, -1)

    const ahead = useLoaded(loadAhead, today)
    const spend = useLoaded(loadSpend, today)
    const watch = useLoaded(loadWatchDays, today)
    const pastEvents = useLoaded(loadPastEvents, today)
    const goals = useLoaded(loadGoals, today)

    const watchDays = watch.status === 'ready' ? watch.data : []
    const scoresBetween = (from: string, to: string) =>
        summarise(
            records.filter((d) => d.date >= from && d.date <= to),
            today
        )
    const facts: ReviewFacts = {
        scores: scoresBetween(week.start, week.end),
        // The last record is today's, and is done when there's a weigh-in in the week up to it.
        isWeighInDue: records[records.length - 1]?.weighIn !== 'done',
        sleep: sleepBetween(watchDays, week.start, week.end),
        spend: spend.status === 'ready' ? spend.data : null,
    }
    // Wait for sleep and spending: the one thing shouldn't change as they arrive.
    const isFocusReady = spend.status !== 'loading' && watch.status !== 'loading'
    const missing = [
        ...(watch.status === 'failed' ? ['sleep'] : []),
        ...(spend.status === 'failed' ? ['spending'] : []),
    ]
    // Weigh-ins alone don't make a week that was planned.
    const hadPlan = facts.scores.training.score !== null || facts.scores.nutrition.score !== null
    const isPatternDataMissing = watch.status === 'failed' || pastEvents.status === 'failed'
    const patterns = findPatterns(
        records,
        watchDays,
        pastEvents.status === 'ready' ? pastEvents.data : []
    )

    return (
        <>
            <PageHero eyebrow={formatWeekLong(week.start, week.end)} title="Weekly review" />
            <p className="mt-2 text-[14px] text-neutral-600 sm:hidden">
                {formatWeekLong(week.start, week.end)}
            </p>
            <div className="mt-6 sm:mt-8">
                {isFocusReady ? (
                    <FocusBlock
                        focus={pickFocus(facts)}
                        hadPlan={hadPlan}
                        missing={missing}
                        week={week}
                        today={today}
                        todos={ahead.status === 'ready' ? ahead.data.firstDayTodos : null}
                    />
                ) : (
                    <div className="h-[220px] animate-pulse bg-neutral-200" />
                )}
            </div>

            <Section id="week" title={week.endsToday ? 'How it’s gone' : 'How it went'}>
                {week.endsToday && (
                    <p className="mb-3 text-[14px] text-neutral-600">
                        Today isn’t over, so anything still to do isn’t counted against you.
                    </p>
                )}
                <div className="flex flex-col gap-1.5">
                    <ScoreRows
                        scores={facts.scores}
                        before={scoresBetween(beforeStart, beforeEnd)}
                    />
                    <WeightRow rate={data.rate} />
                    <SleepRow
                        status={watch.status}
                        week={facts.sleep}
                        before={sleepBetween(watchDays, beforeStart, beforeEnd)}
                    />
                    <SpendRow spend={spend} />
                </div>
            </Section>

            <Section id="consistency" title="Consistency">
                <ConsistencySection data={data} />
            </Section>

            <Section id="goals" title="Goals">
                <GoalsContent goals={goals} today={today} />
            </Section>

            {(patterns.length > 0 || isPatternDataMissing) && (
                <Section id="patterns" title="What goes together">
                    {patterns.length > 0 && (
                        <>
                            <ul className="flex flex-col gap-1.5">
                                {patterns.map((p) => (
                                    <li key={p.id} className="bg-[#f4f4f4] px-4 py-4 leading-snug">
                                        {p.text}
                                    </li>
                                ))}
                            </ul>
                            <p className="mt-3 text-[13px] text-neutral-600">
                                From your last 12 weeks. It shows what happens together, not what
                                causes it.
                            </p>
                        </>
                    )}
                    {isPatternDataMissing && (
                        <p role="status" className="mt-3 text-[13px] text-neutral-600">
                            Some of your sleep or calendar didn’t load, so there may be more to find.
                        </p>
                    )}
                </Section>
            )}

            <Section id="ahead" title={week.aheadFrom === today ? 'Rest of this week' : 'Next week'}>
                <AheadContent ahead={ahead} today={today} />
            </Section>
        </>
    )
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
    return (
        <section aria-labelledby={id} className="mt-10 sm:mt-12">
            <div className="mb-3.5">
                <SectionTitle id={id}>{title}</SectionTitle>
            </div>
            {children}
        </section>
    )
}

// ─── One thing to change ─────────────────────────────────────────────────────

function FocusBlock({
    focus,
    hadPlan,
    missing,
    week,
    today,
    todos,
}: {
    focus: Focus | null
    /** There was training or food to judge. */
    hadPlan: boolean
    /** What couldn't be loaded, so wasn't considered. */
    missing: string[]
    week: ReviewWindow
    today: string
    /** What's already on the first day ahead; null while that's unknown. */
    todos: string[] | null
}) {
    const toast = useToast()
    const invalidate = useInvalidate()
    const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')

    const missingNote =
        missing.length > 0 ? `Not counted: ${missing.join(' and ')}, which didn’t load.` : null

    if (!focus)
        return hadPlan ? (
            <NextBlock
                label="One thing"
                title={missingNote ? 'Nothing stands out so far' : 'Keep doing what you’re doing'}
                body={missingNote ?? 'Nothing slipped by enough to need changing.'}
            />
        ) : (
            <NextBlock
                label="One thing"
                title="Plan some training and meals"
                body="There was nothing on the plan to review this time."
                actions={
                    <NextAction primary to="/fitness">
                        Open planner
                    </NextAction>
                }
            />
        )

    const day = dayLabel(week.aheadFrom, today)
    const isOnList = saveState === 'saved' || !!todos?.includes(focus.title)

    async function addToList(text: string) {
        setSaveState('saving')
        try {
            await createTodo({ text, date: week.aheadFrom })
            setSaveState('saved')
            invalidate('todos')
        } catch {
            setSaveState('idle')
            toast.error('Couldn’t add that to your to-dos.')
        }
    }

    return (
        <NextBlock
            label="One thing to change"
            title={focus.title}
            body={[focus.reason, missingNote].filter(Boolean).join(' ')}
            actions={
                <>
                    <NextAction primary to={focus.to}>
                        {focus.action}
                    </NextAction>
                    {isOnList ? (
                        <NextAction to={`/todos?date=${week.aheadFrom}`}>On your list</NextAction>
                    ) : (
                        todos &&
                        saveState === 'idle' && (
                            <NextAction onClick={() => void addToList(focus.title)}>
                                Add to {day}
                            </NextAction>
                        )
                    )}
                </>
            }
        />
    )
}

// ─── How it went ─────────────────────────────────────────────────────────────

function ResultRow({
    area,
    color,
    result,
    before,
    to,
}: {
    area: string
    color: string
    result: string
    before?: string | null
    to: string
}) {
    return (
        <AreaRow color={color} to={to}>
            <span className="py-3">
                <RowText
                    title={result}
                    meta={before ? `${area} · ${before} the week before` : area}
                />
            </span>
            <Chevron />
        </AreaRow>
    )
}

const Chevron = () => (
    <span className="text-neutral-600" aria-hidden="true">
        ›
    </span>
)

function ScoreRows({ scores, before }: { scores: Consistency; before: Consistency }) {
    const { sessions } = scores.training
    const { calories, protein } = scores.nutrition
    const lastSessions = before.training.sessions
    const lastCalories = before.nutrition.calories
    const proteinPart = protein.of > 0 ? `, protein ${protein.done} of ${protein.of}` : ''
    return (
        <>
            <ResultRow
                area="Training"
                color={COLOR.fitness}
                to="/fitness"
                result={
                    sessions.of > 0
                        ? `${sessions.done} of ${sessions.of} sessions done`
                        : 'No sessions planned'
                }
                before={lastSessions.of > 0 ? `${lastSessions.done} of ${lastSessions.of}` : null}
            />
            <ResultRow
                area="Food"
                color={COLOR.nutrition}
                to="/nutrition"
                result={
                    calories.of > 0
                        ? `Calories on target ${calories.done} of ${calories.of} days${proteinPart}`
                        : 'No days to judge'
                }
                before={lastCalories.of > 0 ? `${lastCalories.done} of ${lastCalories.of}` : null}
            />
        </>
    )
}

const kilos = (kg: number) => `${Math.abs(kg).toFixed(1)} kg`

/** "Losing 0.4 kg a week"; anything that rounds to nothing is holding steady. */
function rateSentence(kgPerWeek: number): string {
    if (Math.abs(kgPerWeek) < 0.05) return 'Holding steady'
    return `${kgPerWeek < 0 ? 'Losing' : 'Gaining'} ${kilos(kgPerWeek)} a week`
}

function WeightRow({ rate }: { rate: ConsistencyData['rate'] }) {
    const { actual, intended } = rate
    const plan = intended ? `your plan is ${intended < 0 ? 'losing' : 'gaining'} ${kilos(intended)}` : null
    return (
        <ResultRow
            area={['Weight trend', plan].filter(Boolean).join(' · ')}
            color={COLOR.health}
            to="/fitness?tab=body"
            result={actual === null ? 'Not enough weigh-ins for a trend' : rateSentence(actual)}
        />
    )
}

function SleepRow({
    status,
    week,
    before,
}: {
    status: Loaded<unknown>['status']
    week: SleepWeek | null
    before: SleepWeek | null
}) {
    const result = {
        loading: 'Loading sleep…',
        failed: 'Couldn’t load your sleep',
        ready: week ? `${sleepLabel(week.averageMin)} a night` : 'No sleep recorded',
    }[status]
    return (
        <ResultRow
            area="Sleep"
            color={COLOR.health}
            to="/fitness?tab=coach"
            result={result}
            before={before && sleepLabel(before.averageMin)}
        />
    )
}

type LoadedSpend = Loaded<{ week: number; before: number }>

function spendSentence(spend: LoadedSpend): string {
    switch (spend.status) {
        case 'loading':
            return 'Loading spending…'
        case 'failed':
            return 'Couldn’t load your spending'
        case 'ready':
            return `${formatMoney(spend.data.week, 0)} everyday spending`
    }
}

function SpendRow({ spend }: { spend: LoadedSpend }) {
    return (
        <ResultRow
            area="Money"
            color={COLOR.money}
            to="/finances/statement"
            result={spendSentence(spend)}
            before={spend.status === 'ready' ? formatMoney(spend.data.before, 0) : null}
        />
    )
}

// ─── The week ahead ──────────────────────────────────────────────────────────

function AheadContent({
    ahead,
    today,
}: {
    ahead: Loaded<{ ahead: WeekAhead }>
    today: string
}) {
    if (ahead.status === 'loading') return <Loading />
    if (ahead.status === 'failed')
        return <Alert variant="danger">Couldn’t load the week ahead. Please try again shortly.</Alert>

    const { sessions, events, meals, toSort, notes } = ahead.data.ahead
    return (
        <>
            <p className="mb-4 text-neutral-700">
                {sessions} {sessions === 1 ? 'session' : 'sessions'}, {events}{' '}
                {events === 1 ? 'event' : 'events'} and {meals.planned} of {meals.of} main meals
                planned.
            </p>
            <div className="flex flex-col gap-1.5">
                {toSort.length === 0 && (
                    <p className="bg-[#f7f7f7] px-5 py-5 text-neutral-600">
                        Nothing needs sorting. You’re set.
                    </p>
                )}
                {toSort.map((item) => (
                    <AreaRow
                        key={item.id}
                        color={TO_SORT_COLOR[item.area]}
                        to={item.to}
                    >
                        <RowText title={item.text} meta={item.area} />
                        <Chevron />
                    </AreaRow>
                ))}
                {notes.map((note) => (
                    <AreaRow
                        key={note.id}
                        color={note.kind === 'Birthday' ? COLOR.money : COLOR.calendar}
                        to={note.kind === 'Birthday' ? '/birthdays' : `/calendar?date=${note.date}`}
                    >
                        <RowText
                            title={note.text}
                            meta={`${note.kind} · ${dayLabel(note.date, today)}`}
                        />
                        <Chevron />
                    </AreaRow>
                ))}
            </div>
        </>
    )
}

/** How far ahead "due next" looks: the same two weeks get_weekly_review gives. */
const DUE_DAYS = 14

/** Goals at risk or missed, with why, stretch goals on their own as a bonus, then the goal dates and checkpoints of the next two weeks. All in tier order. */
function GoalsContent({ goals, today }: { goals: Loaded<GoalView[]>; today: string }) {
    if (goals.status === 'loading') return <Loading />
    if (goals.status === 'failed')
        return <Alert variant="danger">Couldn’t load your goals. Please try again shortly.</Alert>

    const atRisk = goalsAtRisk(goals.data)
    const stretch = goals.data.filter((g) => g.tier === 'stretch')
    const until = addDays(today, DUE_DAYS - 1)
    const due = goals.data
        .flatMap((g) => [
            ...(g.due && g.due >= today && g.due <= until ? [{ id: `${g.id}-due`, date: g.due, title: g.on_date ? `${g.name}: race day` : `${g.name} is due`, goal: g }] : []),
            ...g.checkpoints
                .filter((c) => c.state !== 'met' && c.due >= today && c.due <= until)
                .map((c) => ({ id: `${g.id}-${c.due}-${c.label}`, date: c.due, title: c.target && !c.target.startsWith(c.label) ? `${c.label}: ${c.target}` : c.label, goal: g })),
        ])
        .sort((a, b) => byTier(a.goal, b.goal) || a.date.localeCompare(b.date))

    if (goals.data.length === 0)
        return <p className="bg-[#f7f7f7] px-5 py-5 text-neutral-600">No active goals.</p>
    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-1.5">
                <h3 className="text-[13px] font-medium text-neutral-700">At risk</h3>
                {atRisk.length === 0 ? (
                    <p className="bg-[#f7f7f7] px-5 py-5 text-neutral-600">Nothing at risk.</p>
                ) : (
                    atRisk.map((g) => <VerdictRow key={g.id} goal={g} />)
                )}
            </div>
            {stretch.length > 0 && (
                <div className="flex flex-col gap-1.5">
                    <h3 className="text-[13px] font-medium text-neutral-700">Stretch, a bonus</h3>
                    {stretch.map((g) => (
                        <VerdictRow key={g.id} goal={g} />
                    ))}
                </div>
            )}
            <div className="flex flex-col gap-1.5">
                <h3 className="text-[13px] font-medium text-neutral-700">Due in the next two weeks</h3>
                {due.length === 0 ? (
                    <p className="bg-[#f7f7f7] px-5 py-5 text-neutral-600">No goal dates or checkpoints in the next two weeks.</p>
                ) : (
                    due.map((d) => (
                        <AreaRow key={d.id} color={COLOR.plain} to={goalLink(d.goal)}>
                            <RowText title={d.title} meta={`${d.goal.name} · ${dayLabel(d.date, today)}`} />
                            <Chevron />
                        </AreaRow>
                    ))
                )}
            </div>
        </div>
    )
}

function VerdictRow({ goal }: { goal: GoalView }) {
    return (
        <AreaRow color={COLOR.plain} to={goalLink(goal)} cols="grid-cols-[5px_minmax(0,1fr)_auto]">
            <span className="py-3">
                <span className="block font-medium leading-snug">{goal.name}</span>
                <span className="block text-[13px] leading-snug text-neutral-600">{goal.reason}</span>
            </span>
            <Tag tone={VERDICT[goal.verdict].tone}>{VERDICT[goal.verdict].label}</Tag>
        </AreaRow>
    )
}
