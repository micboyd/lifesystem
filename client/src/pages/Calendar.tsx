import { useEffect, useLayoutEffect, useMemo, useState, useCallback, useRef } from 'react'
import Input from '../components/Input'
import { useSearchParams } from 'react-router-dom'
import {
    MONTHS,
    WEEKDAYS,
    WEEKDAYS_LONG,
    PERIODS,
    daysInMonth,
    dateKey,
    eventCoversSlot,
    isPartPast,
    todayKey,
    addDays,
    addMonths,
    formatMonthYear,
    formatDateLong,
    parseDateKey,
    monthKey,
    monthKeyOf,
} from '../lib/calendar'
import {
    listEvents,
    createEvent,
    updateEvent,
    updateEventOccurrence,
    deleteEvent,
    type EventInput,
} from '../services/events'
import { listBirthdays } from '../services/birthdays'
import { listStatuses } from '../services/dayStatus'
import { listReminders } from '../services/reminders'
import { listMonthNotes } from '../services/monthNotes'
import { listBlocks } from '../services/blocks'
import BlockBandRow from '../components/blocks/BlockBandRow'
import BlockPanels, { type BlockPanel } from '../components/blocks/BlockPanels'
import { listRows, createRow, updateRow, deleteRow, listValues, setValue } from '../services/totals'
import { useUndoDelete } from '../context/UndoDeleteContext'
import { useAuth } from '../context/AuthContext'
import { useCalendars } from '../context/CalendarsContext'
import { useCalendarFilters } from '../components/useCalendarFilters'
import { DAY_STATUS_OPTIONS } from '../types'
import type { Block, Event, Part, DayStatus, TotalRow, Reminder, MonthNote, Birthday } from '../types'
import type { CalendarRow } from '../lib/calendarFilters'
import ConfirmModal from '../components/ConfirmModal'
import EventDetailModal from '../components/calendar/EventDetailModal'
import EventEditor from '../components/calendar/EventEditor'
import EventStack from '../components/calendar/EventStack'
import EventPickerModal from '../components/calendar/EventPickerModal'
import DeleteRecurringEventDialog, {
    type DeleteScope,
} from '../components/calendar/DeleteRecurringEventDialog'
import EditRecurringEventDialog, {
    type EditScope,
} from '../components/calendar/EditRecurringEventDialog'
import MonthView from '../components/calendar/MonthView'
import MonthFlags from '../components/calendar/MonthFlags'
import AlcoholTab, { alcoholEventsInMonth } from '../components/calendar/AlcoholTab'
import MonthNoteEditor from '../components/calendar/MonthNoteEditor'
import { ArrowButton, BackLink, BarButton, Eyebrow, IconButton } from '../components/Blok'
import CalendarFilterBar from '../components/calendar/CalendarFilterBar'
import HiddenCalendarDots from '../components/calendar/HiddenCalendarDots'
import Drawer from '../components/Drawer'
import CalendarExportDrawer from '../components/calendar/CalendarExportDrawer'
import DayStatusSection from '../components/calendar/DayStatusSection'
import BirthdaysDaySection from '../components/calendar/BirthdaysDaySection'
import DayMarkers from '../components/calendar/DayMarkers'
import RemindersDaySection from '../components/reminders/RemindersDaySection'
import { MonthSkeleton, YearSkeleton } from '../components/calendar/CalendarSkeleton'
import { PAST_BLOCK } from '../lib/eventColors'
import TimeboxDay from '../components/timebox/TimeboxDay'
import TodoDayList from '../components/todos/TodoDayList'
import { todoSummary } from '../services/todos'
import { useDataVersion } from '../context/DataSyncContext'

type CalendarView = 'Month' | 'Year' | 'Day'
const VIEWS: CalendarView[] = ['Year', 'Month', 'Day']

function getRange(view: CalendarView, focusDate: string): { from: string; to: string } {
    if (view === 'Day') return { from: focusDate, to: focusDate }
    if (view === 'Month') {
        const { year, month } = parseDateKey(focusDate)
        const last = new Date(year, month + 1, 0).getDate()
        return {
            from: `${year}-${String(month + 1).padStart(2, '0')}-01`,
            to: `${year}-${String(month + 1).padStart(2, '0')}-${String(last).padStart(2, '0')}`,
        }
    }
    // Year
    const year = focusDate.slice(0, 4)
    return { from: `${year}-01-01`, to: `${year}-12-31` }
}

/** Whole-day distance from start to end (0 for a same-day event). */
function daySpan(start: string, end: string): number {
    const a = new Date(start + 'T00:00:00')
    const b = new Date(end + 'T00:00:00')
    return Math.round((b.getTime() - a.getTime()) / 86_400_000)
}

function navigate(view: CalendarView, focusDate: string, delta: number): string {
    if (view === 'Day') return addDays(focusDate, delta)
    if (view === 'Month') return addMonths(focusDate, delta)
    // Year
    const { year, month, day } = parseDateKey(focusDate)
    return dateKey(year + delta, month, day)
}

function getTitle(view: CalendarView, focusDate: string): string {
    if (view === 'Day') return formatDateLong(focusDate)
    return view === 'Year' ? focusDate.slice(0, 4) : formatMonthYear(focusDate)
}

/** "This week", "Next month", "Last year", "In 3 months", "2 years ago" — the focused period against today. */
function relativeLabel(view: CalendarView, focusDate: string): string {
    const tk = todayKey()
    if (view === 'Day') {
        if (focusDate === tk) return 'Today'
        if (focusDate === addDays(tk, 1)) return 'Tomorrow'
        if (focusDate === addDays(tk, -1)) return 'Yesterday'
        const d = parseDateKey(focusDate)
        return `${WEEKDAYS_LONG[new Date(d.year, d.month, d.day).getDay()]} ${d.day} ${MONTHS[d.month]}`
    }
    const f = parseDateKey(focusDate)
    const t = parseDateKey(tk)
    const diff = view === 'Month' ? (f.year - t.year) * 12 + (f.month - t.month) : f.year - t.year
    const unit = view.toLowerCase()
    if (diff === 0) return `This ${unit}`
    if (diff === 1) return `Next ${unit}`
    if (diff === -1) return `Last ${unit}`
    return diff > 0 ? `In ${diff} ${unit}s` : `${-diff} ${unit}s ago`
}

/** The /calendar page. */
export default function Calendar() {
    return <CalendarBody />
}

/**
 * The whole calendar: header, Year/Month views, drawers and export. The page
 * renders it as-is; the top bar's Quick calendar renders it `embedded` inside
 * an overlay, where it ignores the page's ?date link and isn't a <main>.
 */
