import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { LOCATION_TONE, findLocation, useFitnessLocations } from '../../lib/fitnessLocations'

// index.css squares off rounded-full, so the round shapes here set their own radius.
const PILL = 'inline-block max-w-full truncate rounded-[999px] px-2 text-[11px] font-medium leading-5'

/**
 * Where a planner item is done, for its card: the location's name on its
 * colour. An item with none yet says so, once there are locations to choose from.
 */
export function EntryLocation({ id, muted = false }: { id: string | null | undefined; muted?: boolean }) {
    const locations = useFitnessLocations()
    const location = findLocation(locations, id)
    if (!locations.length) return null
    if (!location)
        return <span className={`${PILL} text-neutral-600 outline-dashed outline-1 -outline-offset-1 outline-neutral-400`}>No location</span>
    return (
        <span
            title={location.name}
            className={`${PILL} text-white ${muted ? 'opacity-50' : ''}`}
            style={{ background: LOCATION_TONE[location.color].hex }}
        >
            {location.name}
        </span>
    )
}

/**
 * Pick one of the user's locations. With none made yet, points at the settings.
 * On phones it's one row (the chosen place and "Change") until tapped, so the
 * list doesn't push the session itself off the screen.
 */
export function LocationPicker({
    value,
    onChange,
    disabled = false,
    children,
}: {
    value: string | null | undefined
    onChange: (id: string) => void
    disabled?: boolean
    /** More to do with the choice, under it. On phones it waits until the row is tapped. */
    children?: ReactNode
}) {
    const locations = useFitnessLocations()
    // Phones: 'shut' is the one row; picking a place folds the list but keeps what's under it.
    const [phone, setPhone] = useState<'shut' | 'open' | 'picked'>('shut')
    const chosen = findLocation(locations, value)
    if (!locations.length)
        return (
            <Link to="/profile#fitness" className="self-start text-[13px] text-neutral-600 underline underline-offset-2 hover:text-neutral-900">
                Add your locations in settings
            </Link>
        )
    return (
        <div className="flex flex-col gap-2">
            {phone !== 'open' && (
                <button
                    type="button"
                    aria-expanded={false}
                    aria-label={chosen ? `Location: ${chosen.name}. Change` : 'Choose a location'}
                    disabled={disabled}
                    onClick={() => setPhone('open')}
                    className="flex h-11 w-full items-center gap-2 bg-[#f4f4f4] px-3 text-left disabled:opacity-50 sm:hidden"
                >
                    {chosen && (
                        <span
                            aria-hidden="true"
                            className="h-2.5 w-2.5 shrink-0 rounded-[50%]"
                            style={{ background: LOCATION_TONE[chosen.color].hex }}
                        />
                    )}
                    <span className="min-w-0 flex-1 truncate">{chosen?.name ?? 'Choose a location'}</span>
                    <span className="text-[13px] text-neutral-600">{chosen ? 'Change' : <i className="fa-solid fa-chevron-down text-[11px]" aria-hidden="true" />}</span>
                </button>
            )}
            <div role="group" aria-label="Location" className={`${phone === 'open' ? 'flex' : 'hidden sm:flex'} flex-wrap gap-1`}>
                {locations.map((l) => {
                    const on = l._id === value
                    return (
                        <button
                            key={l._id}
                            type="button"
                            aria-pressed={on}
                            disabled={disabled}
                            onClick={() => {
                                setPhone('picked')
                                onChange(l._id)
                            }}
                            className={`flex h-11 min-w-0 max-w-full items-center gap-2 px-3 disabled:opacity-50 ${on ? 'bg-neutral-900 font-medium text-white' : 'bg-[#f4f4f4] hover:bg-[#ebebeb]'}`}
                        >
                            <span
                                aria-hidden="true"
                                className="h-2.5 w-2.5 shrink-0 rounded-[50%]"
                                style={{ background: LOCATION_TONE[l.color].hex }}
                            />
                            <span className="truncate">{l.name}</span>
                        </button>
                    )
                })}
            </div>
            {children && <div className={phone === 'shut' ? 'hidden sm:block' : ''}>{children}</div>}
        </div>
    )
}
