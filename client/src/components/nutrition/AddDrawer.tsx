import { useMemo, useState } from 'react'
import Drawer from '../Drawer'
import Button from '../Button'
import Input from '../Input'
import Pagination from '../Pagination'
import { PickRow, PICK_LABEL, Segmented } from '../planner/PlannerParts'
import { CATEGORY } from './mealUi'
import { fmt, kcal } from './format'
import { fitCost, slotBudget } from '../../lib/mealAim'
import { SLOT_PART } from '../../lib/mealEvents'
import {
    eventCoversAllDay,
    eventCoversSlot,
    MONTHS,
    parseDateKey,
    todayKey,
    WEEKDAYS_LONG,
} from '../../lib/calendar'
import type {
    Event,
    MacroGoals,
    Macros,
    Meal,
    MealPlanEntry,
    MealType,
} from '../../types'

/**
 * Adding to a day, one way for everything. A Planned / Eaten switch at the
 * top (planned for days ahead, eaten today and before), the slot, and the
 * slot's aim. Then one list: the saved meals that best fit the aim, every
 * saved meal, and "away".
 */

/** Meals in the order they're eaten, each with its colour. */
const SLOT_ORDER: MealType[] = ['breakfast', 'lunch', 'snack', 'dinner']
const SLOT_HEX: Record<MealType, string> = { breakfast: '#CDB57A', lunch: '#B5A08C', snack: '#A9AA82', dinner: '#BE8F78' }

export type AddTarget = {
    date: string
    slot: MealType
    eaten: boolean
    /** Straight to marking the whole day away. */
    awayDay?: boolean
    /** Straight to marking this slot away (from a calendar tag). */
    away?: boolean
}

const PAGE_SIZE = 10

const LABEL = PICK_LABEL

function dayLabel(date: string): string {
    const { year, month, day } = parseDateKey(date)
    return `${WEEKDAYS_LONG[new Date(year, month, day).getDay()].slice(0, 3)} ${day} ${MONTHS[month].slice(0, 3)}`
}

