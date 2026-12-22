import { useMemo, useState } from 'react'
import Input from '../Input'
import ConfirmModal from '../ConfirmModal'
import { Bar, BarButton, DoneTick, Eyebrow, PageHero } from '../Blok'
import { CategoryIcon } from './mealUi'
import { CountStepper, ICON_BTN, MealPicker } from './ShopParts'
import { plural } from './ShoppingList'
import {
    addShoppingItem,
    addToShopping,
    clearShopping,
    deleteShoppingGroup,
    setShoppingCount,
    setShoppingPrep,
    tickShopping,
} from '../../services/shopping'
import { lineAmount, mergeLines, tickedKeys, trayOf } from '../../lib/shopping'
import { listPlanEntries } from '../../services/mealPlan'
import { addDays, todayKey } from '../../lib/calendar'
import { mondayOf } from './NutritionPlanner'
import { useToast } from '../../context/ToastContext'
import type { Meal, ShoppingList } from '../../types'

/**
 * The shopping list: pick the meals you're making and how many of each, and
 * everything they need lands below, merged into one line per thing. Counts are
 * portions — a tray meal's whole-tray ingredients are scaled per box.
 */
export default function ShoppingTab({
    meals,
    list,
    onChange,
    onOpenMeal,
}: {
    meals: Meal[]
    list: ShoppingList
    onChange: (list: ShoppingList) => void
    /** Open a meal in the Meals tab, its drawer showing. */
    onOpenMeal?: (id: string, portions: number) => void
}) {
    const toast = useToast()
    const [picking, setPicking] = useState(false)
    const [text, setText] = useState('')
    const [clearing, setClearing] = useState(false)
    const [quick, setQuick] = useState<'confirm' | 'busy' | null>(null)

    const byId = useMemo(() => new Map(meals.map((m) => [m._id, m])), [meals])
    const making = list.groups.filter((g) => g.kind === 'meal' || g.kind === 'box')
    const onList = new Set(making.map((g) => g.ref ?? ''))

    const ticked = tickedKeys(list.ticked)
    const lines = mergeLines(list.groups, 'servings')
    const toGet = lines.filter((l) => !ticked.has(l.key))
    const inBasket = lines.filter((l) => ticked.has(l.key))
    const noIngredients = making.filter((g) => g.ingredients.length === 0)

    function run(fn: () => Promise<ShoppingList>) {
        fn()
            .then(onChange)
            .catch(() => toast.show('Could not update the shopping list.', 'danger'))
    }

    /**
     * Quick shopping list: the list's meals become this week's planner (Mon–Sun),
     * one portion per planned slot — skipped ones and away notes left out.
     * Typed-in things stay.
     */
    async function quickList() {
        setQuick('busy')
        try {
            const from = mondayOf(todayKey())
            const to = addDays(from, 6)
            const counts = new Map<string, number>()
            for (const e of await listPlanEntries(from, to)) {
                if (!e.meal || e.away || e.status === 'skipped') continue
                counts.set(e.meal, (counts.get(e.meal) ?? 0) + 1)
            }
            if (counts.size === 0) {
                toast.show('Nothing’s planned this week yet.', 'info')
                return
            }
            onChange(await setShoppingPrep(from, to, [...counts].map(([id, count]) => ({ id, count }))))
            toast.show(`Shopping list made from this week’s ${plural(counts.size, 'meal')}.`, 'success')
        } catch {
            toast.show('Could not make the shopping list.', 'danger')
        } finally {
            setQuick(null)
        }
    }

    const line = (l: (typeof lines)[number]) => {
        const done = ticked.has(l.key)
        const item = l.item
        return (
            <li key={l.key} className="flex min-h-14 items-center gap-1 bg-[#f4f4f4] pl-3.5 pr-1">
                <button
                    type="button"
                    role="checkbox"
                    aria-checked={done}
                    onClick={() => run(() => tickShopping(l.name, !done))}
                    className="flex min-w-0 flex-1 items-center gap-3 py-3 pr-2 text-left"
                >
                    {done ? <DoneTick size={18} label="Bought" /> : <span className="h-[18px] w-[18px] shrink-0 border border-[#9e9e9e] bg-white" />}
                    <span className="min-w-0 flex-1">
                        <span className={`block truncate text-[15px] ${done ? 'text-neutral-500 line-through' : 'text-neutral-900'}`}>{l.name}</span>
                        {l.from.length > 0 && <span className="block truncate text-[12px] text-neutral-500">{l.from.join(', ')}</span>}
                    </span>
                    {lineAmount(l) && (
                        <span className={`shrink-0 text-[15px] tabular-nums ${done ? 'text-neutral-500' : 'text-neutral-800'}`}>{lineAmount(l)}</span>
                    )}
                </button>
                {item && (
                    <button type="button" aria-label={`Remove ${l.name}`} onClick={() => run(() => deleteShoppingGroup(item.id))} className={ICON_BTN}>
                        <i className="fa-solid fa-xmark" aria-hidden="true" />
                    </button>
                )}
            </li>
        )
    }

    return (
        <>
            <PageHero
                eyebrow={lines.length ? `${toGet.length} to buy` : 'Nothing to buy yet'}
                title="Shopping list"
                phone
                actions={
                    <>
                        {list.groups.length > 0 && <BarButton onClick={() => setClearing(true)}>Start again</BarButton>}
                        <BarButton disabled={quick === 'busy'} onClick={() => (making.length > 0 ? setQuick('confirm') : void quickList())}>
                            Quick shopping list
                        </BarButton>
                        <BarButton solid onClick={() => setPicking(true)}>
                            Add a meal
                        </BarButton>
                    </>
                }
            />

            <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-10 sm:mt-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12">
                <section>
                    <Eyebrow className="pb-3">What you’re making</Eyebrow>
                    {making.length === 0 ? (
                        <div className="flex flex-col items-start gap-4 bg-[#f4f4f4] px-5 py-8">
                            <p className="text-[15px] text-neutral-600">Pick a meal and say how many portions you’re making.</p>
                            <BarButton solid onClick={() => setPicking(true)}>
                                Add a meal
                            </BarButton>
                        </div>
                    ) : (
                        <ul className="flex flex-col gap-1">
                            {making.map((g) => {
                                const meal = g.ref ? byId.get(g.ref) : undefined
                                const tray = trayOf(g)
                                const open = meal && onOpenMeal ? () => onOpenMeal(meal._id, g.count) : undefined
                                const label = (
                                    <>
                                        {meal?.types[0] && <CategoryIcon type={meal.types[0]} size="sm" />}
                                        <span className="min-w-0 flex-1">
                                            <span className={`line-clamp-2 text-[15px] leading-snug text-neutral-900 ${open ? 'underline-offset-4 group-hover:underline' : ''}`}>
                                                {g.name}
                                            </span>
                                            <span className="block truncate text-[12px] text-neutral-500">
                                                {plural(g.count, 'portion')}
                                                {tray ? ` · tray makes ${tray}` : ''}
                                                {g.ingredients.length === 0 ? ' · no ingredients' : ''}
                                            </span>
                                        </span>
                                    </>
                                )
                                return (
                                    <li key={g.id} className="flex min-h-14 items-center gap-3 bg-[#f4f4f4] py-2 pl-3.5 pr-2">
                                        {open ? (
                                            <button
                                                type="button"
                                                onClick={open}
                                                aria-label={`Open ${g.name} in Meals`}
                                                className="group flex min-w-0 flex-1 items-center gap-3 text-left"
                                            >
                                                {label}
                                            </button>
                                        ) : (
                                            <span className="flex min-w-0 flex-1 items-center gap-3">{label}</span>
                                        )}
                                        <CountStepper
                                            name={g.name}
                                            value={g.count}
                                            max={99}
                                            onChange={(n) => run(() => setShoppingCount(g.id, n))}
                                            onRemove={() => run(() => deleteShoppingGroup(g.id))}
                                        />
                                    </li>
                                )
                            })}
                        </ul>
                    )}
                    {noIngredients.length > 0 && (
                        <p className="mt-3 text-[13px] leading-normal text-neutral-500">
                            {noIngredients.map((g) => g.name).join(', ')} {noIngredients.length === 1 ? 'has' : 'have'} no ingredients, so{' '}
                            {noIngredients.length === 1 ? 'it goes' : 'they go'} on the list as one line. Add ingredients to the meal to break it down.
                        </p>
                    )}
                </section>

                <section>
                    <div className="flex items-center justify-between gap-4 pb-3">
                        <Eyebrow>To buy</Eyebrow>
                        {inBasket.length > 0 && (
                            <button
                                type="button"
                                onClick={() => run(() => clearShopping(true))}
                                className="text-[13px] text-neutral-600 underline-offset-4 hover:text-neutral-900 hover:underline"
                            >
                                Clear bought
                            </button>
                        )}
                    </div>

                    {lines.length > 0 && (
                        <div className="flex items-center gap-4 pb-4">
                            <Bar pct={(inBasket.length / lines.length) * 100} color="#111111" className="flex-1" />
                            <span className="shrink-0 text-[13px] text-neutral-600">
                                <span className="tabular-nums text-neutral-900">{inBasket.length}</span> of <span className="tabular-nums">{lines.length}</span>{' '}
                                bought
                            </span>
                        </div>
                    )}

                    <form
                        className="flex items-center gap-2 pb-3"
                        onSubmit={(e) => {
                            e.preventDefault()
                            const name = text.trim()
                            if (!name) return
                            setText('')
                            run(() => addShoppingItem(name))
                        }}
                    >
                        <div className="min-w-0 flex-1">
                            <Input
                                aria-label="Add something else"
                                placeholder="Add something else… (milk, foil)"
                                enterKeyHint="done"
                                value={text}
                                onChange={(e) => setText(e.target.value)}
                            />
                        </div>
                        <BarButton type="submit" solid disabled={!text.trim()}>
                            Add
                        </BarButton>
                    </form>

                    {lines.length === 0 ? (
                        <p className="py-10 text-[14px] text-neutral-500">Add a meal and what it needs shows up here, one line each.</p>
                    ) : (
                        <>
                            {toGet.length > 0 ? (
                                <ul className="flex flex-col gap-1">{toGet.map(line)}</ul>
                            ) : (
                                <p className="flex items-center gap-2.5 bg-[#f4f4f4] px-5 py-6 text-[15px] text-neutral-700">
                                    <DoneTick size={16} />
                                    Everything’s in the basket.
                                </p>
                            )}
                            {inBasket.length > 0 && (
                                <div className="mt-8">
                                    <Eyebrow className="pb-3">In the basket · {inBasket.length}</Eyebrow>
                                    <ul className="flex flex-col gap-1">{inBasket.map(line)}</ul>
                                </div>
                            )}
                        </>
                    )}
                </section>
            </div>

            <MealPicker
                open={picking}
                onClose={() => setPicking(false)}
                meals={meals}
                onList={onList}
                onPick={(meal) => {
                    setPicking(false)
                    run(() => addToShopping('meal', meal._id, 1))
                }}
            />

            <ConfirmModal
                open={quick === 'confirm'}
                title="Make it from this week?"
                message="Swaps the meals on the list for everything on this week’s planner. Things you typed in stay."
                confirmLabel="Make list"
                onClose={() => setQuick(null)}
                onConfirm={() => void quickList()}
            />

            <ConfirmModal
                open={clearing}
                title="Start a new list?"
                message="Takes every meal and item off the shopping list. Your meals stay as they are."
                confirmLabel="Start again"
                onClose={() => setClearing(false)}
                onConfirm={() => {
                    setClearing(false)
                    run(() => clearShopping(false))
                }}
            />
        </>
    )
}
