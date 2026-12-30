import Library, { type LibraryCategory } from '../Library'
import { useEffect } from 'react'
import DropdownMenu from '../DropdownMenu'
import LineIcon from '../LineIcon'
import {
    NUTRITION_PHASE_KINDS,
    NUTRITION_PHASE_LABELS,
    type MacroGoals,
    type NutritionPhase,
} from '../../types'
import { formatDateShort, formatWeekRange, MONTHS, todayKey } from '../../lib/calendar'
import { BarButton, NextAction, NextBlock, PageHero, SectionTitle, Tag } from '../Blok'
import { currentPhaseTargets } from '../../lib/nutrition'
import { byClosest } from '../../lib/phaseOrder'

/**
 * The phase library: dated stretches of eating with their own targets.
 *
 * Phases live in Nutrition because this module is what runs on them — Today reads
 * the live targets and appends dated adjustments, Progress and the planner judge
 * against them. Timeline only reads them for its projection.
 * Day-precise on purpose: a cut rarely starts on the 1st of a month.
 */

/** Plans by kind: cut, maintain, gain. */
const PHASE_CATEGORIES: LibraryCategory<NutritionPhase>[] = NUTRITION_PHASE_KINDS.map((k) => ({
    value: k,
    label: NUTRITION_PHASE_LABELS[k],
    match: (p: NutritionPhase) => p.kind === k,
}))

const PHASE_HEX: Record<NutritionPhase['kind'], string> = { cut: '#BE8F78', maintain: '#A9AA82', gain: '#8C9BB5' }

/** Library order for plans: nearest in time first. */
const closestFirst = (phases: NutritionPhase[]) => byClosest(phases, todayKey())

/** The macros a phase actually sets, for the summary line. */
function targetSummary(targets: MacroGoals): string {
    const bits: string[] = []
    if (targets.calories) bits.push(`${targets.calories} kcal`)
    if (targets.protein) bits.push(`${targets.protein}g P`)
    if (targets.carbs) bits.push(`${targets.carbs}g C`)
    if (targets.fat) bits.push(`${targets.fat}g F`)
    return bits.length > 0 ? bits.join(' · ') : 'No targets set'
}

