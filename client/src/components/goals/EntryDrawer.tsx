import { useState, type FormEvent } from 'react'
import Drawer from '../Drawer'
import Button from '../Button'
import Input from '../Input'
import DatePicker from '../DatePicker'
import { useToast } from '../../context/ToastContext'
import { formatDateShort, todayKey } from '../../lib/calendar'
import { addGoalEntry, deleteGoalEntry } from '../../services/goals'
import type { Goal } from '../../types'

interface Props {
    open: boolean
    goalId: string
    title: string
    unit: string
    entries: { date: string; value: number; note?: string }[]
    onClose: () => void
    onSaved: (goal: Goal) => void
}

/**
 * A number goal's running total on a day, such as £ raised so far. One entry
 * a day: saving a day that has one replaces it.
 */
export default function EntryDrawer({
    open,
    goalId,
    title,
    unit,
    entries,
    onClose,
    onSaved,
}: Props) {
    const toast = useToast()
    const [date, setDate] = useState(todayKey())
    const [value, setValue] = useState('')
    const [note, setNote] = useState('')
    const [saving, setSaving] = useState(false)
    const latest = [...entries].sort((a, b) => b.date.localeCompare(a.date))

    async function submit(e: FormEvent) {
        e.preventDefault()
        const n = Number(value)
        if (!value.trim() || !Number.isFinite(n)) {
            toast.error(`Enter the total so far, in ${unit}`)
            return
        }
        setSaving(true)
        try {
            onSaved(
                await addGoalEntry(goalId, {
                    date,
                    value: n,
                    ...(note.trim() ? { note: note.trim() } : {}),
                })
            )
            setValue('')
            setNote('')
            onClose()
        } catch {
            toast.error('Could not save that entry')
        } finally {
            setSaving(false)
        }
    }

    async function remove(day: string) {
        try {
            onSaved(await deleteGoalEntry(goalId, day))
        } catch {
            toast.error('Could not remove that entry')
        }
    }

    return (
        <Drawer
            open={open}
            onClose={onClose}
            eyebrow="Add entry"
            title={title}
            footer={
                <Button type="submit" form="goal-entry" disabled={saving} className="w-full">
                    Save entry
                </Button>
            }
        >
            <form id="goal-entry" onSubmit={submit} className="flex flex-col gap-5">
                <div className="flex flex-col gap-1.5">
                    <span className="text-[13px] font-medium text-neutral-700">Date</span>
                    <DatePicker
                        value={date}
                        onChange={(v) => typeof v === 'string' && setDate(v)}
                    />
                </div>
                <Input
                    label={`Total so far (${unit})`}
                    type="number"
                    step="any"
                    inputMode="decimal"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    hint="The running total on that day, not the change."
                />
                <Input
                    label="Note"
                    placeholder="Optional"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                />
            </form>
            {latest.length > 0 && (
                <div className="mt-8 border-t border-hairline pt-5">
                    <span className="text-[13px] font-medium text-neutral-700">Entries</span>
                    <ul className="mt-2 flex flex-col">
                        {latest.map((x) => (
                            <li
                                key={x.date}
                                className="flex min-h-11 items-center gap-3 border-b border-hairline text-[14px]"
                            >
                                <span className="w-24 shrink-0 text-neutral-600">
                                    {formatDateShort(x.date)}
                                </span>
                                <span className="font-medium tabular-nums">
                                    {x.value.toLocaleString('en-GB')} {unit}
                                </span>
                                <span className="min-w-0 flex-1 truncate text-neutral-500">
                                    {x.note}
                                </span>
                                <button
                                    type="button"
                                    aria-label={`Remove the entry for ${formatDateShort(x.date)}`}
                                    onClick={() => void remove(x.date)}
                                    className="grid h-11 w-9 shrink-0 place-items-center text-neutral-500 hover:text-neutral-900"
                                >
                                    <i
                                        className="fa-solid fa-xmark text-[13px]"
                                        aria-hidden="true"
                                    />
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </Drawer>
    )
}
