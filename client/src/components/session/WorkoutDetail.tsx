import { loadText, type PlanLoad } from '@adminlife/shared/judging/trainingPlans'
import { useEffect, useState } from 'react'
import { BringChecklist } from '../BringList'
import { VideoButton } from '../ExerciseVideo'
import { FigureStrip, type Figure } from '../Blok'
import { LEVEL_LABELS } from '../WorkoutLevel'
import { ItemCue, StepChecklist } from './SessionUI'
import { flattenPhases } from '../../lib/phases'
import { formatAmount } from '../../lib/workoutLogEdit'
import { listLogs } from '../../services/workoutLogs'
import { logVolume } from '../../lib/trainingLoad'
import { SESSION_PHASES, SESSION_PHASE_LABELS } from '../../types'
import type { Exercise, SessionPhase, Workout, WorkoutExercise, WorkoutLog } from '../../types'

/** Compact "3 × 8-12" / "3 sets" / "8-12 reps" label, or '' when neither is set. */
function formatSetsReps(e: { sets?: number; reps?: string }): string {
    const sets = e.sets && e.sets > 0 ? e.sets : undefined
    const reps = e.reps?.trim() || undefined
    if (sets && reps) return `${sets} × ${reps}`
    if (sets) return `${sets} ${sets === 1 ? 'set' : 'sets'}`
    if (reps) return `${reps} reps`
    return ''
}

/** "2 min", "90s", "1:30" → seconds, or null when it can't be read. */
export function restSeconds(raw?: string): number | null {
    const s = raw?.trim().toLowerCase()
    if (!s) return null
    const clock = s.match(/^(\d+):(\d{1,2})/)
    if (clock) return Number(clock[1]) * 60 + Number(clock[2])
    const m = s.match(/(\d+(?:\.\d+)?)\s*(s|sec|secs|seconds|m|min|mins|minutes)?\b/)
    if (!m) return null
    const n = Number(m[1])
    const unit = m[2] ?? (n <= 10 ? 'm' : 's')
    return unit.startsWith('s') ? n : n * 60
}

/** The rest most lines ask for, as a figure: 2 min, 90 s. */
function restFigure(items: WorkoutExercise[]): Figure | null {
    const counts = new Map<number, number>()
    for (const it of items) {
        const secs = restSeconds(it.rest)
        if (secs) counts.set(secs, (counts.get(secs) ?? 0) + 1)
    }
    if (!counts.size) return null
    const [secs] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]
    if (secs >= 60 && secs % 30 === 0) return { label: 'Rest', value: String(secs / 60), unit: 'min' }
    return { label: 'Rest', value: String(secs), unit: 's' }
}

/** Heaviest set of a logged line, "105 kg", or null when no weight was kept. */
function topWeight(log: WorkoutLog | null, name: string): string | null {
    const line = log?.exercises.find((x) => x.name === name)
    const weights = (line?.loggedSets ?? []).map((s) => s.weight ?? 0).filter((w) => w > 0)
    if (!weights.length) return null
    return `${Math.max(...weights).toLocaleString('en-GB')} kg`
}

/**
 * The last time this workout was logged before `before` (a day key), fetched
 * once per workout. Null until loaded, or when it has never been done.
 */
export function useLastWorkoutLog(workoutId: string | null | undefined, before?: string): WorkoutLog | null {
    const [log, setLog] = useState<WorkoutLog | null>(null)
    useEffect(() => {
        if (!workoutId) return
        let live = true
        listLogs()
            .then((logs) => {
                const past = logs
                    .filter((l) => l.workout === workoutId && (!before || l.date < before))
                    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
                if (live) setLog(past[0] ?? null)
            })
            .catch(() => {})
        return () => {
            live = false
        }
    }, [workoutId, before])
    return workoutId ? log : null
}

/**
 * A strength workout laid out for the gym: three figures (last volume, working
 * sets, rest), then each part as numbered grey rows with sets × reps and the
 * weight lifted last time, cues and steps under their line, kit and notes last.
 * Shared by the planner's item drawer and the workout library's view drawer.
 */
