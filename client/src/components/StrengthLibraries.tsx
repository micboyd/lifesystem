import { LevelInput, LevelTag } from './WorkoutLevel'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { BringInput } from './BringList'
import PhaseHeading, { phaseSpan } from './PhaseHeading'
import Spinner from './Spinner'
import Button from './Button'
import Input from './Input'
import Library, { type LibraryCategory, type LibraryColumn } from './Library'
import { bulkDeleteExercises, bulkDeleteWorkouts } from '../services/bulkDelete'
import Textarea from './Textarea'
import Select from './Select'
import Switch from './Switch'
import Drawer from './Drawer'
import JsonImportPanel from './JsonImportPanel'
import WorkoutImportPanel from './WorkoutImportPanel'
import LibraryBackupDrawer from './LibraryBackupDrawer'
import DropdownMenu from './DropdownMenu'
import LineIcon from './LineIcon'
import { downloadText, exercisesToCsv, exercisesToJson } from '../lib/exerciseExport'
import {
    listExercises,
    createExercise,
    updateExercise,
    importExercises,
    type ExerciseInput,
} from '../services/exercises'
import {
    listWorkouts,
    createWorkout,
    updateWorkout,
    deleteWorkout,
    type WorkoutInput,
} from '../services/workouts'
import WorkoutsLog from './WorkoutsLog'
import WorkoutDetail, { useLastWorkoutLog } from './session/WorkoutDetail'
import { createLog as createWorkoutLog, listLogs as listWorkoutLogs } from '../services/workoutLogs'
import { BarButton, PageHero, Segmented } from './Blok'
import {
    agoLabel,
    bodySplit,
    latestByWorkout,
    SPLIT_LABEL,
    STRENGTH_TINT,
    StrengthFigures,
    topLift,
    workoutMins,
} from './strength/StrengthParts'
import { useToast } from '../context/ToastContext'
import { todayKey } from '../lib/calendar'
import { MUSCLE_GROUPS, EQUIPMENT, resolveTags } from '../lib/exerciseSwap'
import { StepsInput, useStepTicks, workoutStepsKey } from './session/SessionUI'
import { VideoButton } from './ExerciseVideo'
import { parseVideo } from '../lib/video'
import { SESSION_PHASES } from '../types'
import type { Exercise, Phased, SessionPhase, Workout, WorkoutExercise, WorkoutLevel, WorkoutLog } from '../types'
import { emptyPhases, mapPhases } from '../lib/phases'

// ─── Import templates ─────────────────────────────────────────────────────────

const EXERCISE_TEMPLATE = JSON.stringify(
    [
        {
            name: 'Barbell bench press',
            description: 'Horizontal press for chest, shoulders and triceps.',
            muscleGroup: 'Chest',
            equipment: 'Barbell',
            videoUrl: 'https://youtu.be/xxxxxxxxxxx',
        },
        {
            name: 'Barbell row',
            description: 'Bent-over pull for the mid-back and lats.',
            muscleGroup: 'Back',
            equipment: 'Barbell',
        },
    ],
    null,
    2
)

/** Blank-able option lists for the two tag fields. */
const GROUP_OPTIONS = [
    { label: 'Not set', value: '' },
    ...MUSCLE_GROUPS.map((g) => ({ label: g, value: g })),
]
const EQUIPMENT_OPTIONS = [
    { label: 'Not set', value: '' },
    ...EQUIPMENT.map((e) => ({ label: e, value: e })),
]

/**
 * The Strength area: the workout library with its figures and recent sessions,
 * and two pages behind it, the exercise library and the full session log. The
 * exercise library is loaded up front so workouts can resolve exercise names.
 */
export default function StrengthLibraries() {
    const [view, setView] = useState<'home' | 'exercises'>('home')
    const [loading, setLoading] = useState(true)
    const [exercises, setExercises] = useState<Exercise[]>([])
    const [logs, setLogs] = useState<WorkoutLog[]>([])

    // Refetch the exercise library. Used after a bulk import — a workout import
    // can create new exercises too, so it runs for either library's import.
    const reload = useCallback(async () => {
        setExercises(await listExercises())
    }, [])
    const reloadLogs = useCallback(() => {
        listWorkoutLogs()
            .then(setLogs)
            .catch(() => {})
    }, [])

    useEffect(() => {
        reload().finally(() => setLoading(false))
        listWorkoutLogs()
            .then(setLogs)
            .catch(() => {})
    }, [reload])

    if (loading)
        return (
            <div className="grid place-items-center py-16">
                <Spinner />
            </div>
        )

    if (view !== 'home')
        return (
            <div className="flex flex-col gap-6">
                <div className="-mb-4">
                    <button
                        type="button"
                        onClick={() => {
                            setView('home')
                            reloadLogs()
                        }}
                        className="label-caps -ml-1 mb-2 inline-flex h-11 items-center gap-2 px-1 text-[11px] text-neutral-600 hover:text-neutral-900"
                    >
                        ‹ Strength
                    </button>
                </div>
                <ExerciseLibrary
                    exercises={exercises}
                    setExercises={setExercises}
                    reload={reload}
                />
            </div>
        )

    return (
        <WorkoutLibrary
            exercises={exercises}
            reload={reload}
            logs={logs}
            onLogged={reloadLogs}
            onExercises={() => setView('exercises')}
        />
    )
}