export function AddDrawer({
    target,
    meals,
    entries,
    events,
    goalsFor,
    onClose,
    onAddMeal,
    onAddAway,
    onAddAwayDay,
    copied,
    onPaste,
    onIgnoreClash,
}: {
    /** Keep the meals in a slot and stop the calendar flagging that block. */
    onIgnoreClash?: (date: string, slot: MealType) => Promise<void>
    onAddAwayDay: (date: string, name: string) => Promise<void>
    /** A meal copied elsewhere, offered first so it can be pasted here. */
    copied?: MealPlanEntry | null
    onPaste?: (date: string, slot: MealType) => Promise<void>
    target: AddTarget | null
    meals: Meal[]
    /** Everything on the target day. */
    entries: MealPlanEntry[]
    /** Calendar events touching the day, offered for "away". */
    events: Event[]
    goalsFor: (date: string) => MacroGoals | null
    onClose: () => void
    onAddMeal: (date: string, slot: MealType, mealId: string, eaten: boolean) => Promise<void>
    onAddAway: (date: string, slot: MealType, name: string) => Promise<void>
}) {
    const [view, setView] = useState<AddTarget | null>(target)
    const [eaten, setEaten] = useState(false)
    const [slot, setSlot] = useState<MealType>('breakfast')
    const [query, setQuery] = useState('')
    const [page, setPage] = useState(1)
    // The list, or "away".
    const [step, setStep] = useState<{ kind: 'list' } | { kind: 'away' }>({ kind: 'list' })
    const [busy, setBusy] = useState(false)

    // Opened on a slot: start fresh from it. (The last target stays on show
    // while the drawer slides shut.)
    if (target && target !== view) {
        setView(target)
        setEaten(target.eaten)
        setSlot(target.slot)
        setQuery('')
        setPage(1)
        setStep(target.away ? { kind: 'away' } : { kind: 'list' })
        setBusy(false)
    }

    const date = view?.date ?? todayKey()
    const goals = goalsFor(date)
    // This slot's share of what's left of the day.
    const aim = slotBudget(goals, slot, entries)
    const aimOpen = !!aim && aim.keys.some((k) => aim.budget[k] >= (k === 'calories' ? 25 : 2))

    async function run(fn: () => Promise<void>) {
        if (busy) return
        setBusy(true)
        try {
            await fn()
            onClose()
        } finally {
            setBusy(false)
        }
    }

    const awayDay = !!view?.awayDay
    const title = awayDay
        ? 'Away all day'
        : `${eaten ? 'Log' : 'Plan'} ${CATEGORY[slot].label.toLowerCase()}`

    return (
        <Drawer
            open={!!target}
            onClose={onClose}
            title={awayDay ? title : eaten ? 'Log a meal' : 'Add a meal'}
            eyebrow={view ? dayLabel(view.date) : undefined}
        >
            {view && awayDay && (
                <AwayStep
                    date={date}
                    slot={null}
                    events={events}
                    planned={
                        entries.filter((e) => !e.extra && e.status === 'planned' && !e.away).length
                    }
                    busy={busy}
                    onPick={(name) => run(() => onAddAwayDay(date, name))}
                />
            )}
            {view && !awayDay && (
                <div className="flex flex-col gap-4">
                    <div>
                        <span className="mb-1.5 block text-[13px] text-neutral-600">Meal</span>
                        <div role="group" aria-label="Meal" className="grid grid-cols-4 gap-1">
                            {SLOT_ORDER.map((s) => (
                                <button
                                    key={s}
                                    type="button"
                                    aria-pressed={s === slot}
                                    onClick={() => setSlot(s)}
                                    style={{ boxShadow: `inset 0 -3px 0 ${SLOT_HEX[s]}` }}
                                    className={`h-11 truncate px-1 text-[14px] transition-colors sm:text-[15px] ${
                                        s === slot ? 'bg-neutral-900 font-medium text-white' : 'bg-[#f4f4f4] hover:bg-[#ededed]'
                                    }`}
                                >
                                    {CATEGORY[s].label}
                                </button>
                            ))}
                        </div>
                    </div>
                    <Segmented
                        value={eaten ? 'eaten' : 'planned'}
                        options={[
                            ['planned', 'Planned'],
                            ['eaten', 'Eaten already'],
                        ]}
                        onChange={(v) => setEaten(v === 'eaten')}
                    />

                    {aim && <AimLine aim={aim.budget} keys={aim.keys} open={aimOpen} />}

                    {step.kind === 'away' ? (
                        <AwayStep
                            date={date}
                            slot={slot}
                            events={events}
                            planned={
                                entries.filter(
                                    (e) =>
                                        e.slot === slot &&
                                        !e.extra &&
                                        e.status === 'planned' &&
                                        !e.away
                                ).length
                            }
                            busy={busy}
                            onBack={() => setStep({ kind: 'list' })}
                            onPick={(name) => run(() => onAddAway(date, slot, name))}
                            onIgnore={onIgnoreClash ? () => run(() => onIgnoreClash(date, slot)) : undefined}
                        />
                    ) : (
                        <ListStep
                            meals={meals}
                            slot={slot}
                            aim={aimOpen ? aim : null}
                            query={query}
                            page={page}
                            busy={busy}
                            onQuery={(q) => {
                                setQuery(q)
                                setPage(1)
                            }}
                            onPage={setPage}
                            onMeal={(m) => run(() => onAddMeal(date, slot, m._id, eaten))}
                            onAway={() => setStep({ kind: 'away' })}
                            copied={copied ?? null}
                            onPaste={onPaste ? () => run(() => onPaste(date, slot)) : undefined}
                        />
                    )}
                </div>
            )}
        </Drawer>
    )
}

// ─── Pieces ────────────────────────────────────────────────────────────────────

