import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { revealActive } from './Tabs'

/**
 * AdminLife 3 building blocks, straight from the design system boards: the
 * module bar under the top bar, page heads, small capital labels, the figure
 * strip and the 4px bars. Square corners, ruled lines, black does the work.
 */

export const CAPS = 'text-[11px] font-medium uppercase tracking-[0.12em]'

/** One height for every control: buttons, fields, selects, pickers, icon buttons. */
export const CONTROL_H = 'h-11 lg:h-10'
export const CONTROL_SQ = 'h-11 w-11 lg:h-10 lg:w-10'

/** The module's own bar: its name, underlined tabs, and up to two actions. */
export function ModuleBar({
    title,
    tabs,
    actions,
}: {
    title: string
    tabs?: { label: string; to?: string; onClick?: () => void; active: boolean }[]
    actions?: ReactNode
}) {
    const navRef = useRef<HTMLElement>(null)
    const active = tabs?.find((t) => t.active)?.label
    useEffect(() => {
        revealActive(navRef.current, navRef.current?.querySelector<HTMLElement>('[aria-current="page"]') ?? null)
    }, [active])
    return (
        <div className="flex min-h-16 flex-wrap items-center gap-x-8 gap-y-3 border-b border-hairline px-5 sm:px-10">
            <span className="text-[17px] font-medium">{title}</span>
            {tabs && tabs.length > 0 && (
                <nav ref={navRef} aria-label={title} className="-mb-px flex gap-7 self-stretch overflow-x-auto scrollbar-none">
                    {tabs.map((t) => {
                        const cls = `flex shrink-0 items-center whitespace-nowrap ${
                            t.active ? 'text-neutral-900 shadow-[inset_0_-2px_0_#111111]' : 'text-neutral-600 hover:text-neutral-900'
                        }`
                        return t.to ? (
                            <Link key={t.label} to={t.to} aria-current={t.active ? 'page' : undefined} className={cls}>
                                {t.label}
                            </Link>
                        ) : (
                            <button key={t.label} type="button" onClick={t.onClick} aria-current={t.active ? 'page' : undefined} className={cls}>
                                {t.label}
                            </button>
                        )
                    })}
                </nav>
            )}
            {actions && <div className="ml-auto flex min-w-0 max-w-full flex-wrap gap-2 py-3">{actions}</div>}
        </div>
    )
}

/** A black or outline button in the bars: small capitals, optional arrow. */
export function BarButton({
    children,
    onClick,
    to,
    solid = false,
    line = false,
    arrow = false,
    className = '',
    type = 'button',
    disabled,
}: {
    children: ReactNode
    onClick?: () => void
    to?: string
    solid?: boolean
    /** An outline instead of the soft grey fill. */
    line?: boolean
    arrow?: boolean
    className?: string
    type?: 'button' | 'submit'
    disabled?: boolean
}) {
    const cls = `inline-flex h-11 items-center justify-center gap-2.5 lg:h-10 whitespace-nowrap px-[18px] ${CAPS} ${
        solid
            ? 'bg-neutral-900 text-white hover:bg-black'
            : line
              ? 'text-neutral-900 shadow-[inset_0_0_0_1px_#111111] hover:bg-neutral-100'
              : 'bg-[#f4f4f4] text-neutral-900 hover:bg-[#ebebeb]'
    } disabled:cursor-not-allowed disabled:opacity-40 ${className}`
    const inner = (
        <>
            {children}
            {arrow && <i className="fa-solid fa-arrow-right text-[11px]" aria-hidden="true" />}
        </>
    )
    return to ? (
        <Link to={to} className={cls}>
            {inner}
        </Link>
    ) : (
        <button type={type} onClick={onClick} className={cls} disabled={disabled}>
            {inner}
        </button>
    )
}

/**
 * The one square icon button: soft grey fill, no border, the same height as a
 * BarButton. `sm` (40px on phones, 32px above) is for inside popovers. Exported as a
 * class string too, for triggers that have to be a raw element.
 */
export const ICON_BUTTON =
    'grid shrink-0 place-items-center bg-[#f4f4f4] text-neutral-900 transition-colors hover:bg-[#ebebeb] active:bg-[#e2e2e2] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-[#f4f4f4]'
export const ICON_BUTTON_SIZE = { md: CONTROL_SQ, sm: 'h-10 w-10 sm:h-8 sm:w-8' } as const

