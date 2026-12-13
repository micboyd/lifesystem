/**
 * A small run of mutually exclusive pills — the compact filter that sits in a
 * card header, where the full `Tabs` bar would be too loud and a dropdown would
 * hide the options behind a tap.
 *
 * Values are generic so callers keep their own union types instead of casting
 * strings back out of it.
 */
export default function PillToggle<T extends string | number>({
    options,
    value,
    onChange,
    label,
    className = '',
}: {
    options: { value: T; label: string }[]
    value: T
    onChange: (value: T) => void
    /** Names the group for screen readers, e.g. "Chart metric". */
    label: string
    className?: string
}) {
    return (
        <div role="group" aria-label={label} className={`inline-flex max-w-full flex-wrap bg-[#f4f4f4] p-[3px] ${className}`}>
            {options.map((option) => {
                const on = option.value === value
                return (
                    <button
                        key={option.value}
                        type="button"
                        aria-pressed={on}
                        onClick={() => onChange(option.value)}
                        className={`h-[38px] px-3.5 transition-colors ${
                            on ? 'bg-white font-medium text-neutral-900' : 'text-neutral-600 hover:text-neutral-900'
                        }`}
                    >
                        {option.label}
                    </button>
                )
            })}
        </div>
    )
}