// ─── Exercise library ───────────────────────────────────────────────────────────

type ExerciseDrawered = { mode: 'create' } | { mode: 'edit'; exercise: Exercise } | null

const EXERCISE_TINT = '#A08CB5'

/** Exercises by muscle group — set, or read from the name. */
const EXERCISE_CATEGORIES: LibraryCategory<Exercise>[] = [
    ...MUSCLE_GROUPS.map((g) => ({
        value: g,
        label: g,
        match: (e: Exercise) => resolveTags(e).muscleGroup === g,
    })),
    { value: 'none', label: 'Other', match: (e: Exercise) => !resolveTags(e).muscleGroup },
]

const EXERCISE_COLUMNS: LibraryColumn<Exercise>[] = [
    {
        head: 'Muscle group',
        width: 'minmax(0,1fr)',
        render: (e) => resolveTags(e).muscleGroup ?? <span className="text-neutral-500">–</span>,
    },
    {
        head: 'Equipment',
        width: 'minmax(0,1fr)',
        render: (e) => resolveTags(e).equipment ?? <span className="text-neutral-500">–</span>,
    },
    {
        head: 'Video',
        width: '64px',
        render: (e) =>
            e.videoUrl ? (
                <span onClick={(ev) => ev.stopPropagation()}>
                    <VideoButton url={e.videoUrl} title={e.name} />
                </span>
            ) : null,
    },
]

const exerciseText = (e: Exercise) =>
    `${e.name} ${e.description ?? ''} ${resolveTags(e).muscleGroup ?? ''} ${resolveTags(e).equipment ?? ''}`

function ExerciseLibrary({
    exercises,
    setExercises,
    reload,
}: {
    exercises: Exercise[]
    setExercises: React.Dispatch<React.SetStateAction<Exercise[]>>
    reload: () => Promise<void>
}) {
    const [drawer, setDrawer] = useState<ExerciseDrawered>(null)
    const [importing, setImporting] = useState(false)

    if (importing) {
        return (
            <JsonImportPanel
                heading="Import exercises"
                description="Copy the template, fill it in with your own movements, then paste the JSON below to add them all to your library at once."
                template={EXERCISE_TEMPLATE}
                itemNoun="exercise"
                onBack={() => setImporting(false)}
                doImport={importExercises}
                resource="exercises"
                existingItems={exercises}
                onLibraryChanged={reload}
                onImported={async () => {
                    await reload()
                    setImporting(false)
                }}
                notes={
                    <>
                        <p>
                            <span className="font-semibold text-neutral-700">name</span> is
                            required.{' '}
                            <span className="font-semibold text-neutral-700">description</span>,{' '}
                            <span className="font-semibold text-neutral-700">muscleGroup</span> and{' '}
                            <span className="font-semibold text-neutral-700">equipment</span> are
                            optional, and so is{' '}
                            <span className="font-semibold text-neutral-700">videoUrl</span> — a
                            demo video (a YouTube link plays in the app from the exercise&apos;s
                            card;{' '}
                            <span className="font-semibold text-neutral-700">youtubeLink</span>{' '}
                            works too).
                        </p>
                        <p>
                            The last two are what the swap button matches on when a machine is
                            taken. Leave them out and they&apos;re read from the name instead —
                            tagging them just makes the suggestions surer.
                        </p>
                    </>
                }
            />
        )
    }

    async function handleAdd(fields: ExerciseInput) {
        const exercise = await createExercise(fields)
        setExercises((prev) => [...prev, exercise])
    }

    async function handleSave(id: string, fields: ExerciseInput) {
        const updated = await updateExercise(id, fields)
        setExercises((prev) => prev.map((e) => (e._id === id ? updated : e)))
    }

    async function handleBulkDelete(ids: string[]) {
        // Each is pulled from any workouts server-side too.
        await bulkDeleteExercises(ids)
        const gone = new Set(ids)
        setExercises((prev) => prev.filter((e) => !gone.has(e._id)))
    }

    return (
        <>
            <PageHero
                phone
                eyebrow={`${exercises.length} in the library`}
                title="Exercises"
                actions={
                    <>
                        {exercises.length > 0 && (
                            <DropdownMenu
                                align="right"
                                trigger={
                                    <span
                                        aria-label="Export exercises"
                                        className="grid h-11 w-11 place-items-center bg-[#f4f4f4] text-neutral-900 hover:bg-[#ebebeb] lg:h-10 lg:w-10"
                                    >
                                        <LineIcon name="more" className="h-4 w-4" />
                                    </span>
                                }
                                items={[
                                    {
                                        label: 'Export as JSON',
                                        icon: 'fa-solid fa-file-export',
                                        onClick: () =>
                                            downloadText(
                                                JSON.stringify(exercisesToJson(exercises), null, 2),
                                                `exercise-library-${todayKey()}.json`,
                                                'application/json'
                                            ),
                                    },
                                    {
                                        label: 'Export as CSV',
                                        icon: 'fa-solid fa-file-csv',
                                        onClick: () =>
                                            downloadText(
                                                exercisesToCsv(exercises),
                                                `exercise-library-${todayKey()}.csv`,
                                                'text/csv'
                                            ),
                                    },
                                ]}
                            />
                        )}
                        <BarButton onClick={() => setImporting(true)}>Import</BarButton>
                    </>
                }
            />

            <Library
                id="exercises"
                action={
                    <BarButton solid onClick={() => setDrawer({ mode: 'create' })}>
                        New exercise
                    </BarButton>
                }
                noun="exercise"
                items={exercises}
                searchText={exerciseText}
                categories={EXERCISE_CATEGORIES}
                categoryLabel="Muscle group"
                color={() => EXERCISE_TINT}
                meta={(e) => e.description}
                columns={EXERCISE_COLUMNS}
                onOpen={(exercise) => setDrawer({ mode: 'edit', exercise })}
                openLabel="Edit"
                onDelete={handleBulkDelete}
                deleteNote="They come out of any workouts that use them. Logged sessions keep their names and numbers."
                empty={{
                    title: 'No exercises yet',
                    body: 'Build a library of movements you can drop into workouts.',
                    actions: (
                        <BarButton solid onClick={() => setDrawer({ mode: 'create' })}>
                            New exercise
                        </BarButton>
                    ),
                }}
            />

            <ExerciseFormDrawer
                form={drawer}
                onClose={() => setDrawer(null)}
                onAdd={handleAdd}
                onSave={handleSave}
            />
        </>
    )
}

