/**
 * Tonight's bedtime, worked back from the time you get up:
 *   in bed = up − sleep you need − time awake in the night − time to fall asleep.
 * Sleep need and time awake come from the watch; the wake time from settings,
 * else the usual time the watch saw you wake. Pure — the clock is passed in.
 */
import type { WatchDay } from './garminTrends'
import { addDaysIso } from './garminTrends'

export const FALL_ASLEEP_MIN = 30
const DEFAULT_NEED_MIN = 8 * 60
const DAY = 24 * 60

export interface Bedtime {
    /** Minutes past midnight to be in bed by. */
    inBed: number
    /** Minutes past midnight to be asleep by. */
    asleepBy: number
    wake: number
    wakeFrom: 'settings' | 'watch' | 'default'
    needMin: number
    needFrom: 'watch' | 'default'
    /** Average time awake in the night, minutes (0 with no watch data). */
    awakeMin: number
    fallAsleepMin: number
    /** When the watch says you fell asleep last night, if it knows. */
    lastNight: number | null
    /** Minutes until bedtime (positive) or since it passed (negative). */
    minutesToBed: number
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
const wrap = (m: number) => ((Math.round(m) % DAY) + DAY) % DAY

/** "06:30" → 390; anything else → null. */
export function parseClock(s: string | undefined | null): number | null {
    const m = /^(\d{1,2}):(\d{2})$/.exec(s ?? '')
    if (!m) return null
    const h = Number(m[1])
    const min = Number(m[2])
    return h < 24 && min < 60 ? h * 60 + min : null
}

/** 1290 → "21:30". */
export function clockLabel(m: number): string {
    const w = wrap(m)
    return `${String(Math.floor(w / 60)).padStart(2, '0')}:${String(w % 60).padStart(2, '0')}`
}

export function bedtime(
    days: WatchDay[],
    today: string,
    nowMin: number,
    wakeSetting?: string | null,
    fallAsleepMin = FALL_ASLEEP_MIN
): Bedtime {
    const from = addDaysIso(today, -13)
    const recent = days.filter((d) => d.date >= from && d.date <= today)
    const nums = (k: keyof WatchDay) =>
        recent.map((d) => d[k]).filter((v): v is number => typeof v === 'number')

    // Garmin moves your sleep need night to night (training, sleep debt): the latest one wins.
    const latestNeed = [...recent]
        .sort((a, b) => b.date.localeCompare(a.date))
        .find((d) => typeof d.sleepNeedMin === 'number' && d.sleepNeedMin > 0)?.sleepNeedMin
    const needMin = latestNeed ?? DEFAULT_NEED_MIN

    const setWake = parseClock(wakeSetting)
    const usualWake = mean(nums('wakeTime'))
    const wake = setWake ?? (usualWake !== null ? Math.round(usualWake) : 7 * 60)

    // Waking in the night is part of the time in bed; a bad night or two shouldn't swing it far.
    const awakeMin = Math.min(60, Math.round(mean(nums('awakeMin')) ?? 0))

    const asleepBy = wrap(roundDown5(wake - needMin - awakeMin))
    const inBed = wrap(asleepBy - fallAsleepMin)

    const lastNight = recent.find((d) => d.date === today)?.bedtime ?? null

    // Ahead if bedtime comes round before the next wake-up; otherwise it has passed.
    const untilBed = wrap(inBed - nowMin)
    const untilWake = wrap(wake - nowMin)
    const minutesToBed = untilBed <= untilWake ? untilBed : untilBed - DAY

    return {
        inBed,
        asleepBy,
        wake,
        wakeFrom: setWake !== null ? 'settings' : usualWake !== null ? 'watch' : 'default',
        needMin,
        needFrom: latestNeed !== undefined ? 'watch' : 'default',
        awakeMin,
        fallAsleepMin,
        lastNight: typeof lastNight === 'number' ? wrap(lastNight) : null,
        minutesToBed,
    }
}

/** Round down to five minutes, so bedtime errs early: 22:07 → 22:05. */
function roundDown5(m: number) {
    return Math.floor(m / 5) * 5
}
