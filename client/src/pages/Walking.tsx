import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import ModuleLayout from '../components/ModuleLayout'
import { BarButton, CAPS, DoneTick, PageHero, SectionTitle } from '../components/Blok'
import { LastTwelveWeeks, StepsByDay } from '../components/walking/StepsCharts'
import { useSteps } from '../components/dashboard/useSteps'
import ConfirmModal from '../components/ConfirmModal'
import Drawer from '../components/Drawer'
import DashboardDateNav from '../components/dashboard/DashboardDateNav'
import { SectionLoading } from '../components/dashboard/DashSection'
import { useWalks } from '../components/walking/useWalks'
import LibraryPicker from '../components/walking/LibraryPicker'
import Library, { type LibraryCategory } from '../components/Library'
import { bulkDeleteRoutes } from '../services/bulkDelete'
import { useAuth } from '../context/AuthContext'
import { addDays, todayKey } from '../lib/calendar'
import { partAt, type DayPart } from '../lib/yourDay'
import { PART_NAME, formatGoal, formatMinutes, formatWalkKm, libraryTitle, nextWalk, sortWalks, walkEstimate, walkPart, walkTitle } from '../lib/walking'
import { deleteWalk, listLibrary, setWalkDone, type Walk, type WalkLibraryItem } from '../services/walks'

/**
 * Walking, kept simple: a black stats box (today, 7-day and 30-day averages), the day's walks as one list (each
 * tagged with its part of the day), the last 12 weeks of steps, then saved
 * routes. The 7-day bar chart lives in a drawer. A walk is ticked off by hand: Garmin's step count is for the whole
 * day, not one walk.
 *
 * Figures use `.nums`, never `tabular-nums`, which switches to the mono face.
 */

const fmt = (n: number) => n.toLocaleString('en-GB')

function dateFromLink(raw: string | null): string {
    return raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : todayKey()
}

