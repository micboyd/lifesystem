import { useMemo, useState, type ReactNode } from 'react'
import Drawer from '../Drawer'
import Button from '../Button'
import Input from '../Input'
import Select from '../Select'
import Textarea from '../Textarea'
import DatePicker from '../DatePicker'
import ConfirmModal from '../ConfirmModal'
import { Bar, FigureStrip, Segmented, Tag } from '../Blok'
import { FIELD_LABEL, FIELD_HINT } from '../fieldStyles'
import { addDays, addMonths, formatDateShort, todayKey } from '../../lib/calendar'
import { trackedExercises } from '../../lib/exerciseProgress'
import {
    clock,
    goalTitle,
    parseTime,
    periodEnd,
    periodOf,
    periodStart,
    type GoalPeriod,
} from '../../lib/fitnessGoals'
import {
    createFitnessGoal,
    deleteFitnessGoal,
    updateFitnessGoal,
    type FitnessGoalInput,
} from '../../services/fitnessGoals'
import { STATUS_COLOR, statusTag, type GoalView } from './FitnessGoals'
import TierField from '../goals/TierField'
import { readTier, type GoalTier } from '@adminlife/shared/goals/tiers'
import { TIER_STYLE } from '../coach/tierStyle'
import type { StageState } from '../../lib/coachGoals'
import type {
    ConditioningGroup,
    FitnessGoal,
    FitnessGoalKind,
    FitnessGoalMetric,
    FitnessGoalScope,
    WorkoutLog,
} from '../../types'

const PERIOD_OPTIONS: { value: GoalPeriod; label: string }[] = [
    { value: 'week', label: 'Week' },
    { value: 'month', label: 'Month' },
    { value: 'year', label: 'Year' },
    { value: 'custom', label: 'Any dates' },
]

const MONTH_NAMES = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
]

/** The two quick starts for a time frame: this one and the next. */
function quickStarts(period: Exclude<GoalPeriod, 'custom'>): { value: string; label: string }[] {
    const now = periodStart(period, todayKey())
    const next = period === 'week' ? addDays(now, 7) : addMonths(now, period === 'month' ? 1 : 12)
    const label = (start: string, i: number) =>
        period === 'week'
            ? i === 0
                ? 'This week'
                : 'Next week'
            : period === 'month'
              ? MONTH_NAMES[Number(start.slice(5, 7)) - 1]
              : start.slice(0, 4)
    return [now, next].map((v, i) => ({ value: v, label: label(v, i) }))
}

const KIND_OPTIONS: { value: FitnessGoalKind; label: string; hint: string }[] = [
    {
        value: 'lift',
        label: 'Lift a weight',
        hint: 'A weight for a number of reps on one exercise. Read from your workout logs.',
    },
    {
        value: 'reps',
        label: 'Reps in one set',
        hint: 'e.g. 10 pull-ups in a row. Read from your workout logs.',
    },
    {
        value: 'run',
        label: 'Run a distance',
        hint: 'A distance, and a time to beat if you want one. Read from your watch runs and runs logged with a distance — the fastest stretch of a longer watch run counts.',
    },
    {
        value: 'body',
        label: 'Body weight or fat',
        hint: 'A weight and/or a body-fat figure. Read from your weigh-ins; the latest reading counts.',
    },
    {
        value: 'frequency',
        label: 'Sessions a week',
        hint: 'Train so many times a week, so many weeks in a row (Monday to Sunday).',
    },
    {
        value: 'total',
        label: 'Running total',
        hint: 'Sessions, minutes or running km added up from the start date — best with a deadline.',
    },
    {
        value: 'restingHr',
        label: 'Resting heart rate',
        hint: 'A 7-day average resting heart rate from your watch at or under a figure.',
    },
]


interface Draft {
    kind: FitnessGoalKind
    name: string
    exercise: string
    weightKg: string
    reps: string
    distanceKm: string
    time: string
    perWeek: string
    weeks: string
    scope: string
    metric: FitnessGoalMetric
    amount: string
    bpm: string
    startDate: string
    deadline: string | null
    notes: string
    targetWeightKg: string
    targetBodyFatPct: string
    needsScan: boolean
    onDate: string | null
    checkpoints: CheckpointDraft[]
    areas: string
    goalTier: GoalTier | null
}

interface CheckpointDraft {
    due: string
    label: string
    /** The figure, in the goal's own unit: kg, reps, km or % fat. Blank for a tick-off step. */
    value: string
    doneAt?: string
}

/** Which checkpoint field a kind's figure goes in. */
function checkpointField(
    d: Pick<Draft, 'kind' | 'targetBodyFatPct'>
): 'weightKg' | 'reps' | 'distanceKm' | 'bodyFatPct' | null {
    switch (d.kind) {
        case 'lift':
            return 'weightKg'
        case 'reps':
            return 'reps'
        case 'run':
            return 'distanceKm'
        case 'body':
            return d.targetBodyFatPct.trim() ? 'bodyFatPct' : 'weightKg'
        default:
            return null
    }
}

