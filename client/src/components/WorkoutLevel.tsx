import { Segmented, Tag } from './Blok'
import { FIELD_LABEL } from './fieldStyles'
import { WORKOUT_LEVELS, type WorkoutLevel } from '../types'

export const LEVEL_LABELS: Record<WorkoutLevel, string> = {
    easy: 'Easy',
    moderate: 'Moderate',
    hard: 'Hard',
}

const LEVEL_TONES = { easy: 'good', moderate: 'warn', hard: 'bad' } as const

/** A small coloured tag: Easy (green), Moderate (amber), Hard (red). Nothing when unset. */
export function LevelTag({ level }: { level?: WorkoutLevel | null }) {
    if (!level) return null
    return <Tag tone={LEVEL_TONES[level]}>{LEVEL_LABELS[level]}</Tag>
}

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
