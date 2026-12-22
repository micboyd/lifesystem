import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import DropdownMenu, { type MenuEntry } from '../DropdownMenu'
import Modal from '../Modal'
import DatePicker from '../DatePicker'
import Spinner from '../Spinner'
import { BarButton, CAPS, CONTROL_H, DoneTick } from '../Blok'
import { useToast } from '../../context/ToastContext'
import { useUndoDelete } from '../../context/UndoDeleteContext'
import { useDataVersion, useInvalidate } from '../../context/DataSyncContext'
import { addDays, todayKey } from '../../lib/calendar'
import {
    branchIds,
    branchProgress,
    buildTree,
    dayLabel,
    findNode,
    hideDone,
    siblingsOf,
    type TodoTree,
} from '../../lib/todos'
import {
    copyTodos,
    createTodo,
    deleteTodo,
    listOverdue,
    listTodos,
    moveTodos,
    reorderTodos,
    updateTodo,
} from '../../services/todos'
import { useTodoClipboard } from './useTodoClipboard'
import type { Todo } from '../../types'

const HIDE_DONE_KEY = 'todosHideDone'

/** Next Monday after `date` (a week on if `date` is a Monday). */
function nextMonday(date: string): string {
    const [y, m, d] = date.split('-').map(Number)
    const dow = new Date(y, m - 1, d).getDay() // Sun 0 … Sat 6
    return addDays(date, dow === 1 ? 7 : (8 - dow) % 7 || 7)
}

/**
 * Turn pasted text into items: one per line; lines indented (or starting "-"
 * after an indent) go under the last unindented line.
 */
function parseLines(text: string): { text: string; child: boolean }[] {
    return text
        .split(/\r?\n/)
        .map((line) => ({
            child: /^(\s{2,}|\t)/.test(line),
            text: line.trim().replace(/^([-*•]|\[ \]|\d+[.)])\s+/, ''),
        }))
        .filter((l) => l.text)
}

/** `ids` plus everything nested under them, within `list`. */
function withBranches(list: Todo[], ids: string[]): string[] {
    const out = new Set(ids)
    let grew = true
    while (grew) {
        grew = false
        for (const t of list)
            if (t.parent && out.has(t.parent) && !out.has(t._id)) {
                out.add(t._id)
                grew = true
            }
    }
    return [...out]
}

interface Props {
    date: string
    /** Called after anything on the list changes. */
    onChange?: () => void
    autoFocus?: boolean
    /** On today's list, offer to bring forward what's still open from earlier days. */
    showOverdue?: boolean
}

/**
 * One day's to-do list: nested items, ticks, inline edit, notes, stars, and
 * move / copy / paste between days. Used by the To-dos page and the calendar's
 * day drawer.
 */
