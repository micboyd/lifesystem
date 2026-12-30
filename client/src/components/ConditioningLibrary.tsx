import { LevelTag } from './WorkoutLevel'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { MenuEntry } from './DropdownMenu'
import { BarButton, Tag } from './Blok'
import { nextPlanned, sessionStatus, useConditioningWeek } from './conditioning/CondParts'
import Button from './Button'
import Library, { type LibraryCategory } from './Library'
import { bulkDeleteSessions } from '../services/bulkDelete'
import Drawer from './Drawer'
import SessionEditor from './conditioning/SessionEditor'
import ConditioningSessionDetail from './ConditioningSessionDetail'
import PlotRun from './route/PlotRun'
import SessionRoute from './route/SessionRoute'
import ConditioningGroupsDrawer from './ConditioningGroupsDrawer'
import { findGroup, GROUP_HEX, reloadGroups, useConditioningGroups } from '../lib/conditioningGroups'
import ConditioningLogDrawer, { type ConditioningLogTarget } from './ConditioningLogDrawer'
import { listLogs as listConditioningLogs } from '../services/conditioningLogs'
import { todayKey } from '../lib/calendar'
import JsonImportPanel from './JsonImportPanel'
import LibraryBackupDrawer from './LibraryBackupDrawer'
import {
    listSessions,
    createSession,
    updateSession,
    deleteSession,
    importSessions,
    type ConditioningInput,
} from '../services/conditioning'
import { CONDITIONING_CATEGORIES } from '../types'
import type { ConditioningSession } from '../types'

// ─── Import template ──────────────────────────────────────────────────────────

/**
 * The conditioning import format, annotated. JSON with comments — the importer
 * ignores them, so the template pastes straight back in as it is.
 */
const SESSION_TEMPLATE = `[
  // ── THE RULE: phases → sections → reps ───────────────────────────────────
  // Every session is written the same way, whatever the exercise:
  //   • three phases, in order: "warmUp", "main", "coolDown"
  //   • each phase is a list of sections ({ "name", "startMin", "endMin", "reps" })
  //   • each section is a list of "reps" — always, even a single steady block
  //     (that's one rep). The numbers live on the rep, never in prose.
  //
  // A rep — use the fields that apply, leave the rest out:
  //   "do"        what it is: "Run", "Walk", "Bike", "Row", "Calf raises"  (required)
  //   "time"      how long: "90s", "2 min", "1:30"
  //   "distance"  how far: "400 m", "1.5 km"
  //   "count"     how many, for a movement: 15
  //   "speed"     "7.0 km/h"      "pace"     "8:30/km"      "incline"  "1%"
  //   "effort"    how hard: "Easy", "Zone 2", "RPE 7", "200 W"
  //   "note"      anything else: "each side"
  //   "rest"      the recovery after it — a rep of its own ({ "do": "Walk", "time": "2 min" })
  //               or just a time for standing rest ("60s")
  //   "times"     repeat this rep: 6 identical reps are ONE entry with "times": 6
  //
  // Don't: describe reps in "detail", use "steps", "rounds", "roundDetails" or
  // "roundSeconds", or split one interval set into a section per rep.
  // "detail" is only a short coaching cue for the section.
  //
  // Sections need "startMin" and "endMin" — minutes from the start of the
  // session, in order. Your Completed press on each section is timed against
  // them so you see if you're on time. Decimals are fine (1.5 = 1:30).
  {
    "name": "Treadmill Run-Walk Intervals",   // required
    "duration": 36,                            // minutes
    "category": "Endurance",                   // HIIT | Cardio | Endurance | Mobility | Recovery
    "purpose": "Rebuild tolerance to running impact through controlled run-walk intervals.",
    "warmUp": [
      {
        // A list of drills: one rep each.
        "name": "Mobility drills",
        "startMin": 0,
        "endMin": 3,
        "reps": [
          { "do": "Leg swings", "count": 10, "note": "each side" },
          { "do": "Walking lunges", "count": 10 },
          { "do": "Ankle circles", "count": 10, "note": "each way" }
        ]
      },
      {
        // A steady block in two stages: two reps.
        "name": "Walk",
        "startMin": 3,
        "endMin": 7,
        "reps": [
          { "do": "Walk", "time": "2 min", "speed": "4.2 km/h", "incline": "0.5%" },
          { "do": "Walk", "time": "2 min", "speed": "5.2 km/h", "incline": "0.5%" }
        ]
      }
    ],
    "main": [
      {
        // An interval set: one entry, repeated with "times".
        "name": "Run-walk intervals",
        "detail": "Relaxed shoulders, short quick steps.",  // optional cue
        "startMin": 7,
        "endMin": 28,
        "reps": [
          {
            "times": 6,
            "do": "Jog",
            "time": "90s",
            "speed": "7.0 km/h",
            "effort": "Conversational",
            "rest": { "do": "Walk", "time": "2 min", "speed": "5.0 km/h" }
          }
        ]
      }
    ],
    "coolDown": [
      {
        "name": "Walk",
        "startMin": 28,
        "endMin": 33,
        "reps": [
          { "do": "Walk", "time": "2 min", "speed": "5.0 km/h" },
          { "do": "Walk", "time": "3 min", "speed": "4.0 km/h" }
        ]
      },
      {
        "name": "Stretch",
        "startMin": 33,
        "endMin": 36,
        "reps": [
          { "do": "Calf stretch", "time": "30s", "note": "each side" },
          { "do": "Hamstring stretch", "time": "30s", "note": "each side" },
          { "do": "Quad stretch", "time": "30s", "note": "each side" }
        ]
      }
    ],
    "howToUse": "Leave at least one non-running day before the next run.",
    "helpers": ["Cones at 0, 5 and 10 m"],
    // Optional: put it straight on the planner — a date, or a date and slot.
    "plan": [{ "date": "2026-08-11", "part": "evening" }, "2026-08-14"]
  }
]
`

