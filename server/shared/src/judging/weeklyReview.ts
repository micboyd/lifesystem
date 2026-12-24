import type { StarlingSpendItem } from './types'
import { addDays } from './dates'
import { mondayOf, type Consistency } from './consistency'
import { plainMoney } from './dates'

/** The watch's day, as far as the review reads it. */
export interface WatchDay {
    date: string
    sleepMin?: number
}
import { splitSpend } from './spendSplit'

/**
 * The weekly review: one finished week across training, food, sleep and money,
 * and the one thing most worth changing. The spending-only check-in on the
 * Statement is separate (lib/weekReview.ts).
 *
 * Pure.
 */

export interface ReviewWindow {
    /** Monday to Sunday of the week being reviewed. */
    start: string
    end: string
    /** What's still to come of the week after it: from today when that week is under way. */
    aheadFrom: string
    aheadTo: string
    /** Sunday: the week being reviewed ends today, so it can still change. */
    endsToday: boolean
}

/** On Sunday the review covers the week ending today; any other day, last week. */
export function reviewWindow(today: string): ReviewWindow {
    const monday = mondayOf(today)
    const endsToday = addDays(monday, 6) === today
    const start = endsToday ? monday : addDays(monday, -7)
    const aheadStart = addDays(start, 7)
    return {
        start,
        end: addDays(start, 6),
        aheadFrom: aheadStart > today ? aheadStart : today,
        aheadTo: addDays(aheadStart, 6),
        endsToday,
    }
}

/** A night under this many minutes counts as short. */
export const SHORT_NIGHT_MIN = 7 * 60

export interface SleepWeek {
    averageMin: number
    nights: number
    shortNights: number
}

/** Sleep over the nights the watch recorded; null when it recorded none. */
export function sleepBetween(days: WatchDay[], from: string, to: string): SleepWeek | null {
    const nights = days
        .filter((d) => d.date >= from && d.date <= to)
        .flatMap((d) => (d.sleepMin ? [d.sleepMin] : []))
    if (nights.length === 0) return null
    return {
        averageMin: Math.round(nights.reduce((sum, min) => sum + min, 0) / nights.length),
        nights: nights.length,
        shortNights: nights.filter((min) => min < SHORT_NIGHT_MIN).length,
    }
}

/** Everyday spending only: bills and big one-offs would swamp a single week. */
export function everydaySpendBetween(items: StarlingSpendItem[], from: string, to: string): number {
    const inRange = items.filter((t) => t.date >= from && t.date <= to)
    return splitSpend(inRange).find((g) => g.group === 'everyday')?.total ?? 0
}

export interface ReviewFacts {
    scores: Consistency
    /** There's been no weigh-in in the last week, counted from today rather than the reviewed week. */
    isWeighInDue: boolean
    sleep: SleepWeek | null
    spend: { week: number; before: number } | null
    /** How money is written; the page passes its own so hidden money stays hidden. */
    money?: (n: number, decimals?: number) => string
}

export interface Focus {
    /** Worded so it also reads as a to-do. */
    title: string
    reason: string
    to: string
    action: string
}

/** Misses smaller than this share of the week are ordinary life, not something to change. */
const MIN_GAP = 0.2

/** A rise in spending below this isn't worth raising, in pounds. */
const MIN_SPEND_RISE = 40

/** `gap` is the share of the week that missed, 0 to 1, so unlike areas can be ranked together. */
type Candidate = Focus & { gap: number }

const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0)

/** "6 h 20" */
export function sleepLabel(minutes: number): string {
    return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`
}

function trainingCandidates({ training }: Consistency): Candidate[] {
    const { done, of } = training.sessions
    return [
        {
            gap: share(of - done, of),
            title: 'Do every planned session',
            reason: `You did ${done} of ${of}. If that was too many, plan fewer and finish them.`,
            to: '/fitness',
            action: 'Open planner',
        },
    ]
}

function foodCandidates({ nutrition }: Consistency): Candidate[] {
    const { calories, protein } = nutrition
    const offTarget = calories.over + calories.under
    const proteinShort = protein.of - protein.done - protein.unlogged
    const link = { to: '/nutrition', action: 'Open meals' }
    return [
        {
            ...link,
            gap: share(calories.unlogged, calories.of),
            title: 'Log your food every day',
            reason: `Nothing was logged on ${calories.unlogged} of ${calories.of} days.`,
        },
        {
            ...link,
            gap: share(offTarget, calories.of),
            title: 'Stay on your calorie target',
            reason: `Off target on ${offTarget} of ${calories.of} days: ${calories.over} over, ${calories.under} under.`,
        },
        {
            ...link,
            gap: share(proteinShort, protein.of),
            title: 'Hit your protein every day',
            reason: `Short on ${proteinShort} of ${protein.of} days.`,
        },
    ]
}

function weighInCandidates({ body }: Consistency, isWeighInDue: boolean): Candidate[] {
    if (!isWeighInDue) return []
    const { done, of } = body.weighIns
    return [
        {
            gap: share(of - done, of),
            title: 'Weigh in this week',
            reason: 'It’s been more than a week, so your trend is out of date.',
            to: '/fitness?tab=body',
            action: 'Weigh in',
        },
    ]
}

function sleepCandidates(sleep: ReviewFacts['sleep']): Candidate[] {
    if (!sleep || sleep.averageMin >= SHORT_NIGHT_MIN) return []
    return [
        {
            gap: share(sleep.shortNights, sleep.nights),
            title: 'Get to bed earlier',
            reason: `You averaged ${sleepLabel(sleep.averageMin)}, with ${sleep.shortNights} of ${sleep.nights} nights under 7 hours.`,
            to: '/fitness?tab=coach',
            action: 'Open Coach',
        },
    ]
}

function spendCandidates(spend: ReviewFacts['spend'], formatMoney: (n: number, decimals?: number) => string): Candidate[] {
    if (!spend) return []
    const rise = spend.week - spend.before
    if (rise < MIN_SPEND_RISE) return []
    return [
        {
            gap: share(rise, spend.week),
            title: 'Rein in everyday spending',
            reason: `${formatMoney(rise, 0)} more than the week before.`,
            to: '/finances/statement',
            action: 'Open Statement',
        },
    ]
}

/** The area that missed by most; null when nothing missed by enough to matter. */
export function pickFocus({ scores, isWeighInDue, sleep, spend, money = plainMoney }: ReviewFacts): Focus | null {
    const worst = [
        ...trainingCandidates(scores),
        ...foodCandidates(scores),
        ...weighInCandidates(scores, isWeighInDue),
        ...sleepCandidates(sleep),
        ...spendCandidates(spend, money),
    ]
        .filter((c) => c.gap >= MIN_GAP)
        // Sorting is stable, so a tie goes to the area listed first.
        .sort((a, b) => b.gap - a.gap)[0]
    if (!worst) return null
    const { title, reason, to, action } = worst
    return { title, reason, to, action }
}