export default function TodoDayList({
    date,
    onChange,
    autoFocus = false,
    showOverdue = true,
}: Props) {
    const toast = useToast()
    const undoDelete = useUndoDelete()
    const invalidate = useInvalidate()
    const version = useDataVersion('todos')
    const [items, setItems] = useState<Todo[]>([])
    const [loadedDate, setLoadedDate] = useState<string | null>(null)
    const loading = loadedDate !== date
    const [hideDoneOn, setHideDoneOn] = useState(() => localStorage.getItem(HIDE_DONE_KEY) === '1')
    const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
    const [editingId, setEditingId] = useState<string | null>(null)
    const [notesOpen, setNotesOpen] = useState<Set<string>>(new Set())
    const [addingUnder, setAddingUnder] = useState<string | null>(null)
    const [moveIds, setMoveIds] = useState<string[] | null>(null)
    const [overdue, setOverdue] = useState<Todo[]>([])
    const [showOverdueList, setShowOverdueList] = useState(false)
    const [clip, setClip] = useTodoClipboard()
    const [newText, setNewText] = useState('')
    const addRef = useRef<HTMLTextAreaElement>(null)
    const today = todayKey()
    const isToday = date === today

    const reload = useCallback(() => {
        let live = true
        listTodos(date)
            .then((list) => live && setItems(list))
            .catch(() => live && setItems([]))
            .finally(() => live && setLoadedDate(date))
        if (showOverdue && date === todayKey())
            listOverdue(date)
                .then((list) => live && setOverdue(list))
                .catch(() => live && setOverdue([]))
        return () => {
            live = false
        }
    }, [date, showOverdue])

    useEffect(() => reload(), [reload, version])

    // Not on touch screens: focusing would throw the keyboard up over the list.
    useEffect(() => {
        if (autoFocus && !loading && window.matchMedia('(pointer: fine)').matches)
            addRef.current?.focus()
    }, [autoFocus, loading])

    /** After a change: refetch here, and tell the rest of the app. */
    const changed = useCallback(() => {
        reload()
        invalidate('todos')
        onChange?.()
    }, [reload, invalidate, onChange])

    const run = useCallback(
        async (fn: () => Promise<unknown>, done?: string) => {
            try {
                await fn()
                if (done) toast.show(done, 'success')
            } catch {
                toast.error('That didn’t save. Try again.')
            } finally {
                changed()
            }
        },
        [changed, toast]
    )

    const tree = useMemo(() => buildTree(items), [items])
    const shown = useMemo(() => (hideDoneOn ? hideDone(tree) : tree), [tree, hideDoneOn])
    const open = items.filter((t) => !t.done).length
    const doneCount = items.length - open
    const openRoots = tree.filter((n) => !n.done)
    // Top-level items only: a sub-item comes along with its parent.
    const overdueRoots = useMemo(
        () => buildTree(overdue).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
        [overdue]
    )

    // ── Actions ──

    async function add(text: string, parent: string | null) {
        const lines = parseLines(text)
        if (lines.length === 0) return
        try {
            let lastTop: string | null = parent
            for (const line of lines) {
                const under = line.child && lastTop && lines.length > 1 ? lastTop : parent
                const created = await createTodo({ text: line.text, date, parent: under })
                if (!line.child) lastTop = created._id
            }
        } catch {
            toast.error('That didn’t save. Try again.')
        }
        changed()
    }

    function toggle(node: TodoTree) {
        // Tick straight away on screen: the branch too when ticking.
        const ids = node.done ? [node._id] : branchIds(node)
        setItems((prev) => prev.map((t) => (ids.includes(t._id) ? { ...t, done: !node.done } : t)))
        void run(() => updateTodo(node._id, { done: !node.done }))
    }

    function copy(nodes: TodoTree[]) {
        if (nodes.length === 0) return
        setClip({
            ids: nodes.map((n) => n._id),
            label: nodes.length === 1 ? nodes[0].text : `${nodes.length} items`,
        })
        toast.show(
            nodes.length === 1 ? 'Copied. Paste it on any day.' : `${nodes.length} items copied.`,
            'success'
        )
    }

    function paste(parent?: string) {
        if (!clip) return
        void run(() => copyTodos(clip.ids, { date, parent }), 'Pasted.')
    }

    function shift(node: TodoTree, dir: -1 | 1) {
        const sibs = siblingsOf(tree, node._id)
        const i = sibs.findIndex((s) => s._id === node._id)
        const j = i + dir
        if (j < 0 || j >= sibs.length) return
        const ids = sibs.map((s) => s._id)
        ;[ids[i], ids[j]] = [ids[j], ids[i]]
        setItems((prev) =>
            prev.map((t) => (ids.includes(t._id) ? { ...t, order: ids.indexOf(t._id) } : t))
        )
        void run(() => reorderTodos(ids))
    }

    function indent(node: TodoTree) {
        const sibs = siblingsOf(tree, node._id)
        const prev = sibs[sibs.findIndex((s) => s._id === node._id) - 1]
        if (!prev) return
        setCollapsed((c) => {
            const next = new Set(c)
            next.delete(prev._id)
            return next
        })
        void run(() => updateTodo(node._id, { parent: prev._id }))
    }

    function outdent(node: TodoTree) {
        if (!node.parent) return
        const parent = findNode(tree, node.parent)
        void run(() => updateTodo(node._id, { parent: parent?.parent ?? null }))
    }

    function remove(node: TodoTree) {
        const ids = branchIds(node)
        setItems((prev) => prev.filter((t) => !ids.includes(t._id)))
        // The whole branch comes back on undo: same ids, parents and order.
        const deleted = deleteTodo(node._id)
        const subs = ids.length - 1
        undoDelete.track({
            label: subs > 0 ? `${node.text} and ${subs} sub-item${subs > 1 ? 's' : ''}` : node.text,
            deleted,
            onRestored: changed,
        })
        void run(() => deleted)
    }

    /**
     * Move items (with their branches) to `target`. Each item is judged by the
     * day it actually sits on, not the list on screen, so "Bring to today" on
     * today's list works for items left on earlier days. Offers Undo, which puts
     * each item back on the day it came from.
     */
    function moveTo(ids: string[], target: string, openOnly = false) {
        setMoveIds(null)
        const from = new Map<string, string>()
        for (const t of [...items, ...overdue]) if (ids.includes(t._id)) from.set(t._id, t.date)
        const moving = ids.filter((id) => from.has(id) && from.get(id) !== target)
        if (moving.length === 0) return

        // Off the screen straight away: the banner and list don't wait on the server.
        const gone = new Set([...withBranches(items, moving), ...withBranches(overdue, moving)])
        if (target !== date) setItems((prev) => prev.filter((t) => !gone.has(t._id)))
        setOverdue((prev) => prev.filter((t) => !gone.has(t._id)))

        void run(async () => {
            const moved = await moveTodos(moving, target, openOnly)
            if (moved === 0) return
            const label = dayLabel(target, today)
            const where = ['Today', 'Tomorrow', 'Yesterday'].includes(label)
                ? label.toLowerCase()
                : label
            const toastId = toast.showAction({
                message: `Moved ${moved === 1 ? '1 item' : `${moved} items`} to ${where}.`,
                actionLabel: 'Undo',
                onAction: () => {
                    toast.dismissAction(toastId)
                    void run(async () => {
                        const byDay = new Map<string, string[]>()
                        for (const id of moving) {
                            const d = from.get(id)!
                            byDay.set(d, [...(byDay.get(d) ?? []), id])
                        }
                        for (const [d, list] of byDay) await moveTodos(list, d)
                    }, 'Moved back.')
                },
            })
        })
    }

    function menuFor(node: TodoTree, depth: number): MenuEntry[] {
        const sibs = siblingsOf(tree, node._id)
        const i = sibs.findIndex((s) => s._id === node._id)
        const entries: MenuEntry[] = [
            {
                label: 'Add a sub-item',
                icon: 'fa-solid fa-turn-down fa-rotate-270',
                onClick: () => setAddingUnder(node._id),
            },
            {
                label: notesOpen.has(node._id)
                    ? 'Hide notes'
                    : node.notes
                      ? 'Show notes'
                      : 'Add notes',
                icon: 'fa-regular fa-note-sticky',
                onClick: () => toggleSet(setNotesOpen, node._id),
            },
            {
                label: node.flagged ? 'Unstar' : 'Star',
                icon: node.flagged ? 'fa-regular fa-star' : 'fa-solid fa-star',
                onClick: () => void run(() => updateTodo(node._id, { flagged: !node.flagged })),
            },
            'divider',
            {
                label:
                    date === today
                        ? 'Move to tomorrow'
                        : `Move to ${dayLabel(addDays(date, 1), today)}`,
                icon: 'fa-solid fa-arrow-right',
                onClick: () => moveTo([node._id], addDays(date, 1)),
            },
            ...(date < today
                ? [
                      {
                          label: 'Move to today',
                          icon: 'fa-solid fa-arrow-down',
                          onClick: () => moveTo([node._id], today),
                      },
                  ]
                : []),
            {
                label: 'Move to a day…',
                icon: 'fa-regular fa-calendar',
                onClick: () => setMoveIds([node._id]),
            },
            { label: 'Copy', icon: 'fa-regular fa-copy', onClick: () => copy([node]) },
            {
                label: 'Duplicate here',
                icon: 'fa-regular fa-clone',
                onClick: () =>
                    void run(
                        () =>
                            copyTodos(
                                [node._id],
                                node.parent ? { date, parent: node.parent } : { date }
                            ),
                        'Duplicated.'
                    ),
            },
        ]
        if (clip)
            entries.push({
                label: `Paste inside: ${clip.label}`,
                icon: 'fa-regular fa-paste',
                onClick: () => paste(node._id),
            })
        entries.push('divider')
        if (i > 0)
            entries.push({
                label: 'Move up',
                icon: 'fa-solid fa-arrow-up',
                onClick: () => shift(node, -1),
            })
        if (i < sibs.length - 1)
            entries.push({
                label: 'Move down',
                icon: 'fa-solid fa-arrow-down',
                onClick: () => shift(node, 1),
            })
        if (i > 0)
            entries.push({
                label: `Nest under “${sibs[i - 1].text}”`,
                icon: 'fa-solid fa-indent',
                onClick: () => indent(node),
            })
        if (depth > 0)
            entries.push({
                label: 'Move out a level',
                icon: 'fa-solid fa-outdent',
                onClick: () => outdent(node),
            })
        entries.push('divider', {
            label: 'Delete',
            icon: 'fa-regular fa-trash-can',
            danger: true,
            onClick: () => remove(node),
        })
        return entries
    }

    const dayMenu: MenuEntry[] = [
        ...(openRoots.length > 0
            ? [
                  {
                      label: `Move what’s left to ${date === today ? 'tomorrow' : dayLabel(addDays(date, 1), today)}`,
                      icon: 'fa-solid fa-arrow-right',
                      onClick: () =>
                          moveTo(
                              openRoots.map((n) => n._id),
                              addDays(date, 1),
                              true
                          ),
                  },
                  {
                      label: 'Move what’s left to a day…',
                      icon: 'fa-regular fa-calendar',
                      onClick: () => setMoveIds(openRoots.map((n) => n._id)),
                  },
                  {
                      label: 'Copy what’s left',
                      icon: 'fa-regular fa-copy',
                      onClick: () => copy(openRoots),
                  },
              ]
            : []),
        ...(tree.length > 0
            ? [
                  {
                      label: 'Copy the whole list',
                      icon: 'fa-regular fa-copy',
                      onClick: () => copy(tree),
                  },
              ]
            : []),
        ...(doneCount > 0
            ? [
                  'divider' as const,
                  {
                      label: hideDoneOn ? 'Show ticked-off items' : 'Hide ticked-off items',
                      icon: hideDoneOn ? 'fa-regular fa-eye' : 'fa-regular fa-eye-slash',
                      onClick: () => {
                          localStorage.setItem(HIDE_DONE_KEY, hideDoneOn ? '0' : '1')
                          setHideDoneOn(!hideDoneOn)
                      },
                  },
              ]
            : []),
    ]

    const handlers: RowHandlers = {
        date,
        collapsed,
        editingId,
        notesOpen,
        addingUnder,
        onToggle: toggle,
        onCollapse: (id) => toggleSet(setCollapsed, id),
        onToggleNotes: (id) => toggleSet(setNotesOpen, id),
        onEdit: setEditingId,
        onRename: (node, text) => {
            setEditingId(null)
            const t = text.trim()
            if (!t || t === node.text) return
            setItems((prev) => prev.map((x) => (x._id === node._id ? { ...x, text: t } : x)))
            void run(() => updateTodo(node._id, { text: t }))
        },
        onNotes: (node, notes) => {
            if ((node.notes ?? '') === notes.trim()) return
            void run(() => updateTodo(node._id, { notes }))
        },
        onAddChild: (parent, text) => void add(text, parent),
        onCancelAdd: () => setAddingUnder(null),
        onStartAdd: setAddingUnder,
        onKeyCommand: (node, depth, e) => {
            if (e.key === 'Tab') {
                e.preventDefault()
                if (e.shiftKey) {
                    if (depth > 0) outdent(node)
                } else indent(node)
                return true
            }
            return false
        },
        menuFor,
    }

    if (loading)
        return (
            <div className="grid place-items-center py-10">
                <Spinner />
            </div>
        )

    return (
        <div className="flex flex-col">
            {/* Day bar: count, paste, and the day's menu. */}
            <div className="flex min-h-11 items-center gap-3 border-b border-hairline pb-2">
                <p className="flex-1 text-[13px] text-neutral-600">
                    {items.length === 0
                        ? 'Nothing on this day yet.'
                        : open === 0
                          ? `All ${items.length} done.`
                          : `${open} to do${doneCount ? ` · ${doneCount} done` : ''}`}
                </p>
                {clip && (
                    <span className="flex items-center">
                        <button
                            type="button"
                            onClick={() => paste()}
                            title={`Paste ${clip.label}`}
                            className={`${CAPS} flex h-9 max-w-[200px] items-center gap-2 bg-[#f4f4f4] px-3 hover:bg-[#ebebeb]`}
                        >
                            <i className="fa-regular fa-paste text-[12px]" aria-hidden="true" />
                            <span className="truncate normal-case tracking-normal">
                                Paste {clip.label}
                            </span>
                        </button>
                        <button
                            type="button"
                            aria-label="Clear the clipboard"
                            onClick={() => setClip(null)}
                            className="grid h-9 w-8 place-items-center bg-[#f4f4f4] text-neutral-500 hover:bg-[#ebebeb] hover:text-neutral-900"
                        >
                            <i className="fa-solid fa-xmark text-[11px]" aria-hidden="true" />
                        </button>
                    </span>
                )}
                {dayMenu.length > 0 && (
                    <DropdownMenu
                        align="right"
                        size="large"
                        items={dayMenu}
                        trigger={
                            <button
                                type="button"
                                aria-label="List options"
                                className="grid h-9 w-9 place-items-center hover:bg-[#f4f4f4]"
                            >
                                <i
                                    className="fa-solid fa-ellipsis text-[14px]"
                                    aria-hidden="true"
                                />
                            </button>
                        }
                    />
                )}
            </div>

            {/* Left over from earlier days: bring them on to today, all or one by one. */}
            {isToday && showOverdue && overdueRoots.length > 0 && (
                <div className="mt-3 bg-[#f4e9da] text-[#7a4e14]">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2 pl-4 pr-2">
                        <p className="flex-1 text-[14px]">
                            {overdueRoots.length === 1
                                ? '1 to-do left over from an earlier day'
                                : `${overdueRoots.length} to-dos left over from earlier days`}
                        </p>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => setShowOverdueList((v) => !v)}
                                aria-expanded={showOverdueList}
                                className={`${CAPS} ${CONTROL_H} px-[18px] shadow-[inset_0_0_0_1px_#7a4e14] hover:bg-[#ecdcc6]`}
                            >
                                {showOverdueList ? 'Hide' : 'Show'}
                            </button>
                            <button
                                type="button"
                                onClick={() => moveTo(overdueRoots.map((t) => t._id), today)}
                                className={`${CAPS} ${CONTROL_H} bg-[#7a4e14] px-[18px] text-white hover:bg-[#5e3c0f]`}
                            >
                                Bring all to today
                            </button>
                        </div>
                    </div>
                    {showOverdueList && (
                        <ul className="flex flex-col border-t border-[#7a4e14]/20">
                            {overdueRoots.map((t) => {
                                const subs = branchIds(t).length - 1
                                return (
                                    <li
                                        key={t._id}
                                        className="flex min-h-11 items-center gap-3 border-b border-[#7a4e14]/10 pl-4 pr-2 last:border-b-0"
                                    >
                                        <span className={`${CAPS} w-20 shrink-0 text-[10px] opacity-80`}>
                                            {dayLabel(t.date, today)}
                                        </span>
                                        <span className="min-w-0 flex-1 truncate text-[14px]">
                                            {t.text}
                                            {subs > 0 && (
                                                <span className="ml-2 text-[12px] opacity-70">
                                                    +{subs} sub-item{subs > 1 ? 's' : ''}
                                                </span>
                                            )}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => moveTo([t._id], today)}
                                            className={`${CAPS} h-9 shrink-0 px-3 hover:bg-[#ecdcc6]`}
                                        >
                                            Bring
                                        </button>
                                    </li>
                                )
                            })}
                        </ul>
                    )}
                </div>
            )}

            {/* The list. */}
            <ul className="mt-1 flex flex-col">
                {shown.map((node) => (
                    <TodoRow key={node._id} node={node} depth={0} h={handlers} />
                ))}
            </ul>
            {hideDoneOn && doneCount > 0 && (
                <p className="px-1 pt-2 text-[12px] text-neutral-500">
                    {doneCount} ticked off and hidden.
                </p>
            )}

            {/* Add. Paste several lines to add several; indent a line to nest it. */}
            <div className="mt-3 flex items-start gap-2 border-b border-neutral-300 pb-1 focus-within:border-neutral-900">
                <i
                    className="fa-solid fa-plus mt-[13px] w-9 text-center text-[12px] text-neutral-500"
                    aria-hidden="true"
                />
                <textarea
                    ref={addRef}
                    rows={1}
                    value={newText}
                    onChange={(e) => setNewText(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault()
                            const t = newText
                            setNewText('')
                            void add(t, null)
                        }
                    }}
                    onPaste={(e) => {
                        const text = e.clipboardData.getData('text')
                        if (text.includes('\n')) {
                            e.preventDefault()
                            void add(text, null)
                        }
                    }}
                    placeholder="Add a to-do…"
                    aria-label="Add a to-do"
                    className="min-h-10 flex-1 resize-none bg-transparent py-2.5 text-[15px] outline-none placeholder:text-neutral-500"
                />
                {newText.trim() && (
                    <BarButton
                        solid
                        onClick={() => {
                            const t = newText
                            setNewText('')
                            void add(t, null)
                        }}
                    >
                        Add
                    </BarButton>
                )}
            </div>
            <p className="mt-2 hidden text-[12px] text-neutral-500 sm:block">
                Enter to add · paste a list to add each line · Tab on an item to nest it
            </p>

            <Modal
                open={!!moveIds}
                onClose={() => setMoveIds(null)}
                title="Move to a day"
                size="sm"
            >
                {moveIds && (
                    <MovePicker
                        date={date}
                        today={today}
                        onPick={(d) => moveTo(moveIds, d, moveIds.length > 1)}
                    />
                )}
            </Modal>
        </div>
    )
}

