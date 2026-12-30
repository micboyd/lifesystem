import { useId, useState, type ReactNode } from 'react'
import Input from '../Input'
import { FIELD_LABEL } from '../fieldStyles'
import type { RepEffort } from '../../types'

/**
 * The fields of one effort — the work, or the recovery after it. Only the ones
 * in use take up room; the rest wait as "+ Pace" buttons underneath.
 */

type FieldKey = Exclude<keyof RepEffort, 'do'>

const FIELDS: { key: FieldKey; label: string; placeholder?: string }[] = [
    { key: 'seconds', label: 'Time' },
    { key: 'metres', label: 'Distance' },
    { key: 'count', label: 'Count', placeholder: '15' },
    { key: 'effort', label: 'Effort', placeholder: 'Easy' },
    { key: 'speed', label: 'Speed', placeholder: '7.0 km/h' },
    { key: 'pace', label: 'Pace', placeholder: '6:30/km' },
    { key: 'incline', label: 'Incline', placeholder: '1%' },
    { key: 'note', label: 'Note', placeholder: 'Each side' },
]

/** The datalists the editor renders once, for the browser's own suggestions. */
export const SUGGEST_DO = 'conditioning-suggest-do'
export const SUGGEST_EFFORT = 'conditioning-suggest-effort'

/** A positive decimal, kept as typed so "0." survives on the way to "0.5". */
export function DecimalInput({
    value,
    onChange,
    label,
    className = 'w-24',
    placeholder,
}: {
    value?: number
    onChange: (n: number | undefined) => void
    label: string
    className?: string
    placeholder?: string
}) {
    const [text, setText] = useState(value === undefined ? '' : String(value))
    return (
        <Input
            aria-label={label}
            inputMode="decimal"
            placeholder={placeholder}
            wrapperClassName={className}
            value={text}
            onChange={(e) => {
                const t = e.target.value.replace(',', '.')
                if (!/^\d*\.?\d*$/.test(t)) return
                setText(t)
                const n = Number(t)
                onChange(n > 0 ? n : undefined)
            }}
        />
    )
}

function WholeInput({
    value,
    onChange,
    label,
    placeholder,
    id,
}: {
    value: number
    onChange: (n: number) => void
    label: string
    placeholder?: string
    id?: string
}) {
    return (
        <Input
            id={id}
            aria-label={label}
            inputMode="numeric"
            placeholder={placeholder}
            wrapperClassName="w-14"
            className="!px-2 text-center tabular-nums"
            value={value || ''}
            onFocus={(e) => e.target.select()}
            onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, '').slice(0, 5)))}
        />
    )
}

function TimeField({ value = 0, of, onChange }: { value?: number; of: string; onChange: (s?: number) => void }) {
    const min = Math.floor(value / 60)
    const sec = value % 60
    // 90 typed into seconds simply becomes 1 min 30.
    const set = (m: number, s: number) => onChange(m * 60 + s || undefined)
    return (
        <div className="flex items-center gap-1.5 text-[13px] text-neutral-600">
            <WholeInput label={`${of} minutes`} placeholder="0" value={min} onChange={(m) => set(m, sec)} />
            min
            <WholeInput label={`${of} seconds`} placeholder="0" value={sec} onChange={(s) => set(min, s)} />
            sec
        </div>
    )
}

