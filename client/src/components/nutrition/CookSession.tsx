import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { minutesLeft, onTheGo, roughTime, type CookStep, type OnTheGo } from '../../lib/cookPlan'
import { DoneTick } from '../Blok'
import { OverlayCloseButton } from '../overlayParts'
import { useWakeLock } from '../useWakeLock'
import { BigButton } from './CookMode'
import { mealColours } from './cookColours'
import { StepAmounts, StepText, stepTitle, Swatch } from './cookParts'
import type { SavedSession } from './savedCook'

/**
 * Cooking the plan: one step on screen at a time, in the plan's order, with
 * what's in the oven and on the hob always along the top. Those are given as
 * the time they're ready, worked out from when you actually pressed Done, not
 * as running countdowns. If something's ready while you're mid-chop, its tile
 * says so and tapping it brings that step up.
 */
export default function CookSession({
    session,
    onChange,
    onClose,
    onFinish,
}: {
    session: SavedSession
    onChange: (next: SavedSession) => void
    onClose: () => void
    onFinish: () => void
}) {
    const { plan, done } = session
    const { steps } = plan
    useWakeLock(true)

    // Only the wording around "ready" depends on the clock, so a slow tick will do.
    const [now, setNow] = useState(() => Date.now())
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 10_000)
        return () => window.clearInterval(timer)
    }, [])

    const firstLeft = steps.find((s) => done[s.id] === undefined)
    // A step picked by hand (a tile, the list, Back); otherwise the next one.
    const [picked, setPicked] = useState<string | null>(null)
    const step = steps.find((s) => s.id === picked) ?? firstLeft
    const [list, setList] = useState(false)
    const [ticked, setTicked] = useState<Record<string, Set<string>>>({})

    const colour = useMemo(() => mealColours(steps), [steps])
    const tint = colour(step?.meals ?? [])
    const going = onTheGo(steps, done)
    const doneCount = steps.filter((s) => done[s.id] !== undefined).length
    const at = step ? steps.indexOf(step) : steps.length
    const isDone = !!step && done[step.id] !== undefined
    const waiting = step && going.find((g) => g.next === step.id && g.due > now)
    const following = step && steps.slice(at + 1).find((s) => done[s.id] === undefined)

    const scroller = useRef<HTMLDivElement>(null)
    useEffect(() => {
        scroller.current?.scrollTo({ top: 0 })
    }, [step?.id])

    const complete = () => {
        if (!step) return
        setNow(Date.now())
        if (!isDone) onChange({ ...session, done: { ...done, [step.id]: Date.now() } })
        setPicked(null)
    }
    const undo = () => {
        if (!step) return
        const next = { ...done }
        delete next[step.id]
        onChange({ ...session, done: next })
        setPicked(step.id)
    }
    const back = () => {
        if (at > 0) setPicked(steps[at - 1].id)
    }

    // Escape takes one layer off: the list first, then the screen.
    const escape = useRef(() => {})
    useEffect(() => {
        escape.current = () => (list ? setList(false) : onClose())
    })
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') escape.current()
        }
        window.addEventListener('keydown', onKey)
        const overflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        return () => {
            window.removeEventListener('keydown', onKey)
            document.body.style.overflow = overflow
        }
    }, [])

    return createPortal(
        <div
            role="dialog"
            aria-modal="true"
            aria-label="Cooking the plan"
            className="fixed inset-0 z-[60] flex flex-col bg-white"
        >
            {/* The top of the screen takes the colour of the meal you're on, running into the step below it. */}
            <div
                className="shrink-0 pb-4 transition-colors duration-300"
                style={{ background: tint }}
            >
                <div className="flex items-center gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6">
                    <OverlayCloseButton onClose={onClose} />
                    <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px] font-medium text-neutral-900">
                            {step ? `Step ${at + 1} of ${steps.length}` : 'All done'}
                        </p>
                        {step && (
                            <p className="text-[13px] tabular-nums text-neutral-900">
                                About {roughTime(minutesLeft(plan, done))} left
                            </p>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={() => setList((l) => !l)}
                        aria-expanded={list}
                        className="h-11 shrink-0 bg-white px-4 text-[13px] font-medium text-neutral-900 hover:bg-neutral-100"
                    >
                        {list ? 'Back to step' : 'All steps'}
                    </button>
                </div>

                <div
                    role="progressbar"
                    aria-label="Steps done"
                    aria-valuemin={0}
                    aria-valuemax={steps.length}
                    aria-valuenow={doneCount}
                    className="mx-4 mt-4 h-1 bg-black/15 sm:mx-6"
                >
                    <div
                        className="h-1 bg-neutral-900 transition-[width]"
                        style={{ width: `${(doneCount / steps.length) * 100}%` }}
                    />
                </div>

                {going.length > 0 && (
                    <ul
                        aria-label="Cooking now"
                        className="flex gap-2 overflow-x-auto px-4 pt-3 scrollbar-none sm:px-6"
                    >
                        {going.map((g) => (
                            <GoingTile
                                key={g.id}
                                item={g}
                                colour={colour(steps.find((s) => s.id === g.id)?.meals ?? [])}
                                now={now}
                                onOpen={
                                    g.next
                                        ? () => {
                                              setPicked(g.next!)
                                              setList(false)
                                          }
                                        : undefined
                                }
                            />
                        ))}
                    </ul>
                )}
            </div>

            <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
                {step && !list && (
                    <div className="transition-colors duration-300" style={{ background: tint }}>
                        <div className="mx-auto w-full max-w-2xl px-5 pb-6 pt-2 text-neutral-900 sm:px-8 sm:pb-9 sm:pt-6">
                            <p className="text-[15px] leading-snug">
                                {step.meals.length > 1
                                    ? `${stepTitle(step)}: ${step.meals.join(', ')}`
                                    : stepTitle(step)}
                            </p>
                            <h2 className="mt-2 text-[24px] font-normal leading-[1.3] tracking-[-0.015em] sm:text-[32px]">
                                <StepText text={step.text} />
                            </h2>
                            <p className="mt-3 text-[15px]">{timing(step)}</p>
                        </div>
                    </div>
                )}
                <div className="mx-auto w-full max-w-2xl px-5 py-6 sm:px-8 sm:py-8">
                    {list ? (
                        <StepList
                            steps={steps}
                            done={done}
                            colour={colour}
                            current={step?.id}
                            onPick={(id) => {
                                setPicked(id)
                                setList(false)
                            }}
                        />
                    ) : step ? (
                        <div className="flex flex-col gap-6">
                            {waiting && (
                                <p className="bg-[#f4f4f4] px-4 py-3.5 text-[15px] text-neutral-900">
                                    Not ready until {clock(waiting.due)}. A good time to wash up.
                                </p>
                            )}
                            {step.amounts.length > 0 && (
                                <StepAmounts
                                    amounts={step.amounts}
                                    colour={colour}
                                    {...(MEASURED.has(step.kind)
                                        ? {
                                              ticked: ticked[step.id],
                                              onToggle: (name: string) =>
                                                  setTicked((t) => {
                                                      const next = new Set(t[step.id])
                                                      if (!next.delete(name)) next.add(name)
                                                      return { ...t, [step.id]: next }
                                                  }),
                                          }
                                        : {})}
                                />
                            )}
                            {step.notes.length > 0 && (
                                <ul className="flex flex-col gap-2 text-[15px] leading-snug text-neutral-700">
                                    {step.notes.map((n) => (
                                        <li key={n} className="border-l-2 border-neutral-900 pl-3">
                                            {n}
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {following && !isDone && (
                                <p className="border-t border-hairline pt-4 text-[14px] leading-snug text-neutral-500">
                                    Next: {stepTitle(following)}. {following.text}
                                </p>
                            )}
                        </div>
                    ) : (
                        <div className="py-10 text-center">
                            <h2 className="text-[30px] font-normal tracking-[-0.02em]">
                                That’s the plan cooked
                            </h2>
                            <p className="mt-2 text-[15px] text-neutral-600">
                                {plan.boxes} boxes made. Tick the meals off on the planner as you
                                eat them.
                            </p>
                        </div>
                    )}
                </div>
            </div>

            <div className="flex shrink-0 gap-3 border-t border-hairline px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
                {isDone ? (
                    <>
                        <BigButton
                            variant="secondary"
                            onClick={undo}
                            icon="fa-solid fa-rotate-left"
                        >
                            Not done
                        </BigButton>
                        <BigButton
                            variant="primary"
                            onClick={() => setPicked(null)}
                            icon="fa-solid fa-arrow-right"
                            iconRight
                        >
                            Carry on
                        </BigButton>
                    </>
                ) : (
                    <>
                        <BigButton
                            variant="secondary"
                            onClick={back}
                            disabled={at === 0}
                            icon="fa-solid fa-arrow-left"
                        >
                            Back
                        </BigButton>
                        <BigButton
                            variant="primary"
                            onClick={step ? complete : onFinish}
                            icon="fa-solid fa-check"
                            iconRight
                        >
                            {step ? 'Done' : 'Finish'}
                        </BigButton>
                    </>
                )}
            </div>
        </div>,
        document.body
    )
}

/** Steps where you measure things out, so each line ticks off as it goes in. */
const MEASURED = new Set<CookStep['kind']>(['gather', 'prep', 'cook', 'staple'])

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
    return `${hands}, then ${s.passive.mins} min ${where}. Press Done when it goes on.`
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
    const cls = `flex h-14 items-center gap-3 pr-3.5 ${ready ? 'bg-neutral-900 text-white' : 'bg-white text-neutral-900'}`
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
