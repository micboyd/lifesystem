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

/** What doing these together means, over the top of them. */
export function togetherLabel(go: CookStep[]): string {
    const all = go.length === 2 ? 'both' : `all ${go.length}`
    if (go[0].kind === 'out') return `Do these together: ${all} are ready at about the same time.`
    const mins = [...new Set(go.map((s) => s.passive?.mins))]
    const timers = mins.length === 1 ? 'One timer does for ' + all + '.' : `Set a timer for each: they take ${[...mins].sort((a, b) => a! - b!).join(' and ')} min.`
    const how = go[0].after ? `take ${all} out, see to each one, then put them back in at the same time.` : `get ${all} ready, then put them in the oven at the same time.`
    return `Do these together: ${how} ${timers}`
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
