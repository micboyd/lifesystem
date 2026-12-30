import { Fragment, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import LibraryToolbar from './LibraryToolbar'
import Pagination from './Pagination'
import ConfirmModal from './ConfirmModal'
import Spinner from './Spinner'
import { BarButton, CAPS, DoneTick } from './Blok'
import { useToast } from '../context/ToastContext'
import { LIBRARY_SORTS, isNew, useLibrarySort } from '../lib/librarySort'
import { LOG_RANGES, formatLogDate, rangeStart, type LogRange } from '../lib/logFilters'
import { todayKey } from '../lib/calendar'
import {
    categoryCounts,
    countOf,
    filterLibrary,
    keepVisible,
    pageOf,
    setTicked,
    sortItems,
    type LibraryCategory,
    type LibraryExtraSort,
    type LibraryItemBase,
} from '../lib/libraryView'

export type { LibraryCategory, LibraryExtraSort } from '../lib/libraryView'

/** A column beside the name on wider screens. */
export interface LibraryColumn<T> {
    head: string
    /** Its grid track, e.g. "120px" or "minmax(0,1fr)". */
    width: string
    render: (item: T) => ReactNode
    align?: 'right'
    /** Shown at the end of the row on phones too, where the other columns hide. */
    phone?: boolean
}

interface Item extends LibraryItemBase {
    _id: string
}

const DEFAULT_PAGE_SIZE = 20

/**
 * Every library in the app: Workouts, Exercises, Conditioning sessions, Meals,
 * nutrition Plans, training Plans and walking Routes. One layout, one set of
 * controls:
 *
 * - category filter (with counts), search, sort, "New this week";
 * - rows with a tick box, a colour bar, name and meta, columns, Open ›;
 * - ticking shows a black bar: how many are ticked, select all on the page or
 *   every match, clear, and Delete — which asks first, listing what goes;
 * - paged 20 at a time, "21–40 of 64";
 * - on phones the tick boxes wait behind "Select", so names get the room.
 *
 * A library only says what its items are (name, colour, meta, columns,
 * categories) and how to delete several at once.
 */
export default function Library<T extends Item>({
    id,
    noun,
    plural,
    items,
    loading = false,
    order,
    searchText,
    placeholder,
    categories = [],
    categoryLabel,
    extraSorts = [],
    color,
    meta,
    columns = [],
    nameHead,
    tag,
    onOpen,
    openLabel = 'Open',
    onDelete,
    deleteNote,
    canTick,
    cantTick = 'Can’t be ticked',
    dateOf,
    groupByDate = false,
    empty,
    pageSize = DEFAULT_PAGE_SIZE,
    action,
    selectionActions,
}: {
    /** Remembers the sort on this device, per library. */
    id: string
    /** Singular, lower case: "workout". */
    noun: string
    plural?: string
    items: T[]
    loading?: boolean
    /** The "Library order", when it isn't the order the items came in. */
    order?: (items: T[]) => T[]
    /** What search looks through; the name by default. */
    searchText?: (item: T) => string
    placeholder?: string
    categories?: LibraryCategory<T>[]
    categoryLabel?: string
    extraSorts?: LibraryExtraSort<T>[]
    /** The bar down the row's left edge. */
    color: (item: T) => string
    meta?: (item: T) => ReactNode
    columns?: LibraryColumn<T>[]
    /** The head over the name column ("Workout"). */
    nameHead?: string
    /** A small tag after the name, e.g. "Now". */
    tag?: (item: T) => ReactNode
    onOpen: (item: T) => void
    openLabel?: string
    /** Delete these, all at once. The library clears its ticks and reports. */
    onDelete: (ids: string[]) => Promise<void>
    /** What deleting does beyond the items themselves, for the confirm. */
    deleteNote?: ReactNode
    /** Items that can't be bulk-deleted (a locked note) get a lock instead of a tick box. */
    canTick?: (item: T) => boolean
    /** Why, shown on the lock. */
    cantTick?: string
    /**
     * A log: items are dated history, newest first. The sort menu becomes a date
     * range (All time, This week, Last 30 / 90 days) and "New this week" goes.
     */
    dateOf?: (item: T) => string
    /** In a log, put the rows under a heading per day. */
    groupByDate?: boolean
    /** When the library has nothing in it at all. */
    empty: { title: string; body?: ReactNode; actions?: ReactNode }
    pageSize?: number
    /** A button in the toolbar, at the end of the search row. Put it in `empty.actions` too. */
    action?: ReactNode
    /** More buttons for the black selection bar, beside Delete: given the ticked ids and a way to clear the ticks. */
    selectionActions?: (ids: string[], clear: () => void) => ReactNode
}) {
    const toast = useToast()
    const many = plural ?? `${noun}s`
    const sorts = useMemo(
        () => [...LIBRARY_SORTS.slice(0, 3), ...extraSorts, ...LIBRARY_SORTS.slice(3)],
        [extraSorts]
    )
    const [sort, setSort] = useLibrarySort<string>(id, 'library', (v) =>
        sorts.some((s) => s.value === v)
    )
    const [range, setRange] = useState<LogRange>('all')
    const today = todayKey()
    const [search, setSearch] = useState('')
    const [category, setCategory] = useState('all')
    const [newOnly, setNewOnly] = useState(false)
    const [page, setPage] = useState(1)
    const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set())
    const [confirming, setConfirming] = useState(false)
    /** Phones: the tick boxes are out, and tapping a row ticks it. */
    const [picking, setPicking] = useState(false)
    const [deleting, setDeleting] = useState(false)
    const [now] = useState(() => Date.now())

    const cats = useMemo(() => categoryCounts(items, categories), [items, categories])
    // A category that has emptied (its last item deleted) falls back to All.
    const activeCategory =
        category === 'all' || cats.some((c) => c.value === category) ? category : 'all'
    const newCount = useMemo(() => items.filter((i) => isNew(i, now)).length, [items, now])

    const shown = useMemo(() => {
        const base = order ? order(items) : items
        const filtered = filterLibrary(base, {
            query: search,
            text: searchText ?? ((i) => i.name),
            category: activeCategory,
            categories,
            newOnly,
            now,
        })
        if (dateOf) {
            // A log keeps its own order (newest first) and narrows by date instead.
            const from = rangeStart(range, today)
            return from ? filtered.filter((i) => dateOf(i) >= from) : filtered
        }
        return sortItems(filtered, sort, extraSorts)
    }, [
        items,
        order,
        search,
        searchText,
        activeCategory,
        categories,
        newOnly,
        now,
        sort,
        extraSorts,
        dateOf,
        range,
        today,
    ])

    const paged = pageOf(shown, page, pageSize)
    const tickable = useMemo(() => shown.filter((i) => !canTick || canTick(i)), [shown, canTick])
    const pageIds = paged.items.filter((i) => !canTick || canTick(i)).map((i) => i._id)
    const visible = useMemo(() => new Set(tickable.map((i) => i._id)), [tickable])

    // Hidden items come unticked, so a delete only ever takes what's listed.
    useEffect(() => {
        setSelected((s) => keepVisible(s, visible))
    }, [visible])

    const ticked = shown.filter((i) => selected.has(i._id))
    const pageAll = pageIds.length > 0 && pageIds.every((x) => selected.has(x))
    const pageSome = !pageAll && pageIds.some((x) => selected.has(x))

    const reset =
        <V,>(set: (v: V) => void) =>
        (v: V) => {
            set(v)
            setPage(1)
        }

    const clearTicks = () => {
        setSelected(new Set())
        setPicking(false)
    }
    const toggle = (item: T) => setSelected((s) => setTicked(s, [item._id], !s.has(item._id)))
    // On phones only; from `sm` up the boxes are always there.
    const ticksOut = picking || ticked.length > 0

    async function runDelete() {
        const ids = ticked.map((i) => i._id)
        if (!ids.length) return
        setDeleting(true)
        try {
            await onDelete(ids)
            clearTicks()
            toast.show(`Deleted ${countOf(ids.length, noun, many)}.`, 'success')
        } catch {
            toast.show(
                `Couldn’t delete those ${many}. Nothing was changed on this screen — try again.`
            )
        } finally {
            setDeleting(false)
        }
    }

    /** A tap on a row: opens it, or ticks it while picking on a phone. */
    const open = (item: T) => (picking && (!canTick || canTick(item)) ? toggle(item) : onOpen(item))

    const cols = `44px 5px minmax(0,2fr) ${columns.map((c) => c.width).join(' ')} 76px`
    const phoneCol = columns.find((c) => c.phone)

    if (loading && items.length === 0)
        return (
            <div className="grid place-items-center py-16">
                <Spinner />
            </div>
        )

    if (items.length === 0)
        return (
            <div className="bg-[#f4f4f4] px-5 py-8">
                <p className="font-medium">{empty.title}</p>
                {empty.body && <p className="mt-1 max-w-[60ch] text-neutral-600">{empty.body}</p>}
                {empty.actions && <div className="mt-4 flex flex-wrap gap-2">{empty.actions}</div>}
            </div>
        )

    return (
        <div className="flex flex-col gap-4">
            <LibraryToolbar
                search={search}
                onSearch={reset(setSearch)}
                placeholder={placeholder ?? `Search ${many}`}
                categories={cats}
                total={items.length}
                category={activeCategory}
                onCategory={reset(setCategory)}
                categoryLabel={categoryLabel}
                sorts={dateOf ? [...LOG_RANGES] : sorts}
                sort={dateOf ? range : sort}
                onSort={dateOf ? reset((v: string) => setRange(v as LogRange)) : reset(setSort)}
                newCount={dateOf ? 0 : newCount}
                newOnly={newOnly}
                onNewOnly={dateOf ? undefined : reset(setNewOnly)}
                action={action}
            />

            {/* Out from the moment Select is tapped, so the first tick doesn't move the rows. */}
            {ticksOut ? (
                <div
                    className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 bg-neutral-900 py-1 pl-4 pr-1 text-white"
                    role="region"
                    aria-label="Selection"
                >
                    <span className="font-medium tabular-nums">{ticked.length} selected</span>
                    {!pageAll && (
                        <button
                            type="button"
                            className={`${CAPS} h-9 text-[#d6d6d6] hover:text-white`}
                            onClick={() => setSelected((s) => setTicked(s, pageIds, true))}
                        >
                            Select page
                        </button>
                    )}
                    {ticked.length < tickable.length && tickable.length > pageIds.length && (
                        <button
                            type="button"
                            className={`${CAPS} h-9 text-[#d6d6d6] hover:text-white`}
                            onClick={() => setSelected(new Set(tickable.map((i) => i._id)))}
                        >
                            Select all {tickable.length}
                        </button>
                    )}
                    <button
                        type="button"
                        className={`${CAPS} h-9 text-[#d6d6d6] hover:text-white`}
                        onClick={clearTicks}
                    >
                        {picking ? 'Cancel' : 'Clear'}
                    </button>
                    <div className="ml-auto flex items-center gap-1">
                        {ticked.length > 0 &&
                            selectionActions?.(
                                ticked.map((i) => i._id),
                                clearTicks
                            )}
                        <button
                            type="button"
                            disabled={deleting || !ticked.length}
                            onClick={() => setConfirming(true)}
                            className={`inline-flex h-9 items-center gap-2 bg-white px-4 text-neutral-900 hover:bg-neutral-100 disabled:opacity-50 ${CAPS}`}
                        >
                            <i className="fa-solid fa-trash-can text-[11px]" aria-hidden="true" />
                            {deleting ? 'Deleting…' : `Delete ${ticked.length}`}
                        </button>
                    </div>
                </div>
            ) : (
                <div className="flex min-h-11 items-center justify-between gap-4 text-[13px] text-neutral-600">
                    <span>
                        <span className="font-medium tabular-nums text-neutral-900">
                            {shown.length.toLocaleString('en-GB')}
                        </span>{' '}
                        {shown.length === 1 ? noun : many}
                        {shown.length !== items.length &&
                            ` of ${items.length.toLocaleString('en-GB')}`}
                    </span>
                    {tickable.length > 0 && (
                        <button
                            type="button"
                            onClick={() => setPicking(true)}
                            className="-mr-2 h-11 px-2 text-[14px] text-neutral-900 sm:hidden"
                        >
                            Select
                        </button>
                    )}
                </div>
            )}

            {shown.length === 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-3 bg-[#f4f4f4] px-5 py-6 text-neutral-600">
                    <span>
                        {search.trim()
                            ? `No ${many} match “${search.trim()}”.`
                            : `No ${many} fit these filters.`}
                    </span>
                    <BarButton
                        onClick={() => {
                            setSearch('')
                            setCategory('all')
                            setNewOnly(false)
                            setRange('all')
                            setPage(1)
                        }}
                    >
                        Clear filters
                    </BarButton>
                </div>
            ) : (
                <div>
                    <div
                        style={{ '--lib-cols': cols } as CSSProperties}
                        className={`hidden items-center gap-x-4 pb-1 pr-3.5 text-[11px] text-neutral-600 sm:grid sm:[grid-template-columns:var(--lib-cols)] ${CAPS}`}
                    >
                        <TickCell
                            on={pageAll}
                            mixed={pageSome}
                            label={pageAll ? 'Untick this page' : 'Tick this page'}
                            onToggle={() => setSelected((s) => setTicked(s, pageIds, !pageAll))}
                        />
                        <span />
                        <span>{nameHead ?? noun.charAt(0).toUpperCase() + noun.slice(1)}</span>
                        {columns.map((c) => (
                            <span key={c.head} className={c.align === 'right' ? 'text-right' : ''}>
                                {c.head}
                            </span>
                        ))}
                        <span />
                    </div>
                    <ul className="flex flex-col gap-1">
                        {paged.items.map((item, n) => {
                            const on = selected.has(item._id)
                            const day = groupByDate && dateOf ? dateOf(item) : null
                            const heading = day && (n === 0 || dateOf!(paged.items[n - 1]) !== day)
                            return (
                                <Fragment key={item._id}>
                                    {heading && (
                                        <li
                                            className={`${n === 0 ? '' : 'mt-4'} pb-1 text-[11px] text-neutral-600 sm:pl-[64px] ${ticksOut ? 'pl-[60px]' : ''} ${CAPS}`}
                                        >
                                            {formatLogDate(day, today)}
                                        </li>
                                    )}
                                    <li
                                        style={{ '--lib-cols': cols } as CSSProperties}
                                        onClick={() => open(item)}
                                        className={`grid min-h-[60px] cursor-pointer ${ticksOut ? 'grid-cols-[44px_5px_minmax(0,1fr)_auto]' : 'grid-cols-[5px_minmax(0,1fr)_auto]'} items-center gap-x-3 pr-3.5 transition-colors sm:min-h-16 sm:gap-x-4 sm:[grid-template-columns:var(--lib-cols)] ${
                                            on
                                                ? 'bg-white shadow-[inset_0_0_0_2px_#111111]'
                                                : 'bg-[#f4f4f4] hover:bg-[#ededed]'
                                        }`}
                                    >
                                        {canTick && !canTick(item) ? (
                                            <span
                                                title={cantTick}
                                                className={`${ticksOut ? 'grid' : 'hidden sm:grid'} h-11 w-11 place-items-center text-neutral-500`}
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                <i
                                                    className="fa-solid fa-lock text-[12px]"
                                                    aria-hidden="true"
                                                />
                                                <span className="sr-only">{cantTick}</span>
                                            </span>
                                        ) : (
                                            <TickCell
                                                on={on}
                                                label={`${on ? 'Untick' : 'Tick'} ${item.name}`}
                                                onToggle={() => toggle(item)}
                                                className={ticksOut ? 'grid' : 'hidden sm:grid'}
                                            />
                                        )}
                                        <span
                                            className="self-stretch"
                                            style={{ background: color(item) }}
                                            aria-hidden="true"
                                        />
                                        <button
                                            type="button"
                                            className="min-w-0 py-2 text-left"
                                            onClick={(e) => (e.stopPropagation(), open(item))}
                                        >
                                            <span className="flex min-w-0 items-center gap-2">
                                                {/* Phones: up to three lines, so names that differ at the end stay tellable apart. */}
                                                <span className="line-clamp-3 font-medium leading-snug sm:line-clamp-1">
                                                    {item.name}
                                                </span>
                                                {tag?.(item)}
                                            </span>
                                            {meta && (
                                                <span className="block truncate text-[12px] text-neutral-600 sm:text-[13px]">
                                                    {meta(item)}
                                                </span>
                                            )}
                                        </button>
                                        {columns.map((c) => (
                                            <span
                                                key={c.head}
                                                className={`hidden min-w-0 truncate sm:block ${c.align === 'right' ? 'text-right tabular-nums' : ''}`}
                                            >
                                                {c.render(item)}
                                            </span>
                                        ))}
                                        <span className={`text-right text-[11px] ${CAPS}`}>
                                            <span className="hidden sm:inline">{openLabel} ›</span>
                                            <span className="text-[14px] normal-case tracking-normal sm:hidden">
                                                {phoneCol ? <>{phoneCol.render(item)} </> : null}›
                                            </span>
                                        </span>
                                    </li>
                                </Fragment>
                            )
                        })}
                    </ul>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                        <span className="text-[13px] tabular-nums text-neutral-600">
                            {paged.from}–{paged.to} of {shown.length.toLocaleString('en-GB')}
                        </span>
                        <Pagination
                            page={paged.page}
                            pageCount={paged.pageCount}
                            onChange={setPage}
                        />
                    </div>
                </div>
            )}

            <ConfirmModal
                open={confirming}
                title={`Delete ${countOf(ticked.length, noun, many)}?`}
                message={
                    <>
                        <ul className="max-h-48 overflow-y-auto text-sm text-neutral-800">
                            {ticked.slice(0, 8).map((i) => (
                                <li
                                    key={i._id}
                                    className="truncate border-b border-[#ededed] py-1.5 last:border-0"
                                >
                                    {i.name}
                                </li>
                            ))}
                            {ticked.length > 8 && (
                                <li className="py-1.5 text-neutral-600">
                                    and {countOf(ticked.length - 8, 'more', 'more')}
                                </li>
                            )}
                        </ul>
                        <p className="mt-3 text-sm text-neutral-600">
                            {deleteNote ?? 'This can’t be undone.'}
                        </p>
                    </>
                }
                confirmLabel={`Delete ${ticked.length}`}
                danger
                onConfirm={() => void runDelete()}
                onClose={() => setConfirming(false)}
            />
        </div>
    )
}

/** The row's tick box: a 44px target around a 20px square, ticked black. */
function TickCell({
    on,
    mixed = false,
    label,
    onToggle,
    className = 'grid',
}: {
    on: boolean
    mixed?: boolean
    label: string
    onToggle: () => void
    /** Its display, for when it's hidden on phones. */
    className?: string
}) {
    return (
        <button
            type="button"
            role="checkbox"
            aria-checked={mixed ? 'mixed' : on}
            aria-label={label}
            onClick={(e) => {
                e.stopPropagation()
                onToggle()
            }}
            className={`${className} h-11 w-11 place-items-center self-center`}
        >
            {on ? (
                <DoneTick label="" size={20} />
            ) : mixed ? (
                <span
                    className="grid h-5 w-5 place-items-center bg-white shadow-[inset_0_0_0_1px_#111111]"
                    aria-hidden="true"
                >
                    <span className="h-0.5 w-2.5 bg-neutral-900" />
                </span>
            ) : (
                <span
                    className="block h-5 w-5 bg-white shadow-[inset_0_0_0_1px_#9e9e9e]"
                    aria-hidden="true"
                />
            )}
        </button>
    )
}
