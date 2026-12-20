/**
 * The Guide week: the next 7 days laid out day by day — which session, when
 * to be asleep, how many steps. A guide only; nothing is written to the planner.
 *
 * Planned sessions stay on their days. The week's other ideas are placed
 * around them: never two hard days in a row, the long run at the weekend,
 * strength sessions spaced out, a recovery session after a hard day, and
 * nothing but rest today when Coach says rest. Pure: no clock.
 */
import { addDaysIso } from './garminTrends'
import { clock, type CoachReport } from './fitnessCoach'
import type { WeekSuggestions } from './weeklyWorkouts'

/**
 * How an item differs from the planner:
 * keep: on the planner, leave it; add: not on the planner, add it;
 * swap: on the planner, but do `swapTo` instead; move: on the planner on
 * another day (`otherDay`), do it here; movedAway: on the planner here, but
 * do it on `otherDay`; remove: on the planner, drop it.
 */
export type GuideChange = 'keep' | 'add' | 'swap' | 'move' | 'movedAway' | 'remove'

export interface GuideItem {
    key: string
    /** "Hard intervals" */
    label: string
    /** The session's name; null when the library has nothing that fits. */
    name: string | null
    minutes: number | null
    hard: boolean
    /** Already on the planner (on this day, or on `otherDay` for a move). */
    planned: boolean
    change: GuideChange
    /** Why, in a few words, for anything but keep. */
    reason?: string
    /** For a swap: what to do instead. */
    swapTo?: { name: string; minutes: number | null }
    /** For a move: "Mon 21", the day it comes from or goes to. */
    otherDay?: string
}

export interface GuideSummary {
    add: number
    swap: number
    move: number
    remove: number
}