function ExerciseFormDrawer({
    form,
    onClose,
    onAdd,
    onSave,
}: {
    form: ExerciseDrawered
    onClose: () => void
    onAdd: (fields: ExerciseInput) => Promise<void>
    onSave: (id: string, fields: ExerciseInput) => Promise<void>
}) {
    const [view, setView] = useState<ExerciseDrawered>(form)
    useEffect(() => {
        if (form) setView(form)
    }, [form])

    const editing = view?.mode === 'edit' ? view.exercise : undefined

    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [muscleGroup, setMuscleGroup] = useState('')
    const [equipment, setEquipment] = useState('')
    const [videoUrl, setVideoUrl] = useState('')
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        setName(editing?.name ?? '')
        setDescription(editing?.description ?? '')
        setMuscleGroup(editing?.muscleGroup ?? '')
        setEquipment(editing?.equipment ?? '')
        setVideoUrl(editing?.videoUrl ?? '')
        setSaving(false)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view])

    // What the swap picker would assume if these are left blank, so the hint can
    // show the guess rather than leaving the user to wonder whether it matters.
    const guess = resolveTags({ name, description })

    const video = parseVideo(videoUrl)
    const videoBad = videoUrl.trim() !== '' && !video
    const valid = name.trim() !== '' && description.trim() !== '' && !videoBad

    async function submit() {
        if (!view || !valid) return
        const fields: ExerciseInput = {
            name: name.trim(),
            description: description.trim(),
            muscleGroup,
            equipment,
            videoUrl: videoUrl.trim(),
        }
        setSaving(true)
        try {
            if (view.mode === 'create') await onAdd(fields)
            else await onSave(view.exercise._id, fields)
            onClose()
        } finally {
            setSaving(false)
        }
    }

    return (
        <Drawer
            size="2xl"
            open={!!form}
            onClose={onClose}
            title={view?.mode === 'edit' ? 'Edit exercise' : 'New exercise'}
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={submit} disabled={saving || !valid}>
                        {saving ? 'Saving…' : 'Save exercise'}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-5">
                <Input
                    label="Exercise name *"
                    autoFocus
                    placeholder="e.g. Push-Ups"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                />
                <Textarea
                    label="Description *"
                    rows={3}
                    placeholder="e.g. Upper body pushing movement"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                />
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                    <Select
                        label="Muscle group"
                        options={GROUP_OPTIONS}
                        value={muscleGroup}
                        onChange={setMuscleGroup}
                        placeholder="Not set"
                        hint={
                            muscleGroup
                                ? undefined
                                : guess.muscleGroup
                                  ? `Reads as ${guess.muscleGroup}`
                                  : 'Set this so swaps can match it'
                        }
                    />
                    <Select
                        label="Equipment"
                        options={EQUIPMENT_OPTIONS}
                        value={equipment}
                        onChange={setEquipment}
                        placeholder="Not set"
                        hint={
                            equipment
                                ? undefined
                                : guess.equipment
                                  ? `Reads as ${guess.equipment}`
                                  : 'Swaps prefer a different one'
                        }
                    />
                </div>
                <div className="flex items-end gap-2">
                    <div className="min-w-0 flex-1">
                        <Input
                            label="Demo video"
                            type="url"
                            inputMode="url"
                            placeholder="https://youtu.be/…"
                            value={videoUrl}
                            onChange={(e) => setVideoUrl(e.target.value)}
                            error={videoBad ? 'That isn’t a web link.' : undefined}
                            hint={
                                video?.kind === 'youtube'
                                    ? 'Plays in the app from this exercise’s card.'
                                    : video
                                      ? 'Not YouTube — opens in a new tab.'
                                      : 'A YouTube link plays in the app, in the gym.'
                            }
                        />
                    </div>
                    {video && (
                        <div className={videoBad ? '' : 'pb-6'}>
                            <VideoButton url={videoUrl} title={name || 'Exercise'} />
                        </div>
                    )}
                </div>
            </div>
        </Drawer>
    )
}

