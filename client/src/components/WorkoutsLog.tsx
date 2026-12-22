import { useEffect, useMemo, useState } from 'react'
import { SummaryExerciseList, SummaryStats, type SummaryRow } from './session/WorkoutSummary'
import Button from './Button'
import Input from './Input'
import Textarea from './Textarea'
import Select from './Select'
import Drawer from './Drawer'
import DatePicker from './DatePicker'
import Library, { type LibraryCategory } from './Library'
import { BarButton } from './Blok'
import { STRENGTH_TINT } from './strength/StrengthParts'
import { bulkDeleteWorkoutLogs } from '../services/bulkDelete'
import { todayKey } from '../lib/calendar'
import { formatLogDate, weekStartMonday } from '../lib/logFilters'
import { listWorkouts } from '../services/workouts'
import { listExercises } from '../services/exercises'
import WorkoutLogWeightsDrawer from './WorkoutLogWeightsDrawer'
import { seedFromLog } from '../lib/workoutLogEdit'
import {
    listLogs,
    createLog,
    updateLog,
    deleteLog,
    type WorkoutLogInput,
} from '../services/workoutLogs'
import type { Exercise, LoggedSet, Workout, WorkoutLog, WorkoutLogExercise } from '../types'
import { isMainWork, phaseOf } from '../lib/phases'
import { driftLabel, driftTone, paceOf, type DriftTone } from '../lib/sessionPace'

const DELTA_TONE: Record<DriftTone, string> = {
    on: 'bg-emerald-50 text-emerald-700',
    behind: 'bg-amber-50 text-amber-700',
    ahead: 'bg-sky-50 text-sky-700',
}

// ─── Helpers ────────────────────────────────────────────────────────────────────

function todayISO(): string {
    return todayKey()
}

/** Compact "3 × 8-12" / "3 sets" / "8-12 reps" label, or '' when neither is set. */
function formatSetsReps(e: WorkoutLogExercise): string {
    const sets = e.sets && e.sets > 0 ? e.sets : undefined
    const reps = e.reps?.trim() || undefined
    if (sets && reps) return `${sets} × ${reps}`
    if (sets) return `${sets} ${sets === 1 ? 'set' : 'sets'}`
    if (reps) return `${reps} reps`
    return ''
}

/** One performed set as "60 kg × 8", "60 kg", or "8 reps" — whatever was recorded. */
function formatSet(s: LoggedSet): string {
    if (s.weight != null && s.reps != null) return `${s.weight} kg × ${s.reps}`
    if (s.weight != null) return `${s.weight} kg`
    if (s.reps != null) return `${s.reps} reps`
    return ''
}

/** Heaviest set performed on an exercise — what a collapsed row is worth showing. */
function topSet(e: WorkoutLogExercise): LoggedSet | undefined {
    let best: LoggedSet | undefined
    for (const s of e.loggedSets ?? []) {
        if (s.weight == null && s.reps == null) continue
        if (!best) {
            best = s
            continue
        }
        const bw = best.weight ?? -1
        const sw = s.weight ?? -1
        if (sw > bw || (sw === bw && (s.reps ?? 0) > (best.reps ?? 0))) best = s
    }
    return best
}

/** The heaviest main-work set of a log, "Bench press 60 kg × 8", or ''. */
function bestLift(log: WorkoutLog): string {
    let best: { name: string; set: LoggedSet } | null = null
    for (const e of log.exercises.filter(isMainWork)) {
        const s = topSet(e)
        if (s?.weight != null && (!best || s.weight > (best.set.weight ?? -1))) best = { name: e.name, set: s }
    }
    return best ? `${best.name} ${formatSet(best.set)}` : ''
}

/** Total training volume (Σ weight × reps) of a log's main work, in kg. */
function logVolume(log: WorkoutLog): number {
    let total = 0
    for (const e of log.exercises.filter(isMainWork)) {
        for (const s of e.loggedSets ?? []) {
            if (s.weight != null && s.reps != null) total += s.weight * s.reps
        }
    }
    return Math.round(total)
}