export interface GuideDay {
    date: string
    /** "Mon" */
    weekday: string
    /** "21" */
    day: string
    isToday: boolean
    items: GuideItem[]
    /** "23:45", or null without sleep data. */
    bedtime: string | null
    steps: number
    /** One short line: "Rest day. A walk and some stretching." */
    note: string
    /** True when anything on this day differs from the planner. */
    changed: boolean
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()

/** The order unplanned ideas are placed in: the fussiest first. */
const PLACE_ORDER = ['intervals', 'sprints', 'long', 'strength1', 'strength2', 'hills', 'easy', 'recovery']

const NO = -1000

/** Counts of each kind of change across the week, for the summary line. */
export function summarise(days: GuideDay[]): GuideSummary {
    const all = days.flatMap((d) => d.items)
    return {
        add: all.filter((x) => x.change === 'add').length,
        swap: all.filter((x) => x.change === 'swap').length,
        move: all.filter((x) => x.change === 'move').length,
        remove: all.filter((x) => x.change === 'remove').length,
    }
}

/** Whether an item still happens on its day (not dropped, not moved off it). */
const active = (x: GuideItem) => x.change !== 'remove' && x.change !== 'movedAway'
const isRecovery = (x: { key: string; label: string }) => x.key === 'recovery' || x.label === 'Recovery'

export function guideWeek(week: WeekSuggestions, report: CoachReport, today: string): GuideDay[] {
    const dates = Array.from({ length: 7 }, (_, i) => addDaysIso(today, i))
    const days: GuideItem[][] = dates.map(() => [])
    const at = (date: string) => dates.indexOf(date)
    const dayLabel = (i: number) => `${WEEKDAYS[weekdayOf(dates[i])]} ${Number(dates[i].slice(8, 10))}`

    // 1. What's on the planner, where it is. A Too easy / Too hard verdict makes it a swap.
    for (const s of week.slots)
        if (s.planned && at(s.planned.date) >= 0)
            days[at(s.planned.date)].push({
                key: s.key,
                label: s.label,
                name: s.planned.name,
                minutes: null,
                hard: s.hard,
                planned: true,
                change: s.instead ? 'swap' : 'keep',
                ...(s.instead
                    ? {
                          swapTo: { name: s.instead.name, minutes: s.instead.minutes },
                          reason: s.adjust > 0 ? 'You said it was too easy' : 'You said it was too hard',
                      }
                    : {}),
            })
    for (const p of week.alsoPlanned)
        if (at(p.date) >= 0)
            days[at(p.date)].push({ key: `also-${p.date}-${p.name}`, label: p.label, name: p.name, minutes: null, hard: p.hard, planned: true, change: 'keep' })

    const call = report.today?.call
    const on = (i: number) => (i >= 0 && i < 7 ? days[i].filter(active) : [])
    const hasHard = (i: number) => on(i).some((x) => x.hard)
    const hasStrength = (i: number) => on(i).some((x) => x.key.startsWith('strength') || /strength/i.test(x.name ?? '') || x.label === 'Strength')
    const gap = (i: number) => {
        // Distance to the nearest busy day, so sessions spread out rather than bunch at the start.
        let d = 1
        while (d < 4 && !(on(i - d).length || on(i + d).length)) d++
        return d
    }

    function score(i: number, s: { key: string; label: string; hard: boolean }): number {
        const here = on(i)
        if (here.filter((x) => !isRecovery(x)).length >= 2 || here.length >= 3) return NO
        if (i === 0 && call === 'rest' && !isRecovery(s)) return NO
        if (i === 0 && call === 'easy' && (s.hard || s.key === 'long' || s.key.startsWith('strength'))) return NO
        let v = -20 * here.length + 3 * gap(i)
        if (s.hard) {
            if (hasHard(i) || hasHard(i - 1) || hasHard(i + 1)) return NO
            if (hasStrength(i)) v -= 15
        }
        if (s.key === 'long') {
            if ([0, 6].includes(weekdayOf(dates[i]))) v += 15
            if (hasHard(i - 1) || hasHard(i)) v -= 10
        }
        if (s.key.startsWith('strength') || s.label === 'Strength') {
            if (hasStrength(i)) return NO
            if (hasStrength(i - 1) || hasStrength(i + 1)) v -= 8
            if (hasHard(i)) v -= 5
        }
        if (isRecovery(s)) {
            if (hasHard(i - 1)) v += 10
            if (hasHard(i)) v -= 10
        }
        return v
    }
    const bestDay = (s: { key: string; label: string; hard: boolean }, from = 0): number => {
        let best = -1
        let bestScore = NO
        for (let i = from; i < 7; i++) {
            const v = score(i, s)
            if (v > bestScore) {
                best = i
                bestScore = v
            }
        }
        return best
    }

    /** Take a planned item off day `i`: move it to the best free day, or drop it. */
    function relocate(i: number, item: GuideItem, reason: string) {
        item.change = 'movedAway'
        const to = bestDay(item, 1)
        if (to >= 0 && to !== i) {
            item.otherDay = dayLabel(to)
            item.reason = reason
            days[to].push({ ...item, change: 'move', otherDay: dayLabel(i), reason, key: `${item.key}-moved` })
        } else {
            item.change = 'remove'
            item.reason = reason
        }
    }

    // 2. Fix clashes on the planner. Training on a rest day goes elsewhere.
    if (call === 'rest' || call === 'easy')
        for (const item of on(0))
            if (call === 'rest' ? !isRecovery(item) : item.hard || item.key === 'long')
                relocate(0, item, call === 'rest' ? 'Coach says rest today' : 'Coach says keep today easy')
    // Two hard days in a row: the second one moves (or goes).
    for (let i = 0; i < 6; i++)
        if (hasHard(i) && hasHard(i + 1))
            for (const item of on(i + 1).filter((x) => x.hard)) relocate(i + 1, item, 'Two hard days in a row')

    // 3. Add the ideas that aren't on the planner yet.
    const toPlace = week.slots
        .filter((s) => !s.planned)
        .sort((a, b) => PLACE_ORDER.indexOf(a.key) - PLACE_ORDER.indexOf(b.key))
    for (const s of toPlace) {
        const best = bestDay(s)
        if (best < 0) continue
        days[best].push({
            key: s.key,
            label: s.label,
            name: s.pick?.name ?? null,
            minutes: s.pick?.minutes ?? null,
            hard: s.hard,
            planned: false,
            change: 'add',
            reason: s.why,
        })
    }

    // Bedtime: 15 minutes earlier than usual, a further 15 every 4 days, never past the goal.
    const sp = report.sleepPlan
    const bedFor = (i: number) => {
        if (!sp) return null
        if (sp.usual - sp.goal <= 0) return clock(sp.usual)
        return clock(Math.max(sp.goal, sp.usual - 15 - 15 * Math.floor(i / 4)))
    }

    return dates.map((date, i) => {
        const items = days[i]
        const training = on(i).filter((x) => !isRecovery(x))
        const note =
            on(i).some((x) => x.hard)
                ? 'Hard day. Eat well and get to bed on time.'
                : !training.length
                  ? i === 0 && call === 'rest'
                      ? 'Rest today. A gentle walk at most.'
                      : hasHard(i + 1)
                        ? 'Rest day, so you’re fresh for tomorrow.'
                        : 'Rest day. A walk and some stretching.'
                  : hasHard(i + 1)
                    ? 'Keep it easy: a hard day tomorrow.'
                    : 'Steady day.'
        return {
            date,
            weekday: WEEKDAYS[weekdayOf(date)],
            day: String(Number(date.slice(8, 10))),
            isToday: i === 0,
            items,
            bedtime: bedFor(i),
            steps: report.stepGoal,
            note,
            changed: items.some((x) => x.change !== 'keep'),
        }
    })
}
