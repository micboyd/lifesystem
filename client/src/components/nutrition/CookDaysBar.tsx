import { COOK_DAY_NAMES, MAX_COOK_DAYS } from '../../lib/cookPlan'

/**
 * The days the week's cooking is split across (up to three), under the week
 * itself: the planner, the shopping list and Cook all go by it. Each cook makes
 * the meals from the day after it up to the next cook's day.
 */
export default function CookDaysBar({ days, onChange }: { days: number[]; onChange: (days: number[]) => void }) {
    const full = days.length >= MAX_COOK_DAYS
    const toggle = (d: number) => {
        if (days.includes(d)) {
            // There's always at least one cook.
            if (days.length > 1) onChange(days.filter((x) => x !== d))
        } else if (!full) onChange([...days, d].sort((a, b) => a - b))
    }
    return (
        <section aria-label="Cook days" className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-hairline px-5 py-2.5 sm:px-10">
            <p className="text-[14px] text-neutral-600">Cook on</p>
            <div role="group" aria-label="Days you cook on" className="flex gap-1">
                {COOK_DAY_NAMES.map((name, d) => {
                    const on = days.includes(d)
                    const blocked = (!on && full) || (on && days.length === 1)
                    return (
                        <button
                            key={name}
                            type="button"
                            aria-pressed={on}
                            aria-disabled={blocked || undefined}
                            title={!on && full ? `Up to ${MAX_COOK_DAYS} cooks a week` : undefined}
                            onClick={() => toggle(d)}
                            className={`h-10 w-10 text-[13px] lg:h-9 lg:w-9 ${
                                on ? 'bg-neutral-900 font-medium text-white' : blocked ? 'bg-[#f4f4f4] text-neutral-400' : 'bg-[#f4f4f4] text-neutral-700 hover:text-neutral-900'
                            }`}
                        >
                            {name}
                        </button>
                    )
                })}
            </div>
            <p className="text-[13px] text-neutral-500 max-sm:hidden max-lg:basis-full">
                {days.length === 1 ? `One cook, the day before. Pick up to ${MAX_COOK_DAYS} days to split it.` : 'Each cook makes the meals from the next day up to the next cook.'}
            </p>
        </section>
    )
}
