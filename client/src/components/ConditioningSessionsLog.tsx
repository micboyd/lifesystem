import { useEffect, useMemo, useState } from 'react'
import Button from './Button'
import Input from './Input'
import Textarea from './Textarea'
import Select from './Select'
import Drawer from './Drawer'
import DatePicker from './DatePicker'
import Library, { type LibraryCategory } from './Library'
import { BarButton } from './Blok'
import { bulkDeleteConditioningLogs } from '../services/bulkDelete'
import { ConditioningSummary } from './ConditioningLogDrawer'
import { todayKey } from '../lib/calendar'
import { formatLogDate, weekStartMonday } from '../lib/logFilters'
import { listSessions } from '../services/conditioning'
import {
    listLogs,
    createLog,
    updateLog,
    deleteLog,
    type ConditioningLogInput,
} from '../services/conditioningLogs'
import { CONDITIONING_CATEGORIES } from '../types'
import type {
    ConditioningLog,
    ConditioningSession,
    ConditioningCategory,
    RoundProgress,
    Checkpoint,
} from '../types'
import { allInPhases } from '../lib/phases'

// ─── Helpers ────────────────────────────────────────────────────────────────────

function todayISO(): string {
    return todayKey()
}

const CATEGORY_META: Record<ConditioningCategory, string> = {
    HIIT: 'bg-rose-50 text-rose-700 ring-rose-600/20',
    Cardio: 'bg-sky-50 text-sky-700 ring-sky-600/20',
    Endurance: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
    Mobility: 'bg-amber-50 text-amber-700 ring-amber-600/20',
    Recovery: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
}

