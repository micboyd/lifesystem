import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { bedtime, clockLabel, type Bedtime } from '../../lib/bedtime'
import type { WatchDay } from '../../lib/garminTrends'
import { getGarminHistory } from '../../services/garmin'

/** Tonight's bedtime from the stored watch history (no call to Garmin). Null while loading. */
export function useBedtime(today: string, nowMin: number): Bedtime | null {
    const wakeSetting = useAuth().user?.settings?.wakeTime
    const [days, setDays] = useState<WatchDay[] | null>(null)
    useEffect(() => {
        let live = true
        getGarminHistory()
            .then((h) => live && setDays(h.days ?? []))
            .catch(() => live && setDays([]))
        return () => {
            live = false
        }
    }, [today])
    return useMemo(
        () => (days ? bedtime(days, today, nowMin, wakeSetting) : null),
        [days, today, nowMin, wakeSetting]
    )
}

const DAY = 24 * 60
/** Minutes from a to b going forward round the clock. */
const ahead = (a: number, b: number) => (((b - a) % DAY) + DAY) % DAY

function span(min: number): string {
    const h = Math.floor(min / 60)
    const m = min % 60
    if (!h) return `${m} min`
    return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`
}

function Moon() {
    return (
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden className="shrink-0">
            <path d="M13.5 10.2A6 6 0 0 1 5.8 2.5 6 6 0 1 0 13.5 10.2Z" fill="currentColor" />
        </svg>
    )
}

/**
 * Tonight as a night-blue block, so it can't be mistaken for the day's figures:
 * the time to be in bed, how long to go, a strip of the night (falling asleep,
 * asleep, up) and how last night compared.
 */
export function BedtimeWidget({ b, nowMin, className = '' }: { b: Bedtime | null; nowMin: number; className?: string }) {
    if (!b) return <div className={`h-[208px] animate-pulse bg-[#e6e8ee] ${className}`} />

    const late = b.minutesToBed < 0
    const night = ahead(b.inBed, b.wake) || DAY
    const pct = (m: number) => (ahead(b.inBed, m) / night) * 100
    const dropPct = pct(b.asleepBy)
    // The now marker only while you should be in bed.
    const nowPct = late ? pct(nowMin) : null
    // Last night against the asleep-by time; minutes past midnight compared round the clock.
    const lastDiff =
        b.lastNight !== null ? ((b.lastNight - b.asleepBy + DAY + DAY / 2) % DAY) - DAY / 2 : null

    return (
        <Link
            to="/profile"
            title="Change your wake time in Profile"
            className={`block bg-[#1f2638] p-5 text-white sm:p-6 ${className}`}
        >
            <div className="flex items-center justify-between gap-4 text-[13px]">
                <span className="flex items-center gap-2 text-[#c9cfe0]">
                    <Moon />
                    Tonight
                </span>
                <span
                    className={`px-2 py-0.5 ${late ? 'bg-[#e8b04a] text-[#1f2638]' : 'bg-white/10 text-[#dfe3ee]'}`}
                >
                    {b.minutesToBed === 0
                        ? 'Bed now'
                        : late
                          ? `${span(-b.minutesToBed)} past bedtime`
                          : `${span(b.minutesToBed)} to go`}
                </span>
            </div>

            <p className="mt-4 text-[13px] text-[#9aa3bb]">Get into bed by</p>
            <p className="mt-1 text-[48px] leading-none tracking-[-0.04em]">{clockLabel(b.inBed)}</p>

            {/* The night, in bed to up */}
            <div className="relative mt-6">
                <div className="flex h-2 overflow-hidden">
                    <span className="block h-full bg-[#59647f]" style={{ width: `${dropPct}%` }} />
                    <span className="block h-full flex-1 bg-[#8d9ad0]" />
                </div>
                {nowPct !== null && (
                    <span
                        className="absolute -top-1 block h-4 w-0.5 bg-[#e8b04a]"
                        style={{ left: `calc(${nowPct}% - 1px)` }}
                        aria-label="Now"
                    />
                )}
                <div className="relative mt-2 h-9 text-[12px] leading-tight">
                    <span className="absolute left-0">
                        <span className="block">{clockLabel(b.inBed)}</span>
                        <span className="text-[#9aa3bb]">In bed</span>
                    </span>
                    <span className="absolute right-0 text-right">
                        <span className="block">{clockLabel(b.wake)}</span>
                        <span className="text-[#9aa3bb]">Up</span>
                    </span>
                </div>
            </div>

            <p className="mt-4 text-[13px] leading-[1.45] text-[#c9cfe0]">
                {span(b.fallAsleepMin)} to drop off, asleep by {clockLabel(b.asleepBy)} for{' '}
                {b.needFrom === 'watch' ? 'the' : 'a guessed'} {span(b.needMin)} you need
                {b.awakeMin > 0 && <>, plus {span(b.awakeMin)} you’re usually awake in the night</>}.
                {b.wakeFrom !== 'settings' && (
                    <span className="text-[#9aa3bb]">
                        {' '}
                        Up time is {b.wakeFrom === 'watch' ? 'your usual' : 'a guess'}: set it in Profile.
                    </span>
                )}
            </p>

            {lastDiff !== null && (
                <p className="mt-3 border-t border-white/10 pt-3 text-[13px] text-[#c9cfe0]">
                    Last night asleep at {clockLabel(b.lastNight!)}
                    {Math.abs(lastDiff) < 10 ? (
                        <span className="text-[#a8d5b8]"> · on time</span>
                    ) : lastDiff > 0 ? (
                        <span className="text-[#e8b04a]"> · {span(lastDiff)} late</span>
                    ) : (
                        <span className="text-[#a8d5b8]"> · {span(-lastDiff)} early</span>
                    )}
                </p>
            )}
        </Link>
    )
}
