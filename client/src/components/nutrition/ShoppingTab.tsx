import { useEffect, useMemo, useState } from 'react'
import Input from '../Input'
import EmptyState from '../EmptyState'
import Spinner from '../Spinner'
import { Bar, BarButton, DoneTick, FigureStrip, NextAction, NextBlock, PageHero, SectionTitle, Segmented } from '../Blok'
import PackSizes from './PackSizes'
import { useShopping } from './useShopping'
import { useWeekEntries } from './useWeekEntries'
import { cookBatches, dayLabel, inBatch } from '../../lib/cookPlan'
import { deletePackSize, listPackSizes, savePackSize } from '../../services/packSizes'
import { byAisle, twoColumns, lineAmount, maybeHave, packAmount, shoppingLines, type MaybeHave, type PackSize, type ShoppingLine } from '../../lib/shopping'
import { daysAhead, weekFood } from '../../lib/weekFood'
import { todayKey } from '../../lib/calendar'
import { useToast } from '../../context/ToastContext'
import type { Meal } from '../../types'

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

const LINK = 'min-h-11 text-[14px] text-neutral-600 underline underline-offset-4 hover:text-neutral-900'

/**
 * The shopping list for the week on show: whatever its planner still needs, in
 * the order you walk round the shop. There's nothing to build or refresh.
 * Change the planner and this changes; tap a line once it's sorted.
 */