function CategoryChip({ category }: { category: ConditioningCategory }) {
    return (
        <span
            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${CATEGORY_META[category]}`}
        >
            {category}
        </span>
    )
}

/** Logged sessions by type. */
const LOG_CATEGORIES: LibraryCategory<ConditioningLog>[] = CONDITIONING_CATEGORIES.map((c) => ({
    value: c,
    label: c,
    match: (l: ConditioningLog) => l.category === c,
}))

// ─── Sessions log ─────────────────────────────────────────────────────────────────

type Drawered =
    | { mode: 'create' }
    | { mode: 'edit'; log: ConditioningLog }
    | { mode: 'view'; log: ConditioningLog }
    | null

/**
 * The Sessions view is a log of completed conditioning sessions. Each entry is
 * recorded against a library session, snapshotting its name and category.
 *
 * Like the strength log it's filtered and paged ten at a time by the shared log
 * controls, with a category select slotted in alongside them.
 */
export default function ConditioningSessionsLog() {
    const [loading, setLoading] = useState(true)
    const [logs, setLogs] = useState<ConditioningLog[]>([])
    const [sessions, setSessions] = useState<ConditioningSession[]>([])
    const [drawer, setDrawer] = useState<Drawered>(null)
    useEffect(() => {
        Promise.all([listLogs(), listSessions()])
            .then(([lg, ss]) => {
                setLogs(lg)
                setSessions(ss)
            })
            .finally(() => setLoading(false))
    }, [])

    async function handleAdd(fields: ConditioningLogInput) {
        const log = await createLog(fields)
        setLogs((prev) => sortLogs([log, ...prev]))
    }

    async function handleSave(id: string, fields: ConditioningLogInput) {
        const updated = await updateLog(id, fields)
        setLogs((prev) => sortLogs(prev.map((l) => (l._id === id ? updated : l))))
    }

    async function handleDelete(id: string) {
        setLogs((prev) => prev.filter((l) => l._id !== id))
        await deleteLog(id)
    }

    async function handleBulkDelete(ids: string[]) {
        await bulkDeleteConditioningLogs(ids)
        const gone = new Set(ids)
        setLogs((prev) => prev.filter((l) => !gone.has(l._id)))
    }

    // This-week summary, derived from the whole log rather than the filtered view —
    // it's a training readout, not a description of what's on screen.
    const summary = useMemo(() => {
        const start = weekStartMonday(todayISO())
        const thisWeek = logs.filter((l) => l.date >= start)
        const rated = thisWeek.filter((l) => l.rpe != null)
        return {
            count: thisWeek.length,
            minutes: thisWeek.reduce((sum, l) => sum + (l.duration || 0), 0),
            rpe: rated.length
                ? Math.round((rated.reduce((sum, l) => sum + (l.rpe ?? 0), 0) / rated.length) * 10) / 10
                : null,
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
                            {summary.count === 1 ? 'session' : 'sessions'} this week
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
                        {summary.rpe != null && (
                            <span>
                                <i
                                    className="fa-solid fa-gauge-high mr-1.5 text-neutral-300"
                                    aria-hidden="true"
                                />
                                avg RPE{' '}
                                <span className="font-semibold text-neutral-900">{summary.rpe}</span>
                            </span>
                        )}
                    </div>
                ) : null}
            </div>

            <div className={hasHistory ? 'mt-6' : ''}>
                <Library
                    id="conditioningLogs"
                    action={
                        <BarButton solid onClick={() => setDrawer({ mode: 'create' })} disabled={!loading && sessions.length === 0}>
                            Log session
                        </BarButton>
                    }
                    noun="logged session"
                    items={logs}
                    loading={loading}
                    dateOf={(l) => l.date}
                    groupByDate
                    nameHead="Session"
                    searchText={(l) => [l.name, l.category, l.notes ?? '', ...(l.rounds ?? []).map((r) => r.name)].join(' ')}
                    categories={LOG_CATEGORIES}
                    categoryLabel="Type"
                    color={() => '#8C9BB5'}
                    meta={(l) => [l.category, l.notes?.trim()].filter(Boolean).join(' · ')}
                    columns={[
                        { head: 'Time', width: '80px', align: 'right', phone: true, render: (l) => (l.duration ? `${l.duration} min` : '–') },
                        { head: 'Effort', width: '80px', align: 'right', render: (l) => (l.rpe ? `${l.rpe} of 10` : '–') },
                    ]}
                    onOpen={(log) => setDrawer({ mode: 'view', log })}
                    onDelete={handleBulkDelete}
                    deleteNote="Any Garmin runs linked to them are let go, not deleted. This can’t be undone."
                    empty={
                        sessions.length === 0
                            ? { title: 'No sessions to log', body: 'Add a session to your Session library first, then record it here once completed.' }
                            : {
                                  title: 'No sessions logged yet',
                                  body: 'Completed a conditioning session? Record it to build your history.',
                                  actions: (
                                      <BarButton solid onClick={() => setDrawer({ mode: 'create' })}>
                                          Log session
                                      </BarButton>
                                  ),
                              }
                    }
                />
            </div>

            <LogViewDrawer
                log={drawer?.mode === 'view' ? drawer.log : null}
                sessions={sessions}
                onClose={() => setDrawer(null)}
                onEdit={(log) => setDrawer({ mode: 'edit', log })}
                onDelete={(id) => {
                    setDrawer(null)
                    handleDelete(id)
                }}
            />

            <LogFormDrawer
                form={drawer?.mode === 'view' ? null : drawer}
                sessions={sessions}
                onClose={() => setDrawer(null)}
                onAdd={handleAdd}
                onSave={handleSave}
            />
        </>
    )
}

function sortLogs(logs: ConditioningLog[]): ConditioningLog[] {
    return [...logs].sort((a, b) =>
        a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : b.date.localeCompare(a.date)
    )
}

/**
 * Completed-round tallies as chips — green once a part was finished. `hidden`
 * trails a "+N more" marker for the rounds a collapsed row is holding back.
 */
function RoundChips({
    rounds,
    hidden = 0,
    className = '',
}: {
    rounds: RoundProgress[]
    hidden?: number
    className?: string
}) {
    return (
        <div className={`flex flex-wrap gap-1.5 ${className}`}>
            {rounds.map((r, i) => {
                const done = r.done >= r.target
                return (
                    <span
                        key={i}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                            done
                                ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
                                : 'bg-neutral-50 text-neutral-600 ring-neutral-300'
                        }`}
                    >
                        <i
                            className={`fa-solid ${done ? 'fa-check' : 'fa-repeat'} text-[9px]`}
                            aria-hidden="true"
                        />
                        {r.name} {r.done}/{r.target}
                    </span>
                )
            })}
            {hidden > 0 && (
                <span className="inline-flex items-center rounded-full px-1.5 py-0.5 text-[11px] font-medium text-neutral-500">
                    +{hidden} more
                </span>
            )}
        </div>
    )
}

// ─── Log view drawer ────────────────────────────────────────────────────────────

/**
 * The body of a logged session's recap — the day, minutes, effort and notes,
 * then the library session it came from with what was ticked off. Shared by
 * the Sessions log and the planner's drawer for a done session.
 */
