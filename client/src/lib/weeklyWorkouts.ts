/**
 * "This week's workouts": ideas for the next 7 days, picked from the person's
 * own Strength and Conditioning libraries to close the gaps Coach found.
 *
 * Advice only — nothing is written to the planner. What's already planned in
 * the 7 days fills the matching slot, so the list never asks for a second
 * interval session when one is booked.
 *
 * Pure: no clock, no fetching.
 */
import { addDaysIso } from './garminTrends'
import type { Area, AreaKey, CoachReport, SnapActivity } from './fitnessCoach'
import type { ConditioningSession, FitnessPlanEntry, Workout } from '../types'

/** What a session does, read from its name, type and level. */
export type SessionType = 'intervals' | 'sprints' | 'tempo' | 'hills' | 'easy' | 'recovery' | 'team' | 'strength' | 'other'

export function sessionType(s: Pick<ConditioningSession, 'name' | 'category' | 'level'>): SessionType {
    const n = s.name.toLowerCase()
    if (/club|match|team/.test(n)) return 'team'
    if (s.category === 'Recovery' || /recovery|sauna|plunge/.test(n)) return 'recovery'
    if (/hill/.test(n)) return 'hills'
    if (/sprint|30s/.test(n)) return 'sprints'
    if (/4 ?× ?4|norwegian/.test(n) || s.category === 'HIIT') return 'intervals'
    if (/tempo|pyramid|ladder|progression|window/.test(n)) return 'tempo'
    if (s.level === 'easy' || /easy|run-walk/.test(n)) return 'easy'
    return 'other'
}

const LEVEL_RANK: Record<string, number> = { easy: 0, moderate: 1, hard: 2 }

/** Minutes of work in "8 × 30s", "6 × 2 min" or "4 × 4"; null for distances ("5 × 200 m") or no repeats. */
function workMinutes(name: string): number | null {
    const m = name.match(/(\d+)\s*[×x]\s*(\d+)\s*(min|s|m)?\b/i)
    if (!m) return null
    const [, n, len, unit] = m
    if (unit?.toLowerCase() === 'm') return null
    return (Number(n) * Number(len)) / (unit?.toLowerCase() === 's' ? 60 : 1)
}

/**
 * How hard a session is, for swapping: level first, then run-walks before
 * continuous running, then minutes of work (or the whole length).
 */
export function difficulty(s: Pick<ConditioningSession, 'name' | 'level' | 'duration'>): number {
    const level = LEVEL_RANK[s.level ?? 'moderate'] ?? 1
    const runWalk = /run-walk/i.test(s.name)
    return level * 10_000 + (runWalk ? 0 : 3_000) + 10 * (workMinutes(s.name) ?? s.duration ?? 0) + (s.duration ?? 0) / 100
}

/** A plain name for each kind of session. */
export const TYPE_LABEL: Record<SessionType, string> = {
    intervals: 'Hard intervals',
    sprints: 'Sprints',
    tempo: 'Tempo',
    hills: 'Hills',
    easy: 'Easy run',
    recovery: 'Recovery',
    team: 'Team session',
    strength: 'Strength',
    other: 'Session',
}

/** Session types that count as a hard day. */
export const HARD_TYPES: SessionType[] = ['intervals', 'sprints', 'team']

export interface WeekPick {
    kind: 'conditioning' | 'workout'
    id: string
    name: string
    /** Minutes, when the library says. */
    minutes: number | null
}

export interface WeekSlot {
    key: string
    /** "Hard intervals" */
    label: string
    /** Why, in one plain sentence. */
    why: string
    /** True for the hard ones: leave an easy day between them. */
    hard: boolean
    /** The library session to do; null when the library has nothing that fits. */
    pick: WeekPick | null
    /** Already on the planner in the next 7 days. */
    planned: { date: string; name: string } | null
    /** Your feedback so far: + harder, − easier. */
    adjust: number
    /** Whether the library has something easier / harder of this kind. */
    canEasier: boolean
    canHarder: boolean
    /** Said too easy/hard but nothing further that way in the library. */
    atLimit: boolean
    /** For a planned session you've rated: what to swap it for on the planner. */
    instead: WeekPick | null
    /** For strength: how to make the same workout easier or harder. */
    tip?: string
}

