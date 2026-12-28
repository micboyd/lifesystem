const WORDS = ['', 'Very easy', 'Easy', 'Easy', 'Steady', 'Steady', 'Hard', 'Hard', 'Very hard', 'Very hard', 'Flat out']

/** How hard a session felt, 1–10, in one tap. Tapping the chosen number clears it. */
export default function EffortPicker({
    value,
    onChange,
    disabled,
}: {
    value: number | null
    onChange: (v: number | null) => void
    disabled?: boolean
}) {
    return (
        <fieldset disabled={disabled} className="min-w-0">
            <legend className="flex w-full items-baseline justify-between text-[13px] font-medium text-neutral-700">
                How hard was it?
                <span className="font-normal text-neutral-600">{value ? WORDS[value] : '1 easy, 10 flat out'}</span>
            </legend>
            <div className="mt-1.5 grid grid-cols-5 gap-1 sm:grid-cols-10">
                {WORDS.slice(1).map((word, i) => {
                    const n = i + 1
                    return (
                        <button
                            key={n}
                            type="button"
                            aria-pressed={value === n}
                            aria-label={`${n} of 10, ${word.toLowerCase()}`}
                            onClick={() => onChange(value === n ? null : n)}
                            className={`h-11 transition-colors disabled:opacity-40 ${value === n ? 'bg-neutral-900 font-medium text-white' : 'bg-[#f4f4f4] text-neutral-900 hover:bg-[#ebebeb]'}`}
                        >
                            {n}
                        </button>
                    )
                })}
            </div>
        </fieldset>
    )
}
