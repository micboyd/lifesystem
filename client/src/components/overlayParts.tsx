import type { ReactNode } from 'react'

/**
 * The parts every overlay shares, so a drawer, a modal and a bottom sheet open
 * with the same header, the same padding and the same footer. Each shell only
 * decides where the panel sits and how it moves.
 */

/** The dimmed page behind any overlay. */
export function OverlayBackdrop({ open, onClose, duration = 'duration-200' }: { open: boolean; onClose: () => void; duration?: string }) {
    return (
        <div
            onClick={onClose}
            aria-hidden="true"
            className={`absolute inset-0 bg-neutral-900/40 transition-opacity ${duration} ${open ? 'opacity-100' : 'opacity-0'}`}
        />
    )
}

export function OverlayCloseButton({ onClose, className = '' }: { onClose: () => void; className?: string }) {
    return (
        <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={`grid h-11 w-11 shrink-0 place-items-center bg-[#f4f4f4] text-[22px] leading-none text-neutral-900 transition-colors duration-150 hover:bg-[#e9e9e9] ${className}`}
        >
            <span aria-hidden="true">×</span>
        </button>
    )
}

/** Title row: optional back arrow, a small caps line, the title, then close. No rule under it. */
export function OverlayHeader({
    title,
    badge,
    eyebrow,
    onBack,
    onClose,
}: {
    title?: ReactNode
    badge?: ReactNode
    /** A small capitals line above the title: "Strength · 60 min", "Monday 7 December". */
    eyebrow?: ReactNode
    onBack?: () => void
    onClose: () => void
}) {
    return (
        <div className="flex shrink-0 items-start gap-3 pb-1 pl-5 pr-4 pt-4 sm:pl-7 sm:pr-6 sm:pt-6">
            {onBack && (
                <button
                    type="button"
                    onClick={onBack}
                    aria-label="Back"
                    className="-ml-2 grid h-11 w-11 shrink-0 place-items-center text-[22px] leading-none text-neutral-900 hover:bg-neutral-100"
                >
                    <span aria-hidden="true">‹</span>
                </button>
            )}
            <div className="min-w-0 flex-1 pt-0.5">
                {(eyebrow || badge) && (
                    <p className="label-caps flex flex-wrap gap-x-2 text-[10px] text-neutral-600 sm:text-[11px]">
                        {eyebrow}
                        {eyebrow && badge ? <span aria-hidden="true">·</span> : null}
                        {badge}
                    </p>
                )}
                <h2 className={`text-[26px] font-normal leading-[1.1] tracking-[-0.03em] text-neutral-900 sm:text-[32px] ${eyebrow || badge ? 'mt-1.5' : 'mt-1'}`}>
                    {title}
                </h2>
            </div>
            <OverlayCloseButton onClose={onClose} />
        </div>
    )
}

/** Scrolling content area: one padding and one text colour for every overlay. */
export function OverlayBody({ children, className = '' }: { children: ReactNode; className?: string }) {
    return (
        <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 text-[15px] leading-normal text-neutral-900 sm:px-7 sm:py-6 ${className}`}>
            {children}
        </div>
    )
}

/** Pinned actions, primary last (rightmost), clear of the home indicator on phones. */
export function OverlayFooter({ children, className = '' }: { children: ReactNode; className?: string }) {
    return (
        <div className={`flex shrink-0 flex-wrap items-center justify-end gap-2 bg-[#f7f7f7] px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 sm:px-7 sm:pb-6 sm:pt-4 ${className}`}>
            {children}
        </div>
    )
}