// ─── Workout library ────────────────────────────────────────────────────────────

/** Workouts by body split, read from the name. */
const WORKOUT_CATEGORIES: LibraryCategory<Workout>[] = [
    ...(['upper', 'lower', 'full'] as const).map((k) => ({
        value: k,
        label: SPLIT_LABEL[k],
        match: (w: Workout) => bodySplit(w) === k,
    })),
    { value: 'other', label: 'Other', match: (w: Workout) => !bodySplit(w) },
]

type WorkoutDrawered =
    | { mode: 'view'; workout: Workout }
    | { mode: 'create' }
    | { mode: 'edit'; workout: Workout }
    | null

/**
 * The minutes to show for a workout: its stated duration when one was given (an
 * imported plan usually says), otherwise the estimate above. `estimated` drives
 * whether the label is hedged with a "~".
 */

function WorkoutLibrary({
    exercises,
    reload,
    logs,
    onLogged,
    onExercises,
}: {
    exercises: Exercise[]
    reload: () => Promise<void>
    logs: WorkoutLog[]
    onLogged: () => void
    onExercises: () => void
}) {
    const toast = useToast()
    const [drawer, setDrawer] = useState<WorkoutDrawered>(null)
    const [importing, setImporting] = useState(false)
    const [backupOpen, setBackupOpen] = useState(false)
    const [workouts, setWorkouts] = useState<Workout[]>([])
    const [libLoading, setLibLoading] = useState(true)
    const [sub, setSub] = useState<'Library' | 'Sessions'>('Library')

    // Fast id → exercise lookup for rendering workout contents.
    const byId = useMemo(() => {
        const m = new Map<string, Exercise>()
        for (const e of exercises) m.set(e._id, e)
        return m
    }, [exercises])
    const lastByWorkout = useMemo(() => latestByWorkout(logs), [logs])

    // The whole library: it's small, and the filter and search run on it here.
    const reloadAll = useCallback(() => {
        return listWorkouts()
            .then(setWorkouts)
            .catch(() => toast.show('Could not load the workout library.'))
            .finally(() => setLibLoading(false))
    }, [toast])
    useEffect(() => {
        reloadAll()
    }, [reloadAll])

    // After an import (or its undo): exercises may have been created too.
    const refreshAll = useCallback(async () => {
        await Promise.all([reload(), reloadAll()])
    }, [reload, reloadAll])

    if (importing) {
        return (
            <WorkoutImportPanel
                onBack={() => setImporting(false)}
                onLibraryChanged={refreshAll}
                existingWorkouts={workouts}
                onImported={async () => {
                    await refreshAll()
                    setImporting(false)
                }}
            />
        )
    }

    async function handleAdd(fields: WorkoutInput) {
        await createWorkout(fields)
        await reloadAll()
    }

    async function handleSave(id: string, fields: WorkoutInput) {
        const updated = await updateWorkout(id, fields)
        // Keep an open view drawer showing the saved data.
        setDrawer((d) =>
            d?.mode === 'view' && d.workout._id === id ? { mode: 'view', workout: updated } : d
        )
        await reloadAll()
    }

    async function handleDelete(id: string) {
        setDrawer((d) => (d && d.mode !== 'create' && d.workout._id === id ? null : d))
        await deleteWorkout(id)
        await reloadAll()
    }

    async function handleBulkDelete(ids: string[]) {
        await bulkDeleteWorkouts(ids)
        await reloadAll()
    }

    // Record a completed workout — snapshotted server-side from the library
    // workout, dated today. Surfaces in the session log.
    async function handleDone(workout: Workout) {
        await createWorkoutLog({ workout: workout._id, date: todayKey() })
        toast.show(`Logged “${workout.name}”.`, 'success')
        onLogged()
    }

    const actions = (
        <>
            <BarButton onClick={onExercises}>Exercises</BarButton>
            <BarButton onClick={() => setImporting(true)}>Import</BarButton>
            <BarButton onClick={() => setBackupOpen(true)}>Backup</BarButton>
        </>
    )

    return (
        <>
            <LibraryBackupDrawer
                open={backupOpen}
                onClose={() => setBackupOpen(false)}
                defaultScope="strength"
                onImported={refreshAll}
            />
            <PageHero
                eyebrow={`${workouts.length} ${workouts.length === 1 ? 'workout' : 'workouts'} · ${exercises.length} exercises`}
                phone
                title="Strength"
                meta={`${workouts.length} ${workouts.length === 1 ? 'workout' : 'workouts'}`}
                actions={actions}
            />

            <div className="mt-6 sm:mt-8">
                <StrengthFigures logs={logs} />
            </div>

            <div className="mt-10 sm:mt-12">
                <Segmented
                    label="View"
                    value={sub}
                    onChange={(v) => {
                        setSub(v)
                        // The log can be edited there — refresh the figures on the way back.
                        if (v === 'Library') onLogged()
                    }}
                    options={[
                        { value: 'Library', label: 'Workout library' },
                        { value: 'Sessions', label: 'Logged sessions' },
                    ]}
                />
            </div>

            <div className="mt-6">
                {sub === 'Sessions' ? (
                    <WorkoutsLog />
                ) : (
                    <Library
                        id="workouts"
                        action={
                            <BarButton solid onClick={() => setDrawer({ mode: 'create' })}>
                                New workout
                            </BarButton>
                        }
                        noun="workout"
                        items={workouts}
                        loading={libLoading}
                        searchText={(w) =>
                            `${w.name} ${w.description} ${w.main.map((it) => byId.get(it.exercise)?.name ?? '').join(' ')}`
                        }
                        categories={WORKOUT_CATEGORIES}
                        categoryLabel="Split"
                        color={() => STRENGTH_TINT}
                        meta={(w) => {
                            const n = w.main.length
                            const mins = workoutMins(w)
                            return `${n} ${n === 1 ? 'exercise' : 'exercises'}${mins ? ` · ${mins} min` : ''}`
                        }}
                        columns={[
                            {
                                head: 'Level',
                                width: '100px',
                                phone: true,
                                render: (w) => <LevelTag level={w.level} />,
                            },
                            {
                                head: 'Last done',
                                width: 'minmax(0,1fr)',
                                render: (w) => {
                                    const l = lastByWorkout.get(w._id)
                                    return l ? (
                                        agoLabel(l.date)
                                    ) : (
                                        <span className="text-neutral-500">Not done yet</span>
                                    )
                                },
                            },
                            {
                                head: 'Top lift',
                                width: 'minmax(0,1fr)',
                                render: (w) =>
                                    topLift(lastByWorkout.get(w._id)) ?? (
                                        <span className="text-neutral-500">–</span>
                                    ),
                            },
                        ]}
                        onOpen={(w) => setDrawer({ mode: 'view', workout: w })}
                        onDelete={handleBulkDelete}
                        deleteNote="Logged sessions keep their names and numbers."
                        empty={{
                            title: 'No workouts yet',
                            body: 'Combine exercises from your library into a repeatable workout.',
                            actions: (
                                <BarButton solid onClick={() => setDrawer({ mode: 'create' })}>
                                    New workout
                                </BarButton>
                            ),
                        }}
                    />
                )}
            </div>

            <WorkoutViewDrawer
                workout={drawer?.mode === 'view' ? drawer.workout : null}
                byId={byId}
                onClose={() => setDrawer(null)}
                onEdit={(workout) => setDrawer({ mode: 'edit', workout })}
                onDelete={handleDelete}
                onDone={handleDone}
            />

            <WorkoutFormDrawer
                form={drawer?.mode === 'create' || drawer?.mode === 'edit' ? drawer : null}
                exercises={exercises}
                onClose={() => setDrawer(null)}
                onAdd={handleAdd}
                onSave={handleSave}
            />
        </>
    )
}