// ─── Workouts log ─────────────────────────────────────────────────────────────────

type Drawered = { mode: 'create' } | { mode: 'edit'; log: WorkoutLog } | null

/**
 * The Workouts view is a log of completed strength workouts. Each entry is
 * recorded against a library workout, snapshotting its name and exercise lines.
 *
 * The history grows without bound, so it's filtered and paged ten at a time by
 * the shared log controls; rows collapse to a chip summary and open to the full
 * set-by-set breakdown.
 */
export default function WorkoutsLog() {
    const [loading, setLoading] = useState(true)
    const [logs, setLogs] = useState<WorkoutLog[]>([])
    const [workouts, setWorkouts] = useState<Workout[]>([])
    const [drawer, setDrawer] = useState<Drawered>(null)
    /** The logged workout open in the read-out. */
    const [viewing, setViewing] = useState<WorkoutLog | null>(null)
    const [exercises, setExercises] = useState<Exercise[]>([])
    /** A log reopened in the strength logger to edit, with the workout it came from. */
    const [editing, setEditing] = useState<{ workout: Workout; log: WorkoutLog } | null>(null)

    const exercisesById = useMemo(() => new Map(exercises.map((e) => [e._id, e])), [exercises])

    /**
     * Edit a log in the logger it was recorded in — sets, swaps, skips and added
     * exercises all as they were. A log whose workout has gone, or changed so its
     * lines no longer match, falls back to the plain form.
     */
    function editLog(log: WorkoutLog) {
        const workout = log.workout ? workouts.find((w) => w._id === log.workout) : undefined
        if (workout && seedFromLog(workout, log, exercisesById)) setEditing({ workout, log })
        else setDrawer({ mode: 'edit', log })
    }

    useEffect(() => {
        Promise.all([listLogs(), listWorkouts(), listExercises()])
            .then(([lg, wk, ex]) => {
                setLogs(lg)
                setWorkouts(wk)
                setExercises(ex)
            })
            .finally(() => setLoading(false))
    }, [])

    async function handleAdd(fields: WorkoutLogInput) {
        const log = await createLog(fields)
        setLogs((prev) => sortLogs([log, ...prev]))
    }

    async function handleSave(id: string, fields: WorkoutLogInput) {
        const updated = await updateLog(id, fields)
        setLogs((prev) => sortLogs(prev.map((l) => (l._id === id ? updated : l))))
    }

    async function handleDelete(id: string) {
        setLogs((prev) => prev.filter((l) => l._id !== id))
        await deleteLog(id)
    }

    async function handleBulkDelete(ids: string[]) {
        await bulkDeleteWorkoutLogs(ids)
        const gone = new Set(ids)
        setLogs((prev) => prev.filter((l) => !gone.has(l._id)))
    }

    // Logged workouts by which workout they were, most-logged first.
    const nameCategories = useMemo((): LibraryCategory<WorkoutLog>[] => {
        const counts = new Map<string, number>()
        for (const l of logs) counts.set(l.name, (counts.get(l.name) ?? 0) + 1)
        return [...counts.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([name]) => ({ value: name, label: name, match: (l: WorkoutLog) => l.name === name }))
    }, [logs])

    // This-week summary, derived from the whole log rather than the filtered view —
    // it's a training readout, not a description of what's on screen.
    const summary = useMemo(() => {
        const start = weekStartMonday(todayISO())
        const thisWeek = logs.filter((l) => l.date >= start)
        return {
            count: thisWeek.length,
            minutes: thisWeek.reduce((sum, l) => sum + (l.durationMin || 0), 0),
            volume: thisWeek.reduce((sum, l) => sum + logVolume(l), 0),
        }
    }, [logs])

    const hasHistory = logs.length > 0

    return (
        <>
            <div>
                {hasHistory ? (
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-neutral-500">
                        <span>
                            <span className="font-semibold text-neutral-900">{summary.count}</span>{' '}
                            {summary.count === 1 ? 'workout' : 'workouts'} this week
                        </span>
                        {summary.minutes > 0 && (
                            <span>
                                <i
                                    className="fa-regular fa-clock mr-1.5 text-neutral-300"
                                    aria-hidden="true"
                                />
                                <span className="font-semibold text-neutral-900">
                                    {summary.minutes}
                                </span>{' '}
                                min
                            </span>
                        )}
                        {summary.volume > 0 && (
                            <span>
                                <i
                                    className="fa-solid fa-weight-hanging mr-1.5 text-neutral-300"
                                    aria-hidden="true"
                                />
                                <span className="font-semibold text-neutral-900">
                                    {summary.volume.toLocaleString()}
                                </span>{' '}
                                kg
                            </span>
                        )}
                    </div>
                ) : null}
            </div>

            <div className={hasHistory ? 'mt-6' : ''}>
                <Library
                    id="workoutLogs"
                    action={
                        <BarButton solid onClick={() => setDrawer({ mode: 'create' })} disabled={!loading && workouts.length === 0}>
                            Log workout
                        </BarButton>
                    }
                    noun="logged workout"
                    items={logs}
                    loading={loading}
                    dateOf={(l) => l.date}
                    groupByDate
                    nameHead="Workout"
                    searchText={(l) => [l.name, l.notes ?? '', ...l.exercises.map((e) => e.name)].join(' ')}
                    categories={nameCategories}
                    categoryLabel="Workout"
                    color={() => STRENGTH_TINT}
                    meta={(l) => {
                        const best = bestLift(l)
                        return [`${l.exercises.length} ${l.exercises.length === 1 ? 'exercise' : 'exercises'}`, best].filter(Boolean).join(' · ')
                    }}
                    columns={[
                        { head: 'Volume', width: '100px', align: 'right', phone: true, render: (l) => { const v = logVolume(l); return v > 0 ? `${v.toLocaleString('en-GB')} kg` : '–' } },
                        { head: 'Time', width: '80px', align: 'right', render: (l) => (l.durationMin ? `${l.durationMin} min` : '–') },
                    ]}
                    onOpen={(l) => setViewing(l)}
                    onDelete={handleBulkDelete}
                    deleteNote="Your figures and best sets are worked out again without them. This can’t be undone."
                    empty={
                        workouts.length === 0
                            ? { title: 'No workouts to log', body: 'Build a workout in your library first, then record it here once completed — or hit Done from a workout.' }
                            : {
                                  title: 'No workouts logged yet',
                                  body: 'Completed a session? Record it — or press Done on a workout — to build your training history.',
                                  actions: (
                                      <BarButton solid onClick={() => setDrawer({ mode: 'create' })}>
                                          Log workout
                                      </BarButton>
                                  ),
                              }
                    }
                />
            </div>

            <LogSummaryDrawer
                log={viewing}
                onClose={() => setViewing(null)}
                onEdit={(log) => {
                    setViewing(null)
                    editLog(log)
                }}
                onDelete={(log) => {
                    setViewing(null)
                    void handleDelete(log._id)
                }}
            />

            <WorkoutLogWeightsDrawer
                workout={editing?.workout ?? null}
                log={editing?.log}
                byId={exercisesById}
                onClose={() => setEditing(null)}
                onExerciseCreated={(exercise) => setExercises((prev) => [...prev, exercise])}
                onSubmit={async (_workout, fields) => {
                    // Only reached if the log was deleted while open — record it afresh.
                    const log = await createLog(fields)
                    setLogs((prev) => sortLogs([log, ...prev]))
                    return log
                }}
                onSaved={(saved) =>
                    setLogs((prev) =>
                        sortLogs(
                            prev.some((l) => l._id === saved._id)
                                ? prev.map((l) => (l._id === saved._id ? saved : l))
                                : [saved, ...prev]
                        )
                    )
                }
            />

            <LogFormDrawer
                form={drawer}
                workouts={workouts}
                onClose={() => setDrawer(null)}
                onAdd={handleAdd}
                onSave={handleSave}
            />
        </>
    )
}