export function ConditioningLogSummary({
    log,
    session: source,
    showDate = true,
}: {
    log: ConditioningLog
    /** The library session behind the log, or null once it's been deleted. */
    session: ConditioningSession | null
    /** The day as a heading. Off where the drawer already says the day. */
    showDate?: boolean
}) {
    // Map the snapshotted tallies back onto the session's parts by name, so the
    // recap shows which reps were ticked off against each part.
    const counts = useMemo(() => {
        const out: Record<number, number> = {}
        if (!source || !log.rounds) return out
        allInPhases(source).forEach((part, i) => {
            const hit = log.rounds!.find((r) => r.name === part.name)
            if (hit) out[i] = hit.done
        })
        return out
    }, [source, log])

    const completedAt = source ? checkpointTimes(source, log.checkpoints) : undefined

    return (
        <div className="flex flex-col gap-7">
            {/* Parts and minutes are in the summary's strip when the session is known;
                the header adds only what the strip doesn't. */}
            {(() => {
                const sub = [
                    ...(source ? [] : [`${log.duration} min`]),
                    ...(log.rpe != null ? [`RPE ${log.rpe}`] : []),
                ].join(' · ')
                if (!showDate && !sub) return null
                return (
                    <header>
                        {showDate && (
                            <h3 className="text-2xl font-semibold tracking-[-0.02em] text-neutral-900">
                                {formatLogDate(log.date, todayISO())}
                            </h3>
                        )}
                        {sub && (
                            <p className={`${showDate ? 'mt-1 ' : ''}text-sm text-neutral-500`}>{sub}</p>
                        )}
                    </header>
                )
            })()}

            {source ? (
                <ConditioningSummary
                    session={source}
                    completedAt={completedAt ?? {}}
                    counts={counts}
                    duration={log.duration}
                    // A quick "Mark as done", or a watch run matched to it — the run
                    // covers the whole plan, so every part counts as done.
                    allDone={
                        !!log.garminActivity ||
                        !completedAt ||
                        Object.keys(completedAt).length === 0
                    }
                />
            ) : (
                <div className="flex flex-col gap-4">
                    <div className="flex flex-wrap items-center gap-3">
                        <CategoryChip category={log.category} />
                    </div>
                    {log.rounds && log.rounds.length > 0 && (
                        <section>
                            <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-600">
                                Rounds completed
                            </p>
                            <RoundChips rounds={log.rounds} />
                        </section>
                    )}
                    <p className="text-sm text-neutral-500">
                        This session is no longer in your Session Library, so its parts,
                        reps and pacing can&apos;t be shown.
                    </p>
                </div>
            )}

            {log.notes && (
                <div className="flex flex-col gap-1.5">
                    <p className="text-[13px] font-medium text-neutral-700">Notes</p>
                    <p className="whitespace-pre-wrap rounded-xl bg-neutral-50 px-4 py-3 text-sm text-neutral-700">
                        {log.notes}
                    </p>
                </div>
            )}
        </div>
    )
}

/**
 * Read-only recap of one logged session: what was actually recorded (date,
 * minutes, effort, notes) followed by the library session it came from — warm-up,
 * parts, reps and cool-down — with the round counters showing what was ticked off.
 */
function LogViewDrawer({
    log,
    sessions,
    onClose,
    onEdit,
    onDelete,
}: {
    log: ConditioningLog | null
    sessions: ConditioningSession[]
    onClose: () => void
    onEdit: (log: ConditioningLog) => void
    onDelete: (id: string) => void
}) {
    // Retain the last log while the drawer animates closed.
    const [view, setView] = useState<ConditioningLog | null>(log)
    useEffect(() => {
        if (log) setView(log)
    }, [log])

    // The library session behind the log, if it still exists.
    const source = useMemo(
        () => (view?.session ? (sessions.find((s) => s._id === view.session) ?? null) : null),
        [view, sessions]
    )

    return (
        <Drawer
            open={!!log}
            onClose={onClose}
            size="3xl"
            title={view?.name ?? 'Session'}
            footer={
                view && (
                    <>
                        <Button
                            variant="ghost"
                            icon="fa-solid fa-trash-can"
                            onClick={() => onDelete(view._id)}
                        >
                            Delete
                        </Button>
                        <Button icon="fa-solid fa-pen" onClick={() => onEdit(view)}>
                            Edit
                        </Button>
                    </>
                )
            }
        >
            {view && <ConditioningLogSummary log={view} session={source} />}
        </Drawer>
    )
}

// ─── Log form drawer ────────────────────────────────────────────────────────────

const RPE_OPTIONS = [
    { label: 'Not recorded', value: '' },
    ...Array.from({ length: 10 }, (_, i) => ({ label: String(i + 1), value: String(i + 1) })),
]

