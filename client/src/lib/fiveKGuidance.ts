/**
 * What to do this week to keep a 5K moving, from the last four weeks of runs
 * and recovery. Each item is either a to-do or something you're already doing
 * ("on track"), so the list reinforces what's working as well as what's
 * missing. Running items are checked against the planner's next 7 days: each
 * says whether something that does the job is already booked. Pure: `today`
 * is passed in.
 */
import { addDaysIso, type WatchDay } from './garminTrends'
import type { SnapActivity } from './fitnessCoach'
import { sessionType, type SessionType } from './weeklyWorkouts'
import type { FitnessPlanEntry } from '../types'

/** Whether the planner's next 7 days already cover an item. */
export interface PlanCheck {
    booked: boolean
    /** "Thu · 6 × 2 min" when booked; what's short when not. */
    text: string
}

export interface GuideItem {
    key: string
    text: string
    detail: string
    /** Already doing this: shown as on track rather than a to-do. */
    onTrack: boolean
    /** Set for items the planner can hold (runs); absent for sleep and recovery. */
    plan?: PlanCheck
}

const HARD: SessionType[] = ['intervals', 'sprints', 'tempo', 'hills']

interface Planned {
    date: string
    name: string
    minutes: number
    type: SessionType
}

/** Running sessions booked from today to 6 days on: conditioning only, no mobility or recovery. */
function plannedRuns(entries: FitnessPlanEntry[], today: string): Planned[] {
    const to = addDaysIso(today, 6)
    return entries
        .filter((e) => !e.skipped && e.date >= today && e.date <= to && e.kind !== 'workout' && e.session)
        .filter((e) => e.session!.category !== 'Mobility')
        .map((e) => ({ date: e.date, name: e.session!.name, minutes: e.session!.duration, type: sessionType(e.session!) }))
        .filter((p) => p.type !== 'recovery' && p.type !== 'team')
        .sort((a, b) => (a.date < b.date ? -1 : 1))
}

function day(date: string): string {
    return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })
}

const booked = (p: Planned): PlanCheck => ({ booked: true, text: `${day(p.date)} · ${p.name}` })

const isRun = (a: SnapActivity) => a.typeKey.includes('running')
/** Garmin training effect that marks a hard session. */
const isHard = (a: SnapActivity) => (a.anaerobicTE ?? 0) >= 2 || (a.aerobicTE ?? 0) >= 4