function toggleSet(set: (fn: (s: Set<string>) => Set<string>) => void, id: string) {
    set((s) => {
        const next = new Set(s)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
    })
}

function MovePicker({
    date,
    today,
    onPick,
}: {
    date: string
    today: string
    onPick: (date: string) => void
}) {
    const quick = [
        ...(date !== today ? [{ label: 'Today', date: today }] : []),
        { label: 'Tomorrow', date: addDays(today, 1) },
        { label: 'Next Monday', date: nextMonday(today) },
        { label: 'In a week', date: addDays(date, 7) },
    ].filter((q, i, all) => all.findIndex((x) => x.date === q.date) === i && q.date !== date)
    return (
        <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-2">
                {quick.map((q) => (
                    <BarButton key={q.label} onClick={() => onPick(q.date)}>
                        {q.label}
                    </BarButton>
                ))}
            </div>
            <div className="flex flex-col gap-1.5">
                <span className="text-[13px] text-neutral-600">Or pick a day</span>
                <DatePicker value={null} onChange={(v) => typeof v === 'string' && onPick(v)} />
            </div>
        </div>
    )
}

// ─── A row ───────────────────────────────────────────────────────────────────

interface RowHandlers {
    date: string
    collapsed: Set<string>
    editingId: string | null
    notesOpen: Set<string>
    addingUnder: string | null
    onToggle: (node: TodoTree) => void
    onCollapse: (id: string) => void
    onToggleNotes: (id: string) => void
    onEdit: (id: string | null) => void
    onRename: (node: TodoTree, text: string) => void
    onNotes: (node: TodoTree, notes: string) => void
    onAddChild: (parent: string, text: string) => void
    onCancelAdd: () => void
    onStartAdd: (id: string) => void
    onKeyCommand: (node: TodoTree, depth: number, e: KeyboardEvent) => boolean
    menuFor: (node: TodoTree, depth: number) => MenuEntry[]
}

