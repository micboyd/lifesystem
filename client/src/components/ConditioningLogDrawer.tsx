import { useEffect, useMemo, useRef, useState } from 'react'
import Drawer from './Drawer'
import Button from './Button'
import DatePicker from './DatePicker'
import Textarea from './Textarea'
import Input from './Input'
import EffortPicker from './conditioning/EffortPicker'
import SessionSteps from './session/SessionSteps'
import { SaveStatus } from './SessionPace'
import { SummaryExerciseList, SummaryStats, type SummaryRow } from './session/WorkoutSummary'
import { conditioningPayload, useConditioningLog, type RunFields } from './useConditioningLog'
import { parseTime } from '../lib/fitnessGoals'
import LiveRouteMap, { type LiveProgress } from './route/LiveRouteMap'
import { listRoutes, type RunRoute } from '../services/routes'
import { routeInUse } from '../lib/plotRun'
import { routeStepMarkers, sessionDistance } from '../lib/routeDistance'
import { useToast } from '../context/ToastContext'
import { useWakeLock } from './useWakeLock'
import NowView, { type NowState } from './session/NowView'
import { sectionSteps } from '../lib/repSteps'
import { todayKey } from '../lib/calendar'
import { flattenPhases } from '../lib/phases'
import {
    driftLabel,
    driftTone,
    paceOf,
    readTaps,
    timeOfDay,
    type DriftTone,
} from '../lib/sessionPace'
import type { ConditioningSession } from '../types'

const PHASE_NAME: Record<string, string> = {
    warmUp: 'Warm-up',
    main: 'Main',
    coolDown: 'Cool-down',
}

const DELTA_TONE: Record<DriftTone, string> = {
    on: 'bg-emerald-50 text-emerald-700',
    behind: 'bg-amber-50 text-amber-700',
    ahead: 'bg-sky-50 text-sky-700',
}

/** A conditioning session to log, and where it's kept. */
export interface ConditioningLogTarget {
    session: ConditioningSession
    /** YYYY-MM-DD the session is logged to. */
    date: string
    /** Where the presses are kept on the device. */
    tapsKey: string
    /** Where the sub-list step ticks are kept on the device. */
    stepsKey: string
    /** The log already written for it, when picking a session back up. */
    existingLogId: string | null
    /** That log's notes, so the wrap-up starts from them. */
    notes?: string
    /** Its effort rating, the same way. */
    rpe?: number
    /** The planned entry, when logging from the planner — its chosen route shows live. */
    entryId?: string
}

/**
 * Logging a conditioning session: one screen with the whole session — each
 * part's Completed button, round counters and sub-lists, with the pace on top —
 * then a wrap-up with what was done, notes, the date, and Finish. Opened from a
 * planned session's overview or the Session Library.
 *
 * Every press lands on the device and autosaves a moment later (the first save
 * creates the log, ticking the session off); Finish saves once more and closes.
 */
