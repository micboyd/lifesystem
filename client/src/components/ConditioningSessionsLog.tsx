import { useEffect, useMemo, useRef, useState } from 'react'
import Button from './Button'
import Input from './Input'
import Textarea from './Textarea'
import Select from './Select'
import Drawer from './Drawer'
import DatePicker from './DatePicker'
import Checkbox from './Checkbox'
import { useConditioningGroups } from '../lib/conditioningGroups'
import { isRecoveryLog } from '../lib/conditioningRecords'
import Library, { type LibraryCategory } from './Library'
import { BarButton } from './Blok'
import { ConditioningFigures, usePlannedConditioning } from './conditioning/CondParts'
import { bulkDeleteConditioningLogs } from '../services/bulkDelete'
import { ConditioningLogSummary } from './conditioning/ConditioningLogSummary'
import ConditioningLogDrawer, { type ConditioningLogTarget } from './ConditioningLogDrawer'
import { GarminLogRun } from './garmin/GarminRunPanel'
import PlannedDetailDrawer from './planner/PlannedDetailDrawer'
import { clearEntryProgress, planItemName, stepTicksKey } from './planner/entryParts'
import { useToast } from '../context/ToastContext'
import { rememberLocation } from '../lib/fitnessLocations'
import { listPlanEntries, updatePlanEntry } from '../services/fitnessPlan'
import { todayKey } from '../lib/calendar'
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
    Exercise,
    FitnessPlanEntry,
} from '../types'

// ─── Helpers ────────────────────────────────────────────────────────────────────