// ─── Workout view drawer ──────────────────────────────────────────────────────

/**
 * A library workout opened for a look: the very same view the planner's drawer
 * shows (shared `WorkoutDetail`), just without starting the workout — that's
 * done from the planner. Here it can be edited, deleted or marked as done.
 */
function WorkoutViewDrawer({
    workout,
    byId,
    onClose,
    onEdit,
    onDelete,
    onDone,
}: {
    workout: Workout | null
    byId: Map<string, Exercise>
    onClose: () => void
    onEdit: (workout: Workout) => void
    onDelete: (id: string) => void
    onDone: (workout: Workout) => Promise<void>
}) {
    // Retain the last workout while the drawer animates closed.
    const [view, setView] = useState<Workout | null>(workout)
    const [logging, setLogging] = useState(false)
    useEffect(() => {
        if (workout) {
            setView(workout)
            setLogging(false)
        }
    }, [workout])

    const w = view
    // Steps ticked here are today's for this workout — the same ticks the
    // planner and the logger read on the day.
    const steps = useStepTicks(w ? workoutStepsKey(w._id, todayKey()) : null)
    const lastLog = useLastWorkoutLog(w?._id)
    const mainCount = w?.main.length ?? 0

    async function markDone() {
        if (!w) return
        setLogging(true)
        try {
            await onDone(w)
            onClose()
        } finally {
            setLogging(false)
        }
    }

    return (
        <Drawer
            open={!!workout}
            onClose={onClose}
            size="3xl"
            title={w?.name ?? 'Workout'}
            eyebrow={
                w
                    ? `Strength · ${mainCount} ${mainCount === 1 ? 'exercise' : 'exercises'}${w.duration ? ` · ${w.duration} min` : ''}`
                    : undefined
            }
            footer={
                w && (
                    <div className="flex w-full flex-wrap items-center justify-end gap-3">
                        <Button variant="ghost" className="mr-auto" onClick={() => onDelete(w._id)}>
                            Delete
                        </Button>
                        <Button variant="secondary" onClick={() => onEdit(w)}>
                            Edit
                        </Button>
                        <Button variant="secondary" onClick={markDone} disabled={logging}>
                            {logging ? 'Logging…' : 'Log past session'}
                        </Button>
                    </div>
                )
            }
        >
            {w && (
                <WorkoutDetail
                    workout={w}
                    exercisesById={byId}
                    packKey={w._id}
                    stepTicks={steps.ticks}
                    onToggleStep={steps.toggle}
                    lastLog={lastLog}
                />
            )}
        </Drawer>
    )
}