const CHECKPOINT_UNIT = {
    weightKg: 'kg',
    reps: 'reps',
    distanceKm: 'km',
    bodyFatPct: '% fat',
} as const

function draftOf(goal: FitnessGoal | null): Draft {
    const s = (n: number | undefined) => (n === undefined || n === null ? '' : String(n))
    return {
        kind: goal?.kind ?? 'lift',
        name: goal?.name ?? '',
        exercise: goal?.exercise ?? '',
        weightKg: s(goal?.weightKg),
        reps: s(goal?.reps),
        distanceKm: s(goal?.distanceKm),
        time: goal?.timeMin ? clock(goal.timeMin * 60) : '',
        perWeek: s(goal?.perWeek),
        weeks: s(goal?.weeks),
        scope:
            goal?.scope === 'group' && goal.group ? `group:${goal.group}` : (goal?.scope ?? 'any'),
        metric: goal?.metric ?? 'sessions',
        amount: s(goal?.amount),
        bpm: s(goal?.bpm),
        // A new goal counts the last four weeks, so it opens with where you are now.
        startDate: goal?.startDate ?? addDays(todayKey(), -28),
        deadline: goal?.deadline ?? null,
        notes: goal?.notes ?? '',
        targetWeightKg: s(goal?.targetWeightKg),
        targetBodyFatPct: s(goal?.targetBodyFatPct),
        needsScan: goal?.needsScan ?? false,
        onDate: goal?.onDate ?? null,
        checkpoints: (goal?.checkpoints ?? []).map((c) => ({
            due: c.due,
            label: c.label,
            value: s(c.weightKg ?? c.bodyFatPct ?? c.distanceKm ?? c.reps),
            doneAt: c.doneAt ?? undefined,
        })),
        areas: (goal?.servedBy?.areas ?? []).join(', '),
        goalTier: readTier(goal?.goalTier),
    }
}

function toInput(d: Draft): FitnessGoalInput | string {
    const num = (raw: string) => (raw.trim() === '' ? undefined : Number(raw))
    const pos = (raw: string) => {
        const n = num(raw)
        return n !== undefined && Number.isFinite(n) && n > 0 ? n : undefined
    }
    const [scope, group] = d.scope.startsWith('group:')
        ? (['group', d.scope.slice(6)] as const)
        : ([d.scope as FitnessGoalScope, null] as const)
    const field = checkpointField(d)
    const checkpoints = []
    for (const c of d.checkpoints) {
        if (!c.due || !c.label.trim()) return 'Each checkpoint needs a date and a name.'
        const v = c.value.trim() ? Number(c.value) : undefined
        if (v !== undefined && !(Number.isFinite(v) && v > 0))
            return `“${c.label}” needs a figure above 0, or none.`
        checkpoints.push({
            due: c.due,
            label: c.label.trim(),
            ...(v !== undefined && field ? { [field]: v } : {}),
            ...(c.doneAt ? { doneAt: c.doneAt } : {}),
        })
    }
    const areas = d.areas
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean)
    const out: FitnessGoalInput = {
        kind: d.kind,
        name: d.name.trim(),
        startDate: d.startDate,
        deadline: d.deadline,
        notes: d.notes.trim(),
        checkpoints: checkpoints.sort((a, b) => a.due.localeCompare(b.due)),
        servedBy: { areas },
        goalTier: d.goalTier,
    }
    switch (d.kind) {
        case 'lift':
            if (!d.exercise.trim()) return 'Pick an exercise.'
            if (!pos(d.weightKg) || !pos(d.reps)) return 'Give a weight and a rep count.'
            return {
                ...out,
                exercise: d.exercise.trim(),
                weightKg: pos(d.weightKg),
                reps: Math.round(pos(d.reps)!),
            }
        case 'reps':
            if (!d.exercise.trim()) return 'Pick an exercise.'
            if (!pos(d.reps)) return 'Give a rep count.'
            return { ...out, exercise: d.exercise.trim(), reps: Math.round(pos(d.reps)!) }
        case 'run': {
            if (!pos(d.distanceKm)) return 'Give a distance.'
            const time = d.time.trim() ? parseTime(d.time) : null
            if (d.time.trim() && !time) return 'Write the time as minutes, mm:ss or h:mm:ss.'
            return {
                ...out,
                distanceKm: pos(d.distanceKm),
                timeMin: time ?? undefined,
                onDate: d.onDate,
            }
        }
        case 'body': {
            const kg = pos(d.targetWeightKg)
            const fat = pos(d.targetBodyFatPct)
            if (!kg && !fat) return 'Give a weight, a body-fat figure or both.'
            if (fat !== undefined && fat >= 70) return 'Body fat is a percentage under 70.'
            // null clears a figure the goal had.
            return {
                ...out,
                targetWeightKg: kg ?? (null as never),
                targetBodyFatPct: fat ?? (null as never),
                needsScan: fat ? d.needsScan : false,
            }
        }
        case 'frequency':
            if (!pos(d.perWeek) || !pos(d.weeks)) return 'Give sessions a week and weeks in a row.'
            return {
                ...out,
                perWeek: Math.round(pos(d.perWeek)!),
                weeks: Math.round(pos(d.weeks)!),
                scope,
                group,
            }
        case 'total':
            if (!pos(d.amount)) return 'Give an amount.'
            return {
                ...out,
                metric: d.metric,
                amount: pos(d.amount),
                scope: d.metric === 'runKm' ? 'any' : scope,
                group: d.metric === 'runKm' ? null : group,
            }
        case 'restingHr':
            if (!pos(d.bpm)) return 'Give a heart rate.'
            return { ...out, bpm: Math.round(pos(d.bpm)!) }
        case 'coach':
            return 'Coach goals are made from the Coach.'
    }
}