function LogFormDrawer({
    form,
    sessions,
    onClose,
    onAdd,
    onSave,
}: {
    form: Drawered
    sessions: ConditioningSession[]
    onClose: () => void
    onAdd: (fields: ConditioningLogInput) => Promise<void>
    onSave: (id: string, fields: ConditioningLogInput) => Promise<void>
}) {
    const [view, setView] = useState<Drawered>(form)
    useEffect(() => {
        if (form) setView(form)
    }, [form])

    const editing = view?.mode === 'edit' ? view.log : undefined

    const [sessionId, setSessionId] = useState('')
    const [category, setCategory] = useState<ConditioningCategory>('HIIT')
    const [date, setDate] = useState(todayISO())
    const [duration, setDuration] = useState('0')
    const [rpe, setRpe] = useState('')
    const [notes, setNotes] = useState('')
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        if (view?.mode === 'edit') {
            const l = view.log
            setSessionId(l.session ?? '')
            setCategory(l.category)
            setDate(l.date)
            setDuration(String(l.duration))
            setRpe(l.rpe != null ? String(l.rpe) : '')
            setNotes(l.notes ?? '')
        } else {
            setSessionId('')
            setCategory('HIIT')
            setDate(todayISO())
            setDuration('0')
            setRpe('')
            setNotes('')
        }
        setSaving(false)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view])

    // Picking a session in create mode seeds the duration and category from the library.
    function chooseSession(id: string) {
        setSessionId(id)
        const src = sessions.find((s) => s._id === id)
        if (src) {
            setDuration(String(src.duration))
            setCategory(src.category)
        }
    }

    const isEdit = view?.mode === 'edit'
    // In create mode a library session must be picked; edits keep their snapshot.
    const valid = isEdit ? true : sessionId !== ''

    function num(s: string): number {
        const n = Number(s)
        return Number.isFinite(n) && n >= 0 ? n : 0
    }

    async function submit() {
        if (!view || !valid) return
        const rpeNum = rpe === '' ? undefined : Number(rpe)
        const base = {
            date,
            duration: num(duration),
            rpe: rpeNum,
            notes: notes.trim() || undefined,
        }
        setSaving(true)
        try {
            if (view.mode === 'create') {
                await onAdd({ ...base, session: sessionId })
            } else {
                await onSave(view.log._id, { ...base, category })
            }
            onClose()
        } finally {
            setSaving(false)
        }
    }

    const sessionOptions = sessions.map((s) => ({ label: s.name, value: s._id }))

    return (
        <Drawer
            open={!!form}
            onClose={onClose}
            size="2xl"
            title={isEdit ? 'Edit logged session' : 'Log session'}
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={submit} disabled={saving || !valid}>
                        {saving ? 'Saving…' : isEdit ? 'Save' : 'Log session'}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-5">
                {isEdit ? (
                    <>
                        <p className="font-semibold text-neutral-900">{editing?.name}</p>
                        <Select
                            label="Category *"
                            value={category}
                            onChange={(v) => setCategory(v as ConditioningCategory)}
                            options={CONDITIONING_CATEGORIES.map((c) => ({ label: c, value: c }))}
                        />
                    </>
                ) : (
                    <Select
                        label="Session *"
                        placeholder="Choose a session"
                        value={sessionId}
                        onChange={chooseSession}
                        options={sessionOptions}
                    />
                )}

                <div className="flex flex-col gap-1.5">
                    <label className="text-[13px] font-medium text-neutral-700">
                        Date *
                    </label>
                    <DatePicker
                        value={date}
                        maxDate={todayISO()}
                        onChange={(v) => setDate(typeof v === 'string' ? v : todayISO())}
                    />
                </div>

                <div className="flex gap-3">
                    <Input
                        label="Duration (min)"
                        type="number"
                        min={0}
                        step="any"
                        value={duration}
                        onChange={(e) => setDuration(e.target.value)}
                        className="flex-1"
                    />
                    <Select
                        label="Effort (RPE)"
                        value={rpe}
                        onChange={setRpe}
                        options={RPE_OPTIONS}
                        className="flex-1"
                    />
                </div>

                <Textarea
                    label="Notes"
                    rows={3}
                    placeholder="How did it go? Pace, how you felt, anything to remember…"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                />
            </div>
        </Drawer>
    )
}

/**
 * When each of the session's parts was completed (ms), by part index — read
 * from the log's snapshot, keeping only entries whose part still sits at the
 * same place under the same name (the session may have been edited since).
 */
function checkpointTimes(
    session: ConditioningSession,
    checkpoints: Checkpoint[] | undefined
): Record<number, number> | undefined {
    if (!checkpoints?.length) return undefined
    const parts = allInPhases(session)
    const out: Record<number, number> = {}
    checkpoints.forEach((c, i) => {
        if (c.completedAt && parts[i]?.name === c.name) out[i] = Date.parse(c.completedAt)
    })
    return out
}