export default function Walking() {
    const [params] = useSearchParams()
    const [date, setDate] = useState(() => dateFromLink(params.get('date')))
    const { walks, failed, weightKg, upsert, remove } = useWalks(date)
    const [removing, setRemoving] = useState<Walk | null>(null)
    const [history, setHistory] = useState(false)
    const navigate = useNavigate()
    const [error, setError] = useState('')
    const stepGoal = useAuth().user?.settings?.stepGoal

    const open = (walk: Walk) => navigate(`/walking/${walk._id}`)
    const [library, setLibrary] = useState<WalkLibraryItem[] | null>(null)
    const [libraryFailed, setLibraryFailed] = useState(false)
    const [adding, setAdding] = useState(false)

    useEffect(() => {
        let live = true
        listLibrary()
            .then((items) => live && setLibrary(items))
            .catch(() => {
                if (!live) return
                setLibrary([])
                setLibraryFailed(true)
            })
        return () => {
            live = false
        }
    }, [])

    async function toggle(walk: Walk) {
        setError('')
        upsert({ ...walk, doneAt: walk.doneAt ? null : new Date().toISOString() })
        try {
            upsert(await setWalkDone(walk._id, !walk.doneAt))
        } catch {
            upsert(walk)
            setError('Couldn’t save that. Check your connection and try again.')
        }
    }

    async function removeWalk(walk: Walk) {
        setError('')
        remove(walk._id)
        try {
            await deleteWalk(walk._id)
        } catch {
            upsert(walk)
            setError('Couldn’t remove that walk. Check your connection and try again.')
        }
    }

    const sorted = useMemo(() => (walks ? sortWalks(walks) : null), [walks])
    const next = walks ? nextWalk(walks) : null
    const isToday = date === todayKey()
    const d = new Date()
    const defaultPart: DayPart = isToday ? partAt(d.getHours() * 60 + d.getMinutes()) : 'morning'

    const steps = useSteps(todayKey())
    const stepDays = steps.days ?? []
    const todaySteps = stepDays.find((x) => x.date === todayKey())?.steps ?? null
    // Averages use finished days only (the days before today), so a half-walked today doesn't drag them down.
    const averageOver = (n: number) => {
        const got = Array.from({ length: n }, (_, i) => addDays(todayKey(), -n + i))
            .map((day) => stepDays.find((x) => x.date === day)?.steps ?? null)
            .filter((x): x is number => x !== null)
        return got.length ? Math.round(got.reduce((x, y) => x + y, 0) / got.length) : null
    }
    const average7 = averageOver(7)
    const average30 = averageOver(30)
    const done = walks ? walks.filter((w) => w.doneAt).length : 0

    return (
        <ModuleLayout>
            <main className="px-5 pb-24 pt-5 sm:px-10 sm:pt-8">
                <PageHero
                    title="Walking"
                    phone
                    actions={
                        <>
                            <DashboardDateNav date={date} onChange={setDate} />
                            <BarButton solid onClick={() => setAdding(true)}>
                                Add walk
                            </BarButton>
                        </>
                    }
                />

                {stepDays.length > 0 && (
                    <section aria-labelledby="walk-stats" className="mt-6 bg-neutral-900 p-5 text-white sm:mt-8 sm:p-7">
                        <div className="flex items-baseline justify-between gap-4">
                            <h2 id="walk-stats" className={`${CAPS} text-neutral-400`}>
                                Stats
                            </h2>
                            <button type="button" onClick={() => setHistory(true)} className={`${CAPS} -my-3 h-11 text-neutral-300 hover:text-white`}>
                                Last 7 days ›
                            </button>
                        </div>
                        <dl className="mt-4 grid grid-cols-1 gap-6 sm:grid-cols-3 sm:gap-8">
                            <Stat
                                label="Today"
                                value={todaySteps}
                                note={
                                    todaySteps === null
                                        ? 'No steps from your watch yet today.'
                                        : stepGoal
                                          ? todaySteps >= stepGoal
                                              ? `Target of ${fmt(stepGoal)} hit.`
                                              : `${fmt(stepGoal - todaySteps)} to go to your ${fmt(stepGoal)} target.`
                                          : 'Steps so far today.'
                                }
                            />
                            <Stat label="7-day average" value={average7} />
                            <Stat label="Monthly average" value={average30} />
                        </dl>
                    </section>
                )}

                {(failed || error) && (
                    <p role="alert" className="mt-8 bg-[#f3e1d9] p-4 text-[#8a3b1e]">
                        {error || 'Couldn’t load your walks. Check your connection and try again.'}
                    </p>
                )}

                <section aria-labelledby="walks-day" className="mt-10 sm:mt-12">
                    <div className="mb-4 flex items-baseline justify-between gap-4">
                        <SectionTitle id="walks-day">{isToday ? 'Today' : 'Walks'}</SectionTitle>
                        {walks && walks.length > 0 && (
                            <span className="nums text-[13px] text-neutral-600">
                                {done} of {walks.length} done
                            </span>
                        )}
                    </div>
                    {!sorted ? (
                        <SectionLoading rows={3} />
                    ) : sorted.length === 0 ? (
                        <div className="flex flex-col gap-4 bg-[#f7f7f7] p-5 sm:flex-row sm:items-center sm:justify-between">
                            <p className="text-neutral-600">Nothing planned. Pick one of your routes or make a new one.</p>
                            <BarButton solid arrow onClick={() => setAdding(true)}>
                                Add walk
                            </BarButton>
                        </div>
                    ) : (
                        <ul className="flex flex-col gap-1">
                            {sorted.map((w) => (
                                <WalkRow key={w._id} walk={w} weightKg={weightKg} isNext={next?._id === w._id} onOpen={open} onToggle={toggle} onRemove={setRemoving} />
                            ))}
                        </ul>
                    )}
                </section>

                {stepDays.length > 0 && (
                    <section aria-label="Steps, last 12 weeks" className="mt-12 bg-[#f7f7f7] p-5 sm:mt-14 sm:p-6">
                        <LastTwelveWeeks days={stepDays} today={todayKey()} goal={stepGoal || 10000} />
                    </section>
                )}

                <Routes
                    items={library}
                    failed={libraryFailed}
                    weightKg={weightKg}
                    onOpen={(id) => navigate(`/walking/library/${id}`)}
                    onNew={() => navigate('/walking/library/new')}
                    onDeleted={(ids) => setLibrary((prev) => prev && prev.filter((i) => !ids.includes(i._id)))}
                />

                <ConfirmModal
                    open={!!removing}
                    title="Remove this walk?"
                    message={
                        removing?.series
                            ? 'Just this day. It keeps repeating on the others — to stop it, open it and set Repeat to Once.'
                            : 'It comes off this day. Your saved route stays.'
                    }
                    confirmLabel="Remove walk"
                    danger
                    onConfirm={() => removing && void removeWalk(removing)}
                    onClose={() => setRemoving(null)}
                />

                <LibraryPicker open={adding} part={defaultPart} date={date} items={library ?? []} weightKg={weightKg} onClose={() => setAdding(false)} onAssigned={upsert} />

                <Drawer open={history} onClose={() => setHistory(false)} size="lg" title="Last 7 days">
                    <StepsByDay days={stepDays} today={todayKey()} goal={stepGoal} />
                </Drawer>
            </main>
        </ModuleLayout>
    )
}

