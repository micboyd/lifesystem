import { Segmented } from './Blok'
import { FIELD_LABEL } from './fieldStyles'
import { WORKOUT_LEVELS, type WorkoutLevel } from '../types'

export const LEVEL_LABELS: Record<WorkoutLevel, string> = {
    easy: 'Easy',
    moderate: 'Moderate',
    hard: 'Hard',
}

/** Bars filled, ink and wash per level — the same greens/ambers/reds as Tag. */
const LEVEL_LOOK: Record<WorkoutLevel, { bars: number; ink: string; wash: string }> = {
    easy: { bars: 1, ink: '#2f5a44', wash: '#e3ebe6' },
    moderate: { bars: 2, ink: '#7a4e14', wash: '#f4e9da' },
    hard: { bars: 3, ink: '#8e3b46', wash: '#f2e4e6' },
}
const BAR_HEIGHTS = [4, 7, 10]

/**
 * How hard a workout is: three rising bars (one, two or all three filled) and
 * the word, tinted green, amber or red. `muted` greys it for done or skipped
 * items. Nothing when no level is set.
 */
export function LevelBadge({
    level,
    muted = false,
    compact = false,
}: {
    level?: WorkoutLevel | null
    muted?: boolean
    /** Phones show the bars only, so a row's title keeps its room. */
    compact?: boolean
}) {
    if (!level) return null
    const look = LEVEL_LOOK[level]
    return (
        <span
            className="inline-flex h-5 shrink-0 items-center gap-1.5 px-1.5 text-[11px] font-medium leading-none"
            style={{ background: muted ? '#f4f4f4' : look.wash, color: muted ? '#737373' : look.ink }}
            title={`Level: ${LEVEL_LABELS[level]}`}
        >
            <span className="flex items-end gap-[2px]" aria-hidden="true">
                {BAR_HEIGHTS.map((h, i) => (
                    <span
                        key={h}
                        className="block w-[3px]"
                        style={{ height: h, background: 'currentColor', opacity: i < look.bars ? 1 : 0.25 }}
                    />
                ))}
            </span>
            <span className={compact ? 'sr-only sm:not-sr-only' : undefined}>
                {LEVEL_LABELS[level]}
            </span>
        </span>
    )
}

/** The libraries' Level column uses the same badge. */
export const LevelTag = LevelBadge

/** Form field: None / Easy / Moderate / Hard. */
export function LevelInput({
    value,
    onChange,
}: {
    value: WorkoutLevel | null
    onChange: (v: WorkoutLevel | null) => void
}) {
    return (
        <div className="flex flex-col gap-1.5">
            <span className={FIELD_LABEL}>Level</span>
            <Segmented
                label="Level"
                value={value ?? ''}
                onChange={(v) => onChange(v === '' ? null : v)}
                options={[
                    { value: '', label: 'None' },
                    ...WORKOUT_LEVELS.map((l) => ({ value: l, label: LEVEL_LABELS[l] })),
                ]}
            />
        </div>
    )
}
