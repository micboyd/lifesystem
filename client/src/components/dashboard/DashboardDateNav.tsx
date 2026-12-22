import DatePicker, { type DatePickerValue } from '../DatePicker'
import { ArrowButton, BarButton } from '../Blok'
import { addDays, todayKey } from '../../lib/calendar'
import { useMediaQuery } from '../planner/WeekPlannerUI'

/** "Fri 20 Nov" (with the year when it isn't this one): fits beside the arrows on a phone. */
function shortLabel(date: string): string {
    const d = new Date(`${date}T00:00:00`)
    const sameYear = d.getFullYear() === new Date().getFullYear()
    return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
}

interface Props {
    date: string
    onChange: (date: string) => void
}

export default function DashboardDateNav({ date, onChange }: Props) {
    const isToday = date === todayKey()
    const narrow = !useMediaQuery('(min-width: 640px)')

    return (
        // One tidy full-width row on phones: left-packing these wrapped "Today"
        // onto a line of its own, which read as a mistake.
        <div className="flex w-full items-center gap-2 lg:w-auto">
            <ArrowButton dir="prev" label="Previous day" onClick={() => onChange(addDays(date, -1))} />

            <DatePicker
                value={date}
                clearable={false}
                look="button"
                displayLabel={narrow ? shortLabel(date) : undefined}
                className="min-w-0 flex-1 lg:flex-none"
                onChange={(v: DatePickerValue) => {
                    if (typeof v === 'string' && v) onChange(v)
                }}
            />

            <ArrowButton dir="next" label="Next day" onClick={() => onChange(addDays(date, 1))} />

            <BarButton line onClick={() => onChange(todayKey())} disabled={isToday} className="shrink-0">
                Today
            </BarButton>
        </div>
    )
}
