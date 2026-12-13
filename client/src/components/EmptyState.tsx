import type { ReactNode } from 'react'

interface EmptyStateProps {
    /** Font Awesome class string, e.g. "fa-regular fa-folder-open". */
    icon?: string
    title: string
    description?: string
    action?: ReactNode
    className?: string
}

export default function EmptyState({
    icon = 'fa-regular fa-folder-open',
    title,
    description,
    action,
    className = '',
}: EmptyStateProps) {
    void icon
    return (
        <div className={`bg-[#f4f4f4] px-5 py-8 ${className}`}>
            <h3 className="font-medium text-neutral-900">{title}</h3>
            {description && <p className="mt-1 max-w-[60ch] text-neutral-600">{description}</p>}
            {action && <div className="mt-4 flex flex-wrap gap-2">{action}</div>}
        </div>
    )
}
