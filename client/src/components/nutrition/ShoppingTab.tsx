import { useEffect, useMemo, useRef, useState } from 'react'
import Input from '../Input'
import ConfirmModal from '../ConfirmModal'
import { ArrowButton, Bar, BarButton, DoneTick, Eyebrow, PageHero } from '../Blok'
import { CategoryIcon } from './mealUi'
import { CountStepper, ICON_BTN, MealPicker } from './ShopParts'
import PackSizes from './PackSizes'
import { deletePackSize, listPackSizes, savePackSize } from '../../services/packSizes'
import { plannedMeals, plural } from './ShoppingList'
import {
    addShoppingItem,
    addToShopping,
    clearShopping,
    deleteShoppingGroup,
    setShoppingCount,
    setShoppingPrep,
    markShoppingLine,
    type LineState,
} from '../../services/shopping'
import { lineAmount, mergeLines, packAmount, tickedKeys, trayOf, type PackSize } from '../../lib/shopping'
import { addDays, formatWeekLong, formatWeekRange, todayKey } from '../../lib/calendar'
import { mondayOf } from './NutritionPlanner'
import { useToast } from '../../context/ToastContext'
import type { Meal, ShoppingList } from '../../types'

/** A line's quiet text action: "Have it", "Need it". */
const GHOST_BTN =
    'shrink-0 px-4 text-[13px] text-neutral-600 underline-offset-4 transition-colors hover:bg-[#ededed] hover:text-neutral-900 hover:underline'

/**
 * The shopping list for the week on show (shared with the Planner): pick the meals you're making and how many of each, and
 * everything they need lands below, merged into one line per thing. Counts are
 * portions — a tray meal's whole-tray ingredients are scaled per box.
 */
