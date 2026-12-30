import { useState } from 'react'
import { scaleIngredients } from '../../lib/recipe'
import type { MealIngredient } from '../../types'
import CookScreen, { Checklist, GatherScreen, StepScreen, StepTick, toggled, useCookView } from './CookScreen'
import { PortionCounter, recipeAmount } from './recipeParts'

interface Props {
    onClose: () => void
    name: string
    /** The ingredients as saved, for `base` portions. */
    ingredients: MealIngredient[]
    method: string[]
    base: number
    initialPortions: number
    /** "portion" or "box". */
    unit: 'portion' | 'box'
}

/**
 * Cooking one meal, on the shared cooking screen (CookScreen). Nothing here is
 * saved: ticks and the current step start fresh each time.
 */
export default function CookMode({ open, ...props }: Props & { open: boolean }) {
    return open ? <OneMeal {...props} /> : null
}

function OneMeal({ onClose, name, ingredients: saved, method, base, initialPortions, unit }: Props) {
    const [portions, setPortions] = useState(initialPortions)
    const [ticked, setTicked] = useState<Set<number>>(() => new Set())
    const [at, setAt] = useState(0)
    const [view, setView] = useCookView()
    const [done, setDone] = useState<Set<number>>(() => new Set())
    const all = view === 'all'
    const ingredients = scaleIngredients(saved, base, portions).map((i) => ({ name: i.name, amount: recipeAmount(i) }))
    const hasPrep = ingredients.length > 0
    // Screen 0 is "get ready" when there are ingredients; the rest are the steps.
    const screens = (hasPrep ? 1 : 0) + method.length
    const isPrep = hasPrep && at === 0
    const stepIndex = at - (hasPrep ? 1 : 0)
    const last = at >= screens - 1
    const left = method.findIndex((_, n) => !done.has(n))
    const next = () => {
        if (last) return onClose()
        if (!isPrep) setDone((d) => new Set(d).add(stepIndex))
        setAt(at + 1)
    }
    const changeView = (v: typeof view) => {
        // Back to one step at a time: at the first one not ticked.
        if (v === 'one' && done.size > 0) setAt((left < 0 ? method.length - 1 : left) + (hasPrep ? 1 : 0))
        setView(v)
    }

    const count = (n: number) => `${n} ${unit === 'box' ? (n === 1 ? 'box' : 'boxes') : n === 1 ? 'portion' : 'portions'}`
    const list = (big: boolean, namesOnly = false) => <Checklist namesOnly={namesOnly} items={ingredients} ticked={ticked} onToggle={(n) => setTicked((t) => toggled(t, n))} big={big} />

    return (
        <CookScreen
            name={name}
            where={all ? `${done.size} of ${method.length} done` : isPrep ? 'Get ready' : `Step ${stepIndex + 1} of ${method.length}`}
            screenKey={all ? 'all' : at}
            progress={all ? method.map((_, n) => done.has(n)) : Array.from({ length: screens }, (_, n) => n <= at)}
            view={view}
            onView={changeView}
            sheets={
                hasPrep && (all || !isPrep)
                    ? [
                          {
                              title: 'Ingredients',
                              subtitle: `For ${count(portions)}`,
                              icon: 'fa-solid fa-list-check',
                              count: `${ticked.size}/${ingredients.length}`,
                              body: () => list(false),
                          },
                      ]
                    : []
            }
            canGoBack={at > 0}
            last={last}
            nextLabel={all || last ? 'Done' : isPrep ? 'Start cooking' : 'Next'}
            onBack={() => setAt(at - 1)}
            onNext={all ? onClose : next}
            onClose={onClose}
        >
            {all ? (
                <div className="flex flex-col gap-8">
                    {hasPrep && (
                        <section>
                            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                                <h2 className="text-2xl font-medium text-neutral-900">Ingredients</h2>
                                <PortionCounter value={portions} onChange={setPortions} />
                            </div>
                            {list(false)}
                        </section>
                    )}
                    <section>
                        <h2 className="text-2xl font-medium text-neutral-900">Steps</h2>
                        {portions !== base && (
                            <p className="mt-2 text-sm text-neutral-500">
                                Any amounts written here are for {count(base)}, you&rsquo;re making {portions}.
                            </p>
                        )}
                        <ol className="mt-3 divide-y divide-[#ededed]">
                            {method.map((text, n) => (
                                <li key={n} className={`flex items-start gap-3 py-3 ${done.has(n) ? 'text-neutral-500' : 'text-neutral-900'}`}>
                                    <span className="w-7 shrink-0 pt-2 text-[20px] font-medium leading-snug tabular-nums">{n + 1}</span>
                                    <p className="min-w-0 flex-1 pt-2 text-[17px] leading-snug">{text}</p>
                                    <StepTick done={done.has(n)} label={`Step ${n + 1} done`} onToggle={() => setDone((d) => toggled(d, n))} />
                                </li>
                            ))}
                        </ol>
                    </section>
                </div>
            ) : isPrep ? (
                <GatherScreen makes={count(portions)} counter={<PortionCounter value={portions} onChange={setPortions} />}>
                    {list(true, true)}
                </GatherScreen>
            ) : method.length > 0 ? (
                <StepScreen number={stepIndex + 1} text={method[stepIndex]}>
                    {portions !== base && (
                        <p className="text-sm text-neutral-500">
                            Any amounts written here are for {count(base)}, you&rsquo;re making {portions}.
                        </p>
                    )}
                </StepScreen>
            ) : null}
        </CookScreen>
    )
}
