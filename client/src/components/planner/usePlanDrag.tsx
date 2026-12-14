import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type PointerEvent as ReactPointerEvent,
} from 'react'
import { flushSync } from 'react-dom'

/**
 * Drag-and-drop for the week boards (Fitness + Nutrition), built on pointer
 * events rather than the browser's own drag so it can look and feel right:
 *
 * - the card lifts off the board (a little bigger, tilted, deep shadow) and
 *   follows the pointer, with a chip under it saying where it will land;
 * - the board makes room: a card-shaped gap opens where it would drop and the
 *   cards around it glide apart (FLIP), never jump;
 * - letting go flies the card into the gap; Esc, or letting go off the board,
 *   flies it home;
 * - the page scrolls when the pointer nears the top or bottom edge;
 * - a press-and-hold starts a drag on touch.
 *
 * A board marks its parts with `zoneProps` (a day + part, e.g. "2026-12-14|am")
 * and each card with `itemProps` (and the board with `boardProps`); `arrange` then lays a zone's cards out with
 * the gap in place. Zone keys are always `date|part`; a pointer over a day but
 * not one of its zones lands at the end of the same part on that day.
 */

/** Where a card sits, or would land: a zone and its position among that zone's other cards. */
export type DropSpot = { zone: string; index: number }

export type PlanDrag = {
    id: string
    from: DropSpot
    over: DropSpot
    /** The lifted card's height, for the gap. */
    height: number
}

export type Arranged<T> = { kind: 'item'; item: T; id: string } | { kind: 'gap' }

const MOUSE_SLOP = 5
const TOUCH_SLOP = 8
const TOUCH_HOLD = 260
const EDGE = 80
const MAX_SCROLL = 22
const GLIDE = 'transform 240ms cubic-bezier(0.2, 0.9, 0.25, 1)'
const FLY_MS = 200

const sameSpot = (a: DropSpot, b: DropSpot) => a.zone === b.zone && a.index === b.index
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Where an element sits once any in-flight glide is taken off. */
function layoutRect(el: HTMLElement): DOMRect {
    const r = el.getBoundingClientRect()
    const t = getComputedStyle(el).transform
    if (!t || t === 'none') return r
    const m = new DOMMatrixReadOnly(t)
    return new DOMRect(r.left - m.m41, r.top - m.m42, r.width, r.height)
}