export default function ShoppingTab({
    meals,
    week,
    onWeek,
    list,
    ready,
    onChange,
    onOpenMeal,
}: {
    meals: Meal[]
    /** The week this list is for: its Monday. */
    week: string
    onWeek: (monday: string) => void
    list: ShoppingList
    /** `list` has been read for `week` (not the blank shown while it loads). */
    ready: boolean
    onChange: (list: ShoppingList) => void
    /** Open a meal in the Meals tab, its drawer showing. */
    onOpenMeal?: (id: string, portions: number) => void
}) {
    const toast = useToast()
    const [picking, setPicking] = useState(false)
    const [text, setText] = useState('')
    const [clearing, setClearing] = useState(false)
    const [quick, setQuick] = useState<'confirm' | 'busy' | null>(null)
    const [sizes, setSizes] = useState<PackSize[]>([])
    const [sizing, setSizing] = useState(false)

    useEffect(() => {
        listPackSizes()
            .then(setSizes)
            .catch(() => {})
    }, [])

    async function saveSize(name: string, unit: string, grams: number) {
        try {
            const saved = await savePackSize(name, unit, grams)
            setSizes((all) => [...all.filter((s) => s.key !== saved.key), saved].sort((a, b) => a.key.localeCompare(b.key)))
        } catch {
            toast.show('Could not save that size.', 'danger')
            throw new Error('not saved')
        }
    }

    async function removeSize(size: PackSize) {
        try {
            if (size._id) await deletePackSize(size._id)
            setSizes((all) => all.filter((s) => s.key !== size.key))
        } catch {
            toast.show('Could not remove that size.', 'danger')
        }
    }

    const thisMonday = mondayOf(todayKey())
    const thisWeek = week === thisMonday

    const byId = useMemo(() => new Map(meals.map((m) => [m._id, m])), [meals])
    const making = list.groups.filter((g) => g.kind === 'meal' || g.kind === 'box')
    const onList = new Set(making.map((g) => g.ref ?? ''))

    const ticked = tickedKeys(list.ticked)
    const have = tickedKeys(list.have ?? [])
    const lines = mergeLines(list.groups, 'servings')
    const toGet = lines.filter((l) => !ticked.has(l.key) && !have.has(l.key))
    const inBasket = lines.filter((l) => ticked.has(l.key))
    const alreadyHave = lines.filter((l) => have.has(l.key) && !ticked.has(l.key))
    const toBuy = lines.length - alreadyHave.length
    const noIngredients = making.filter((g) => g.ingredients.length === 0)

    function run(fn: () => Promise<ShoppingList>) {
        fn()
            .then(onChange)
            .catch(() => toast.show('Could not update the shopping list.', 'danger'))
    }

    /**
     * Quick shopping list: the list's meals become the week's planner (Mon–Sun),
     * one portion per planned slot — skipped ones and away notes left out.
     * Typed-in things stay.
     */
    async function quickList() {
        setQuick('busy')
        try {
            const planned = await plannedMeals(week)
            if (planned.length === 0) {
                toast.show(`Nothing’s planned ${thisWeek ? 'this week' : 'that week'} yet.`, 'info')
                return
            }
            onChange(await setShoppingPrep(week, week, addDays(week, 6), planned))
            toast.show(`Shopping list made from ${thisWeek ? 'this' : 'that'} week’s ${plural(planned.length, 'meal')}.`, 'success')
        } catch {
            toast.show('Could not make the shopping list.', 'danger')
        } finally {
            setQuick(null)
        }
    }

    // A week's list nobody has touched yet starts as that week's planner — once,
    // and only if it's still empty. Change it in any way (even "Start again") and
    // it's left as you leave it.
    const filled = useRef(new Set<string>())
    useEffect(() => {
        if (!ready || list.touched || list.groups.length > 0 || filled.current.has(week)) return
        filled.current.add(week)
        plannedMeals(week)
            .then((planned) => (planned.length > 0 ? setShoppingPrep(week, week, addDays(week, 6), planned).then(onChange) : undefined))
            .catch(() => {})
    }, [ready, list, week, onChange])

    /**
     * One line: tap it to put it in the basket (or take it out); "Have it" for
     * what's already in the cupboard. What you already have taps back onto the list.
     */
    const line = (l: (typeof lines)[number]) => {
        const state: LineState = ticked.has(l.key) ? 'basket' : have.has(l.key) ? 'have' : 'none'
        const item = l.item
        const mark = (next: LineState) => run(() => markShoppingLine(week, l.name, next))
        const amount = [lineAmount(l), packAmount(l, sizes)].filter(Boolean).join(' · ')
        const detail = [amount, l.from.join(', ')].filter(Boolean).join(' · ')
        const muted = state !== 'none'
        return (
            <li key={l.key} className="flex min-h-[60px] items-stretch bg-[#f4f4f4]">
                <button
                    type="button"
                    role={state === 'have' ? undefined : 'checkbox'}
                    aria-checked={state === 'have' ? undefined : state === 'basket'}
                    aria-label={state === 'have' ? `Put ${l.name} back on the list` : `${l.name}${amount ? `, ${amount}` : ''}: in the basket`}
                    onClick={() => mark(state === 'none' ? 'basket' : 'none')}
                    className="flex min-w-0 flex-1 items-center gap-3.5 py-3 pl-4 pr-2 text-left transition-colors hover:bg-[#ededed]"
                >
                    {state === 'basket' ? (
                        <DoneTick size={20} label="In the basket" />
                    ) : state === 'have' ? (
                        <span className="grid h-5 w-5 shrink-0 place-items-center bg-neutral-300 text-[10px] text-white" aria-hidden="true">
                            <i className="fa-solid fa-house" />
                        </span>
                    ) : (
                        <span className="h-5 w-5 shrink-0 border-[1.5px] border-neutral-400 bg-white" aria-hidden="true" />
                    )}
                    <span className="min-w-0 flex-1">
                        <span className={`block truncate text-[15px] leading-snug ${muted ? 'text-neutral-500' : 'text-neutral-900'} ${state === 'basket' ? 'line-through' : ''}`}>
                            {l.name}
                        </span>
                        {detail && <span className="mt-0.5 block truncate text-[12px] tabular-nums text-neutral-500">{detail}</span>}
                    </span>
                </button>
                {state === 'none' && (
                    <button type="button" onClick={() => mark('have')} aria-label={`Already have ${l.name}`} className={GHOST_BTN}>
                        Have it
                    </button>
                )}
                {state === 'have' && (
                    <button type="button" onClick={() => mark('none')} aria-label={`Need ${l.name} after all`} className={GHOST_BTN}>
                        Need it
                    </button>
                )}
                {item && state === 'none' && (
                    <button type="button" aria-label={`Remove ${l.name}`} onClick={() => run(() => deleteShoppingGroup(week, item.id))} className={`${ICON_BTN} self-center`}>
                        <i className="fa-solid fa-xmark text-[13px]" aria-hidden="true" />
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

            <div className="mt-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 sm:mt-8">
                <p className="text-[17px] text-neutral-900 sm:text-[20px]">
                    <span className="sm:hidden">{formatWeekRange(week, addDays(week, 6))}</span>
                    <span className="hidden sm:inline">{formatWeekLong(week, addDays(week, 6))}</span>
                </p>
                <div className="flex items-center gap-2">
                    {!thisWeek && <BarButton onClick={() => onWeek(thisMonday)}>This week</BarButton>}
                    <ArrowButton dir="prev" label="Previous week" onClick={() => onWeek(addDays(week, -7))} />
                    <ArrowButton dir="next" label="Next week" onClick={() => onWeek(addDays(week, 7))} />
                </div>
            </div>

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
                                            onChange={(n) => run(() => setShoppingCount(week, g.id, n))}
                                            onRemove={() => run(() => deleteShoppingGroup(week, g.id))}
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
                        <div className="flex items-center gap-4">
                            <button
                                type="button"
                                onClick={() => setSizing(true)}
                                className="text-[13px] text-neutral-600 underline-offset-4 hover:text-neutral-900 hover:underline"
                            >
                                Pack sizes
                            </button>
                            {inBasket.length + alreadyHave.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => run(() => clearShopping(week, true))}
                                    className="text-[13px] text-neutral-600 underline-offset-4 hover:text-neutral-900 hover:underline"
                                >
                                    Clear done
                                </button>
                            )}
                        </div>
                    </div>

                    {lines.length > 0 && (
                        <div className="flex items-center gap-4 pb-4">
                            <Bar pct={toBuy ? (inBasket.length / toBuy) * 100 : 100} color="#111111" className="flex-1" />
                            <span className="shrink-0 text-[13px] text-neutral-600">
                                <span className="tabular-nums text-neutral-900">{inBasket.length}</span> of <span className="tabular-nums">{toBuy}</span> bought
                                {alreadyHave.length > 0 && <> · {alreadyHave.length} already had</>}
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
                            run(() => addShoppingItem(week, name))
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
                                    {inBasket.length > 0 ? 'Everything’s in the basket.' : 'You already have everything.'}
                                </p>
                            )}
                            {alreadyHave.length > 0 && (
                                <div className="mt-8">
                                    <Eyebrow className="pb-3">Already have · {alreadyHave.length}</Eyebrow>
                                    <ul className="flex flex-col gap-1">{alreadyHave.map(line)}</ul>
                                </div>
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
                    run(() => addToShopping(week, 'meal', meal._id, 1))
                }}
            />

            <PackSizes open={sizing} onClose={() => setSizing(false)} lines={lines} sizes={sizes} onSave={saveSize} onRemove={removeSize} />

            <ConfirmModal
                open={quick === 'confirm'}
                title={thisWeek ? 'Make it from this week?' : 'Make it from that week?'}
                message={`Swaps the meals on the list for everything on the planner for ${formatWeekRange(week, addDays(week, 6))}. Things you typed in stay.`}
                confirmLabel="Make list"
                onClose={() => setQuick(null)}
                onConfirm={() => void quickList()}
            />

            <ConfirmModal
                open={clearing}
                title="Start a new list?"
                message={`Takes every meal and item off the list for ${formatWeekRange(week, addDays(week, 6))}. Other weeks’ lists and your meals stay as they are.`}
                confirmLabel="Start again"
                onClose={() => setClearing(false)}
                onConfirm={() => {
                    setClearing(false)
                    run(() => clearShopping(week, false))
                }}
            />
        </>
    )
}