function sortLogs(logs: WorkoutLog[]): WorkoutLog[] {
    return [...logs].sort((a, b) =>
        a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : b.date.localeCompare(a.date)
    )
}

// ─── Log read-out ───────────────────────────────────────────────────────────────

/**
 * The body of a logged workout's read-out — totals, pace, each exercise with the
 * sets done, notes. Shared by the log's drawer and the planner's drawer for a
 * planned workout that's been done.
 */
export function WorkoutLogSummary({
    log: l,
    showDate = true,
}: {
    log: WorkoutLog
    /** The day as a heading. Off where the drawer already says the day. */
    showDate?: boolean
}) {
    const rows: SummaryRow[] = l.exercises.map((ex, i) => {
        const sets = (ex.loggedSets ?? []).map(formatSet).filter(Boolean)
        const main = isMainWork(ex)
        return {
            key: i,
            name: ex.name,
            phase: phaseOf(ex),
            // In the log means it was done; a main lift with no sets was a quick "Done".
            progress: sets.length || !main ? 'all' : 'none',
            sets,
            detail: main
                  ? formatSetsReps(ex) || 'No sets recorded'
                  : 'Done',
            note: ex.substitutedFor
                ? `Swapped in for ${ex.substitutedFor}`
                : ex.added
                  ? 'Added on the day'
                  : undefined,
        }
    })
    const mainRows = l.exercises.filter(isMainWork)
    const setCount = mainRows.reduce((n, e) => n + (e.loggedSets?.length ?? 0), 0)
    const withSets = mainRows.filter((e) => e.loggedSets?.length).length
    const times = l.exercises.map((e) => (e.completedAt ? Date.parse(e.completedAt) : null))
    const pace = paceOf(l.exercises, times)

    return (
        <div className="flex flex-col gap-7">
            {/* The exercise count is in the strip below; the header adds the day and time taken. */}
            {(showDate || !!l.durationMin) && (
                <header>
                    {showDate && (
                        <h3 className="text-2xl font-semibold tracking-[-0.02em] text-neutral-900">
                            {formatLogDate(l.date, todayISO())}
                        </h3>
                    )}
                    {!!l.durationMin && (
                        <p className={`${showDate ? 'mt-1 ' : ''}text-sm text-neutral-500`}>
                            {l.durationMin} min
                        </p>
                    )}
                </header>
            )}

            <SummaryStats
                items={[
                    {
                        label: 'Exercises',
                        value: mainRows.length ? `${withSets}/${mainRows.length}` : 0,
                    },
                    { label: 'Sets', value: setCount },
                    { label: 'Volume', value: logVolume(l).toLocaleString(), unit: 'kg' },
                ]}
            />

            {pace?.drift != null && (
                <p className="-mt-3 text-xs text-neutral-500">
                    Pace:{' '}
                    <span
                        className={`rounded-full px-2 py-0.5 font-semibold ${DELTA_TONE[driftTone(pace.drift)]}`}
                    >
                        {driftLabel(pace.drift)}
                    </span>{' '}
                    by the last completed exercise
                </p>
            )}

            <SummaryExerciseList rows={rows} />

            {l.notes && (
                <div className="flex flex-col gap-1.5">
                    <p className="text-[13px] font-medium text-neutral-700">Notes</p>
                    <p className="whitespace-pre-wrap rounded-xl bg-neutral-50 px-4 py-3 text-sm text-neutral-700">
                        {l.notes}
                    </p>
                </div>
            )}
        </div>
    )
}