export function usePlanDrag({
    onDrop,
    describe,
    disabled = false,
}: {
    /** A card was let go somewhere new. */
    onDrop: (id: string, to: DropSpot, from: DropSpot) => void
    /** The words on the chip under the lifted card, for a zone. */
    describe: (zone: string) => string
    disabled?: boolean
}) {
    const containerRef = useRef<HTMLDivElement | null>(null)
    const [active, setActive] = useState<PlanDrag | null>(null)
    const [settled, setSettled] = useState<string | null>(null)

    // Everything the pointer handlers need, outside React so a move is cheap.
    const live = useRef<{
        drag: PlanDrag | null
        overlay: HTMLDivElement | null
        lift: HTMLDivElement | null
        chip: HTMLDivElement | null
        start: { x: number; y: number }
        pointer: { x: number; y: number }
        dropping: boolean
        scrollFrame: number
        cleanup: (() => void) | null
    }>({
        drag: null,
        overlay: null,
        lift: null,
        chip: null,
        start: { x: 0, y: 0 },
        pointer: { x: 0, y: 0 },
        dropping: false,
        scrollFrame: 0,
        cleanup: null,
    })
    const props = useRef({ onDrop, describe })
    useLayoutEffect(() => {
        props.current = { onDrop, describe }
    })
    // The board, as a callback ref so render never reads a ref.
    const bindBoard = useCallback((el: HTMLDivElement | null) => {
        containerRef.current = el
    }, [])

    const animated = () =>
        containerRef.current?.querySelectorAll<HTMLElement>('[data-drag-item],[data-drop-gap]') ??
        []

    /** Set the drag state and glide every card from where it was to where it now is. */
    const update = useCallback((next: PlanDrag | null, alongside?: () => void) => {
        live.current.drag = next
        const before = new Map<HTMLElement, DOMRect>()
        for (const el of Array.from(animated())) before.set(el, el.getBoundingClientRect())
        flushSync(() => {
            setActive(next)
            alongside?.()
        })
        const els = Array.from(animated())
        for (const el of els) {
            el.style.transition = ''
            el.style.transform = ''
        }
        if (reduceMotion()) return
        const moved: HTMLElement[] = []
        for (const el of els) {
            const was = before.get(el)
            if (!was) continue
            const now = el.getBoundingClientRect()
            const dx = was.left - now.left
            const dy = was.top - now.top
            if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue
            el.style.transform = `translate(${dx}px, ${dy}px)`
            moved.push(el)
        }
        if (!moved.length) return
        void containerRef.current?.offsetWidth
        for (const el of moved) {
            el.style.transition = GLIDE
            el.style.transform = ''
        }
    }, [])

    /** The spot under the pointer, or null when it's off the board. */
    function spotAt(x: number, y: number): DropSpot | null {
        const drag = live.current.drag
        const root = containerRef.current
        if (!drag || !root) return null
        const hit = document.elementFromPoint(x, y) as HTMLElement | null
        if (!hit || !root.contains(hit)) return null
        let zoneEl = hit.closest<HTMLElement>('[data-drop-zone]')
        let atEnd = false
        if (!zoneEl) {
            const day = hit.closest<HTMLElement>('[data-drop-day]')?.dataset.dropDay
            if (!day) return null
            const part = drag.from.zone.split('|')[1]
            zoneEl = root.querySelector<HTMLElement>(
                `[data-drop-zone="${CSS.escape(`${day}|${part}`)}"]`
            )
            if (!zoneEl) return null
            atEnd = true
        }
        const zone = zoneEl.dataset.dropZone!
        const others = Array.from(zoneEl.querySelectorAll<HTMLElement>('[data-drag-item]')).filter(
            (el) => el.dataset.dragItem !== drag.id
        )
        if (atEnd) return { zone, index: others.length }
        let index = 0
        for (const el of others) {
            const r = layoutRect(el)
            if (y > r.top + r.height / 2) index++
        }
        return { zone, index }
    }

    function retarget() {
        const l = live.current
        if (!l.drag || l.dropping) return
        const spot = spotAt(l.pointer.x, l.pointer.y) ?? l.drag.from
        if (l.chip) {
            const home = sameSpot(spot, l.drag.from)
            l.chip.textContent = home ? 'Where it was' : props.current.describe(spot.zone)
            l.chip.dataset.home = home ? 'true' : 'false'
        }
        if (!sameSpot(spot, l.drag.over)) update({ ...l.drag, over: spot })
    }

    function autoScroll() {
        const l = live.current
        cancelAnimationFrame(l.scrollFrame)
        const y = l.pointer.y
        const h = window.innerHeight
        const speed =
            y < EDGE
                ? -((EDGE - y) / EDGE) * MAX_SCROLL
                : y > h - EDGE
                  ? ((y - (h - EDGE)) / EDGE) * MAX_SCROLL
                  : 0
        if (!speed) return
        const step = () => {
            if (!live.current.drag || live.current.dropping) return
            const before = window.scrollY
            window.scrollBy(0, speed)
            if (window.scrollY !== before) retarget()
            l.scrollFrame = requestAnimationFrame(step)
        }
        l.scrollFrame = requestAnimationFrame(step)
    }

    /** Lift the card: an exact copy floats over the page and its spot becomes the gap. */
    function lift(el: HTMLElement, id: string, zone: string, touch: boolean) {
        const l = live.current
        const root = containerRef.current
        const zoneEl = el.closest<HTMLElement>('[data-drop-zone]')
        if (!root || !zoneEl) return
        const rect = el.getBoundingClientRect()
        const siblings = Array.from(zoneEl.querySelectorAll<HTMLElement>('[data-drag-item]'))
        const from = { zone, index: Math.max(0, siblings.indexOf(el)) }

        const overlay = document.createElement('div')
        overlay.className = 'plan-drag-overlay'
        overlay.style.left = `${rect.left}px`
        overlay.style.top = `${rect.top}px`
        overlay.style.width = `${rect.width}px`
        const card = document.createElement('div')
        card.className = 'plan-drag-lift'
        card.style.transformOrigin = `${l.start.x - rect.left}px ${l.start.y - rect.top}px`
        const copy = el.cloneNode(true) as HTMLElement
        copy.removeAttribute('data-drag-item')
        copy.style.transform = ''
        copy.style.transition = ''
        copy.style.opacity = '1'
        copy.style.margin = '0'
        card.appendChild(copy)
        const chip = document.createElement('div')
        chip.className = 'plan-drag-chip'
        chip.textContent = 'Where it was'
        chip.dataset.home = 'true'
        overlay.append(card, chip)
        document.body.appendChild(overlay)
        l.overlay = overlay
        l.lift = card
        l.chip = chip
        requestAnimationFrame(() => card.classList.add('is-lifted'))

        document.documentElement.classList.add('plan-dragging')
        if (touch) navigator.vibrate?.(8)
        update({ id, from, over: from, height: rect.height })
    }

    function teardownOverlay() {
        const l = live.current
        l.overlay?.remove()
        l.overlay = l.lift = l.chip = null
        document.documentElement.classList.remove('plan-dragging')
    }

    /** Let go: fly the card into its gap, then make the move for real. */
    function release(cancel: boolean) {
        const l = live.current
        const drag = l.drag
        if (!drag || l.dropping) return
        cancelAnimationFrame(l.scrollFrame)
        if (cancel && !sameSpot(drag.over, drag.from)) update({ ...drag, over: drag.from })
        l.dropping = true
        const final = l.drag!
        const gap = containerRef.current?.querySelector<HTMLElement>('[data-drop-gap]')
        const overlay = l.overlay
        const fly = !reduceMotion() && gap && overlay
        if (fly) {
            const to = layoutRect(gap)
            const dx = to.left - parseFloat(overlay.style.left)
            const dy = to.top - parseFloat(overlay.style.top)
            overlay.style.transition = `transform ${FLY_MS}ms cubic-bezier(0.2, 0.9, 0.25, 1)`
            overlay.style.transform = `translate(${dx}px, ${dy}px)`
            l.lift?.classList.remove('is-lifted')
            l.chip?.classList.add('is-gone')
        }
        window.setTimeout(
            () => {
                teardownOverlay()
                l.dropping = false
                const moved = !sameSpot(final.over, final.from)
                update(null, () => {
                    if (moved) props.current.onDrop(final.id, final.over, final.from)
                    setSettled(moved ? final.id : null)
                })
                if (moved)
                    window.setTimeout(() => setSettled((s) => (s === final.id ? null : s)), 700)
            },
            fly ? FLY_MS : 0
        )
    }

    // One listener on the board; the card pressed is found from the target.
    const begin = (e: ReactPointerEvent<HTMLElement>) => {
        if (disabled || e.button !== 0 || live.current.drag || live.current.cleanup) return
        const target = e.target as HTMLElement
        if (target.closest('input, textarea, select, [data-no-drag]')) return
        const el = target.closest<HTMLElement>('[data-drag-item]')
        if (!el || el.dataset.dragLocked || !e.currentTarget.contains(el)) return
        const id = el.dataset.dragItem
        const zone = el.closest<HTMLElement>('[data-drop-zone]')?.dataset.dropZone
        if (!id || !zone) return
        const touch = e.pointerType === 'touch'
        const l = live.current
        l.start = { x: e.clientX, y: e.clientY }
        l.pointer = { ...l.start }
        let started = false
        let holdTimer = 0

        const startNow = () => {
            started = true
            lift(el, id, zone, touch)
        }
        if (touch) holdTimer = window.setTimeout(startNow, TOUCH_HOLD)

        const onMove = (ev: PointerEvent) => {
            l.pointer = { x: ev.clientX, y: ev.clientY }
            const dist = Math.hypot(ev.clientX - l.start.x, ev.clientY - l.start.y)
            if (!started) {
                if (touch) {
                    if (dist > TOUCH_SLOP) done()
                    return
                }
                if (dist < MOUSE_SLOP) return
                startNow()
            }
            if (l.dropping) return
            if (l.overlay)
                l.overlay.style.transform = `translate(${ev.clientX - l.start.x}px, ${ev.clientY - l.start.y}px)`
            retarget()
            autoScroll()
        }
        const onUp = () => {
            const wasDrag = started
            done()
            if (!wasDrag) return
            // The click that follows a drag isn't a tap on the card.
            const swallow = (ev: Event) => {
                ev.stopPropagation()
                ev.preventDefault()
            }
            window.addEventListener('click', swallow, { capture: true, once: true })
            window.setTimeout(
                () => window.removeEventListener('click', swallow, { capture: true }),
                0
            )
            release(false)
        }
        const onCancel = () => {
            const wasDrag = started
            done()
            if (wasDrag) release(true)
        }
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key !== 'Escape' || !started) return
            ev.preventDefault()
            done()
            release(true)
        }
        // While a touch drag is on, the page mustn't scroll under the finger.
        const noScroll = (ev: TouchEvent) => {
            if (started) ev.preventDefault()
        }
        const done = () => {
            window.clearTimeout(holdTimer)
            window.removeEventListener('pointermove', onMove)
            window.removeEventListener('pointerup', onUp)
            window.removeEventListener('pointercancel', onCancel)
            window.removeEventListener('keydown', onKey)
            window.removeEventListener('touchmove', noScroll)
            l.cleanup = null
        }
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
        window.addEventListener('pointercancel', onCancel)
        window.addEventListener('keydown', onKey)
        window.addEventListener('touchmove', noScroll, { passive: false })
        l.cleanup = done
    }

    // Leaving the page mid-drag: take the floating card with it.
    useEffect(
        () => () => {
            live.current.cleanup?.()
            cancelAnimationFrame(live.current.scrollFrame)
            teardownOverlay()
        },
        []
    )

    return {
        /** Spread on the board's outer element. */
        boardProps: { ref: bindBoard, onPointerDown: begin },
        active,
        dragging: active !== null,
        /** The card that just landed, for a moment — it gets a settle outline. */
        settledId: settled,
        /** Spread on each card. A locked card holds its place but can't be picked up. */
        itemProps: (id: string, opts?: { locked?: boolean }) => ({
            'data-drag-item': id,
            'data-drag-locked': disabled || opts?.locked ? 'true' : undefined,
        }),
        zoneProps: (zone: string) => (disabled ? {} : { 'data-drop-zone': zone }),
        dayProps: (date: string) => (disabled ? {} : { 'data-drop-day': date }),
        /** A zone's cards in order, the lifted one taken out and the gap put in where it would land. */
        arrange<T>(zone: string, items: T[], idOf: (item: T) => string): Arranged<T>[] {
            const out: Arranged<T>[] = items
                .filter((item) => !active || idOf(item) !== active.id)
                .map((item) => ({ kind: 'item', item, id: idOf(item) }))
            if (active && active.over.zone === zone)
                out.splice(Math.min(active.over.index, out.length), 0, { kind: 'gap' })
            return out
        },
    }
}

/** A zone's ids with `id` placed at `index` among the others. */
export function placeAt(ids: string[], id: string, index: number): string[] {
    const rest = ids.filter((x) => x !== id)
    rest.splice(Math.min(index, rest.length), 0, id)
    return rest
}

/** The card-shaped hole where a lifted card will land. */
export function DropGap({ height, color }: { height: number; color?: string }) {
    return (
        <div
            data-drop-gap=""
            aria-hidden="true"
            className="plan-drop-gap"
            style={{ height, ...(color ? { ['--gap-accent' as string]: color } : {}) }}
        />
    )
}
