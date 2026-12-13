import { useEffect, useRef, useState } from 'react'

/** Slide a tab row sideways so its current tab is in view, without moving the page. */
export function revealActive(row: HTMLElement | null, active: HTMLElement | null) {
    if (!row || !active || row.scrollWidth <= row.clientWidth) return
    const left = active.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft
    if (left < row.scrollLeft || left + active.offsetWidth > row.scrollLeft + row.clientWidth) {
        row.scrollLeft = Math.max(0, left - (row.clientWidth - active.offsetWidth) / 2)
    }
}

interface TabsProps {
    tabs: string[]
    value?: string
    defaultTab?: string
    onChange?: (tab: string) => void
    className?: string
}

export default function Tabs({ tabs, value, defaultTab, onChange, className = '' }: TabsProps) {
    const isControlled = value !== undefined
    const [internal, setInternal] = useState(defaultTab ?? tabs[0])
    const active = isControlled ? value : internal
    const rowRef = useRef<HTMLDivElement>(null)
    useEffect(() => {
        revealActive(rowRef.current, rowRef.current?.querySelector<HTMLElement>('[aria-selected="true"]') ?? null)
    }, [active])

    function select(tab: string) {
        if (!isControlled) setInternal(tab)
        onChange?.(tab)
    }

    // AdminLife 3.0: a grey track with the current one on white — an in-page switch, no rule.
    return (
        <div
            ref={rowRef}
            role="tablist"
            className={`inline-flex max-w-full overflow-x-auto bg-[#f4f4f4] p-[3px] scrollbar-none ${className}`}
        >
            {tabs.map((tab) => {
                const selected = tab === active
                return (
                    <button
                        key={tab}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => select(tab)}
                        className={[
                            'h-[38px] shrink-0 whitespace-nowrap px-4 transition-colors duration-150',
                            selected ? 'bg-white font-medium text-neutral-900' : 'text-neutral-600 hover:text-neutral-900',
                        ].join(' ')}
                    >
                        {tab}
                    </button>
                )
            })}
        </div>
    )
}