export function IconButton({
    icon,
    label,
    onClick,
    size = 'md',
    disabled,
    className = '',
}: {
    /** Font Awesome class string, e.g. "fa-solid fa-download". */
    icon: string
    label: string
    onClick?: () => void
    size?: 'md' | 'sm'
    disabled?: boolean
    className?: string
}) {
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            onClick={onClick}
            disabled={disabled}
            className={`${ICON_BUTTON} ${ICON_BUTTON_SIZE[size]} ${className}`}
        >
            <i className={`${icon} text-[12px]`} aria-hidden="true" />
        </button>
    )
}

/** Square previous / next arrows: the only prev/next control in the app. */
export function ArrowButton({
    dir,
    label,
    onClick,
    disabled,
    size = 'md',
}: {
    dir: 'prev' | 'next'
    label: string
    onClick: () => void
    disabled?: boolean
    size?: 'md' | 'sm'
}) {
    return (
        <IconButton
            icon={`fa-solid ${dir === 'prev' ? 'fa-chevron-left' : 'fa-chevron-right'}`}
            label={label}
            onClick={onClick}
            disabled={disabled}
            size={size}
        />
    )
}

/** "← Back to …" above a page or panel title. */
export function BackLink({
    children,
    to,
    onClick,
    className = '',
}: {
    children: ReactNode
    to?: string
    onClick?: () => void
    className?: string
}) {
    const cls = `inline-flex items-center gap-2 self-start text-[13px] font-medium text-neutral-600 transition-colors hover:text-neutral-900 ${className}`
    const inner = (
        <>
            <i className="fa-solid fa-arrow-left text-[11px]" aria-hidden="true" />
            {children}
        </>
    )
    return to ? (
        <Link to={to} className={cls}>
            {inner}
        </Link>
    ) : (
        <button type="button" onClick={onClick} className={cls}>
            {inner}
        </button>
    )
}


export function Eyebrow({ children, className = '' }: { children: ReactNode; className?: string }) {
    return <p className={`${CAPS} text-neutral-600 ${className}`}>{children}</p>
}

/** The page title: 64px (48px on planners), regular weight, tight. */
export function PageTitle({ children, size = 'lg' }: { children: ReactNode; size?: 'lg' | 'md' }) {
    return (
        <h1
            className={`font-normal leading-[1.05] tracking-[-0.035em] ${
                size === 'lg' ? 'text-[30px] sm:text-[56px]' : 'text-[30px] sm:text-[48px]'
            }`}
        >
            {children}
        </h1>
    )
}

export function Lead({ children }: { children: ReactNode }) {
    return <p className="mt-5 max-w-[640px] text-[17px] leading-normal text-neutral-700 sm:text-[19px]">{children}</p>
}

export function SectionTitle({ children, id, size = 'lg' }: { children: ReactNode; id?: string; size?: 'lg' | 'md' }) {
    return (
        <h2
            id={id}
            className={`font-normal ${size === 'lg' ? 'text-[24px] leading-[1.1] tracking-[-0.025em] sm:text-[30px]' : 'text-[26px] leading-[1.15] tracking-[-0.02em]'}`}
        >
            {children}
        </h2>
    )
}

/** A 4px bar on a pale track. */
export function Bar({ pct, color, track = 'bg-[#ededed]', className = '' }: { pct: number; color: string; track?: string; className?: string }) {
    return (
        <span className={`block h-1 ${track} ${className}`}>
            <span className="block h-1" style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: color }} />
        </span>
    )
}

export interface Figure {
    label: string
    value: ReactNode
    unit?: ReactNode
    note?: ReactNode
    /** 0–100, with its colour: draws a bar under the value. */
    pct?: number
    color?: string
}

