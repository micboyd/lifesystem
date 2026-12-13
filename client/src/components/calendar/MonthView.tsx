import { todayKey, addDays, getWeekStart, parseDateKey } from '../../lib/calendar'
import { DAY_STATUS_OPTIONS } from '../../types'
import { useCalendars } from '../../context/CalendarsContext'
import { colorsForEvent } from '../../lib/eventColors'
import type { Event, DayStatus, Part, Reminder, Birthday } from '../../types'
import ReminderChip from '../reminders/ReminderChip'
import DayMarkers from './DayMarkers'
import HiddenCalendarDots from './HiddenCalendarDots'

interface Props {
    focusDate: string
    events: Event[]
    statuses: DayStatus[]
    reminders: Reminder[]
    onOpenDay: (date: string) => void
    /** Accepted for a shared prop shape with the other views; unused here. */
    onOpenPart?: (date: string, part: Part) => void
    onOpenReminders: (date: string) => void
    onEventClick: (event: Event) => void
    onCreateEvent?: (date: string) => void
    /** Events on hidden calendars, keyed by date — drawn as presence dots. */
    hiddenByDate: Map<string, Event[]>
    onRevealCalendar: (calendarId: string) => void
    /** Birthdays keyed by MM-DD — drawn as a cake in the day header. */
    birthdaysByDay: Map<string, Birthday[]>
    onOpenBirthdays: (date: string) => void
}

const WEEKDAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MAX_VISIBLE = 3