export default function GoalDrawer({
    open,
    editing,
    view,
    workouts,
    groups,
    onEdit,
    onCancelEdit,
    onClose,
    onSaved,
    onDeleted,
}: {
    open: boolean
    editing: boolean
    /** The goal being looked at or edited; null for a new one. */
    view: GoalView | null
    workouts: WorkoutLog[]
    groups: ConditioningGroup[]
    onEdit: () => void
    onCancelEdit: () => void
    onClose: () => void
    onSaved: (goal: FitnessGoal) => void
    onDeleted: (id: string) => void
}) {
    const title = editing ? (view ? 'Edit goal' : 'New goal') : (view?.title ?? 'Goal')
    return (
        <Drawer open={open} onClose={onClose} size="2xl" eyebrow="Fitness goal" title={title}>
            {open && editing ? (
                <GoalForm
                    key={view?.goal._id ?? 'new'}
                    goal={view?.goal ?? null}
                    workouts={workouts}
                    groups={groups}
                    onCancel={onCancelEdit}
                    onSaved={onSaved}
                />
            ) : open && view ? (
                <GoalDetail view={view} onEdit={onEdit} onSaved={onSaved} onDeleted={onDeleted} />
            ) : null}
        </Drawer>
    )
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="grid grid-cols-[120px_1fr] gap-3 py-2.5">
            <dt className="text-neutral-600">{label}</dt>
            <dd className="min-w-0">{children}</dd>
        </div>
    )
}

/** "2027", "March 2027", "Week of 4 Jan 2027", "1 Jan 2027 to 5 Mar 2027", "From 1 Jan 2027". */
function windowText(start: string, deadline: string | null | undefined): string {
    if (!deadline) return `From ${formatDateShort(start)}`
    const p = periodOf(start, deadline)
    if (p === 'year' && start.endsWith('-01-01')) return start.slice(0, 4)
    if (p === 'month' && start.endsWith('-01'))
        return `${MONTH_NAMES[Number(start.slice(5, 7)) - 1]} ${start.slice(0, 4)}`
    if (p === 'week') return `Week of ${formatDateShort(start)}`
    return `${formatDateShort(start)} to ${formatDateShort(deadline)}`
}