/** Headline figures on white: grey label, big value, an optional thin bar. No rules. */
export function FigureStrip({ figures, size = 32, cols = 4 }: { figures: Figure[]; size?: 32 | 36; cols?: 2 | 3 | 4 }) {
    // Three across leaves ~98px a figure on a phone: too narrow for "£3,965.96".
    const grid = cols === 2 ? 'grid-cols-2' : cols === 3 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2 md:grid-cols-4'
    return (
        <dl className={`grid ${grid} gap-x-5 gap-y-6 sm:gap-x-8 sm:gap-y-7`}>
            {figures.map((f) => (
                <div key={f.label} className="min-w-0">
                    <dt className="text-[12px] text-neutral-600 sm:text-[13px]">{f.label}</dt>
                    <dd
                        className={`mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-1 leading-none tracking-[-0.03em] sm:mt-2 ${size === 36 ? 'text-[26px] sm:text-[36px]' : 'text-[24px] sm:text-[32px]'}`}
                    >
                        {f.value}
                        {f.unit && <span className="whitespace-nowrap text-[12px] tracking-normal text-neutral-600 sm:text-[13px]">{f.unit}</span>}
                    </dd>
                    {f.pct !== undefined && f.color && <Bar pct={f.pct} color={f.color} className="mt-3 sm:mt-3.5" />}
                    {f.note && <dd className="mt-1.5 text-[12px] text-neutral-600 sm:mt-2 sm:text-[13px]">{f.note}</dd>}
                </div>
            ))}
        </dl>
    )
}

/** A done mark: a filled black square with a white tick. */
export function DoneTick({ label = 'Done', size = 14 }: { label?: string; size?: number }) {
    return (
        <svg role="img" aria-label={label} width={size} height={size} viewBox="0 0 16 16" className="shrink-0">
            <rect width="16" height="16" fill="#111111" />
            <path d="m4 8.3 2.6 2.6L12 5.6" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    )
}

/** The grey panel's heading: small caps eyebrow and a 26px title. */
export function PanelHead({ eyebrow, title, children }: { eyebrow: string; title: ReactNode; children?: ReactNode }) {
    return (
        <div>
            <Eyebrow>{eyebrow}</Eyebrow>
            <h2 className="mt-3 text-[26px] font-normal leading-[1.15] tracking-[-0.02em]">{title}</h2>
            {children}
        </div>
    )
}

// ─── AdminLife 3.0 ───────────────────────────────────────────────────────────

/** The page head: small caps eyebrow, a 56px title (30px on phones) and its actions. */
export function PageHero({
    eyebrow,
    title,
    meta,
    actions,
    phone = false,
    className = '',
}: {
    eyebrow?: ReactNode
    title: ReactNode
    /** A short line beside the title on phones, e.g. "0 of 9 done". */
    meta?: ReactNode
    actions?: ReactNode
    /** Keep the actions on phones too (in a row under the title). */
    phone?: boolean
    className?: string
}) {
    return (
        <div className={`flex flex-wrap items-end justify-between gap-x-6 gap-y-4 ${className}`}>
            <div className="min-w-0 flex-1">
                {eyebrow && <Eyebrow className="hidden sm:block sm:mb-3.5">{eyebrow}</Eyebrow>}
                <div className="flex items-baseline justify-between gap-3">
                    <h1 className="text-[30px] font-normal leading-[1.05] tracking-[-0.035em] sm:text-[56px]">{title}</h1>
                    {meta && <span className="shrink-0 text-[13px] text-neutral-600 sm:hidden">{meta}</span>}
                </div>
            </div>
            {actions && <div className={`${phone ? 'flex w-full sm:w-auto' : 'hidden sm:flex'} flex-wrap gap-2`}>{actions}</div>}
        </div>
    )
}

/** The one black block on a screen: what's next, with its action. */
export function NextBlock({
    label,
    meta,
    title,
    body,
    actions,
    className = '',
}: {
    label: ReactNode
    meta?: ReactNode
    title: ReactNode
    body?: ReactNode
    actions?: ReactNode
    className?: string
}) {
    return (
        <section className={`flex flex-col gap-4 bg-neutral-900 p-5 text-white sm:gap-[18px] sm:p-7 ${className}`}>
            <p className={`${CAPS} flex justify-between gap-4 text-[10px] text-[#bdbdbd] sm:justify-start sm:text-[11px]`}>
                <span className="text-white">{label}</span>
                {meta && <span>{meta}</span>}
            </p>
            <div className="-mt-1 sm:mt-0">
                {/* line-clamp clips overflow, so pad the bottom (and pull it back) to keep descenders like "g" visible. */}
                <p className="-mb-[0.15em] line-clamp-2 pb-[0.15em] text-[28px] leading-[1.1] tracking-[-0.03em] sm:text-[36px] sm:leading-[1.05]">{title}</p>
                {body && <p className="mt-1.5 text-[14px] text-[#bdbdbd] sm:mt-2 sm:text-[15px]">{body}</p>}
            </div>
            {actions && <div className="grid grid-cols-[2fr_minmax(min-content,1fr)] gap-2 sm:flex">{actions}</div>}
        </section>
    )
}