export default function MonthView({
    focusDate,
    events,
    statuses,
    reminders,
    onOpenDay,
    onOpenReminders,
    onEventClick,
    onCreateEvent,
    hiddenByDate,
    onRevealCalendar,
    birthdaysByDay,
    onOpenBirthdays,
}: Props) {
    const { byId } = useCalendars()
    const tk = todayKey()
    const { year, month } = parseDateKey(focusDate)

    // Build the grid: start from the Sunday of the week containing the 1st
    const firstOfMonth = `${year}-${String(month + 1).padStart(2, '0')}-01`
    const gridStart = getWeekStart(firstOfMonth)
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const firstDow = new Date(year, month, 1).getDay()
    const totalCells = firstDow + daysInMonth > 35 ? 42 : 35
    const gridDays = Array.from({ length: totalCells }, (_, i) => addDays(gridStart, i))

    return (
        // Phones: fixed-width month that scrolls sideways so every day stays readable.
        // sm and up: unchanged, fills the width.
        <div className="overflow-x-auto overscroll-x-contain sm:overflow-visible">
            <section className="min-w-[784px] bg-[#ededed] p-[2px] sm:min-w-0">
                {/* Weekday headers */}
                <div className="label-caps grid grid-cols-7 gap-[2px] text-[10px] text-neutral-600 sm:text-[11px]">
                    {WEEKDAY_HEADERS.map((d) => (
                        <div key={d} className="bg-[#f7f7f7] px-1.5 py-2.5 sm:px-2">
                            {d}
                        </div>
                    ))}
                </div>

                {/* Day grid */}
                <div className="mt-[2px] grid grid-cols-7 gap-[2px]">
                    {gridDays.map((date) => {
                        const { month: cellMonth } = parseDateKey(date)
                        const isCurrentMonth = cellMonth === month
                        const isToday = date === tk
                        const isPast = date < tk
                        const status =
                            statuses.find((s) => s.startDate <= date && s.endDate >= date) ?? null
                        const dayNum = parseInt(date.slice(8))

                        // All events touching this date (deduped by _id)
                        const seen = new Set<string>()
                        const dayEvents = events.filter((e) => {
                            if (date < e.startDate || date > e.endDate) return false
                            if (seen.has(e._id)) return false
                            seen.add(e._id)
                            return true
                        })

                        const visible = dayEvents.slice(0, MAX_VISIBLE)
                        const overflow = dayEvents.length - MAX_VISIBLE

                        const dayReminders = reminders.filter((r) => r.date === date)

                        return (
                            <div
                                key={date}
                                onClick={() => onCreateEvent?.(date)}
                                className={[
                                    // Square days from lg up; phones keep a fixed height, as a
                                    // ~50px square couldn't fit a single event chip.
                                    'group/day flex min-h-28 min-w-0 cursor-pointer flex-col gap-[3px] px-1 pb-2 pt-1.5 transition-colors sm:min-h-[132px] sm:px-1.5 lg:overflow-hidden',
                                    !isCurrentMonth || isPast
                                        ? 'bg-[#fafafa]'
                                        : 'bg-white hover:bg-[#fcfcfc]',
                                    isToday ? 'shadow-[inset_0_0_0_2px_#111111]' : '',
                                ].join(' ')}
                            >
                                {/* Leave bar */}
                                {status &&
                                    (() => {
                                        const opt = DAY_STATUS_OPTIONS.find(
                                            (o) => o.value === status.status
                                        )!
                                        return (
                                            <div
                                                className={`h-1 w-full ${opt.bg.replace('-100', '-400')}`}
                                            />
                                        )
                                    })()}

                                {/* Header: day markers (left) + day number (right) */}
                                <div className="flex min-h-7 items-center justify-between">
                                    <DayMarkers
                                        reminders={dayReminders}
                                        birthdays={birthdaysByDay.get(date.slice(5)) ?? []}
                                        onOpenReminders={() => onOpenReminders(date)}
                                        onOpenBirthdays={() => onOpenBirthdays(date)}
                                    />
                                    <HiddenCalendarDots
                                        events={hiddenByDate.get(date) ?? []}
                                        onReveal={onRevealCalendar}
                                    />
                                    <span
                                        onClick={(ev) => {
                                            ev.stopPropagation()
                                            onOpenDay(date)
                                        }}
                                        className={[
                                            'order-first inline-grid h-7 min-w-7 place-items-center px-1 text-[14px] hover:shadow-[inset_0_0_0_1px_#9e9e9e] sm:text-[15px]',
                                            isToday
                                                ? 'bg-neutral-900 text-white'
                                                : isCurrentMonth && !isPast
                                                  ? 'text-neutral-900'
                                                  : 'text-[#9e9e9e]',
                                        ].join(' ')}
                                    >
                                        {dayNum}
                                    </span>
                                </div>

                                {/* Reminder chips */}
                                {dayReminders.length > 0 && (
                                    <div className="mb-0.5">
                                        <ReminderChip
                                            reminders={dayReminders}
                                            onOpen={() => onOpenReminders(date)}
                                        />
                                    </div>
                                )}

                                {/* Event chips */}
                                <div className="flex flex-col gap-0.5">
                                    {visible.map((e) => {
                                        const colors = colorsForEvent(e, byId)
                                        return (
                                            <button
                                                key={e._id + date}
                                                type="button"
                                                onClick={(ev) => {
                                                    ev.stopPropagation()
                                                    onEventClick(e)
                                                }}
                                                className={`relative flex w-full items-center gap-1 truncate py-1 pl-[7px] pr-1.5 text-left text-[11px] font-medium leading-[1.25] text-neutral-900 transition hover:brightness-95 sm:py-1.5 sm:pl-2.5 sm:pr-2 sm:text-[13px] ${colors.light} ${date < tk ? 'opacity-55' : ''}`}
                                            >
                                                <span
                                                    className={`absolute inset-y-0 left-0 w-[3px] sm:w-1 ${colors.bg}`}
                                                    aria-hidden="true"
                                                />
                                                <span className="truncate">
                                                    {e.time && e.startDate === date && (
                                                        <span className="hidden tabular-nums sm:inline">
                                                            {e.time}{' '}
                                                        </span>
                                                    )}
                                                    {e.title}
                                                    {e.recurrence && (
                                                        <span className="sr-only"> (repeats)</span>
                                                    )}
                                                </span>
                                                {e.alcohol && (
                                                    <i
                                                        className="fa-solid fa-beer-mug-empty ml-auto shrink-0 text-[11px] text-[#b08410]"
                                                        aria-label="Drinking"
                                                    />
                                                )}
                                            </button>
                                        )
                                    })}
                                    {overflow > 0 && (
                                        <span className="px-1.5 text-[11px] text-neutral-600 sm:text-[12px]">
                                            +{overflow} more
                                        </span>
                                    )}
                                </div>
                            </div>
                        )
                    })}
                </div>
            </section>
        </div>
    )
}
