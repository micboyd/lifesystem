import { DoneTick } from '../Blok'
import type { CookAmount, CookStep } from '../../lib/cookPlan'

/** Pieces shared by the cook plan's overview and the step-by-step screen. */

const JOB: Record<CookStep['kind'], string> = {
    gather: 'Get ready',
    preheat: 'Oven',
    prep: 'Prep',
    cook: 'Cook',
    staple: 'Cook',
    out: 'Ready',
    box: 'Box up',
    store: 'Put away',
}

/** "Prep · Tikka chicken & cauliflower", or how many meals when it's for several. */
export function stepTitle(s: CookStep): string {
    const who = s.meals.length > 1 ? `${s.meals.length} meals` : s.meals[0]
    return [JOB[s.kind], who].filter(Boolean).join(' · ')
}

/** A small square of a meal's colour, always next to its name. */
export function Swatch({ colour }: { colour: string }) {
    return <span aria-hidden="true" className="inline-block h-2.5 w-2.5 shrink-0" style={{ background: colour }} />
}

/** What goes in and how much. With `onToggle`, a checklist. */
export function StepAmounts({
    amounts,
    ticked,
    onToggle,
    colour,
}: {
    amounts: CookAmount[]
    ticked?: Set<string>
    onToggle?: (name: string) => void
    /** Each meal's colour, shown beside its share. */
    colour?: (meal: string) => string
}) {
    return (
        <ul className="divide-y divide-[#ededed] border-y border-[#ededed]">
            {amounts.map((a, n) => {
                const done = !!ticked?.has(a.name)
                const body = (
                    <>
                        {onToggle && (
                            <span
                                aria-hidden="true"
                                className={`mt-px grid h-6 w-6 shrink-0 place-items-center ${done ? '' : 'border border-neutral-300 bg-white'}`}
                            >
                                {done && <DoneTick size={24} />}
                            </span>
                        )}
                        <span className="min-w-0 flex-1">
                            <span className={`block text-[17px] leading-snug ${done ? 'text-neutral-400 line-through' : 'text-neutral-900'}`}>{a.name}</span>
                            {a.handy && <span className={`mt-0.5 block text-[14px] leading-snug ${done ? 'text-neutral-400' : 'text-neutral-600'}`}>{a.handy}</span>}
                            {a.shares?.map((s) => (
                                <span key={s.meal} className="mt-1 flex justify-between gap-4 text-[14px] leading-snug text-neutral-600">
                                    <span className="flex min-w-0 items-baseline gap-2">
                                        {colour && <Swatch colour={colour(s.meal)} />}
                                        {s.meal}
                                    </span>
                                    <span className="shrink-0 tabular-nums">{s.amount}</span>
                                </span>
                            ))}
                            {a.split && <span className="mt-0.5 block text-[13px] leading-snug text-neutral-600">{a.split}</span>}
                        </span>
                        <span className={`shrink-0 text-[17px] tabular-nums ${done ? 'text-neutral-400' : 'text-neutral-900'}`}>{a.amount}</span>
                    </>
                )
                const heading = a.group && a.group !== amounts[n - 1]?.group
                return (
                    <li key={`${a.group ?? ''}${a.name}`}>
                        {heading && <p className="pt-4 text-[13px] font-medium text-neutral-600">{a.group}</p>}
                        {onToggle ? (
                            <button
                                type="button"
                                role="checkbox"
                                aria-checked={done}
                                onClick={() => onToggle(a.name)}
                                className="flex min-h-[56px] w-full items-start gap-4 py-3.5 text-left"
                            >
                                {body}
                            </button>
                        ) : (
                            <div className="flex items-start gap-4 py-3">{body}</div>
                        )}
                    </li>
                )
            })}
        </ul>
    )
}

/** So "1.37 kg" and "4½ tbsp" never break across lines. */
const keepTogether = (text: string) => text.replace(/([\d½]) (k?g|tsp|tbsp|litres|minutes)\b/g, '$1\u00a0$2')

/** A step's wording with the amounts in brackets picked out in bold. */
export function StepText({ text }: { text: string }) {
    return (
        <>
            {keepTogether(text).split(/(\([^)]*\d[^)]*\))/).map((part, n) =>
                n % 2 ? (
                    <strong key={n} className="font-semibold">
                        {part}
                    </strong>
                ) : (
                    part
                )
            )}
        </>
    )
}
