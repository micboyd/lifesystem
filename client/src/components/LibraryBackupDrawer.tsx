import { useMemo, useRef, useState } from 'react'
import Drawer from './Drawer'
import Button from './Button'
import Checkbox from './Checkbox'
import ConfirmModal from './ConfirmModal'
import Spinner from './Spinner'
import { BarButton, CAPS, Segmented, Tag } from './Blok'
import { useToast } from '../context/ToastContext'
import { parseJsonc } from '../lib/jsonc'
import { todayKey } from '../lib/calendar'
import {
    actionFor,
    exportLibrary,
    previewLibraryImport,
    runLibraryImport,
    type ImportMode,
    type ImportOutcome,
    type ImportPreview,
    type LibraryKind,
    type LibraryScope,
    type PreviewRow,
} from '../services/fitnessLibrary'

const KIND_LABELS: Record<LibraryKind, string> = {
    exercises: 'Exercises',
    workouts: 'Workouts',
    categories: 'Categories',
    sessions: 'Conditioning sessions',
}
const KINDS_FOR: Record<LibraryScope, LibraryKind[]> = {
    strength: ['exercises', 'workouts'],
    conditioning: ['categories', 'sessions'],
    both: ['exercises', 'workouts', 'categories', 'sessions'],
}

const MODES: { value: ImportMode; label: string; hint: string }[] = [
    {
        value: 'add',
        label: 'New only',
        hint: 'Adds what isn’t in your library yet. Nothing you already have is changed.',
    },
    {
        value: 'merge',
        label: 'Add & update',
        hint: 'Adds new items and updates ones with the same name. Nothing is removed.',
    },
    {
        value: 'replace',
        label: 'Replace all',
        hint: 'The file becomes your library: adds, updates, and removes what isn’t in the file (and duplicate names).',
    },
]

const ACTIONS = [
    { action: 'add', label: 'Add' },
    { action: 'update', label: 'Update' },
    { action: 'remove', label: 'Remove' },
] as const

function errorMessage(err: unknown, fallback: string): string {
    const resp = (err as { response?: { data?: { message?: unknown } } })?.response
    return typeof resp?.data?.message === 'string' ? resp.data.message : fallback
}

function countOf(n: number, one: string) {
    return `${n} ${n === 1 ? one : `${one}s`}`
}

/**
 * Back up the training library to one JSON file and bring a file back in —
 * strength, conditioning or both. The import previews every item it would add,
 * update or remove, and each one can be left out. Logs are never touched.
 */
