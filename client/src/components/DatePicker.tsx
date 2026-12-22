import {
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type MouseEvent as ReactMouseEvent,
} from 'react'
import { createPortal } from 'react-dom'

export interface DateRange {
    start: string
    end: string
}

export type DatePickerValue = string | DateRange | null

/** Either a list of ISO "YYYY-MM-DD" strings, or a predicate over a Date. */
export type DateMatcher = string[] | ((date: Date) => boolean)

/** How coarse a selection is: whole days, or whole months ("YYYY-MM"). */
export type DatePickerPrecision = 'day' | 'month'

type DayStatus = 'normal' | 'disabled' | 'error'

interface DatePickerProps {
    mode?: 'single' | 'range'
    /**
     * `month` makes values "YYYY-MM" and stops the picker at the month grid —
     * the day view is never reached, so a month is picked in one click.
     */
    precision?: DatePickerPrecision
    value?: DatePickerValue
    defaultValue?: DatePickerValue
    onChange?: (value: DatePickerValue) => void
    placeholder?: string
    /** Disables the whole control. */
    disabled?: boolean
    /** Earliest selectable date (ISO "YYYY-MM-DD"); earlier days are disabled. */
    minDate?: string
    /** Latest selectable date (ISO "YYYY-MM-DD"); later days are disabled. */
    maxDate?: string
    /** Dates that can't be selected (greyed out). */
    disabledDates?: DateMatcher
    /** Dates flagged as errors — shown in red and not selectable. */
    errorDates?: DateMatcher
    /**
     * Trigger text to show in place of the picked date's own label. For pickers
     * where the click stands for something wider than the day itself — a week,
     * say — the trigger should read as that wider thing.
     */
    displayLabel?: string
    /** Whether the trigger offers an "x" to empty the picker. */
    clearable?: boolean
    /** Drop the calendar icon and chevron, for a trigger squeezed into a row of buttons on a phone. */
    compact?: boolean
    /**
     * `field` (default) looks like every other form field. `button` looks like
     * a BarButton (outline, small caps, sized to its label), for a picker that
     * sits in a row of buttons rather than in a form.
     */
    look?: 'field' | 'button'
    className?: string
}

interface PickerDay {
    date: Date
    isCurrentMonth: boolean
    isToday: boolean
}

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const YEARS_PER_PAGE = 12

type CalendarView = 'days' | 'months' | 'years'

function toISO(date: Date): string {
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
}

function parseISO(value?: string | null): Date | null {
    return value ? new Date(`${value}T00:00:00`) : null
}

