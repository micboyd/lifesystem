import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react'
import { createPortal } from 'react-dom'
import { scaleIngredients } from '../../lib/recipe'
import type { MealIngredient } from '../../types'
import { OverlayCloseButton } from '../overlayParts'
import { PortionCounter, recipeAmount } from './recipeParts'

/**
 * Recipe mode: a meal laid out for the kitchen. A full screen over everything,
 * the ingredients first as a checklist, then the method one step at a time in
 * large type, with Back / Next where the thumb is. Swipe or arrow keys move too.
 * The screen is kept awake while it's open. Nothing here is saved: ticks and
 * the current step start fresh each time.
 */
export default function CookMode({
    open,
    onClose,
    name,
    ingredients: saved,
    method,
    base,
    initialPortions,
    unit,
}: {
    open: boolean
    onClose: () => void
    name: string
    /** The ingredients as saved, for `base` portions. */
    ingredients: MealIngredient[]
    method: string[]
    base: number
    initialPortions: number
    /** "portion" or "box". */
    unit: 'portion' | 'box'
}) {
    if (!open) return null
    return createPortal(
        <CookScreen
            onClose={onClose}
            name={name}
            saved={saved}
            method={method}
            base={base}
            initialPortions={initialPortions}
            unit={unit}
        />,
        document.body
    )
}