export function CalendarBody({ embedded = false }: { embedded?: boolean } = {}) {
    const today = new Date()
    const { user } = useAuth()
    const { byId: calendarsById, setVisible } = useCalendars()
    const { types: hiddenTypes, rows: hiddenRows, blocks: showBlocks } = useCalendarFilters()
    // ?date=YYYY-MM-DD (from the dashboard's "Open day") opens that day's month;
    // ?view=day opens the day itself (today when no date is given).
    const [searchParams] = useSearchParams()
    const dateParam = embedded ? null : searchParams.get('date')
    const linkedDate = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : null
    const dayLink = !embedded && searchParams.get('view') === 'day'
    const [view, setView] = useState<CalendarView>(dayLink ? 'Day' : linkedDate ? 'Month' : 'Year')
    const [showPastMonths, setShowPastMonths] = useState(false)
    // Where the Day view's back link returns to: the view the day was opened from.
    const [backView, setBackView] = useState<Exclude<CalendarView, 'Day'>>('Month')
    const [focusDate, setFocusDate] = useState(linkedDate ?? todayKey())
    const [events, setEvents] = useState<Event[]>([])
    const [statuses, setStatuses] = useState<DayStatus[]>([])
    const [reminders, setReminders] = useState<Reminder[]>([])
    const [birthdays, setBirthdays] = useState<Birthday[]>([])
    const [monthNotes, setMonthNotes] = useState<MonthNote[]>([])
    const [blocks, setBlocks] = useState<Block[]>([])
    const [blockPanel, setBlockPanel] = useState<BlockPanel | null>(null)
    const blocksVersion = useDataVersion('blocks')
    const [rows, setRows] = useState<TotalRow[]>([])
    const [values, setValues] = useState<Record<string, number>>({})
    const [detailEvent, setDetailEvent] = useState<Event | null>(null)
    const [pickerEvents, setPickerEvents] = useState<Event[] | null>(null)
    const [editingEvent, setEditingEvent] = useState<Event | null>(null)
    const [scopeEvent, setScopeEvent] = useState<Event | null>(null)
    // Non-recurring event awaiting confirmation of a right-click delete.
    const [confirmDeleteEvent, setConfirmDeleteEvent] = useState<Event | null>(null)
    // A pending save of a recurring event, held while the this-one / whole-series
    // chooser is open. Applied once the user picks a scope.
    const [editScopeInput, setEditScopeInput] = useState<EventInput | null>(null)
    const [editorOpen, setEditorOpen] = useState(false)
    const [defaultSlot, setDefaultSlot] = useState<{ date: string; part: Part } | null>(null)
    const [saving, setSaving] = useState(false)
    const [conflict, setConflict] = useState(false)
    // Day whose leave/holiday is being edited in the drawer (Year-view Leave row).
    const [leaveDate, setLeaveDate] = useState<string | null>(null)
    // Day whose reminders are being edited in the drawer.
    const [reminderDate, setReminderDate] = useState<string | null>(null)
    // Day whose to-do list is open in the drawer.
    const [todoDate, setTodoDate] = useState<string | null>(null)
    // Open / total to-dos on the Day view's day, for its button.
    const [dayTodos, setDayTodos] = useState<{ date: string; open: number; total: number } | null>(null)
    const todosVersion = useDataVersion('todos')
    // Day whose birthdays are being listed in the drawer.
    const [birthdayDate, setBirthdayDate] = useState<string | null>(null)
    // Event copied via a chip's copy icon, ready to paste into an empty slot.
    const [copiedEvent, setCopiedEvent] = useState<Event | null>(null)
    // Month flag being edited. `note: null` with a month set means "create one
    // starting here"; the whole thing null means the editor is closed.
    const [exportOpen, setExportOpen] = useState(false)
    const [noteEdit, setNoteEdit] = useState<{ note: MonthNote | null; month: string } | null>(null)

    // ── Totals cell selection + in-app copy buffer ──
    const [selection, setSelection] = useState<CellSel | null>(null)
    const [clipboard, setClipboard] = useState<(number | null)[][] | null>(null)
    const [dragging, setDragging] = useState(false)
    const dragAnchor = useRef<{ month: number; r: number; d: number } | null>(null)
    // Always-current handle to the value setter, so the copy/paste callbacks
    // don't need it in their dependency lists.
    const onSetValueRef = useRef<(rowId: string, date: string, value: number | null) => void>(
        () => {}
    )

    const isToday = focusDate === todayKey()
    const title = getTitle(view, focusDate)
    const { from, to } = getRange(view, focusDate)

    // Totals are a Year-view-only feature gated behind a user setting.
    const totalsOn = !!user?.settings?.showTotals && view === 'Year'

    // The range whose data is on screen. Until the current range's first fetch
    // lands we show a skeleton; later reloads of the same range (after an edit)
    // keep the grid up instead of flashing it.
    const rangeKey = `${from}|${to}`
    const [loadedKey, setLoadedKey] = useState<string | null>(null)
    const latestKey = useRef(rangeKey)
    latestKey.current = rangeKey
    const loading = loadedKey !== rangeKey

    const reload = useCallback(() => {
        const key = `${from}|${to}`
        Promise.all([
            listEvents(from, to),
            listStatuses(from, to),
            listBirthdays(),
            listReminders(from, to),
            listMonthNotes(monthKeyOf(from), monthKeyOf(to)),
            // Only a label over the grid: if it fails, the calendar still loads.
            listBlocks(from, to).catch(() => []),
        ])
            .then(([evts, sts, bdays, rems, notes, blks]) => {
                // A quicker click on to another month/year wins; drop stale replies.
                if (latestKey.current !== key) return
                setEvents(evts as Event[])
                setStatuses(sts)
                setBirthdays(bdays)
                setReminders(rems)
                setMonthNotes(notes)
                setBlocks(blks)
                setLoadedKey(key)
            })
            .catch(() => {
                if (latestKey.current !== key) return
                setLoadedKey(key)
                setEvents([])
                setStatuses([])
                setBirthdays([])
                setReminders([])
                setMonthNotes([])
                setBlocks([])
            })

        if (totalsOn) {
            Promise.all([listRows(), listValues(from, to)])
                .then(([rs, vs]) => {
                    setRows(rs)
                    setValues(Object.fromEntries(vs.map((v) => [`${v.row}:${v.date}`, v.value])))
                })
                .catch(() => {
                    setRows([])
                    setValues({})
                })
        } else {
            setRows([])
            setValues({})
        }
    }, [from, to, totalsOn])

    useEffect(() => {
        reload()
    }, [reload, blocksVersion])

    // Undo-delete. An undo can land after the view has moved to another month,
    // so it reloads whatever range is showing by then.
    const undoDelete = useUndoDelete()
    const reloadRef = useRef(reload)
    reloadRef.current = reload

    useEffect(() => {
        if (view !== 'Day') return
        let live = true
        todoSummary(focusDate)
            .then((s) => live && setDayTodos({ date: s.date, open: s.open, total: s.total }))
            .catch(() => live && setDayTodos(null))
        return () => {
            live = false
        }
    }, [view, focusDate, todosVersion])

    // ── Totals handlers ──
    async function handleSetValue(rowId: string, date: string, value: number | null) {
        const key = `${rowId}:${date}`
        setValues((prev) => {
            const next = { ...prev }
            if (value === null) delete next[key]
            else next[key] = value
            return next
        })
        try {
            await setValue(rowId, date, value)
        } catch {
            reload()
        }
    }

    async function handleAddRow(name: string, granularity: 'daily' | 'weekly' = 'daily') {
        const row = await createRow(name, granularity)
        setRows((prev) => [...prev, row])
    }

    async function handleRenameRow(id: string, name: string) {
        const row = await updateRow(id, { name })
        setRows((prev) => prev.map((r) => (r._id === id ? row : r)))
    }

    async function handleChangeGranularity(id: string, granularity: 'daily' | 'weekly') {
        const row = await updateRow(id, { granularity })
        setRows((prev) => prev.map((r) => (r._id === id ? row : r)))
    }

    async function handleDeleteRow(id: string) {
        const row = rows.find((r) => r._id === id)
        setRows((prev) => prev.filter((r) => r._id !== id))
        setValues((prev) => {
            const next: Record<string, number> = {}
            for (const [k, v] of Object.entries(prev)) if (!k.startsWith(`${id}:`)) next[k] = v
            return next
        })
        const deleted = deleteRow(id)
        if (row) undoDelete.track({ label: row.name, deleted, onRestored: () => reloadRef.current() })
        await deleted
    }

    // Editing an existing recurring event first asks whether the change applies
    // to this occurrence or the whole series; everything else saves straight away.
    function handleSave(input: EventInput) {
        if (editingEvent?.recurrence) {
            setEditScopeInput(input)
            return
        }
        void commitSave(input, 'series')
    }

    async function commitSave(input: EventInput, scope: EditScope) {
        setEditScopeInput(null)
        setSaving(true)
        setConflict(false)
        try {
            if (!editingEvent) {
                await createEvent(input)
            } else if (scope === 'instance') {
                // Detach just this occurrence into its own standalone event.
                await updateEventOccurrence(editingEvent._id, editingEvent.startDate, input)
            } else {
                await updateEvent(editingEvent._id, input)
            }
            reload()
            setEditorOpen(false)
            setEditingEvent(null)
            setDefaultSlot(null)
        } catch (err: unknown) {
            if ((err as { response?: { status?: number } })?.response?.status === 409)
                setConflict(true)
        } finally {
            setSaving(false)
        }
    }

    async function removeEvent(event: Event, scope: DeleteScope) {
        setSaving(true)
        try {
            // 'instance' records the occurrence's date as an exception; 'series'
            // (and any non-recurring event) deletes the master document outright.
            const deleted = deleteEvent(event._id, scope === 'instance' ? event.startDate : undefined)
            undoDelete.track({
                label: event.recurrence && scope === 'instance' ? `${event.title} on this day` : event.title,
                deleted,
                onRestored: () => reloadRef.current(),
            })
            await deleted
            reload()
            setEditorOpen(false)
            setEditingEvent(null)
            setScopeEvent(null)
            setDetailEvent(null)
        } finally {
            setSaving(false)
        }
    }

    // Delete requested from an event's right-click menu. Recurring events go
    // straight to the this-one / whole-series chooser; anything else asks for a
    // plain confirmation first, since a context-menu click is easy to misfire.
    function requestDeleteEvent(event: Event) {
        if (event.recurrence) {
            setScopeEvent(event)
            return
        }
        setConfirmDeleteEvent(event)
    }

    async function handleDelete() {
        if (!editingEvent) return
        // Recurring events offer a this-one / whole-series choice; others delete directly.
        if (editingEvent.recurrence) {
            setScopeEvent(editingEvent)
            return
        }
        await removeEvent(editingEvent, 'series')
    }

    function openEdit(event: Event) {
        setDetailEvent(null)
        setEditingEvent(event)
        setEditorOpen(true)
        setConflict(false)
    }

    // Duplicate the copied event into the target slot, preserving its day span
    // and remaining details. Recurrence is dropped — a paste is a one-off copy.
    async function pasteEvent(date: string, part: Part) {
        if (!copiedEvent) return
        const src = copiedEvent
        const span = daySpan(src.startDate, src.endDate)
        const input: EventInput = {
            calendar: src.calendar,
            title: src.title,
            notes: src.notes,
            location: src.location,
            eventType: src.eventType,
            allDay: src.allDay,
            time: src.time,
            startDate: date,
            startPart: part,
            endDate: addDays(date, span),
            // Single-slot events collapse onto the target part; multi-part spans
            // keep their original ending shape.
            endPart: span === 0 ? part : src.endPart,
            ignoreClash: src.ignoreClash,
            alcohol: src.alcohol,
        }
        setSaving(true)
        try {
            await createEvent(input)
        } catch (err: unknown) {
            // The user deliberately pasted here — if it clashes, force it through
            // rather than dropping the paste silently.
            if ((err as { response?: { status?: number } })?.response?.status === 409) {
                try {
                    await createEvent({ ...input, ignoreClash: true })
                } catch {
                    /* give up quietly */
                }
            }
        } finally {
            setSaving(false)
            reload()
        }
    }

    // ── Totals cell selection ──
    // Begin a selection (single cell) and record the drag anchor.
    const startCell = useCallback((month: number, r: number, d: number) => {
        dragAnchor.current = { month, r, d }
        setSelection({ month, rowStart: r, rowEnd: r, dayStart: d, dayEnd: d })
    }, [])

    // Extend the selection while the mouse is held; clears native text selection.
    const extendCell = useCallback((month: number, r: number, d: number) => {
        const a = dragAnchor.current
        if (!a || a.month !== month) return
        setDragging(true)
        window.getSelection()?.removeAllRanges()
        ;(document.activeElement as HTMLElement | null)?.blur?.()
        setSelection({
            month,
            rowStart: Math.min(a.r, r),
            rowEnd: Math.max(a.r, r),
            dayStart: Math.min(a.d, d),
            dayEnd: Math.max(a.d, d),
        })
    }, [])

    // Keep the value-setter ref pointing at the latest closure.
    useEffect(() => {
        onSetValueRef.current = handleSetValue
    })

    // End any drag on mouse release anywhere.
    useEffect(() => {
        function up() {
            dragAnchor.current = null
            setDragging(false)
        }
        window.addEventListener('mouseup', up)
        return () => window.removeEventListener('mouseup', up)
    }, [])

    // Clicking anywhere outside the totals cells clears the selection. Only
    // listens while a selection exists; the mousedown that creates one happens
    // before this re-attaches, so it never clears itself.
    useEffect(() => {
        if (!selection) return
        function onDown(e: MouseEvent) {
            const target = e.target as HTMLElement | null
            if (target?.closest('[data-totals-cell]')) return
            setSelection(null)
        }
        document.addEventListener('mousedown', onDown)
        return () => document.removeEventListener('mousedown', onDown)
    }, [selection])

    // A stale selection from another month/year is meaningless after navigating.
    useEffect(() => {
        setSelection(null)
    }, [focusDate, view])

    const copySelection = useCallback(() => {
        if (!selection) return
        const year = parseInt(focusDate.slice(0, 4))
        const { month, rowStart, rowEnd, dayStart, dayEnd } = selection
        const block: (number | null)[][] = []
        for (let r = rowStart; r <= rowEnd; r++) {
            const row = rows[r]
            if (!row) continue
            const line: (number | null)[] = []
            for (let d = dayStart; d <= dayEnd; d++) {
                line.push(values[`${row._id}:${cellDate(row, year, month, d)}`] ?? null)
            }
            block.push(line)
        }
        if (block.length) setClipboard(block)
    }, [selection, rows, values, focusDate])

    const pasteSelection = useCallback(() => {
        if (!selection || !clipboard) return
        const year = parseInt(focusDate.slice(0, 4))
        const { month, rowStart, rowEnd, dayStart, dayEnd } = selection
        const monthDays = daysInMonth(year, month)
        const clipRows = clipboard.length
        const clipCols = clipboard[0]?.length ?? 0
        if (!clipRows || !clipCols) return
        // Fill the larger of the copied block and the target selection, tiling
        // the block when the selection is bigger (Excel-style fill). A 1×1
        // selection just stamps the whole block at that anchor.
        const outRows = Math.max(rowEnd - rowStart + 1, clipRows)
        const outCols = Math.max(dayEnd - dayStart + 1, clipCols)
        for (let i = 0; i < outRows; i++) {
            const row = rows[rowStart + i]
            if (!row) continue
            for (let j = 0; j < outCols; j++) {
                const dayIndex = dayStart + j
                if (dayIndex >= monthDays) continue
                const val = clipboard[i % clipRows][j % clipCols]
                onSetValueRef.current(row._id, cellDate(row, year, month, dayIndex), val)
            }
        }
        // Move the selection to cover the filled block.
        setSelection({
            month,
            rowStart,
            rowEnd: Math.min(rowStart + outRows - 1, rows.length - 1),
            dayStart,
            dayEnd: Math.min(dayStart + outCols - 1, monthDays - 1),
        })
    }, [selection, clipboard, rows, focusDate])

    const clearSelectionValues = useCallback(() => {
        if (!selection) return
        const year = parseInt(focusDate.slice(0, 4))
        const { month, rowStart, rowEnd, dayStart, dayEnd } = selection
        const monthDays = daysInMonth(year, month)
        for (let r = rowStart; r <= rowEnd; r++) {
            const row = rows[r]
            if (!row) continue
            for (let d = dayStart; d <= Math.min(dayEnd, monthDays - 1); d++) {
                onSetValueRef.current(row._id, cellDate(row, year, month, d), null)
            }
        }
    }, [selection, rows, focusDate])

    useEffect(() => {
        if (!totalsOn) return
        function onKey(e: KeyboardEvent) {
            if (!selection) return
            const mod = e.ctrlKey || e.metaKey
            const tag = (document.activeElement?.tagName ?? '').toUpperCase()
            const inInput = tag === 'INPUT' || tag === 'TEXTAREA'
            if (mod && (e.key === 'c' || e.key === 'C')) {
                e.preventDefault()
                copySelection()
            } else if (mod && (e.key === 'v' || e.key === 'V')) {
                e.preventDefault()
                pasteSelection()
            } else if (e.key === 'Escape') {
                setSelection(null)
            } else if ((e.key === 'Delete' || e.key === 'Backspace') && !inInput) {
                e.preventDefault()
                clearSelectionValues()
            }
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
    }, [totalsOn, selection, copySelection, pasteSelection, clearSelectionValues])

    // An event is drawn when its calendar is visible. Events with no calendar
    // aren't a layer you manage, so they're always shown.
    const onVisibleCalendar = useCallback(
        (event: Event) => {
            if (!event.calendar) return true
            return calendarsById.get(event.calendar)?.visible ?? true
        },
        [calendarsById]
    )

    // …and when its category hasn't been filtered out in the toolbar.
    const isShown = useCallback(
        (event: Event) => onVisibleCalendar(event) && !hiddenTypes.has(event.eventType),
        [onVisibleCalendar, hiddenTypes]
    )

    const visibleEvents = useMemo(() => events.filter(isShown), [events, isShown])

    // Everything on a hidden layer, indexed by every date it touches, so each
    // day cell can show a presence dot without re-scanning the whole list.
    // Only layer-hidden events count: a dot promises that turning the layer
    // back on reveals something, which isn't true if the type is filtered too.
    const hiddenByDate = useMemo(() => {
        const map = new Map<string, Event[]>()
        for (const event of events) {
            if (onVisibleCalendar(event) || hiddenTypes.has(event.eventType)) continue
            for (let d = event.startDate; d <= event.endDate; d = addDays(d, 1)) {
                const bucket = map.get(d)
                if (bucket) bucket.push(event)
                else map.set(d, [event])
            }
        }
        return map
    }, [events, onVisibleCalendar, hiddenTypes])

    // Hiding the Leave row hides leave everywhere it's drawn, so the statuses are
    // withheld rather than each view being told about the filter separately.
    const visibleStatuses = useMemo(
        () => (hiddenRows.has('leave') ? [] : statuses),
        [statuses, hiddenRows]
    )

    // Birthdays keyed by their MM-DD, so any year in view can look up a day's
    // birthdays without expanding them into per-year rows.
    const birthdaysByDay = useMemo(() => {
        const map = new Map<string, Birthday[]>()
        for (const b of birthdays) {
            const bucket = map.get(b.date)
            if (bucket) bucket.push(b)
            else map.set(b.date, [b])
        }
        return map
    }, [birthdays])

    const revealCalendar = useCallback(
        (calendarId: string) => void setVisible(calendarId, true),
        [setVisible]
    )

    /** A day number, in the year or month view, opens that day's timebox. */
    const openDay = (date: string) => {
        if (view !== 'Day') setBackView(view)
        setFocusDate(date)
        setView('Day')
    }

    const sharedProps = {
        focusDate,
        events: visibleEvents,
        statuses: visibleStatuses,
        hiddenRows,
        reminders,
        today,
        hiddenByDate,
        birthdaysByDay,
        onRevealCalendar: revealCalendar,
        onOpenDay: openDay,
        onOpenReminders: (date: string) => setReminderDate(date),
        onOpenBirthdays: (date: string) => setBirthdayDate(date),
        // Adding an event from a slot opens the editor in place.
        onOpenPart: (date: string, part: Part) => {
            setEditingEvent(null)
            setEditorOpen(true)
            setDefaultSlot({ date, part })
        },
        onEventClick: (event: Event) => setDetailEvent(event),
        onPickEvents: (evts: Event[]) => setPickerEvents(evts),
        onCopyEvent: (event: Event) => setCopiedEvent(event),
        onDeleteEvent: requestDeleteEvent,
        onPasteEvent: pasteEvent,
        canPaste: !!copiedEvent,
        onCreateEvent: (date: string) => {
            setEditingEvent(null)
            setEditorOpen(true)
            setDefaultSlot({ date, part: 'morning' })
        },
    }

    // Year view: hide past months unless the user opts in.
    const yearNum = parseInt(focusDate.slice(0, 4))
    const firstMonth = showPastMonths
        ? 0
        : yearNum > today.getFullYear()
          ? 0
          : yearNum === today.getFullYear()
            ? today.getMonth()
            : 12
    const visibleMonths = MONTHS.map((_, m) => m).filter((m) => m >= firstMonth)

    const inRange = visibleEvents.filter((e) => e.startDate <= to && e.endDate >= from).length
    const eventCountLabel = loading ? 'Loading…' : inRange === 0 ? 'Nothing planned' : `${inRange} ${inRange === 1 ? 'event' : 'events'}`

    const eyebrow = [
        title,
        eventCountLabel + (view === 'Year' && !showPastMonths && firstMonth > 0 && firstMonth < 12 ? ` from ${MONTHS[firstMonth]}` : ''),
        view === 'Year' && !showPastMonths && firstMonth > 0 ? 'Past months hidden' : null,
    ]
        .filter(Boolean)
        .join(' · ')

    const Shell = embedded ? 'div' : 'main'
    return (
        <Shell className={embedded ? 'bg-white' : 'min-h-screen bg-white'}>
            {/* Header: where you are, how to move, and the view. */}
            <div className="flex flex-wrap items-end gap-x-8 gap-y-4 border-b border-hairline px-5 pb-7 pt-8 sm:px-10">
                <div className="min-w-0">
                    {view === 'Day' && (
                        <BackLink onClick={() => setView(backView)} className="mb-3">
                            Back to {backView === 'Month' ? formatMonthYear(focusDate) : focusDate.slice(0, 4)}
                        </BackLink>
                    )}
                    <Eyebrow>{eyebrow}</Eyebrow>
                    <div className="mt-2 flex items-center gap-5">
                        <h1 className="text-[36px] font-normal leading-[1.1] tracking-[-0.03em] sm:text-[48px]">
                            {relativeLabel(view, focusDate)}
                        </h1>
                        <div className="flex shrink-0 gap-1.5">
                            <ArrowButton dir="prev" label={`Previous ${view.toLowerCase()}`} onClick={() => setFocusDate((d) => navigate(view, d, -1))} />
                            <ArrowButton dir="next" label={`Next ${view.toLowerCase()}`} onClick={() => setFocusDate((d) => navigate(view, d, 1))} />
                        </div>
                    </div>
                </div>
                <div className="ml-auto flex flex-wrap items-center gap-2">
                    {view === 'Day' && (
                        <BarButton solid onClick={() => setTodoDate(focusDate)}>
                            <i className="fa-solid fa-list-check text-[12px]" aria-hidden="true" />
                            To-dos
                            {dayTodos?.date === focusDate && dayTodos.total > 0 && (
                                <span className="tabular-nums opacity-70">
                                    {dayTodos.open > 0 ? dayTodos.open : '✓'}
                                </span>
                            )}
                        </BarButton>
                    )}
                    {!isToday && (
                        <BarButton onClick={() => setFocusDate(todayKey())}>
                            Today
                        </BarButton>
                    )}
                    {view === 'Year' && (
                        <BarButton onClick={() => setShowPastMonths((v) => !v)}>
                            {showPastMonths ? 'Hide past months' : 'Past months'}
                        </BarButton>
                    )}
                    <CalendarFilterBar onChanged={reload} />
                    <IconButton icon="fa-solid fa-download" label="Export calendar" onClick={() => setExportOpen(true)} />
                    <div role="group" aria-label="View" className="inline-flex border border-neutral-900">
                        {VIEWS.map((v) => (
                            <button
                                key={v}
                                type="button"
                                aria-pressed={view === v}
                                onClick={() => setView(v)}
                                className={`h-11 px-4 text-[11px] font-medium uppercase tracking-[0.12em] lg:h-10 ${
                                    view === v ? 'bg-neutral-900 text-white' : 'bg-white text-neutral-900'
                                }`}
                            >
                                {v}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* Views: each month on its own white panel, on a pale grey page, so months read apart. */}
            <div className="bg-[#f7f7f7] pb-20 pt-2 sm:px-10">
                {view === 'Month' && loading && <MonthSkeleton />}
                {view === 'Month' && !loading && (
                    <div className="flex flex-col gap-3">
                        <div className="flex items-start gap-3 px-5 sm:px-0">
                        <MonthFlags
                            className="flex-1"
                            month={monthKeyOf(focusDate)}
                            notes={monthNotes}
                            onEdit={(note) => setNoteEdit({ note, month: note.startMonth })}
                            onAdd={(m) => setNoteEdit({ note: null, month: m })}
                        />
                        <AlcoholTab
                            events={alcoholEventsInMonth(events, monthKeyOf(focusDate))}
                            onOpen={setPickerEvents}
                        />
                        </div>
                        <MonthView {...sharedProps} />
                    </div>
                )}

                {view === 'Day' && (
                    <div className="bg-white px-5 py-6 sm:mt-4 sm:px-8 sm:py-8">
                        <TimeboxDay
                            date={focusDate}
                            events={visibleEvents}
                            onOpenEvent={(event) => setDetailEvent(event)}
                        />
                    </div>
                )}

                {view === 'Year' && loading && visibleMonths.length > 0 && (
                    <YearSkeleton months={visibleMonths.length} />
                )}
                {view === 'Year' && (!loading || visibleMonths.length === 0) && (
                    <div className="flex flex-col gap-6 pt-6">
                        {visibleMonths.length === 0 ? (
                            <div className="rounded-xl bg-[#f4f4f4] bg-white p-10 text-center">
                                <p className="text-sm text-neutral-500">
                                    No upcoming months in {yearNum}.
                                </p>
                            </div>
                        ) : (
                            visibleMonths.map((month) => (
                                <MonthBlock
                                    key={month}
                                    year={yearNum}
                                    month={month}
                                    today={today}
                                    events={visibleEvents}
                                    allEvents={events}
                                    hiddenByDate={hiddenByDate}
                                    hiddenRows={hiddenRows}
                                    birthdaysByDay={birthdaysByDay}
                                    onRevealCalendar={revealCalendar}
                                    statuses={visibleStatuses}
                                    reminders={reminders}
                                    monthNotes={monthNotes}
                                    blocks={showBlocks ? blocks : null}
                                    onOpenBlock={(block) => setBlockPanel({ kind: 'details', block })}
                                    onAddBlock={(startDate, endDate) => setBlockPanel({ kind: 'new', startDate, endDate })}
                                    onEditMonthNote={(note) =>
                                        setNoteEdit({ note, month: note.startMonth })
                                    }
                                    onAddMonthNote={(m) => setNoteEdit({ note: null, month: m })}
                                    totalsOn={totalsOn}
                                    rows={rows}
                                    values={values}
                                    sel={selection?.month === month ? selection : null}
                                    dragging={dragging}
                                    onCellDown={startCell}
                                    onCellEnter={extendCell}
                                    onSetValue={handleSetValue}
                                    onAddRow={handleAddRow}
                                    onRenameRow={handleRenameRow}
                                    onDeleteRow={handleDeleteRow}
                                    onChangeGranularity={handleChangeGranularity}
                                    onOpenDay={openDay}
                                    onOpenPart={(date, part) => {
                                        setEditingEvent(null)
                                        setEditorOpen(true)
                                        setDefaultSlot({ date, part })
                                    }}
                                    onLeaveClick={(date) => setLeaveDate(date)}
                                    onReminderClick={(date) => setReminderDate(date)}
                                    onBirthdayClick={(date) => setBirthdayDate(date)}
                                    onEventClick={(event) => setDetailEvent(event)}
                                    onPickEvents={(evts) => setPickerEvents(evts)}
                                    onCopyEvent={(event) => setCopiedEvent(event)}
                                    onDeleteEvent={requestDeleteEvent}
                                    onPasteEvent={pasteEvent}
                                    canPaste={!!copiedEvent}
                                />
                            ))
                        )}
                    </div>
                )}
            </div>

            <MonthNoteEditor
                open={!!noteEdit}
                note={noteEdit?.note ?? null}
                defaultMonth={noteEdit?.month ?? monthKeyOf(focusDate)}
                onClose={() => setNoteEdit(null)}
                onSaved={reload}
            />

            <BlockPanels panel={blockPanel} onChange={setBlockPanel} />

            <EventDetailModal
                event={detailEvent}
                onClose={() => setDetailEvent(null)}
                onEdit={() => detailEvent && openEdit(detailEvent)}
                onDelete={
                    detailEvent
                        ? (event) => {
                              // Recurring events offer this-one / whole-series; the
                              // scope dialog takes over from the closing detail modal.
                              if (event.recurrence) {
                                  setScopeEvent(event)
                                  setDetailEvent(null)
                                  return
                              }
                              return removeEvent(event, 'series')
                          }
                        : undefined
                }
                onSaveNotes={
                    // Inline notes only for non-recurring events. Recurring
                    // instances carry an occurrence date, so saving would move
                    // the whole series — they stay read-only.
                    detailEvent && !detailEvent.recurrence
                        ? async (notes) => {
                              const ev = detailEvent
                              await updateEvent(ev._id, {
                                  calendar: ev.calendar,
                                  title: ev.title,
                                  notes: notes || undefined,
                                  location: ev.location,
                                  eventType: ev.eventType,
                                  allDay: ev.allDay,
                                  time: ev.time,
                                  startDate: ev.startDate,
                                  startPart: ev.startPart,
                                  endDate: ev.endDate,
                                  endPart: ev.endPart,
                                  ignoreClash: ev.ignoreClash,
                                  alcohol: ev.alcohol,
                              })
                              setDetailEvent({ ...ev, notes: notes || undefined })
                              reload()
                          }
                        : undefined
                }
            />
            <EventPickerModal
                events={pickerEvents}
                onClose={() => setPickerEvents(null)}
                onSelect={(event) => {
                    setPickerEvents(null)
                    setDetailEvent(event)
                }}
            />
            <EventEditor
                open={editorOpen}
                event={editingEvent}
                defaultSlot={
                    editingEvent
                        ? { date: editingEvent.startDate, part: editingEvent.startPart }
                        : defaultSlot
                }
                saving={saving}
                conflict={conflict}
                knownEvents={events}
                onRevealCalendar={revealCalendar}
                onClose={() => {
                    setEditorOpen(false)
                    setEditingEvent(null)
                    setDefaultSlot(null)
                    setConflict(false)
                    setEditScopeInput(null)
                }}
                onSave={handleSave}
                onDelete={handleDelete}
            />
            <ConfirmModal
                open={!!confirmDeleteEvent}
                title="Delete event?"
                message={
                    <>
                        <span className="font-semibold text-neutral-900">
                            {confirmDeleteEvent?.title}
                        </span>{' '}
                        will be deleted.
                    </>
                }
                confirmLabel="Delete"
                danger
                onConfirm={() => {
                    if (confirmDeleteEvent) void removeEvent(confirmDeleteEvent, 'series')
                }}
                onClose={() => setConfirmDeleteEvent(null)}
            />
            {scopeEvent && (
                <DeleteRecurringEventDialog
                    title={scopeEvent.title}
                    occurrenceDate={scopeEvent.startDate}
                    undoable
                    onClose={() => setScopeEvent(null)}
                    onConfirm={(scope) => removeEvent(scopeEvent, scope)}
                />
            )}
            {editScopeInput && editingEvent && (
                <EditRecurringEventDialog
                    title={editingEvent.title}
                    occurrenceDate={editingEvent.startDate}
                    onClose={() => setEditScopeInput(null)}
                    onConfirm={(scope) => commitSave(editScopeInput, scope)}
                />
            )}

            <CalendarExportDrawer open={exportOpen} onClose={() => setExportOpen(false)} />

            {/* Leave / holiday editor — opened from the Year-view Leave row. */}
            <Drawer
                open={!!leaveDate}
                onClose={() => {
                    setLeaveDate(null)
                    reload()
                }}
                title="Leave & Holidays"
            >
                {leaveDate && <DayStatusSection key={leaveDate} date={leaveDate} defaultAdding />}
            </Drawer>

            {/* Reminders editor — opened from any view's reminder affordance. */}
            <Drawer
                open={!!reminderDate}
                onClose={() => setReminderDate(null)}
                title={reminderDate ? `Reminders · ${formatDateLong(reminderDate)}` : 'Reminders'}
            >
                {reminderDate && (
                    <RemindersDaySection
                        key={reminderDate}
                        date={reminderDate}
                        autoFocus
                        showDaysAway
                        onChange={reload}
                    />
                )}
            </Drawer>

            {/* A day's to-do list — opened from the Day view's To-dos button. */}
            <Drawer
                open={!!todoDate}
                onClose={() => setTodoDate(null)}
                title={todoDate ? `To-dos · ${formatDateLong(todoDate)}` : 'To-dos'}
                size="xl"
                footer={
                    todoDate ? (
                        <BarButton to={`/todos?date=${todoDate}`} arrow>
                            Open in To-dos
                        </BarButton>
                    ) : undefined
                }
            >
                {todoDate && <TodoDayList key={todoDate} date={todoDate} autoFocus />}
            </Drawer>

            {/* Birthdays for a day — opened from a day's cake icon. */}
            <Drawer
                open={!!birthdayDate}
                onClose={() => setBirthdayDate(null)}
                title={birthdayDate ? `Birthdays · ${formatDateLong(birthdayDate)}` : 'Birthdays'}
            >
                {birthdayDate && (
                    <BirthdaysDaySection
                        birthdays={birthdaysByDay.get(birthdayDate.slice(5)) ?? []}
                    />
                )}
            </Drawer>
        </Shell>
    )
}

// ─── Weekly grouping helper ───────────────────────────────────────────────────

function weekGroupsForMonth(
    year: number,
    month: number,
    dayNums: number[]
): { anchor: string; days: number[] }[] {
    const groups: { anchor: string; days: number[] }[] = []
    for (const day of dayNums) {
        const d = new Date(year, month, day)
        // ISO Monday anchor: subtract day-of-week offset (Mon=0 … Sun=6)
        const dow = d.getDay() === 0 ? 6 : d.getDay() - 1
        const monday = new Date(d)
        monday.setDate(d.getDate() - dow)
        const anchor = dateKey(monday.getFullYear(), monday.getMonth(), monday.getDate())
        const last = groups[groups.length - 1]
        if (last?.anchor === anchor) last.days.push(day)
        else groups.push({ anchor, days: [day] })
    }
    return groups
}

// ─── Totals cell selection ─────────────────────────────────────────────────────

/** A rectangular block of totals cells within one month, in row/day index space. */
interface CellSel {
    month: number
    rowStart: number
    rowEnd: number
    dayStart: number
    dayEnd: number
}

/** ISO-Monday week anchor for a 1-based day, mirroring weekGroupsForMonth. */
function weekAnchorFor(year: number, month: number, day: number): string {
    const d = new Date(year, month, day)
    const dow = d.getDay() === 0 ? 6 : d.getDay() - 1
    const monday = new Date(d)
    monday.setDate(d.getDate() - dow)
    return dateKey(monday.getFullYear(), monday.getMonth(), monday.getDate())
}

/** The value key date for a row at a 0-based day index (week anchor when weekly). */
function cellDate(row: TotalRow, year: number, month: number, dayIndex: number): string {
    return row.granularity === 'weekly'
        ? weekAnchorFor(year, month, dayIndex + 1)
        : dateKey(year, month, dayIndex + 1)
}

// ─── Year view: MonthBlock ────────────────────────────────────────────────────

interface MonthBlockProps {
    year: number
    month: number
    today: Date
    events: Event[]
    /** Every loaded event, filters ignored — feeds the drinking-days tab. */
    allEvents: Event[]
    /** Events on hidden calendars, keyed by date — drawn as presence dots. */
    hiddenByDate: Map<string, Event[]>
    /** Birthdays keyed by MM-DD — drawn as a cake in the day header. */
    birthdaysByDay: Map<string, Birthday[]>
    /** Grid rows the user has filtered out of the toolbar's Filters menu. */
    hiddenRows: ReadonlySet<CalendarRow>
    onRevealCalendar: (calendarId: string) => void
    statuses: DayStatus[]
    reminders: Reminder[]
    monthNotes: MonthNote[]
    /** Null while blocks are switched off in Filters. */
    blocks: Block[] | null
    onOpenBlock: (block: Block) => void
    /** Start a new block, on this month's first and last day. */
    onAddBlock: (startDate: string, endDate: string) => void
    onEditMonthNote: (note: MonthNote) => void
    onAddMonthNote: (month: string) => void
    totalsOn: boolean
    rows: TotalRow[]
    values: Record<string, number>
    sel: CellSel | null
    dragging: boolean
    onCellDown: (month: number, r: number, d: number) => void
    onCellEnter: (month: number, r: number, d: number) => void
    onSetValue: (rowId: string, date: string, value: number | null) => void
    onAddRow: (name: string, granularity: 'daily' | 'weekly') => void
    onRenameRow: (id: string, name: string) => void
    onDeleteRow: (id: string) => void
    onChangeGranularity: (id: string, granularity: 'daily' | 'weekly') => void
    onOpenDay: (date: string) => void
    onOpenPart: (date: string, part: Part) => void
    onLeaveClick: (date: string) => void
    onReminderClick: (date: string) => void
    onBirthdayClick: (date: string) => void
    onEventClick: (event: Event) => void
    onPickEvents: (events: Event[]) => void
    onCopyEvent: (event: Event) => void
    onDeleteEvent: (event: Event) => void
    onPasteEvent: (date: string, part: Part) => void
    canPaste: boolean
}

// Today's column: one grey line down its right edge, through every row. A real
// border (not an inset shadow) so it runs unbroken through the row hairlines.
/** Width of one day column in the Year view grid (a minimum: wide screens stretch it to fill). */
const DAY_COL = 'w-[100px]'
const TODAY_COL_LINE = 'border-r border-r-[#a3a3a3]'

function MonthBlock({
    year,
    month,
    today,
    events,
    hiddenByDate,
    birthdaysByDay,
    hiddenRows,
    onRevealCalendar,
    statuses,
    reminders,
    monthNotes,
    blocks,
    onOpenBlock,
    onAddBlock,
    onEditMonthNote,
    onAddMonthNote,
    totalsOn,
    rows,
    values,
    sel,
    dragging,
    onCellDown,
    onCellEnter,
    onSetValue,
    onAddRow,
    onRenameRow,
    onDeleteRow,
    onChangeGranularity,
    onOpenDay,
    onOpenPart,
    onLeaveClick,
    onReminderClick,
    onBirthdayClick,
    onEventClick,
    onPickEvents,
    onCopyEvent,
    onDeleteEvent,
    onPasteEvent,
    canPaste,
    allEvents,
}: MonthBlockProps) {
    const tk = todayKey()
    const total = daysInMonth(year, month)
    const dayNums = Array.from({ length: total }, (_, i) => i + 1)
    const isCurrentMonth = year === today.getFullYear() && month === today.getMonth()
    const isToday = (day: number) => isCurrentMonth && day === today.getDate()
    // The part of today we're in: outlined in the grid so "now" reads at a glance.
    const nowPart = PERIODS.find((p) => !isPartPast(tk, p.key, today))?.key ?? null

    // On load, centre today's column when the grid overflows (e.g. on mobile),
    // so the user lands on the current date instead of having to swipe across.
    const scrollRef = useRef<HTMLDivElement>(null)
    const todayRef = useRef<HTMLTableCellElement>(null)
    useLayoutEffect(() => {
        if (!isCurrentMonth) return
        const container = scrollRef.current
        const cell = todayRef.current
        if (!container || !cell) return
        if (container.scrollWidth <= container.clientWidth) return // fits, nothing to swipe
        const cRect = container.getBoundingClientRect()
        const tRect = cell.getBoundingClientRect()
        const delta = tRect.left - cRect.left - (container.clientWidth / 2 - tRect.width / 2)
        container.scrollLeft += delta
    }, [isCurrentMonth])

    // The Total column only earns its space once there's a totals row to sum.
    const showTotalCol = totalsOn && rows.length > 0
    const colSpan = showTotalCol ? dayNums.length + 2 : dayNums.length + 1
    const monthStart = dateKey(year, month, 1)
    const monthEnd = dateKey(year, month, total)
    // Beside "Add note" from sm up. A phone's header has no room for it, so there it
    // sits in the grid's empty corner and the header keeps its one line.
    const addBlockLink = (className: string) => (
        <button
            type="button"
            onClick={() => onAddBlock(monthStart, monthEnd)}
            aria-label={`Add a block in ${MONTHS[month]} ${year}`}
            className={`h-7 items-center whitespace-nowrap text-[11px] font-medium uppercase tracking-[0.04em] text-neutral-600 underline underline-offset-4 hover:text-neutral-900 sm:tracking-[0.12em] ${className}`}
        >
            Add block
        </button>
    )
    const monthEventCount = events.filter((e) => e.startDate >= monthStart && e.startDate <= monthEnd).length

    return (
        <section className="bg-white px-5 pb-7 pt-7 sm:px-8 sm:pb-8 sm:pt-8">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                <h2 className="text-[28px] font-normal leading-[1.1] tracking-[-0.025em] sm:text-[32px]">
                    {MONTHS[month]} <span className="text-neutral-600">{year}</span>
                </h2>
                <MonthFlags
                    month={monthKey(year, month)}
                    notes={monthNotes}
                    onEdit={onEditMonthNote}
                    onAdd={onAddMonthNote}
                />
                {blocks && addBlockLink('hidden sm:inline-flex')}
                <span className="ml-auto flex items-center gap-4 text-[13px] text-neutral-600">
                    <AlcoholTab
                        events={alcoholEventsInMonth(allEvents, monthKey(year, month))}
                        onOpen={onPickEvents}
                    />
                    {monthEventCount} event{monthEventCount === 1 ? '' : 's'}
                </span>
            </div>
            <div ref={scrollRef} className="mt-6 overflow-x-auto overscroll-x-contain">
                <table
                    // Day columns are at least DAY_COL wide; narrower screens swipe sideways.
                    // An explicit width (part label + 100px per day + totals) keeps table-fixed
                    // honest: long titles truncate instead of stretching their column. On
                    // wide screens min-w-full stretches the grid to fill the card instead.
                    style={{ '--days': dayNums.length, '--totals-w': `${showTotalCol ? 64 : 0}px` } as React.CSSProperties}
                    className={`[--grid-w:calc(var(--days)*100px+var(--totals-w))] w-[calc(78px+var(--grid-w))] min-w-full table-fixed border-collapse sm:w-[calc(104px+var(--grid-w))] ${dragging ? 'select-none' : ''}`}
                >
                    <thead>
                        <tr className="border-b border-hairline">
                            <th className="sticky left-0 z-10 w-[78px] bg-white pb-3 pr-2 pt-2.5 sm:w-[104px] sm:pr-3 text-left align-bottom text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-600">
                                {blocks && addBlockLink('mb-1.5 flex sm:hidden')}
                                Part
                            </th>
                            {dayNums.map((day) => {
                                const weekday = new Date(year, month, day).getDay()
                                const weekend = weekday === 0 || weekday === 6
                                const todayCol = isToday(day)
                                const key = dateKey(year, month, day)
                                const dayReminders = reminders.filter((r) => r.date === key)
                                return (
                                    <th
                                        key={day}
                                        ref={todayCol ? todayRef : undefined}
                                        className={[
                                            `group/day ${DAY_COL} px-0 pb-2.5 pt-2 text-center font-normal`,
                                            weekend && !todayCol ? 'bg-neutral-50' : '',
                                        ].join(' ')}
                                    >
                                        <div className="flex flex-col items-center gap-0.5">
                                            <button
                                                type="button"
                                                onClick={() => onOpenDay(key)}
                                                className="flex flex-col items-center gap-0.5"
                                            >
                                                <span
                                                    className={`text-[10px] font-medium tracking-[0.08em] ${todayCol ? 'text-neutral-900' : 'text-neutral-500'}`}
                                                >
                                                    {WEEKDAYS[weekday]}
                                                </span>
                                                <span className={`grid h-7 w-7 place-items-center text-[14px] font-medium leading-none ${todayCol ? 'rounded-full bg-neutral-900 text-white' : key < tk ? 'text-neutral-400' : 'text-neutral-800'}`}>{day}</span>
                                            </button>
                                            <DayMarkers
                                                reminders={dayReminders}
                                                birthdays={birthdaysByDay.get(key.slice(5)) ?? []}
                                                onOpenReminders={() => onReminderClick(key)}
                                                onOpenBirthdays={() => onBirthdayClick(key)}
                                            />
                                            <HiddenCalendarDots
                                                size="sm"
                                                events={hiddenByDate.get(key) ?? []}
                                                onReveal={onRevealCalendar}
                                            />
                                        </div>
                                    </th>
                                )
                            })}
                            {showTotalCol && (
                                <th className="w-16 bg-neutral-50 px-2 py-3 text-center text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-600">
                                    Total
                                </th>
                            )}
                        </tr>
                    </thead>
                    <tbody>
                        {blocks && (
                            <BlockBandRow
                                year={year}
                                month={month}
                                days={total}
                                blocks={blocks}
                                todayClass={TODAY_COL_LINE}
                                totalCol={showTotalCol}
                                onOpen={onOpenBlock}
                            />
                        )}
                        {PERIODS.map((period) => (
                            <tr
                                key={period.key}
                                className="border-b border-[#e4e4e4]"
                            >
                                <th
                                    scope="row"
                                    className="sticky left-0 z-10 whitespace-nowrap bg-white pr-2 text-left align-middle text-[13px] font-medium text-neutral-900 sm:pr-3"
                                >
                                    {period.label}
                                </th>
                                {dayNums.map((day) => {
                                    const weekday = new Date(year, month, day).getDay()
                                    const weekend = weekday === 0 || weekday === 6
                                    const key = dateKey(year, month, day)
                                    const slotEvents = events.filter((e) =>
                                        eventCoversSlot(e, key, period.key)
                                    )
                                    const past = isPartPast(key, period.key, today)
                                    return (
                                        <td
                                            key={day}
                                            className={[
                                                'border-l border-[#e4e4e4] p-0 align-top',
                                                past ? 'bg-[#f0f0f0]' : isToday(day) ? 'bg-white' : weekend ? 'bg-neutral-50' : '',
                                                isToday(day) ? TODAY_COL_LINE : '',
                                            ].join(' ')}
                                        >
                                            <div
                                                className="h-14 p-1"
                                                title={isToday(day) && nowPart === period.key ? 'Now' : undefined}
                                            >
                                            <EventStack
                                                compact
                                                date={key}
                                                part={period.key}
                                                events={slotEvents}
                                                past={past}
                                                onEventClick={onEventClick}
                                                onAdd={() => onOpenPart(key, period.key)}
                                                onPick={onPickEvents}
                                                onCopyEvent={onCopyEvent}
                                                onDeleteEvent={onDeleteEvent}
                                                onPaste={() => onPasteEvent(key, period.key)}
                                                canPaste={canPaste}
                                            />
                                            </div>
                                        </td>
                                    )
                                })}
                                {showTotalCol && (
                                    <td className="border-l border-neutral-200 bg-neutral-50/50" />
                                )}
                            </tr>
                        ))}

                        {/* Other row */}
                        {!hiddenRows.has('other') && (
                            <tr className="border-b border-[#e4e4e4]">
                                <th
                                    scope="row"
                                    className="sticky left-0 z-10 whitespace-nowrap bg-white pr-2 text-left align-middle text-[13px] font-medium text-neutral-900 sm:pr-3"
                                >
                                    Other
                                </th>
                                {dayNums.map((day) => {
                                    const weekday = new Date(year, month, day).getDay()
                                    const weekend = weekday === 0 || weekday === 6
                                    const key = dateKey(year, month, day)
                                    const slotEvents = events.filter(
                                        (e) =>
                                            e.startPart === 'na' &&
                                            key >= e.startDate &&
                                            key <= e.endDate
                                    )
                                    const otherPast = key < tk
                                    return (
                                        <td
                                            key={day}
                                            className={[
                                                'border-l border-[#e4e4e4] p-0 align-top',
                                                otherPast ? 'bg-[#f0f0f0]' : weekend ? 'bg-neutral-50' : '',
                                                isToday(day) ? TODAY_COL_LINE : '',
                                            ].join(' ')}
                                        >
                                            <div className="h-14 p-1">
                                            <EventStack
                                                compact
                                                date={key}
                                                part="na"
                                                events={slotEvents}
                                                past={otherPast}
                                                onEventClick={onEventClick}
                                                onAdd={() => onOpenPart(key, 'na')}
                                                onPick={onPickEvents}
                                                onCopyEvent={onCopyEvent}
                                                onDeleteEvent={onDeleteEvent}
                                                onPaste={() => onPasteEvent(key, 'na')}
                                                canPaste={canPaste}
                                            />
                                            </div>
                                        </td>
                                    )
                                })}
                                {showTotalCol && (
                                    <td className="border-l border-neutral-200 bg-neutral-50/50" />
                                )}
                            </tr>
                        )}

                        {/* Leave row */}
                        {!hiddenRows.has('leave') && (
                            /* A darker line above splits Leave off from the day-part grid. It sits on the
                               cells, because in a collapsed table the row above's lighter edge would win. */
                            <tr className="border-b border-[#e4e4e4] [&>*]:border-t [&>*]:border-t-neutral-300">
                                <th
                                    scope="row"
                                    className="sticky left-0 z-10 whitespace-nowrap bg-white pr-2 text-left align-middle text-[13px] font-medium text-neutral-900 sm:pr-3"
                                >
                                    Leave
                                </th>
                                {dayNums.map((day) => {
                                    const weekday = new Date(year, month, day).getDay()
                                    const weekend = weekday === 0 || weekday === 6
                                    const key = dateKey(year, month, day)
                                    const status =
                                        statuses.find(
                                            (s) => s.startDate <= key && s.endDate >= key
                                        ) ?? null
                                    const colors = status
                                        ? DAY_STATUS_OPTIONS.find((o) => o.value === status.status)
                                        : null
                                    return (
                                        <td
                                            key={day}
                                            className={[
                                                'border-l border-[#e4e4e4] p-0 align-top',
                                                key < tk ? 'bg-[#f0f0f0]' : weekend ? 'bg-neutral-50' : '',
                                                isToday(day) ? TODAY_COL_LINE : '',
                                            ].join(' ')}
                                        >
                                            <div className="h-14 p-1">
                                            {status && colors ? (
                                                <button
                                                    type="button"
                                                    onClick={() => onLeaveClick(key)}
                                                    title={colors.label}
                                                    aria-label={colors.label}
                                                    // Same look as event blocks: tint + strip where the run
                                                    // starts; greyed once the day has passed.
                                                    className={`relative flex h-full w-full items-center overflow-hidden rounded-[4px] text-left transition hover:brightness-95 ${colors.tint} ${colors.text} ${
                                                        colors.strip && (key === status.startDate || day === 1) ? 'pl-[7px] pr-2.5' : 'pl-1.5 pr-2.5'
                                                    } ${key < tk ? PAST_BLOCK : ''}`}
                                                >
                                                    {colors.strip && (key === status.startDate || day === 1) && (
                                                        <span className={`absolute inset-y-0 left-0 w-[3px] ${colors.strip}`} aria-hidden="true" />
                                                    )}
                                                    {(key === status.startDate || day === 1) && (
                                                        <span className="min-w-0 truncate text-[11px] font-medium leading-[1.15]">
                                                            {colors.label.replace(/^Annual Leave \((\w+)\)$/, (_, s: string) => `Leave, ${s.toLowerCase()}`)}
                                                        </span>
                                                    )}
                                                </button>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => onLeaveClick(key)}
                                                    className="group grid h-full w-full place-items-center rounded-lg text-neutral-300 transition-colors hover:bg-neutral-100"
                                                >
                                                    <i className="fa-solid fa-plus text-[11px] opacity-100 sm:opacity-0 sm:group-hover:opacity-100" />
                                                </button>
                                            )}
                                            </div>
                                        </td>
                                    )
                                })}
                                {showTotalCol && (
                                    <td className="border-l border-neutral-200 bg-neutral-50/50" />
                                )}
                            </tr>
                        )}

                        {/* Totals rows */}
                        {totalsOn &&
                            rows.map((row, i) => {
                                const weekly = row.granularity === 'weekly'
                                const wGroups = weekly
                                    ? weekGroupsForMonth(year, month, dayNums)
                                    : null
                                const rowTotal = weekly
                                    ? (wGroups ?? []).reduce(
                                          (sum, g) => sum + (values[`${row._id}:${g.anchor}`] ?? 0),
                                          0
                                      )
                                    : dayNums.reduce(
                                          (sum, day) =>
                                              sum +
                                              (values[`${row._id}:${dateKey(year, month, day)}`] ??
                                                  0),
                                          0
                                      )
                                return (
                                    <TotalRowCells
                                        key={row._id}
                                        row={row}
                                        rowIndex={i}
                                        first={i === 0}
                                        year={year}
                                        month={month}
                                        dayNums={dayNums}
                                        weekGroups={wGroups}
                                        values={values}
                                        rowTotal={rowTotal}
                                        sel={sel}
                                        onCellDown={onCellDown}
                                        onCellEnter={onCellEnter}
                                        onSetValue={onSetValue}
                                        onRename={onRenameRow}
                                        onDelete={onDeleteRow}
                                        onChangeGranularity={onChangeGranularity}
                                    />
                                )
                            })}

                        {/* Add-row */}
                        {totalsOn && (
                            <tr className="">
                                <td
                                    colSpan={colSpan}
                                    className="sticky left-0 bg-white px-3 py-3"
                                >
                                    <AddTotalRow onAdd={onAddRow} />
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </section>
    )
}

// ─── Totals ───────────────────────────────────────────────────────────────────

function roundNum(n: number) {
    return Math.round(n * 100) / 100
}

interface TotalRowCellsProps {
    row: TotalRow
    rowIndex: number
    first: boolean
    year: number
    month: number
    dayNums: number[]
    weekGroups: { anchor: string; days: number[] }[] | null
    values: Record<string, number>
    rowTotal: number
    sel: CellSel | null
    onCellDown: (month: number, r: number, d: number) => void
    onCellEnter: (month: number, r: number, d: number) => void
    onSetValue: (rowId: string, date: string, value: number | null) => void
    onRename: (id: string, name: string) => void
    onDelete: (id: string) => void
    onChangeGranularity: (id: string, granularity: 'daily' | 'weekly') => void
}

/** Tailwind classes for a selected cell — overrides weekend/weekday backgrounds. */
const SEL_CLASS = 'bg-sky-200/70 ring-1 ring-inset ring-sky-400'

function TotalRowCells({
    row,
    rowIndex,
    first,
    year,
    month,
    dayNums,
    weekGroups,
    values,
    rowTotal,
    sel,
    onCellDown,
    onCellEnter,
    onSetValue,
    onRename,
    onDelete,
    onChangeGranularity,
}: TotalRowCellsProps) {
    // Is this row within the active selection's row span?
    const inRowRange = !!sel && rowIndex >= sel.rowStart && rowIndex <= sel.rowEnd
    // 0-based day index selected? (week cells: any of their days selected.)
    const daySelected = (dayIndex: number) =>
        inRowRange && dayIndex >= sel!.dayStart && dayIndex <= sel!.dayEnd
    const [editing, setEditing] = useState(false)
    const [confirmDelete, setConfirmDelete] = useState(false)
    const [name, setName] = useState(row.name)
    useEffect(() => {
        setName(row.name)
    }, [row.name])
    const tk = todayKey()
    const isToday = (day: number) => dateKey(year, month, day) === tk
    const weekly = row.granularity === 'weekly'

    function commitName() {
        setEditing(false)
        const n = name.trim()
        if (n && n !== row.name) onRename(row._id, n)
        else setName(row.name)
    }

    return (
        <tr className={first ? 'border-t border-neutral-200' : 'border-t border-neutral-100'}>
            <th
                scope="row"
                className="sticky left-0 z-10 bg-white py-2 pr-3 text-left align-middle"
            >
                <ConfirmModal
                    open={confirmDelete}
                    title={`Delete ${row.name}?`}
                    message="The row and every number logged in it go."
                    confirmLabel="Delete"
                    danger
                    onConfirm={() => onDelete(row._id)}
                    onClose={() => setConfirmDelete(false)}
                />
                {editing ? (
                    <>
                        <Input
                            autoFocus
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            onBlur={commitName}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                                if (e.key === 'Escape') {
                                    setName(row.name)
                                    setEditing(false)
                                }
                            }}
                            wrapperClassName="w-full"
                        />
                        {/* Touch screens can't hover to find the row actions, so they
                            come with the rename field. mousedown is held back so the
                            field doesn't blur (and close) before the tap lands. */}
                        <div className="mt-1 hidden items-center gap-1 pointer-coarse:flex">
                            <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => onChangeGranularity(row._id, weekly ? 'daily' : 'weekly')}
                                aria-label={weekly ? 'Switch to daily' : 'Switch to weekly'}
                                className="grid h-9 w-9 place-items-center rounded-full bg-neutral-100 text-[12px] font-bold text-neutral-600"
                            >
                                {weekly ? 'W' : 'D'}
                            </button>
                            <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                    setEditing(false)
                                    setConfirmDelete(true)
                                }}
                                aria-label="Delete row"
                                className="grid h-9 w-9 place-items-center rounded-full bg-neutral-100 text-neutral-600"
                            >
                                <i className="fa-solid fa-xmark text-xs" aria-hidden="true" />
                            </button>
                        </div>
                    </>
                ) : (
                    <div className="group relative flex items-center">
                        <button
                            type="button"
                            onClick={() => setEditing(true)}
                            title={`Rename ${row.name}`}
                            className="min-w-0 flex-1 truncate text-left text-[13px] font-medium text-neutral-900"
                        >
                            {row.name}
                        </button>
                        {/* Row actions float over the name on hover, so they never squeeze it. */}
                        <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center gap-0.5 bg-white pl-1 opacity-0 transition-opacity group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100">
                        <button
                            type="button"
                            onClick={() =>
                                onChangeGranularity(row._id, weekly ? 'daily' : 'weekly')
                            }
                            title={weekly ? 'Switch to daily' : 'Switch to weekly'}
                            className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold text-neutral-500 transition-colors hover:bg-neutral-200 hover:text-neutral-600"
                        >
                            {weekly ? 'W' : 'D'}
                        </button>
                        <button
                            type="button"
                            onClick={() => onDelete(row._id)}
                            aria-label="Delete row"
                            className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-neutral-400 transition-colors hover:bg-neutral-200 hover:text-neutral-600"
                        >
                            <i className="fa-solid fa-xmark text-xs" aria-hidden="true" />
                        </button>
                        </div>
                    </div>
                )}
            </th>
            {weekly && weekGroups
                ? weekGroups.map((g) => {
                      const containsToday = g.days.some((d) => isToday(d))
                      const weekend = g.days.every((d) => {
                          const wd = new Date(year, month, d).getDay()
                          return wd === 0 || wd === 6
                      })
                      const anchorDay = g.days[0] - 1
                      const selected = g.days.some((d) => daySelected(d - 1))
                      return (
                          <td
                              key={g.anchor}
                              colSpan={g.days.length}
                              data-totals-cell
                              onMouseDown={() => onCellDown(month, rowIndex, anchorDay)}
                              onMouseEnter={() => onCellEnter(month, rowIndex, anchorDay)}
                              className={[
                                  containsToday
                                      ? 'border-r border-neutral-400'
                                      : 'border-l border-neutral-100',
                                  'h-16 cursor-cell p-1 align-middle',
                                  selected
                                      ? SEL_CLASS
                                      : weekend
                                        ? 'bg-neutral-100/70'
                                        : 'bg-neutral-50',
                              ].join(' ')}
                          >
                              <TotalCell
                                  value={values[`${row._id}:${g.anchor}`]}
                                  onCommit={(v) => onSetValue(row._id, g.anchor, v)}
                              />
                          </td>
                      )
                  })
                : dayNums.map((day) => {
                      const key = dateKey(year, month, day)
                      const weekday = new Date(year, month, day).getDay()
                      const weekend = weekday === 0 || weekday === 6
                      const selected = daySelected(day - 1)
                      return (
                          <td
                              key={day}
                              data-totals-cell
                              onMouseDown={() => onCellDown(month, rowIndex, day - 1)}
                              onMouseEnter={() => onCellEnter(month, rowIndex, day - 1)}
                              className={[
                                  isToday(day)
                                      ? 'border-r border-neutral-400'
                                      : 'border-l border-neutral-100',
                                  'h-16 cursor-cell p-1 align-middle',
                                  selected
                                      ? SEL_CLASS
                                      : weekend
                                        ? 'bg-neutral-100/70'
                                        : 'bg-neutral-50',
                              ].join(' ')}
                          >
                              <TotalCell
                                  value={values[`${row._id}:${key}`]}
                                  onCommit={(v) => onSetValue(row._id, key, v)}
                              />
                          </td>
                      )
                  })}
            <td className="border-l border-neutral-200 bg-neutral-50/50 px-2 text-center text-xs font-bold tabular-nums text-neutral-700">
                {rowTotal ? roundNum(rowTotal) : ''}
            </td>
        </tr>
    )
}