/** "Aim ~720 kcal · 57 g protein · …" — what's left of the day for this slot. */
function AimLine({ aim, keys, open }: { aim: Macros; keys: (keyof Macros)[]; open: boolean }) {
    if (!open) return <p className="bg-[#f7f7f7] px-4 py-3 text-neutral-700">The day’s targets are already met.</p>
    const figs = (
        [
            ['calories', 'Room left', kcal(aim.calories), 'kcal'],
            ['protein', 'Protein', fmt(Math.round(aim.protein)), 'g'],
            ['carbs', 'Carbs', fmt(Math.round(aim.carbs)), 'g'],
            ['fat', 'Fat', fmt(Math.round(aim.fat)), 'g'],
        ] as const
    )
        .filter(([k]) => keys.includes(k))
        .slice(0, 3)
    return (
        <div className="grid gap-3 bg-[#f7f7f7] px-4 py-4 sm:px-[18px]" style={{ gridTemplateColumns: `repeat(${figs.length}, minmax(0, 1fr))` }}>
            {figs.map(([k, label, v, unit]) => (
                <div key={k} className="min-w-0">
                    <p className="truncate text-[13px] text-neutral-600">{label}</p>
                    <p className="mt-1 text-[22px] leading-none tracking-[-0.02em]">
                        ~{v}
                        <span className="ml-1 text-[12px] tracking-normal text-neutral-600">{unit}</span>
                    </p>
                </div>
            ))}
        </div>
    )
}

function BackButton({ onClick }: { onClick: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="label-caps -ml-1 inline-flex h-11 items-center gap-2 self-start px-1 text-[11px] text-neutral-600 hover:text-neutral-900"
        >
            ‹ Back
        </button>
    )
}

// ─── The list ──────────────────────────────────────────────────────────────────

