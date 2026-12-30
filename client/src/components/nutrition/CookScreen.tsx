import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react'
import { createPortal } from 'react-dom'
import type { CookAmount } from '../../lib/cookPlan'
import { OverlayCloseButton } from '../overlayParts'
import { useWakeLock } from '../useWakeLock'
import { StepText, Swatch } from './cookParts'

/**
 * The full screen you cook from, the same for one meal (CookMode) and the whole
 * week (CookSession): the ingredients first as a checklist, then one step at a
 * time in large type, with Back / Next where the thumb is. Swipe or arrow keys
 * move too, and the screen is kept awake while it's open.
 *
 * Or every step on one page, ticked off in any order (`view`). Whichever you
 * used last is how it opens next time.
 */

export type CookView = 'one' | 'all'
const VIEW_KEY = 'nutrition.cookView'

export function useCookView(): [CookView, (v: CookView) => void] {
    const [view, setView] = useState<CookView>(() => (localStorage.getItem(VIEW_KEY) === 'all' ? 'all' : 'one'))
    return [
        view,
        (v) => {
            setView(v)
            try {
                localStorage.setItem(VIEW_KEY, v)
            } catch {
                // It still switches, it just won't be remembered.
            }
        },
    ]
}

/** A panel that slides up over the steps, opened from a button in the header. */
export interface CookSheet {
    title: string
    subtitle: string
    icon: string
    /** A count beside the icon. Without one the button is just the icon on phones. */
    count?: string
    body: (close: () => void) => ReactNode
}

export default function CookScreen({
    name,
    where,
    aside,
    screenKey,
    progress,
    view,
    onView,
    sheets,
    strip,
    canGoBack,
    last,
    nextLabel,
    onBack,
    onNext,
    onClose,
    children,
}: {
    name: string
    /** "Get ready", "Step 2 of 6". */
    where: string
    /** More beside it, where there's room. */
    aside?: string
    /** Changes with the screen, so each one starts at its top. */
    screenKey: string | number
    /** One segment per screen, true once reached. */
    progress: boolean[]
    /** One step at a time, or all of them on a page. On one page there's no Back, and Next is the way out. */
    view: CookView
    onView: (v: CookView) => void
    sheets: CookSheet[]
    /** Under the progress bar: what's in the oven. */
    strip?: ReactNode
    canGoBack: boolean
    /** Next finishes. A swipe never does, only the button. */
    last: boolean
    nextLabel: string
    onBack: () => void
    onNext: () => void
    onClose: () => void
    children: ReactNode
}) {
    const awake = useWakeLock(true)
    const [sheet, setSheet] = useState<string | null>(null)
    const all = view === 'all'
    const back = () => {
        if (canGoBack && !all) onBack()
    }

    const scroller = useRef<HTMLDivElement>(null)
    useEffect(() => {
        scroller.current?.scrollTo({ top: 0 })
    }, [screenKey])

    useEffect(() => {
        const overflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        return () => {
            document.body.style.overflow = overflow
        }
    }, [])

    // Keys go to this screen first: a drawer underneath also closes on Escape,
    // and one press should only take one layer away.
    const keys = useRef({ next: onNext, back, last: last || all, onClose, sheet })
    useEffect(() => {
        keys.current = { next: onNext, back, last: last || all, onClose, sheet }
    })
    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            const target = e.target as HTMLElement | null
            if (target?.tagName === 'INPUT') return
            const k = keys.current
            if (e.key === 'Escape') {
                e.stopImmediatePropagation()
                if (k.sheet) setSheet(null)
                else k.onClose()
            } else if (e.key === 'ArrowRight' && !k.sheet) {
                if (!k.last) k.next()
            } else if (e.key === 'ArrowLeft' && !k.sheet) {
                k.back()
            }
        }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
    }, [])

    // A clear sideways swipe turns the page; a mostly vertical one is a scroll.
    const touch = useRef<{ x: number; y: number } | null>(null)
    const onTouchStart = (e: TouchEvent) => {
        const t = e.touches[0]
        touch.current = { x: t.clientX, y: t.clientY }
    }
    const onTouchEnd = (e: TouchEvent) => {
        const start = touch.current
        touch.current = null
        if (!start) return
        const t = e.changedTouches[0]
        const dx = t.clientX - start.x
        const dy = t.clientY - start.y
        if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return
        if (dx > 0) back()
        else if (!last && !all) onNext()
    }

    return createPortal(
        <div role="dialog" aria-modal="true" aria-label={`Cooking: ${name}`} className="fixed inset-0 z-[60] flex flex-col bg-white">
            {/* Header: what you're cooking, where you are, the sheets. */}
            <div className="flex shrink-0 items-center gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6">
                <OverlayCloseButton onClose={onClose} />
                <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-500">
                        {where}
                        {aside && <span className="hidden sm:inline"> · {aside}</span>}
                        {awake && <span className="hidden sm:inline"> · Screen stays on</span>}
                    </p>
                    <p className="truncate text-[15px] font-medium text-neutral-900">{name}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                    <button
                        type="button"
                        onClick={() => onView(all ? 'one' : 'all')}
                        className="h-11 whitespace-nowrap bg-[#f4f4f4] px-3 text-[13px] font-medium text-neutral-900 hover:bg-[#e9e9e9] sm:px-4"
                    >
                        {all ? 'One step' : 'All steps'}
                    </button>
                    {sheets.map((s) => (
                        <button
                            key={s.title}
                            type="button"
                            aria-label={s.count ? `${s.title}, ${s.count}` : s.title}
                            onClick={() => setSheet(s.title)}
                            className="inline-flex h-11 min-w-11 items-center justify-center gap-2 bg-[#f4f4f4] px-3 text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-900 hover:bg-[#e9e9e9] sm:px-4"
                        >
                            <i className={`${s.icon} text-[12px]`} aria-hidden="true" />
                            <span className="hidden sm:inline">{s.title}</span>
                            {s.count && <span className="tabular-nums text-neutral-500">{s.count}</span>}
                        </button>
                    ))}
                </div>
            </div>

            {progress.length > 1 && (
                <div className={`flex shrink-0 px-4 pt-4 sm:px-6 ${progress.length > 20 ? 'gap-0.5 sm:gap-1' : 'gap-1'}`} aria-hidden="true">
                    {progress.map((reached, n) => (
                        <div key={n} className={`h-1 flex-1 transition-colors ${reached ? 'bg-neutral-900' : 'bg-neutral-200'}`} />
                    ))}
                </div>
            )}

            {strip}

            <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
                <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col px-5 py-6 sm:px-8 sm:py-10">{children}</div>
            </div>

            {/* Thumb bar. */}
            <div className="flex shrink-0 gap-3 border-t border-hairline px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
                {!all && (
                    <BigButton variant="secondary" onClick={back} disabled={!canGoBack} icon="fa-solid fa-arrow-left">
                        Back
                    </BigButton>
                )}
                <BigButton variant="primary" onClick={onNext} icon={last ? 'fa-solid fa-check' : 'fa-solid fa-arrow-right'} iconRight>
                    {nextLabel}
                </BigButton>
            </div>

            {sheets.map((s) => (
                <Sheet key={s.title} sheet={s} open={sheet === s.title} onClose={() => setSheet(null)} />
            ))}
        </div>,
        document.body
    )
}

