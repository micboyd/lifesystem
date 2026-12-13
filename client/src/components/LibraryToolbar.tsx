import type { ReactNode } from 'react'
import Select from './Select'
import { Segmented, CAPS } from './Blok'

/**
 * The controls over every library (components/Library.tsx): the category
 * filter on the left, search and sort on the right, and a "New this week" chip
 * under them when anything was added this week.
 */
export default function LibraryToolbar({
    search,
    onSearch,
    placeholder,
    categories,
    total,
    category,
    onCategory,
    categoryLabel = 'Category',
    sorts,
    sort,
    onSort,
    newCount = 0,
    newOnly = false,
    onNewOnly,
    action,
}: {
    search: string
    onSearch: (value: string) => void
    placeholder: string
    /** Options after "All", each with its count. Hidden when there are fewer than two. */
    categories: { value: string; label: string; count: number }[]
    /** Everything in the library, for the All option. */
    total: number
    category: string
    onCategory: (value: string) => void
    categoryLabel?: string
    sorts: { value: string; label: string }[]
    sort: string
    onSort: (value: string) => void
    newCount?: number
    newOnly?: boolean
    onNewOnly?: (next: boolean) => void
    /** A button at the end of the search row, e.g. "Log workout". */
    action?: ReactNode
}) {
    return (
        <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
                {categories.length > 1 ? (
                    <Segmented
                        label={categoryLabel}
                        value={category}
                        onChange={onCategory}
                        options={[
                            { value: 'all', label: <CatLabel label="All" count={total} /> },
                            ...categories.map((c) => ({
                                value: c.value,
                                label: <CatLabel label={c.label} count={c.count} />,
                            })),
                        ]}
                    />
                ) : (
                    <span className="hidden sm:block" />
                )}
                <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap">
                    <label className="relative min-w-0 flex-1 sm:w-[240px] sm:flex-none">
                        <span className="sr-only">{placeholder}</span>
                        <i
                            className="fa-solid fa-magnifying-glass pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[12px] text-neutral-500"
                            aria-hidden="true"
                        />
                        <input
                            type="search"
                            placeholder={placeholder}
                            value={search}
                            onChange={(e) => onSearch(e.target.value)}
                            className="h-11 w-full border border-[#9e9e9e] bg-white pl-9 pr-3 outline-none focus:border-neutral-900 lg:h-10"
                        />
                    </label>
                    <Select
                        value={sort}
                        onChange={onSort}
                        options={sorts}
                        className="w-full min-[480px]:w-44"
                    />
                    {action}
                </div>
            </div>
            {onNewOnly && (newCount > 0 || newOnly) && (
                <div>
                    <button
                        type="button"
                        aria-pressed={newOnly}
                        onClick={() => onNewOnly(!newOnly)}
                        className={`inline-flex h-9 items-center gap-2 px-3 ${CAPS} ${
                            newOnly
                                ? 'bg-neutral-900 text-white'
                                : 'bg-[#f4f4f4] text-neutral-900 hover:bg-[#ebebeb]'
                        }`}
                    >
                        New this week
                        <span
                            className={`tabular-nums ${newOnly ? 'text-white/70' : 'text-neutral-500'}`}
                        >
                            {newCount}
                        </span>
                    </button>
                </div>
            )}
        </div>
    )
}

function CatLabel({ label, count }: { label: ReactNode; count: number }) {
    return (
        <>
            {label} <span className="tabular-nums text-neutral-500">{count}</span>
        </>
    )
}
