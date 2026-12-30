import { useEffect, useState } from 'react'
import Button from '../Button'
import ConditioningSessionDetail from '../ConditioningSessionDetail'
import ConfirmModal from '../ConfirmModal'
import Drawer from '../Drawer'
import DropdownMenu, { type MenuEntry } from '../DropdownMenu'
import LineIcon from '../LineIcon'
import Spinner from '../Spinner'
import Textarea from '../Textarea'
import { Tag } from '../Blok'
import { WorkoutLogSummary } from '../WorkoutsLog'
import { ConditioningLogSummary } from '../conditioning/ConditioningLogSummary'
import GarminRunPanel from '../garmin/GarminRunPanel'
import GarminSendPanel from '../garmin/GarminSendPanel'
import RouteCard from '../route/RouteCard'
import { useStepTicks } from '../session/SessionUI'
import WorkoutDetail, { useLastWorkoutLog } from '../session/WorkoutDetail'
import { LocationPicker } from './LocationParts'
import {
    entryMinutes,
    KIND_META,
    PART_META,
    planItemName,
    sessionKind,
    shortDayLabel,
    stepTicksKey,
    useEntryGroup,
} from './entryParts'
import { listLogs as listConditioningLogs } from '../../services/conditioningLogs'
import { listLogs as listWorkoutLogs } from '../../services/workoutLogs'
import { todayKey } from '../../lib/calendar'
import { findLocation, useFitnessLocations } from '../../lib/fitnessLocations'
import { minutesLabel } from '../../lib/sessionPace'
import { daysBetween } from '../../lib/weightTrend'
import type { PlanLoad } from '@adminlife/shared/judging/trainingPlans'
import type { ConditioningLog, Exercise, FitnessPlanEntry, GarminState, Workout, WorkoutLog } from '../../types'

/** Quick reasons offered when skipping a session. */
const SKIP_SUGGESTIONS = ['Injured', 'Ill', 'Tired', 'Too busy', 'Travelling', 'Weather']

/**
 * A planned item opened from its row: the full details of whichever library it
 * came from — a workout's exercises, or a conditioning session's parts — and
 * what can be done with it (start, mark done, skip, copy, remove). All detail
 * data rides along on the populated plan entry; only a workout's exercise
 * *names* need the exercises library (via `exercisesById`).
 */
