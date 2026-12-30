import { ArrowButton, BarButton } from '../Blok'
import { addDays, formatWeekLong, formatWeekRange, todayKey } from '../../lib/calendar'
import { mondayOf } from '../../lib/timeboxSnapshot'
import { relativeWeekLabel } from './WeekPlannerUI'

/**
 * The week everything below is about, and the way to another. A page has one,
 * at the top, and it stays in view under the app's own bar as you scroll; the
 * screens below just show the week it says. Used by Nutrition and Fitness.
 * It's 72px high: the Shopping list's progress sticks just below it.
 */
export default function WeekBar({ week, onWeek }: { week: string; onWeek: (monday: string) => void }) {
    const thisMonday = mondayOf(todayKey())
    const end = addDays(week, 6)
    return (
        <section
            aria-label="Week"
            className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 flex h-18 items-center justify-between gap-3 border-b sm:gap-4 border-hairline bg-canvas px-5 sm:px-10 lg:top-18"
        >
            <p aria-live="polite" className="min-w-0 lg:flex lg:items-baseline lg:gap-4">
                <span className="block whitespace-nowrap text-[21px] font-medium leading-tight tracking-[-0.02em] text-neutral-900 sm:text-[24px] lg:text-[28px]">{relativeWeekLabel(week, thisMonday)}</span>
                <span className="block truncate text-[13px] leading-tight min-[360px]:text-[15px] text-neutral-600 sm:text-[17px] lg:text-[20px]">
                    <span className="sm:hidden">{formatWeekRange(week, end)}</span>
                    <span className="hidden sm:inline">{formatWeekLong(week, end)}</span>
                </span>
            </p>
            <div className="flex shrink-0 items-center gap-1.5">
                {week !== thisMonday && <BarButton className="px-3! sm:px-[18px]!" onClick={() => onWeek(thisMonday)}>This week</BarButton>}
                <ArrowButton dir="prev" label="Previous week" onClick={() => onWeek(addDays(week, -7))} />
                <ArrowButton dir="next" label="Next week" onClick={() => onWeek(addDays(week, 7))} />
            </div>
        </section>
    )
}
