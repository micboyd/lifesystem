import { useState, type KeyboardEvent } from 'react'
import DropdownMenu, { type MenuEntry } from '../DropdownMenu'
import { BarButton, DoneTick } from '../Blok'
import DatePicker from '../DatePicker'
import Input from '../Input'
import { formatDateShort, todayKey } from '../../lib/calendar'
import { useToast } from '../../context/ToastContext'
import {
    addMilestone,
    deleteMilestone,
    reorderMilestones,
    updateMilestone,
} from '../../services/goals'
import type { Goal, Milestone } from '../../types'

/** One milestone per pasted line, list markers and checkboxes stripped. */
function parseLines(text: string): string[] {
    return text
        .split(/\r?\n/)
        .map((line) => line.trim().replace(/^([-*•]|\[ \]|\d+[.)])\s+/, ''))
        .filter(Boolean)
}

interface Props {
    goal: Goal
    onChange: (goal: Goal) => void
}

/**
 * A goal's milestones, worked like a to-do list: tick, click to rename, notes,
 * move up and down, and add from the box underneath (paste a list to add each
 * line).
 */
export default function MilestoneList({ goal, onChange }: Props) {
    const toast = useToast()
    const [newText, setNewText] = useState('')
    const [editingId, setEditingId] = useState<string | null>(null)
    const [notesOpen, setNotesOpen] = useState<Set<string>>(new Set())
    const [datingId, setDatingId] = useState<string | null>(null)
    const unit = goal.measure?.unit
    const milestones = [...goal.milestones].sort((a, b) => a.order - b.order)

    async function run(fn: () => Promise<Goal>) {
        try {
            onChange(await fn())
        } catch {
            toast.error('Could not save that. Try again.')
        }
    }

    async function add(text: string) {
        const lines = parseLines(text)
        if (lines.length === 0) return
        let latest = goal
        try {
            // One at a time so they land in the order written.
            for (const line of lines) latest = await addMilestone(goal._id, line)
        } catch {
            toast.error('Could not add that. Try again.')
        }
        onChange(latest)
    }

    function rename(ms: Milestone, text: string) {
        setEditingId(null)
        const title = text.trim()
        if (!title || title === ms.title) return
        void run(() => updateMilestone(goal._id, ms._id, { title }))
    }

    function shift(ms: Milestone, dir: -1 | 1) {
        const i = milestones.findIndex((m) => m._id === ms._id)
        const j = i + dir
        if (j < 0 || j >= milestones.length) return
        const ids = milestones.map((m) => m._id)
        ;[ids[i], ids[j]] = [ids[j], ids[i]]
        // Show the move at once; the server confirms.
        onChange({
            ...goal,
            milestones: goal.milestones.map((m) => ({ ...m, order: ids.indexOf(m._id) })),
        })
        void run(() => reorderMilestones(goal._id, ids))
    }

    function toggleNotes(id: string) {
        setNotesOpen((s) => {
            const n = new Set(s)
            if (n.has(id)) n.delete(id)
            else n.add(id)
            return n
        })
    }

    function menuFor(ms: Milestone, i: number): MenuEntry[] {
        return [
            { label: 'Rename', icon: 'fa-solid fa-pen', onClick: () => setEditingId(ms._id) },
            {
                label: notesOpen.has(ms._id) ? 'Hide notes' : ms.notes ? 'Show notes' : 'Add notes',
                icon: 'fa-regular fa-note-sticky',
                onClick: () => toggleNotes(ms._id),
            },
            {
                label: ms.dueDate
                    ? 'Change due date'
                    : unit
                      ? 'Set a date and target'
                      : 'Set a due date',
                icon: 'fa-regular fa-calendar',
                onClick: () => setDatingId(ms._id),
            },
            ...(i > 0
                ? [{ label: 'Move up', icon: 'fa-solid fa-arrow-up', onClick: () => shift(ms, -1) }]
                : []),
            ...(i < milestones.length - 1
                ? [
                      {
                          label: 'Move down',
                          icon: 'fa-solid fa-arrow-down',
                          onClick: () => shift(ms, 1),
                      },
                  ]
                : []),
            'divider',
            {
                label: 'Delete',
                icon: 'fa-solid fa-trash-can',
                danger: true,
                onClick: () => void run(() => deleteMilestone(goal._id, ms._id)),
            },
        ]
    }

    function onRowKey(ms: Milestone, e: KeyboardEvent<HTMLDivElement>) {
        if (e.target !== e.currentTarget) return
        if (e.key === ' ') {
            e.preventDefault()
            void run(() => updateMilestone(goal._id, ms._id, { completed: !ms.completed }))
        } else if (e.key === 'Enter') {
            e.preventDefault()
            setEditingId(ms._id)
        } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            e.preventDefault()
            shift(ms, e.key === 'ArrowUp' ? -1 : 1)
        }
    }

    return (
        <div>
            {milestones.length === 0 && (
                <p className="border-b border-hairline py-3 text-[14px] text-neutral-500">
                    No milestones yet. What are the steps on the way?
                </p>
            )}
            <ul className="flex flex-col">
                {milestones.map((ms, i) => (
                    <MilestoneRow
                        key={ms._id}
                        ms={ms}
                        editing={editingId === ms._id}
                        showNotes={notesOpen.has(ms._id)}
                        menu={menuFor(ms, i)}
                        onKey={(e) => onRowKey(ms, e)}
                        onToggle={() =>
                            void run(() =>
                                updateMilestone(goal._id, ms._id, { completed: !ms.completed })
                            )
                        }
                        onEdit={() => setEditingId(ms._id)}
                        onCancelEdit={() => setEditingId(null)}
                        onRename={(t) => rename(ms, t)}
                        onToggleNotes={() => toggleNotes(ms._id)}
                        unit={unit}
                        dating={datingId === ms._id}
                        onDating={() => setDatingId(ms._id)}
                        onDue={(fields) => {
                            setDatingId(null)
                            if (fields) void run(() => updateMilestone(goal._id, ms._id, fields))
                        }}
                        onNotes={(notes) => {
                            if ((ms.notes ?? '') === notes.trim()) return
                            void run(() => updateMilestone(goal._id, ms._id, { notes }))
                        }}
                    />
                ))}
            </ul>

            {/* Add. Paste several lines to add several. */}
            <div className="mt-3 flex items-start gap-2 border-b border-neutral-300 pb-1 focus-within:border-neutral-900">
                <i
                    className="fa-solid fa-plus mt-[13px] w-9 text-center text-[12px] text-neutral-500"
                    aria-hidden="true"
                />
                <textarea
                    rows={1}
                    value={newText}
                    onChange={(e) => setNewText(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault()
                            const t = newText
                            setNewText('')
                            void add(t)
                        }
                    }}
                    onPaste={(e) => {
                        const text = e.clipboardData.getData('text')
                        if (text.includes('\n')) {
                            e.preventDefault()
                            void add(text)
                        }
                    }}
                    placeholder="Add a milestone…"
                    aria-label="Add a milestone"
                    className="min-h-10 flex-1 resize-none bg-transparent py-2.5 text-[15px] outline-none placeholder:text-neutral-500"
                />
                {newText.trim() && (
                    <BarButton
                        solid
                        onClick={() => {
                            const t = newText
                            setNewText('')
                            void add(t)
                        }}
                    >
                        Add
                    </BarButton>
                )}
            </div>
            <p className="mt-2 hidden text-[12px] text-neutral-500 sm:block">
                Enter to add · paste a list to add each line · Alt+↑/↓ on an item to move it
            </p>
        </div>
    )
}

