import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { minutesLeft, onTheGo, roughTime, type CookStep, type OnTheGo } from '../../lib/cookPlan'
import { DoneTick } from '../Blok'
import CookScreen, { Checklist, GatherScreen, StepScreen, toggled, type CookSheet } from './CookScreen'
import { mealColours } from './cookColours'
import { stepTitle, Swatch } from './cookParts'
import type { SavedSession } from './savedCook'

/**
 * Cooking the week, on the same screen as cooking one meal (CookScreen): gather
 * everything, then a step at a time in the plan's order. What a week adds is
 * what's in the oven and on the hob, along the top as the time it's ready,
 * worked out from when you actually pressed Next, not a running countdown.
 * Tapping one that's ready brings its step up. Progress is kept on the device.
 */
export default function CookSession({
    session,
    kit,
    onChange,
    onClose,
    onFinish,
}: {
    session: SavedSession
    /** The pans and trays, shown with the ingredients until the cooking starts. */
    kit?: ReactNode
    onChange: (next: SavedSession) => void
    onClose: () => void
    onFinish: () => void
}) {
    const { plan, done } = session
    const { steps } = plan
    const isLeft = (s: CookStep) => done[s.id] === undefined

    // Only the wording around "ready" depends on the clock, so a slow tick will do.
    const [now, setNow] = useState(() => Date.now())
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 10_000)
        return () => window.clearInterval(timer)
    }, [])

    // A step picked by hand (a tile, the list, Back); otherwise the next one to do.
    const [picked, setPicked] = useState<string | null>(null)
    const step = steps.find((s) => s.id === picked) ?? steps.find(isLeft) ?? steps[steps.length - 1]
    const [ticked, setTicked] = useState<Record<string, Set<number>>>({})

    const colour = useMemo(() => mealColours(steps), [steps])
    const going = onTheGo(steps, done)
    const at = steps.indexOf(step)
    const doneAt = done[step.id]
    const waiting = going.find((g) => g.next === step.id && g.due > now)

    // Getting everything out is its own screen, so the numbers start after it, as they do for one meal.
    const gather = steps.find((s) => s.kind === 'gather')
    const cooking = steps.filter((s) => s !== gather)
    const isPrep = step === gather
    const number = cooking.indexOf(step) + 1

    const following = doneAt !== undefined ? steps[at + 1] : undefined
    const last = !following && !steps.some((s) => s !== step && isLeft(s))
    const next = () => {
        if (last) return onFinish()
        setNow(Date.now())
        if (doneAt === undefined) onChange({ ...session, done: { ...done, [step.id]: Date.now() } })
        // Looking back over done steps goes on one at a time; otherwise it's the next one to do.
        setPicked(following?.id ?? null)
    }
    const undo = () => {
        const left = { ...done }
        delete left[step.id]
        onChange({ ...session, done: left })
        setPicked(step.id)
    }

    const got = new Set(session.got)
    const ingredients = (big: boolean) =>
        gather && (
            <Checklist
                // Whose is whose only matters once it's being chopped, and those steps say.
                items={gather.amounts.map((a) => ({ ...a, shares: undefined }))}
                ticked={got}
                onToggle={(n) => onChange({ ...session, got: [...toggled(got, n)] })}
                big={big}
            />
        )
    const makes = `${plan.boxes} ${plan.boxes === 1 ? 'box' : 'boxes'}`
    const timeLeft = `About ${roughTime(minutesLeft(plan, done))} left`

    const sheets: CookSheet[] = []
    if (gather && !isPrep)
        sheets.push({
            title: 'Ingredients',
            subtitle: `For ${makes}`,
            icon: 'fa-solid fa-list-check',
            count: `${got.size}/${gather.amounts.length}`,
            body: () => ingredients(false),
        })
    if (!isPrep)
        sheets.push({
            title: 'All steps',
            subtitle: timeLeft,
            icon: 'fa-solid fa-list-ol',
            body: (close) => (
                <StepList
                    steps={cooking}
                    done={done}
                    colour={colour}
                    current={step.id}
                    onPick={(id) => {
                        setPicked(id)
                        close()
                    }}
                />
            ),
        })

    return (
        <CookScreen
            name="Cook the week"
            where={isPrep ? 'Get ready' : `Step ${number} of ${cooking.length}`}
            aside={timeLeft}
            screenKey={step.id}
            progress={steps.map((s) => s === step || !isLeft(s))}
            sheets={sheets}
            strip={
                going.length > 0 && (
                    <ul aria-label="Cooking now" className="flex shrink-0 gap-2 overflow-x-auto px-4 pt-3 scrollbar-none sm:px-6">
                        {going.map((g) => (
                            <GoingTile
                                key={g.id}
                                item={g}
                                colour={colour(steps.find((s) => s.id === g.id)?.meals ?? [])}
                                now={now}
                                onOpen={g.next ? () => setPicked(g.next!) : undefined}
                            />
                        ))}
                    </ul>
                )
            }
            canGoBack={at > 0}
            last={last}
            nextLabel={last ? 'Done' : isPrep ? 'Start cooking' : 'Next'}
            onBack={() => setPicked(steps[at - 1].id)}
            onNext={next}
            onClose={onClose}
        >
            {isPrep ? (
                <GatherScreen makes={makes}>
                    <Notes notes={step.notes} />
                    {ingredients(true)}
                    {kit && doneAt === undefined && (
                        <section className="mt-3 flex flex-col gap-4">
                            <h3 className="text-xl font-medium text-neutral-900">Pans and trays</h3>
                            {kit}
                        </section>
                    )}
                </GatherScreen>
            ) : (
                <StepScreen
                    number={number}
                    text={step.text}
                    label={
                        <>
                            <p className="flex items-baseline gap-2 text-neutral-900">
                                {step.meals.length > 0 && <Swatch colour={colour(step.meals)} />}
                                {stepTitle(step)}
                            </p>
                            {step.meals.length > 1 && <p className="text-[13px]">{step.meals.join(', ')}</p>}
                        </>
                    }
                >
                    {doneAt !== undefined ? (
                        <p className="text-sm text-neutral-500">
                            Done at {clock(doneAt)}.{' '}
                            <button type="button" onClick={undo} className="min-h-11 font-medium text-neutral-900 underline underline-offset-4">
                                Not done yet
                            </button>
                        </p>
                    ) : (
                        <p className="text-sm text-neutral-500">{timing(step)}</p>
                    )}
                    {waiting && (
                        <p className="bg-[#f4f4f4] px-4 py-3.5 text-[15px] text-neutral-900">
                            Not ready until {clock(waiting.due)}. Nothing to do until then.
                        </p>
                    )}
                    {step.amounts.length > 0 && (
                        <Checklist
                            items={step.amounts}
                            colour={colour}
                            ticked={ticked[step.id]}
                            onToggle={MEASURED.has(step.kind) ? (n) => setTicked((t) => ({ ...t, [step.id]: toggled(t[step.id], n) })) : undefined}
                        />
                    )}
                    <Notes notes={step.notes} />
                </StepScreen>
            )}
        </CookScreen>
    )
}