export default function PlannedDetailDrawer({
    entry,
    loads,
    exercisesById,
    done,
    doneLogId,
    onClose,
    onMarkDone,
    onUnlog,
    onSkip,
    onLocation,
    onCopy,
    onRemove,
    onLogWeights,
    onStartSession,
    onGarminSent,
    onRunLinked,
    onMove,
    extraItems = [],
}: {
    /** More actions of the screen's own, first in the menu. */
    extraItems?: MenuEntry[]
    /** Open the move sheet for it. */
    onMove?: (entry: FitnessPlanEntry) => void
    entry: FitnessPlanEntry | null
    /** The training plan's loads for the entry's day, by exercise id. */
    loads?: ReadonlyMap<string, PlanLoad>
    exercisesById: Map<string, Exercise>
    /** Whether this item already has a completion log on its day. */
    done: boolean
    /** The id of the log that completed it, when the tick can be undone. */
    doneLogId: string | null
    onClose: () => void
    /** Log the item as it stands, dated to its day, so its row ticks. */
    onMarkDone?: (entry: FitnessPlanEntry) => Promise<void>
    /** Delete the completion log behind a ticked item, so it counts as not done. */
    onUnlog: (entry: FitnessPlanEntry) => Promise<void>
    /** Skip the item (with an optional reason), or put a skipped one back on. */
    onSkip?: (entry: FitnessPlanEntry, skipped: boolean, reason?: string) => Promise<void>
    /** Set where it's done — with `upcoming`, for every later one too. */
    onLocation: (entry: FitnessPlanEntry, location: string, upcoming?: boolean) => Promise<void>
    /** Copy it, to paste into another slot or day. */
    onCopy?: (entry: FitnessPlanEntry) => void
    /** Take it off the plan. Any log it wrote stays in the history. */
    onRemove?: (id: string) => void
    /** Open the per-set weight logger for a planned workout, dated to its day. */
    onLogWeights?: (workout: Workout, date: string, log?: WorkoutLog) => void
    /** Open the session logger for a planned conditioning session — fresh, or
     *  picking its log back up. */
    onStartSession: (entry: FitnessPlanEntry, logId: string | null, notes?: string, rpe?: number) => void
    /** A conditioning session went to Garmin, so its row can say so. */
    onGarminSent?: (entryId: string, state: GarminState) => void
    /** A finished run from Garmin was linked, writing or attaching this log. */
    onRunLinked: (entry: FitnessPlanEntry, logId: string) => void
}) {
    // Retain the last entry while the drawer animates closed.
    const [view, setView] = useState<FitnessPlanEntry | null>(entry)
    useEffect(() => {
        if (entry) setView(entry)
    }, [entry])

    const [logging, setLogging] = useState(false)
    // An undo of "Mark as done" awaiting confirmation — it deletes the log.
    const [confirmUndo, setConfirmUndo] = useState(false)
    // The skip form: open while a reason is being written, closed on each new item.
    const [skipping, setSkipping] = useState(false)
    const [skipReason, setSkipReason] = useState('')
    const [skipFor, setSkipFor] = useState<string | null>(null)
    if (entry && entry._id !== skipFor) {
        setSkipFor(entry._id)
        setSkipping(false)
        setSkipReason('')
    }

    const e = view
    const title = e ? (planItemName(e) ?? KIND_META[e.kind].label) : 'Details'
    const isSession = !!e && e.kind === 'conditioning' && !!e.session
    // Sub-list steps ticked off on this device, whatever the kind.
    const steps = useStepTicks(stepTicksKey(e))
    // The last time this workout was done before its planned day: the weights
    // on each line and the "last done" note under the title.
    const lastLog = useLastWorkoutLog(e?.kind === 'workout' ? e.workout?._id : null, e?.date)

    // A done item reads as its log — the same read-out its category's log opens —
    // rather than the plan. Fetched fresh on each open so edits made in the
    // logger show; marking it not done drops back to the plan view.
    // `done` drops to false as the drawer closes, so the log id is retained
    // while it slides shut, like the entry is.
    const [logId, setLogId] = useState<string | null>(null)
    const nextLogId = entry ? (done ? doneLogId : null) : logId
    if (nextLogId !== logId) setLogId(nextLogId)
    const logKind = e?.kind
    const [doneLog, setDoneLog] = useState<
        { kind: 'workout'; log: WorkoutLog } | { kind: 'conditioning'; log: ConditioningLog } | null
    >(null)
    useEffect(() => {
        if (!entry || !logId) return
        let live = true
        const load =
            logKind === 'workout'
                ? listWorkoutLogs().then((logs) => {
                      const log = logs.find((l) => l._id === logId)
                      return log ? { kind: 'workout' as const, log } : null
                  })
                : logKind === 'conditioning'
                  ? listConditioningLogs().then((logs) => {
                        const log = logs.find((l) => l._id === logId)
                        return log ? { kind: 'conditioning' as const, log } : null
                    })
                  : Promise.resolve(null)
        load.then((found) => {
            if (live) setDoneLog(found)
        }).catch(() => {})
        return () => {
            live = false
        }
    }, [entry, logId, logKind])
    const showLog = !!logId && doneLog?.log._id === logId
    const loadingLog = !!logId && !showLog

    // Any planned item can be logged straight from the planner — "Mark as done"
    // snapshots the library item into a completed record dated to the planned day,
    // mirroring the Done buttons in each category's log.
    const skipped = !!e && !done && e.skipped === true
    const canMarkDone =
        !!e &&
        !!onMarkDone &&
        !done &&
        !skipped &&
        ((e.kind === 'workout' && !!e.workout) || (e.kind === 'conditioning' && !!e.session))

    async function markDone() {
        if (!e || !onMarkDone) return
        setLogging(true)
        try {
            await onMarkDone(e)
            onClose()
        } catch {
            // The planner has already said it failed.
        } finally {
            setLogging(false)
        }
    }

    async function confirmSkip() {
        if (!e || !onSkip) return
        setLogging(true)
        try {
            await onSkip(e, true, skipReason)
            setSkipping(false)
            setSkipReason('')
        } catch {
            // The planner has already said it failed; keep the form open to retry.
        } finally {
            setLogging(false)
        }
    }

    async function unskip() {
        if (!e || !onSkip) return
        setLogging(true)
        try {
            await onSkip(e, false)
        } catch {
            // Reported by the planner.
        } finally {
            setLogging(false)
        }
    }

    // The other direction: a tick put on by mistake — an item marked done that
    // wasn't, or a future day tapped early — is undone by deleting the log it
    // wrote, which is what the tick is read from in the first place. The drawer
    // stays open on the plan view, ready to start again.
    async function undoDone() {
        if (!e || !doneLogId) return
        setLogging(true)
        try {
            await onUnlog(e)
            // The planner forgot the device's ticks; forget the ones on show too.
            steps.reset()
        } catch {
            // Reported by the planner.
        } finally {
            setLogging(false)
        }
    }

    return (
        <>
            <Drawer
                open={!!entry}
                onClose={onClose}
                size="3xl"
                title={title}
                eyebrow={
                    e
                        ? [
                              KIND_META[e.kind].label,
                              e.kind === 'workout' && e.workout ? `${e.workout.main.length} exercises` : null,
                              entryMinutes(e) ? `${entryMinutes(e)} min` : null,
                          ]
                              .filter(Boolean)
                              .join(' · ')
                        : undefined
                }
                footer={
                    skipping ? (
                        <div className="flex w-full items-center justify-end gap-3">
                            <Button
                                variant="ghost"
                                onClick={() => setSkipping(false)}
                                disabled={logging}
                            >
                                Cancel
                            </Button>
                            <Button
                                variant="danger"
                                icon="fa-solid fa-ban"
                                onClick={confirmSkip}
                                disabled={logging}
                            >
                                {logging ? 'Saving…' : 'Skip session'}
                            </Button>
                        </div>
                    ) : (
                        e && (
                            // One main action on the right, one beside it, the rest
                            // behind More — so it stays on one row at phone width.
                            <div className="flex w-full items-center gap-2">
                                <DropdownMenu
                                    align="left"
                                    className="shrink-0"
                                    items={[
                                        ...extraItems,
                                        ...(done && doneLogId
                                            ? [
                                                  {
                                                      label: 'Mark as not done',
                                                      icon: 'fa-solid fa-rotate-left',
                                                      onClick: () => setConfirmUndo(true),
                                                  },
                                              ]
                                            : []),
                                        ...(!done && onMove ? [{ label: 'Move…', icon: 'fa-solid fa-arrows-up-down-left-right', onClick: () => onMove(e) }] : []),
                                        ...(onCopy ? [{ label: 'Copy', icon: 'fa-solid fa-copy', onClick: () => onCopy(e) }] : []),
                                        ...(canMarkDone && onSkip
                                            ? [
                                                  {
                                                      label: 'Skip',
                                                      icon: 'fa-solid fa-ban',
                                                      onClick: () => {
                                                          setSkipReason('')
                                                          setSkipping(true)
                                                      },
                                                  },
                                              ]
                                            : []),
                                        ...(onRemove
                                            ? [
                                                  'divider' as const,
                                                  {
                                                      label: 'Remove from plan',
                                                      icon: 'fa-solid fa-trash-can',
                                                      danger: true,
                                                      onClick: () => onRemove(e._id),
                                                  },
                                              ]
                                            : []),
                                    ]}
                                    trigger={
                                        <button
                                            type="button"
                                            aria-label="More actions"
                                            disabled={logging}
                                            className="grid h-[52px] w-12 place-items-center bg-[#ededed] text-neutral-900 transition-colors hover:bg-[#e2e2e2] disabled:opacity-50 sm:h-11 sm:w-11"
                                        >
                                            <LineIcon name="more" className="h-4 w-4" />
                                        </button>
                                    }
                                />
                                <div className="flex min-w-0 flex-1 items-center justify-end gap-2 max-sm:[&>button]:h-[52px] max-sm:[&>button]:flex-1 max-sm:[&>button:last-child]:flex-[2]">
                                    {skipped && onSkip && (
                                        <Button
                                            variant="secondary"
                                            icon="fa-solid fa-rotate-left"
                                            onClick={unskip}
                                            disabled={logging}
                                        >
                                            {logging ? 'Saving…' : 'Unskip'}
                                        </Button>
                                    )}
                                    {canMarkDone && (
                                        <Button variant="secondary" onClick={markDone} disabled={logging} className="sm:mr-auto">
                                            {logging ? 'Logging…' : (
                                                <>
                                                    Log past<span className="hidden sm:inline">&nbsp;session</span>
                                                </>
                                            )}
                                        </Button>
                                    )}
                                    {!skipped && (e.kind === 'workout' ? !!e.workout && !!onLogWeights : isSession) && (
                                        <Button
                                            variant={done ? 'secondary' : 'primary'}
                                            className="sm:grow-0"
                                            disabled={logging || (done && loadingLog)}
                                            onClick={() => {
                                                if (e.kind === 'workout') {
                                                    if (e.workout)
                                                        onLogWeights?.(
                                                            e.workout,
                                                            e.date,
                                                            done && doneLog?.kind === 'workout'
                                                                ? doneLog.log
                                                                : undefined
                                                        )
                                                    return
                                                }
                                                onStartSession(
                                                    e,
                                                    done ? doneLogId : null,
                                                    doneLog?.kind === 'conditioning'
                                                        ? doneLog.log.notes
                                                        : undefined,
                                                    doneLog?.kind === 'conditioning'
                                                        ? doneLog.log.rpe
                                                        : undefined
                                                )
                                            }}
                                        >
                                            {done ? (e.kind === 'workout' ? 'Edit log' : 'Open log') : 'Start session'}
                                        </Button>
                                    )}
                                </div>
                            </div>
                        )
                    )
                }
            >
                {e && (
                    <div className="flex flex-col gap-6">
                        <PlannedMeta entry={e} done={done} lastDone={lastLog?.date ?? null} />
                        <PlannedLocation key={e._id} entry={e} onChange={onLocation} />
                        {skipping && (
                            <div className="flex flex-col gap-3 bg-[#f7f7f7] p-4">
                                <Textarea
                                    label="Why are you skipping it?"
                                    hint="Optional — it shows on the plan beside the no-entry sign."
                                    rows={2}
                                    maxLength={280}
                                    autoFocus
                                    value={skipReason}
                                    onChange={(ev) => setSkipReason(ev.target.value)}
                                    placeholder="e.g. Sore hamstring, rest instead"
                                />
                                <div className="flex flex-wrap gap-2">
                                    {SKIP_SUGGESTIONS.map((r) => (
                                        <button
                                            key={r}
                                            type="button"
                                            onClick={() => setSkipReason(r)}
                                            className={`h-9 px-3 text-[13px] transition-colors ${
                                                skipReason === r ? 'bg-neutral-900 text-white' : 'bg-white text-neutral-700 hover:text-neutral-900'
                                            }`}
                                        >
                                            {r}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                        {skipped && !skipping && (
                            // The meta line's badge already says Skipped; this is the why.
                            <p className="whitespace-pre-line bg-[#f7f7f7] px-4 py-3 text-neutral-600">
                                {e.skipReason || 'No reason given.'}
                            </p>
                        )}
                        {isSession && !done && !skipped && (
                            // Getting ready: the watch, the route, and the run once
                            // it's synced — one list, one row each.
                            <div className="flex flex-col gap-1 [&>*]:bg-[#f7f7f7]">
                                <GarminRunPanel entry={e} done={done} onLinked={(logId) => onRunLinked(e, logId)} />
                                <GarminSendPanel entryId={e._id} onSent={(id, state) => onGarminSent?.(id, state)} />
                                <RouteCard entry={e} />
                            </div>
                        )}
                        {showLog && doneLog ? (
                            doneLog.kind === 'workout' ? (
                                <WorkoutLogSummary log={doneLog.log} showDate={false} />
                            ) : (
                                <ConditioningLogSummary
                                    log={doneLog.log}
                                    session={e.session ?? null}
                                    showDate={false}
                                />
                            )
                        ) : loadingLog ? (
                            <div className="grid place-items-center py-16">
                                <Spinner />
                            </div>
                        ) : e.kind === 'workout' && e.workout ? (
                            <WorkoutDetail
                                workout={e.workout}
                                exercisesById={exercisesById}
                                packKey={e._id}
                                stepTicks={steps.ticks}
                                onToggleStep={steps.toggle}
                                lastLog={lastLog}
                                loads={loads}
                            />
                        ) : e.kind === 'conditioning' && e.session ? (
                            <ConditioningSessionDetail session={e.session} overview stats={false} />
                        ) : null}
                        {isSession && done && (
                            <GarminRunPanel
                                entry={e}
                                done={done}
                                framed
                                onLinked={(logId) => onRunLinked(e, logId)}
                            />
                        )}
                    </div>
                )}
            </Drawer>

            <UndoDoneConfirm
                entry={confirmUndo ? e : null}
                onConfirm={() => void undoDone()}
                onClose={() => setConfirmUndo(false)}
            />
        </>
    )
}

/**
 * The one line under the title: what it is (the session's type and length, or
 * Strength), its day and slot, and a badge when it's done or skipped. It stands
 * in for the stat tiles, so each fact shows once.
 */
function PlannedMeta({ entry, done, lastDone }: { entry: FitnessPlanEntry; done: boolean; lastDone?: string | null }) {
    const group = useEntryGroup(entry)
    const what =
        entry.kind === 'conditioning' && entry.session
            ? [sessionKind(entry, group), minutesLabel(entry.session.duration)].join(' · ') + '. '
            : ''
    const day = relativeDay(entry.date)
    const part = PART_META[entry.part].label.toLowerCase()
    const when =
        day === 'today' ? (entry.part === 'evening' ? 'tonight' : `this ${part}`) : `${day} ${part}`
    const ago = lastDone ? daysBetween(lastDone, todayKey()) : null
    return (
        <div className="-mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="min-w-0 flex-1 text-neutral-600">
                {what}
                {done ? 'Done' : entry.skipped ? 'Was planned' : 'Planned'} for {when}.
                {ago !== null && ago >= 0 && ` Last done ${ago === 0 ? 'today' : ago === 1 ? 'yesterday' : `${ago} days ago`}.`}
            </p>
            {done ? <Tag tone="done">Done</Tag> : entry.skipped && <Tag tone="grey">Skipped</Tag>}
        </div>
    )
}


/** Where a planned item is done, and a way to use that for every later one. */
function PlannedLocation({
    entry,
    onChange,
}: {
    entry: FitnessPlanEntry
    onChange: (entry: FitnessPlanEntry, location: string, upcoming?: boolean) => Promise<void>
}) {
    const location = findLocation(useFitnessLocations(), entry.location)
    return (
        <section aria-label="Location" className="flex flex-col gap-2">
            <p className="label-caps hidden text-[10px] text-neutral-600 sm:block">Location</p>
            <LocationPicker value={entry.location} onChange={(id) => void onChange(entry, id)}>
                {location && (
                    <button
                        type="button"
                        onClick={() => void onChange(entry, location._id, true)}
                        className="self-start py-1 text-left text-[13px] text-neutral-600 underline underline-offset-2 hover:text-neutral-900"
                    >
                        Use {location.name} for every later “{planItemName(entry) ?? 'session'}” too
                    </button>
                )}
            </LocationPicker>
        </section>
    )
}

/** "today", "tomorrow", "yesterday", or "Thu 10 Dec". */
function relativeDay(date: string): string {
    const d = daysBetween(todayKey(), date)
    if (d === 0) return 'today'
    if (d === 1) return 'tomorrow'
    if (d === -1) return 'yesterday'
    return shortDayLabel(date)
}

/** "Mark as not done?" — un-ticking a session deletes the log it wrote. */
export function UndoDoneConfirm({
    entry,
    onConfirm,
    onClose,
}: {
    entry: FitnessPlanEntry | null
    onConfirm: () => void
    onClose: () => void
}) {
    // Keep the last session's words while the modal closes.
    const [shown, setShown] = useState(entry)
    if (entry && entry !== shown) setShown(entry)
    return (
        <ConfirmModal
            open={!!entry}
            danger
            title="Mark as not done?"
            message={
                <>
                    The log this wrote to your{' '}
                    <span className="font-semibold">{shown ? KIND_META[shown.kind].label : ''}</span>{' '}
                    history on{' '}
                    <span className="font-semibold">{shown ? shortDayLabel(shown.date) : ''}</span> will
                    be deleted, along with anything recorded on it. The session stays in the plan and
                    can be marked done again.
                </>
            }
            confirmLabel="Mark as not done"
            onConfirm={onConfirm}
            onClose={onClose}
        />
    )
}
