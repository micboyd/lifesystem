/**
 * What your latest session did for you. The 4-week trend can't show one good
 * day, so this looks at the session on its own and against the others of its
 * kind from the last 12 weeks, and says only what the numbers back up. Pure.
 */
import { pace, shortDate, type SnapActivity } from './fitnessCoach'
import { addDaysIso } from './garminTrends'
import { activityType } from './garminRun'

/** A session older than this is no longer news. */
const FRESH_DAYS = 2
const LOOK_BACK_DAYS = 84
/** Fewer past sessions than this and "best in 12 weeks" means nothing. */
const MIN_PAST = 3
const MAX_WINS = 3
/** Minutes in zones 4–5 that make a session a hard one. */
const HARD_MIN = 8
/** Garmin's training effect from which it says a session improves fitness. */
const TE_IMPROVING = 3
const SAME_BPM = 3
const FASTER = 1.02
/** Two sessions are alike when their lengths are within this share. */
const SAME_LENGTH = 0.25

export interface SessionWins {
    /** "Today · Treadmill run · 42 min" */
    eyebrow: string
    headline: string
    /** One to three, best first. */
    wins: string[]
    /** Why the 4-week numbers may not show it yet; null for an easy session. */
    note: string | null
}

type Sport = 'run' | 'ride' | 'walk' | 'other'

const dateOf = (a: SnapActivity) => a.startLocal.slice(0, 10)
const minutesOf = (a: SnapActivity) => (a.durationS ?? 0) / 60
const isTreadmill = (a: SnapActivity) => a.typeKey.includes('treadmill')

function sportOf(a: SnapActivity): Sport {
    if (a.typeKey.includes('running')) return 'run'
    if (/cycling|biking/.test(a.typeKey)) return 'ride'
    if (/walking|hiking/.test(a.typeKey)) return 'walk'
    return 'other'
}

/** Sessions of the same kind; anything unusual only matches its own type. */
function sameKind(a: SnapActivity, b: SnapActivity): boolean {
    const sport = sportOf(a)
    return sport === 'other' ? a.typeKey === b.typeKey : sport === sportOf(b)
}

/** Minutes in heart rate zones 4 and 5. */
function hardMinutes(a: SnapActivity): number {
    return ((a.zoneS?.[3] ?? 0) + (a.zoneS?.[4] ?? 0)) / 60
}

/** True when `now` beats every past session that has the figure, and enough of them do. */
function isBest(now: number | undefined, past: (number | undefined)[]): boolean {
    const known = past.filter((v): v is number => typeof v === 'number' && v > 0)
    return !!now && known.length >= MIN_PAST && known.every((v) => now > v)
}

/** Faster than the last like-for-like run at the same or a lower heart rate: the clearest sign of a fitter heart. */
function quickerForSameEffort(now: SnapActivity, past: SnapActivity[]): string | null {
    if (sportOf(now) !== 'run' || !now.avgSpeed || !now.avgHr) return null
    const alike = past.find(
        (p) =>
            p.avgSpeed &&
            p.avgHr &&
            isTreadmill(p) === isTreadmill(now) &&
            Math.abs(p.avgHr - now.avgHr!) <= SAME_BPM &&
            Math.abs(minutesOf(p) - minutesOf(now)) <= minutesOf(now) * SAME_LENGTH
    )
    if (!alike || now.avgSpeed < alike.avgSpeed! * FASTER) return null
    return `Faster for the same effort: ${pace(now.avgSpeed)}, up from ${pace(alike.avgSpeed!)} on ${shortDate(dateOf(alike))} at about the same heart rate.`
}

export function latestSession(activities: SnapActivity[], today: string): SessionWins | null {
    const sorted = activities
        .filter((a) => dateOf(a) <= today && minutesOf(a) >= 10)
        .sort((a, b) => b.startLocal.localeCompare(a.startLocal))
    // The day's main session, so a cool-down walk doesn't hide the run before it.
    const newest = sorted[0]
    if (!newest || dateOf(newest) < addDaysIso(today, -FRESH_DAYS)) return null
    const now = sorted
        .filter((a) => dateOf(a) === dateOf(newest))
        .reduce((best, a) => (hardMinutes(a) > hardMinutes(best) || (a.load ?? 0) > (best.load ?? 0) ? a : best))

    const from = addDaysIso(dateOf(now), -LOOK_BACK_DAYS)
    const past = sorted.filter((a) => a.startLocal < now.startLocal && dateOf(a) >= from && sameKind(now, a))
    const hard = hardMinutes(now)
    const isHard = hard >= HARD_MIN
    const minutes = Math.round(minutesOf(now))

    const wins: string[] = []
    const quicker = quickerForSameEffort(now, past)
    if (quicker) wins.push(quicker)
    if (isHard && isBest(hard, past.map(hardMinutes)))
        wins.push(`${Math.round(hard)} minutes of hard work, your most in 12 weeks.`)
    else if (isHard) wins.push(`${Math.round(hard)} minutes of hard work. That’s what makes your heart stronger.`)
    if (isBest(now.distanceM, past.map((a) => a.distanceM)))
        wins.push(`${(now.distanceM! / 1000).toFixed(1)} km, your furthest in 12 weeks.`)
    else if (isBest(now.durationS, past.map((a) => a.durationS)))
        wins.push(`${minutes} minutes, your longest in 12 weeks.`)
    if ((now.aerobicTE ?? 0) >= TE_IMPROVING) wins.push('Your watch rated it as a session that improves your fitness.')
    if (!wins.length) wins.push(`${minutes} minutes done. Regular sessions like this are what build fitness.`)

    const when = dateOf(now) === today ? 'Today' : dateOf(now) === addDaysIso(today, -1) ? 'Yesterday' : shortDate(dateOf(now))
    return {
        eyebrow: `${when} · ${activityType(now.typeKey)} · ${minutes} min`,
        headline: quicker ? 'You’re getting quicker' : isHard ? 'That was a proper hard session' : 'Another one done',
        wins: wins.slice(0, MAX_WINS),
        note: isHard ? noteFor(now) : null,
    }
}

function noteFor(a: SnapActivity): string {
    const treadmill = isTreadmill(a) ? ' Treadmill runs also don’t update your VO2 max.' : ''
    return `Fitness from one session takes a couple of weeks to show, so the 4-week numbers below won’t have caught up yet.${treadmill}`
}