export default function ShoppingTab({
    meals,
    week,
    cookDays,
    onPlanner,
    onCook,
    onOpenMeal,
}: {
    meals: Meal[]
    /** The week's Monday. */
    week: string
    /** The days the cooking's split across: a shop before each. */
    cookDays: number[]
    onPlanner: () => void
    onCook: () => void
    /** Open a meal in the Meals tab, at this many portions. */
    onOpenMeal: (id: string, portions: number) => void
}) {
    const toast = useToast()
    const today = todayKey()
    const plan = useWeekEntries(week)
    const shop = useShopping(week)
    const [text, setText] = useState('')
    const [sizes, setSizes] = useState<PackSize[]>([])
    const [sizing, setSizing] = useState(false)
    const [showMeals, setShowMeals] = useState(false)
    // The shop you've picked, by its cook's day, or the whole week. Unpicked, it's the next shop with anything in it.
    const [picked, setPicked] = useState<string | null>(null)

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

    const food = useMemo(() => weekFood(plan.entries ?? [], meals, week, today), [plan.entries, meals, week, today])
    const shops = useMemo(() => cookBatches(week, cookDays).map((b) => ({ ...b, meals: inBatch(food.meals, b) })), [week, cookDays, food])
    const split = shops.length > 1
    const part = !split || picked === 'all' ? undefined : (shops.find((b) => b.day === picked) ?? shops.find((b) => b.meals.length > 0))
    const shown = part ? part.meals : food.meals
    const lines = useMemo(
        () => (shop.list ? shoppingLines(food.counted, shop.list.items, shop.list.got, part && { from: part.from, to: part.to }) : []),
        [food, shop.list, part]
    )
    const aisles = useMemo(() => byAisle(lines), [lines])
    const maybe = useMemo(() => maybeHave(lines, shop.list?.recent ?? [], week), [lines, shop.list, week])
    const left = lines.filter((l) => !l.done).length
    const portions = shown.reduce((n, m) => n + m.dates.length, 0)
    const over = daysAhead(week, today) === null
    const failed = plan.failed || shop.failed
    const ready = !!plan.entries && !!shop.list

    return (
        <div>
            <PageHero eyebrow={portions ? `For ${count(shown.length, 'meal')}` : 'Food to buy'} title="Shopping list" />

            {split && ready && !failed && food.meals.length > 0 && (
                <section className="mt-6 sm:mt-8">
                    <Segmented
                        label="Which shop"
                        value={part ? part.day : 'all'}
                        onChange={setPicked}
                        options={[
                            ...shops.map((b) => ({ value: b.day, label: <>For {dayLabel(b.day)}</> })),
                            { value: 'all', label: 'Whole week' },
                        ]}
                    />
                    <p className="mt-2 text-[13px] text-neutral-500">
                        {part
                            ? `What’s eaten ${part.from === part.to ? dayLabel(part.from) : `${dayLabel(part.from)} – ${dayLabel(part.to)}`}, to get before the ${dayLabel(part.day)} cook.`
                            : 'Everything for the week in one go.'}
                    </p>
                </section>
            )}

            {failed ? (
                <EmptyState
                    className="mt-6"
                    title="Couldn’t load your list"
                    description="Check your signal and try again."
                    action={
                        <BarButton
                            solid
                            onClick={() => {
                                plan.retry()
                                shop.retry()
                            }}
                        >
                            Try again
                        </BarButton>
                    }
                />
            ) : !ready ? (
                <div className="grid place-items-center py-16">
                    <Spinner />
                </div>
            ) : (
                <>
                    {food.meals.length === 0 && (
                        <EmptyState
                            className="mt-6"
                            title={over ? 'This week is over' : 'No meals planned'}
                            description={over ? 'There’s nothing left to buy for it.' : 'Plan some meals for this week and what they need shows up here.'}
                            action={over ? undefined : <BarButton solid onClick={onPlanner}>Open the planner</BarButton>}
                        />
                    )}

                    {/* While you shop on a phone the list comes first, so this waits until it's all done. */}
                    {part && food.meals.length > 0 && lines.length === 0 && (
                        <EmptyState className="mt-6" title="Nothing to buy for this shop" description="No meals left to eat in its days." />
                    )}

                    {food.meals.length > 0 && lines.length > 0 && (
                        <div className={`mt-6 gap-6 sm:mt-8 lg:grid lg:grid-cols-2 ${left === 0 ? 'grid' : 'hidden'}`}>
                            <NextBlock
                                label={left === 0 ? 'All done' : 'Shopping'}
                                title={left === 0 ? 'You’ve got everything' : `${left} left to get`}
                                body={left === 0 ? 'Next, cook it.' : 'Tap a line once it’s sorted.'}
                                actions={
                                    <>
                                        <NextAction primary={left === 0} onClick={onCook}>
                                            Cook the week
                                        </NextAction>
                                        <NextAction onClick={() => setSizing(true)}>Pack sizes</NextAction>
                                    </>
                                }
                            />
                            <div className="hidden content-center lg:grid">
                                <FigureStrip
                                    cols={3}
                                    figures={[
                                        { label: 'Sorted', value: lines.length - left, unit: `of ${lines.length}`, pct: ((lines.length - left) / lines.length) * 100, color: '#111111' },
                                        { label: 'Meals', value: food.meals.length },
                                        { label: 'Portions', value: portions },
                                    ]}
                                />
                            </div>
                        </div>
                    )}

                    {maybe.length > 0 && !over && <CheckFirst key={week} week={week} maybe={maybe} onTick={shop.tick} />}

                    {/* Phones: how far you've got, in view all the way round the shop. */}
                    {left > 0 && (
                        <div className="sticky top-[calc(8rem+env(safe-area-inset-top))] z-10 -mx-1 bg-canvas px-1 pb-3 pt-5 lg:hidden">
                            <p className="flex items-baseline justify-between gap-4 text-[15px] text-neutral-900" aria-live="polite">
                                <span>{left} left to get</span>
                                <span className="text-[13px] tabular-nums text-neutral-600">
                                    {lines.length - left} of {lines.length}
                                </span>
                            </p>
                            <Bar pct={((lines.length - left) / lines.length) * 100} color="#111111" className="mt-2" />
                        </div>
                    )}

                    {aisles.length > 0 && (
                        <div className="lg:mt-12">
                            <div className="hidden lg:block">
                                <SectionTitle>Aisle by aisle</SectionTitle>
                            </div>
                            <div className="gap-x-6 lg:mt-1 lg:grid lg:grid-cols-2 lg:items-start">
                                {twoColumns(aisles).map((column, i) => (
                                    <div key={i} className="min-w-0">
                                        {column.map((a) => (
                                            // Keyed by week too, so an aisle opened in one week isn't open in the next.
                                            <AisleSection key={`${week}${a.aisle}`} title={a.aisle} lines={a.lines} sizes={sizes} onTick={shop.tick} onRemove={shop.remove} />
                                        ))}
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {!over && (
                        <form
                            className="mt-8 flex items-center gap-2 lg:mt-10 lg:max-w-[calc(50%-0.75rem)]"
                            onSubmit={(e) => {
                                e.preventDefault()
                                const name = text.trim()
                                if (!name) return
                                setText('')
                                shop.add(name)
                            }}
                        >
                            <div className="min-w-0 flex-1">
                                <Input
                                    aria-label="Add something else"
                                    placeholder="Add milk, foil…"
                                    enterKeyHint="done"
                                    value={text}
                                    onChange={(e) => setText(e.target.value)}
                                />
                            </div>
                            <BarButton type="submit" solid disabled={!text.trim()}>
                                Add
                            </BarButton>
                        </form>
                    )}

                    {food.unknown.length > 0 && (
                        <p className="mt-6 text-[14px] text-neutral-600">Not on the list, as they’re not in your meals: {food.unknown.join(', ')}.</p>
                    )}

                    {lines.length > 0 && (
                        <div className="mt-6 flex flex-wrap gap-x-6">
                            {shown.length > 0 && (
                                <button type="button" aria-expanded={showMeals} onClick={() => setShowMeals((s) => !s)} className={LINK}>
                                    {showMeals ? 'Hide the meals' : `What it’s for (${shown.length} ${shown.length === 1 ? 'meal' : 'meals'})`}
                                </button>
                            )}
                            <button type="button" onClick={() => setSizing(true)} className={`${LINK} ${food.meals.length > 0 ? 'lg:hidden' : ''}`}>
                                Pack sizes
                            </button>
                        </div>
                    )}
                    {showMeals && (
                        <ul className="mt-2 divide-y divide-[#ededed] border-y border-[#ededed] lg:max-w-[calc(50%-0.75rem)]">
                            {shown.map(({ meal, dates }) => (
                                <li key={meal._id}>
                                    <button
                                        type="button"
                                        onClick={() => onOpenMeal(meal._id, dates.length)}
                                        className="flex min-h-12 w-full items-center justify-between gap-4 py-2.5 text-left text-[15px] hover:underline hover:underline-offset-4"
                                    >
                                        <span>
                                            {meal.name}
                                            {meal.ingredients.length === 0 && <span className="block text-[13px] text-neutral-600">No ingredients saved, so it’s on the list as itself</span>}
                                        </span>
                                        <span className="shrink-0 tabular-nums text-neutral-600">×{dates.length}</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </>
            )}

            <PackSizes open={sizing} onClose={() => setSizing(false)} lines={lines} sizes={sizes} onSave={saveSize} onRemove={removeSize} />
        </div>
    )
}

const CHECKED_KEY = 'nutrition.shopChecked'

/**
 * Things you bought not long ago, to look for before you go. Only a hunch, so
 * they're still on the list below too; ticking one here ticks it there. Folds
 * away once you've looked, and stays folded for that week.
 */
function CheckFirst({ week, maybe, onTick }: { week: string; maybe: MaybeHave[]; onTick: (line: ShoppingLine, done: boolean) => void }) {
    const [open, setOpen] = useState(() => localStorage.getItem(CHECKED_KEY) !== week)
    const fold = (next: boolean) => {
        setOpen(next)
        try {
            if (next) localStorage.removeItem(CHECKED_KEY)
            else localStorage.setItem(CHECKED_KEY, week)
        } catch {
            // It still folds, it just won't be remembered.
        }
    }
    const left = maybe.filter((m) => !m.line.done).length
    if (!open || left === 0)
        return (
            <button
                type="button"
                aria-expanded={false}
                disabled={left === 0}
                onClick={() => fold(true)}
                className="mt-6 flex min-h-11 w-full items-center gap-2.5 text-left text-[15px] text-neutral-600"
            >
                <DoneTick size={16} />
                <span className="flex-1">Checked what you have in</span>
                {left > 0 && <span className="text-[13px]">Show</span>}
            </button>
        )
    return (
        <section className="mt-6 bg-tint-nutrition p-4 text-neutral-900 sm:mt-8 sm:p-5" aria-label="Check for these first">
            <h2 className="text-[17px] font-medium">Check for these first</h2>
            <p className="mt-1 text-[14px]">You bought them not long ago, so you may still have some. Tap any you’ve got.</p>
            <ul className="mt-4 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                {maybe.map(({ line: l, weeksAgo }) => (
                    <li key={l.key}>
                        <button
                            type="button"
                            role="checkbox"
                            aria-checked={l.done}
                            onClick={() => onTick(l, !l.done)}
                            className="flex min-h-[52px] w-full items-center gap-3 bg-white px-3.5 py-2 text-left"
                        >
                            {l.done ? <DoneTick size={24} /> : <span className="h-6 w-6 shrink-0 border-[1.5px] border-neutral-400 bg-white" aria-hidden="true" />}
                            <span className={`min-w-0 flex-1 text-[15px] leading-snug ${l.done ? 'text-neutral-500 line-through' : ''}`}>{l.name}</span>
                            <span className="shrink-0 text-[13px] text-neutral-600">{weeksAgo === 1 ? 'Last week' : `${weeksAgo} weeks ago`}</span>
                        </button>
                    </li>
                ))}
            </ul>
            <button type="button" onClick={() => fold(false)} className="mt-2 min-h-11 text-[14px] underline underline-offset-4">
                I’ve checked
            </button>
        </section>
    )
}

/** One part of the shop. Once it's all ticked it folds to a line, out of the way; tap to open it again. */
function AisleSection({
    title,
    lines,
    sizes,
    onTick,
    onRemove,
}: {
    title: string
    lines: ShoppingLine[]
    sizes: PackSize[]
    onTick: (line: ShoppingLine, done: boolean) => void
    onRemove: (id: string) => void
}) {
    const done = lines.every((l) => l.done)
    const [open, setOpen] = useState(false)
    const left = lines.filter((l) => !l.done).length
    return (
        <section className={done ? 'mt-2' : 'mt-6'} aria-label={title}>
            {done ? (
                <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-11 w-full items-center gap-2.5 text-left text-[15px] text-neutral-600">
                    <DoneTick size={16} />
                    <span className="flex-1">{title}</span>
                    <span className="text-[13px]">{open ? 'Hide' : 'Show'}</span>
                </button>
            ) : (
                <h2 className="flex items-baseline justify-between pb-2 text-[17px] font-medium text-neutral-900">
                    {title}
                    <span className="text-[13px] font-normal tabular-nums text-neutral-600">{left}</span>
                </h2>
            )}
            {(!done || open) && (
                <ul className="flex flex-col gap-1">
                    {lines.map((l) => (
                        <Line
                            key={l.key}
                            line={l}
                            pack={packAmount(l, sizes)}
                            onTick={() => {
                                // The last tick folds the aisle, even one that's been opened before.
                                setOpen(false)
                                onTick(l, !l.done)
                            }}
                            onRemove={onRemove}
                        />
                    ))}
                </ul>
            )}
        </section>
    )
}

/** Tap anywhere on it once it's in the trolley, or already in the cupboard. It stays put, so the next one's where you left it. */
function Line({ line: l, pack, onTick, onRemove }: { line: ShoppingLine; pack: string; onTick: () => void; onRemove: (id: string) => void }) {
    const weight = lineAmount(l)
    // How many to pick up matters more than the weight, when it's known. For
    // spices and oils you only look whether there's some, so neither shows.
    const [main, sub] = l.aisle === 'Check you have' && !l.item ? ['', ''] : pack ? [pack, weight] : [weight, '']
    const more = l.more && 'more'
    const item = l.item
    return (
        <li className="flex min-h-[60px] items-stretch bg-[#f4f4f4]">
            <button
                type="button"
                role="checkbox"
                aria-checked={l.done}
                aria-label={[l.name, [main, more].filter(Boolean).join(' ')].filter(Boolean).join(', ')}
                onClick={onTick}
                className="flex min-w-0 flex-1 items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-[#ededed]"
            >
                {l.done ? <DoneTick size={24} /> : <span className="h-6 w-6 shrink-0 border-[1.5px] border-neutral-400 bg-white" aria-hidden="true" />}
                <span className="min-w-0 flex-1">
                    <span className={`block text-[16px] leading-snug ${l.done ? 'text-neutral-500 line-through' : 'text-neutral-900'}`}>{l.name}</span>
                    {!l.done && l.from.length > 0 && <span className="mt-0.5 block truncate text-[13px] text-neutral-600">{l.from.join(', ')}</span>}
                </span>
                {main && (
                    <span className={`shrink-0 text-right tabular-nums ${l.done ? 'text-neutral-500' : 'text-neutral-900'}`}>
                        <span className="block text-[16px] leading-snug">{[main, !l.done && more].filter(Boolean).join(' ')}</span>
                        {sub && !l.done && <span className="mt-0.5 block text-[13px] text-neutral-600">{sub}</span>}
                    </span>
                )}
            </button>
            {item && !l.done && (
                <button type="button" aria-label={`Remove ${item.name}`} onClick={() => onRemove(item.id)} className="grid w-11 shrink-0 place-items-center text-neutral-600 hover:bg-[#ededed] hover:text-neutral-900">
                    <i className="fa-solid fa-xmark text-[13px]" aria-hidden="true" />
                </button>
            )}
        </li>
    )
}
