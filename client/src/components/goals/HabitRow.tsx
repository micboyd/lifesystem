import DropdownMenu, { type MenuEntry } from '../DropdownMenu'

import { streakFor } from '../../lib/habitSystem'
import { MoreTrigger } from './ui'
import type { HabitDef } from '../../types'

interface HabitRowProps {
    habit: HabitDef
    /** Dates this habit was completed on. */
    done: Set<string> | undefined
    /** The run of dates the dot strip covers, oldest first, ending today. */
    days: string[]
    today: string
    busy: boolean
    onToggle: () => void
    menu: MenuEntry[]
    /** The goals it feeds, where the row isn't already under one. */
    feeds?: string[]
}

/**
 * One habit: what it is, how the last fortnight went, and today's tick. The dot
 * strip is the point — a slipping habit shows as gaps before it shows anywhere
 * else.
 */
export default function HabitRow({ habit, done, days, today, busy, onToggle, menu, feeds = [] }: HabitRowProps) {
    const doneToday = done?.has(today) ?? false
    const streak = streakFor(done, today)

    return (
        <div className="flex min-h-[60px] items-center gap-3 bg-white py-2 pl-3 pr-2">
            <button
                type="button"
                onClick={onToggle}
                disabled={busy}
                aria-pressed={doneToday}
                aria-label={doneToday ? `Untick ${habit.name}` : `Tick ${habit.name} for today`}
                className="grid h-11 w-11 shrink-0 place-items-center disabled:opacity-50"
            >
                <span
                    className={`grid h-[22px] w-[22px] place-items-center transition-colors ${
 doneToday ? 'bg-neutral-900 text-white' : 'bg-white text-transparent shadow-[inset_0_0_0_1.5px_#9e9e9e] hover:shadow-[inset_0_0_0_1.5px_#111111]'
 }`}
                >
                    <i className="fa-solid fa-check text-[11px]" aria-hidden="true" />
                </span>
            </button>

            <div className="min-w-0 flex-1">
                <p className={`truncate font-medium ${doneToday ? 'text-neutral-600 line-through decoration-neutral-400' : 'text-neutral-900'}`}>{habit.name}</p>
                {feeds.length > 0 && <p className="truncate text-[13px] text-neutral-600">For {feeds.join(', ')}</p>}
                <div className="mt-1.5 flex items-center gap-3">
                    <div className="flex gap-1" aria-label="Last 14 days">
                        {days.map((d, i) => (
                            <span
                                key={d}
                                title={d}
                                className={`h-2 w-2 ${
 done?.has(d) ? 'bg-neutral-900' : 'bg-[#e2e2e2]'
 } ${i < days.length - 7 ? 'hidden sm:block' : ''}`}
                            />
                        ))}
                    </div>
                    {streak > 0 && (
                        <span className="text-[12px] tabular-nums text-neutral-600">
                            {streak}-day streak
                        </span>
                    )}
                </div>
            </div>

            <DropdownMenu align="right" trigger={<MoreTrigger label={`${habit.name} options`} />} items={menu} />

        </div>
    )
}
