import { ArrowButton, BarButton } from '../Blok'
import { relativeWeekLabel } from '../planner/WeekPlannerUI'
import { addDays, formatWeekLong, formatWeekRange, todayKey } from '../../lib/calendar'
import { mondayOf } from './NutritionPlanner'

/** The week on show, and the way to another. The Planner, Shopping list and Cook share one week, so it moves all three. */
export default function WeekPicker({ week, onWeek }: { week: string; onWeek: (monday: string) => void }) {
    const thisMonday = mondayOf(todayKey())
    const end = addDays(week, 6)
    const relative = relativeWeekLabel(week, thisMonday)
    return (
        <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
                {relative && <p className="text-[17px] font-medium leading-snug text-neutral-900">{relative}</p>}
                <p className={relative ? 'text-[14px] text-neutral-600' : 'text-[17px] font-medium text-neutral-900'}>
                    <span className="sm:hidden">{formatWeekRange(week, end)}</span>
                    <span className="hidden sm:inline">{formatWeekLong(week, end)}</span>
                </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
                {week !== thisMonday && <BarButton onClick={() => onWeek(thisMonday)}>This week</BarButton>}
                <ArrowButton dir="prev" label="Previous week" onClick={() => onWeek(addDays(week, -7))} />
                <ArrowButton dir="next" label="Next week" onClick={() => onWeek(addDays(week, 7))} />
            </div>
        </div>
    )
}