/** One figure in the black stats box: label, big number, and an optional short line under it. */
function Stat({ label, value, note }: { label: string; value: number | null; note?: string }) {
    return (
        <div className="sm:border-l sm:border-white/15 sm:pl-6 sm:first:border-l-0 sm:first:pl-0">
            <dt className="text-[14px] text-neutral-300">{label}</dt>
            <dd className="nums mt-1 text-[34px] leading-[1.1] tracking-[-0.025em] sm:text-[40px]">
                {value === null ? '—' : fmt(value)}
                <span className="ml-1.5 text-[14px] tracking-normal text-neutral-400">steps</span>
            </dd>
            {note && <dd className="mt-1.5 text-[13px] leading-5 text-neutral-400">{note}</dd>}
        </div>
    )
}

/** Routes by what they aim for. */
const ROUTE_CATEGORIES: LibraryCategory<WalkLibraryItem>[] = (
    [
        ['steps', 'Steps'],
        ['distance', 'Distance'],
        ['time', 'Time'],
        ['calories', 'Calories'],
    ] as const
).map(([kind, label]) => ({ value: kind, label, match: (i: WalkLibraryItem) => i.goal.kind === kind }))

/** Saved routes, in the shared library: open one, or tick several to delete. */
function Routes({
    items,
    failed,
    weightKg,
    onOpen,
    onNew,
    onDeleted,
}: {
    items: WalkLibraryItem[] | null
    failed: boolean
    weightKg: number | null
    onOpen: (id: string) => void
    onNew: () => void
    onDeleted: (ids: string[]) => void
}) {
    // The library lists by name; a route with none goes by its start and end.
    const named = useMemo(() => (items ?? []).map((i) => ({ ...i, name: libraryTitle(i) })), [items])
    return (
        <section aria-labelledby="walk-routes" className="mt-12 sm:mt-14">
            <div className="mb-3.5">
                <SectionTitle id="walk-routes">Routes</SectionTitle>
            </div>
            {failed ? (
                <p className="bg-[#f4f4f4] px-5 py-6 text-neutral-600">Couldn’t load your routes.</p>
            ) : (
                <Library
                    id="walkRoutes"
                    action={
                        <BarButton solid onClick={onNew}>
                            New route
                        </BarButton>
                    }
                    noun="route"
                    items={named}
                    loading={!items}
                    categories={ROUTE_CATEGORIES}
                    categoryLabel="Goal"
                    color={() => '#7E9C8A'}
                    meta={(i) => [formatGoal(i.goal), i.route ? null : 'No route yet'].filter(Boolean).join(' · ')}
                    columns={[
                        {
                            head: 'Distance',
                            width: '100px',
                            align: 'right',
                            phone: true,
                            render: (i) => {
                                const e = walkEstimate(i, weightKg)
                                return e ? formatWalkKm(e.distanceM) : '–'
                            },
                        },
                        {
                            head: 'Time',
                            width: '100px',
                            align: 'right',
                            render: (i) => {
                                const e = walkEstimate(i, weightKg)
                                return e ? formatMinutes(e.minutes) : '–'
                            },
                        },
                    ]}
                    onOpen={(i) => onOpen(i._id)}
                    onDelete={async (ids) => {
                        await bulkDeleteRoutes(ids)
                        onDeleted(ids)
                    }}
                    deleteNote="Walks already on a day are copies, so they stay."
                    empty={{
                        title: 'No routes yet',
                        body: 'Walks you make are kept here.',
                        actions: (
                            <BarButton solid onClick={onNew}>
                                New route
                            </BarButton>
                        ),
                    }}
                />
            )}
        </section>
    )
}