function ListStep({
    meals,
    slot,
    aim,
    query,
    page,
    busy,
    onQuery,
    onPage,
    onMeal,
    onAway,
    copied,
    onPaste,
}: {
    copied: MealPlanEntry | null
    onPaste?: () => void
    meals: Meal[]
    slot: MealType
    aim: ReturnType<typeof slotBudget>
    query: string
    page: number
    busy: boolean
    onQuery: (q: string) => void
    onPage: (p: number) => void
    onMeal: (m: Meal) => void
    onAway: () => void
}) {
    const q = query.trim().toLowerCase()
    const match = (name: string) => !q || name.toLowerCase().includes(q)

    // Saved meals tagged for the slot, or — searching — the whole library.
    const shownMeals = useMemo(() => {
        const base = q
            ? meals.filter((m) => match(m.name))
            : meals.filter((m) => m.types.includes(slot))
        return [...base].sort((a, b) => a.name.localeCompare(b.name))
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [meals, q, slot])
    // Searching: matches grouped by meal type, the slot being filled first. A
    // meal tagged for several sits under the first of them in that order.
    const searchGroups = useMemo(() => {
        if (!q) return []
        const order = [slot, ...SLOT_ORDER.filter((t) => t !== slot)]
        const groups = order.map((t) => ({ key: t as string, label: CATEGORY[t].label, meals: [] as Meal[] }))
        const other = { key: 'other', label: 'Not tagged', meals: [] as Meal[] }
        for (const m of shownMeals) {
            const i = order.findIndex((t) => m.types.includes(t))
            ;(i >= 0 ? groups[i] : other).meals.push(m)
        }
        return [...groups, other].filter((g) => g.meals.length > 0)
    }, [q, slot, shownMeals])

    const pageCount = Math.max(1, Math.ceil(shownMeals.length / PAGE_SIZE))
    const current = Math.min(page, pageCount)

    // The saved meals that come closest to the aim.
    const tagged = meals.filter((m) => m.types.includes(slot))
    const bestFit =
        !aim || q
            ? []
            : (tagged.length > 0 ? tagged : meals)
                  .map((m) => ({ m, cost: fitCost(m.macros, aim.budget, aim.keys, aim.size) }))
                  .sort((a, b) => a.cost - b.cost)
                  .slice(0, 3)
                  .map((x) => x.m)

    const mealDetail = (m: Meal) =>
        `${kcal(m.macros.calories)} kcal · ${fmt(Math.round(m.macros.protein))} g protein`

    return (
        <div className="flex flex-col gap-5">
            <Input
                icon="fa-solid fa-magnifying-glass"
                type="search"
                placeholder="Search meals…"
                value={query}
                onChange={(e) => onQuery(e.target.value)}
            />

            {copied && onPaste && !q && (
                <ul>
                    <PickRow
                        title={`Paste ${copied.name}`}
                        detail="The meal you copied"
                        icon="fa-solid fa-paste"
                        disabled={busy}
                        onClick={onPaste}
                    />
                </ul>
            )}

            {bestFit.length > 0 && (
                <section className="flex flex-col gap-2">
                    <p className={LABEL}>Best fit for the aim</p>
                    <ul className="flex flex-col gap-1.5">
                        {bestFit.map((m) => (
                            <PickRow
                                key={m._id}
                                title={m.name}
                                detail={`${mealDetail(m)} · ${fmt(Math.round(m.macros.carbs))} g carbs · ${fmt(Math.round(m.macros.fat))} g fat`}
                                icon="fa-solid fa-plus"
                                disabled={busy}
                                onClick={() => onMeal(m)}
                            />
                        ))}
                    </ul>
                </section>
            )}

            {q && shownMeals.length === 0 && (
                <p className="rounded-xl bg-neutral-50 px-3 py-3 text-center text-sm text-neutral-500">
                    {meals.length === 0 ? 'No saved meals yet — add some in the Library.' : 'No meals found.'}
                </p>
            )}
            {searchGroups.map((g) => (
                <section key={g.key} className="flex flex-col gap-2">
                    <p className={LABEL}>
                        {g.label} · {g.meals.length}
                    </p>
                    <ul className="flex flex-col gap-1.5">
                        {g.meals.map((m) => (
                            <PickRow
                                key={m._id}
                                title={m.name}
                                detail={mealDetail(m)}
                                icon="fa-solid fa-plus"
                                disabled={busy}
                                onClick={() => onMeal(m)}
                            />
                        ))}
                    </ul>
                </section>
            ))}

            {!q && <section className="flex flex-col gap-2">
                <p className={LABEL}>
                    {`Saved ${CATEGORY[slot].label.toLowerCase()} meals`}
                </p>
                {shownMeals.length === 0 ? (
                    <p className="rounded-xl bg-neutral-50 px-3 py-3 text-center text-sm text-neutral-500">
                        {meals.length === 0
                            ? 'No saved meals yet — add some in the Library.'
                            : `None tagged ${CATEGORY[slot].label.toLowerCase()} — search to find any meal.`}
                    </p>
                ) : (
                    <ul className="flex flex-col gap-1.5">
                        {shownMeals
                            .slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)
                            .map((m) => (
                                <PickRow
                                    key={m._id}
                                    title={m.name}
                                    detail={mealDetail(m)}
                                    icon="fa-solid fa-plus"
                                    disabled={busy}
                                    onClick={() => onMeal(m)}
                                />
                            ))}
                    </ul>
                )}
                <Pagination page={current} pageCount={pageCount} onChange={onPage} />
            </section>}

            {!q && (
                <ul>
                    <PickRow
                        title="Not eating here"
                        detail="Away at an event, or eating out — no meal in this slot"
                        icon="fa-regular fa-calendar"
                        disabled={busy}
                        onClick={onAway}
                    />
                </ul>
            )}
        </div>
    )
}

// ─── Away ──────────────────────────────────────────────────────────────────────


