import { useMemo, useState } from 'react'
import BottomSheet from '../BottomSheet'
import Input from '../Input'
import { CategoryIcon } from './mealUi'
import { plural } from './ShoppingList'
import type { Meal } from '../../types'

/** The shopping list's building blocks: the count stepper and the meal picker. */

export const ICON_BTN =
    'grid h-11 w-11 shrink-0 place-items-center text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-900 lg:h-10 lg:w-10'

/** − n + with the number typeable. At one, the minus takes it off. */
export function CountStepper({
    name,
    value,
    max,
    onChange,
    onRemove,
}: {
    name: string
    value: number
    max: number
    onChange: (n: number) => void
    onRemove: () => void
}) {
    // What's typed while the number has focus; the real count otherwise.
    const [draft, setDraft] = useState<string | null>(null)
    const commit = () => {
        const n = Math.round(Number(draft))
        setDraft(null)
        if (draft && Number.isFinite(n) && n >= 1 && Math.min(n, max) !== value)
            onChange(Math.min(n, max))
    }
    const btn =
        'grid h-11 w-10 place-items-center text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 disabled:opacity-40 lg:h-10'
    return (
        <div className="flex shrink-0 items-center bg-[#f4f4f4]">
            {value > 1 ? (
                <button type="button" aria-label={`One fewer ${name}`} onClick={() => onChange(value - 1)} className={btn}>
                    <i className="fa-solid fa-minus text-[11px]" aria-hidden="true" />
                </button>
            ) : (
                <button type="button" aria-label={`Take ${name} off`} onClick={onRemove} className={btn}>
                    <i className="fa-solid fa-trash-can text-[11px]" aria-hidden="true" />
                </button>
            )}
            <input
                aria-label={`How many ${name}`}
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
                className="h-11 w-10 border-x border-neutral-200 bg-transparent text-center text-[15px] tabular-nums outline-none focus-visible:shadow-[inset_0_-2px_0_#111111] lg:h-10"
            />
            <button
                type="button"
                aria-label={`One more ${name}`}
                disabled={value >= max}
                onClick={() => onChange(value + 1)}
                className={btn}
            >
                <i className="fa-solid fa-plus text-[11px]" aria-hidden="true" />
            </button>
        </div>
    )
}

/** The meal picker: search the library, tap one to add it. */
export function MealPicker({
    open,
    onClose,
    meals,
    onPick,
    onList,
}: {
    open: boolean
    onClose: () => void
    meals: Meal[]
    onPick: (meal: Meal) => void
    onList: Set<string>
}) {
    const [q, setQ] = useState('')
    const close = () => {
        setQ('')
        onClose()
    }
    const shown = useMemo(() => {
        const needle = q.trim().toLowerCase()
        return meals
            .filter((m) => !needle || m.name.toLowerCase().includes(needle))
            .sort((a, b) => Number(b.ingredients.length > 0) - Number(a.ingredients.length > 0))
    }, [meals, q])

    return (
        <BottomSheet open={open} onClose={close} title="Add a meal">
            <div className="flex flex-col gap-3">
                <Input
                    aria-label="Search meals"
                    placeholder="Search your meals…"
                    icon="fa-solid fa-magnifying-glass"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                />
                {shown.length === 0 ? (
                    <p className="py-6 text-center text-sm text-neutral-500">No meals match.</p>
                ) : (
                    <ul className="flex flex-col ">
                        {shown.map((m) => {
                            const added = onList.has(m._id)
                            return (
                                <li key={m._id} className="">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setQ('')
                                            onPick(m)
                                        }}
                                        className="flex min-h-14 w-full items-center gap-3 px-1 py-2 text-left transition-colors hover:bg-neutral-50"
                                    >
                                        {m.types[0] ? <CategoryIcon type={m.types[0]} size="sm" /> : <span className="h-7 w-7 shrink-0" />}
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-sm font-medium text-neutral-900">{m.name}</span>
                                            <span className="block truncate text-xs text-neutral-500">
                                                {m.batchOf && m.batchOf > 1 ? `Tray · ${m.batchOf} boxes · ` : ''}
                                                {m.ingredients.length > 0 ? plural(m.ingredients.length, 'ingredient') : 'No ingredients yet'}
                                            </span>
                                        </span>
                                        <i
                                            className={`fa-solid ${added ? 'fa-check text-emerald-600' : 'fa-plus text-neutral-500'} text-xs`}
                                            aria-label={added ? 'Already added — adds one more' : undefined}
                                        />
                                    </button>
                                </li>
                            )
                        })}
                    </ul>
                )}
            </div>
        </BottomSheet>
    )
}
