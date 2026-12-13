import type { ElementType, ReactNode } from 'react'
import { Link } from 'react-router-dom'

interface CardProps {
    children: ReactNode
    className?: string
}

interface CardRootProps extends CardProps {
    /** Element to render as (e.g. "div", "section", "article"). Defaults to "div". */
    as?: ElementType
    /**
     * Drop the default `p-6` padding for full-bleed, sectioned cards that supply
     * their own headers/footers/rows (e.g. a colored header bar). Pair with
     * `overflow-hidden` so the contents clip to the rounded corners.
     */
    flush?: boolean
    /**
     * Lift-and-shadow on hover. On by default; pass `false` for large or densely
     * interactive cards (e.g. a calendar grid) where hovering the contents
     * shouldn't animate the whole card.
     */
    hover?: boolean
}

export function Card({
    as: Tag = 'div',
    children,
    className = '',
    flush = false,
    hover = true,
}: CardRootProps) {
    // AdminLife 3.0: no rules. A section is a pale grey panel; `flush` drops the
    // padding for sections that bring their own rows; `hover` is kept for the API only.
    void hover
    const base = `bg-[#f7f7f7] ${flush ? '' : 'p-5 sm:p-6'}`
    return <Tag className={`${base} ${className}`}>{children}</Tag>
}

export function CardHeader({ children, className = '' }: CardProps) {
    return <div className={`mb-4 ${className}`}>{children}</div>
}

export function CardTitle({ children, className = '' }: CardProps) {
    return (
        <h3 className={`text-[17px] font-medium text-neutral-900 sm:text-[19px] ${className}`}>
            {children}
        </h3>
    )
}

interface CardActionProps extends CardProps {
    to: string
    /** Optional router state to pass through to the destination. */
    state?: unknown
}

/**
 * The standard header action for widget-style cards: a quiet label with a
 * trailing arrow that darkens on hover. Keeps every card's "go to the full
 * page" affordance identical.
 */
export function CardAction({ to, state, children, className = '' }: CardActionProps) {
    return (
        <Link
            to={to}
            state={state}
            className={`label-caps inline-flex h-11 shrink-0 items-center gap-1.5 text-[11px] text-neutral-900 transition-colors hover:text-black ${className}`}
        >
            {children} ›
        </Link>
    )
}

export function CardBody({ children, className = '' }: CardProps) {
    return <div className={`text-[15px] leading-6 text-neutral-600 ${className}`}>{children}</div>
}

export function CardFooter({ children, className = '' }: CardProps) {
    return <div className={`mt-6 ${className}`}>{children}</div>
}