function hm(min: number): string {
    const m = Math.round(min)
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

function avg(days: WatchDay[], field: 'sleepMin' | 'hrv' | 'restingHr', from: string, to: string): number | null {
    const xs = days
        .filter((d) => d.date >= from && d.date <= to)
        .map((d) => d[field])
        .filter((v): v is number => typeof v === 'number')
    return xs.length >= 3 ? xs.reduce((a, b) => a + b, 0) / xs.length : null
}

export function fiveKGuidance(
    days: WatchDay[],
    activities: SnapActivity[],
    today: string,
    change: number,
    entries: FitnessPlanEntry[] = []
): GuideItem[] {
    const plan = plannedRuns(entries, today)
    const planMin = plan.reduce((a, p) => a + p.minutes, 0)
    const start = addDaysIso(today, -27)
    const runs = activities.filter((a) => isRun(a) && a.startLocal.slice(0, 10) >= start && a.startLocal.slice(0, 10) <= today)
    const mins = (a: SnapActivity) => (a.movingS ?? a.durationS ?? 0) / 60
    const weekMin = runs.reduce((s, a) => s + mins(a), 0) / 4
    const perWeek = runs.length / 4
    const pct = Math.round(change * 100)
    const items: GuideItem[] = []

    // Volume: the lever the projection is built on.
    if (runs.length === 0) {
        items.push({
            key: 'volume',
            text: 'Get 2 or 3 runs in this week',
            detail: 'No runs in the last 4 weeks. Two or three easy 20–30 minute runs a week is where a 5K starts to move.',
            onTrack: false,
            plan:
                plan.length >= 2
                    ? { booked: true, text: `${plan.length} runs planned` }
                    : { booked: false, text: plan.length ? 'Only 1 run planned' : 'No runs planned' },
        })
    } else {
        const extra = Math.max(5, Math.round((weekMin * change) / 5) * 5)
        const goal = weekMin + extra
        items.push({
            key: 'volume',
            text: `Run about ${hm(goal)} this week`,
            detail: `You’ve averaged ${hm(weekMin)} a week over ${perWeek.toFixed(perWeek % 1 ? 1 : 0)} runs. ${pct}% more is about ${extra} extra minutes: add it to a run you already do.`,
            onTrack: false,
            plan:
                planMin >= goal - 5
                    ? { booked: true, text: `${hm(planMin)} planned` }
                    : {
                          booked: false,
                          text: planMin ? `${hm(planMin)} planned, ${hm(goal - planMin)} short` : 'No runs planned',
                      },
        })
    }

    // One harder session.
    const hard = runs.filter(isHard).length
    const hardPlan = plan.find((p) => HARD.includes(p.type))
    const qualityPlan: PlanCheck = hardPlan ? booked(hardPlan) : { booked: false, text: 'No faster session planned' }
    if (runs.length > 0)
        items.push(
            hard >= 3
                ? {
                      key: 'quality',
                      text: 'Keep your faster session each week',
                      detail: `${hard} hard sessions in 4 weeks. That’s what’s pulling your 5K down.`,
                      onTrack: true,
                      plan: qualityPlan,
                  }
                : {
                      key: 'quality',
                      text: 'Do one faster session',
                      detail: `Try 6 × 2 minutes hard with 2 minutes easy between. ${hard ? `Only ${hard} in 4 weeks` : 'None in 4 weeks'}; one a week sharpens your 5K the most.`,
                      onTrack: false,
                      plan: qualityPlan,
                  }
        )

    // One longer easy run.
    const longest = runs.reduce((m, a) => Math.max(m, mins(a)), 0)
    const longPlan = plan.find((p) => !HARD.includes(p.type) && p.minutes >= Math.max(40, Math.min(longest, 75)))
    const longCheck: PlanCheck = longPlan ? booked(longPlan) : { booked: false, text: 'No 40+ minute run planned' }
    if (runs.length > 0)
        items.push(
            longest >= 40
                ? {
                      key: 'long',
                      text: 'Keep one longer, easy run',
                      detail: `Your longest was ${hm(longest)}. It builds the engine your 5K runs on.`,
                      onTrack: true,
                      plan: longCheck,
                  }
                : {
                      key: 'long',
                      text: 'Make one run longer and slower',
                      detail: `Your longest was ${hm(longest)}. Build towards 40–45 minutes at an easy, chatty pace.`,
                      onTrack: false,
                      plan: longCheck,
                  }
        )

    // Everything else easy.
    if (runs.length >= 2)
        items.push({
            key: 'easy',
            text: 'Keep the other runs easy',
            detail: 'Slow enough to hold a conversation. Easy miles let you recover for the hard ones.',
            onTrack: false,
            plan: (() => {
                const easy = plan.filter((p) => p.type === 'easy')
                return easy.length
                    ? { booked: true, text: `${easy.length} easy run${easy.length > 1 ? 's' : ''} planned` }
                    : { booked: false, text: 'No easy runs planned' }
            })(),
        })

    // Sleep, this week.
    const sleep = avg(days, 'sleepMin', addDaysIso(today, -6), today)
    if (sleep !== null)
        items.push(
            sleep >= 420
                ? {
                      key: 'sleep',
                      text: 'Keep sleeping 7+ hours',
                      detail: `You’re averaging ${hm(sleep)} a night. Fitness is built while you recover.`,
                      onTrack: true,
                  }
                : {
                      key: 'sleep',
                      text: 'Aim for 7+ hours sleep',
                      detail: `You’re averaging ${hm(sleep)} a night this week. Fitness is built while you recover.`,
                      onTrack: false,
                  }
        )

    // Recovery slipping: HRV down or resting heart rate up across the 4 weeks.
    const hrvA = avg(days, 'hrv', start, addDaysIso(start, 6))
    const hrvB = avg(days, 'hrv', addDaysIso(today, -6), today)
    const rhrA = avg(days, 'restingHr', start, addDaysIso(start, 6))
    const rhrB = avg(days, 'restingHr', addDaysIso(today, -6), today)
    const hrvDrop = hrvA !== null && hrvB !== null && hrvA - hrvB >= 3
    const rhrRise = rhrA !== null && rhrB !== null && rhrB - rhrA >= 2
    if (hrvDrop || rhrRise)
        items.push({
            key: 'recover',
            text: 'Take an easy day when you feel flat',
            detail: `${hrvDrop ? `HRV is down ${Math.round(hrvA! - hrvB!)} ms` : `Resting heart rate is up ${Math.round(rhrB! - rhrA!)} bpm`} on 4 weeks ago, a sign you need more recovery. Swap a hard day for an easy one.`,
            onTrack: false,
        })

    return [...items.filter((i) => !i.onTrack), ...items.filter((i) => i.onTrack)]
}