export default function WorkoutDetail({
    workout,
    exercisesById,
    packKey,
    stepTicks,
    onToggleStep,
    lastLog = null,
    loads,
}: {
    /** The training plan's loads for the day, by exercise id. */
    loads?: ReadonlyMap<string, PlanLoad>
    workout: Workout
    exercisesById: Map<string, Exercise>
    /** Where this session's packing ticks are kept (a plan entry or the workout). */
    packKey: string
    /** Ticked sub-list steps, by the line's position across all three phases. */
    stepTicks: Record<number, number[]>
    onToggleStep: (index: number, step: number) => void
    /** The last log of this workout, for the "last time" weights. */
    lastLog?: WorkoutLog | null
    /** Kept for callers; figures always show. */
    stats?: boolean
}) {
    // Pair each workout line with its resolved library exercise and its position
    // across the phases (the index step ticks are kept under, the same one the
    // logger uses), dropping any since deleted from the library.
    const lines = flattenPhases(workout)
        .map(({ phase, item }) => ({ phase, item, ex: exercisesById.get(item.exercise) }))
        .filter((r): r is { phase: SessionPhase; item: WorkoutExercise; ex: Exercise } => !!r.ex)
        .map((r, index) => ({ ...r, index }))
    const main = lines.filter((l) => l.phase === 'main')
    const sets = main.reduce((n, { item }) => n + (item.sets && item.sets > 0 ? item.sets : 0), 0)
    const volume = lastLog ? logVolume(lastLog) : 0
    const rest = restFigure(main.map((l) => l.item))
    const figures: Figure[] = [
        { label: 'Last volume', value: volume ? Math.round(volume).toLocaleString('en-GB') : '–', unit: volume ? 'kg' : undefined },
        { label: 'Working sets', value: String(sets || '–') },
        ...(rest ? [rest] : []),
        ...(workout.level ? [{ label: 'Level', value: LEVEL_LABELS[workout.level] }] : []),
    ]
    const phases = SESSION_PHASES.filter((p) => p === 'main' || lines.some((l) => l.phase === p))
    const many = phases.length > 1

    return (
        <div className="flex flex-col gap-7">
            <FigureStrip figures={figures} cols={figures.length > 3 ? 4 : 3} />

            <BringChecklist items={workout.bring} packKey={packKey} />

            {phases.map((phase) => {
                const rows = lines.filter((l) => l.phase === phase)
                return (
                    <section key={phase} aria-label={SESSION_PHASE_LABELS[phase]}>
                        {many && (
                            <p className="label-caps mb-2 text-[11px] text-neutral-600">
                                {SESSION_PHASE_LABELS[phase]} · {rows.length} {rows.length === 1 ? 'exercise' : 'exercises'}
                            </p>
                        )}
                        <div
                            className="label-caps hidden grid-cols-[28px_minmax(0,1fr)_90px_110px] gap-3.5 px-3.5 pb-2 text-[11px] text-neutral-600 sm:grid"
                            aria-hidden="true"
                        >
                            <span>#</span>
                            <span>Exercise</span>
                            <span>{loads?.size ? 'Plan' : 'Sets'}</span>
                            <span className="text-right">Last time</span>
                        </div>
                        {rows.length === 0 ? (
                            <p className="bg-[#f4f4f4] px-3.5 py-5 text-neutral-600">No exercises in this part yet.</p>
                        ) : (
                            <ol className="flex flex-col gap-1">
                                {rows.map(({ item, ex, index }, n) => {
                                    const last = topWeight(lastLog, ex.name)
                                    const load = phase === 'main' ? loads?.get(ex._id) : undefined
                                    // The plan's target for the day stands in for the workout's own sets.
                                    const sr = load ? loadText(load) : phase === 'main' ? formatSetsReps(item) : formatAmount(item)
                                    return (
                                        <li key={index} className="bg-[#f4f4f4]">
                                            <div className="grid min-h-14 grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-3 px-3.5 py-2 sm:min-h-[60px] sm:grid-cols-[28px_minmax(0,1fr)_90px_110px] sm:gap-3.5">
                                                <span className="text-neutral-600 tabular-nums">{n + 1}</span>
                                                <span className="flex min-w-0 items-center gap-2">
                                                    <span className="min-w-0">
                                                        <span className="block font-medium leading-snug">{ex.name}</span>
                                                        {sr && <span className="block text-[12px] text-neutral-600 sm:hidden">{sr}</span>}
                                                    </span>
                                                    <VideoButton url={ex.videoUrl} title={ex.name} />
                                                </span>
                                                <span className="hidden tabular-nums sm:block">{sr || '–'}</span>
                                                <span className="text-right text-[14px] tabular-nums sm:text-[15px]">
                                                    {last ?? <span className="text-neutral-500">–</span>}
                                                </span>
                                            </div>
                                            {(item.notes || item.steps?.length) && (
                                                <div className="flex flex-col gap-3 px-3.5 pb-3.5 pl-[50px] sm:pl-[56px]">
                                                    <ItemCue>{item.notes}</ItemCue>
                                                    <StepChecklist
                                                        steps={item.steps}
                                                        ticked={stepTicks[index]}
                                                        onToggle={(step) => onToggleStep(index, step)}
                                                    />
                                                </div>
                                            )}
                                        </li>
                                    )
                                })}
                            </ol>
                        )}
                    </section>
                )
            })}

            {workout.description?.trim() && (
                <section>
                    <p className="mb-1.5 text-[13px] text-neutral-600">Notes</p>
                    <p className="whitespace-pre-wrap">{workout.description}</p>
                </section>
            )}
        </div>
    )
}
