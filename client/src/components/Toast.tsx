import type { ReactNode } from 'react'

export type ToastVariant = 'info' | 'success' | 'warning' | 'danger'

interface ToastProps {
    variant?: ToastVariant
    children?: ReactNode
    onClose?: () => void
    /**
     * How long the toast will stay up, in ms. Drives the draining rail along the
     * bottom edge; omit it and no rail is drawn, for a toast that waits to be
     * dismissed.
     */
    duration?: number
    /** Font Awesome class string, e.g. "fa-solid fa-rocket". Pass null to hide. */
    icon?: string | null
    className?: string
}

/**
 * How each variant is coloured. A toast is a white card rather than a tinted
 * panel: it floats over whatever the page is showing, so it has to read as a
 * layer above the content, not a block of it. The variant shows up in the icon
 * badge and the draining rail, which is enough to tell success from failure at a
 * glance without staining the whole surface.
 */


/**
 * A floating, self-dismissing message. Distinct from `Alert`, which is the
 * inline version that sits in the flow of a page and stays until the page moves
 * on: a toast needs elevation, an entrance, and a sense of its own countdown.
 *
 * The rounding, the ring and the shadow all sit on this one element on purpose.
 * Splitting them across a wrapper leaves the shadow tracing a square while the
 * surface is rounded, which shows up as dark corners around the box.
 */
export default function Toast({
    variant = 'info',
    children,
    onClose,
    duration,
    icon,
    className = '',
}: ToastProps) {
    void icon

    return (
        <div
            role={variant === 'danger' ? 'alert' : 'status'}
            className={`toast-enter relative flex min-h-[52px] items-center gap-3 overflow-hidden bg-neutral-900 py-2.5 pl-4 pr-1.5 text-white ${variant === 'danger' ? 'shadow-[inset_4px_0_0_#c4939a]' : ''} ${className}`}
        >

            <div className="min-w-0 flex-1 text-[15px] leading-snug text-white">
                {children}
            </div>

            {onClose && (
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Dismiss"
                    className="grid h-11 w-11 shrink-0 place-items-center text-[#bdbdbd] transition-colors duration-150 hover:bg-white/10 hover:text-white"
                >
                    <i className="fa-solid fa-xmark text-sm" aria-hidden="true" />
                </button>
            )}

            {/* Drains left to right over the toast's life, so a message that is
                about to disappear on its own gives some warning first. */}
            {!!duration && (
                <span
                    aria-hidden="true"
                    className="toast-drain absolute inset-x-0 bottom-0 h-0.5 bg-white/40"
                    style={{ animationDuration: `${duration}ms` }}
                />
            )}
        </div>
    )
}

/**
 * A toast that offers one action — "Deleted Leg day · Undo". BLOK direction: a
 * flat grey panel, no rules and no countdown rail. The message truncates rather
 * than wrapping, so a long name can't push the action off a phone screen.
 */
export function ActionToast({
    message,
    actionLabel,
    onAction,
    className = '',
}: {
    message: ReactNode
    actionLabel: string
    onAction: () => void
    className?: string
}) {
    return (
        <div
            role="status"
            className={`toast-enter flex min-h-[52px] items-center gap-1 bg-[#f4f4f4] py-1 pl-4 pr-1 text-neutral-900 shadow-[0_8px_24px_rgba(17,17,17,0.08)] ${className}`}
        >
            <div className="min-w-0 truncate text-[15px] leading-snug">{message}</div>
            <span aria-hidden="true" className="pl-1 text-neutral-500">
                ·
            </span>
            <button
                type="button"
                onClick={onAction}
                className="h-11 shrink-0 px-3 text-[15px] font-medium text-neutral-900 underline-offset-4 transition-colors duration-150 hover:bg-[#ebebeb] hover:underline"
            >
                {actionLabel}
            </button>
        </div>
    )
}
