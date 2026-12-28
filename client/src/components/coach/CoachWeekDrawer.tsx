import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import Drawer from '../Drawer'
import EmptyState from '../EmptyState'
import Spinner from '../Spinner'
import { BarButton, CAPS, Tag } from '../Blok'
import { useCoachData } from './useCoachData'
import { todayKey } from '../../lib/calendar'
import { fiveKGuidance, type GuideItem as TargetItem } from '../../lib/fiveKGuidance'
import { suggestWeek, type WeekSlot } from '../../lib/weeklyWorkouts'
import { guideWeek, summarise, type GuideChange, type GuideDay, type GuideItem, type GuideSummary } from '../../lib/guideWeek'

/**
 * Coach's ideas for the next 7 days, in a drawer over the planner: each day
 * with its session, why, and too hard / too easy. Advice only: nothing here
 * changes the planner. The data is read when it opens.
 */
export default function CoachWeekDrawer({
    open,
    onClose,
    onOpenPlanner,
}: {
    open: boolean
    onClose: () => void
    /** Given when the drawer isn't already over the planner. */
    onOpenPlanner?: () => void
}) {
    // Each opening reads the planner afresh; the last one stays while the drawer slides shut.
    const [visit, setVisit] = useState(0)
    const [wasOpen, setWasOpen] = useState(false)
    if (open !== wasOpen) {
        setWasOpen(open)
        if (open) setVisit(visit + 1)
    }
    return (
        <Drawer
            open={open}
            onClose={onClose}
            size="3xl"
            eyebrow="Next 7 days"
            title="Coach’s ideas"
            footer={
                onOpenPlanner && (
                    <BarButton solid arrow onClick={onOpenPlanner}>
                        Open planner
                    </BarButton>
                )
            }
        >
            {visit > 0 && <CoachWeek key={visit} />}
        </Drawer>
    )
}

function CoachWeek() {
    const today = todayKey()
    const { history, snap, libraries, report } = useCoachData(today)
    const { adjust, nudge, reset } = useWeekAdjust()
    const week = useMemo(() => {
        if (!report || !libraries) return null
        const z3 = snap.stored?.snapshot.zones?.zone3Floor
        return suggestWeek({
            report,
            ...libraries,
            activities: snap.stored?.snapshot.activities ?? [],
            today,
            easyMax: z3 ? z3 - 1 : undefined,
            adjust,
        })
    }, [report, libraries, snap.stored, today, adjust])
    const guide = useMemo(
        () => (week && report ? guideWeek(week, report, today) : null),
        [week, report, today]
    )
    // Library ideas the guide didn't put on a day: listed under the week so none go missing.
    const unplaced = useMemo(() => {
        if (!week || !guide) return []
        const placed = new Set(guide.flatMap((d) => d.items.map((x) => x.key.replace(/-moved$/, ''))))
        return week.slots.filter((sl) => !placed.has(sl.key))
    }, [week, guide])
    // The 5K running targets (the same as See more's checklist), checked against the planner.
    const targets = useMemo(
        () =>
            history.days
                ? fiveKGuidance(
                      history.days,
                      snap.stored?.snapshot.activities ?? [],
                      today,
                      0.1,
                      libraries?.entries ?? []
                  ).filter((i) => i.plan)
                : [],
        [history.days, snap.stored, today, libraries?.entries]
    )

    if (history.status !== null && history.status !== 'connected' && !snap.stored && !history.days?.length)
        return (
            <EmptyState
                icon="fa-solid fa-stopwatch"
                title={history.status === 'expired' ? 'Reconnect your Garmin' : 'Connect your Garmin'}
                description="Coach reads your watch to suggest what to do each day."
                action={
                    <Link to="/profile#garmin" className="text-sm font-medium text-neutral-900 underline underline-offset-4">
                        {history.status === 'expired' ? 'Reconnect Garmin' : 'Connect Garmin'}
                    </Link>
                }
            />
        )
    if (!guide || !week || !snap.loaded)
        return (
            <div className="grid place-items-center py-16">
                <Spinner />
            </div>
        )
    return (
        <div className="pb-6">
            <p className="max-w-[70ch] text-[14px] text-neutral-600">
                {week.note} These are ideas from your own library. Your planner stays as it is.
            </p>
            {targets.length > 0 && <WeekTargets items={targets} />}
            <GuideSummaryBar summary={summarise(guide)} />
            <ol className="mt-4 flex flex-col border-t border-hairline">
                {guide.map((d) => (
                    <GuideRow
                        key={d.date}
                        day={d}
                        slots={week.slots}
                        onEasier={(k) => nudge(k, -1)}
                        onHarder={(k) => nudge(k, 1)}
                        onUndo={reset}
                    />
                ))}
            </ol>
            {unplaced.length > 0 && (
                <div className="mt-6">
                    <p className={`${CAPS} mb-3 text-neutral-600`}>Also worth doing</p>
                    <ul className="flex flex-col gap-2">
                        {unplaced.map((slot) => (
                            <WeekRow
                                key={slot.key}
                                slot={slot}
                                onEasier={() => nudge(slot.key, -1)}
                                onHarder={() => nudge(slot.key, 1)}
                                onUndo={() => reset(slot.key)}
                            />
                        ))}
                    </ul>
                </div>
            )}
        </div>
    )
}

