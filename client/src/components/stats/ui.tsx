import type { ReactNode } from 'react'

/**
 * The flat panel the fitness stats and body screens are built from: white, a
 * hairline ring, 20px corners, no shadow.
 */
export function Surface({
    children,
    className = '',
    flush = false,
}: {
    children: ReactNode
    className?: string
    /** Drop the padding for panels that run rows edge to edge. */
    flush?: boolean
}) {
    return (
        <div
            className={`bg-[#f7f7f7] ${flush ? '' : 'p-5 sm:p-6'} ${className}`}
        >
            {children}
        </div>
    )
}

/** A panel's title, an optional line under it, and controls on the right. */
export function PanelHeader({
    title,
    hint,
    aside,
}: {
    title: ReactNode
    hint?: ReactNode
    aside?: ReactNode
}) {
    return (
        <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
                <h3 className="text-[17px] font-medium text-neutral-900 sm:text-[19px]">{title}</h3>
                {hint && <p className="mt-0.5 text-[13px] text-neutral-600">{hint}</p>}
            </div>
            {aside}
        </div>
    )
}