function Sheet({ sheet, open, onClose }: { sheet: CookSheet; open: boolean; onClose: () => void }) {
    return (
        <div className={`absolute inset-0 z-10 overflow-hidden ${open ? '' : 'pointer-events-none invisible [transition:visibility_0s_200ms]'}`} aria-hidden={!open}>
            <div
                onClick={onClose}
                className={`absolute inset-0 bg-neutral-900/40 transition-opacity duration-200 ${open ? 'opacity-100' : 'opacity-0'}`}
            />
            <div
                role="dialog"
                aria-label={sheet.title}
                className={`absolute inset-x-0 bottom-0 mx-auto flex max-h-[80dvh] max-w-2xl flex-col bg-white transition-transform duration-200 ease-out ${
                    open ? 'translate-y-0' : 'translate-y-full'
                }`}
            >
                <div className="flex shrink-0 items-center justify-between gap-3 px-5 pt-4">
                    <div>
                        <p className="text-[15px] font-medium text-neutral-900">{sheet.title}</p>
                        <p className="text-[13px] text-neutral-500">{sheet.subtitle}</p>
                    </div>
                    <OverlayCloseButton onClose={onClose} />
                </div>
                <div className="min-h-0 overflow-y-auto px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">{sheet.body(onClose)}</div>
            </div>
        </div>
    )
}

/** The first screen: everything to get out, before any cooking. */
export function GatherScreen({ makes, counter, children }: { /** "4 portions" */ makes: string; counter?: ReactNode; children: ReactNode }) {
    return (
        <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-2xl font-medium text-neutral-900 sm:text-3xl">Gather your ingredients</h2>
                {counter}
            </div>
            <p className="-mt-3 text-sm text-neutral-500">For {makes}. Tap each one as you get it out.</p>
            {children}
        </div>
    )
}

/** One step: its number, what to do in large type, then anything that goes with it. */
export function StepScreen({ number, label, text, children }: { number: number; label?: ReactNode; text: string; children?: ReactNode }) {
    return (
        <div className="my-auto flex flex-col gap-6 py-4">
            <div className="flex items-center gap-4">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-neutral-900 text-lg font-semibold tabular-nums text-white">{number}</span>
                {label && <div className="min-w-0 text-[15px] leading-snug text-neutral-600">{label}</div>}
            </div>
            <p className="text-2xl leading-snug text-neutral-900 sm:text-[2rem] sm:leading-snug">
                <StepText text={text} />
            </p>
            {children}
        </div>
    )
}

