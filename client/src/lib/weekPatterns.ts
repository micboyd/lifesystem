import type { Event } from '../types'
import { addDays } from './calendar'
import type { DayRecord } from './consistency'
import type { WatchDay } from './garminTrends'
import { SHORT_NIGHT_MIN } from './weeklyReview'

/**
 * Patterns between areas of life: what tends to go wrong together. Two sets of
 * days are compared, and a pattern is only reported when both sets are big
 * enough and far enough apart. They show what happens together, not why.
 *
 * Pure.
 */

/** Fewest sessions or days on each side before a comparison means anything. */
const MIN_SAMPLE = 5

/** Fewest percentage points between the two sides. */
const MIN_DIFFERENCE = 20

interface Tally {
    done: number
    of: number
}

export interface Pattern {
    id: string
    text: string
}

const percent = ({ done, of }: Tally) => Math.round((done / of) * 100)

function tally(records: DayRecord[], count: (d: DayRecord) => Tally): Tally {
    return records.map(count).reduce(
        (sum, t) => ({ done: sum.done + t.done, of: sum.of + t.of }),
        { done: 0, of: 0 }
    )
}

const sessionsDone = (d: DayRecord): Tally => ({ done: d.sessions.done, of: d.sessions.due })

/** Days with no food logged say nothing about how much was eaten. */
function caloriesOnTarget(d: DayRecord): Tally {
    const judged = d.calories !== null && d.calories !== 'unlogged'
    return { done: d.calories === 'on' ? 1 : 0, of: judged ? 1 : 0 }
}

/** The two percentages when the affected days are clearly worse, else null. */
function clearlyWorse(affected: Tally, others: Tally): { affected: number; others: number } | null {
    if (affected.of < MIN_SAMPLE || others.of < MIN_SAMPLE) return null
    const result = { affected: percent(affected), others: percent(others) }
    return result.others - result.affected >= MIN_DIFFERENCE ? result : null
}

function shortNightsAndTraining(records: DayRecord[], watchDays: WatchDay[]): Pattern[] {
    // The watch files a night under the morning it ended.
    const sleep = new Map(watchDays.map((d) => [d.date, d.sleepMin]))
    const known = records.filter((d) => sleep.get(d.date))
    const isShort = (d: DayRecord) => (sleep.get(d.date) ?? 0) < SHORT_NIGHT_MIN
    const found = clearlyWorse(
        tally(known.filter(isShort), sessionsDone),
        tally(known.filter((d) => !isShort(d)), sessionsDone)
    )
    if (!found) return []
    return [
        {
            id: 'sleep-training',
            text: `After under 7 hours’ sleep you do ${found.affected}% of your sessions. After a longer night it’s ${found.others}%.`,
        },
    ]
}

function drinkingPatterns(records: DayRecord[], events: Event[]): Pattern[] {
    const drinks = events.filter((e) => e.alcohol)
    const isDrinkingDay = (date: string) =>
        drinks.some((e) => e.startDate <= date && date <= e.endDate)
    const compare = (isAffected: (d: DayRecord) => boolean, count: (d: DayRecord) => Tally) =>
        clearlyWorse(
            tally(records.filter(isAffected), count),
            tally(records.filter((d) => !isAffected(d)), count)
        )

    const calories = compare((d) => isDrinkingDay(d.date), caloriesOnTarget)
    const nextDay = compare((d) => isDrinkingDay(addDays(d.date, -1)), sessionsDone)
    return [
        ...(calories
            ? [
                  {
                      id: 'drinking-calories',
                      text: `You hit your calories on ${calories.affected}% of days with drinks, and ${calories.others}% of other days.`,
                  },
              ]
            : []),
        ...(nextDay
            ? [
                  {
                      id: 'drinking-training',
                      text: `The day after drinks you do ${nextDay.affected}% of your sessions. On other days it’s ${nextDay.others}%.`,
                  },
              ]
            : []),
    ]
}

export function findPatterns(
    records: DayRecord[],
    watchDays: WatchDay[],
    events: Event[]
): Pattern[] {
    return [...shortNightsAndTraining(records, watchDays), ...drinkingPatterns(records, events)]
}
