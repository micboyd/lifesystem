import { BarButton, PageHero } from '../components/Blok'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import Container from '../components/Container'
import Button from '../components/Button'
import Input from '../components/Input'
import Textarea from '../components/Textarea'
import Select from '../components/Select'
import Drawer from '../components/Drawer'
import ConfirmModal from '../components/ConfirmModal'
import Library, { type LibraryCategory } from '../components/Library'
import { bulkDeleteNotes } from '../services/bulkDelete'
import { useToast } from '../context/ToastContext'
import { useInvalidate, useDataVersion } from '../context/DataSyncContext'
import {
    listNotes,
    createNote,
    updateNote,
    deleteNote,
    lockNote,
    revealNote,
    unlockNote,
    resetNoteLock,
    listNoteCategories,
    createNoteCategory,
    updateNoteCategory,
    deleteNoteCategory,
} from '../services/notes'
import PasswordModal from '../components/notes/PasswordModal'
import {
    NOTE_CATEGORY_COLORS,
    NOTE_CATEGORY_COLOR_CLASSES,
    type Note,
    type NoteCategory,
    type NoteCategoryColor,
} from '../types'

/** The uncategorised bucket in counts. */
const NONE = '__none__'

/** Category colours as the flat hex the library rows use. */
const NOTE_HEX: Record<NoteCategoryColor, string> = {
    neutral: '#B5B5B5',
    emerald: '#8FA79A',
    sky: '#8C9BB5',
    violet: '#A08CB5',
    amber: '#B5A08C',
    rose: '#B58C93',
    teal: '#7E9C9A',
}

/** A note as the library lists it: by its title. */
type ListedNote = Note & { name: string }

