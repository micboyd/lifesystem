import { useState } from 'react'
import { MAX_PORTIONS, itemsLabel } from '../../lib/recipe'
import type { MealIngredient } from '../../types'
import { fmt } from './format'

/** Recipe pieces shared by the meal drawer and cook mode. */

/** "×1½ · 270 g" — like the shopping list's amounts, with halves as fractions. */
export function recipeAmount(i: MealIngredient): string {
    const grams = i.grams > 0 ? `${fmt(i.grams)} g` : ''
    return [i.items ? `×${itemsLabel(i.items)}` : '', grams].filter(Boolean).join(' · ')
}

/** − n + for how many portions the recipe makes, or how many of something you have. The number can be typed too. */
export function PortionCounter({
    value,
    onChange,
    min = 1,
    of = 'portion',
}: {
    value: number
    onChange: (n: number) => void
    min?: number
    /** What's being counted, one of them. */
    of?: string
}) {
    const [draft, setDraft] = useState<string | null>(null)
    const commit = () => {
        const n = Math.round(Number(draft))
        setDraft(null)
        if (draft && Number.isFinite(n) && n >= min) onChange(Math.min(n, MAX_PORTIONS))
    }
    const btn =
        'grid h-11 w-11 place-items-center text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 disabled:opacity-40 disabled:hover:bg-transparent lg:h-10 lg:w-10'
    return (
        <div className="flex shrink-0 items-center rounded-xl bg-[#f4f4f4]">
            <button type="button" aria-label={`One ${of} fewer`} disabled={value <= min} onClick={() => onChange(value - 1)} className={`${btn} rounded-l-xl`}>
                <i className="fa-solid fa-minus text-[11px]" aria-hidden="true" />
            </button>
            <input
                aria-label={`${of[0].toUpperCase()}${of.slice(1)}s`}
                inputMode="numeric"
                value={draft ?? String(value)}
                onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
                onBlur={commit}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                }}
                onFocus={(e) => {
                    setDraft(String(value))
                    e.currentTarget.select()
                }}
                className="h-11 w-11 border-x border-neutral-200 bg-transparent text-center text-[15px] font-medium tabular-nums outline-none focus-visible:shadow-[inset_0_-2px_0_#111111] lg:h-10"
            />
            <button
                type="button"
                aria-label={`One ${of} more`}
                disabled={value >= MAX_PORTIONS}
                onClick={() => onChange(value + 1)}
                className={`${btn} rounded-r-xl`}
            >
                <i className="fa-solid fa-plus text-[11px]" aria-hidden="true" />
            </button>
        </div>
    )
}