function TodoRow({ node, depth, h }: { node: TodoTree; depth: number; h: RowHandlers }) {
    const hasKids = node.children.length > 0
    const isCollapsed = h.collapsed.has(node._id)
    const editing = h.editingId === node._id
    const showNotes = h.notesOpen.has(node._id)
    const progress = hasKids ? branchProgress(node) : null
    const [draft, setDraft] = useState(node.text)
    const [notes, setNotes] = useState(node.notes ?? '')
    const [childText, setChildText] = useState('')

    return (
        <li>
            <div
                tabIndex={0}
                onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return
                    if (h.onKeyCommand(node, depth, e)) return
                    if (e.key === ' ') {
                        e.preventDefault()
                        h.onToggle(node)
                    } else if (e.key === 'Enter') {
                        e.preventDefault()
                        setDraft(node.text)
                        h.onEdit(node._id)
                    }
                }}
                className="group flex min-h-11 items-start gap-1 border-b border-hairline outline-none focus-visible:bg-[#f7f7f7]"
                style={{ paddingLeft: depth * 28 }}
            >
                {/* Collapse (only when there's something to fold). */}
                <button
                    type="button"
                    onClick={() => hasKids && h.onCollapse(node._id)}
                    aria-label={
                        hasKids ? (isCollapsed ? 'Show sub-items' : 'Hide sub-items') : undefined
                    }
                    aria-hidden={!hasKids}
                    tabIndex={hasKids ? 0 : -1}
                    className={`grid h-11 w-5 shrink-0 place-items-center text-neutral-500 ${hasKids ? 'hover:text-neutral-900' : 'pointer-events-none opacity-0'}`}
                >
                    <i
                        className={`fa-solid fa-chevron-down text-[10px] transition-transform ${isCollapsed ? '-rotate-90' : ''}`}
                        aria-hidden="true"
                    />
                </button>

                <button
                    type="button"
                    aria-label={
                        node.done ? `Mark “${node.text}” as not done` : `Tick off “${node.text}”`
                    }
                    aria-pressed={node.done}
                    onClick={() => h.onToggle(node)}
                    className="grid h-11 w-9 shrink-0 place-items-center"
                >
                    {node.done ? (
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
                            onBlur={() => h.onRename(node, draft)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') h.onRename(node, draft)
                                if (e.key === 'Escape') h.onEdit(null)
                            }}
                            aria-label="Edit to-do"
                            className="-my-1 w-full border-b border-neutral-900 bg-transparent py-1 text-[15px] outline-none"
                        />
                    ) : (
                        <button
                            type="button"
                            onClick={() => {
                                setDraft(node.text)
                                h.onEdit(node._id)
                            }}
                            className={`block w-full text-left text-[15px] leading-[1.45] ${node.done ? 'text-neutral-500 line-through decoration-neutral-400' : 'text-neutral-900'}`}
                        >
                            {node.flagged && (
                                <i
                                    className="fa-solid fa-star mr-1.5 text-[11px] text-[#b08410]"
                                    aria-label="Starred"
                                />
                            )}
                            {node.text}
                        </button>
                    )}
                    {/* Small facts under the text. */}
                    {(progress || node.rolled > 0 || (node.notes && !showNotes)) && !editing && (
                        <p className="mt-0.5 flex flex-wrap gap-x-3 text-[12px] text-neutral-500">
                            {progress && (
                                <span>
                                    {progress.done}/{progress.total} sub-items
                                </span>
                            )}
                            {node.rolled > 0 && (
                                <span title="Times moved on to a later day">
                                    <i
                                        className="fa-solid fa-forward mr-1 text-[10px]"
                                        aria-hidden="true"
                                    />
                                    Moved on {node.rolled}×
                                </span>
                            )}
                            {node.notes && !showNotes && (
                                <button
                                    type="button"
                                    onClick={() => h.onToggleNotes(node._id)}
                                    className="truncate hover:text-neutral-900"
                                >
                                    <i
                                        className="fa-regular fa-note-sticky mr-1 text-[10px]"
                                        aria-hidden="true"
                                    />
                                    {node.notes.split('\n')[0]}
                                </button>
                            )}
                        </p>
                    )}
                    {showNotes && (
                        <textarea
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            onBlur={() => h.onNotes(node, notes)}
                            placeholder="Notes…"
                            rows={Math.max(2, notes.split('\n').length)}
                            className="mt-2 w-full resize-y bg-[#f7f7f7] px-3 py-2 text-[14px] outline-none focus:shadow-[inset_0_0_0_1px_#111111]"
                        />
                    )}
                </div>

                {/* Actions: sub-item and menu, quiet until hovered on wide screens with a mouse (always shown on touch). */}
                <button
                    type="button"
                    aria-label="Add a sub-item"
                    title="Add a sub-item"
                    onClick={() => h.onStartAdd(node._id)}
                    className="grid h-11 w-9 shrink-0 place-items-center text-neutral-500 hover:text-neutral-900 sm:pointer-fine:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
                >
                    <i className="fa-solid fa-plus text-[12px]" aria-hidden="true" />
                </button>
                <DropdownMenu
                    align="right"
                    size="large"
                    items={h.menuFor(node, depth)}
                    trigger={
                        <button
                            type="button"
                            aria-label={`Options for “${node.text}”`}
                            className="grid h-11 w-9 shrink-0 place-items-center text-neutral-500 hover:text-neutral-900 sm:pointer-fine:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
                        >
                            <i className="fa-solid fa-ellipsis text-[14px]" aria-hidden="true" />
                        </button>
                    }
                />
            </div>

            {(hasKids || h.addingUnder === node._id) && !isCollapsed && (
                <ul>
                    {node.children.map((c) => (
                        <TodoRow key={c._id} node={c} depth={depth + 1} h={h} />
                    ))}
                </ul>
            )}
            {h.addingUnder === node._id && (
                <div
                    className="flex items-center gap-2 border-b border-hairline"
                    style={{ paddingLeft: (depth + 1) * 28 + 20 }}
                >
                    <i
                        className="fa-solid fa-plus w-9 text-center text-[11px] text-neutral-500"
                        aria-hidden="true"
                    />
                    <input
                        autoFocus
                        value={childText}
                        onChange={(e) => setChildText(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && childText.trim()) {
                                h.onAddChild(node._id, childText)
                                setChildText('')
                            }
                            if (e.key === 'Escape') h.onCancelAdd()
                        }}
                        onBlur={() => !childText.trim() && h.onCancelAdd()}
                        placeholder={`Sub-item of “${node.text}”…`}
                        aria-label={`Add a sub-item to “${node.text}”`}
                        className="h-11 flex-1 bg-transparent text-[14px] outline-none placeholder:text-neutral-500"
                    />
                </div>
            )}
        </li>
    )
}
