import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Card, CardHeader, CardTitle, CardBody } from '../Card'
import Input from '../Input'
import Button from '../Button'
import Alert from '../Alert'
import ConfirmModal from '../ConfirmModal'
import {
    LOCATION_TONE,
    addLocation,
    removeLocation,
    saveLocation,
    useFitnessLocations,
} from '../../lib/fitnessLocations'
import {
    FITNESS_LOCATION_COLORS,
    MAX_FITNESS_LOCATIONS,
    type FitnessLocation,
    type FitnessLocationColor,
} from '../../types'

function Colours({ value, onChange }: { value: FitnessLocationColor; onChange: (c: FitnessLocationColor) => void }) {
    return (
        <div role="group" aria-label="Colour" className="flex flex-wrap gap-2">
            {FITNESS_LOCATION_COLORS.map((c) => (
                <button
                    key={c}
                    type="button"
                    aria-label={LOCATION_TONE[c].name}
                    aria-pressed={c === value}
                    title={LOCATION_TONE[c].name}
                    onClick={() => onChange(c)}
                    className={`grid h-7 w-7 place-items-center rounded-[50%] ${c === value ? 'ring-2 ring-neutral-900 ring-offset-2' : ''}`}
                    style={{ background: LOCATION_TONE[c].hex }}
                >
                    {c === value && <i className="fa-solid fa-check text-[10px] text-white" aria-hidden="true" />}
                </button>
            ))}
        </div>
    )
}

/** One saved location: rename on blur, recolour on tap, delete. */
function LocationRow({
    location,
    onSave,
    onDelete,
}: {
    location: FitnessLocation
    onSave: (fields: Partial<Pick<FitnessLocation, 'name' | 'color'>>) => void
    onDelete: () => void
}) {
    const [name, setName] = useState(location.name)
    return (
        <li className="flex flex-col gap-3 bg-white p-3">
            <div className="flex items-center gap-3">
                <Input
                    wrapperClassName="min-w-0 flex-1"
                    aria-label="Location name"
                    value={name}
                    maxLength={40}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={() => {
                        const next = name.trim()
                        if (!next) setName(location.name)
                        else if (next !== location.name) onSave({ name: next })
                    }}
                />
                <button
                    type="button"
                    aria-label={`Delete ${location.name}`}
                    onClick={onDelete}
                    className="grid h-11 w-9 shrink-0 place-items-center text-neutral-500 hover:text-red-600"
                >
                    <i className="fa-solid fa-trash-can text-xs" aria-hidden="true" />
                </button>
            </div>
            <Colours value={location.color} onChange={(color) => onSave({ color })} />
        </li>
    )
}

/** Fitness settings: where you train. Each change saves as it's made. */
export default function FitnessSettingsCard() {
    const locations = useFitnessLocations()
    const [name, setName] = useState('')
    // Null until picked: a new location takes the first colour not in use.
    const [picked, setPicked] = useState<FitnessLocationColor | null>(null)
    const color =
        picked ?? FITNESS_LOCATION_COLORS.find((c) => !locations.some((l) => l.color === c)) ?? FITNESS_LOCATION_COLORS[0]
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const [deleting, setDeleting] = useState<FitnessLocation | null>(null)
    // Arriving from the planner (/profile#fitness) scrolls here.
    const anchor = useRef<HTMLDivElement>(null)
    useEffect(() => {
        if (window.location.hash === '#fitness') anchor.current?.scrollIntoView({ block: 'start' })
    }, [])

    async function run(change: () => Promise<void>): Promise<boolean> {
        setError('')
        try {
            await change()
            return true
        } catch {
            setError('Could not save that. Please try again.')
            return false
        }
    }

    async function add(e: FormEvent) {
        e.preventDefault()
        if (!name.trim() || saving) return
        setSaving(true)
        if (await run(() => addLocation(name.trim(), color))) {
            setName('')
            setPicked(null)
        }
        setSaving(false)
    }

    return (
        <div ref={anchor} className="scroll-mt-20">
            <Card>
                <CardHeader>
                    <CardTitle>Fitness settings</CardTitle>
                </CardHeader>
                <CardBody>
                    <div className="flex flex-col gap-4">
                        <div>
                            <p className="text-sm font-medium text-neutral-700">Locations</p>
                            <p className="mt-1 text-[13px] text-neutral-500">
                                Where you train. Each planner item shows its location&apos;s name on this colour.
                            </p>
                        </div>
                        {error && <Alert variant="danger">{error}</Alert>}
                        {locations.length > 0 && (
                            <ul className="flex flex-col gap-2">
                                {locations.map((l) => (
                                    <LocationRow
                                        key={l._id}
                                        location={l}
                                        onSave={(fields) => void run(() => saveLocation(l._id, fields))}
                                        onDelete={() => setDeleting(l)}
                                    />
                                ))}
                            </ul>
                        )}
                        {locations.length >= MAX_FITNESS_LOCATIONS ? (
                            <p className="text-[13px] text-neutral-500">
                                That&apos;s all {MAX_FITNESS_LOCATIONS}. Delete one to add another.
                            </p>
                        ) : (
                            <form onSubmit={add} className="flex flex-col gap-3">
                                <div className="flex items-end gap-2">
                                    <Input
                                        wrapperClassName="min-w-0 flex-1"
                                        label="New location"
                                        placeholder="e.g. Newhaven"
                                        value={name}
                                        maxLength={40}
                                        onChange={(e) => setName(e.target.value)}
                                    />
                                    <Button type="submit" disabled={saving || !name.trim()}>
                                        Add
                                    </Button>
                                </div>
                                <Colours value={color} onChange={setPicked} />
                            </form>
                        )}
                    </div>
                </CardBody>
            </Card>
            <ConfirmModal
                open={deleting !== null}
                danger
                title={`Delete ${deleting?.name ?? 'location'}?`}
                message="Planner items there will be left without a location, including past ones."
                confirmLabel="Delete"
                onConfirm={() => {
                    if (deleting) void run(() => removeLocation(deleting._id))
                }}
                onClose={() => setDeleting(null)}
            />
        </div>
    )
}