export default function LibraryBackupDrawer({
    open,
    onClose,
    defaultScope,
    onImported,
}: {
    open: boolean
    onClose: () => void
    defaultScope: LibraryScope
    /** The library changed: reload what's on screen. */
    onImported: () => void | Promise<void>
}) {
    const toast = useToast()
    const [scope, setScope] = useState<LibraryScope>(defaultScope)
    const [exporting, setExporting] = useState(false)
    const fileInput = useRef<HTMLInputElement>(null)
    const [fileName, setFileName] = useState('')
    const [file, setFile] = useState<unknown>(null)
    const [mode, setMode] = useState<ImportMode>('merge')
    const [preview, setPreview] = useState<ImportPreview | null>(null)
    const [previewing, setPreviewing] = useState(false)
    const [error, setError] = useState('')
    /** Rows left out, as "kind:ref". */
    const [excluded, setExcluded] = useState<ReadonlySet<string>>(() => new Set())
    const [confirming, setConfirming] = useState(false)
    const [applying, setApplying] = useState(false)
    const [outcome, setOutcome] = useState<ImportOutcome | null>(null)

    /** Read the file against the library: what it would add, update and remove. */
    const previewRun = useRef(0)
    async function runPreview(f: unknown, sc: LibraryScope) {
        const run = ++previewRun.current
        setPreviewing(true)
        setPreview(null)
        setError('')
        setExcluded(new Set())
        try {
            const p = await previewLibraryImport(f, sc)
            if (run === previewRun.current) setPreview(p)
        } catch (err) {
            if (run === previewRun.current)
                setError(errorMessage(err, 'Couldn’t read that file against your library.'))
        } finally {
            if (run === previewRun.current) setPreviewing(false)
        }
    }

    function changeScope(sc: LibraryScope) {
        setScope(sc)
        setOutcome(null)
        if (file) void runPreview(file, sc)
    }

    function reset() {
        previewRun.current++
        setPreviewing(false)
        setFile(null)
        setFileName('')
        setPreview(null)
        setError('')
        setExcluded(new Set())
        if (fileInput.current) fileInput.current.value = ''
    }

    function close() {
        reset()
        setOutcome(null)
        onClose()
    }

    async function download() {
        setExporting(true)
        try {
            const data = await exportLibrary(scope)
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = `fitness-library-${scope}-${todayKey()}.json`
            document.body.appendChild(a)
            a.click()
            a.remove()
            URL.revokeObjectURL(url)
        } catch {
            toast.show('Couldn’t export the library — try again.')
        } finally {
            setExporting(false)
        }
    }

    async function pickFile(f: File | undefined) {
        if (!f) return
        setOutcome(null)
        setPreview(null)
        setFileName(f.name)
        let parsed: unknown
        try {
            parsed = parseJsonc(await f.text())
        } catch {
            setFile(null)
            setError('That file isn’t valid JSON.')
            return
        }
        setFile(parsed)
        await runPreview(parsed, scope)
    }

    const kinds = KINDS_FOR[scope]

    /** Each kind's rows, sorted into what they'd do under the chosen mode. */
    const grouped = useMemo(() => {
        if (!preview) return []
        return kinds
            .filter((k) => preview.provided[k] || preview.rows[k].length > 0)
            .map((kind) => {
                const byAction = { add: [], update: [], remove: [], keep: [] } as Record<
                    ReturnType<typeof actionFor>,
                    PreviewRow[]
                >
                for (const r of preview.rows[kind]) byAction[actionFor(r.status, mode)].push(r)
                return { kind, byAction }
            })
    }, [preview, kinds, mode])

    const isOn = (kind: LibraryKind, r: PreviewRow) => !!r.locked || !excluded.has(`${kind}:${r.ref}`)
    const totals = useMemo(() => {
        const t = { add: 0, update: 0, remove: 0 }
        for (const { kind, byAction } of grouped)
            for (const a of ['add', 'update', 'remove'] as const)
                t[a] += byAction[a].filter((r) => isOn(kind, r)).length
        return t
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [grouped, excluded])
    const nothingToDo = totals.add + totals.update + totals.remove === 0

    function toggle(kind: LibraryKind, refs: string[], on: boolean) {
        setExcluded((s) => {
            const next = new Set(s)
            for (const ref of refs) {
                if (on) next.delete(`${kind}:${ref}`)
                else next.add(`${kind}:${ref}`)
            }
            return next
        })
    }

    async function apply() {
        if (!file || !preview) return
        setConfirming(false)
        setApplying(true)
        const exclude: Partial<Record<LibraryKind, string[]>> = {}
        for (const key of excluded) {
            const [kind, ref] = key.split(':') as [LibraryKind, string]
            ;(exclude[kind] ??= []).push(ref)
        }
        try {
            const result = await runLibraryImport({ file, scope, mode, exclude, today: todayKey() })
            setOutcome(result)
            reset()
            await onImported()
            toast.show('Library imported.', 'success')
        } catch (err) {
            setError(errorMessage(err, 'The import didn’t go through. Nothing was changed.'))
        } finally {
            setApplying(false)
        }
    }

    return (
        <Drawer
            open={open}
            onClose={close}
            size="2xl"
            title="Library backup"
            footer={
                preview ? (
                    <>
                        <Button variant="ghost" onClick={reset} disabled={applying}>
                            Cancel
                        </Button>
                        <Button
                            onClick={() => (totals.remove ? setConfirming(true) : void apply())}
                            disabled={applying || previewing || nothingToDo}
                        >
                            {applying
                                ? 'Importing…'
                                : nothingToDo
                                  ? 'Nothing to change'
                                  : `Apply: ${[
                                        totals.add && `${totals.add} new`,
                                        totals.update && `${totals.update} updated`,
                                        totals.remove && `${totals.remove} removed`,
                                    ]
                                        .filter(Boolean)
                                        .join(', ')}`}
                        </Button>
                    </>
                ) : undefined
            }
        >
            <div className="flex flex-col gap-8">
                <Segmented
                    label="Library"
                    value={scope}
                    onChange={changeScope}
                    options={[
                        { value: 'strength', label: 'Strength' },
                        { value: 'conditioning', label: 'Conditioning' },
                        { value: 'both', label: 'Both' },
                    ]}
                />

                <section>
                    <h3 className={`${CAPS} text-neutral-600`}>Export</h3>
                    <p className="mt-2 text-sm text-neutral-700">
                        {scope === 'strength'
                            ? 'Every exercise and workout'
                            : scope === 'conditioning'
                              ? 'Every conditioning session and category'
                              : 'Every exercise, workout, conditioning session and category'}{' '}
                        as one JSON file. Logs and the planner aren’t included.
                    </p>
                    <div className="mt-3">
                        <BarButton solid onClick={() => void download()} disabled={exporting}>
                            <i className="fa-solid fa-download text-[11px]" aria-hidden="true" />
                            {exporting ? 'Exporting…' : 'Download JSON'}
                        </BarButton>
                    </div>
                </section>

                <section>
                    <h3 className={`${CAPS} text-neutral-600`}>Import</h3>
                    <p className="mt-2 text-sm text-neutral-700">
                        Items are matched by name. Completed workouts and sessions in your logs are
                        never changed, even if their library item is removed.
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-3">
                        <input
                            ref={fileInput}
                            type="file"
                            accept=".json,application/json"
                            className="hidden"
                            onChange={(e) => void pickFile(e.target.files?.[0])}
                        />
                        <BarButton line onClick={() => fileInput.current?.click()}>
                            <i className="fa-solid fa-file-import text-[11px]" aria-hidden="true" />
                            Choose file
                        </BarButton>
                        {fileName && (
                            <span className="min-w-0 truncate text-sm text-neutral-700">{fileName}</span>
                        )}
                    </div>

                    <div className="mt-5">
                        <Segmented
                            label="Import mode"
                            value={mode}
                            onChange={setMode}
                            options={MODES.map((m) => ({ value: m.value, label: m.label }))}
                        />
                        <p className="mt-2 text-[13px] text-neutral-600">
                            {MODES.find((m) => m.value === mode)!.hint}
                        </p>
                    </div>

                    {error && (
                        <p className="mt-4 bg-[#f2e4e6] px-4 py-3 text-sm text-[#8e3b46]" role="alert">
                            {error}
                        </p>
                    )}

                    {outcome && <OutcomeView outcome={outcome} kinds={kinds} />}

                    {previewing && (
                        <div className="grid place-items-center py-10">
                            <Spinner />
                        </div>
                    )}

                    {preview && !previewing && (
                        <div className="mt-6 flex flex-col gap-6">
                            {preview.warnings.length > 0 && (
                                <ul className="bg-[#f4e9da] px-4 py-3 text-sm text-[#7a4e14]">
                                    {preview.warnings.map((w) => (
                                        <li key={w}>{w}</li>
                                    ))}
                                </ul>
                            )}
                            {grouped.map(({ kind, byAction }) => (
                                <div key={kind}>
                                    <h4 className="font-medium">{KIND_LABELS[kind]}</h4>
                                    {!preview.provided[kind] && (
                                        <p className="mt-1 text-[13px] text-neutral-600">
                                            Not in the file — only what its workouts use is added.
                                        </p>
                                    )}
                                    {ACTIONS.map(({ action, label }) => {
                                        const rows = byAction[action]
                                        if (!rows.length) return null
                                        const free = rows.filter((r) => !r.locked)
                                        const allOn = free.every((r) => isOn(kind, r))
                                        return (
                                            <div key={action} className="mt-3">
                                                <div className="flex items-center justify-between gap-3 pb-1">
                                                    <span className={`${CAPS} text-neutral-600`}>
                                                        {label} · {rows.filter((r) => isOn(kind, r)).length}/
                                                        {rows.length}
                                                    </span>
                                                    {free.length > 1 && (
                                                        <button
                                                            type="button"
                                                            className={`${CAPS} h-8 text-neutral-600 hover:text-neutral-900`}
                                                            onClick={() =>
                                                                toggle(kind, free.map((r) => r.ref), !allOn)
                                                            }
                                                        >
                                                            {allOn ? 'Untick all' : 'Tick all'}
                                                        </button>
                                                    )}
                                                </div>
                                                <ul className="flex flex-col gap-1">
                                                    {rows.map((r) => (
                                                        <li
                                                            key={r.ref}
                                                            className="flex min-h-11 items-center justify-between gap-3 bg-[#f4f4f4] px-3"
                                                        >
                                                            <Checkbox
                                                                checked={isOn(kind, r)}
                                                                disabled={!!r.locked}
                                                                onChange={(on) => toggle(kind, [r.ref], on)}
                                                                label={r.name}
                                                                className="min-w-0"
                                                            />
                                                            <span className="shrink-0">
                                                                {r.locked ? (
                                                                    <span className="text-[12px] text-neutral-600">
                                                                        {r.locked}
                                                                    </span>
                                                                ) : r.status === 'duplicate' ? (
                                                                    <Tag tone="warn">Duplicate</Tag>
                                                                ) : null}
                                                            </span>
                                                        </li>
                                                    ))}
                                                </ul>
                                            </div>
                                        )
                                    })}
                                    {byAction.keep.length > 0 && (
                                        <p className="mt-3 text-[13px] text-neutral-600">
                                            {countOf(byAction.keep.length, 'item')} left as{' '}
                                            {byAction.keep.length === 1 ? 'it is' : 'they are'}
                                            {byAction.keep.some((r) => r.status === 'changed') &&
                                                ` (${byAction.keep.filter((r) => r.status === 'changed').length} differ from the file)`}
                                            .
                                        </p>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </section>
            </div>

            <ConfirmModal
                open={confirming}
                title={`Remove ${countOf(totals.remove, 'item')}?`}
                message={
                    <p className="text-sm text-neutral-700">
                        They come out of the library, along with any of their sessions planned after
                        today. Your logs keep every completed workout and session. This can’t be undone
                        — download a backup first if you might want them back.
                    </p>
                }
                confirmLabel="Import and remove"
                danger
                onConfirm={() => void apply()}
                onClose={() => setConfirming(false)}
            />
        </Drawer>
    )
}

function OutcomeView({ outcome, kinds }: { outcome: ImportOutcome; kinds: LibraryKind[] }) {
    const lines = kinds
        .map((k) => {
            const t = outcome.tally[k]
            const parts = [
                t.added && `${t.added} added`,
                t.updated && `${t.updated} updated`,
                t.removed && `${t.removed} removed`,
            ].filter(Boolean)
            return parts.length ? `${KIND_LABELS[k]}: ${parts.join(', ')}` : null
        })
        .filter(Boolean)
    return (
        <div className="mt-4 bg-[#e3ebe6] px-4 py-3 text-sm text-[#2f5a44]" role="status">
            <p className="font-medium">Imported.</p>
            {lines.length ? (
                <ul className="mt-1">
                    {lines.map((l) => (
                        <li key={l}>{l}</li>
                    ))}
                </ul>
            ) : (
                <p className="mt-1">Nothing needed changing.</p>
            )}
            {outcome.warnings.map((w) => (
                <p key={w} className="mt-1 text-[#7a4e14]">
                    {w}
                </p>
            ))}
        </div>
    )
}