const ADJUST_KEY = 'coach-week-adjust'

/** "Too easy" / "too hard" per kind of session, kept on this device so later weeks remember. */
function useWeekAdjust() {
    const [adjust, setAdjust] = useState<Record<string, number>>(() => {
        try {
            return JSON.parse(localStorage.getItem(ADJUST_KEY) ?? '{}') as Record<string, number>
        } catch {
            return {}
        }
    })
    const save = (next: Record<string, number>) => {
        setAdjust(next)
        try {
            localStorage.setItem(ADJUST_KEY, JSON.stringify(next))
        } catch {
            // Private mode: the swap still works until a reload.
        }
    }
    const nudge = (key: string, by: number) => save({ ...adjust, [key]: (adjust[key] ?? 0) + by })
    const reset = (key: string) => {
        const next = { ...adjust }
        delete next[key]
        save(next)
    }
    return { adjust, nudge, reset }
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** "Tue 22" */
function dayName(date: string): string {
    return `${DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]} ${Number(date.slice(8, 10))}`
}

/** One idea for the week: what kind, which session, why, and "too easy / too hard". */
/** What your too hard / too easy taps have done to a slot, in a line; null when nothing. */
function slotFeedback(slot: WeekSlot): string | null {
    const swapped = !slot.planned && !slot.tip && slot.adjust !== 0 && !slot.atLimit
    return slot.tip
        ? slot.tip
        : slot.atLimit
          ? slot.adjust > 0
              ? 'That’s already the hardest one in your library.'
              : 'That’s already the easiest one in your library.'
          : slot.instead
            ? `Try this instead: ${slot.instead.name}${slot.instead.minutes ? ` (${slot.instead.minutes} min)` : ''}. Change it on your planner.`
            : swapped
              ? `Swapped for ${slot.adjust > 0 ? 'a harder' : 'an easier'} one.`
              : null
}

/** A session's why, your feedback so far, and the too hard / too easy buttons. */
function SlotControls({
    slot,
    onEasier,
    onHarder,
    onUndo,
}: {
    slot: WeekSlot
    onEasier: () => void
    onHarder: () => void
    onUndo: () => void
}) {
    const feedback = slotFeedback(slot)
    const canRate = !!(slot.pick || slot.planned)
    return (
        <span className="mt-1.5 flex flex-col gap-2">
            <span className="block text-[13px] text-neutral-600">{slot.why}</span>
            {feedback && (
                <span className="block text-[13px] text-neutral-900">
                    <i className="fa-solid fa-arrows-rotate mr-1.5 text-[11px]" aria-hidden="true" />
                    {feedback}{' '}
                    {slot.adjust !== 0 && (
                        <button type="button" onClick={onUndo} className="font-medium underline underline-offset-4">
                            Undo
                        </button>
                    )}
                </span>
            )}
            {canRate && (
                <span className="flex gap-1.5">
                    <RateButton
                        onClick={onEasier}
                        disabled={!slot.canEasier && !slot.tip}
                        label={`${slot.label}: too hard, show an easier one`}
                    >
                        Too hard
                    </RateButton>
                    <RateButton
                        onClick={onHarder}
                        disabled={!slot.canHarder && !slot.tip}
                        label={`${slot.label}: too easy, show a harder one`}
                    >
                        Too easy
                    </RateButton>
                </span>
            )}
        </span>
    )
}

/** A library idea the guide didn't place on a day. */
function WeekRow({
    slot,
    onEasier,
    onHarder,
    onUndo,
}: {
    slot: WeekSlot
    onEasier: () => void
    onHarder: () => void
    onUndo: () => void
}) {
    return (
        <li className="flex flex-col gap-1 bg-[#f7f7f7] px-5 py-4">
            <span className="flex flex-wrap items-center gap-2">
                <span className="text-[15px] font-medium">{slot.label}</span>
                {slot.hard && <Tag tone="warn">Hard</Tag>}
                {slot.planned && <Tag tone="good">On your planner · {dayName(slot.planned.date)}</Tag>}
            </span>
            <span className="block text-[15px]">
                {slot.planned?.name ?? slot.pick?.name ?? 'Nothing in your library fits yet'}
                {!slot.planned && slot.pick?.minutes ? (
                    <span className="text-neutral-500"> · {slot.pick.minutes} min</span>
                ) : null}
            </span>
            <SlotControls slot={slot} onEasier={onEasier} onHarder={onHarder} onUndo={onUndo} />
        </li>
    )
}

/** This week's running targets from the 5K trend, each marked booked or missing on the planner. */
function WeekTargets({ items }: { items: TargetItem[] }) {
    return (
        <div className="mt-5">
            <p className={`${CAPS} mb-2 text-neutral-600`}>This week’s targets</p>
            <ul className="grid gap-1.5 sm:grid-cols-2">
                {items.map((i) => (
                    <li key={i.key} className="flex flex-col gap-1 bg-[#f7f7f7] px-4 py-3">
                        <span className="text-[14px] font-medium leading-snug">{i.text}</span>
                        {i.plan && (
                            <span
                                className={`flex items-center gap-1.5 text-[12px] font-medium ${i.plan.booked ? 'text-[#2f5a44]' : 'text-[#b07a2a]'}`}
                            >
                                <i
                                    className={`fa-solid ${i.plan.booked ? 'fa-calendar-check' : 'fa-calendar-xmark'}`}
                                    aria-hidden
                                />
                                <span>
                                    <span className="sr-only">Planner: </span>
                                    {i.plan.text}
                                </span>
                            </span>
                        )}
                    </li>
                ))}
            </ul>
        </div>
    )
}

function RateButton({
    children,
    onClick,
    disabled,
    label,
}: {
    children: string
    onClick: () => void
    disabled: boolean
    label: string
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            title={disabled ? 'Nothing further that way in your library' : undefined}
            className="h-9 whitespace-nowrap bg-[#f4f4f4] px-3 text-[13px] text-neutral-900 transition-colors hover:bg-[#ebebeb] disabled:cursor-not-allowed disabled:opacity-40"
        >
            {children}
        </button>
    )
}

/** How each kind of change looks: one colour and one word, used everywhere. */
const CHANGE_STYLE: Record<Exclude<GuideChange, 'keep' | 'movedAway'>, { tone: 'good' | 'warn' | 'done' | 'bad'; word: string; color: string }> = {
    add: { tone: 'good', word: 'Add', color: '#2f5a44' },
    swap: { tone: 'warn', word: 'Swap', color: '#b07a2a' },
    move: { tone: 'done', word: 'Move here', color: '#111111' },
    remove: { tone: 'bad', word: 'Remove', color: '#8e3b46' },
}

/** "Changes to your planner: 1 to add · 1 swap": or that there's nothing to change. */
function GuideSummaryBar({ summary: c }: { summary: GuideSummary }) {
    const parts = [
        c.add && { key: 'add' as const, text: `${c.add} to add` },
        c.swap && { key: 'swap' as const, text: `${c.swap} to swap` },
        c.move && { key: 'move' as const, text: `${c.move} to move` },
        c.remove && { key: 'remove' as const, text: `${c.remove} to remove` },
    ].filter((x): x is { key: keyof typeof CHANGE_STYLE; text: string } => !!x)
    return (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 bg-[#f7f7f7] px-4 py-3 text-[14px]">
            {parts.length ? (
                <>
                    <span className="font-medium">Changes to your planner:</span>
                    {parts.map((p) => (
                        <span key={p.key} className="flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5" style={{ background: CHANGE_STYLE[p.key].color }} aria-hidden="true" />
                            {p.text}
                        </span>
                    ))}
                </>
            ) : (
                <span>
                    <span className="font-medium">No changes.</span> Your planner already matches this week.
                </span>
            )}
        </div>
    )
}

/** One session in a Guide week day, showing what's different from the planner. */
function GuideEntry({
    x,
    slot,
    onEasier,
    onHarder,
    onUndo,
}: {
    x: GuideItem
    slot?: WeekSlot
    onEasier: () => void
    onHarder: () => void
    onUndo: () => void
}) {
    const gone = x.change === 'remove' || x.change === 'movedAway'
    const style = x.change === 'keep' || x.change === 'movedAway' ? null : CHANGE_STYLE[x.change]
    const minutes = x.minutes ? ` · ${x.minutes} min` : ''
    return (
        <li className="min-w-0 pl-3" style={{ boxShadow: `inset 3px 0 0 ${style?.color ?? (gone ? '#d4d4d4' : 'transparent')}` }}>
            <span className="flex flex-wrap items-center gap-2">
                <span className={`text-[15px] font-medium ${gone ? 'text-neutral-500 line-through' : ''}`}>{x.label}</span>
                {style && <Tag tone={style.tone}>{style.word}</Tag>}
                {x.hard && !gone && <Tag tone="grey">Hard</Tag>}
                {x.change === 'keep' && <span className="text-[12px] text-neutral-500">On your planner</span>}
            </span>
            {x.change === 'swap' && x.swapTo ? (
                <span className="block text-[13px]">
                    <span className="text-neutral-500 line-through">{x.name}</span>
                    <span className="block text-neutral-900">
                        <i className="fa-solid fa-arrow-right mr-1.5 text-[10px]" aria-hidden="true" />
                        {x.swapTo.name}
                        {x.swapTo.minutes ? ` · ${x.swapTo.minutes} min` : ''}
                    </span>
                </span>
            ) : (
                <span className={`block truncate text-[13px] ${gone ? 'text-neutral-500 line-through' : 'text-neutral-600'}`}>
                    {x.name ?? 'Nothing in your library fits yet'}
                    {minutes}
                </span>
            )}
            {x.change === 'move' && <span className="block text-[13px] text-neutral-900">Moved from {x.otherDay}. {x.reason}.</span>}
            {x.change === 'movedAway' && <span className="block text-[13px] text-neutral-700">Moved to {x.otherDay}. {x.reason}.</span>}
            {x.change === 'remove' && <span className="block text-[13px] text-[#8e3b46]">Drop it: {x.reason?.toLowerCase()}.</span>}
            {x.change === 'swap' && x.reason && <span className="block text-[13px] text-neutral-700">{x.reason}.</span>}
            {slot && !gone && <SlotControls slot={slot} onEasier={onEasier} onHarder={onHarder} onUndo={onUndo} />}
        </li>
    )
}

/** One day of the Guide week: the day, what to do, when to be asleep, steps. */
function GuideRow({
    day: d,
    slots,
    onEasier,
    onHarder,
    onUndo,
}: {
    day: GuideDay
    slots: WeekSlot[]
    onEasier: (key: string) => void
    onHarder: (key: string) => void
    onUndo: (key: string) => void
}) {
    const resting = !d.items.some((x) => x.change !== 'remove' && x.change !== 'movedAway')
    return (
        <li
            className={`grid grid-cols-[56px_minmax(0,1fr)] gap-x-4 gap-y-2 border-b border-hairline px-3 py-4 sm:grid-cols-[72px_minmax(0,1fr)_200px] sm:px-4 ${
                d.isToday ? 'bg-[#f7f7f7]' : ''
            }`}
        >
            <span className="leading-tight">
                <span className="block text-[13px] text-neutral-600">{d.isToday ? 'Today' : d.weekday}</span>
                <span className="block text-[24px] tracking-[-0.02em]">{d.day}</span>
                {d.changed && <span className="mt-1 block text-[11px] font-medium uppercase tracking-[0.08em] text-neutral-900">Changes</span>}
            </span>
            <span className="min-w-0">
                {d.items.length > 0 && (
                    <ul className="flex flex-col gap-2.5">
                        {d.items.map((x) => {
                            const key = x.key.replace(/-moved$/, '')
                            return (
                                <GuideEntry
                                    key={x.key}
                                    x={x}
                                    slot={slots.find((sl) => sl.key === key)}
                                    onEasier={() => onEasier(key)}
                                    onHarder={() => onHarder(key)}
                                    onUndo={() => onUndo(key)}
                                />
                            )
                        })}
                    </ul>
                )}
                {resting && <span className={`block text-[15px] font-medium text-neutral-600 ${d.items.length ? 'mt-2.5' : ''}`}>Rest</span>}
                <span className="mt-1.5 block text-[13px] text-neutral-700">{d.note}</span>
            </span>
            <span className="col-start-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-neutral-700 sm:col-start-3 sm:flex-col sm:items-end sm:text-right">
                {d.bedtime && (
                    <span>
                        <i className="fa-solid fa-moon mr-1.5 text-[11px] text-neutral-500" aria-hidden="true" />
                        In bed by {d.bedtime}
                    </span>
                )}
                <span>
                    <i className="fa-solid fa-shoe-prints mr-1.5 text-[11px] text-neutral-500" aria-hidden="true" />
                    {d.steps.toLocaleString('en-GB')} steps
                </span>
            </span>
        </li>
    )
}