function MilestoneRow({
    ms,
    editing,
    showNotes,
    menu,
    onKey,
    onToggle,
    onEdit,
    onCancelEdit,
    onRename,
    onToggleNotes,
    onNotes,
    unit,
    dating,
    onDating,
    onDue,
}: {
    unit?: string
    dating: boolean
    onDating: () => void
    /** The new date and target; null when cancelled. */
    onDue: (fields: { dueDate: string | null; targetValue?: number | null } | null) => void
    ms: Milestone
    editing: boolean
    showNotes: boolean
    menu: MenuEntry[]
    onKey: (e: KeyboardEvent<HTMLDivElement>) => void
    onToggle: () => void
    onEdit: () => void
    onCancelEdit: () => void
    onRename: (text: string) => void
    onToggleNotes: () => void
    onNotes: (notes: string) => void
}) {
    const [draft, setDraft] = useState(ms.title)
    const [notes, setNotes] = useState(ms.notes ?? '')
    const [due, setDue] = useState<string | null>(ms.dueDate ?? null)
    const [target, setTarget] = useState(ms.targetValue == null ? '' : String(ms.targetValue))
    const overdue = !ms.completed && !!ms.dueDate && ms.dueDate < todayKey()

    return (
        <li>
            <div
                tabIndex={0}
                onKeyDown={onKey}
                className="group flex min-h-11 items-start gap-1 border-b border-hairline outline-none focus-visible:bg-[#f7f7f7]"
            >
                <button
                    type="button"
                    aria-label={
                        ms.completed ? `Mark “${ms.title}” as not done` : `Tick off “${ms.title}”`
                    }
                    aria-pressed={ms.completed}
                    onClick={onToggle}
                    className="grid h-11 w-9 shrink-0 place-items-center"
                >
                    {ms.completed ? (
                        <DoneTick label="Done" size={18} />
                    ) : (
                        <span
                            className="block h-[18px] w-[18px] bg-white shadow-[inset_0_0_0_1px_#9e9e9e] hover:shadow-[inset_0_0_0_1px_#111111]"
                            aria-hidden="true"
                        />
                    )}
                </button>

                <div className="min-w-0 flex-1 py-[11px]">
                    {editing ? (
                        <input
                            autoFocus
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            onBlur={() => onRename(draft)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') onRename(draft)
                                if (e.key === 'Escape') {
                                    setDraft(ms.title)
                                    onCancelEdit()
                                }
                            }}
                            aria-label="Edit milestone"
                            className="-my-1 w-full border-b border-neutral-900 bg-transparent py-1 text-[15px] outline-none"
                        />
                    ) : (
                        <button
                            type="button"
                            onClick={() => {
                                setDraft(ms.title)
                                onEdit()
                            }}
                            className={`block w-full text-left text-[15px] leading-[1.45] ${ms.completed ? 'text-neutral-500 line-through decoration-neutral-400' : 'text-neutral-900'}`}
                        >
                            {ms.title}
                        </button>
                    )}
                    {(ms.dueDate || ms.targetValue != null) && !dating && (
                        <button
                            type="button"
                            onClick={onDating}
                            className={`mt-0.5 block text-left text-[12px] ${overdue ? 'font-medium text-[#8a3b1e]' : 'text-neutral-600'} hover:text-neutral-900`}
                        >
                            {ms.dueDate &&
                                `${overdue ? 'Was due' : 'Due'} ${formatDateShort(ms.dueDate)}`}
                            {ms.dueDate && ms.targetValue != null && ' · '}
                            {ms.targetValue != null &&
                                `${ms.targetValue.toLocaleString('en-GB')} ${unit ?? ''}`.trim()}
                        </button>
                    )}
                    {dating && (
                        <div className="mt-2 flex flex-col gap-2 bg-[#f7f7f7] p-3">
                            <div className={`grid gap-2 ${unit ? 'grid-cols-2' : 'grid-cols-1'}`}>
                                <DatePicker
                                    value={due}
                                    clearable
                                    placeholder="No date"
                                    onChange={(v) => setDue(typeof v === 'string' ? v : null)}
                                />
                                {unit && (
                                    <Input
                                        aria-label={`Total by then (${unit})`}
                                        type="number"
                                        inputMode="decimal"
                                        step="any"
                                        placeholder={`Total by then, ${unit}`}
                                        value={target}
                                        onChange={(e) => setTarget(e.target.value)}
                                    />
                                )}
                            </div>
                            <div className="flex gap-2">
                                <BarButton
                                    solid
                                    onClick={() =>
                                        onDue({
                                            dueDate: due,
                                            ...(unit
                                                ? {
                                                      targetValue:
                                                          target.trim() &&
                                                          Number.isFinite(Number(target))
                                                              ? Number(target)
                                                              : null,
                                                  }
                                                : {}),
                                        })
                                    }
                                >
                                    Save
                                </BarButton>
                                <BarButton line onClick={() => onDue(null)}>
                                    Cancel
                                </BarButton>
                            </div>
                        </div>
                    )}
                    {ms.notes && !showNotes && !editing && (
                        <button
                            type="button"
                            onClick={onToggleNotes}
                            className="mt-0.5 block max-w-full truncate text-left text-[12px] text-neutral-500 hover:text-neutral-900"
                        >
                            <i
                                className="fa-regular fa-note-sticky mr-1 text-[10px]"
                                aria-hidden="true"
                            />
                            {ms.notes.split('\n')[0]}
                        </button>
                    )}
                    {showNotes && (
                        <textarea
                            autoFocus={!ms.notes}
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            onBlur={() => onNotes(notes)}
                            placeholder="Notes…"
                            rows={Math.max(2, notes.split('\n').length)}
                            className="mt-2 w-full resize-y bg-[#f7f7f7] px-3 py-2 text-[14px] outline-none focus:shadow-[inset_0_0_0_1px_#111111]"
                        />
                    )}
                </div>

                <DropdownMenu
                    align="right"
                    size="large"
                    items={menu}
                    trigger={
                        <button
                            type="button"
                            aria-label={`Options for “${ms.title}”`}
                            className="grid h-11 w-9 shrink-0 place-items-center text-neutral-500 hover:text-neutral-900 sm:pointer-fine:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
                        >
                            <i className="fa-solid fa-ellipsis text-[14px]" aria-hidden="true" />
                        </button>
                    }
                />
            </div>
        </li>
    )
}