export default function ConditioningLogDrawer({
    target,
    onClose,
    onLogged,
}: {
    target: ConditioningLogTarget | null
    onClose: () => void
    /** A log was written for the session (its first save, or Finish) — on this day. */
    onLogged?: (logId: string, date: string) => void
}) {
    const toast = useToast()
    // Retain the last target while the drawer animates closed.
    const [view, setView] = useState<ConditioningLogTarget | null>(target)
    const [step, setStep] = useState<'log' | 'wrap'>('log')
    const [date, setDate] = useState(target?.date ?? todayKey())
    /** Undefined until edited, so autosaves leave the log's notes alone. */
    const [notes, setNotes] = useState<string | undefined>(undefined)
    /** Undefined until tapped, null once cleared. */
    const [rpe, setRpe] = useState<number | null | undefined>(undefined)
    /** A run's distance and time as typed, undefined until edited (like notes). */
    const [runText, setRunText] = useState<{ km: string; time: string } | undefined>(undefined)
    const run = useMemo((): RunFields | undefined => {
        if (!runText) return undefined
        const km = Number(runText.km)
        const mins = runText.time.trim() ? parseTime(runText.time) : null
        return {
            distanceKm: runText.km.trim() && Number.isFinite(km) && km > 0 ? km : null,
            durationSec: mins && mins > 0 ? Math.round(mins * 60) : null,
        }
    }, [runText])
    const [finishing, setFinishing] = useState(false)
    /** The big rep-you're-on view, or the whole session as a list. */
    const [mode, setMode] = useState<'now' | 'list'>('now')
    const top = useRef<HTMLDivElement>(null)

    // A new session opening: start on the session, or on the wrap-up when every
    // part was already completed on this device.
    if (target && target !== view) {
        const parts = flattenPhases(target.session).length
        const done = Object.keys(readTaps(target.tapsKey).completedAt).length
        setView(target)
        setStep(parts > 0 && done >= parts ? 'wrap' : 'log')
        setDate(target.date)
        setNotes(undefined)
        setRpe(undefined)
        setRunText(undefined)
    }

    const session = view?.session ?? null
    const logger = useConditioningLog({
        entryId: target ? target.tapsKey : null,
        session: target ? session : null,
        date,
        existingLogId: view?.existingLogId ?? null,
        notes,
        run,
        rpe,
        onCreated: (logId) => onLogged?.(logId, date),
    })
    // In the gym the phone sits on the treadmill or the floor: keep it awake.
    useWakeLock(!!target)

    // The planned entry's route (or the session's own, from "Plot a run"), shown live at the top while logging today.
    const [route, setRoute] = useState<{ key: string; route: RunRoute } | null>(null)
    const entryId = target?.entryId
    const sessionId = target?.session._id
    const routeKey = `${sessionId}:${entryId ?? ''}`
    useEffect(() => {
        if (!sessionId) return
        let live = true
        listRoutes(sessionId)
            .then((rs) => {
                const chosen = routeInUse(rs, entryId)
                if (live) setRoute(chosen ? { key: routeKey, route: chosen } : null)
            })
            .catch(() => live && setRoute(null))
        return () => {
            live = false
        }
    }, [entryId, sessionId, routeKey])
    const liveRoute = route && route.key === routeKey && date === todayKey() ? route.route : null
    const routeSteps = useMemo(() => {
        if (!liveRoute || !session) return []
        const planned = sessionDistance(session)
        return planned.steps.length ? routeStepMarkers(planned.steps, liveRoute.distanceM) : []
    }, [liveRoute, session])

    // A rep counted: the last one finishes the part — no separate Completed press.
    function count(i: number, n: number) {
        if (!session) return
        logger.count(i, n)
        const rounds = flattenPhases(session)[i]?.item.rounds ?? 0
        if (rounds > 0 && n >= rounds && logger.taps.completedAt[i] == null) logger.complete(i)
    }

    // The part you're on (the first not completed), for the full-screen map.
    const progress = useMemo((): LiveProgress | undefined => {
        if (!liveRoute || !session) return undefined
        const parts = flattenPhases(session)
        const i = parts.findIndex((_, k) => logger.taps.completedAt[k] == null)
        if (i < 0) return { part: null, where: `${parts.length} of ${parts.length} parts done` }
        const { phase, item } = parts[i]
        const done = logger.taps.counts[i] ?? 0
        const rounds = item.rounds ?? 0
        const label = item.roundLabel ? item.roundLabel.replace(/s$/, '') : 'Round'
        return {
            part: item.name,
            where: `${PHASE_NAME[phase] ?? phase} · part ${i + 1} of ${parts.length}`,
            round: rounds > 0 ? `${label} ${Math.min(done + 1, rounds)}/${rounds}` : undefined,
            action:
                rounds > 0
                    ? { label: `${label} done`, onPress: () => count(i, done + 1) }
                    : { label: 'Completed', onPress: () => logger.complete(i) },
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [liveRoute, session, logger.taps])

    // Done in the footer: the rep you're on, or the section when it has no reps.
    function pressDone() {
        if (!session) return
        const parts = flattenPhases(session)
        const i = parts.findIndex((_, k) => logger.taps.completedAt[k] == null)
        if (i < 0) return
        const rounds = parts[i].item.rounds ?? 0
        if (rounds > 0) count(i, Math.min(logger.taps.counts[i] ?? 0, rounds) + 1)
        else logger.complete(i)
    }

    // A row in the whole-session list: tick up to a rep, or untick back to it.
    function tapRep(i: number, rep: number, done: boolean) {
        if (!session) return
        const rounds = flattenPhases(session)[i]?.item.rounds ?? 0
        if (rounds > 0) count(i, done ? rep : rep + 1)
        else if (done) logger.undo(i)
        else logger.complete(i)
    }

    // The same as a step list for the Now view: the section's reps with their
    // planned times, the one you're on, what's done before it and what's after.
    const big = useMemo((): NowState | null => {
        if (!session) return null
        const parts = flattenPhases(session)
        const open = (k: number) => logger.taps.completedAt[k] == null
        const i = parts.findIndex((_, k) => open(k))
        if (i < 0) return null
        const { phase, item } = parts[i]
        const reps = sectionSteps(item)
        if (reps.length === 0) return null
        const done = Math.min(logger.taps.counts[i] ?? 0, reps.length - 1)
        const label = item.roundLabel?.trim() ? item.roundLabel.trim().replace(/s$/, '') : 'Rep'
        const pace = paceOf(
            parts.map(({ item: p }) => ({ startMin: p.startMin, endMin: p.endMin })),
            parts.map((_, k) => logger.taps.completedAt[k] ?? null)
        )
        return {
            phase: PHASE_NAME[phase] ?? phase,
            part: item.name,
            partIndex: i,
            partCount: parts.length,
            repLabel: `${label.charAt(0).toUpperCase()}${label.slice(1)}`,
            reps,
            done,
            drift: pace.drift,
            before: parts
                .filter((_, k) => k < i)
                .map(({ item: p }) => ({ name: p.name, reps: sectionSteps(p) })),
            upcoming: parts
                .map((p, k) => ({ ...p, k }))
                .filter(({ k }) => k > i && open(k))
                .map(({ phase: ph, item: p }) => ({
                    name: p.name,
                    phase: PHASE_NAME[ph] ?? ph,
                    reps: sectionSteps(p),
                })),
        }
    }, [session, logger.taps])

    useEffect(() => {
        top.current?.scrollIntoView({ block: 'start' })
    }, [step, mode])

    async function finish() {
        if (!session) return
        setFinishing(true)
        try {
            if (!(await logger.saveNow())) throw new Error('save failed')
            if (logger.logId) onLogged?.(logger.logId, date)
            toast.show(`Logged “${session.name}”.`, 'success')
            onClose()
        } catch {
            toast.show('Could not save that — please try again.', 'danger')
        } finally {
            setFinishing(false)
        }
    }

    return (
        <Drawer
            open={!!target}
            onClose={onClose}
            size="3xl"
            title={session?.name ?? 'Log session'}
            footer={
                <div className="flex w-full flex-col gap-3">
                    {step === 'log' && big && (
                        <button
                            type="button"
                            onClick={pressDone}
                            className="label-caps inline-flex h-[52px] w-full items-center justify-center gap-2.5 bg-neutral-900 text-white transition-colors hover:bg-black active:bg-neutral-800"
                        >
                            <i className="fa-solid fa-check" aria-hidden="true" />
                            {big.reps.length > 1 ? `${big.repLabel} ${big.done + 1} done` : 'Done'}
                        </button>
                    )}
                    <div className="flex w-full items-center gap-3">
                        <div className="mr-auto min-w-0">
                            <SaveStatus state={logger.saveState} savedAt={logger.savedAt} />
                        </div>
                        {step === 'wrap' ? (
                            <>
                                <Button
                                    variant="secondary"
                                    icon="fa-solid fa-arrow-left"
                                    onClick={() => setStep('log')}
                                    aria-label="Back to the session"
                                >
                                    <span className="hidden sm:inline">Back</span>
                                </Button>
                                <Button
                                    icon="fa-solid fa-flag-checkered"
                                    onClick={finish}
                                    disabled={finishing}
                                >
                                    {finishing ? 'Saving…' : 'Finish session'}
                                </Button>
                            </>
                        ) : (
                            <Button
                                variant={big ? 'ghost' : 'primary'}
                                size={big ? 'sm' : 'md'}
                                onClick={() => setStep('wrap')}
                            >
                                Wrap up
                                <i
                                    className="fa-solid fa-arrow-right ml-2 text-xs"
                                    aria-hidden="true"
                                />
                            </Button>
                        )}
                    </div>
                </div>
            }
        >
            {session && (
                <div ref={top} className="scroll-mt-5">
                    {step === 'log' ? (
                        <div className="flex flex-col gap-6">
                            {big && (
                                <div className="grid grid-cols-2 bg-[#f4f4f4] p-[3px]">
                                    {(
                                        [
                                            ['now', 'Now'],
                                            ['list', 'Whole session'],
                                        ] as const
                                    ).map(([v, label]) => (
                                        <button
                                            key={v}
                                            type="button"
                                            aria-pressed={mode === v}
                                            onClick={() => setMode(v)}
                                            className={`h-[38px] transition-colors ${mode === v ? 'bg-white font-medium text-neutral-900' : 'text-neutral-600'}`}
                                        >
                                            {label}
                                        </button>
                                    ))}
                                </div>
                            )}
                            {big && mode === 'now' && <NowView now={big} />}
                            {liveRoute && (
                                <LiveRouteMap
                                    key={liveRoute._id}
                                    route={liveRoute}
                                    steps={routeSteps}
                                    progress={progress}
                                />
                            )}
                            {(mode === 'list' || !big) && (
                                <SessionSteps
                                    session={session}
                                    counts={logger.taps.counts}
                                    completedAt={logger.taps.completedAt}
                                    onRep={tapRep}
                                    onUndo={logger.undo}
                                />
                            )}
                        </div>
                    ) : (
                        <WrapUp
                            session={session}
                            completedAt={logger.taps.completedAt}
                            counts={logger.taps.counts}
                            duration={conditioningPayload(session, date, logger.taps).duration ?? 0}
                            notes={notes ?? view?.notes ?? ''}
                            rpe={rpe === undefined ? (view?.rpe ?? null) : rpe}
                            onRpe={(v) => {
                                setRpe(v)
                                logger.touch()
                            }}
                            date={date}
                            onNotes={(v) => {
                                setNotes(v)
                                logger.touch()
                            }}
                            run={runText ?? { km: '', time: '' }}
                            runBad={!!runText?.time.trim() && !run?.durationSec}
                            onRun={(v) => {
                                setRunText(v)
                                logger.touch()
                            }}
                            onDate={(v) => {
                                setDate(v)
                                logger.touch()
                            }}
                            onBack={() => setStep('log')}
                        />
                    )}
                </div>
            )}
        </Drawer>
    )
}

// ─── Wrap-up ────────────────────────────────────────────────────────────────────

function WrapUp({
    session,
    completedAt,
    counts,
    duration,
    notes,
    date,
    onNotes,
    onDate,
    onBack,
    run,
    runBad,
    onRun,
    rpe,
    onRpe,
}: {
    /** How hard it felt, 1–10. */
    rpe: number | null
    onRpe: (v: number | null) => void
    /** A run's distance and time as typed. */
    run: { km: string; time: string }
    /** The time doesn't read as minutes, mm:ss or h:mm:ss. */
    runBad: boolean
    onRun: (v: { km: string; time: string }) => void
    session: ConditioningSession
    completedAt: Record<number, number>
    counts: Record<number, number>
    duration: number
    notes: string
    date: string
    onNotes: (v: string) => void
    onDate: (v: string) => void
    onBack: () => void
}) {
    return (
        <div className="flex flex-col gap-7">
            <header>
                <h3 className="text-[30px] font-normal leading-[1.1] tracking-[-0.025em] text-neutral-900">
                    Session done.
                </h3>
                <p className="mt-2 text-neutral-600">
                    Check it over, add a note, and finish.
                </p>
            </header>

            <ConditioningSummary
                session={session}
                completedAt={completedAt}
                counts={counts}
                duration={duration}
                onPartClick={onBack}
            />

            {session.category !== 'Recovery' && <EffortPicker value={rpe} onChange={onRpe} />}

            {(session.category === 'Cardio' || session.category === 'Endurance' || run.km || run.time) && (
                <div className="grid grid-cols-2 gap-3">
                    <Input
                        label="Distance (km)"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="0.01"
                        placeholder="Optional"
                        value={run.km}
                        onChange={(e) => onRun({ ...run, km: e.target.value })}
                    />
                    <Input
                        label="Time"
                        inputMode="numeric"
                        placeholder="e.g. 26:30"
                        value={run.time}
                        onChange={(e) => onRun({ ...run, time: e.target.value })}
                        error={runBad ? 'Write it as mm:ss or h:mm:ss' : undefined}
                        hint="For a run without the watch. A watch run brings its own."
                    />
                </div>
            )}

            <Textarea
                label="Notes"
                rows={3}
                placeholder="How did it go? Anything to remember for next time…"
                value={notes}
                onChange={(e) => onNotes(e.target.value)}
            />

            <div className="flex flex-col gap-1.5">
                <label className="text-[13px] font-medium text-neutral-700">Date</label>
                <DatePicker
                    value={date}
                    maxDate={todayKey()}
                    onChange={(v) => onDate(typeof v === 'string' ? v : todayKey())}
                />
            </div>
        </div>
    )
}

// ─── Summary ────────────────────────────────────────────────────────────────────

/**
 * A session's totals, pace and parts as done — the wrap-up's read-out, and the
 * same layout a finished session shows in the planner and the Sessions log.
 */
export function ConditioningSummary({
    session,
    completedAt,
    counts,
    duration,
    allDone = false,
    onPartClick,
}: {
    session: ConditioningSession
    /** When each part was completed (ms), by its index across the phases. */
    completedAt: Record<number, number>
    counts: Record<number, number>
    duration: number
    /** Logged without part times (a quick "Mark as done") — every part counts as done. */
    allDone?: boolean
    /** Makes each part a button, e.g. back to it in the logger. */
    onPartClick?: () => void
}) {
    const parts = flattenPhases(session)
    const times = parts.map((_, i) => completedAt[i] ?? null)
    const pace = paceOf(
        parts.map(({ item }) => ({ startMin: item.startMin, endMin: item.endMin })),
        times
    )
    const partsDone = allDone ? parts.length : times.filter((t) => t !== null).length
    // A done part did all its reps, even when they weren't tapped one by one.
    const repsDone = (i: number, rounds: number) =>
        allDone || times[i] !== null ? rounds : Math.min(counts[i] ?? 0, rounds)
    const counted = parts.filter(({ item }) => item.rounds)
    const roundsDone = parts.reduce(
        (n, { item }, i) => n + (item.rounds ? repsDone(i, item.rounds) : 0),
        0
    )
    const roundsTarget = counted.reduce((n, { item }) => n + (item.rounds ?? 0), 0)

    const rows: SummaryRow[] = parts.map(({ phase, item }, i) => {
        const t = times[i]
        const delta = pace.delta[i]
        const chips = [
            ...(item.rounds
                ? [`${repsDone(i, item.rounds)}/${item.rounds} ${item.roundLabel || 'rounds'}`]
                : []),
            ...(t !== null ? [timeOfDay(t)] : []),
            ...(t !== null && delta != null ? [driftLabel(delta)] : []),
        ]
        return {
            key: i,
            name: item.name,
            phase,
            progress: t !== null || allDone ? 'all' : counts[i] ? 'some' : 'none',
            sets: chips,
            detail: allDone || t !== null ? 'Done' : 'Not completed',
            onClick: onPartClick,
        }
    })

    return (
        <>
            <SummaryStats
                items={[
                    { label: 'Time', value: duration, unit: 'min' },
                    { label: 'Parts', value: `${partsDone}/${parts.length}` },
                    ...(roundsTarget > 0
                        ? [{ label: 'Rounds', value: `${roundsDone}/${roundsTarget}` }]
                        : []),
                ]}
            />

            {pace.drift != null && (
                <p className="-mt-3 text-xs text-neutral-500">
                    Pace:{' '}
                    <span
                        className={`px-2 py-0.5 font-medium ${DELTA_TONE[driftTone(pace.drift)]}`}
                    >
                        {driftLabel(pace.drift)}
                    </span>{' '}
                    by the last completed part
                </p>
            )}

            <SummaryExerciseList rows={rows} />
        </>
    )
}