export interface WeekSuggestions {
    from: string
    to: string
    slots: WeekSlot[]
    /** Planned sessions that didn't fill a slot: they still count. */
    alsoPlanned: { date: string; name: string; hard: boolean; label: string }[]
    /** A short line for the top: why this many, and when to start. */
    note: string
}

interface Slot {
    key: string
    label: string
    why: string
    hard: boolean
    fills: SessionType[]
    choose: () => WeekPick | null
}

const tierOf = (areas: Record<AreaKey, Area>, k: AreaKey) => areas[k]?.tier ?? null
const notTop = (areas: Record<AreaKey, Area>, k: AreaKey) => {
    const t = tierOf(areas, k)
    return t !== null && t !== 'Excellent'
}
const weak = (areas: Record<AreaKey, Area>, k: AreaKey) => {
    const t = tierOf(areas, k)
    return t === 'Poor' || t === 'Fair'
}

function cond(s: ConditioningSession): WeekPick {
    return { kind: 'conditioning', id: s._id, name: s.name, minutes: s.duration || null }
}

/** The session whose length is closest to `minutes`; ties go to outdoor ones when `outdoor`. */
function closest(list: ConditioningSession[], minutes: number, outdoor = false): ConditioningSession | null {
    if (!list.length) return null
    const score = (s: ConditioningSession) => Math.abs((s.duration || 0) - minutes) - (outdoor && /outdoor/i.test(s.name) ? 8 : 0)
    return [...list].sort((a, b) => score(a) - score(b))[0]
}