export default function PhaseLibrary({
    phases,
    onBulkDelete,
    onImport,
    onNew,
    onOpen,
    onExport,
    openPhaseId,
    onOpened,
}: {
    phases: NutritionPhase[]
    /** Delete these plans (ticked in the list), with their still-planned meals. */
    onBulkDelete: (ids: string[]) => Promise<void>
    /** Switch to the paste-JSON importer. */
    onImport: () => void
    /** Start a new plan. */
    onNew: () => void
    /** Open a plan to edit. */
    onOpen: (phase: NutritionPhase) => void
    /** Open the exporter, where phases are ticked and exported as one set. */
    onExport: () => void
    /** A phase to open for editing on arrival — set when coming from the Timeline page. */
    openPhaseId?: string | null
    /** Called once that request has been honoured, so it fires only once. */
    onOpened?: () => void
}) {
    const startNew = onNew
    const openPlan = onOpen

    // Arriving from the Timeline with a plan to edit: straight into its drawer.
    useEffect(() => {
        if (!openPhaseId) return
        const phase = phases.find((p) => p._id === openPhaseId)
        if (phase) onOpen(phase)
        onOpened?.()
    }, [openPhaseId, phases, onOpened, onOpen])

    const today = todayKey()
    const ordered = [...phases].sort((a, b) => a.startDate.localeCompare(b.startDate))
    const current = ordered.find((p) => p.startDate <= today && p.endDate >= today) ?? null
    const upcoming = ordered.find((p) => p.startDate > today) ?? null
    const lead = current ?? upcoming
    const weekOf = (p: NutritionPhase) => Math.floor(daysBetweenKeys(p.startDate, today) / 7) + 1
    const weeksIn = (p: NutritionPhase) => Math.max(1, Math.ceil((daysBetweenKeys(p.startDate, p.endDate) + 1) / 7))
    const more = phases.length > 0 && (
        <DropdownMenu
            align="right"
            trigger={
                <span aria-label="More plan options" className="grid h-11 w-11 place-items-center bg-[#f4f4f4] text-neutral-900 hover:bg-[#ebebeb] lg:h-10 lg:w-10">
                    <LineIcon name="more" className="h-4 w-4" />
                </span>
            }
            items={[
                { label: 'Import', icon: 'fa-solid fa-file-import', onClick: onImport },
                { label: 'Export', icon: 'fa-solid fa-file-export', onClick: onExport },
            ]}
        />
    )
    const span = (p: NutritionPhase) => Math.max(1, daysBetweenKeys(p.startDate, p.endDate) + 1)
    const total = ordered.reduce((n, p) => n + span(p), 0) || 1

    return (
        <div>
            <PageHero
                eyebrow="Daily targets to steer by"
                title="Plans"
                // Phones: the buttons below are hidden, so the menu goes here and New plan by the search box.
                meta={more}
                actions={
                    <>
                        {more}
                        <BarButton solid onClick={startNew}>
                            New plan
                        </BarButton>
                    </>
                }
            />

            {phases.length === 0 ? (
                <div className="mt-8 bg-[#f4f4f4] px-5 py-8">
                    <p className="font-medium">No plans yet</p>
                    <p className="mt-1 max-w-[60ch] text-neutral-600">
                        A plan is a dated stretch of eating (a cut, a gain or maintenance) with daily targets. The planner shows them as a guide; you fill in the meals.
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                        <BarButton solid onClick={startNew}>
                            New plan
                        </BarButton>
                        <BarButton onClick={onImport}>Import</BarButton>
                    </div>
                </div>
            ) : (
                <>
                    {lead && (
                        <div className="mt-6 sm:mt-8">
                            <NextBlock
                                label={current ? 'Now' : 'Next'}
                                meta={
                                    current
                                        ? `${NUTRITION_PHASE_LABELS[lead.kind]} · week ${weekOf(lead)} of ${weeksIn(lead)}`
                                        : `${NUTRITION_PHASE_LABELS[lead.kind]} · starts ${formatDateShort(lead.startDate)}`
                                }
                                title={targetSentence(currentPhaseTargets(lead)) || lead.name}
                                body={
                                    [
                                        lead.name,
                                        typeof lead.weeklyRate === 'number' && lead.weeklyRate !== 0
                                            ? `aiming for ${lead.weeklyRate > 0 ? '+' : '−'}${Math.abs(lead.weeklyRate)} kg a week`
                                            : null,
                                        `until ${formatDateShort(lead.endDate)}`,
                                    ]
                                        .filter(Boolean)
                                        .join(', ') + (lead.notes ? `. ${lead.notes}` : '.')
                                }
                                actions={
                                    <NextAction primary onClick={() => openPlan(lead)}>
                                        Edit plan
                                    </NextAction>
                                }
                            />
                        </div>
                    )}

                    <section aria-labelledby="nut-phases" className="mt-10 sm:mt-12">
                        <div className="mb-3.5">
                            <SectionTitle id="nut-phases">Timeline</SectionTitle>
                        </div>
                        <div
                            className="flex flex-col gap-1 sm:grid"
                            style={{ gridTemplateColumns: ordered.map((p) => `${Math.max(4, (span(p) / total) * 100)}fr`).join(' ') }}
                        >
                            {ordered.map((p) => {
                                const now = p === current
                                const past = p.endDate < today
                                const { calories } = currentPhaseTargets(p)
                                return (
                                    <button
                                        key={p._id}
                                        type="button"
                                        onClick={() => openPlan(p)}
                                        className={`min-w-0 px-3 py-3 text-left transition-colors ${now ? 'bg-[#e9dfd3]' : past ? 'bg-[#f4f4f4] text-neutral-600' : 'bg-[#f7f7f7] hover:bg-[#efefef]'}`}
                                    >
                                        <p className="label-caps truncate text-[11px]">{monthSpan(p.startDate, p.endDate)}</p>
                                        <p className={`mt-1 truncate ${now ? 'font-semibold' : 'font-medium'}`}>
                                            {NUTRITION_PHASE_LABELS[p.kind]}
                                            {calories ? ` · ${calories.toLocaleString('en-GB')}` : ''}
                                            {now ? ' · now' : ''}
                                        </p>
                                        <p className="truncate text-[12px]">{p.name}</p>
                                    </button>
                                )
                            })}
                        </div>
                    </section>

                    <section aria-labelledby="nut-menus" className="mt-10 sm:mt-12">
                        <div className="mb-3.5">
                            <SectionTitle id="nut-menus">All plans</SectionTitle>
                        </div>
                        <Library
                            id="nutritionPlans"
                            noun="plan"
                            items={phases}
                            order={closestFirst}
                            searchText={(p) => `${p.name} ${NUTRITION_PHASE_LABELS[p.kind]} ${p.notes ?? ''}`}
                            categories={PHASE_CATEGORIES}
                            categoryLabel="Kind"
                            color={(p) => PHASE_HEX[p.kind]}
                            meta={(p) => `${formatWeekRange(p.startDate, p.endDate)} · ${targetSummary(currentPhaseTargets(p))}`}
                            tag={(p) => (p === current ? <Tag tone="done">Now</Tag> : null)}
                            columns={[
                                { head: 'Status', width: '170px', render: (p) => phaseStatus(p, today).label },
                            ]}
                            onOpen={openPlan}
                            openLabel="Open"
                            onDelete={onBulkDelete}
                            action={
                                <BarButton solid onClick={startNew} className="sm:hidden">
                                    New plan
                                </BarButton>
                            }
                            deleteNote="Meals you’ve planned yourself stay on the planner. This can’t be undone."
                            empty={{ title: 'No plans yet' }}
                        />
                    </section>
                </>
            )}
        </div>
    )
}

/** "2,700 kcal, 200 g protein". */
function targetSentence(t: MacroGoals): string {
    return [t.calories ? `${t.calories.toLocaleString('en-GB')} kcal` : null, t.protein ? `${t.protein} g protein` : null].filter(Boolean).join(', ')
}

function daysBetweenKeys(a: string, b: string): number {
    return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}

/** "Sep–Mar", "Apr on" for an open-ended one. */
function monthSpan(start: string, end: string): string {
    const m = (k: string) => MONTHS[Number(k.slice(5, 7)) - 1].slice(0, 3)
    return m(start) === m(end) && start.slice(0, 4) === end.slice(0, 4) ? m(start) : `${m(start)}–${m(end)}`
}

// ─── Phase card ─────────────────────────────────────────────────────────────────

/** Where a phase sits relative to today, for the card's footer. */
function phaseStatus(phase: NutritionPhase, today: string): { label: string; tone: string } {
    const days = (a: string, b: string) =>
        Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
    if (today < phase.startDate) {
        const n = days(today, phase.startDate)
        return { label: `Starts in ${n} day${n === 1 ? '' : 's'}`, tone: 'text-neutral-500' }
    }
    if (today > phase.endDate) return { label: 'Finished', tone: 'text-neutral-500' }
    const left = days(today, phase.endDate)
    return {
        label: `Now · ${left} day${left === 1 ? '' : 's'} left`,
        tone: 'text-neutral-900',
    }
}

