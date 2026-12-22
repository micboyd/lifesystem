import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import TodoDayList from '../components/todos/TodoDayList'
import DatePicker from '../components/DatePicker'
import { ArrowButton, BarButton, CAPS, Eyebrow } from '../components/Blok'
import { useDataVersion } from '../context/DataSyncContext'
import { addDays, formatDateLong, todayKey } from '../lib/calendar'
import { dayLabel } from '../lib/todos'
import { listTodos } from '../services/todos'
import type { Todo } from '../types'

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** The Monday of `date`'s week. */
function mondayOf(date: string): string {
    const [y, m, d] = date.split('-').map(Number)
    const dow = new Date(y, m - 1, d).getDay()
    return addDays(date, dow === 0 ? -6 : 1 - dow)
}

/**
 * To-dos: one day's list at a time (?date=YYYY-MM-DD, today by default), with
 * the week laid out above it so you can see what's waiting on each day.
 */
export default function Todos() {
    const [params, setParams] = useSearchParams()
    const today = todayKey()
    const param = params.get('date')
    const date = param && DATE.test(param) ? param : today
    const setDate = (d: string) => setParams(d === today ? {} : { date: d }, { replace: true })

    const weekStart = mondayOf(date)
    const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
    const version = useDataVersion('todos')
    const [weekItems, setWeekItems] = useState<Todo[]>([])
    useEffect(() => {
        let live = true
        listTodos(weekStart, addDays(weekStart, 6))
            .then((list) => live && setWeekItems(list))
            .catch(() => live && setWeekItems([]))
        return () => {
            live = false
        }
    }, [weekStart, version])

    return (
        <div className="mx-auto max-w-[1360px] px-5 pb-24 pt-6 sm:px-10 sm:pt-8">
            <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
                <div className="min-w-0">
                    <Eyebrow>To-dos · {formatDateLong(date)}</Eyebrow>
                    <div className="mt-2 flex items-center gap-5">
                        <h1 className="text-[36px] font-normal leading-[1.1] tracking-[-0.03em] sm:text-[48px]">
                            {dayLabel(date, today)}
                        </h1>
                        <div className="flex shrink-0 gap-1.5">
                            <ArrowButton
                                dir="prev"
                                label="Previous day"
                                onClick={() => setDate(addDays(date, -1))}
                            />
                            <ArrowButton
                                dir="next"
                                label="Next day"
                                onClick={() => setDate(addDays(date, 1))}
                            />
                        </div>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
                    {date !== today && (
                        <BarButton line onClick={() => setDate(today)}>
                            Today
                        </BarButton>
                    )}
                    <DatePicker
                        value={date}
                        onChange={(v) => typeof v === 'string' && setDate(v)}
                        displayLabel="Go to a day"
                        look="button"
                        clearable={false}
                    />
                    <BarButton to={`/calendar?view=day&date=${date}`} arrow>
                        Calendar
                    </BarButton>
                </div>
            </div>

            {/* The week: each day's open count; tap a day to open it. */}
            <nav
                aria-label="This week"
                className="mt-6 grid grid-cols-7 gap-[2px] bg-[#ededed] p-[2px] sm:mt-8"
            >
                {week.map((d) => {
                    const items = weekItems.filter((t) => t.date === d)
                    const open = items.filter((t) => !t.done).length
                    const allDone = items.length > 0 && open === 0
                    const active = d === date
                    const [y, m, day] = d.split('-').map(Number)
                    const wd = new Date(y, m - 1, day).toLocaleDateString('en-GB', {
                        weekday: 'short',
                    })
                    return (
                        <button
                            key={d}
                            type="button"
                            onClick={() => setDate(d)}
                            aria-current={active ? 'date' : undefined}
                            className={`flex min-h-[72px] flex-col items-start justify-between px-2 py-2 text-left sm:px-3 ${
                                active ? 'bg-neutral-900 text-white' : 'bg-white hover:bg-[#fafafa]'
                            }`}
                        >
                            <span
                                className={`${CAPS} text-[10px] ${active ? 'text-white/70' : d === today ? 'text-neutral-900' : 'text-neutral-600'}`}
                            >
                                {wd} {day}
                                {d === today && !active && (
                                    <span
                                        className="ml-1 inline-block h-1.5 w-1.5 bg-neutral-900 align-middle"
                                        aria-label="today"
                                    />
                                )}
                            </span>
                            <span className="text-[13px]">
                                {allDone ? (
                                    <span className={active ? 'text-white/80' : 'text-[#2f5a44]'}>
                                        All done
                                    </span>
                                ) : open > 0 ? (
                                    <>
                                        <span className="text-[20px] leading-none tracking-[-0.02em]">
                                            {open}
                                        </span>
                                        <span
                                            className={`ml-1 hidden sm:inline ${active ? 'text-white/70' : 'text-neutral-600'}`}
                                        >
                                            to do
                                        </span>
                                    </>
                                ) : (
                                    <span className={active ? 'text-white/50' : 'text-neutral-400'}>
                                        —
                                    </span>
                                )}
                            </span>
                        </button>
                    )
                })}
            </nav>
            <div className="flex justify-between text-[13px]">
                <button
                    type="button"
                    onClick={() => setDate(addDays(date, -7))}
                    className="py-3 text-neutral-600 hover:text-neutral-900"
                >
                    ← Last week
                </button>
                <button
                    type="button"
                    onClick={() => setDate(addDays(date, 7))}
                    className="py-3 text-neutral-600 hover:text-neutral-900"
                >
                    Next week →
                </button>
            </div>

            <div className="mt-8 max-w-3xl">
                <TodoDayList key={date} date={date} autoFocus />
            </div>

            <p className="mt-10 text-[13px] text-neutral-500">
                Also on each day in the{' '}
                <Link
                    to={`/calendar?view=day&date=${date}`}
                    className="underline underline-offset-4"
                >
                    calendar
                </Link>
                .
            </p>
        </div>
    )
}