function GoalDetail({
    view,
    onEdit,
    onSaved,
    onDeleted,
}: {
    view: GoalView
    onEdit: () => void
    onSaved: (goal: FitnessGoal) => void
    onDeleted: (id: string) => void
}) {
    const { goal, progress: p } = view
    const [confirming, setConfirming] = useState(false)
    const [busy, setBusy] = useState(false)
    const [pickingStart, setPickingStart] = useState(false)

    async function setHit(hit: boolean) {
        setBusy(true)
        try {
            onSaved(
                await updateFitnessGoal(
                    goal._id,
                    hit
                        ? { achievedAt: todayKey(), achievedNote: 'Marked by hand' }
                        : { achievedAt: null, achievedNote: '' }
                )
            )
        } finally {
            setBusy(false)
        }
    }

    async function setStart(startDate: string) {
        setBusy(true)
        try {
            onSaved(await updateFitnessGoal(goal._id, { startDate }))
        } finally {
            setBusy(false)
        }
    }

    const notStarted = p.startsIn !== null
    return (
        <div className="flex flex-col gap-6">
            {(statusTag(p) || (p.status === 'hit' && p.hitNote)) && (
                <div className="flex flex-wrap items-center gap-2">
                    {statusTag(p)}
                    {p.status === 'hit' && p.hitNote && (
                        <span className="text-[13px] text-neutral-600">{p.hitNote}</span>
                    )}
                </div>
            )}

            {notStarted ? (
                <div className="bg-[#f4f4f4] px-4 py-3.5">
                    <p className="font-medium">Starts {formatDateShort(goal.startDate)}</p>
                    <p className="mt-0.5 text-[14px] text-neutral-600">
                        Nothing to count yet — logs from that day on count towards it.
                    </p>
                </div>
            ) : (
                <div className="flex flex-col gap-3">
                    <FigureStrip
                        cols={2}
                        figures={[
                            { label: 'Best so far', value: p.best ?? '—' },
                            { label: 'Progress', value: `${p.pct}%` },
                        ]}
                    />
                    <Bar pct={p.pct} color={STATUS_COLOR[p.status]} />
                    <p className="text-[14px]">{p.note}</p>
                </div>
            )}

            {goal.kind === 'coach' && p.stages && p.stages.length > 0 && (
                <div className="flex flex-col gap-2">
                    <p className={FIELD_LABEL}>The plan</p>
                    <ol className="flex flex-col gap-1.5">
                        {p.stages.map((st) => (
                            <li
                                key={st.tier}
                                className={`flex flex-col gap-2 bg-[#f4f4f4] px-4 py-3.5 ${st.state === 'done' ? 'text-neutral-500' : ''}`}
                            >
                                <div className="flex flex-wrap items-center gap-2">
                                    <Tag tone={TIER_STYLE[st.tier].tone}>{st.tier}</Tag>
                                    <span className="text-[14px] font-medium">{st.target}</span>
                                    <span className="ml-auto">{stageTag(st.state, st.due)}</span>
                                </div>
                                {st.state !== 'done' && st.steps.length > 0 && (
                                    <ul className="flex list-disc flex-col gap-1 pl-5 text-[14px]">
                                        {st.steps.map((step) => (
                                            <li key={step}>{step}</li>
                                        ))}
                                    </ul>
                                )}
                            </li>
                        ))}
                    </ol>
                </div>
            )}

            {!notStarted && p.recent.length > 0 && (
                <div className="flex flex-col gap-2">
                    <p className={FIELD_LABEL}>
                        {goal.kind === 'frequency'
                            ? 'Recent weeks'
                            : goal.kind === 'restingHr'
                              ? 'Weekly average'
                              : 'Recent'}
                    </p>
                    <ul className="flex flex-col divide-y divide-[#ededed] bg-[#f4f4f4] px-3.5">
                        {p.recent.map((r) => (
                            <li
                                key={r.date}
                                className="flex items-center justify-between gap-3 py-2.5 text-[14px]"
                            >
                                <span className="text-neutral-600">
                                    {goal.kind === 'frequency'
                                        ? `Week of ${formatDateShort(r.date)}`
                                        : formatDateShort(r.date)}
                                </span>
                                <span className="font-medium">{r.label}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            {(goal.checkpoints?.length ?? 0) > 0 && (
                <div className="flex flex-col gap-2">
                    <p className={FIELD_LABEL}>Checkpoints</p>
                    <ul className="flex flex-col divide-y divide-[#ededed] bg-[#f4f4f4] px-3.5">
                        {[...goal.checkpoints!]
                            .sort((x, y) => x.due.localeCompare(y.due))
                            .map((c) => (
                                <li
                                    key={`${c.due}-${c.label}`}
                                    className="flex items-center justify-between gap-3 py-2.5 text-[14px]"
                                >
                                    <span className="min-w-0">
                                        <span className="font-medium">{c.label}</span>
                                        <span className="ml-2 text-neutral-600">
                                            by {formatDateShort(c.due)}
                                        </span>
                                    </span>
                                    {c.doneAt ? (
                                        <Tag tone="done">Done</Tag>
                                    ) : c.due < todayKey() &&
                                      [
                                          c.weightKg,
                                          c.bodyFatPct,
                                          c.distanceKm,
                                          c.reps,
                                          c.timeMin,
                                      ].every((v) => v == null) ? (
                                        <Tag tone="warn">Due date passed</Tag>
                                    ) : null}
                                </li>
                            ))}
                    </ul>
                    <p className={FIELD_HINT}>
                        A checkpoint with a figure is ticked from your logs; see it in Goals › By
                        date.
                    </p>
                </div>
            )}

            <dl className="flex flex-col divide-y divide-[#ededed] border-y border-[#ededed] text-[14px]">
                {goal.name?.trim() && <DetailRow label="Target">{p.target}</DetailRow>}
                {goal.kind === 'coach' ? (
                    // Coach goals have no form, so their start date is changed here.
                    <DetailRow label="Start date">
                        {pickingStart ? (
                            <div className="flex items-center gap-3">
                                <div className="min-w-0 flex-1">
                                    <DatePicker
                                        value={goal.startDate}
                                        maxDate={goal.deadline ?? undefined}
                                        disabled={busy}
                                        onChange={(v) => {
                                            if (typeof v !== 'string') return
                                            setPickingStart(false)
                                            if (v !== goal.startDate) void setStart(v)
                                        }}
                                    />
                                </div>
                                <button
                                    type="button"
                                    className="shrink-0 text-[13px] font-medium text-neutral-600 underline underline-offset-4 hover:text-neutral-900"
                                    onClick={() => setPickingStart(false)}
                                >
                                    Cancel
                                </button>
                            </div>
                        ) : (
                            <div className="flex items-baseline justify-between gap-3">
                                <span>{formatDateShort(goal.startDate)}</span>
                                <button
                                    type="button"
                                    disabled={busy}
                                    className="text-[13px] font-medium text-neutral-900 underline underline-offset-4 disabled:opacity-50"
                                    onClick={() => setPickingStart(true)}
                                >
                                    {busy ? 'Saving…' : 'Change'}
                                </button>
                            </div>
                        )}
                    </DetailRow>
                ) : (
                    <DetailRow label="When">{windowText(goal.startDate, goal.deadline)}</DetailRow>
                )}
                <DetailRow label="Checked against">{p.source}</DetailRow>
                {goal.kind === 'run' && goal.onDate && (
                    <DetailRow label="Race day">
                        {formatDateShort(goal.onDate)} — only a run that day completes it
                    </DetailRow>
                )}
                {goal.kind === 'body' && goal.targetBodyFatPct != null && (
                    <DetailRow label="Body fat from">
                        {goal.needsScan ? 'A scan only' : 'Any reading'}
                    </DetailRow>
                )}
                {(goal.servedBy?.areas?.length ?? 0) > 0 && (
                    <DetailRow label="Serves">{goal.servedBy!.areas!.join(', ')}</DetailRow>
                )}
                {goal.kind === 'coach' && goal.fromTier && (
                    <DetailRow label="Started at">{goal.fromTier}</DetailRow>
                )}
                {goal.kind === 'coach' && (
                    <DetailRow label="Effort">
                        {goal.pace === 'half' ? 'About half the plan' : 'All of the plan'}
                    </DetailRow>
                )}
                {goal.notes && (
                    <DetailRow label="Notes">
                        <span className="whitespace-pre-wrap">{goal.notes}</span>
                    </DetailRow>
                )}
            </dl>

            <div className="flex flex-wrap gap-2">
                {/* Coach goals are made by the Coach; delete and make again to change one. */}
                {goal.kind !== 'coach' && (
                    <Button variant="primary" onClick={onEdit}>
                        Edit
                    </Button>
                )}
                {p.status !== 'hit'
                    ? !notStarted && (
                          <Button
                              variant="secondary"
                              disabled={busy}
                              onClick={() => void setHit(true)}
                          >
                              Mark as hit
                          </Button>
                      )
                    : // Only a hand-marked hit can be taken back; one the logs show would be stamped straight back.
                      !p.logHitOn && (
                          <Button
                              variant="secondary"
                              disabled={busy}
                              onClick={() => void setHit(false)}
                          >
                              Not hit yet
                          </Button>
                      )}
                <Button variant="danger" className="ml-auto" onClick={() => setConfirming(true)}>
                    Delete
                </Button>
            </div>

            <ConfirmModal
                open={confirming}
                danger
                title="Delete this goal?"
                message={`"${view.title}" goes for good. Your logs aren't touched.`}
                confirmLabel="Delete"
                onClose={() => setConfirming(false)}
                onConfirm={() => {
                    setConfirming(false)
                    void deleteFitnessGoal(goal._id).then(() => onDeleted(goal._id))
                }}
            />
        </div>
    )
}

function stageTag(state: StageState, due: string) {
    if (state === 'done') return <Tag tone="done">Done</Tag>
    if (state === 'behind') return <Tag tone="bad">Was due {formatDateShort(due)}</Tag>
    if (state === 'next') return <Tag tone="warn">Next · by {formatDateShort(due)}</Tag>
    return <Tag tone="grey">By {formatDateShort(due)}</Tag>
}

function GoalForm({
    goal,
    workouts,
    groups,
    onCancel,
    onSaved,
}: {
    goal: FitnessGoal | null
    workouts: WorkoutLog[]
    groups: ConditioningGroup[]
    onCancel: () => void
    onSaved: (goal: FitnessGoal) => void
}) {
    const [d, setD] = useState<Draft>(() => draftOf(goal))
    const [period, setPeriod] = useState<GoalPeriod>(() =>
        goal ? periodOf(goal.startDate, goal.deadline) : 'custom'
    )
    /** A week, month or year from `start`: the deadline follows the start. */
    const setWindow = (p: GoalPeriod, start: string) => {
        setPeriod(p)
        setError(null)
        setD((prev) => ({
            ...prev,
            startDate: start,
            deadline: p === 'custom' ? prev.deadline : periodEnd(p, start),
        }))
    }
    const [error, setError] = useState<string | null>(null)
    const [saving, setSaving] = useState(false)
    const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
        setError(null)
        setD((prev) => ({ ...prev, [key]: value }))
    }

    const exercises = useMemo(() => trackedExercises(workouts).map((e) => e.name), [workouts])
    const scopeOptions = [
        { value: 'any', label: 'Any session' },
        { value: 'strength', label: 'Strength sessions' },
        { value: 'conditioning', label: 'Conditioning sessions' },
        ...groups.map((g) => ({ value: `group:${g._id}`, label: `${g.name} sessions` })),
    ]
    const kind = KIND_OPTIONS.find((k) => k.value === d.kind)!
    const preview = toInput(d)
    const autoName =
        typeof preview === 'string'
            ? ''
            : goalTitle(
                  { ...(preview as FitnessGoal), name: '' },
                  groups.find((g) => `group:${g._id}` === d.scope)?.name
              )

    async function save() {
        const input = toInput(d)
        if (typeof input === 'string') {
            setError(input)
            return
        }
        if (d.deadline && d.deadline < d.startDate) {
            setError('The deadline is before the start date.')
            return
        }
        setSaving(true)
        try {
            // A changed target should be judged afresh, so an old hit stamp goes.
            const changed =
                goal &&
                JSON.stringify(draftOf(goal)) !==
                    JSON.stringify({
                        ...d,
                        name: goal.name ?? '',
                        notes: goal.notes ?? '',
                        deadline: goal.deadline ?? null,
                        goalTier: readTier(goal.goalTier),
                    })
            // Plans linked by Claude ride along unchanged; the form edits only the areas.
            const linked = {
                ...input,
                servedBy: { ...goal?.servedBy, areas: input.servedBy?.areas ?? [] },
            }
            const body =
                goal && changed ? { ...linked, achievedAt: null, achievedNote: '' } : linked
            onSaved(goal ? await updateFitnessGoal(goal._id, body) : await createFitnessGoal(body))
        } catch (err) {
            const msg = (err as { response?: { data?: { message?: string } } }).response?.data
                ?.message
            setError(msg ?? 'Could not save the goal.')
        } finally {
            setSaving(false)
        }
    }

    return (
        <form
            className="flex flex-col gap-5"
            onSubmit={(e) => {
                e.preventDefault()
                void save()
            }}
        >
            <Select
                label="Kind of goal"
                value={d.kind}
                onChange={(v) => set('kind', v as FitnessGoalKind)}
                options={KIND_OPTIONS.map((k) => ({ value: k.value, label: k.label }))}
                hint={kind.hint}
            />

            <TierField
                value={d.goalTier}
                onChange={(t) => set('goalTier', t)}
                goal={{
                    id: goal?._id,
                    name: d.name.trim() || autoName || 'the new one',
                    active: !goal?.achievedAt && !goal?.abandonedAt,
                }}
            />

            {(d.kind === 'lift' || d.kind === 'reps') && (
                <>
                    <Input
                        label="Exercise"
                        list="fitness-goal-exercises"
                        placeholder="e.g. Back squat"
                        value={d.exercise}
                        onChange={(e) => set('exercise', e.target.value)}
                        hint="Matched to your logs loosely: case, plurals and dashes don't matter."
                    />
                    <datalist id="fitness-goal-exercises">
                        {exercises.map((n) => (
                            <option key={n} value={n} />
                        ))}
                    </datalist>
                    <div className="grid grid-cols-2 gap-3">
                        {d.kind === 'lift' && (
                            <Input
                                label="Weight (kg)"
                                type="number"
                                inputMode="decimal"
                                min={0}
                                step="0.5"
                                value={d.weightKg}
                                onChange={(e) => set('weightKg', e.target.value)}
                            />
                        )}
                        <Input
                            label={d.kind === 'lift' ? 'Reps' : 'Reps in one set'}
                            type="number"
                            inputMode="numeric"
                            min={1}
                            value={d.reps}
                            onChange={(e) => set('reps', e.target.value)}
                        />
                    </div>
                </>
            )}

            {d.kind === 'run' && (
                <div className="grid grid-cols-2 gap-3">
                    <Input
                        label="Distance (km)"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="0.1"
                        value={d.distanceKm}
                        onChange={(e) => set('distanceKm', e.target.value)}
                    />
                    <Input
                        label="Time to beat"
                        placeholder="e.g. 25:00"
                        value={d.time}
                        onChange={(e) => set('time', e.target.value)}
                        hint="Optional — mm:ss"
                    />
                </div>
            )}

            {d.kind === 'run' && (
                <div className="flex flex-col gap-1.5">
                    <span className={FIELD_LABEL}>Race day</span>
                    <DatePicker
                        value={d.onDate}
                        clearable
                        placeholder="Any day"
                        onChange={(v) => set('onDate', typeof v === 'string' ? v : null)}
                    />
                    <p className={FIELD_HINT}>
                        Set it and only a run on that day completes the goal. Earlier runs still
                        count for checkpoints.
                    </p>
                </div>
            )}

            {d.kind === 'body' && (
                <>
                    <div className="grid grid-cols-2 gap-3">
                        <Input
                            label="Weight (kg)"
                            type="number"
                            inputMode="decimal"
                            min={0}
                            step="0.1"
                            value={d.targetWeightKg}
                            onChange={(e) => set('targetWeightKg', e.target.value)}
                            hint="At or under"
                        />
                        <Input
                            label="Body fat (%)"
                            type="number"
                            inputMode="decimal"
                            min={0}
                            step="0.1"
                            value={d.targetBodyFatPct}
                            onChange={(e) => set('targetBodyFatPct', e.target.value)}
                            hint="At or under"
                        />
                    </div>
                    {d.targetBodyFatPct.trim() && (
                        <div className="flex flex-col gap-1.5">
                            <span className={FIELD_LABEL}>Body fat counts from</span>
                            <Segmented
                                label="Body fat counts from"
                                options={[
                                    { value: 'any', label: 'Any reading' },
                                    { value: 'scan', label: 'A scan only' },
                                ]}
                                value={d.needsScan ? 'scan' : 'any'}
                                onChange={(v) => set('needsScan', v === 'scan')}
                                className="self-start"
                            />
                        </div>
                    )}
                </>
            )}

            {d.kind === 'frequency' && (
                <>
                    <div className="grid grid-cols-2 gap-3">
                        <Input
                            label="Sessions a week"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={14}
                            value={d.perWeek}
                            onChange={(e) => set('perWeek', e.target.value)}
                        />
                        <Input
                            label="Weeks in a row"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={104}
                            value={d.weeks}
                            onChange={(e) => set('weeks', e.target.value)}
                        />
                    </div>
                    <Select
                        label="Which sessions count"
                        value={d.scope}
                        onChange={(v) => set('scope', v)}
                        options={scopeOptions}
                    />
                </>
            )}

            {d.kind === 'total' && (
                <>
                    <div className="grid grid-cols-2 gap-3">
                        <Select
                            label="Add up"
                            value={d.metric}
                            onChange={(v) => set('metric', v as FitnessGoalMetric)}
                            options={[
                                { value: 'sessions', label: 'Sessions' },
                                { value: 'minutes', label: 'Minutes' },
                                { value: 'runKm', label: 'Running km' },
                            ]}
                        />
                        <Input
                            label="Amount"
                            type="number"
                            inputMode="decimal"
                            min={0}
                            value={d.amount}
                            onChange={(e) => set('amount', e.target.value)}
                        />
                    </div>
                    {d.metric !== 'runKm' && (
                        <Select
                            label="Which sessions count"
                            value={d.scope}
                            onChange={(v) => set('scope', v)}
                            options={scopeOptions}
                        />
                    )}
                </>
            )}

            {d.kind === 'restingHr' && (
                <Input
                    label="Resting heart rate (bpm)"
                    type="number"
                    inputMode="numeric"
                    min={25}
                    max={120}
                    value={d.bpm}
                    onChange={(e) => set('bpm', e.target.value)}
                    hint="Hit when the 7-day average is at or under it."
                />
            )}

            <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                    <span className={FIELD_LABEL}>Time frame</span>
                    <Segmented
                        label="Time frame"
                        options={PERIOD_OPTIONS}
                        value={period}
                        onChange={(p) =>
                            p === 'custom'
                                ? setPeriod('custom')
                                : setWindow(p, periodStart(p, todayKey()))
                        }
                        className="self-start"
                    />
                </div>

                {period !== 'custom' ? (
                    <>
                        <div className="flex flex-col gap-1.5">
                            <span className={FIELD_LABEL}>Starting</span>
                            <div className="flex flex-wrap items-center gap-2">
                                <Segmented
                                    label="Quick start"
                                    options={quickStarts(period)}
                                    value={d.startDate}
                                    onChange={(v) => setWindow(period, v)}
                                />
                                <div className="min-w-[180px] flex-1">
                                    <DatePicker
                                        value={d.startDate}
                                        onChange={(v) =>
                                            typeof v === 'string' && setWindow(period, v)
                                        }
                                    />
                                </div>
                            </div>
                        </div>
                        <p className={`-mt-1 ${FIELD_HINT}`}>
                            {formatDateShort(d.startDate)} to{' '}
                            {formatDateShort(d.deadline ?? d.startDate)} — logs from the start date
                            on count.
                        </p>
                    </>
                ) : (
                    <div className="grid grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1.5">
                            <span className={FIELD_LABEL}>Count from</span>
                            <DatePicker
                                value={d.startDate}
                                onChange={(v) => typeof v === 'string' && set('startDate', v)}
                            />
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <span className={FIELD_LABEL}>Deadline</span>
                            <DatePicker
                                value={d.deadline}
                                clearable
                                placeholder="None"
                                minDate={todayKey()}
                                onChange={(v) => set('deadline', typeof v === 'string' ? v : null)}
                            />
                        </div>
                        <p className={`col-span-2 -mt-1 ${FIELD_HINT}`}>
                            Logs from the start date on count, so an earlier date takes in what
                            you&apos;ve already done.
                        </p>
                    </div>
                )}
            </div>

            <CheckpointsField
                rows={d.checkpoints}
                unit={(() => {
                    const f = checkpointField(d)
                    return f ? CHECKPOINT_UNIT[f] : null
                })()}
                onChange={(rows) => set('checkpoints', rows)}
            />

            <Input
                label="Serves these areas"
                placeholder="e.g. Running, Rugby"
                value={d.areas}
                onChange={(e) => set('areas', e.target.value)}
                hint="Optional, separated by commas. Claude links training and nutrition plans."
            />

            <Input
                label="Name"
                placeholder={autoName || 'Written from the target'}
                value={d.name}
                onChange={(e) => set('name', e.target.value)}
                hint="Optional."
            />
            <Textarea
                label="Notes"
                rows={2}
                value={d.notes}
                onChange={(e) => set('notes', e.target.value)}
                placeholder="Why it matters, how you'll get there"
            />

            {error && (
                <p role="alert" className="text-[13px] text-red-700">
                    {error}
                </p>
            )}

            <div className="flex gap-2">
                <Button type="submit" variant="primary" disabled={saving}>
                    {goal ? 'Save' : 'Add goal'}
                </Button>
                <Button type="button" variant="secondary" onClick={onCancel}>
                    Cancel
                </Button>
            </div>
            {goal?.achievedAt && (
                <Tag tone="warn">Changing the target clears its hit so it&apos;s judged afresh</Tag>
            )}
        </form>
    )
}

/** Dated steps on the way: a figure the logs check, or a step ticked by hand. */
function CheckpointsField({
    rows,
    unit,
    onChange,
}: {
    rows: CheckpointDraft[]
    unit: string | null
    onChange: (rows: CheckpointDraft[]) => void
}) {
    const put = (i: number, patch: Partial<CheckpointDraft>) =>
        onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
    return (
        <div className="flex flex-col gap-2">
            <span className={FIELD_LABEL}>Checkpoints</span>
            {rows.map((r, i) => (
                <div key={i} className="flex flex-col gap-2 bg-[#f4f4f4] p-3">
                    <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1">
                            <Input
                                aria-label="Checkpoint name"
                                placeholder="e.g. Run 10 km"
                                value={r.label}
                                onChange={(e) => put(i, { label: e.target.value })}
                            />
                        </div>
                        <button
                            type="button"
                            aria-label={`Remove checkpoint ${r.label || i + 1}`}
                            onClick={() => onChange(rows.filter((_, j) => j !== i))}
                            className="grid h-11 w-11 shrink-0 place-items-center text-neutral-500 hover:text-neutral-900"
                        >
                            <i className="fa-solid fa-xmark text-[13px]" aria-hidden="true" />
                        </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                        <DatePicker
                            value={r.due || null}
                            placeholder="Due"
                            onChange={(v) => typeof v === 'string' && put(i, { due: v })}
                        />
                        {unit && (
                            <Input
                                aria-label={`Figure (${unit})`}
                                type="number"
                                inputMode="decimal"
                                min={0}
                                step="any"
                                placeholder={`${unit}, or blank`}
                                value={r.value}
                                onChange={(e) => put(i, { value: e.target.value })}
                            />
                        )}
                    </div>
                </div>
            ))}
            <div>
                <Button
                    type="button"
                    variant="secondary"
                    onClick={() => onChange([...rows, { due: '', label: '', value: '' }])}
                >
                    Add checkpoint
                </Button>
            </div>
            <p className={FIELD_HINT}>
                {unit
                    ? `With a figure, your logs tick it off by its date. Leave it blank for a step you tick yourself.`
                    : 'Steps you tick yourself.'}{' '}
                A missed one puts the goal at risk.
            </p>
        </div>
    )
}