function TotalCell({
    value,
    onCommit,
}: {
    value: number | undefined
    onCommit: (v: number | null) => void
}) {
    // Idle cells show a plain value so a single click only selects (via the
    // parent cell's handlers); double-click swaps in an editable input.
    const [editing, setEditing] = useState(false)
    const [text, setText] = useState(value === undefined ? '' : String(value))
    useEffect(() => {
        if (!editing) setText(value === undefined ? '' : String(value))
    }, [value, editing])

    function commit() {
        setEditing(false)
        const trimmed = text.trim()
        if (trimmed === '') {
            if (value !== undefined) onCommit(null)
            return
        }
        const n = Number(trimmed)
        if (Number.isNaN(n)) {
            setText(value === undefined ? '' : String(value))
            return
        }
        if (n !== value) onCommit(n)
    }

    if (!editing) {
        return (
            <div
                onDoubleClick={() => setEditing(true)}
                className="flex h-14 w-full items-center justify-center rounded-md px-1 text-center text-xs tabular-nums text-neutral-800 transition-colors hover:bg-black/[0.03]"
            >
                {value === undefined ? '' : value}
            </div>
        )
    }

    return (
        <input
            type="number"
            inputMode="decimal"
            step="any"
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={(e) => e.target.select()}
            onBlur={commit}
            onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                if (e.key === 'Escape') {
                    setText(value === undefined ? '' : String(value))
                    setEditing(false)
                }
            }}
            className="h-14 w-full border border-neutral-400 bg-white px-1 text-center text-xs tabular-nums text-neutral-800 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none focus:border-neutral-900 focus:shadow-[inset_0_0_0_1px_#111111] focus-visible:outline-none"
        />
    )
}

function AddTotalRow({
    onAdd,
}: {
    onAdd: (name: string, granularity: 'daily' | 'weekly') => void
}) {
    const [name, setName] = useState('')
    function submit() {
        const n = name.trim()
        if (!n) return
        onAdd(n, 'daily')
        setName('')
    }
    return (
        <div className="flex items-center gap-2">
            <i className="fa-solid fa-plus text-xs text-neutral-300" aria-hidden="true" />
            <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') submit()
                }}
                placeholder="Add a log row…"
                className="w-56 bg-transparent text-sm text-neutral-900 outline-none placeholder:text-neutral-500"
            />
            {name.trim() && (
                <button
                    type="button"
                    onClick={submit}
                    className="inline-flex items-center justify-center rounded-[10px] bg-neutral-900 px-3 h-8 text-xs font-medium text-white transition-colors hover:bg-neutral-800"
                >
                    Add
                </button>
            )}
        </div>
    )
}
