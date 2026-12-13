import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Drawer from '../Drawer'
import Button from '../Button'
import { FIELD_LABEL } from '../fieldStyles'
import { Segmented } from '../Blok'
import { formatGoal, formatWalkKm, libraryTitle, PART_HOURS, SLOT_TIMES, walkEstimate } from '../../lib/walking'
import { formatDateShort } from '../../lib/calendar'
import { DAY_PARTS, type DayPart } from '../../lib/yourDay'
import { assignLibraryItem, type Walk, type WalkLibraryItem } from '../../services/walks'

const PART_LABEL: Record<DayPart, string> = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' }

/** Put a saved route on a day in a part of the day (chosen here), or start a new walk. */
export default function LibraryPicker({
    open,
    part,
    date,
    items,
    weightKg,
    onClose,
    onAssigned,
}: {
    open: boolean
    /** The part picked when it opens; changeable inside. */
    part: DayPart
    date: string
    items: WalkLibraryItem[]
    weightKg: number | null
    onClose: () => void
    onAssigned: (walk: Walk) => void
}) {
    const navigate = useNavigate()
    const [chosen, setChosen] = useState<DayPart>(part)
    // Walks have no start time: the part's anchor just files it in that part.
    const time = SLOT_TIMES[chosen]
    const [busyId, setBusyId] = useState<string | null>(null)
    const [error, setError] = useState('')

    // Each time it opens: start on the given part, clear any old error.
    const [wasOpen, setWasOpen] = useState(false)
    if (open !== wasOpen) {
        setWasOpen(open)
        if (open) {
            setChosen(part)
            setError('')
        }
    }

    async function assign(item: WalkLibraryItem) {
        setBusyId(item._id)
        setError('')
        try {
            onAssigned(await assignLibraryItem(item._id, date, time))
            onClose()
        } catch {
            setError('Couldn’t add that walk. Check your connection and try again.')
        } finally {
            setBusyId(null)
        }
    }

    return (
        <Drawer open={open} onClose={onClose} size="lg" title={`Add a walk · ${formatDateShort(date)}`}>
            <div className="flex flex-col gap-5">
                <div className="flex flex-col gap-2">
                    <Segmented label="Part of the day" value={chosen} onChange={setChosen} options={DAY_PARTS.map((p) => ({ value: p, label: PART_LABEL[p] }))} />
                    <p className="text-sm text-neutral-600">Any time {PART_HOURS[chosen].toLowerCase()}.</p>
                </div>

                {error && (
                    <p role="alert" className="rounded-xl bg-red-50/70 p-4 text-sm text-neutral-800">
                        {error}
                    </p>
                )}

                <div className="flex flex-col gap-2">
                    <span className={FIELD_LABEL}>From your routes</span>
                    {items.length === 0 ? (
                        <p className="rounded-xl bg-neutral-50 px-4 py-3 text-sm text-neutral-600">Nothing here yet. Make a walk and it’ll be kept for next time.</p>
                    ) : (
                        <ul className="divide-y divide-[#ededed] rounded-xl border border-neutral-200">
                            {items.map((item) => {
                                const e = walkEstimate(item, weightKg)
                                return (
                                    <li key={item._id}>
                                        <button
                                            type="button"
                                            disabled={busyId !== null}
                                            onClick={() => void assign(item)}
                                            className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2.5 text-left hover:bg-neutral-50 disabled:opacity-50"
                                        >
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate text-[15px] text-neutral-900">{libraryTitle(item)}</span>
                                                <span className="nums block truncate text-[13px] text-neutral-500">
                                                    {[e ? formatWalkKm(e.distanceM) : null, formatGoal(item.goal), item.route ? null : 'No route yet'].filter(Boolean).join(' · ')}
                                                </span>
                                            </span>
                                            <i className={`fa-solid ${busyId === item._id ? 'fa-spinner fa-spin' : 'fa-plus'} shrink-0 text-xs text-neutral-500`} aria-hidden="true" />
                                        </button>
                                    </li>
                                )
                            })}
                        </ul>
                    )}
                </div>

                <Button
                    variant="secondary"
                    fullWidth
                    icon="fa-solid fa-map-location-dot"
                    onClick={() => navigate(`/walking/new?date=${date}&time=${time}`)}
                >
                    Create a new walk
                </Button>
            </div>
        </Drawer>
    )
}
