import { roughTime, type CookPlan, type CookStep } from '../../lib/cookPlan'
import { StepText, stepTitle, Swatch } from './cookParts'

/**
 * The whole session as numbered steps in three parts (prep, cook, box up).
 * Each step says which meal it's for, and the oven and hob steps are tied
 * together: one says to set a timer and which step it's for; that step says
 * which timer it's waiting on. Gaps say what you're waiting for.
 */
export default function RunningOrder({ plan, colour }: { plan: CookPlan; colour: (meals: string | string[]) => string }) {
    const { steps } = plan
    // Numbered as on the cooking screen, where getting everything out comes before step 1.
    const number = new Map(steps.filter((s) => s.kind !== 'gather').map((s, n) => [s.id, n + 1]))
    const parts = phases(steps)

    return (
        <div className="mt-6 flex flex-col gap-10">
            {parts.map((part, p) => {
                const first = part.steps[0]
                const last = part.steps[part.steps.length - 1]
                const end = parts[p + 1]?.steps[0].start ?? plan.total
                return (
                    <section key={part.name} aria-labelledby={`phase-${p}`}>
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b-2 border-neutral-900 pb-2">
                            <h3 id={`phase-${p}`} className="text-[20px] font-medium leading-tight">
                                {p + 1}. {part.name}
                            </h3>
                            <p className="text-[13px] tabular-nums text-neutral-600">
                                {number.has(last.id) && `Steps ${number.get(first.id) ?? 1}–${number.get(last.id)} · `}about {roughTime(end - first.start)}
                            </p>
                        </div>
                        <ol>
                            {part.steps.map((s) => (
                                <li key={s.id}>
                                    {s.free >= 5 && <Gap step={s} steps={steps} />}
                                    <Row step={s} steps={steps} number={number} colour={colour} />
                                </li>
                            ))}
                        </ol>
                    </section>
                )
            })}
        </div>
    )
}

function Row({
    step: s,
    steps,
    number,
    colour,
}: {
    step: CookStep
    steps: CookStep[]
    number: Map<string, number>
    colour: (meals: string | string[]) => string
}) {
    const waitFor = waitingOn(s, steps)
    const timerFor = steps.find((x) => x.after === s.id)
    const tint = colour(s.meals)
    return (
        <div className="grid grid-cols-[2.75rem_minmax(0,1fr)_auto] border-b border-hairline py-4 sm:grid-cols-[3.5rem_minmax(0,1fr)_auto]">
            <span className="text-[22px] font-medium leading-none tabular-nums text-neutral-900">{number.get(s.id)}</span>
            <div className="min-w-0 border-l-4 pl-3" style={{ borderColor: tint }}>
                <p className="flex items-baseline gap-2 text-[13px] font-medium text-neutral-700">
                    {s.meals.length > 1 && s.meals.map((m) => <Swatch key={m} colour={colour(m)} />)}
                    {stepTitle(s)}
                </p>
                {waitFor && (
                    <p className="mt-1.5 text-[14px] font-medium text-neutral-900">
                        {waitFor.kind === 'preheat'
                            ? `Once the oven is hot (step ${number.get(waitFor.id)}):`
                            : `When the timer from step ${number.get(waitFor.id)} goes off:`}
                    </p>
                )}
                <p className="mt-1 text-[16px] leading-snug text-neutral-900">
                    <StepText text={s.text} />
                </p>
                {s.passive && (
                    <p className="mt-2.5 inline-flex flex-wrap items-baseline gap-x-1.5 bg-[#f4f4f4] px-2.5 py-1.5 text-[14px] text-neutral-900">
                        {s.kind === 'preheat' ? (
                            <span>It takes about {s.passive.mins} min to heat. Carry on with the next steps meanwhile.</span>
                        ) : (
                            <>
                                <span className="font-medium">Set a {s.passive.mins} min timer</span>
                                {timerFor && <span className="text-neutral-600">· for step {number.get(timerFor.id)}</span>}
                            </>
                        )}
                    </p>
                )}
            </div>
            <span className="pl-3 text-[13px] tabular-nums text-neutral-600">{s.hands} min</span>
        </div>
    )
}

/** A stretch with nothing to do, and what's cooking through it. */
function Gap({ step, steps }: { step: CookStep; steps: CookStep[] }) {
    const from = step.start - step.free
    const cooking = steps
        .filter((x) => x.passive && x.kind !== 'preheat' && x.start + x.hands <= from)
        .filter((x) => {
            const next = steps.find((y) => y.after === x.id)
            return (next ? next.start : x.start + x.hands + x.passive!.mins) > from
        })
        .map((x) => x.passive!.label)
    return (
        <p className="border-b border-hairline bg-[#fafafa] py-3 pl-[2.75rem] pr-3 text-[14px] text-neutral-700 sm:pl-[3.5rem]">
            <span className="font-medium text-neutral-900">Nothing to do for {step.free} min.</span>{' '}
            {cooking.length > 0 && `${[...new Set(cooking)].join(', ')} ${cooking.length === 1 ? 'is' : 'are'} cooking. `}
            Sit down for a bit.
        </p>
    )
}

/** The step a step has to wait for: the timer it follows, or the oven heating up for the first tray. */
function waitingOn(s: CookStep, steps: CookStep[]): CookStep | undefined {
    if (s.after) return steps.find((x) => x.id === s.after)
    if (s.kind !== 'cook' || s.passive?.heat !== 'oven') return undefined
    const firstTray = steps.find((x) => x.kind === 'cook' && x.passive?.heat === 'oven')
    return firstTray === s ? steps.find((x) => x.kind === 'preheat') : undefined
}

/** Prep until the first thing goes on, cook until the first box, then box up. */
function phases(steps: CookStep[]): { name: string; steps: CookStep[] }[] {
    const cookAt = steps.findIndex((s) => s.kind === 'cook' || s.kind === 'staple')
    const boxAt = steps.findIndex((s) => s.kind === 'box' || s.kind === 'store')
    const cuts = [0, cookAt < 0 ? steps.length : cookAt, boxAt < 0 ? steps.length : boxAt, steps.length]
    return ['Prep', 'Cook', 'Box up']
        .map((name, n) => ({ name, steps: steps.slice(cuts[n], Math.max(cuts[n], cuts[n + 1])) }))
        .filter((p) => p.steps.length > 0)
}