/**
 * A logged workout laid out like the logger's wrap-up — totals, then each
 * exercise with the sets done — so a past session reads the same as one just
 * finished.
 */
function LogSummaryDrawer({
    log,
    onClose,
    onEdit,
    onDelete,
}: {
    log: WorkoutLog | null
    onClose: () => void
    onEdit: (log: WorkoutLog) => void
    onDelete: (log: WorkoutLog) => void
}) {
    // Keep the last log on screen while the drawer animates closed.
    const [view, setView] = useState<WorkoutLog | null>(log)
    if (log && log !== view) setView(log)

    const l = view

    return (
        <Drawer
            open={!!log}
            onClose={onClose}
            size="3xl"
            title={l?.name ?? 'Workout'}
            footer={
                l && (
                    <div className="flex w-full items-center gap-3">
                        <Button
                            variant="ghost"
                            icon="fa-solid fa-trash-can"
                            onClick={() => onDelete(l)}
                            className="mr-auto"
                        >
                            Delete
                        </Button>
                        <Button
                            variant="secondary"
                            icon="fa-solid fa-pen"
                            onClick={() => onEdit(l)}
                        >
                            Edit
                        </Button>
                        <Button onClick={onClose}>Done</Button>
                    </div>
                )
            }
        >
            {l && <WorkoutLogSummary log={l} />}
        </Drawer>
    )
}