// ─── Library ────────────────────────────────────────────────────────────────────

/** Drawer state: viewing a session, adding a new one, or editing an existing one. */
type Drawered =
    | { mode: 'view'; session: ConditioningSession }
    | { mode: 'create' }
    | { mode: 'edit'; session: ConditioningSession }
    | null

/** Library → Conditioning: every session, to open, log, edit or add to. */
export default function ConditioningLibrary({ header }: { header: (items: MenuEntry[]) => ReactNode }) {
    const [loading, setLoading] = useState(true)
    const [sessions, setSessions] = useState<ConditioningSession[]>([])
    const [drawer, setDrawer] = useState<Drawered>(null)
    // The form for the drawer that asked for it, kept while it slides shut. A new
    // key each time it opens, so it never starts from an abandoned edit.
    const [editor, setEditor] = useState<{ key: number; session?: ConditioningSession } | null>(null)
    function openEditor(session?: ConditioningSession) {
        setEditor((e) => ({ key: (e?.key ?? 0) + 1, session }))
        setDrawer(session ? { mode: 'edit', session } : { mode: 'create' })
    }
    const [importing, setImporting] = useState(false)
    const [backupOpen, setBackupOpen] = useState(false)
    const [groupsOpen, setGroupsOpen] = useState(false)
    const [plotting, setPlotting] = useState(false)
    const groups = useConditioningGroups()
    const week = useConditioningWeek()
    const next = nextPlanned(week.planned, week.logs)

    useEffect(() => {
        listSessions()
            .then(setSessions)
            .finally(() => setLoading(false))
    }, [])

    // Sessions by their category (the user's groups) when there are any, else by type.
    const categories = useMemo((): LibraryCategory<ConditioningSession>[] => {
        if (groups.length)
            return [
                ...groups.map((g) => ({ value: g._id, label: g.name, color: GROUP_HEX[g.color], match: (x: ConditioningSession) => x.group === g._id })),
                { value: 'none', label: 'Other', match: (x: ConditioningSession) => !findGroup(groups, x.group) },
            ]
        return CONDITIONING_CATEGORIES.map((c) => ({ value: c, label: c, match: (x: ConditioningSession) => x.category === c }))
    }, [groups])
    const colorOf = (x: ConditioningSession) => {
        const g = findGroup(groups, x.group)
        return g ? GROUP_HEX[g.color] : '#8C9BB5'
    }

    async function reload() {
        setSessions(await listSessions())
    }

    // Log a session today. If it's already been logged today, pick that log back
    // up rather than adding a second one — the same rule the planner ticks by.
    const [logTarget, setLogTarget] = useState<ConditioningLogTarget | null>(null)
    async function startSession(session: ConditioningSession) {
        const date = todayKey()
        const existing = await listConditioningLogs()
            .then((logs) => logs.find((l) => l.session === session._id && l.date === date))
            .catch(() => undefined)
        setDrawer(null)
        setLogTarget({
            session,
            date,
            tapsKey: `session:${session._id}:${date}`,
            stepsKey: `session:${session._id}:${date}`,
            existingLogId: existing?._id ?? null,
            notes: existing?.notes,
            rpe: existing?.rpe,
        })
    }

    // Saving lands on the session itself, so you see what you made.
    async function handleAdd(fields: ConditioningInput) {
        const session = await createSession(fields)
        setSessions((prev) => [...prev, session])
        setDrawer({ mode: 'view', session })
    }

    async function handleSave(id: string, fields: ConditioningInput) {
        const updated = await updateSession(id, fields)
        setSessions((prev) => prev.map((s) => (s._id === id ? updated : s)))
        setDrawer({ mode: 'view', session: updated })
    }

    async function handleDelete(id: string) {
        setSessions((prev) => prev.filter((s) => s._id !== id))
        setDrawer((d) => (d && 'session' in d && d.session._id === id ? null : d))
        await deleteSession(id)
    }

    async function handleBulkDelete(ids: string[]) {
        await bulkDeleteSessions(ids)
        const gone = new Set(ids)
        setSessions((prev) => prev.filter((x) => !gone.has(x._id)))
    }

    if (importing) {
        return (
            <JsonImportPanel
                heading="Import sessions"
                description="Copy the template, fill it in with your own conditioning sessions, then paste the JSON below to add them all to your library at once."
                template={SESSION_TEMPLATE}
                itemNoun="session"
                onBack={() => setImporting(false)}
                doImport={importSessions}
                resource="conditioning"
                existingItems={sessions}
                onLibraryChanged={reload}
                onImported={async () => {
                    await reload()
                    setImporting(false)
                }}
                notes={
                    <>
                        <p>
                            <span className="font-semibold text-neutral-700">name</span> is the only
                            required field. Everything else is optional and defaults sensibly.
                        </p>
                        <p>
                            <span className="font-semibold text-neutral-700">category</span> must be
                            one of: {CONDITIONING_CATEGORIES.join(', ')}.
                        </p>
                        <p>
                            <span className="font-semibold text-neutral-700">plan</span> is optional
                            — add it to also drop the session onto your weekly planner. Use a date
                            string{' '}
                            <span className="font-semibold text-neutral-700">"2026-08-11"</span>{' '}
                            (lands in the morning), a{' '}
                            <span className="font-semibold text-neutral-700">
                                {'{ date, part }'}
                            </span>{' '}
                            object (part is morning, afternoon or evening), or an array of either to
                            schedule it on several days. Leave it out to just add to the library.
                        </p>
                        <p>
                            <span className="font-semibold text-neutral-700">
                                One structure, always: phases → sections → reps.
                            </span>{' '}
                            Every session has{' '}
                            <span className="font-semibold text-neutral-700">warmUp</span>,{' '}
                            <span className="font-semibold text-neutral-700">main</span> and{' '}
                            <span className="font-semibold text-neutral-700">coolDown</span>. Each
                            is a list of sections with a{' '}
                            <span className="font-semibold text-neutral-700">name</span>, a slot (
                            <span className="font-semibold text-neutral-700">startMin</span> /{' '}
                            <span className="font-semibold text-neutral-700">endMin</span>) and a{' '}
                            <span className="font-semibold text-neutral-700">reps</span> list — even
                            a steady block is one rep.
                        </p>
                        <p>
                            A rep says what you do in fields, not prose:{' '}
                            <span className="font-semibold text-neutral-700">do</span>,{' '}
                            <span className="font-semibold text-neutral-700">time</span>,{' '}
                            <span className="font-semibold text-neutral-700">distance</span>,{' '}
                            <span className="font-semibold text-neutral-700">count</span>,{' '}
                            <span className="font-semibold text-neutral-700">speed</span>,{' '}
                            <span className="font-semibold text-neutral-700">pace</span>,{' '}
                            <span className="font-semibold text-neutral-700">incline</span>,{' '}
                            <span className="font-semibold text-neutral-700">effort</span>,{' '}
                            <span className="font-semibold text-neutral-700">note</span>, plus a{' '}
                            <span className="font-semibold text-neutral-700">rest</span> after it.{' '}
                            <span className="font-semibold text-neutral-700">times</span> repeats a
                            rep, so six identical intervals are one entry.
                        </p>
                        <p>
                            Older files using <span className="font-semibold text-neutral-700">rounds</span>,{' '}
                            <span className="font-semibold text-neutral-700">roundDetails</span> or{' '}
                            <span className="font-semibold text-neutral-700">steps</span> still
                            import — they&apos;re turned into reps — but new files should use{' '}
                            <span className="font-semibold text-neutral-700">reps</span> only.
                        </p>
                    </>
                }
            />
        )
    }

    return (
        <>
            {header([
                { label: 'Edit categories…', icon: 'fa-solid fa-tags', onClick: () => setGroupsOpen(true) },
                { label: 'Import sessions…', icon: 'fa-solid fa-file-import', onClick: () => setImporting(true) },
                { label: 'Back up or restore…', icon: 'fa-solid fa-box-archive', onClick: () => setBackupOpen(true) },
            ])}
            <LibraryBackupDrawer
                open={backupOpen}
                onClose={() => setBackupOpen(false)}
                defaultScope="conditioning"
                onImported={() => Promise.all([reload(), reloadGroups()]).then(() => undefined)}
            />

            <Library
                id="sessions"
                action={
                    <div className="flex w-full gap-2 sm:w-auto">
                        <BarButton onClick={() => setPlotting(true)} className="flex-1 sm:flex-none">
                            Plot a run
                        </BarButton>
                        <BarButton
                            solid
                            onClick={() => openEditor()}
                            className="flex-1 sm:flex-none"
                        >
                            New session
                        </BarButton>
                    </div>
                }
                noun="session"
                items={sessions}
                loading={loading}
                searchText={(x) => `${x.name} ${x.purpose ?? ''} ${x.category}`}
                categories={categories}
                color={colorOf}
                meta={(x) => x.purpose?.trim()}
                tag={(x) => (next?.session?._id === x._id ? <Tag tone="done">Next</Tag> : null)}
                columns={[
                    { head: 'Length', width: '90px', align: 'right', phone: true, render: (x) => `${x.duration} min` },
                    { head: 'Type', width: '110px', render: (x) => x.category },
                    { head: 'Level', width: '100px', render: (x) => <LevelTag level={x.level} /> },
                    { head: 'When', width: 'minmax(0,1fr)', render: (x) => sessionStatus(x, week.planned, week.logs, next) },
                ]}
                onOpen={(x) => setDrawer({ mode: 'view', session: x })}
                onDelete={handleBulkDelete}
                deleteNote="Logged sessions keep their names and numbers."
                empty={{
                    title: 'No sessions yet',
                    body: 'Add your first conditioning session to start building a library.',
                    actions: (
                        <>
                            <BarButton solid onClick={() => openEditor()}>
                                New session
                            </BarButton>
                            <BarButton onClick={() => setPlotting(true)}>Plot a run</BarButton>
                        </>
                    ),
                }}
            />

            <SessionViewDrawer
                session={drawer?.mode === 'view' ? drawer.session : null}
                onClose={() => setDrawer(null)}
                onEdit={openEditor}
                onDelete={handleDelete}
                onStart={startSession}
            />

            <ConditioningLogDrawer target={logTarget} onClose={() => setLogTarget(null)} />

            <ConditioningGroupsDrawer open={groupsOpen} onClose={() => setGroupsOpen(false)} />

            {plotting && (
                <PlotRun
                    onClose={() => setPlotting(false)}
                    onSaved={(session) => {
                        setSessions((prev) => [...prev, session])
                        setPlotting(false)
                        setDrawer({ mode: 'view', session })
                    }}
                />
            )}

            {editor && (
                <SessionEditor
                    key={editor.key}
                    open={drawer?.mode === 'create' || drawer?.mode === 'edit'}
                    session={editor.session}
                    library={sessions}
                    onClose={() => setDrawer(editor.session ? { mode: 'view', session: editor.session } : null)}
                    onSave={(fields) => (editor.session ? handleSave(editor.session._id, fields) : handleAdd(fields))}
                />
            )}
        </>
    )
}

