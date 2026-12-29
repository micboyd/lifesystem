import { KIT_ITEMS, KIT_NAMES, roughTime, type CookPlan, type KitCount } from '../../lib/cookPlan'
import { PortionCounter } from './recipeParts'

/** The pans and trays this cook needs beside the ones you have, and what washing up between uses adds. */
export default function CookKit({
    plan,
    roomy,
    own,
    onOwn,
}: {
    plan: CookPlan
    /** The same cook with no limit on pans and trays. */
    roomy: CookPlan
    own: Partial<KitCount>
    onOwn: (own: Partial<KitCount>) => void
}) {
    const items = KIT_ITEMS.filter((i) => roomy.needs[i] > 0)
    if (items.length === 0) return null
    const longer = plan.total - roomy.total
    const short = items.some((i) => own[i] !== undefined && own[i] < roomy.needs[i])
    return (
        <div>
            <ul className="divide-y divide-[#ededed] rounded-xl border border-neutral-200">
                {items.map((i) => (
                    <li key={i} className="flex min-h-[68px] items-center gap-4 px-4 py-3">
                        <div className="min-w-0 flex-1">
                            <p className="text-[17px] leading-snug text-neutral-900 first-letter:uppercase">{KIT_NAMES[i]}s</p>
                            <p className="mt-0.5 text-[14px] tabular-nums text-neutral-600">Needs {roomy.needs[i]}</p>
                        </div>
                        <div className="shrink-0">
                            <p className="mb-1 text-center text-[13px] text-neutral-600">You have</p>
                            <PortionCounter
                                value={own[i] ?? roomy.needs[i]}
                                onChange={(n) => onOwn({ ...own, [i]: n })}
                                // One large one is the least anything can be cooked in.
                                min={i === 'largeTray' || i === 'largePan' ? 1 : 0}
                                of={KIT_NAMES[i]}
                            />
                        </div>
                    </li>
                ))}
            </ul>
            <p className="mt-3 text-[14px] text-neutral-600" aria-live="polite">
                {!short
                    ? 'That’s enough, so nothing has to be washed to use again.'
                    : longer >= 3
                      ? `Washing them to use again adds about ${roughTime(longer)}. It’s in the steps.`
                      : 'Washing them to use again fits into the waiting time, so it takes no longer.'}
            </p>
        </div>
    )
}