function WorkoutFormDrawer({
    form,
    exercises,
    onClose,
    onAdd,
    onSave,
}: {
    form: WorkoutDrawered
    exercises: Exercise[]
    onClose: () => void
    onAdd: (fields: WorkoutInput) => Promise<void>
    onSave: (id: string, fields: WorkoutInput) => Promise<void>
}) {
    const [view, setView] = useState<WorkoutDrawered>(form)
    useEffect(() => {
        if (form) setView(form)
    }, [form])

    const editing = view?.mode === 'edit' ? view.workout : undefined

    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [showInPlanner, setShowInPlanner] = useState(false)
    const [level, setLevel] = useState<WorkoutLevel | null>(null)
    const [bring, setBring] = useState<string[]>([])
    const [selected, setSelected] = useState<Phased<WorkoutExercise>>(emptyPhases)
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        setName(editing?.name ?? '')
        setDescription(editing?.description ?? '')
        setShowInPlanner(editing?.showInPlanner ?? false)
        setLevel(editing?.level ?? null)
        setBring(editing?.bring ?? [])
        // Drop any entries that no longer resolve to a library exercise.
        setSelected(
            editing
                ? mapPhases(editing, (list) =>
                      list.filter((e) => exercises.some((x) => x._id === e.exercise))
                  )
                : emptyPhases()
        )
        setSaving(false)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view])

    const valid = name.trim() !== '' && description.trim() !== ''

    async function submit() {
        if (!view || !valid) return
        const fields: WorkoutInput = {
            name: name.trim(),
            description: description.trim(),
            showInPlanner,
            level,
            bring,
            ...selected,
        }
        setSaving(true)
        try {
            if (view.mode === 'create') await onAdd(fields)
            else await onSave(view.workout._id, fields)
            onClose()
        } finally {
            setSaving(false)
        }
    }

    return (
        <Drawer
            open={!!form}
            onClose={onClose}
            size="3xl"
            title={view?.mode === 'edit' ? 'Edit workout' : 'New workout'}
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={submit} disabled={saving || !valid}>
                        {saving ? 'Saving…' : 'Save workout'}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-5">
                <Input
                    label="Workout name *"
                    autoFocus
                    placeholder="e.g. Full Body Blast"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                />
                <Textarea
                    label="Description *"
                    rows={2}
                    placeholder="e.g. Combines cardio and strength training"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                />

                <LevelInput value={level} onChange={setLevel} />

                <BringInput value={bring} onChange={setBring} />

                {/* Week planner toggle */}
                <div className="flex items-start justify-between gap-4 rounded-xl border border-neutral-200 p-3">
                    <div className="min-w-0">
                        <p className="text-sm font-semibold text-neutral-900">
                            Show in Week Planner
                        </p>
                        <p className="mt-0.5 text-xs text-neutral-500">
                            Pin this workout to the top of the planner
                        </p>
                    </div>
                    <Switch checked={showInPlanner} onChange={setShowInPlanner} />
                </div>

                {/* One exercise picker per phase. */}
                {SESSION_PHASES.map((phase) => (
                    <ExercisePicker
                        key={phase}
                        phase={phase}
                        exercises={exercises}
                        selected={selected[phase]}
                        onChange={(rows) => setSelected((prev) => ({ ...prev, [phase]: rows }))}
                    />
                ))}
            </div>
        </Drawer>
    )
}