function DistanceField({ value, of, onChange }: { value?: number; of: string; onChange: (m?: number) => void }) {
    const [km, setKm] = useState((value ?? 0) >= 1000)
    const toMetres = (n: number | undefined, inKm: boolean) => (n ? Math.round(inKm ? n * 1000 : n) : undefined)
    return (
        <div className="flex items-center gap-1.5">
            <DecimalInput
                // A new unit is a new number to show.
                key={km ? 'km' : 'm'}
                label={`${of} distance in ${km ? 'kilometres' : 'metres'}`}
                className="w-20"
                placeholder={km ? '5' : '400'}
                value={value === undefined ? undefined : km ? value / 1000 : value}
                onChange={(n) => onChange(toMetres(n, km))}
            />
            <div role="group" aria-label={`${of} distance unit`} className="flex bg-[#ebebeb] p-[3px]">
                {[false, true].map((inKm) => (
                    <button
                        key={String(inKm)}
                        type="button"
                        aria-pressed={km === inKm}
                        onClick={() => setKm(inKm)}
                        className={`h-[38px] min-w-9 px-2 text-[13px] lg:h-[34px] ${km === inKm ? 'bg-white font-medium text-neutral-900' : 'text-neutral-600'}`}
                    >
                        {inKm ? 'km' : 'm'}
                    </button>
                ))}
            </div>
        </div>
    )
}

function Labelled({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
    return (
        <div className={`flex flex-col gap-1.5 ${wide ? 'w-full' : ''}`}>
            <span className={FIELD_LABEL}>{label}</span>
            {children}
        </div>
    )
}

export default function EffortFields({
    effort,
    onChange,
    label,
    placeholder,
    aside,
    autoFocus,
}: {
    effort: RepEffort
    onChange: (next: RepEffort) => void
    /** "What" or "Recovery": the name field's label. */
    label: string
    placeholder: string
    /** Controls at the end of the name row. */
    aside?: ReactNode
    autoFocus?: boolean
}) {
    const id = useId()
    // Time is always offered; anything else shows once it's used or asked for.
    const [open, setOpen] = useState<FieldKey[]>(() => ['seconds', ...FIELDS.map((f) => f.key).filter((k) => effort[k])])
    const of = effort.do.trim() || label
    const set = (key: FieldKey, value: string | number | undefined) => onChange({ ...effort, [key]: value })

    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-end gap-2">
                <Input
                    id={id}
                    label={label}
                    list={SUGGEST_DO}
                    autoFocus={autoFocus}
                    autoComplete="off"
                    placeholder={placeholder}
                    wrapperClassName="min-w-0 flex-1"
                    value={effort.do}
                    onChange={(e) => onChange({ ...effort, do: e.target.value })}
                />
                {aside}
            </div>
            <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
                {FIELDS.filter((f) => open.includes(f.key)).map((f) => (
                    <Labelled key={f.key} label={f.label} wide={f.key === 'note'}>
                        {f.key === 'seconds' ? (
                            <TimeField of={of} value={effort.seconds} onChange={(v) => set('seconds', v)} />
                        ) : f.key === 'metres' ? (
                            <DistanceField of={of} value={effort.metres} onChange={(v) => set('metres', v)} />
                        ) : f.key === 'count' ? (
                            <WholeInput
                                label={`${of} count`}
                                placeholder={f.placeholder}
                                value={effort.count ?? 0}
                                onChange={(n) => set('count', n || undefined)}
                            />
                        ) : (
                            <Input
                                aria-label={`${of} ${f.label.toLowerCase()}`}
                                autoComplete="off"
                                list={f.key === 'effort' ? SUGGEST_EFFORT : undefined}
                                placeholder={f.placeholder}
                                wrapperClassName={f.key === 'note' ? 'w-full' : f.key === 'effort' ? 'w-44' : 'w-28'}
                                value={effort[f.key] ?? ''}
                                onChange={(e) => set(f.key, e.target.value)}
                            />
                        )}
                    </Labelled>
                ))}
            </div>
            <div className="-my-1 flex flex-wrap gap-x-4">
                {FIELDS.filter((f) => !open.includes(f.key)).map((f) => (
                    <button
                        key={f.key}
                        type="button"
                        aria-label={`Add ${f.label.toLowerCase()} to ${of}`}
                        onClick={() => setOpen((o) => [...o, f.key])}
                        className="min-h-9 text-[13px] text-neutral-600 hover:text-neutral-900 hover:underline"
                    >
                        + {f.label}
                    </button>
                ))}
            </div>
        </div>
    )
}