function Notes({ notes }: { notes: string[] }) {
    if (notes.length === 0) return null
    return (
        <ul className="flex flex-col gap-2 text-[15px] leading-snug text-neutral-700">
            {notes.map((n) => (
                <li key={n} className="border-l-2 border-neutral-900 pl-3">
                    {n}
                </li>
            ))}
        </ul>
    )
}

/** Steps where you measure things out, so each line ticks off as it goes in. */
const MEASURED = new Set<CookStep['kind']>(['prep', 'cook', 'staple'])

const clock = (ms: number) =>
    new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

/** "About 3 min, then 20 min in the oven." */
function timing(s: CookStep): string {
    const hands = `About ${s.hands} min`
    if (!s.passive) return `${hands}.`
    if (s.kind === 'preheat')
        return `Takes about ${s.passive.mins} min to heat. Carry on while it does.`
    const where =
        s.passive.heat === 'oven'
            ? 'in the oven'
            : s.passive.heat === 'hob'
              ? 'on the hob'
              : 'to leave it'
    return `${hands}, then ${s.passive.mins} min ${where}. Press Next when it goes on.`
}

function GoingTile({
    item,
    colour,
    now,
    onOpen,
}: {
    item: OnTheGo
    colour: string
    now: number
    onOpen?: () => void
}) {
    const ready = item.due <= now
    const icon =
        item.heat === 'oven'
            ? 'fa-solid fa-fire-burner'
            : item.heat === 'hob'
              ? 'fa-solid fa-bowl-rice'
              : 'fa-solid fa-clock'
    const inner = (
        <>
            <span
                className="my-1.5 ml-1.5 grid w-10 shrink-0 place-items-center self-stretch text-neutral-900"
                style={{ background: colour }}
            >
                <i className={`${icon} text-[14px]`} aria-hidden="true" />
            </span>
            <span className="min-w-0 text-left">
                <span className="block max-w-[11rem] truncate text-[13px] leading-tight">
                    {item.label}
                </span>
                <span className="block text-[15px] font-medium leading-tight tabular-nums">
                    {ready ? 'Ready now' : clock(item.due)}
                </span>
            </span>
        </>
    )
    const cls = `flex h-14 items-center gap-3 pr-3.5 ${ready ? 'bg-neutral-900 text-white' : 'bg-[#f4f4f4] text-neutral-900'}`
    return (
        <li className="shrink-0" aria-live={ready ? 'polite' : undefined}>
            {onOpen ? (
                <button type="button" onClick={onOpen} className={cls}>
                    {inner}
                </button>
            ) : (
                <div className={cls}>{inner}</div>
            )}
        </li>
    )
}

function StepList({
    steps,
    done,
    colour,
    current,
    onPick,
}: {
    colour: (meals: string[]) => string
    steps: CookStep[]
    done: SavedSession['done']
    current?: string
    onPick: (id: string) => void
}) {
    return (
        <ol className="divide-y divide-[#ededed]">
            {steps.map((s, n) => {
                const isDone = done[s.id] !== undefined
                return (
                    <li key={s.id}>
                        <button
                            type="button"
                            onClick={() => onPick(s.id)}
                            aria-current={s.id === current ? 'step' : undefined}
                            className={`grid w-full grid-cols-[2.25rem_minmax(0,1fr)] py-3.5 text-left ${isDone ? 'text-neutral-400' : 'text-neutral-900'}`}
                        >
                            <span className="pt-px text-[14px] tabular-nums">
                                {isDone ? <DoneTick /> : n + 1}
                            </span>
                            <span className="min-w-0">
                                <span
                                    className={`flex items-baseline gap-2 text-[13px] ${isDone ? '' : 'text-neutral-600'}`}
                                >
                                    <Swatch colour={colour(s.meals)} />
                                    {stepTitle(s)}
                                </span>
                                <span
                                    className={`block text-[16px] leading-snug ${s.id === current ? 'font-medium' : ''}`}
                                >
                                    {s.text}
                                </span>
                            </span>
                        </button>
                    </li>
                )
            })}
        </ol>
    )
}