// ─── Exercise picker ────────────────────────────────────────────────────────────

/**
 * Picks one phase's exercises. The main session's search list is always open;
 * the warm-up's and cool-down's open on demand, so the drawer isn't three long
 * lists stacked up.
 */
function ExercisePicker({
    phase,
    exercises,
    selected,
    onChange,
}: {
    phase: SessionPhase
    exercises: Exercise[]
    selected: WorkoutExercise[]
    onChange: (rows: WorkoutExercise[]) => void
}) {
    const [query, setQuery] = useState('')
    const [browsing, setBrowsing] = useState(phase === 'main')
    /** Lines with their sub-list editor opened (a line with steps always shows it). */
    const [stepsOpen, setStepsOpen] = useState<Set<string>>(new Set())

    const byId = useMemo(() => {
        const m = new Map<string, Exercise>()
        for (const e of exercises) m.set(e._id, e)
        return m
    }, [exercises])

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase()
        if (!q) return exercises
        return exercises.filter((e) => e.name.toLowerCase().includes(q))
    }, [exercises, query])

    const selectedIds = useMemo(() => new Set(selected.map((s) => s.exercise)), [selected])

    function toggle(id: string) {
        if (selectedIds.has(id)) onChange(selected.filter((s) => s.exercise !== id))
        else {
            onChange([...selected, { exercise: id }])
        }
    }
    function update(id: string, patch: Partial<WorkoutExercise>) {
        onChange(selected.map((s) => (s.exercise === id ? { ...s, ...patch } : s)))
    }
    function remove(id: string) {
        onChange(selected.filter((s) => s.exercise !== id))
    }

    function onSets(id: string, v: string) {
        const n = Number(v)
        update(id, { sets: v === '' || !Number.isFinite(n) || n < 0 ? undefined : Math.round(n) })
    }

    return (
        <div className="flex flex-col gap-3">
            <PhaseHeading
                phase={phase}
                meta={phaseSpan(selected)}
                right={
                    <div className="flex items-center gap-2">
                        {selected.length > 0 && (
                            <span className="text-xs font-medium text-neutral-500">
                                {selected.length} added
                            </span>
                        )}
                        {phase !== 'main' && exercises.length > 0 && (
                            <Button
                                variant="ghost"
                                size="sm"
                                icon={browsing ? 'fa-solid fa-chevron-up' : 'fa-solid fa-plus'}
                                onClick={() => setBrowsing((b) => !b)}
                            >
                                {browsing ? 'Done' : 'Add exercise'}
                            </Button>
                        )}
                    </div>
                }
            />

            {/* Chosen exercises, in order, with sets & reps (or an amount, outside the main block). */}
            {selected.length > 0 && (
                <ul className="flex flex-col gap-2">
                    {selected.map((row, i) => {
                        const ex = byId.get(row.exercise)
                        if (!ex) return null
                        const showSteps = stepsOpen.has(row.exercise) || !!row.steps?.length
                        return (
                            <li
                                key={row.exercise}
                                className="flex flex-wrap items-center gap-2 rounded-xl border border-neutral-200 p-2.5"
                            >
                                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-neutral-100 text-xs font-semibold text-neutral-500">
                                    {i + 1}
                                </span>
                                <span className="min-w-0 flex-1 basis-40 truncate text-sm font-medium text-neutral-800">
                                    {ex.name}
                                </span>
                                {phase === 'main' ? (
                                    <>
                                        <Input
                                            type="number"
                                            min={0}
                                            inputMode="numeric"
                                            placeholder="Sets"
                                            aria-label={`Sets for ${ex.name}`}
                                            value={row.sets ?? ''}
                                            onChange={(e) => onSets(row.exercise, e.target.value)}
                                            wrapperClassName="w-16"
                                        />
                                        <Input
                                            type="text"
                                            placeholder="Reps"
                                            aria-label={`Reps for ${ex.name}`}
                                            value={row.reps ?? ''}
                                            onChange={(e) =>
                                                update(row.exercise, {
                                                    reps: e.target.value || undefined,
                                                })
                                            }
                                            wrapperClassName="w-24"
                                        />
                                    </>
                                ) : (
                                    // Warm-up and cool-down: one free-form amount, no sets.
                                    <Input
                                        type="text"
                                        placeholder="e.g. 5 min"
                                        aria-label={`How long or how much for ${ex.name}`}
                                        value={row.reps ?? ''}
                                        onChange={(e) =>
                                            update(row.exercise, {
                                                reps: e.target.value || undefined,
                                                sets: undefined,
                                            })
                                        }
                                        wrapperClassName="w-32"
                                    />
                                )}
                                <button
                                    type="button"
                                    aria-label={`Sub-list for ${ex.name}`}
                                    aria-pressed={showSteps}
                                    title="Add a sub-list of steps to tick off"
                                    onClick={() =>
                                        setStepsOpen((prev) => {
                                            const next = new Set(prev)
                                            if (next.has(row.exercise)) next.delete(row.exercise)
                                            else next.add(row.exercise)
                                            return next
                                        })
                                    }
                                    className={`grid h-8 w-8 shrink-0 place-items-center rounded-[10px] transition-colors hover:bg-neutral-100 ${showSteps ? 'text-neutral-900' : 'text-neutral-500'}`}
                                >
                                    <i
                                        className="fa-solid fa-list-check text-xs"
                                        aria-hidden="true"
                                    />
                                </button>
                                <button
                                    type="button"
                                    aria-label={`Remove ${ex.name}`}
                                    onClick={() => remove(row.exercise)}
                                    className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-red-600"
                                >
                                    <i className="fa-solid fa-xmark" aria-hidden="true" />
                                </button>
                                {showSteps && (
                                    <div className="basis-full pl-8">
                                        <StepsInput
                                            steps={row.steps}
                                            label={ex.name}
                                            onChange={(steps) => update(row.exercise, { steps })}
                                        />
                                    </div>
                                )}
                            </li>
                        )
                    })}
                </ul>
            )}

            {exercises.length === 0 ? (
                phase === 'main' && (
                    <p className="rounded-xl bg-[#f4f4f4] px-3 py-4 text-center text-xs text-neutral-500">
                        No exercises yet — add some in the Exercises library first.
                    </p>
                )
            ) : !browsing ? (
                selected.length === 0 && (
                    <p className="rounded-xl bg-[#f4f4f4] px-3 py-3 text-center text-xs text-neutral-500">
                        {phase === 'warmUp'
                            ? 'No warm-up — the time estimate assumes 8 minutes.'
                            : 'No cool-down.'}
                    </p>
                )
            ) : (
                <div className="rounded-xl border border-neutral-200">
                    <div className=" p-2">
                        <Input
                            icon="fa-solid fa-magnifying-glass"
                            placeholder="Search to add…"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                        />
                    </div>
                    <ul className="max-h-64 overflow-y-auto p-1.5">
                        {filtered.length === 0 ? (
                            <li className="px-3 py-4 text-center text-xs text-neutral-500">
                                No matches for “{query}”.
                            </li>
                        ) : (
                            filtered.map((ex) => {
                                const isOn = selectedIds.has(ex._id)
                                return (
                                    <li key={ex._id}>
                                        <button
                                            type="button"
                                            onClick={() => toggle(ex._id)}
                                            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-neutral-100"
                                        >
                                            <span
                                                className={[
                                                    'grid h-5 w-5 shrink-0 place-items-center rounded-md border transition-colors',
                                                    isOn
                                                        ? 'border-neutral-950 bg-neutral-950 text-white'
                                                        : 'border-neutral-300 text-transparent',
                                                ].join(' ')}
                                            >
                                                <i
                                                    className="fa-solid fa-check text-[11px]"
                                                    aria-hidden="true"
                                                />
                                            </span>
                                            <span
                                                className={
                                                    isOn
                                                        ? 'font-medium text-neutral-900'
                                                        : 'text-neutral-600'
                                                }
                                            >
                                                {ex.name}
                                            </span>
                                        </button>
                                    </li>
                                )
                            })
                        )}
                    </ul>
                </div>
            )}
        </div>
    )
}