export function suggestWeek(input: {
    report: CoachReport
    sessions: ConditioningSession[]
    workouts: Workout[]
    /** Planner entries from today to 6 days on. */
    entries: FitnessPlanEntry[]
    activities: SnapActivity[]
    today: string
    /** Easy-run heart-rate ceiling, for the wording. */
    easyMax?: number
    /** "Too easy" / "too hard" so far, by slot: +1 a step harder, −1 a step easier. */
    adjust?: Record<string, number>
}): WeekSuggestions {
    const { report, sessions, workouts, entries, activities, today } = input
    const from = today
    const to = addDaysIso(today, 6)
    const areas = Object.fromEntries(report.areas.map((a) => [a.key, a])) as Record<AreaKey, Area>
    const byType = (t: SessionType) => sessions.filter((s) => sessionType(s) === t)
    const used = new Set<string>()
    const take = (s: ConditioningSession | null): WeekPick | null => {
        if (!s) return null
        used.add(s._id)
        return cond(s)
    }
    const fresh = (list: ConditioningSession[]) => list.filter((s) => !used.has(s._id))

    // How much they train now: sessions a week over the last 4 weeks, walks aside.
    const since = addDaysIso(today, -28)
    const recent = activities.filter((a) => a.startLocal.slice(0, 10) >= since && !/walk/.test(a.typeKey))
    const perWeek = recent.length / 4
    const runs = recent.filter((a) => a.typeKey.includes('running'))
    const longest = Math.max(0, ...runs.map((r) => (r.durationS ?? 0) / 60))
    // A little more than now, never a big jump: between 3 and 6.
    const count = Math.max(3, Math.min(6, Math.round(perWeek) + 1))
    /** How long the long run should be: 10 minutes more than your longest lately, 40–75. */
    const longMin = Math.max(40, Math.min(75, Math.round(longest + 10)))

    const easyMax = input.easyMax
    const strength = [...workouts].sort((a, b) => a.order - b.order)
    const lowerFirst = weak(areas, 'hills')
    const strengthOrder = lowerFirst
        ? [...strength].sort((a, b) => Number(/lower/i.test(b.name)) - Number(/lower/i.test(a.name)))
        : strength
    let strengthUsed = 0
    const nextStrength = (): WeekPick | null => {
        const w = strengthOrder[strengthUsed++]
        return w ? { kind: 'workout', id: w._id, name: w.name, minutes: w.duration || null } : null
    }

    const all: (Slot | false)[] = [
        notTop(areas, 'vo2max') && {
            key: 'intervals',
            label: 'Hard intervals',
            why: 'The best way to raise your fitness score (VO2 max).',
            hard: true,
            fills: ['intervals'],
            choose: () =>
                take(
                    fresh(byType('intervals')).find((s) => /4 ?× ?4|norwegian/i.test(s.name)) ??
                        closest(fresh(byType('intervals')), 35)
                ),
        },
        notTop(areas, 'endurance') && {
            key: 'long',
            label: 'Long easy run',
            why: `Builds stamina. Keep it slow${easyMax ? `, heart rate under ${easyMax}` : ''}. Outdoors if you can, so your watch updates your fitness score.`,
            hard: false,
            fills: ['easy'],
            choose: () => take(closest(fresh(byType('easy')), longMin, true)),
        },
        {
            key: 'strength1',
            label: 'Strength',
            why: notTop(areas, 'body') ? 'Keeps your muscle while you lose weight.' : 'Keeps you strong and injury-free.',
            hard: false,
            fills: ['strength'],
            choose: nextStrength,
        },
        {
            key: 'easy',
            label: 'Easy run',
            why: `Most runs should feel this easy${easyMax ? `: heart rate under ${easyMax}` : ''}. Walk breaks are fine.`,
            hard: false,
            fills: ['easy'],
            choose: () => take(closest(fresh(byType('easy')), 30)),
        },
        {
            key: 'strength2',
            label: 'Strength',
            why: lowerFirst ? 'Leg strength helps on hills.' : 'Your second strength session of the week.',
            hard: false,
            fills: ['strength'],
            choose: nextStrength,
        },
        !!report.areas.find((a) => a.key === 'balance')?.actions.some((x) => x.includes('very hard')) && {
            key: 'sprints',
            label: 'Sprints',
            why: 'Your watch says you’re missing very hard work. Short and sharp.',
            hard: true,
            fills: ['sprints', 'team'],
            choose: () => take(fresh(byType('sprints')).find((s) => /field/i.test(s.name)) ?? closest(fresh(byType('sprints')), 30)),
        },
        weak(areas, 'hills') && {
            key: 'hills',
            label: 'Hills',
            why: 'Builds strength for going uphill.',
            hard: false,
            fills: ['hills'],
            choose: () => take(closest(fresh(byType('hills')), 30)),
        },
    ]
    const candidates = all.filter((s): s is Slot => !!s)
    // A tired body gets a recovery session too, on top of the training.
    const tired = weak(areas, 'stress') || weak(areas, 'recovery') || report.today?.call === 'rest'
    if (tired)
        candidates.push({
            key: 'recovery',
            label: 'Recovery',
            why: 'Helps you recover. Counts as an easy day.',
            hard: false,
            fills: ['recovery'],
            choose: () => take(closest(fresh(byType('recovery')), 20)),
        })

    // What's already planned fills its slot first. Only a run long enough counts as the long run.
    const planned = entries
        .filter((e) => !e.skipped && e.date >= from && e.date <= to)
        .map((e) => ({
            date: e.date,
            name: e.session?.name ?? e.workout?.name ?? 'Planned session',
            minutes: e.session?.duration ?? null,
            id: e.session?._id ?? null,
            type: (e.kind === 'workout' ? 'strength' : e.session ? sessionType(e.session) : 'other') as SessionType,
        }))
        .sort((a, b) => (a.date < b.date ? -1 : 1))
    const filled = new Map<string, { date: string; name: string; id: string | null }>()
    const alsoPlanned: WeekSuggestions['alsoPlanned'] = []
    for (const p of planned) {
        const slot = candidates.find(
            (s) => !filled.has(s.key) && s.fills.includes(p.type) && (s.key !== 'long' || (p.minutes ?? 0) >= longMin - 5)
        )
        if (slot) filled.set(slot.key, { date: p.date, name: p.name, id: p.id })
        else alsoPlanned.push({ date: p.date, name: p.name, hard: HARD_TYPES.includes(p.type), label: TYPE_LABEL[p.type] })
    }

    // Planned sessions always show; new ideas fill the rest, most useful first, up to `count`.
    // A full planner still gets the single most useful idea it's missing.
    let room = Math.max(1, count - candidates.filter((s) => s.key !== 'recovery' && filled.has(s.key)).length)
    const chosen = candidates.filter((s) => s.key === 'recovery' || filled.has(s.key) || room-- > 0)

    const slots: WeekSlot[] = chosen.map((s) => {
        const p = filled.get(s.key) ?? null
        const adjust = input.adjust?.[s.key] ?? 0
        const base = p ? null : s.choose()
        const out: WeekSlot = {
            key: s.key,
            label: s.label,
            why: s.why,
            hard: s.hard,
            planned: p ? { date: p.date, name: p.name } : null,
            pick: base,
            adjust,
            canEasier: false,
            canHarder: false,
            atLimit: false,
            instead: null,
        }
        // Strength workouts don't have harder and easier versions: the weights do.
        if (s.fills.includes('strength')) {
            out.canEasier = out.canHarder = !!(base || p)
            if (adjust > 0) out.tip = 'Add a little weight, or one more set of each exercise.'
            if (adjust < 0) out.tip = 'Use lighter weights, and stop 2–3 reps before you can’t do any more.'
            return out
        }
        const current = sessions.find((x) => x._id === (p ? p.id : base?.id))
        if (!current) return out
        // The same kind of session, not taken by another slot, in order of difficulty.
        const types: SessionType[] = s.fills.filter((t) => t !== 'team')
        let pool = sessions.filter((x) => types.includes(sessionType(x)) && (x._id === current._id || !used.has(x._id)))
        const outdoor = /outdoor/i.test(current.name)
        const samePlace = pool.filter((x) => /outdoor/i.test(x.name) === outdoor)
        if (samePlace.length >= 2) pool = samePlace
        pool.sort((a, b) => difficulty(a) - difficulty(b))
        const at = pool.findIndex((x) => x._id === current._id)
        const to = Math.max(0, Math.min(pool.length - 1, at + adjust))
        out.canEasier = to > 0
        out.canHarder = to < pool.length - 1
        out.atLimit = adjust !== 0 && to === at
        if (to !== at) {
            if (p) out.instead = cond(pool[to])
            else {
                used.delete(current._id)
                used.add(pool[to]._id)
                out.pick = cond(pool[to])
            }
        }
        return out
    })

    const plannedCount = slots.filter((s) => s.planned).length
    const restToday = report.today?.call === 'rest' || report.today?.call === 'easy'
    const note =
        `${slots.length} sessions over the next 7 days` +
        (perWeek === 0
            ? '.'
            : count === Math.round(perWeek) + 1
              ? ', one more than you usually do.'
              : count <= Math.round(perWeek)
                ? ', about what you usually do.'
                : '.') +
        (plannedCount ? ` ${plannedCount === slots.length ? 'All' : plannedCount} ${plannedCount === 1 ? 'is' : 'are'} already on your planner.` : '') +
        (restToday ? ' Today is a rest day, so start tomorrow.' : '') +
        (slots.filter((s) => s.hard).length > 1 ? ' Leave an easy day between the hard ones.' : '')

    return { from, to, slots, alsoPlanned, note }
}