// ─── View drawer ────────────────────────────────────────────────────────────────

function SessionViewDrawer({
    session,
    onClose,
    onEdit,
    onDelete,
    onStart,
}: {
    session: ConditioningSession | null
    onClose: () => void
    onEdit: (session: ConditioningSession) => void
    onDelete: (id: string) => void
    /** Open the session logger on this session, dated today. */
    onStart: (session: ConditioningSession) => Promise<void>
}) {
    // Retain the last session while the drawer animates closed.
    const [view, setView] = useState<ConditioningSession | null>(session)
    useEffect(() => {
        if (session) setView(session)
    }, [session])
    const [starting, setStarting] = useState(false)

    const s = view
    return (
        <Drawer
            open={!!session}
            onClose={onClose}
            size="3xl"
            title={s?.name ?? 'Session'}
            footer={
                s && (
                    <div className="flex w-full items-center gap-2">
                        <Button
                            variant="ghost"
                            icon="fa-solid fa-trash-can"
                            onClick={() => onDelete(s._id)}
                            aria-label="Delete"
                            className="mr-auto"
                        >
                            <span className="hidden sm:inline">Delete</span>
                        </Button>
                        <Button variant="secondary" icon="fa-solid fa-pen" onClick={() => onEdit(s)}>
                            Edit
                        </Button>
                        <Button
                            icon="fa-solid fa-play"
                            disabled={starting}
                            onClick={async () => {
                                setStarting(true)
                                try {
                                    await onStart(s)
                                } finally {
                                    setStarting(false)
                                }
                            }}
                        >
                            Start session
                        </Button>
                    </div>
                )
            }
        >
            {s && (
                <div className="flex flex-col gap-8">
                    <SessionRoute key={s._id} sessionId={s._id} active={!!session} />
                    <ConditioningSessionDetail session={s} overview />
                </div>
            )}
        </Drawer>
    )
}