/** Buttons for inside the black block. */
export function NextAction({ children, onClick, to, primary = false }: { children: ReactNode; onClick?: () => void; to?: string; primary?: boolean }) {
    const cls = `inline-flex h-[52px] items-center justify-center gap-2.5 whitespace-nowrap px-4 ${CAPS} sm:h-12 sm:px-[22px] ${
        primary ? 'bg-white text-neutral-900 hover:bg-neutral-100' : 'text-white shadow-[inset_0_0_0_1px_#ffffff] hover:bg-white/10'
    }`
    return to ? (
        <Link to={to} className={cls}>
            {children}
        </Link>
    ) : (
        <button type="button" onClick={onClick} className={cls}>
            {children}
        </button>
    )
}

/** A grey row with an area-coloured bar down its left edge. */
export function AreaRow({
    color,
    children,
    onClick,
    to,
    muted = false,
    selected = false,
    className = '',
    cols = 'grid-cols-[5px_minmax(0,1fr)_auto]',
}: {
    color: string
    children: ReactNode
    onClick?: () => void
    to?: string
    muted?: boolean
    selected?: boolean
    className?: string
    cols?: string
}) {
    const cls = `grid ${cols} min-h-[60px] items-center gap-3 pr-3.5 text-left transition-colors ${
        selected ? 'bg-white shadow-[inset_0_0_0_2px_#111111]' : 'bg-[#f4f4f4] hover:bg-[#ededed]'
    } ${muted ? 'text-neutral-600' : ''} ${className}`
    const inner = (
        <>
            <span className="self-stretch" style={{ background: color }} aria-hidden="true" />
            {children}
        </>
    )
    if (to)
        return (
            <Link to={to} className={cls}>
                {inner}
            </Link>
        )
    if (onClick)
        return (
            <button type="button" onClick={onClick} className={`w-full ${cls}`}>
                {inner}
            </button>
        )
    return <div className={cls}>{inner}</div>
}

/** Two lines inside a row: a name and a grey meta line. */
export function RowText({
    title,
    meta,
    strike = false,
    oneLine = false,
}: {
    title: ReactNode
    meta?: ReactNode
    strike?: boolean
    /** Keep the name to one line on phones too, ending in "…". */
    oneLine?: boolean
}) {
    return (
        <span className="min-w-0">
            {/* Phones get two lines by default: titles like "Treadmill | Easy Run | 30 min" differ at the end. */}
            <span className={`${oneLine ? 'line-clamp-1' : 'line-clamp-2 sm:line-clamp-1'} font-medium leading-snug ${strike ? 'line-through' : ''}`}>{title}</span>
            {meta && <span className="block truncate text-[12px] text-neutral-600 sm:text-[13px]">{meta}</span>}
        </span>
    )
}

/** In-page filters: a grey track with the current option on white. */
export function Segmented<T extends string>({
    options,
    value,
    onChange,
    label,
    className = '',
}: {
    options: { value: T; label: ReactNode }[]
    value: T
    onChange: (v: T) => void
    label: string
    className?: string
}) {
    return (
        <div role="group" aria-label={label} className={`inline-flex max-w-full overflow-x-auto bg-[#f4f4f4] p-[3px] scrollbar-none ${className}`}>
            {options.map((o) => (
                <button
                    key={o.value}
                    type="button"
                    aria-pressed={o.value === value}
                    onClick={() => onChange(o.value)}
                    className={`h-[38px] shrink-0 whitespace-nowrap px-3.5 ${o.value === value ? 'bg-white font-medium text-neutral-900' : 'text-neutral-600 hover:text-neutral-900'}`}
                >
                    {o.label}
                </button>
            ))}
        </div>
    )
}