function todayISO(): string {
    return todayKey()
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
    /** A log whose session is on the plan: the planner's own drawer. */
    | { mode: 'planned'; log: ConditioningLog; entry: FitnessPlanEntry }
    | null

/** Only a strength workout needs the exercise names. */
const NO_EXERCISES = new Map<string, Exercise>()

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
    const [sessionTarget, setSessionTarget] = useState<ConditioningLogTarget | null>(null)
    const toast = useToast()
    /** The row last tapped, so a slower answer for an earlier one is dropped. */
    const opening = useRef<string | null>(null)
    const week = usePlannedConditioning()
    const groups = useConditioningGroups()
    // Recovery is kept off the list until it's asked for. The figures above still count it.
    const [showRecovery, setShowRecovery] = useState(false)
    const isRecovery = useMemo(() => {
        const sessionById = new Map(sessions.map((s) => [s._id, s]))
        const groupById = new Map(groups.map((g) => [g._id, g]))
        return (l: ConditioningLog) => isRecoveryLog(l, sessionById, groupById)
    }, [sessions, groups])
    const recoveryIds = useMemo(() => new Set(logs.filter(isRecovery).map((l) => l._id)), [logs, isRecovery])
    const listed = useMemo(
        () => (showRecovery ? logs : logs.filter((l) => !recoveryIds.has(l._id))),
        [logs, recoveryIds, showRecovery]
    )
    useEffect(() => {
        Promise.all([listLogs(), listSessions()])
            .then(([lg, ss]) => {
                setLogs(lg)
                setSessions(ss)
            })
            .finally(() => setLoading(false))
    }, [])

    function reload() {
        listLogs().then(setLogs).catch(() => {})
    }

    /**
     * Open a log as the planner would: with the planned session it completed,
     * matched by session and day like the planner's own ticks. One that isn't
     * on the plan opens on its own.
     */
    async function open(log: ConditioningLog) {
        opening.current = log._id
        const entries = log.session ? await listPlanEntries(log.date, log.date).catch(() => []) : []
        if (opening.current !== log._id) return
        opening.current = null
        const mine = entries.filter((e) => e.kind === 'conditioning' && e.session?._id === log.session)
        const entry = mine.find((e) => !e.skipped) ?? mine[0]
        setDrawer(entry ? { mode: 'planned', log, entry } : { mode: 'view', log })
    }

    /** Any other drawer opening calls off a row still being looked up. */
    function show(next: Drawered) {
        opening.current = null
        setDrawer(next)
    }

    async function handleUnlog(entry: FitnessPlanEntry, logId: string) {
        try {
            await deleteLog(logId)
        } catch {
            toast.show('Could not undo that — please try again.', 'danger')
            throw new Error('unlog failed')
        }
        clearEntryProgress(entry)
        setLogs((prev) => prev.filter((l) => l._id !== logId))
        show(null)
        toast.show(`“${planItemName(entry) ?? 'Session'}” is no longer marked done.`, 'success')
    }

    async function handleLocation(entry: FitnessPlanEntry, location: string, upcoming = false) {
        const place = (at: FitnessPlanEntry['location']) =>
            setDrawer((d) => (d?.mode === 'planned' && d.entry._id === entry._id ? { ...d, entry: { ...d.entry, location: at } } : d))
        place(location)
        try {
            await updatePlanEntry(entry._id, { location, ...(upcoming ? { locationUpcoming: true } : {}) })
            rememberLocation(location)
            if (upcoming) toast.show(`Every later “${planItemName(entry) ?? 'session'}” is there too.`, 'success')
        } catch {
            place(entry.location)
            toast.show('Could not save that location — please try again.', 'danger')
        }
    }

    const planned = drawer?.mode === 'planned' ? drawer : null

    async function handleAdd(fields: ConditioningLogInput) {
        const log = await createLog(fields)
        setLogs((prev) => sortLogs([log, ...prev]))
        // Don't let the one just logged vanish into the hidden ones.
        if (isRecovery(log)) setShowRecovery(true)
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

    const hasHistory = logs.length > 0

    return (
        <>
            {hasHistory && <ConditioningFigures logs={logs} planned={week.planned} monday={week.monday} />}

            <div className={hasHistory ? 'mt-10' : ''}>
                {recoveryIds.size > 0 && (
                    <Checkbox
                        className="mb-3 min-h-11"
                        label={`Show recovery sessions (${recoveryIds.size})`}
                        checked={showRecovery}
                        onChange={setShowRecovery}
                    />
                )}
                <Library
                    id="conditioningLogs"
                    action={
                        <BarButton solid onClick={() => show({ mode: 'create' })} disabled={!loading && sessions.length === 0}>
                            Log session
                        </BarButton>
                    }
                    noun="logged session"
                    items={listed}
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
                    onOpen={(log) => void open(log)}
                    onDelete={handleBulkDelete}
                    deleteNote="Any Garmin runs linked to them are let go, not deleted. This can’t be undone."
                    empty={
                        hasHistory
                            ? { title: 'Only recovery sessions so far', body: 'Tick “Show recovery sessions” to see them.' }
                            : sessions.length === 0
                            ? { title: 'No sessions to log', body: 'Add a session to your Session library first, then record it here once completed.' }
                            : {
                                  title: 'No sessions logged yet',
                                  body: 'Completed a conditioning session? Record it to build your history.',
                                  actions: (
                                      <BarButton solid onClick={() => show({ mode: 'create' })}>
                                          Log session
                                      </BarButton>
                                  ),
                              }
                    }
                />
            </div>

            <PlannedDetailDrawer
                entry={planned?.entry ?? null}
                exercisesById={NO_EXERCISES}
                done
                doneLogId={planned?.log._id ?? null}
                onClose={() => show(null)}
                onUnlog={(entry) => (planned ? handleUnlog(entry, planned.log._id) : Promise.resolve())}
                onLocation={handleLocation}
                onRunLinked={reload}
                extraItems={
                    planned
                        ? [
                              {
                                  label: 'Edit details',
                                  icon: 'fa-solid fa-pen',
                                  onClick: () => {
                                      // As it stands now: a linked run may have changed it since it opened.
                                      const log = logs.find((l) => l._id === planned.log._id) ?? planned.log
                                      show({ mode: 'edit', log })
                                  },
                              },
                          ]
                        : []
                }
                onStartSession={(entry, logId, notes, rpe) => {
                    if (!entry.session) return
                    show(null)
                    setSessionTarget({
                        session: entry.session,
                        date: entry.date,
                        tapsKey: entry._id,
                        stepsKey: stepTicksKey(entry)!,
                        existingLogId: logId,
                        notes,
                        rpe,
                        entryId: entry._id,
                    })
                }}
            />

            <ConditioningLogDrawer
                target={sessionTarget}
                onClose={() => {
                    setSessionTarget(null)
                    reload()
                }}
            />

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
                form={drawer?.mode === 'create' || drawer?.mode === 'edit' ? drawer : null}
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

// ─── Log view drawer ────────────────────────────────────────────────────────────

/**
 * Read-only recap of a logged session that isn't on the plan: what was actually recorded (date,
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
            {view && (
                <div className="flex flex-col gap-6">
                    <ConditioningLogSummary log={view} session={source} />
                    <GarminLogRun logId={view._id} sessionId={source?._id} />
                </div>
            )}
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
        const rpeNum = rpe === '' ? null : Number(rpe)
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
