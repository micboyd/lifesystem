import type { CookStep } from '../../lib/cookPlan'

/** Pieces shared by the cook plan's overview and the step-by-step screen. */

const JOB: Record<CookStep['kind'], string> = {
    gather: 'Get ready',
    preheat: 'Oven',
    prep: 'Prep',
    cook: 'Cook',
    staple: 'Cook',
    out: 'Ready',
    wash: 'Wash up',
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

/** So "1.37 kg", "4½ tbsp" and "10-15" never break across lines. */
const keepTogether = (text: string) => text.replace(/([\d½]) (k?g|tsp|tbsp|litres|minutes)\b/g, '$1\u00a0$2').replace(/(\d-)(?=\d)/g, '$1\u2060')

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