function toMonthISO(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

/** "YYYY-MM" to the first of that month. Also tolerates a full date key. */
function parseMonthISO(value?: string | null): Date | null {
    if (!value) return null
    const [year, month] = value.split('-').map(Number)
    if (!year || !month) return null
    return new Date(year, month - 1, 1)
}

function sameDay(a: Date, b: Date): boolean {
    return a.toDateString() === b.toDateString()
}

function sameMonth(a: Date, b: Date): boolean {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()
}

function startOfMonth(date: Date): Date {
    return new Date(date.getFullYear(), date.getMonth(), 1)
}

function formatLong(date: Date): string {
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
}

function formatShort(date: Date): string {
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function formatMonthLong(date: Date): string {
    return date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
}

function formatMonthShort(date: Date): string {
    return date.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
}

function normalizeMatcher(matcher?: DateMatcher): (date: Date) => boolean {
    if (!matcher) return () => false
    if (typeof matcher === 'function') return matcher
    const set = new Set(matcher)
    return (date) => set.has(toISO(date))
}

function parseValue(
    mode: 'single' | 'range',
    value: DatePickerValue,
    precision: DatePickerPrecision
): { single: Date | null; start: Date | null; end: Date | null } {
    const parse = precision === 'month' ? parseMonthISO : parseISO
    if (mode === 'range') {
        const v = (value as DateRange | null) ?? null
        return { single: null, start: parse(v?.start), end: parse(v?.end) }
    }
    return { single: parse(value as string | null), start: null, end: null }
}

function buildCalendar(viewDate: Date): PickerDay[] {
    const year = viewDate.getFullYear()
    const month = viewDate.getMonth()
    const today = new Date()

    const firstDow = new Date(year, month, 1).getDay()
    const leadDays = firstDow === 0 ? 6 : firstDow - 1
    const start = new Date(year, month, 1 - leadDays)

    return Array.from({ length: 42 }, (_, i) => {
        const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
        return {
            date,
            isCurrentMonth: date.getMonth() === month,
            isToday: sameDay(date, today),
        }
    })
}

export default function DatePicker({
    mode = 'single',
    precision = 'day',
    value,
    defaultValue,
    onChange,
    placeholder = precision === 'month'
        ? mode === 'range'
            ? 'Select a month range'
            : 'Select a month'
        : mode === 'range'
          ? 'Select a date range'
          : 'Select a date',
    disabled = false,
    minDate,
    maxDate,
    disabledDates,
    errorDates,
    displayLabel,
    clearable = true,
    compact = false,
    look = 'field',
    className = '',
}: DatePickerProps) {
    const asButton = look === 'button'
    const isRange = mode === 'range'
    const isMonth = precision === 'month'
    // The grid a month-precision picker lives in — it never drills down to days.
    const baseView: CalendarView = isMonth ? 'months' : 'days'
    const serialize = (date: Date) => (isMonth ? toMonthISO(date) : toISO(date))
    const isControlled = value !== undefined
    const initial = parseValue(mode, isControlled ? value : (defaultValue ?? null), precision)

    const [open, setOpen] = useState(false)
    const [viewDate, setViewDate] = useState(() =>
        startOfMonth(initial.single ?? initial.start ?? new Date())
    )
    const [selectedDate, setSelectedDate] = useState<Date | null>(initial.single)
    const [rangeStart, setRangeStart] = useState<Date | null>(initial.start)
    const [rangeEnd, setRangeEnd] = useState<Date | null>(initial.end)
    const [rangeSelecting, setRangeSelecting] = useState<'start' | 'end'>(
        initial.start && !initial.end ? 'end' : 'start'
    )
    const [hoverDate, setHoverDate] = useState<Date | null>(null)
    const [view, setView] = useState<CalendarView>(baseView)
    const containerRef = useRef<HTMLDivElement>(null)
    const triggerRef = useRef<HTMLButtonElement>(null)
    const menuRef = useRef<HTMLDivElement>(null)
    // Fixed-viewport coordinates for the portaled dropdown, so container
    // overflow can never clip it or grow a scrollbar.
    const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null)

    const menuWidth = isRange ? 320 : 288 // matches w-80 / w-72
    function positionMenu() {
        const trigger = triggerRef.current
        if (!trigger) return
        const rect = trigger.getBoundingClientRect()
        const gap = 8
        const margin = 8
        const vw = window.innerWidth
        const vh = window.innerHeight
        const width = Math.min(menuWidth, vw - margin * 2)
        const height = Math.min(menuRef.current?.offsetHeight ?? 360, vh - margin * 2)

        let left = rect.left
        if (left + width > vw - margin) left = vw - width - margin // keep the right edge on-screen
        if (left < margin) left = margin

        // Drop below the trigger; flip above when there isn't room and there is
        // above. When neither side fits, take the roomier one and clamp it into
        // the viewport — overlapping the trigger beats running off the screen.
        const below = vh - rect.bottom - gap - margin
        const above = rect.top - gap - margin
        let top = rect.bottom + gap
        if (height > below && (height <= above || above > below)) top = rect.top - gap - height
        top = Math.max(margin, Math.min(top, vh - height - margin))
        setMenuPos({ top, left })
    }

    // Keep the dropdown pinned to the trigger while open, even as ancestors scroll.
    // A layout effect, so the first placement uses the menu's measured height
    // rather than the estimate, before anything paints.
    useLayoutEffect(() => {
        if (!open) return
        positionMenu()
        const handler = () => positionMenu()
        window.addEventListener('scroll', handler, true)
        window.addEventListener('resize', handler)
        return () => {
            window.removeEventListener('scroll', handler, true)
            window.removeEventListener('resize', handler)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, view, isRange])

    // Reconcile internal state with a controlled value during render
    // (React's endorsed "adjust state when a prop changes" pattern).
    const valueKey = isControlled ? JSON.stringify(value ?? null) : ''
    const [lastValueKey, setLastValueKey] = useState(valueKey)
    if (isControlled && valueKey !== lastValueKey) {
        const p = parseValue(mode, value ?? null, precision)
        setSelectedDate(p.single)
        setRangeStart(p.start)
        setRangeEnd(p.end)
        setRangeSelecting(p.start && !p.end ? 'end' : 'start')
        setLastValueKey(valueKey)
    }

    // Close on outside click. The menu is portaled outside the container, so it
    // gets its own ref check — otherwise clicking inside it would close it.
    useEffect(() => {
        if (!open) return
        function handle(event: MouseEvent) {
            const target = event.target as Node
            const inTrigger = containerRef.current?.contains(target)
            const inMenu = menuRef.current?.contains(target)
            if (!inTrigger && !inMenu) setOpen(false)
        }
        document.addEventListener('mousedown', handle)
        return () => document.removeEventListener('mousedown', handle)
    }, [open])

    const days = useMemo(() => buildCalendar(viewDate), [viewDate])

    const matchDisabled = useMemo(() => normalizeMatcher(disabledDates), [disabledDates])
    const matchError = useMemo(() => normalizeMatcher(errorDates), [errorDates])
    const minD = useMemo(() => parseISO(minDate), [minDate])
    const maxD = useMemo(() => parseISO(maxDate), [maxDate])

    function dayStatus(date: Date): DayStatus {
        if (matchError(date)) return 'error'
        if (matchDisabled(date)) return 'disabled'
        if (minD && date < minD) return 'disabled'
        if (maxD && date > maxD) return 'disabled'
        return 'normal'
    }

    /**
     * Month-precision bounds compare at month granularity, so a `minDate` of
     * "2026-03-14" still leaves March selectable rather than disabling its own month.
     */
    function monthStatus(date: Date): DayStatus {
        const key = toMonthISO(date)
        if (minDate && key < minDate.slice(0, 7)) return 'disabled'
        if (maxDate && key > maxDate.slice(0, 7)) return 'disabled'
        return 'normal'
    }

    const hasValue = isRange ? !!(rangeStart || rangeEnd) : !!selectedDate
    const monthLabel = viewDate.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })

    const triggerLabel = (() => {
        const short = isMonth ? formatMonthShort : formatShort
        if (isRange) {
            if (!rangeStart && !rangeEnd) return ''
            const s = rangeStart ? short(rangeStart) : '…'
            const e = rangeEnd ? short(rangeEnd) : '…'
            // A range covering one month reads better as just that month.
            if (isMonth && rangeStart && rangeEnd && sameMonth(rangeStart, rangeEnd))
                return formatMonthLong(rangeStart)
            return `${s} → ${e}`
        }
        if (!selectedDate) return ''
        return isMonth ? formatMonthLong(selectedDate) : formatLong(selectedDate)
    })()

    const rangeHint = (() => {
        if (!isRange) return ''
        const unit = isMonth ? 'month' : 'date'
        const short = isMonth ? formatMonthShort : formatShort
        if (rangeSelecting === 'start') return `Select start ${unit}`
        return rangeStart ? `From ${short(rangeStart)} — select end ${unit}` : `Select end ${unit}`
    })()

    // Visual range bounds, accounting for hover preview and reversed selection.
    const { vStart, vEnd } = (() => {
        if (!rangeStart) return { vStart: null as Date | null, vEnd: null as Date | null }
        const end = rangeEnd ?? (rangeSelecting === 'end' ? hoverDate : null)
        if (!end) return { vStart: rangeStart, vEnd: null as Date | null }
        return rangeStart <= end
            ? { vStart: rangeStart, vEnd: end }
            : { vStart: end, vEnd: rangeStart }
    })()

    function isInRange(day: PickerDay) {
        return !!vStart && !!vEnd && day.date >= vStart && day.date <= vEnd
    }
    function isVisualStart(day: PickerDay) {
        return !!vStart && sameDay(day.date, vStart)
    }
    function isVisualEnd(day: PickerDay) {
        return !!vEnd && sameDay(day.date, vEnd)
    }

    function emitSingle(date: Date | null) {
        onChange?.(date ? serialize(date) : '')
    }
    function emitRange(s: Date | null, e: Date | null) {
        onChange?.({ start: s ? serialize(s) : '', end: e ? serialize(e) : '' })
    }

    function toggle() {
        if (disabled) return
        if (open) {
            setOpen(false)
            return
        }
        const base = (isRange ? rangeStart : selectedDate) ?? new Date()
        setViewDate(startOfMonth(base))
        setHoverDate(null)
        setView(baseView)
        setRangeSelecting(isRange && rangeStart && !rangeEnd ? 'end' : 'start')
        positionMenu() // place it before paint to avoid a flash at the origin
        setOpen(true)
    }

    function goPrev() {
        const y = viewDate.getFullYear()
        const m = viewDate.getMonth()
        if (view === 'days') setViewDate(new Date(y, m - 1, 1))
        else if (view === 'months') setViewDate(new Date(y - 1, m, 1))
        else setViewDate(new Date(y - YEARS_PER_PAGE, m, 1))
    }

    function goNext() {
        const y = viewDate.getFullYear()
        const m = viewDate.getMonth()
        if (view === 'days') setViewDate(new Date(y, m + 1, 1))
        else if (view === 'months') setViewDate(new Date(y + 1, m, 1))
        else setViewDate(new Date(y + YEARS_PER_PAGE, m, 1))
    }

    // Header label drills up: days -> months -> years.
    function cycleHeaderView() {
        setView((v) => (v === 'days' ? 'months' : 'years'))
    }

    function selectMonth(monthIndex: number) {
        const date = new Date(viewDate.getFullYear(), monthIndex, 1)

        // At day precision the month grid is only navigation — drill into the days.
        if (!isMonth) {
            setViewDate(date)
            setView('days')
            return
        }

        if (monthStatus(date) !== 'normal') return

        if (!isRange) {
            setSelectedDate(date)
            emitSingle(date)
            setOpen(false)
            return
        }

        if (rangeSelecting === 'start') {
            setRangeStart(date)
            setRangeEnd(null)
            setRangeSelecting('end')
        } else if (rangeStart && date >= rangeStart) {
            setRangeEnd(date)
            emitRange(rangeStart, date)
            setRangeSelecting('start')
            setOpen(false)
        } else {
            // Clicked before the start — treat as a new start.
            setRangeStart(date)
            setRangeEnd(null)
        }
    }

    function selectYear(year: number) {
        setViewDate(new Date(year, viewDate.getMonth(), 1))
        setView('months')
    }

    function goToday() {
        setViewDate(startOfMonth(new Date()))
        setView(baseView)
    }

    function selectDate(day: PickerDay) {
        if (dayStatus(day.date) !== 'normal') return

        if (!isRange) {
            setSelectedDate(day.date)
            emitSingle(day.date)
            setOpen(false)
            return
        }

        if (rangeSelecting === 'start') {
            setRangeStart(day.date)
            setRangeEnd(null)
            setRangeSelecting('end')
        } else if (rangeStart && day.date >= rangeStart) {
            setRangeEnd(day.date)
            emitRange(rangeStart, day.date)
            setRangeSelecting('start')
            setOpen(false)
        } else {
            // Clicked before the start — treat as a new start.
            setRangeStart(day.date)
            setRangeEnd(null)
        }
    }

    function clearValue(event: ReactMouseEvent) {
        event.stopPropagation()
        if (isRange) {
            setRangeStart(null)
            setRangeEnd(null)
            setRangeSelecting('start')
            emitRange(null, null)
        } else {
            setSelectedDate(null)
            emitSingle(null)
        }
    }

    function dayClass(day: PickerDay): string {
        const base =
            'relative z-10 grid h-8 w-8 place-items-center rounded-full text-xs transition-colors duration-100 '

        const status = dayStatus(day.date)
        if (status === 'error')
            return base + 'cursor-not-allowed bg-red-50 font-medium text-red-500 line-through'
        if (status === 'disabled')
            return (
                base +
                'cursor-not-allowed font-normal text-neutral-300 line-through decoration-neutral-200'
            )

        if (!isRange) {
            if (selectedDate && sameDay(day.date, selectedDate))
                return base + 'bg-neutral-950 font-bold text-white'
            if (day.isToday)
                return (
                    base +
                    'border-2 border-neutral-950 font-bold text-neutral-900 hover:bg-neutral-100'
                )
            if (day.isCurrentMonth)
                return base + 'font-medium text-neutral-700 hover:bg-neutral-100'
            return base + 'font-normal text-neutral-300 hover:bg-neutral-50'
        }

        const start = isVisualStart(day)
        const end = isVisualEnd(day)
        const inRange = isInRange(day)

        if (start || end) return base + 'bg-neutral-950 font-bold text-white'
        if (day.isToday && !inRange)
            return (
                base + 'border-2 border-neutral-950 font-bold text-neutral-900 hover:bg-neutral-200'
            )
        if (inRange)
            return (
                base +
                (day.isCurrentMonth
                    ? 'font-medium text-neutral-900 hover:bg-neutral-200'
                    : 'font-normal text-neutral-500')
            )
        if (day.isCurrentMonth) return base + 'font-medium text-neutral-700 hover:bg-neutral-100'
        return base + 'font-normal text-neutral-300 hover:bg-neutral-50'
    }

    const today = new Date()
    const yearPageStart = Math.floor(viewDate.getFullYear() / YEARS_PER_PAGE) * YEARS_PER_PAGE
    const yearPage = Array.from({ length: YEARS_PER_PAGE }, (_, i) => yearPageStart + i)
    const headerLabel =
        view === 'days'
            ? monthLabel
            : view === 'months'
              ? String(viewDate.getFullYear())
              : `${yearPageStart} – ${yearPageStart + YEARS_PER_PAGE - 1}`

    const gridCellClass = (
        selected: boolean,
        isCurrent: boolean,
        opts: { inRange?: boolean; disabled?: boolean } = {}
    ) =>
        [
            'h-9 rounded-xl text-sm transition-colors duration-150',
            opts.disabled
                ? 'cursor-not-allowed font-normal text-neutral-300 line-through decoration-neutral-200'
                : selected
                  ? 'bg-neutral-950 font-semibold text-white'
                  : opts.inRange
                    ? 'bg-neutral-100 font-medium text-neutral-900 hover:bg-neutral-200'
                    : isCurrent
                      ? 'border border-neutral-950 font-semibold text-neutral-900 hover:bg-neutral-100'
                      : 'font-medium text-neutral-700 hover:bg-neutral-100',
        ].join(' ')

    /** A month cell's selected state: the picked month(s) at month precision,
     *  and merely the month being browsed at day precision. */
    function monthSelected(monthIndex: number): boolean {
        if (!isMonth) return monthIndex === viewDate.getMonth()
        const date = new Date(viewDate.getFullYear(), monthIndex, 1)
        if (!isRange) return !!selectedDate && sameMonth(date, selectedDate)
        return (
            (!!rangeStart && sameMonth(date, rangeStart)) ||
            (!!rangeEnd && sameMonth(date, rangeEnd))
        )
    }

    function monthInRange(monthIndex: number): boolean {
        if (!isMonth || !isRange || !vStart || !vEnd) return false
        const date = new Date(viewDate.getFullYear(), monthIndex, 1)
        return date >= startOfMonth(vStart) && date <= startOfMonth(vEnd)
    }

    const triggerClasses = asButton
        ? [
              // Same as BarButton's outline look (Blok), so it sits in a row of them.
              'inline-flex w-full h-11 lg:h-10 items-center justify-center gap-2.5 whitespace-nowrap px-[18px] text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-900 shadow-[inset_0_0_0_1px_#111111] outline-none transition-colors duration-150',
              open ? 'bg-neutral-100' : 'hover:bg-neutral-100',
              disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer',
          ].join(' ')
        : [
              // Same height, radius, type and focus as every other field (fieldStyles).
              'group flex h-11 w-full items-center gap-3 rounded-lg border bg-white pl-3.5 pr-3 text-[15px] lg:h-10 outline-none focus-visible:outline-none transition-[border-color,box-shadow] duration-150',
              open
                  ? 'border-neutral-900 shadow-[inset_0_0_0_1px_#111111]'
                  : 'border-neutral-400 hover:border-neutral-900 focus-visible:border-neutral-900 focus-visible:shadow-[inset_0_0_0_1px_#111111]',
              disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
          ].join(' ')
    // A button says what it does even before a date is picked ("Set a target date").
    const label = asButton
        ? (displayLabel ?? (hasValue ? triggerLabel : placeholder))
        : hasValue
          ? (displayLabel ?? triggerLabel)
          : placeholder

    return (
        <div ref={containerRef} className={`relative ${asButton ? 'inline-block' : ''} ${className}`}>
            {/* Trigger */}
            <button
                ref={triggerRef}
                type="button"
                onClick={toggle}
                disabled={disabled}
                aria-haspopup="dialog"
                aria-expanded={open}
                className={triggerClasses}
            >
                {asButton ? (
                    <>
                        <i className="fa-regular fa-calendar text-[12px]" aria-hidden="true" />
                        <span>{label}</span>
                    </>
                ) : (
                    <>
                        {!compact && (
                            <i
                                className="fa-regular fa-calendar shrink-0 text-sm text-neutral-500"
                                aria-hidden="true"
                            />
                        )}
                        <span
                            className={`min-w-0 flex-1 truncate ${compact ? 'text-center' : 'text-left'} ${hasValue ? 'text-neutral-900' : 'text-neutral-500'}`}
                        >
                            {label}
                        </span>
                        {hasValue && clearable && !disabled ? (
                            <span
                                onClick={clearValue}
                                role="button"
                                aria-label="Clear"
                                className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-neutral-300 transition-colors duration-150 hover:bg-neutral-200 hover:text-neutral-600"
                            >
                                <i className="fa-solid fa-xmark text-[11px]" aria-hidden="true" />
                            </span>
                        ) : compact ? null : (
                            <i
                                className={`fa-solid fa-chevron-down shrink-0 text-[11px] text-neutral-300 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
                                aria-hidden="true"
                            />
                        )}
                    </>
                )}
            </button>

            {/* Dropdown — portaled to the body and fixed to the viewport so no
                ancestor's overflow can clip it or grow a scrollbar. */}
            {open &&
                menuPos &&
                createPortal(
                <div
                    ref={menuRef}
                    style={{ position: 'fixed', top: menuPos.top, left: menuPos.left }}
                    className={`z-[100] max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] overflow-y-auto border border-neutral-900 bg-white p-4 ${isRange ? 'w-80' : 'w-72'}`}
                >
                    {/* Header nav */}
                    <div className="mb-3 flex items-center justify-between gap-2">
                        <button
                            type="button"
                            onClick={goPrev}
                            aria-label="Previous"
                            className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-neutral-200 text-neutral-500 sm:h-8 sm:w-8 transition-colors duration-150 hover:border-neutral-300 hover:bg-neutral-50"
                        >
                            <i className="fa-solid fa-chevron-left text-xs" aria-hidden="true" />
                        </button>
                        <button
                            type="button"
                            onClick={cycleHeaderView}
                            disabled={view === 'years'}
                            className="flex-1 rounded-lg py-1 text-sm font-bold text-neutral-900 transition-colors duration-150 hover:bg-neutral-100 disabled:cursor-default disabled:hover:bg-transparent"
                        >
                            {headerLabel}
                        </button>
                        <button
                            type="button"
                            onClick={goNext}
                            aria-label="Next"
                            className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-neutral-200 text-neutral-500 sm:h-8 sm:w-8 transition-colors duration-150 hover:border-neutral-300 hover:bg-neutral-50"
                        >
                            <i className="fa-solid fa-chevron-right text-xs" aria-hidden="true" />
                        </button>
                    </div>

                    {/* Days view */}
                    {view === 'days' && (
                        <>
                            {isRange && (
                                <p className="mb-3 text-center text-[11px] font-medium text-neutral-500">
                                    {rangeHint}
                                </p>
                            )}

                            <div className="mb-1 grid grid-cols-7">
                                {WEEKDAYS.map((d) => (
                                    <div
                                        key={d}
                                        className="py-1 text-center text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-600"
                                    >
                                        {d}
                                    </div>
                                ))}
                            </div>

                            <div
                                className="grid grid-cols-7"
                                onMouseLeave={() => setHoverDate(null)}
                            >
                                {days.map((day) => (
                                    <div
                                        key={day.date.toISOString()}
                                        className="relative flex h-9 items-center justify-center"
                                    >
                                        {isRange && isInRange(day) && (
                                            <>
                                                {!isVisualStart(day) && (
                                                    <div className="pointer-events-none absolute inset-y-0.5 left-0 right-1/2 bg-neutral-100" />
                                                )}
                                                {!isVisualEnd(day) && (
                                                    <div className="pointer-events-none absolute inset-y-0.5 left-1/2 right-0 bg-neutral-100" />
                                                )}
                                            </>
                                        )}
                                        <button
                                            type="button"
                                            disabled={dayStatus(day.date) !== 'normal'}
                                            onClick={() => selectDate(day)}
                                            onMouseEnter={() => {
                                                if (
                                                    isRange &&
                                                    rangeSelecting === 'end' &&
                                                    dayStatus(day.date) === 'normal'
                                                )
                                                    setHoverDate(day.date)
                                            }}
                                            className={dayClass(day)}
                                        >
                                            {day.date.getDate()}
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </>
                    )}

                    {/* Months view */}
                    {view === 'months' && (
                        <>
                            {isMonth && isRange && (
                                <p className="mb-3 text-center text-[11px] font-medium text-neutral-500">
                                    {rangeHint}
                                </p>
                            )}
                            <div
                                className="grid grid-cols-3 gap-1"
                                onMouseLeave={() => setHoverDate(null)}
                            >
                                {MONTHS.map((label, i) => {
                                    const date = new Date(viewDate.getFullYear(), i, 1)
                                    const off = isMonth && monthStatus(date) !== 'normal'
                                    return (
                                        <button
                                            key={label}
                                            type="button"
                                            disabled={off}
                                            onClick={() => selectMonth(i)}
                                            onMouseEnter={() => {
                                                if (isMonth && isRange && rangeSelecting === 'end' && !off)
                                                    setHoverDate(date)
                                            }}
                                            className={gridCellClass(
                                                monthSelected(i),
                                                i === today.getMonth() &&
                                                    viewDate.getFullYear() === today.getFullYear(),
                                                { inRange: monthInRange(i), disabled: off }
                                            )}
                                        >
                                            {label}
                                        </button>
                                    )
                                })}
                            </div>
                        </>
                    )}

                    {/* Years view */}
                    {view === 'years' && (
                        <div className="grid grid-cols-3 gap-1">
                            {yearPage.map((yr) => (
                                <button
                                    key={yr}
                                    type="button"
                                    onClick={() => selectYear(yr)}
                                    className={gridCellClass(
                                        yr === viewDate.getFullYear(),
                                        yr === today.getFullYear()
                                    )}
                                >
                                    {yr}
                                </button>
                            ))}
                        </div>
                    )}

                    {/* Footer */}
                    <div className="mt-3 flex items-center justify-between pt-3">
                        <button
                            type="button"
                            onClick={goToday}
                            className="inline-flex items-center gap-1.5 rounded-[10px] px-3 h-8 text-xs font-medium text-neutral-600 transition-colors duration-150 hover:bg-neutral-100 hover:text-neutral-900"
                        >
                            <i className="fa-regular fa-calendar-check" aria-hidden="true" />
                            {isMonth ? 'This month' : 'Today'}
                        </button>
                        {/* The button look has no "x" on its trigger, so clearing lives here. */}
                        {asButton && clearable && hasValue && !disabled && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    clearValue(e)
                                    setOpen(false)
                                }}
                                className="inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium text-neutral-600 transition-colors duration-150 hover:bg-neutral-100 hover:text-neutral-900"
                            >
                                <i className="fa-solid fa-xmark" aria-hidden="true" />
                                Clear
                            </button>
                        )}
                    </div>
                </div>,
                    document.body
                )}
        </div>
    )
}