/** The box a step is ticked off with on the all-steps page. */
export function StepTick({ done, label, onToggle }: { done: boolean; label: string; onToggle: () => void }) {
    return (
        <button type="button" role="checkbox" aria-checked={done} aria-label={label} onClick={onToggle} className="grid h-11 w-11 shrink-0 place-items-center">
            <TickBox done={done} />
        </button>
    )
}

function TickBox({ done }: { done: boolean }) {
    return (
        <span
            className={`grid h-6 w-6 shrink-0 place-items-center rounded-md border transition-colors ${
                done ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-300 bg-white'
            }`}
            aria-hidden="true"
        >
            {done && <i className="fa-solid fa-check text-[11px]" />}
        </span>
    )
}

/** What goes in and how much. With `onToggle`, each line ticks off. */
export function Checklist({
    items,
    ticked,
    onToggle,
    colour,
    big = false,
    namesOnly = false,
}: {
    items: CookAmount[]
    ticked?: Set<number>
    onToggle?: (n: number) => void
    /** Each meal's colour, shown beside its share. */
    colour?: (meal: string) => string
    big?: boolean
    /** Just what to get out: how much comes with each step. */
    namesOnly?: boolean
}) {
    const row = `flex w-full items-center gap-4 px-4 text-left ${big ? 'min-h-[60px] py-3 text-[17px]' : 'min-h-[52px] py-2.5 text-[15px]'}`
    return (
        <ul className="divide-y divide-[#ededed] rounded-xl border border-neutral-200">
            {items.map((i, n) => {
                const done = !!ticked?.has(n)
                const quiet = done ? 'text-neutral-400' : 'text-neutral-600'
                const body = (
                    <>
                        {onToggle && <TickBox done={done} />}
                        <span className="min-w-0 flex-1">
                            <span className={`block leading-snug ${done ? 'text-neutral-400 line-through' : 'text-neutral-900'}`}>{i.name}</span>
                            {!namesOnly && i.handy && <span className={`mt-0.5 block text-[14px] leading-snug ${quiet}`}>{i.handy}</span>}
                            {i.shares?.map((s) => (
                                <span key={s.meal} className={`mt-1 flex justify-between gap-4 text-[14px] leading-snug ${quiet}`}>
                                    <span className="flex min-w-0 items-baseline gap-2">
                                        {colour && <Swatch colour={colour(s.meal)} />}
                                        {s.meal}
                                    </span>
                                    <span className="shrink-0 tabular-nums">{s.amount}</span>
                                </span>
                            ))}
                            {i.split && <span className={`mt-0.5 block text-[13px] leading-snug ${quiet}`}>{i.split}</span>}
                        </span>
                        {!namesOnly && <span className={`max-w-[45%] shrink-0 text-right tabular-nums ${quiet}`}>{i.amount}</span>}
                    </>
                )
                return (
                    <li key={n}>
                        {i.group && i.group !== items[n - 1]?.group && <p className="px-4 pt-4 text-[13px] font-medium text-neutral-600">{i.group}</p>}
                        {onToggle ? (
                            <button type="button" role="checkbox" aria-checked={done} onClick={() => onToggle(n)} className={`${row} transition-colors hover:bg-neutral-50`}>
                                {body}
                            </button>
                        ) : (
                            <div className={row}>{body}</div>
                        )}
                    </li>
                )
            })}
        </ul>
    )
}

/** The set with `n` put in, or taken out if it was there. */
export function toggled(set: Set<number> | undefined, n: number): Set<number> {
    const next = new Set(set)
    if (!next.delete(n)) next.add(n)
    return next
}

/** The thumb-height buttons along the bottom. */
function BigButton({
    variant,
    onClick,
    disabled,
    icon,
    iconRight = false,
    children,
}: {
    variant: 'primary' | 'secondary'
    onClick: () => void
    disabled?: boolean
    icon: string
    iconRight?: boolean
    children: ReactNode
}) {
    // Font Awesome swaps the <i> for an SVG, so a new icon needs a new element.
    const iconEl = <i key={icon} className={`${icon} text-[13px]`} aria-hidden="true" />
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className={`inline-flex h-14 min-w-0 flex-1 items-center justify-center gap-2.5 text-[12px] font-medium uppercase tracking-[0.12em] transition-colors disabled:opacity-35 ${
                variant === 'primary'
                    ? 'bg-neutral-900 text-white hover:bg-black active:bg-neutral-800'
                    : 'bg-[#f4f4f4] text-neutral-900 hover:bg-[#ebebeb] active:bg-[#e2e2e2] disabled:hover:bg-[#f4f4f4]'
            }`}
        >
            {!iconRight && iconEl}
            {children}
            {iconRight && iconEl}
        </button>
    )
}