/**
 * "At an event, so no meal here": pick one of the day's calendar events — the
 * ones over this slot come first — or type a reason. The slot gets a note
 * with no numbers, replacing whatever was still planned there.
 */
function AwayStep({
    date,
    slot,
    events,
    planned,
    busy,
    onBack,
    onPick,
    onIgnore,
}: {
    date: string
    /** Null: the whole day. */
    slot: MealType | null
    events: Event[]
    /** Meals still planned in the slot (or the day), which the notes replace. */
    planned: number
    busy: boolean
    onBack?: () => void
    onPick: (name: string) => void
    /** Keep the planned meals and stop flagging this slot on this day. */
    onIgnore?: () => void
}) {
    const [other, setOther] = useState('')
    const part = slot ? SLOT_PART[slot] : null
    const covers = (e: Event) =>
        eventCoversAllDay(e, date) || (part ? eventCoversSlot(e, date, part) : true)
    const sorted = [...events].sort(
        (a, b) =>
            Number(covers(b)) - Number(covers(a)) || (a.time ?? '').localeCompare(b.time ?? '')
    )
    const slotName = slot ? CATEGORY[slot].label.toLowerCase() : 'meals'
    const clashing = slot && planned > 0 ? sorted.filter(covers) : []
    const when = (e: Event) => {
        if (e.allDay || e.startPart === 'na' || date !== e.startDate)
            return e.time && date === e.startDate ? e.time : 'All day'
        return e.time ?? e.startPart[0].toUpperCase() + e.startPart.slice(1)
    }

    return (
        <div className="flex flex-col gap-4">
            {onBack && <BackButton onClick={onBack} />}
            <p className="text-sm text-neutral-500">
                {slot
                    ? `Not eating ${slotName} here? It won’t count towards the day, and the rest of the day’s aim is shared over the other meals.`
                    : 'Away for the whole day? Every meal is marked away and the day drops out of the numbers. Single meals can still be marked away on their own.'}
                {planned > 0 &&
                    ` The ${planned} meal${planned === 1 ? '' : 's'} planned ${slot ? `for ${slotName}` : 'that day'} will be removed.`}
            </p>
            {sorted.length > 0 && (
                <section className="flex flex-col gap-2">
                    <p className={LABEL}>On the calendar</p>
                    <ul className="flex flex-col gap-1.5">
                        {sorted.map((e) => (
                            <PickRow
                                key={`${e._id}|${e.startDate}`}
                                title={e.title}
                                detail={`${when(e)}${e.location ? ` · ${e.location}` : ''}${
                                    covers(e) && part ? ` · over ${slotName}` : ''
                                }`}
                                icon="fa-regular fa-calendar"
                                disabled={busy}
                                onClick={() => onPick(e.title)}
                            />
                        ))}
                    </ul>
                </section>
            )}
            <form
                className="flex flex-col gap-2"
                onSubmit={(ev) => {
                    ev.preventDefault()
                    onPick(other)
                }}
            >
                <p className={LABEL}>{sorted.length > 0 ? 'Something else' : 'Where are you?'}</p>
                <div className="flex gap-2">
                    <div className="min-w-0 flex-1">
                        <Input
                            placeholder="e.g. Eating out"
                            value={other}
                            onChange={(e) => setOther(e.target.value)}
                        />
                    </div>
                    <Button type="submit" variant="secondary" disabled={busy}>
                        Mark away
                    </Button>
                </div>
            </form>
            {onIgnore && clashing.length > 0 && (
                <section className="flex flex-col gap-2 border-t border-neutral-200 pt-4">
                    <p className={LABEL}>Eating here anyway?</p>
                    <PickRow
                        title="Keep the meal, ignore the clash"
                        detail={`${clashing.length === 1 ? clashing[0].title : `${clashing.length} events`} stops flagging ${slotName} on this day only`}
                        icon="fa-solid fa-bell-slash"
                        disabled={busy}
                        onClick={onIgnore}
                    />
                </section>
            )}
        </div>
    )
}