function fmtWhen(iso: string): string {
    const d = new Date(iso)
    const now = new Date()
    const sameDay = d.toDateString() === now.toDateString()
    if (sameDay) return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

// ── Colour swatch picker ──────────────────────────────────────────────────────

function ColorPicker({
    value,
    onChange,
}: {
    value: NoteCategoryColor
    onChange: (c: NoteCategoryColor) => void
}) {
    return (
        <div className="flex flex-wrap gap-2">
            {NOTE_CATEGORY_COLORS.map((c) => {
                const active = c === value
                return (
                    <button
                        key={c}
                        type="button"
                        onClick={() => onChange(c)}
                        aria-label={c}
                        aria-pressed={active}
                        className={[
                            'h-7 w-7 rounded-full transition-transform',
                            NOTE_CATEGORY_COLOR_CLASSES[c].dot,
                            active
                                ? `scale-110 ring-2 ring-offset-2 ${NOTE_CATEGORY_COLOR_CLASSES[c].ring}`
                                : 'hover:scale-105',
                        ].join(' ')}
                    />
                )
            })}
        </div>
    )
}

// ── Note editor modal ─────────────────────────────────────────────────────────

interface NoteModalProps {
    note: Note | null // null = creating
    categories: NoteCategory[]
    /** Category id to pre-select when creating from a filtered view. */
    defaultCategory: string | null
    /** Password captured when a locked note was revealed; reused for save/delete. */
    initialPassword?: string
    onClose: () => void
    onSaved: (n: Note) => void
    onDeleted: (id: string) => void
    /** Ask the page to run the "set a password" flow for this already-saved note. */
    onRequestLock: (noteId: string) => void
    /** Lock removed from inside the editor — update the list without closing. */
    onLockChanged: (n: Note) => void
}

function NoteModal({
    note,
    categories,
    defaultCategory,
    initialPassword,
    onClose,
    onSaved,
    onDeleted,
    onRequestLock,
    onLockChanged,
}: NoteModalProps) {
    const toast = useToast()
    const [title, setTitle] = useState(note?.title ?? '')
    const [body, setBody] = useState(note?.body ?? '')
    const [category, setCategory] = useState<string>(note ? (note.category ?? '') : (defaultCategory ?? ''))
    const [locked, setLocked] = useState(note?.locked ?? false)
    const [saving, setSaving] = useState(false)
    const [deleting, setDeleting] = useState(false)
    const [confirmingDelete, setConfirmingDelete] = useState(false)
    const [unlocking, setUnlocking] = useState(false)
    // Held only in memory for this editing session, to authorise save/delete/unlock.
    const password = initialPassword ?? ''

    const categoryOptions = [
        { label: 'Uncategorised', value: '' },
        ...categories.map((c) => ({ label: c.name, value: c._id })),
    ]

    /** Save the current fields, sending the password when the note is locked. */
    async function persist(): Promise<Note> {
        const input = {
            title: title.trim(),
            body,
            category: category || null,
            ...(locked ? { password } : {}),
        }
        return note ? updateNote(note._id, input) : createNote(input)
    }

    async function handleSubmit(e?: FormEvent) {
        e?.preventDefault()
        if (!title.trim()) return
        setSaving(true)
        try {
            onSaved(await persist())
        } catch {
            toast.error('Couldn’t save that note.')
            setSaving(false)
        }
    }

    async function handleDelete() {
        if (!note) return
        setDeleting(true)
        try {
            await deleteNote(note._id, locked ? password : undefined)
            onDeleted(note._id)
        } catch {
            toast.error('Couldn’t delete that note.')
            setDeleting(false)
        }
    }

    /** Save first (so no edits are lost), then hand off to the page's lock flow. */
    async function handleLock() {
        if (!note || !title.trim()) {
            toast.error('Give the note a title first.')
            return
        }
        setSaving(true)
        try {
            await persist()
            onRequestLock(note._id)
        } catch {
            toast.error('Couldn’t save that note.')
            setSaving(false)
        }
    }

    async function handleRemoveLock() {
        if (!note) return
        setUnlocking(true)
        try {
            const updated = await unlockNote(note._id, password)
            setLocked(false)
            onLockChanged(updated)
            toast.show('Lock removed.', 'success')
        } catch {
            toast.error('Couldn’t remove the lock.')
        } finally {
            setUnlocking(false)
        }
    }

    return (
        <Drawer size="xl"
            open
            onClose={onClose}
            title={note ? 'Edit note' : 'New note'}
            footer={
                <div className="flex w-full flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-1">
                        {note && (
                            <Button variant="ghost" onClick={() => setConfirmingDelete(true)} disabled={deleting}>
                                {deleting ? 'Deleting…' : 'Delete'}
                            </Button>
                        )}
                        {note &&
                            (locked ? (
                                <Button
                                    variant="ghost"
                                    icon="fa-solid fa-lock-open"
                                    onClick={handleRemoveLock}
                                    disabled={unlocking}
                                >
                                    {unlocking ? 'Removing…' : 'Remove lock'}
                                </Button>
                            ) : (
                                <Button
                                    variant="ghost"
                                    icon="fa-solid fa-lock"
                                    onClick={handleLock}
                                    disabled={saving}
                                >
                                    Lock
                                </Button>
                            ))}
                    </div>
                    <div className="ml-auto flex gap-2">
                        <Button variant="secondary" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button
                            onClick={() => handleSubmit()}
                            disabled={saving || !title.trim()}
                        >
                            {saving ? 'Saving…' : 'Save'}
                        </Button>
                    </div>
                </div>
            }
        >
            {locked && (
                <div className="mb-4 flex items-center gap-2 rounded-lg bg-neutral-100 px-3 py-2 text-xs font-semibold text-neutral-500">
                    <i className="fa-solid fa-lock" aria-hidden="true" />
                    Password-protected — this note stays hidden in the list.
                </div>
            )}
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                <Input
                    label="Title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Note title"
                    autoFocus
                />
                <Textarea
                    label="Note"
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    rows={8}
                    placeholder="Write your note…"
                />
                <Select
                    label="Category"
                    icon="fa-solid fa-tag"
                    options={categoryOptions}
                    value={category}
                    onChange={setCategory}
                    placeholder="Uncategorised"
                />
                {/* Hidden submit so Enter works while focus is in the title field. */}
                <button type="submit" className="hidden" aria-hidden="true" />
            </form>
            <ConfirmModal
                open={confirmingDelete}
                title="Delete this note?"
                message="This can’t be undone."
                confirmLabel="Delete"
                danger
                onConfirm={() => void handleDelete()}
                onClose={() => setConfirmingDelete(false)}
            />
        </Drawer>
    )
}

// ── Category manager modal ────────────────────────────────────────────────────

interface CategoryModalProps {
    categories: NoteCategory[]
    counts: Record<string, number>
    onClose: () => void
    onChanged: (categories: NoteCategory[]) => void
}

function CategoryModal({ categories, counts, onClose, onChanged }: CategoryModalProps) {
    const toast = useToast()
    const [name, setName] = useState('')
    const [color, setColor] = useState<NoteCategoryColor>('neutral')
    const [saving, setSaving] = useState(false)

    async function handleAdd(e: FormEvent) {
        e.preventDefault()
        if (!name.trim()) return
        setSaving(true)
        try {
            const created = await createNoteCategory({ name: name.trim(), color })
            onChanged([...categories, created])
            setName('')
            setColor('neutral')
        } catch {
            toast.error('Couldn’t add that category.')
        } finally {
            setSaving(false)
        }
    }

    async function handleRecolor(cat: NoteCategory, next: NoteCategoryColor) {
        try {
            const updated = await updateNoteCategory(cat._id, { color: next })
            onChanged(categories.map((c) => (c._id === updated._id ? updated : c)))
        } catch {
            toast.error('Couldn’t update that category.')
        }
    }

    async function handleRename(cat: NoteCategory, next: string) {
        const trimmed = next.trim()
        if (!trimmed || trimmed === cat.name) return
        try {
            const updated = await updateNoteCategory(cat._id, { name: trimmed })
            onChanged(categories.map((c) => (c._id === updated._id ? updated : c)))
        } catch {
            toast.error('Couldn’t rename that category.')
        }
    }

    const [removing, setRemoving] = useState<NoteCategory | null>(null)
    const removingCount = removing ? (counts[removing._id] ?? 0) : 0

    async function handleDelete(cat: NoteCategory) {
        try {
            await deleteNoteCategory(cat._id)
            onChanged(categories.filter((c) => c._id !== cat._id))
        } catch {
            toast.error('Couldn’t delete that category.')
        }
    }

    return (
        <Drawer size="lg" open onClose={onClose} title="Categories" footer={<Button onClick={onClose}>Done</Button>}>
            <div className="flex flex-col gap-5">
                {/* Existing categories */}
                {categories.length === 0 ? (
                    <p className="text-sm text-neutral-500">No categories yet — add one below.</p>
                ) : (
                    <div className="flex flex-col gap-3">
                        {categories.map((cat) => (
                            <div key={cat._id} className="flex items-center gap-3">
                                <span
                                    className={`h-3 w-3 shrink-0 rounded-full ${NOTE_CATEGORY_COLOR_CLASSES[cat.color].dot}`}
                                />
                                <input
                                    defaultValue={cat.name}
                                    onBlur={(e) => handleRename(cat, e.target.value)}
                                    className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-neutral-800 hover:border-neutral-200 focus:border-neutral-400 focus:bg-white focus:outline-none"
                                />
                                <span className="shrink-0 text-xs tabular-nums text-neutral-500">
                                    {counts[cat._id] ?? 0}
                                </span>
                                <div className="flex shrink-0 gap-1">
                                    {NOTE_CATEGORY_COLORS.map((c) => (
                                        <button
                                            key={c}
                                            type="button"
                                            onClick={() => handleRecolor(cat, c)}
                                            aria-label={`Colour ${c}`}
                                            className={[
                                                'h-4 w-4 rounded-full transition-transform hover:scale-110',
                                                NOTE_CATEGORY_COLOR_CLASSES[c].dot,
                                                c === cat.color ? 'ring-2 ring-neutral-300 ring-offset-1' : '',
                                            ].join(' ')}
                                        />
                                    ))}
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setRemoving(cat)}
                                    aria-label="Delete category"
                                    className="grid h-7 w-7 shrink-0 place-items-center rounded-[10px] text-neutral-300 transition-colors hover:bg-red-50 hover:text-red-500"
                                >
                                    <i className="fa-solid fa-trash-can text-xs" aria-hidden="true" />
                                </button>
                            </div>
                        ))}
                    </div>
                )}

                {/* Add form */}
                <form onSubmit={handleAdd} className="flex flex-col gap-3 pt-4">
                    <Input
                        label="New category"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="e.g. Ideas, Work, Recipes"
                    />
                    <ColorPicker value={color} onChange={setColor} />
                    <Button type="submit" variant="secondary" icon="fa-solid fa-plus" disabled={saving || !name.trim()}>
                        Add category
                    </Button>
                </form>
            </div>
            <ConfirmModal
                open={!!removing}
                title={`Delete “${removing?.name ?? ''}”?`}
                message={
                    removingCount > 0
                        ? `Its ${removingCount} note${removingCount !== 1 ? 's' : ''} will become uncategorised.`
                        : 'No notes use it.'
                }
                confirmLabel="Delete"
                danger
                onConfirm={() => removing && void handleDelete(removing)}
                onClose={() => setRemoving(null)}
            />
        </Drawer>
    )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function Notes() {
    const invalidate = useInvalidate()
    const notesVersion = useDataVersion('notes')

    const [notes, setNotes] = useState<Note[]>([])
    const [categories, setCategories] = useState<NoteCategory[]>([])
    const [loading, setLoading] = useState(true)
    const [editing, setEditing] = useState<Note | 'new' | null>(null)
    // Password for the currently-open locked note, held in memory for this session.
    const [editingPassword, setEditingPassword] = useState<string | null>(null)
    // An active password dialog: reveal a locked note, or set a password to lock one.
    const [pwFlow, setPwFlow] = useState<{ note: Note; kind: 'reveal' | 'lock' } | null>(null)
    const [managingCategories, setManagingCategories] = useState(false)
    const toast = useToast()

    useEffect(() => {
        let active = true
        Promise.all([listNotes(), listNoteCategories()])
            .then(([n, c]) => {
                if (!active) return
                setNotes(n)
                setCategories(c)
            })
            .finally(() => active && setLoading(false))
        return () => {
            active = false
        }
    }, [notesVersion])

    const categoryById = useMemo(
        () => new Map(categories.map((c) => [c._id, c])),
        [categories]
    )

    // Notes per category id (+ NONE bucket), for the rail counts.
    const counts = useMemo(() => {
        const map: Record<string, number> = {}
        for (const n of notes) map[n.category ?? NONE] = (map[n.category ?? NONE] ?? 0) + 1
        return map
    }, [notes])

    const listed = useMemo((): ListedNote[] => notes.map((n) => ({ ...n, name: n.title })), [notes])

    const noteCategories = useMemo(
        (): LibraryCategory<ListedNote>[] => [
            ...categories.map((c) => ({ value: c._id, label: c.name, match: (n: ListedNote) => n.category === c._id })),
            { value: NONE, label: 'Uncategorised', match: (n: ListedNote) => !n.category || !categoryById.has(n.category) },
        ],
        [categories, categoryById]
    )

    async function handleBulkDelete(ids: string[]) {
        await bulkDeleteNotes(ids)
        const gone = new Set(ids)
        setNotes((prev) => prev.filter((p) => !gone.has(p._id)))
        invalidate('notes')
    }

    function upsertNote(n: Note) {
        setNotes((prev) => {
            const exists = prev.some((p) => p._id === n._id)
            const next = exists ? prev.map((p) => (p._id === n._id ? n : p)) : [n, ...prev]
            // Keep newest-updated first, matching the server sort.
            return [...next].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
        })
        setEditing(null)
        invalidate('notes')
    }

    function removeNote(id: string) {
        setNotes((prev) => prev.filter((p) => p._id !== id))
        setEditing(null)
        invalidate('notes')
    }

    /** Update a note in the list without closing the editor (used by lock changes). */
    function patchNote(n: Note) {
        setNotes((prev) => {
            const next = prev.map((p) => (p._id === n._id ? n : p))
            return [...next].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
        })
        invalidate('notes')
    }

    /** A locked card asks for its password first; an open one opens the editor. */
    function openCard(n: Note) {
        if (n.locked) {
            setPwFlow({ note: n, kind: 'reveal' })
        } else {
            setEditingPassword(null)
            setEditing(n)
        }
    }

    /** Editor's Lock button: the note is already saved, now collect a password. */
    function requestLock(noteId: string) {
        const target = notes.find((p) => p._id === noteId)
        if (!target) return
        setEditing(null)
        setEditingPassword(null)
        setPwFlow({ note: target, kind: 'lock' })
    }

    return (
        <Container as="main" className="py-10">
            <div className="mb-6 sm:mb-8">
                <PageHero phone eyebrow={`${notes.length} ${notes.length === 1 ? "note" : "notes"}${categories.length ? ` · ${categories.length} ${categories.length === 1 ? "category" : "categories"}` : ""}`} title="Notes" actions={
                    <BarButton onClick={() => setManagingCategories(true)}>Categories</BarButton>
                } />
            </div>

            <Library
                id="notes"
                action={
                    <BarButton solid onClick={() => setEditing('new')}>
                        New note
                    </BarButton>
                }
                noun="note"
                items={listed}
                loading={loading}
                searchText={(n) => `${n.title} ${n.body}`}
                categories={noteCategories}
                color={(n) => {
                    const c = n.category ? categoryById.get(n.category) : undefined
                    return c ? NOTE_HEX[c.color] : '#E2E2E2'
                }}
                meta={(n) => (n.locked ? 'Locked' : n.body.trim().split('\n')[0] || 'No content')}
                tag={(n) => (n.locked ? <i className="fa-solid fa-lock text-[11px] text-neutral-500" aria-label="Locked" /> : null)}
                columns={[
                    { head: 'Category', width: 'minmax(0,1fr)', render: (n) => (n.category ? categoryById.get(n.category)?.name : null) ?? <span className="text-neutral-500">Uncategorised</span> },
                    { head: 'Edited', width: '110px', align: 'right', phone: true, render: (n) => fmtWhen(n.updatedAt) },
                ]}
                onOpen={openCard}
                canTick={(n) => !n.locked}
                cantTick="Locked — open it to delete"
                onDelete={handleBulkDelete}
                empty={{
                    title: 'No notes yet',
                    body: 'Capture a thought, idea, or reminder — then file it under a category.',
                    actions: (
                        <BarButton solid onClick={() => setEditing('new')}>
                            New note
                        </BarButton>
                    ),
                }}
            />

            {editing && (
                <NoteModal
                    note={editing === 'new' ? null : editing}
                    categories={categories}
                    defaultCategory={null}
                    initialPassword={editingPassword ?? undefined}
                    onClose={() => setEditing(null)}
                    onSaved={upsertNote}
                    onDeleted={removeNote}
                    onRequestLock={requestLock}
                    onLockChanged={(n) => {
                        patchNote(n)
                        setEditing(n)
                        setEditingPassword(null)
                    }}
                />
            )}

            {pwFlow?.kind === 'reveal' && (
                <PasswordModal
                    mode="enter"
                    title="Unlock note"
                    submitLabel="Unlock"
                    onSubmit={async (pw) => {
                        const full = await revealNote(pwFlow.note._id, pw)
                        setEditingPassword(pw)
                        setEditing(full)
                        setPwFlow(null)
                    }}
                    onReset={async (accountPassword) => {
                        const updated = await resetNoteLock(pwFlow.note._id, accountPassword)
                        patchNote(updated)
                        setEditingPassword(null)
                        setEditing(updated)
                        setPwFlow(null)
                        toast.show('Lock removed.', 'success')
                    }}
                    onClose={() => setPwFlow(null)}
                />
            )}

            {pwFlow?.kind === 'lock' && (
                <PasswordModal
                    mode="set"
                    title="Lock note"
                    submitLabel="Lock note"
                    onSubmit={async (pw) => {
                        const locked = await lockNote(pwFlow.note._id, pw)
                        patchNote(locked)
                        setPwFlow(null)
                        toast.show('Note locked.', 'success')
                    }}
                    onClose={() => setPwFlow(null)}
                />
            )}

            {managingCategories && (
                <CategoryModal
                    categories={categories}
                    counts={counts}
                    onClose={() => setManagingCategories(false)}
                    onChanged={setCategories}
                />
            )}
        </Container>
    )
}
