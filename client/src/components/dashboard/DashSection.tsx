import { createContext, useContext, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

/**
 * Each area of life keeps one colour across the dashboard, shown as a small
 * tinted tile beside its heading and on its figure in the band above. Enough
 * colour to tell areas apart at a glance, never enough to compete with content.
 */
export const AREA_TONES = {
    coral: { tile: 'bg-coral-50 text-coral-600', bar: 'bg-coral-500' },
    navy: { tile: 'bg-brand-50 text-brand-500', bar: 'bg-brand-500' },
    green: { tile: 'bg-success-bg text-success', bar: 'bg-success' },
    amber: { tile: 'bg-warning-bg text-amber-600', bar: 'bg-marigold' },
    sky: { tile: 'bg-sky-50 text-sky-600', bar: 'bg-sky-500' },
    violet: { tile: 'bg-violet-50 text-violet-600', bar: 'bg-violet-500' },
    orange: { tile: 'bg-orange-50 text-orange-600', bar: 'bg-orange-500' },
    teal: { tile: 'bg-teal-50 text-teal-600', bar: 'bg-teal-500' },
} as const

export type AreaTone = keyof typeof AREA_TONES

/**
 * The type, rule and spacing conventions every dashboard section uses, so a row
 * in Meals reads exactly like a row in Schedule or Countdowns.
 *
 * - Section heading: 20px semibold (DashSection). Meta under it: 13px muted.
 * - Lists: hairline above, between and below; each row 14px tall padding.
 * - Row: 13px muted label column, 15px ink text, 13px muted value on the right.
 * - Sub-heading inside a section (a group or a macro name): 13px secondary.
 * - Blocks inside a section sit 24px apart.
 * - Bars: 4px track in stone-200.
 * - Figures: `.nums` — aligned digits in the body font, so the page reads in one face.
 */
export const DASH = {
    list: 'divide-y divide-[#ededed] border-y border-hairline',
    row: 'flex min-h-[52px] items-center gap-3 py-3.5',
    /** A row whose text can wrap onto several lines: icon pinned to the first line. */
    rowWrap: 'flex items-start gap-3 py-3.5',
    rowLabel: 'w-24 shrink-0 text-[13px] text-neutral-500',
    rowText: 'min-w-0 flex-1 truncate text-[15px] text-neutral-900',
    rowValue: 'shrink-0 text-[13px] nums text-neutral-500',
    rowFigure: 'shrink-0 text-[15px] font-medium nums text-neutral-900',
    rowIcon: 'w-4 shrink-0 text-center text-sm text-neutral-500',
    subhead: 'text-[13px] text-neutral-600',
    note: 'text-[13px] text-neutral-500',
    empty: 'border-y border-hairline py-5 text-[15px] text-neutral-500',
    emptyLink: 'font-medium text-neutral-900 underline underline-offset-4',
    block: 'mt-6',
    stack: 'flex flex-col gap-6',
    figure: 'text-[40px] font-medium leading-none tracking-[-0.04em] nums text-neutral-950',
    figureSm: 'text-2xl font-medium tracking-[-0.03em] nums text-neutral-950',
    track: 'h-0.5 w-full overflow-hidden bg-hairline',
    dot: 'inline-block h-2 w-2 shrink-0 rounded-full',
} as const

/** The white card a section sits on when the page asks for cards (Home does). */
export const DASH_CARD = 'border-t border-hairline pt-6'

const DashCardContext = createContext(false)

/**
 * Wrap a page's sections in this to set each one on its own card. Pages that
 * don't (Timeline, Walking…) keep sections sitting straight on the canvas.
 */
export function DashCards({ children }: { children: ReactNode }) {
    return <DashCardContext.Provider value={true}>{children}</DashCardContext.Provider>
}

/** Whether sections here sit on cards. */
export function useDashCards() {
    return useContext(DashCardContext)
}

const DashCompactContext = createContext(false)

/** Wrap a side column's sections in this: smaller headings and tighter rows. */
export function DashCompact({ children }: { children: ReactNode }) {
    return <DashCompactContext.Provider value={true}>{children}</DashCompactContext.Provider>
}

/** The tinted icon tile used beside headings and figures. */
export function AreaIcon({ icon, tone, size = 'md' }: { icon: string; tone: AreaTone; size?: 'sm' | 'md' }) {
    const box = size === 'sm' ? 'h-7 w-7 rounded-lg text-xs' : 'h-8 w-8 rounded-[10px] text-sm'
    return (
        <span className={`grid shrink-0 place-items-center ${box} ${AREA_TONES[tone].tile}`} aria-hidden="true">
            <i className={icon} />
        </span>
    )
}

/**
 * A dashboard section without a box: a heading, an optional quiet link to the
 * full page, and the content sitting straight on the canvas. Space and a
 * hairline do the separating that cards used to.
 */
export default function DashSection({
    title,
    meta,
    icon,
    tone = 'navy',
    to,
    action,
    children,
    className = '',
}: {
    title: ReactNode
    /** Font Awesome class for the tinted tile beside the heading. */
    icon?: string
    tone?: AreaTone
    /** One quiet line under the heading, e.g. a place or a count. */
    meta?: ReactNode
    to?: string
    action?: string
    children: ReactNode
    className?: string
}) {
    const card = useDashCards()
    const compact = useContext(DashCompactContext)
    // Open and editorial: the heading carries the section on its own, no icon
    // tile beside it (`icon` and `tone` stay in the API for pages that pass them).
    void icon
    void tone
    return (
        <section
            className={`min-w-0 ${card ? DASH_CARD : ''} ${compact ? '[&>:last-child]:border-b-0' : ''} ${className}`}
        >
            <div className={`flex items-baseline justify-between gap-4 ${compact ? 'mb-3' : 'mb-4'}`}>
                <div className="min-w-0">
                    <h2
                        className={
                            compact
                                ? 'text-sm font-semibold text-neutral-900'
                                : 'text-lg font-medium tracking-[-0.02em] text-neutral-900'
                        }
                    >
                        {title}
                    </h2>
                    {meta && <p className={`truncate text-neutral-500 ${compact ? 'text-[12px]' : 'mt-1 text-[13px]'}`}>{meta}</p>}
                </div>
                {to && action && (
                    <Link
                        to={to}
                        className="group inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-neutral-500 transition-colors hover:text-neutral-900"
                    >
                        {action}
                        <i
                            className="fa-solid fa-arrow-right text-[10px] transition-transform duration-150 group-hover:translate-x-0.5"
                            aria-hidden="true"
                        />
                    </Link>
                )}
            </div>
            {children}
        </section>
    )
}

/** Each area's hue as plain text, for tags and labels that sit on the page. */
export const AREA_TEXT: Record<AreaTone, string> = {
    coral: 'text-coral-600',
    navy: 'text-brand-500',
    green: 'text-success',
    amber: 'text-amber-700',
    sky: 'text-sky-600',
    violet: 'text-violet-600',
    orange: 'text-orange-600',
    teal: 'text-teal-600',
}

/**
 * One headline figure as a tile: an icon and label, the number large with its
 * goal beside it, a bar filled to the share done, and a plain line saying what
 * the number means ("200 g to go"). Tinted so the four read as four things.
 */
export function GlanceMetric({
    label,
    value,
    goal,
    share,
    bar = 'bg-neutral-900',
    icon,
    iconTone = 'text-neutral-500',
    note,
    noteTone = 'text-neutral-600',
    to,
}: {
    label: string
    value: string
    goal?: string
    /** 0–1, how far along. */
    share: number
    /** The fill's colour class. */
    bar?: string
    /** Font Awesome class shown beside the label. */
    icon?: string
    /** Text colour class for the icon. */
    iconTone?: string
    /** What the figure means, in words: "3 left", "Target hit". */
    note?: string
    noteTone?: string
    to?: string
}) {
    const body = (
        <>
            <span className="flex items-center gap-2 text-[13px] font-medium text-neutral-700">
                {icon && <i className={`${icon} w-4 text-center text-[13px] ${iconTone}`} aria-hidden="true" />}
                {label}
                {to && (
                    <i
                        className="fa-solid fa-arrow-right ml-auto text-[10px] text-neutral-400 transition-transform group-hover:translate-x-0.5 group-hover:text-neutral-700"
                        aria-hidden="true"
                    />
                )}
            </span>
            <span className="mt-3 block truncate text-[26px] leading-none tracking-[-0.045em] tabular-nums text-neutral-950 sm:text-[34px]">
                {value}
                {goal && <span className="text-[12px] tracking-normal text-neutral-500 sm:text-[14px]"> / {goal}</span>}
            </span>
            <span className="mt-3.5 block h-1.5 overflow-hidden rounded-full bg-neutral-200/70">
                <span
                    className={`block h-full rounded-full ${bar} transition-[width] duration-500`}
                    style={{ width: `${Math.min(100, Math.max(0, share * 100))}%` }}
                />
            </span>
            {note && <span className={`mt-2.5 block truncate text-[13px] ${noteTone}`}>{note}</span>}
        </>
    )
    const tile = 'group block min-w-0 rounded-2xl border border-hairline bg-white p-4 sm:p-5'
    return to ? (
        <Link to={to} className={`${tile} transition-colors hover:border-neutral-300`}>
            {body}
        </Link>
    ) : (
        <div className={tile}>{body}</div>
    )
}

/** The quiet loading line a section shows while it fetches. */
export function SectionLoading({ rows = 3 }: { rows?: number }) {
    return (
        <div className="flex flex-col gap-3" aria-label="Loading">
            {Array.from({ length: rows }, (_, i) => (
                <span key={i} className="h-5 animate-pulse rounded-md bg-neutral-200/60" style={{ width: `${90 - i * 18}%` }} />
            ))}
        </div>
    )
}
