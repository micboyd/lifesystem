import { useState } from 'react'
import { BLOCK_NAME_MAX, BLOCK_NOTE_MAX, blockDatesError } from '../../lib/blocks'
import { saveBlock } from '../../services/blocks'
import { CALENDAR_COLORS, CALENDAR_COLOR_CLASSES } from '../../types'
import type { Block, CalendarColor } from '../../types'
import Button from '../Button'
import DatePicker from '../DatePicker'
import Drawer from '../Drawer'
import Input from '../Input'
import Textarea from '../Textarea'
import { FIELD_LABEL } from '../fieldStyles'

interface Props {
    /** The block to edit, or the dates a new one starts with. Null: closed. */
    target: { kind: 'edit'; block: Block } | { kind: 'new'; startDate: string; endDate: string } | null
    onClose: () => void
    onSaved: () => void
}

export default function BlockEditor({ target, onClose, onSaved }: Props) {
    const [name, setName] = useState('')
    const [dates, setDates] = useState({ startDate: '', endDate: '' })
    const [color, setColor] = useState<CalendarColor>('neutral')
    const [note, setNote] = useState('')
    const [error, setError] = useState('')
    const [saving, setSaving] = useState(false)

    // Fill the form each time it opens; it keeps its values while the drawer slides shut.
    const [filled, setFilled] = useState<Props['target']>(null)
    if (target && target !== filled) {
        const block = target.kind === 'edit' ? target.block : null
        const { startDate, endDate } = target.kind === 'edit' ? target.block : target
        setFilled(target)
        setName(block?.name ?? '')
        setDates({ startDate, endDate })
        setColor(block?.color ?? 'neutral')
        setNote(block?.note ?? '')
        setError('')
    }

    async function save() {
        const problem = !name.trim()
            ? 'Give the block a name.'
            : !dates.startDate || !dates.endDate
              ? 'Pick a first and last day.'
              : blockDatesError(dates)
        if (problem) return setError(problem)
        setSaving(true)
        setError('')
        try {
            await saveBlock({ name: name.trim(), ...dates, color, note: note.trim() || undefined }, target?.kind === 'edit' ? target.block.id : undefined)
            onSaved()
        } catch (err) {
            // A clash comes back naming the block it overlaps.
            const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
            setError(message ?? 'Could not save the block.')
        } finally {
            setSaving(false)
        }
    }

    return (
        <Drawer
            open={!!target}
            onClose={onClose}
            size="xl"
            title={filled?.kind === 'edit' ? 'Edit block' : 'New block'}
            footer={
                <>
                    <Button variant="ghost" onClick={onClose} disabled={saving}>
                        Cancel
                    </Button>
                    <Button onClick={save} disabled={saving}>
                        {saving ? 'Saving…' : 'Save'}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-5">
                <Input
                    id="block-name"
                    label="Name"
                    value={name}
                    maxLength={BLOCK_NAME_MAX}
                    placeholder="Rugby and running base"
                    onChange={(e) => setName(e.target.value)}
                />
                <div className="flex flex-col gap-1.5">
                    <span className={FIELD_LABEL}>First and last day</span>
                    <DatePicker
                        mode="range"
                        value={dates.startDate ? { start: dates.startDate, end: dates.endDate } : null}
                        onChange={(v) => {
                            const range = v && typeof v === 'object' && 'start' in v ? v : null
                            setDates({ startDate: range?.start ?? '', endDate: range?.end ?? '' })
                        }}
                    />
                </div>
                <div className="flex flex-col gap-2">
                    <span className={FIELD_LABEL}>Colour</span>
                    <div className="flex flex-wrap gap-2.5">
                        {CALENDAR_COLORS.map((c) => (
                            <button
                                key={c}
                                type="button"
                                onClick={() => setColor(c)}
                                aria-label={c}
                                aria-pressed={color === c}
                                className={`h-8 w-8 rounded-full ${CALENDAR_COLOR_CLASSES[c].dot} ${color === c ? 'ring-2 ring-neutral-900 ring-offset-2' : ''}`}
                            />
                        ))}
                    </div>
                </div>
                <Textarea
                    id="block-note"
                    label="Note"
                    rows={4}
                    value={note}
                    maxLength={BLOCK_NOTE_MAX}
                    placeholder="Optional"
                    onChange={(e) => setNote(e.target.value)}
                />
                {error && (
                    <p role="alert" className="text-xs text-red-600">
                        {error}
                    </p>
                )}
            </div>
        </Drawer>
    )
}
