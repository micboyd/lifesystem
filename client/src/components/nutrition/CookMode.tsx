import { useState } from 'react'
import { scaleIngredients } from '../../lib/recipe'
import type { MealIngredient } from '../../types'
import CookScreen, { Checklist, GatherScreen, StepScreen, toggled } from './CookScreen'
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
    const ingredients = scaleIngredients(saved, base, portions).map((i) => ({ name: i.name, amount: recipeAmount(i) }))
    const hasPrep = ingredients.length > 0
    // Screen 0 is "get ready" when there are ingredients; the rest are the steps.
    const screens = (hasPrep ? 1 : 0) + method.length
    const isPrep = hasPrep && at === 0
    const stepIndex = at - (hasPrep ? 1 : 0)
    const last = at >= screens - 1

    const count = (n: number) => `${n} ${unit === 'box' ? (n === 1 ? 'box' : 'boxes') : n === 1 ? 'portion' : 'portions'}`
    const list = (big: boolean) => <Checklist items={ingredients} ticked={ticked} onToggle={(n) => setTicked((t) => toggled(t, n))} big={big} />

    return (
        <CookScreen
            name={name}
            where={isPrep ? 'Get ready' : `Step ${stepIndex + 1} of ${method.length}`}
            screenKey={at}
            progress={Array.from({ length: screens }, (_, n) => n <= at)}
            sheets={
                hasPrep && !isPrep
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
            nextLabel={last ? 'Done' : isPrep ? 'Start cooking' : 'Next'}
            onBack={() => setAt(at - 1)}
            onNext={() => (last ? onClose() : setAt(at + 1))}
            onClose={onClose}
        >
            {isPrep ? (
                <GatherScreen makes={count(portions)} counter={<PortionCounter value={portions} onChange={setPortions} />}>
                    {list(true)}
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