/** Text tabs, the current one bold and underlined. Scrolls sideways when it runs out of room. */
export function TextTabs<T extends string>({
    options,
    value,
    onChange,
    label,
    size = 16,
}: {
    options: { value: T; label: ReactNode }[]
    value: T
    onChange: (v: T) => void
    label: string
    size?: 15 | 16
}) {
    const ref = useRef<HTMLDivElement>(null)
    useEffect(() => {
        revealActive(ref.current, ref.current?.querySelector<HTMLElement>('[aria-current="page"]') ?? null)
    }, [value])
    return (
        <div ref={ref} role="tablist" aria-label={label} className="flex gap-5 overflow-x-auto scrollbar-none sm:gap-6">
            {options.map((o) => (
                <button
                    key={o.value}
                    type="button"
                    role="tab"
                    aria-selected={o.value === value}
                    aria-current={o.value === value ? 'page' : undefined}
                    onClick={() => onChange(o.value)}
                    className={`h-11 shrink-0 whitespace-nowrap ${size === 16 ? 'text-[16px]' : 'text-[15px]'} ${
                        o.value === value ? 'font-semibold text-neutral-900 shadow-[inset_0_-2px_0_#111111]' : 'text-[#666666] hover:text-neutral-900'
                    }`}
                >
                    {o.label}
                </button>
            ))}
        </div>
    )
}

/** A thin bar split into coloured parts: a day's load, a meal split, a phase. */
export function LoadBar({
    parts,
    track = '#e2e2e2',
    height = 6,
    gap = 2,
    label,
}: {
    parts: { pct: number; color: string }[]
    track?: string
    height?: number
    gap?: number
    label?: string
}) {
    return (
        <span role={label ? 'img' : undefined} aria-label={label} className="flex overflow-hidden" style={{ height, gap, background: track }}>
            {parts.map((p, i) => (
                <span key={i} className="shrink-0" style={{ width: `${Math.max(0, Math.min(100, p.pct))}%`, background: p.color }} />
            ))}
        </span>
    )
}

/** A phone's fixed bottom bar for the screen's main actions, clear of the home indicator. */
export function BottomBar({ children, className = '' }: { children: ReactNode; className?: string }) {
    return (
        <>
            <div aria-hidden="true" className="h-24 sm:hidden" />
            <div
                className={`fixed inset-x-0 bottom-0 z-30 flex gap-2 bg-white px-5 pb-[max(env(safe-area-inset-bottom),20px)] pt-3 shadow-[0_-1px_0_#ededed] sm:hidden ${className}`}
            >
                {children}
            </div>
        </>
    )
}

/** A 52px button for the phone bottom bar. */
export function BarAction({
    children,
    onClick,
    to,
    primary = false,
    grow = 1,
    disabled,
}: {
    children: ReactNode
    onClick?: () => void
    to?: string
    primary?: boolean
    grow?: number
    disabled?: boolean
}) {
    const cls = `flex h-[52px] min-w-0 items-center justify-center px-3 ${CAPS} ${
        primary ? 'bg-neutral-900 text-white' : 'bg-[#f4f4f4] text-neutral-900'
    } disabled:opacity-40`
    return to ? (
        <Link to={to} className={cls} style={{ flex: grow }}>
            {children}
        </Link>
    ) : (
        <button type="button" onClick={onClick} className={cls} style={{ flex: grow }} disabled={disabled}>
            {children}
        </button>
    )
}

/** A small tag: Clash, Done, Skipped, Over, On track. */
export function Tag({ tone = 'grey', children }: { tone?: 'clash' | 'done' | 'grey' | 'good' | 'bad' | 'warn'; children: ReactNode }) {
    const tones = {
        clash: 'bg-[#f3e1d9] text-[#8a3b1e]',
        done: 'bg-neutral-900 text-white',
        grey: 'bg-[#f4f4f4] text-neutral-600',
        good: 'bg-[#e3ebe6] text-[#2f5a44]',
        bad: 'bg-[#f2e4e6] text-[#8e3b46]',
        warn: 'bg-[#f4e9da] text-[#7a4e14]',
    }
    return <span className={`inline-flex h-[22px] shrink-0 items-center px-2 text-[11px] font-medium sm:h-6 sm:text-[12px] ${tones[tone]}`}>{children}</span>
}

/** A ready-to-tick square for rows: empty, or black with a white tick. */
export function TickBox({ done, label, onToggle }: { done: boolean; label: string; onToggle?: () => void }) {
    const box = done ? (
        <DoneTick label={label} size={20} />
    ) : (
        <span className="block h-5 w-5 bg-white shadow-[inset_0_0_0_1px_#9e9e9e]" aria-hidden="true" />
    )
    if (!onToggle) return box
    return (
        <button type="button" aria-label={label} aria-pressed={done} onClick={onToggle} className="grid h-11 w-11 shrink-0 place-items-center">
            {box}
        </button>
    )
}