/** One walk: minutes, name, part of day and what it adds up to, then a tick and remove. */
function WalkRow({
    walk,
    weightKg,
    isNext,
    onOpen,
    onToggle,
    onRemove,
}: {
    walk: Walk
    weightKg: number | null
    isNext: boolean
    onOpen: (walk: Walk) => void
    onToggle: (walk: Walk) => void
    onRemove: (walk: Walk) => void
}) {
    const done = !!walk.doneAt
    const title = walkTitle(walk)
    const e = walkEstimate(walk, weightKg)
    const facts = [PART_NAME[walkPart(walk.time)], e ? formatWalkKm(e.distanceM) : null, e ? `${fmt(e.steps)} steps` : null, walk.route ? null : 'No route yet']
        .filter(Boolean)
        .join(' · ')
    return (
        <li className="group flex items-stretch bg-[#f7f7f7] pl-4">
            <button type="button" className="flex min-w-0 flex-1 items-start gap-3 py-3.5 text-left sm:gap-5" onClick={() => onOpen(walk)}>
                <span className={`nums w-10 shrink-0 pt-0.5 ${done ? 'text-neutral-500' : 'text-neutral-900'}`}>
                    <span className="block text-[17px] leading-5 tracking-[-0.01em]">{e ? Math.round(e.minutes) : '—'}</span>
                    {e && <span className="mt-1 block text-[12px] leading-4 text-neutral-500">min</span>}
                </span>
                <span className="min-w-0 flex-1">
                    {/* Phones: the name wraps to two lines instead of "Morning …". */}
                    <span className="flex items-start gap-2.5">
                        <span
                            className={`line-clamp-2 text-[19px] leading-6 sm:line-clamp-1 tracking-[-0.015em] group-hover:underline group-hover:decoration-neutral-300 group-hover:underline-offset-4 ${
                                done ? 'text-neutral-500 line-through decoration-neutral-300' : 'text-neutral-950'
                            }`}
                        >
                            {title}
                        </span>
                        {walk.series && <i className="fa-solid fa-repeat mt-1.5 shrink-0 text-[11px] text-neutral-500" aria-label="Repeats" />}
                        {isNext && !done && <span className="mt-0.5 shrink-0 bg-neutral-900 px-1.5 py-[3px] text-[10px] font-semibold uppercase tracking-[0.1em] text-white">Next</span>}
                    </span>
                    <span className={`nums mt-1 block text-[13px] sm:truncate ${done ? 'text-neutral-500' : 'text-neutral-600'}`}>{facts}</span>
                </span>
            </button>
            <div className="flex shrink-0 items-start pt-2.5">
                <button
                    type="button"
                    aria-pressed={done}
                    aria-label={done ? `Mark ${title} as not done` : `Mark ${title} as done`}
                    title={done ? 'Mark as not done' : 'Mark as done'}
                    onClick={() => onToggle(walk)}
                    className="grid h-11 w-11 place-items-center"
                >
                    {done ? (
                        <DoneTick size={18} />
                    ) : (
                        <span className={`block h-[18px] w-[18px] border bg-white transition-colors hover:border-neutral-900 ${isNext ? 'border-neutral-900' : 'border-[#9e9e9e]'}`} />
                    )}
                </button>
                <button
                    type="button"
                    onClick={() => onRemove(walk)}
                    aria-label={`Remove ${title}`}
                    title="Remove from this day"
                    className="grid h-11 w-11 place-items-center text-[12px] text-neutral-300 transition-colors hover:text-neutral-900 focus-visible:text-neutral-900"
                >
                    <i className="fa-solid fa-xmark" aria-hidden="true" />
                </button>
            </div>
        </li>
    )
}