function CookScreen({
    onClose,
    name,
    saved,
    method,
    base,
    initialPortions,
    unit,
}: {
    onClose: () => void
    name: string
    saved: MealIngredient[]
    method: string[]
    base: number
    initialPortions: number
    unit: 'portion' | 'box'
}) {
    const [portions, setPortions] = useState(initialPortions)
    const [ticked, setTicked] = useState<Set<number>>(() => new Set())
    const [sheet, setSheet] = useState(false)
    const ingredients = scaleIngredients(saved, base, portions)
    const hasPrep = ingredients.length > 0
    // Screen 0 is "get ready" when there are ingredients; the rest are the steps.
    const screens = (hasPrep ? 1 : 0) + method.length
    const [at, setAt] = useState(0)
    const isPrep = hasPrep && at === 0
    const stepIndex = at - (hasPrep ? 1 : 0)
    const last = at >= screens - 1
    const awake = useWakeLock()

    const next = () => (last ? onClose() : setAt((a) => Math.min(a + 1, screens - 1)))
    const back = () => setAt((a) => Math.max(a - 1, 0))
    const toggle = (n: number) =>
        setTicked((t) => {
            const out = new Set(t)
            if (out.has(n)) out.delete(n)
            else out.add(n)
            return out
        })

    // Keys go to cook mode first: the meal drawer underneath also closes on
    // Escape, and one press should only take one layer away.
    const keys = useRef({ next, back, onClose, sheet })
    useEffect(() => {
        keys.current = { next, back, onClose, sheet }
    })
    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            const target = e.target as HTMLElement | null
            if (target?.tagName === 'INPUT') return
            const k = keys.current
            if (e.key === 'Escape') {
                e.stopImmediatePropagation()
                if (k.sheet) setSheet(false)
                else k.onClose()
            } else if (e.key === 'ArrowRight' && !k.sheet) {
                k.next()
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
        if (dx < 0) {
            if (!last) next()
        } else back()
    }

    const portionWord = (n: number) => (unit === 'box' ? (n === 1 ? 'box' : 'boxes') : n === 1 ? 'portion' : 'portions')

    return (
        <div role="dialog" aria-modal="true" aria-label={`Cooking ${name}`} className="fixed inset-0 z-[60] flex flex-col bg-white">
            {/* Header: what you're cooking, where you are, the ingredients button. */}
            <div className="flex shrink-0 items-center gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6">
                <OverlayCloseButton onClose={onClose} />
                <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-500">
                        {isPrep ? 'Get ready' : `Step ${stepIndex + 1} of ${method.length}`}
                        {awake && <span className="hidden sm:inline"> · Screen stays on</span>}
                    </p>
                    <p className="truncate text-[15px] font-medium text-neutral-900">{name}</p>
                </div>
                {hasPrep && !isPrep && (
                    <button
                        type="button"
                        onClick={() => setSheet(true)}
                        className="inline-flex h-11 shrink-0 items-center gap-2 bg-[#f4f4f4] px-4 text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-900 hover:bg-[#e9e9e9]"
                    >
                        <i className="fa-solid fa-list-check text-[12px]" aria-hidden="true" />
                        <span className="hidden sm:inline">Ingredients</span>
                        <span className="tabular-nums text-neutral-500">
                            {ticked.size}/{ingredients.length}
                        </span>
                    </button>
                )}
            </div>

            {/* Progress: one segment per screen. */}
            {screens > 1 && (
                <div className="flex shrink-0 gap-1 px-4 pt-4 sm:px-6" aria-hidden="true">
                    {Array.from({ length: screens }, (_, n) => (
                        <div key={n} className={`h-1 flex-1 transition-colors ${n <= at ? 'bg-neutral-900' : 'bg-neutral-200'}`} />
                    ))}
                </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
                <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col px-5 py-6 sm:px-8 sm:py-10">
                    {isPrep ? (
                        <div className="flex flex-col gap-5">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <h2 className="text-2xl font-medium text-neutral-900 sm:text-3xl">Gather your ingredients</h2>
                                <PortionCounter value={portions} onChange={setPortions} />
                            </div>
                            <p className="-mt-3 text-sm text-neutral-500">
                                For {portions} {portionWord(portions)}. Tap each one as you get it out.
                            </p>
                            <Checklist ingredients={ingredients} ticked={ticked} onToggle={toggle} big />
                        </div>
                    ) : method.length > 0 ? (
                        <div className="my-auto flex flex-col gap-6 py-4">
                            <span className="grid h-12 w-12 place-items-center rounded-full bg-neutral-900 text-lg font-semibold tabular-nums text-white">
                                {stepIndex + 1}
                            </span>
                            <p className="text-2xl leading-snug text-neutral-900 sm:text-[2rem] sm:leading-snug">{method[stepIndex]}</p>
                            {portions !== base && (
                                <p className="text-sm text-neutral-500">
                                    Any amounts written here are for {base} {portionWord(base)}, you&rsquo;re making {portions}.
                                </p>
                            )}
                        </div>
                    ) : null}
                </div>
            </div>

            {/* Thumb bar. */}
            <div className="flex shrink-0 gap-3 border-t border-hairline px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
                <BigButton variant="secondary" onClick={back} disabled={at === 0} icon="fa-solid fa-arrow-left">
                    Back
                </BigButton>
                <BigButton variant="primary" onClick={next} icon={last ? 'fa-solid fa-check' : 'fa-solid fa-arrow-right'} iconRight>
                    {last ? 'Done' : isPrep ? 'Start cooking' : 'Next'}
                </BigButton>
            </div>

            {/* Ingredients sheet, over the steps. */}
            {hasPrep && (
                <div className={`absolute inset-0 z-10 ${sheet ? '' : 'pointer-events-none'}`} aria-hidden={!sheet}>
                    <div
                        onClick={() => setSheet(false)}
                        className={`absolute inset-0 bg-neutral-900/40 transition-opacity duration-200 ${sheet ? 'opacity-100' : 'opacity-0'}`}
                    />
                    <div
                        role="dialog"
                        aria-label="Ingredients"
                        className={`absolute inset-x-0 bottom-0 mx-auto flex max-h-[80dvh] max-w-2xl flex-col bg-white transition-transform duration-200 ease-out ${
                            sheet ? 'translate-y-0' : 'translate-y-full'
                        }`}
                    >
                        <div className="flex shrink-0 items-center justify-between gap-3 px-5 pt-4">
                            <div>
                                <p className="text-[15px] font-medium text-neutral-900">Ingredients</p>
                                <p className="text-[13px] text-neutral-500">
                                    For {portions} {portionWord(portions)}
                                </p>
                            </div>
                            <OverlayCloseButton onClose={() => setSheet(false)} />
                        </div>
                        <div className="min-h-0 overflow-y-auto px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
                            <Checklist ingredients={ingredients} ticked={ticked} onToggle={toggle} />
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}

function Checklist({
    ingredients,
    ticked,
    onToggle,
    big = false,
}: {
    ingredients: MealIngredient[]
    ticked: Set<number>
    onToggle: (n: number) => void
    big?: boolean
}) {
    return (
        <ul className="divide-y divide-[#ededed] rounded-xl border border-neutral-200">
            {ingredients.map((i, n) => {
                const done = ticked.has(n)
                return (
                    <li key={n}>
                        <button
                            type="button"
                            role="checkbox"
                            aria-checked={done}
                            onClick={() => onToggle(n)}
                            className={`flex w-full items-center gap-4 px-4 text-left transition-colors hover:bg-neutral-50 ${big ? 'min-h-[60px] py-3 text-[17px]' : 'min-h-[52px] py-2.5 text-[15px]'}`}
                        >
                            <span
                                className={`grid h-6 w-6 shrink-0 place-items-center rounded-md border transition-colors ${
                                    done ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-300 bg-white'
                                }`}
                                aria-hidden="true"
                            >
                                {done && <i className="fa-solid fa-check text-[11px]" />}
                            </span>
                            <span className={`min-w-0 flex-1 ${done ? 'text-neutral-400 line-through' : 'text-neutral-900'}`}>{i.name}</span>
                            <span className={`shrink-0 tabular-nums ${done ? 'text-neutral-400' : 'text-neutral-600'}`}>{recipeAmount(i)}</span>
                        </button>
                    </li>
                )
            })}
        </ul>
    )
}

/** The thumb-height buttons along the bottom of a cooking screen. */
export function BigButton({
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

/**
 * Keeps the screen on while mounted, where the browser allows it. The lock is
 * dropped whenever the tab is hidden, so it's asked for again on return.
 * Returns whether it's currently held.
 */
function useWakeLock(): boolean {
    const [held, setHeld] = useState(false)
    useEffect(() => {
        if (!('wakeLock' in navigator)) return
        let lock: WakeLockSentinel | null = null
        let gone = false
        const acquire = async () => {
            try {
                const l = await navigator.wakeLock.request('screen')
                if (gone) {
                    void l.release()
                    return
                }
                lock = l
                setHeld(true)
                l.addEventListener('release', () => setHeld(false))
            } catch {
                setHeld(false)
            }
        }
        const onVisible = () => {
            if (document.visibilityState === 'visible') void acquire()
        }
        void acquire()
        document.addEventListener('visibilitychange', onVisible)
        return () => {
            gone = true
            document.removeEventListener('visibilitychange', onVisible)
            void lock?.release()
        }
    }, [])
    return held
}
