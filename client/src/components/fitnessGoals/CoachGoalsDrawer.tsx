import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import Drawer from '../Drawer'
import Button from '../Button'
import Spinner from '../Spinner'
import { Segmented, Tag, TickBox } from '../Blok'
import { FIELD_LABEL } from '../fieldStyles'
import { TIER_STYLE } from '../coach/tierStyle'
import { addDays, formatDateShort } from '../../lib/calendar'
import {
    checkpoints,
    DEFAULT_PICKS,
    goalFromIdea,
    monthEnd,
    planCoachGoals,
    type CoachGoalIdea,
} from '../../lib/coachGoals'
import type { CoachReport } from '../../lib/fitnessCoach'
import { createFitnessGoal } from '../../services/fitnessGoals'
import type { CoachGoalPace, FitnessGoal } from '../../types'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** A goal needs at least this long to be worth making. */
const MIN_DAYS = 28

const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** "30 Jun 2027". */
const longDate = (d: string) => formatDateShort(d)
/** "3 Jan". */
const dayMonth = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`

/** Checkpoints grouped by month, so a long road reads as a few short blocks. */
function byMonth(road: ReturnType<typeof checkpoints>) {
    const out: { month: string; label: string; rows: { due: string; first: boolean; item: (typeof road)[number]['items'][number] }[] }[] = []
    for (const cp of road) {
        const month = cp.due.slice(0, 7)
        let block = out[out.length - 1]
        if (block?.month !== month) {
            block = { month, label: `${MONTH_LONG[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`, rows: [] }
            out.push(block)
        }
        cp.items.forEach((item, i) => block.rows.push({ due: cp.due, first: i === 0, item }))
    }
    return out
}

/**
 * Fitness → Coach → Goals → "Create goals from Coach". Pick a month; the Coach works
 * out how far each area can get by then and the dated steps on the way. Tick
 * the ones to keep and they're saved as goals that read the Coach as it changes.
 */
export default function CoachGoalsDrawer({
    open,
    onClose,
    report,
    today,
    goals,
    onCreated,
}: {
    open: boolean
    onClose: () => void
    /** undefined while loading, null without Garmin data. */
    report: CoachReport | null | undefined
    today: string
    goals: FitnessGoal[]
    onCreated: (goals: FitnessGoal[]) => void
}) {
    const earliest = addDays(today, MIN_DAYS)
    const firstYear = Number(earliest.slice(0, 4))
    const years = [firstYear, firstYear + 1, firstYear + 2]
    // Six months out to start with: far enough to move a level or two.
    const start = addDays(today, 182)
    const [year, setYear] = useState(Number(start.slice(0, 4)))
    const [month, setMonth] = useState(Number(start.slice(5, 7)) - 1)
    const [pace, setPace] = useState<CoachGoalPace>('full')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const deadline = monthEnd(year, month)
    const tooSoon = (y: number, m: number) => monthEnd(y, m) < earliest

    // Areas that already have a Coach goal still running are left alone.
    const taken = useMemo(
        () => new Set(goals.filter((g) => g.kind === 'coach' && !g.achievedAt && g.area).map((g) => g.area!)),
        [goals]
    )
    const plan = useMemo(
        () => (report ? planCoachGoals(report, today, deadline, pace) : null),
        [report, today, deadline, pace]
    )

    // The default picks follow the plan; a tick or untick by hand sticks until the date or effort changes.
    const planKey = `${deadline}|${pace}`
    const [picked, setPicked] = useState<{ key: string; areas: Set<string> } | null>(null)
    const defaults = useMemo(
        () => new Set((plan?.ideas ?? []).filter((i) => !taken.has(i.area)).slice(0, DEFAULT_PICKS).map((i) => i.area as string)),
        [plan, taken]
    )
    const ticked = picked?.key === planKey ? picked.areas : defaults
    const toggle = (area: string) => {
        const next = new Set(ticked)
        if (next.has(area)) next.delete(area)
        else next.add(area)
        setPicked({ key: planKey, areas: next })
    }

    const chosen = (plan?.ideas ?? []).filter((i) => ticked.has(i.area) && !taken.has(i.area))
    const road = checkpoints(chosen)

    async function create() {
        setBusy(true)
        setError(null)
        try {
            const made: FitnessGoal[] = []
            for (const idea of chosen) made.push(await createFitnessGoal(goalFromIdea(idea, today, deadline, pace)))
            onCreated(made)
        } catch {
            setError('Couldn’t save the goals. Try again.')
        } finally {
            setBusy(false)
        }
    }

    const footer =
        plan && plan.ideas.length > 0 ? (
            <div className="flex flex-col gap-2">
                {error && <p className="text-[13px] text-[#8e3b46]">{error}</p>}
                <div className="flex gap-2">
                    <Button variant="primary" disabled={busy || chosen.length === 0} onClick={() => void create()}>
                        {busy
                            ? 'Saving…'
                            : chosen.length === 1
                              ? 'Create 1 goal'
                              : `Create ${chosen.length} goals`}
                    </Button>
                    <Button variant="secondary" onClick={onClose}>
                        Cancel
                    </Button>
                </div>
            </div>
        ) : undefined

    return (
        <Drawer open={open} onClose={onClose} size="3xl" eyebrow="Fitness goals" title="Goals from Coach" footer={footer}>
            {report === undefined ? (
                <div className="grid place-items-center py-16">
                    <Spinner />
                </div>
            ) : report === null ? (
                <div className="flex flex-col gap-2 text-[14px]">
                    <p>The Coach needs your Garmin data first.</p>
                    <Link to="/profile#garmin" className="font-medium underline underline-offset-4">
                        Connect Garmin
                    </Link>
                </div>
            ) : (
                <div className="flex flex-col gap-7">
                    <p className="text-[14px] text-neutral-600">
                        Pick a date. The Coach works out how far each area can get by then, and the steps to get there.
                    </p>

                    <div className="flex flex-col gap-2.5">
                        <p className={FIELD_LABEL}>By when</p>
                        <Segmented
                            label="Year"
                            options={years.map((y) => ({ value: String(y), label: String(y) }))}
                            value={String(year)}
                            onChange={(v) => {
                                const y = Number(v)
                                setYear(y)
                                // Keep the month if it still works in the new year, else the first one that does.
                                if (tooSoon(y, month)) setMonth(MONTHS.findIndex((_, m) => !tooSoon(y, m)))
                            }}
                        />
                        <div className="grid grid-cols-4 gap-1 sm:grid-cols-6">
                            {MONTHS.map((name, m) => {
                                const off = tooSoon(year, m)
                                const on = m === month
                                return (
                                    <button
                                        key={name}
                                        type="button"
                                        disabled={off}
                                        aria-pressed={on}
                                        onClick={() => setMonth(m)}
                                        className={`h-10 text-[14px] ${
                                            on
                                                ? 'bg-neutral-900 font-medium text-white'
                                                : off
                                                  ? 'bg-[#f4f4f4] text-neutral-300'
                                                  : 'bg-[#f4f4f4] text-neutral-700 hover:bg-[#ededed]'
                                        }`}
                                    >
                                        {name}
                                    </button>
                                )
                            })}
                        </div>
                        <p className="text-[13px] text-neutral-600">
                            By {longDate(deadline)} · {plan?.weeksAvailable} weeks from now
                        </p>
                    </div>

                    <div className="flex flex-col gap-2.5">
                        <p className={FIELD_LABEL}>How much of the plan can you do?</p>
                        <Segmented
                            label="Effort"
                            options={[
                                { value: 'full', label: 'All of it' },
                                { value: 'half', label: 'About half' },
                            ]}
                            value={pace}
                            onChange={setPace}
                        />
                        <p className="text-[13px] text-neutral-600">
                            {pace === 'full'
                                ? 'Every session the Coach suggests. Fastest, but it takes work.'
                                : 'About half the sessions. Everything takes about twice as long.'}
                        </p>
                    </div>

                    <section className="flex flex-col gap-2.5">
                        <p className={FIELD_LABEL}>Goals</p>
                        {plan && plan.ideas.length === 0 ? (
                            <p className="bg-[#f4f4f4] px-4 py-3.5 text-[14px]">
                                Nothing can move up a level by then. Try a later month.
                            </p>
                        ) : (
                            <div className="flex flex-col gap-1.5">
                                {plan?.ideas.map((idea) => (
                                    <IdeaRow
                                        key={idea.area}
                                        idea={idea}
                                        taken={taken.has(idea.area)}
                                        ticked={ticked.has(idea.area) && !taken.has(idea.area)}
                                        onToggle={() => toggle(idea.area)}
                                    />
                                ))}
                            </div>
                        )}
                    </section>

                    {road.length > 0 && (
                        <section className="flex flex-col gap-2.5">
                            <p className={FIELD_LABEL}>The road there</p>
                            <div className="flex flex-col gap-4">
                                {byMonth(road).map((block) => (
                                    <div key={block.month} className="flex flex-col">
                                        <p className="border-b border-neutral-900 pb-1.5 text-[13px] font-medium">
                                            {block.label}
                                        </p>
                                        <ul className="flex flex-col divide-y divide-[#ededed]">
                                            {block.rows.map(({ due, first, item }) => (
                                                <li
                                                    key={item.area + item.tier}
                                                    className="grid grid-cols-[52px_minmax(0,1fr)_auto] items-start gap-3 py-2"
                                                >
                                                    <span className="text-[13px] text-neutral-600">
                                                        {first ? dayMonth(due) : ''}
                                                    </span>
                                                    <span className="min-w-0">
                                                        <span className="block text-[14px] font-medium">{item.title}</span>
                                                        <span className="block text-[13px] text-neutral-600">
                                                            {item.target}
                                                        </span>
                                                    </span>
                                                    <Tag tone={TIER_STYLE[item.tier].tone}>{item.tier}</Tag>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                ))}
                            </div>
                        </section>
                    )}

                    {plan && plan.skipped.length > 0 && (
                        <section className="flex flex-col gap-2">
                            <p className={FIELD_LABEL}>Left out</p>
                            <ul className="flex flex-col divide-y divide-[#ededed] text-[13px]">
                                {plan.skipped.map((s) => (
                                    <li key={s.area} className="flex justify-between gap-3 py-2">
                                        <span className="font-medium">{s.title}</span>
                                        <span className="text-right text-neutral-600">{s.reason}</span>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                </div>
            )}
        </Drawer>
    )
}

function IdeaRow({
    idea,
    taken,
    ticked,
    onToggle,
}: {
    idea: CoachGoalIdea
    taken: boolean
    ticked: boolean
    onToggle: () => void
}) {
    const from = TIER_STYLE[idea.fromTier]
    const to = TIER_STYLE[idea.tier]
    return (
        <div
            className={`grid grid-cols-[5px_auto_minmax(0,1fr)] items-start gap-x-1 bg-[#f4f4f4] pr-3.5 ${taken ? 'opacity-60' : ''}`}
        >
            <span className="self-stretch" style={{ background: to.color }} aria-hidden="true" />
            {taken ? (
                <span className="h-11 w-11" />
            ) : (
                <TickBox done={ticked} label={`Make ${idea.title} a goal`} onToggle={onToggle} />
            )}
            <div className="flex min-w-0 flex-col gap-1.5 py-3">
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{idea.title}</span>
                    <Tag tone={from.tone}>{idea.fromTier}</Tag>
                    <span className="text-neutral-500" aria-label="to">
                        →
                    </span>
                    <Tag tone={to.tone}>{idea.tier}</Tag>
                    {taken && <Tag tone="grey">Already a goal</Tag>}
                </div>
                <p className="text-[13px] text-neutral-600">
                    Now {idea.value}. {idea.tier}: {idea.target}.
                </p>
                <ul className="flex flex-col gap-0.5 text-[13px]">
                    {idea.process.map((s) => (
                        <li key={s.tier} className="flex gap-2">
                            <span className="w-[48px] shrink-0 text-neutral-600">{dayMonth(s.due)}</span>
                            <span>
                                <strong className="font-medium">{s.tier}</strong>
                                {s.steps[0] ? ` — ${s.steps[0]}` : ''}
                            </span>
                        </li>
                    ))}
                </ul>
            </div>
        </div>
    )
}