// ─── Log form drawer ────────────────────────────────────────────────────────────

function LogFormDrawer({
    form,
    workouts,
    onClose,
    onAdd,
    onSave,
}: {
    form: Drawered
    workouts: Workout[]
    onClose: () => void
    onAdd: (fields: WorkoutLogInput) => Promise<void>
    onSave: (id: string, fields: WorkoutLogInput) => Promise<void>
}) {
    const [view, setView] = useState<Drawered>(form)
    useEffect(() => {
        if (form) setView(form)
    }, [form])

    const editing = view?.mode === 'edit' ? view.log : undefined

    const [workoutId, setWorkoutId] = useState('')
    const [date, setDate] = useState(todayISO())
    const [duration, setDuration] = useState('')
    const [notes, setNotes] = useState('')
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        if (view?.mode === 'edit') {
            const l = view.log
            setWorkoutId(l.workout ?? '')
            setDate(l.date)
            setDuration(l.durationMin != null ? String(l.durationMin) : '')
            setNotes(l.notes ?? '')
        } else {
            setWorkoutId('')
            setDate(todayISO())
            setDuration('')
            setNotes('')
        }
        setSaving(false)
    }, [view])

    const isEdit = view?.mode === 'edit'
    // In create mode a library workout must be picked; edits keep their snapshot.
    const valid = isEdit ? true : workoutId !== ''

    function num(s: string): number | undefined {
        if (s.trim() === '') return undefined
        const n = Number(s)
        return Number.isFinite(n) && n >= 0 ? n : undefined
    }

    async function submit() {
        if (!view || !valid) return
        const base = {
            date,
            durationMin: num(duration),
            notes: notes.trim() || undefined,
        }
        setSaving(true)
        try {
            if (view.mode === 'create') {
                await onAdd({ ...base, workout: workoutId })
            } else {
                await onSave(view.log._id, base)
            }
            onClose()
        } finally {
            setSaving(false)
        }
    }

    const workoutOptions = workouts.map((w) => ({ label: w.name, value: w._id }))

    return (
        <Drawer
            open={!!form}
            onClose={onClose}
            size="2xl"
            title={isEdit ? 'Edit logged workout' : 'Log workout'}
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={submit} disabled={saving || !valid}>
                        {saving ? 'Saving…' : isEdit ? 'Save' : 'Log workout'}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-5">
                {isEdit ? (
                    <p className="font-semibold text-neutral-900">{editing?.name}</p>
                ) : (
                    <Select
                        label="Workout *"
                        placeholder="Choose a workout"
                        value={workoutId}
                        onChange={setWorkoutId}
                        options={workoutOptions}
                    />
                )}

                <div className="flex flex-col gap-1.5">
                    <label className="text-[13px] font-medium text-neutral-700">Date *</label>
                    <DatePicker
                        value={date}
                        maxDate={todayISO()}
                        onChange={(v) => setDate(typeof v === 'string' ? v : todayISO())}
                    />
                </div>

                <Input
                    label="Duration (min)"
                    type="number"
                    min={0}
                    step="any"
                    placeholder="Optional"
                    value={duration}
                    onChange={(e) => setDuration(e.target.value)}
                    className="w-40"
                />

                <Textarea
                    label="Notes"
                    rows={3}
                    placeholder="How did it go? Weights hit, how you felt, anything to remember…"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                />
            </div>
        </Drawer>
    )
}
