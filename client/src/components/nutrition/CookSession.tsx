import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { inOneGo, minutesLeft, onTheGo, roughTime, type CookStep, type OnTheGo } from '../../lib/cookPlan'
import CookScreen, { Checklist, GatherScreen, StepScreen, toggled, useCookView, type CookSheet } from './CookScreen'
import { mealColours } from './cookColours'
import RunningOrder, { rowId } from './RunningOrder'
import { stepTitle, StepText, Swatch, togetherLabel } from './cookParts'
import type { SavedSession } from './savedCook'

/**
 * Cooking the week, on the same screen as cooking one meal (CookScreen): gather
 * everything, then a step at a time in the plan's order, or all of them on one
 * page. Jobs that go together (two trays into the oven) are one step. What a week adds is
 * what's in the oven and on the hob, along the top with about how long each
 * takes. Estimates only, no clock times or countdowns: you go at your own pace.
 * Tapping one brings up the step it's for. Progress is kept on the device.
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

    const [view, setView] = useCookView()
    const all = view === 'all'

    // A step picked by hand (a tile, Back); otherwise the next one to do.
    const [picked, setPicked] = useState<string | null>(null)
    const step = steps.find((s) => s.id === picked) ?? steps.find(isLeft) ?? steps[steps.length - 1]
    const [ticked, setTicked] = useState<Record<string, Set<number>>>({})

    const colour = useMemo(() => mealColours(steps), [steps])
    const going = onTheGo(steps, done)
    // What's on screen: the step, and any done in one go with it.
    const goes = inOneGo(steps)
    const at = goes.findIndex((g) => g.includes(step))
    const go = goes[at]
    const isDone = !go.some(isLeft)
    const waiting = going.filter((g) => go.some((s) => s.id === g.next))

    // Getting everything out is its own screen, so the numbers start after it, as they do for one meal.
    const gather = steps.find((s) => s.kind === 'gather')
    const cooking = goes.filter((g) => g[0] !== gather)
    const isPrep = step === gather
    const number = cooking.indexOf(go) + 1
    const doneCount = cooking.filter((g) => !g.some(isLeft)).length

    const following = isDone ? goes[at + 1]?.[0] : undefined
    const last = !following && !steps.some((s) => !go.includes(s) && isLeft(s))
    const next = () => {
        if (last) return onFinish()
        if (!isDone) onChange({ ...session, done: { ...done, ...Object.fromEntries(go.map((s) => [s.id, true as const])) } })
        // Looking back over done steps goes on one at a time; otherwise it's the next one to do.
        setPicked(following?.id ?? null)
    }
    const undo = () => {
        const left = { ...done }
        for (const s of go) delete left[s.id]
        onChange({ ...session, done: left })
        setPicked(step.id)
    }
    /** Ticked on the all-steps page. Starting on the cooking means everything's out. */
    const toggle = (id: string) => {
        const next = { ...done }
        if (next[id]) delete next[id]
        else {
            next[id] = true
            if (gather) next[gather.id] = true
        }
        onChange({ ...session, done: next })
        setPicked(null)
    }
    // Decided on opening the page, so the first tick doesn't pull it out from under your thumb.
    const [gathering, setGathering] = useState(() => !!gather && isLeft(gather))
    const changeView = (v: typeof view) => {
        setPicked(null)
        setGathering(!!gather && isLeft(gather))
        setView(v)
    }
    // The page opens where you've got to.
    const upTo = Object.keys(done).length > 0 ? step.id : null
    useEffect(() => {
        if (all && upTo) rowOf(upTo)?.scrollIntoView({ block: 'start' })
        // Only on opening: ticking a step shouldn't move the page.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [all])
    const openStep = (id: string) => {
        if (all) rowOf(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
        else setPicked(id)
    }

    const got = new Set(session.got)
    const ingredients = (big: boolean, namesOnly = false) =>
        gather && (
            <Checklist
                namesOnly={namesOnly}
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
    if (gather && (all || !isPrep))
        sheets.push({
            title: 'Ingredients',
            subtitle: `For ${makes}`,
            icon: 'fa-solid fa-list-check',
            count: `${got.size}/${gather.amounts.length}`,
            body: () => ingredients(false),
        })

    return (
        <CookScreen
            name="Cook the week"
            where={all ? `${doneCount} of ${cooking.length} done` : isPrep ? 'Get ready' : `Step ${number} of ${cooking.length}`}
            aside={timeLeft}
            screenKey={all ? 'all' : go[0].id}
            progress={(all ? cooking : goes).map((g) => (!all && g === go) || !g.some(isLeft))}
            view={view}
            onView={changeView}
            sheets={sheets}
            strip={
                going.length > 0 && (
                    <ul aria-label="Cooking now" className="flex shrink-0 gap-2 overflow-x-auto px-4 pt-3 scrollbar-none sm:px-6">
                        {going.map((g) => (
                            <GoingTile
                                key={g.id}
                                item={g}
                                colour={colour(steps.find((s) => s.id === g.id)?.meals ?? [])}
                                onOpen={g.next ? () => openStep(g.next!) : undefined}
                            />
                        ))}
                    </ul>
                )
            }
            canGoBack={at > 0}
            last={last}
            nextLabel={all && doneCount < cooking.length ? 'Close' : all || last ? 'Done' : isPrep ? 'Start cooking' : 'Next'}
            onBack={() => setPicked(goes[at - 1][0].id)}
            // Closing part way keeps your place.
            onNext={all ? (doneCount < cooking.length ? onClose : onFinish) : next}
            onClose={onClose}
        >
            {all ? (
                <>
                    {gather && gathering && (
                        <GatherScreen makes={makes}>
                            <Notes notes={gather.notes} />
                            {ingredients(false, true)}
                            {kit && isLeft(gather) && <Kit>{kit}</Kit>}
                        </GatherScreen>
                    )}
                    <RunningOrder plan={plan} colour={colour} cooking={{ done, onToggle: toggle }} />
                </>
            ) : isPrep ? (
                <GatherScreen makes={makes}>
                    <Notes notes={step.notes} />
                    {ingredients(true, true)}
                    {kit && !isDone && <Kit>{kit}</Kit>}
                </GatherScreen>
            ) : go.length > 1 ? (
                <div className="my-auto flex flex-col gap-6 py-4">
                    <div className="flex items-center gap-4">
                        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-neutral-900 text-lg font-semibold tabular-nums text-white">{number}</span>
                        <p className="min-w-0 text-[15px] leading-snug text-neutral-900">{togetherLabel(go)}</p>
                    </div>
                    {isDone && <Undo onUndo={undo} />}
                    <Waiting on={waiting} />
                    {go.map((s) => (
                        <section key={s.id} className="flex flex-col gap-4 border-t border-hairline pt-6">
                            <p className="flex items-baseline gap-2 text-[15px] text-neutral-900">
                                <Swatch colour={colour(s.meals)} />
                                {stepTitle(s)}
                            </p>
                            <p className="text-xl leading-snug text-neutral-900 sm:text-2xl sm:leading-snug">
                                <StepText text={s.text} />
                            </p>
                            {!isDone && <p className="text-sm text-neutral-500">About {s.hands} min{s.passive && `, then about ${s.passive.mins} min ${WHERE[s.passive.heat]}`}.</p>}
                            <Amounts step={s} colour={colour} ticked={ticked[s.id]} onTicked={(t) => setTicked((was) => ({ ...was, [s.id]: t }))} />
                            <Notes notes={s.notes} />
                        </section>
                    ))}
                </div>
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
                    {isDone ? (
                        <Undo onUndo={undo} />
                    ) : (
                        <p className="text-sm text-neutral-500">{timing(step)}</p>
                    )}
                    <Waiting on={waiting} />
                    <Amounts step={step} colour={colour} ticked={ticked[step.id]} onTicked={(t) => setTicked((was) => ({ ...was, [step.id]: t }))} />
                    <Notes notes={step.notes} />
                </StepScreen>
            )}
        </CookScreen>
    )
}

/** A step on the all-steps page, from the top of any it's done together with. */
const rowOf = (id: string) => document.getElementById(rowId(id))?.closest('li')

function Kit({ children }: { children: ReactNode }) {
    return (
        <section className="mt-3 flex flex-col gap-4">
            <h3 className="text-xl font-medium text-neutral-900">Pans and trays</h3>
            {children}
        </section>
    )
}

function Undo({ onUndo }: { onUndo: () => void }) {
    return (
        <p className="text-sm text-neutral-500">
            You’ve done this one.{' '}
            <button type="button" onClick={onUndo} className="min-h-11 font-medium text-neutral-900 underline underline-offset-4">
                Not done yet
            </button>
        </p>
    )
}

/** What has to be ready before this step. */
function Waiting({ on }: { on: OnTheGo[] }) {
    if (on.length === 0) return null
    return (
        <p className="bg-[#f4f4f4] px-4 py-3.5 text-[15px] text-neutral-900">
            Wait for {on.length > 1 ? 'these' : 'this'} first: {on.map((g) => `${g.label}, about ${g.mins} min ${WHERE[g.heat]}`).join('; ')}.
        </p>
    )
}

function Amounts({
    step,
    colour,
    ticked,
    onTicked,
}: {
    step: CookStep
    colour: (meal: string) => string
    ticked?: Set<number>
    onTicked: (ticked: Set<number>) => void
}) {
    if (step.amounts.length === 0) return null
    return <Checklist items={step.amounts} colour={colour} ticked={ticked} onToggle={MEASURED.has(step.kind) ? (n) => onTicked(toggled(ticked, n)) : undefined} />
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

const WHERE: Record<OnTheGo['heat'], string> = { oven: 'in the oven', hob: 'on the hob', rest: 'left alone' }

/** "About 3 min, then about 20 min in the oven." */
function timing(s: CookStep): string {
    const hands = `About ${s.hands} min`
    if (!s.passive) return `${hands}.`
    if (s.kind === 'preheat')
        return `Takes about ${s.passive.mins} min to heat. Carry on while it does.`
    return `${hands}, then about ${s.passive.mins} min ${WHERE[s.passive.heat]}. Set a timer, then press Next.`
}

function GoingTile({
    item,
    colour,
    onOpen,
}: {
    item: OnTheGo
    colour: string
    onOpen?: () => void
}) {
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
                    About {item.mins} min
                </span>
            </span>
        </>
    )
    const cls = 'flex h-14 items-center gap-3 bg-[#f4f4f4] pr-3.5 text-neutral-900'
    return (
        <li className="shrink-0">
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
