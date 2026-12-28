import { useCallback, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import ModuleLayout from '../components/ModuleLayout'
import { ICON_BUTTON, ICON_BUTTON_SIZE, PageHero, TextTabs } from '../components/Blok'
import DropdownMenu, { type MenuEntry } from '../components/DropdownMenu'
import StrengthLibraries from '../components/StrengthLibraries'
import ConditioningLibrary from '../components/ConditioningLibrary'
import PlanLibrary from '../components/PlanLibrary'
import WorkoutsLog from '../components/WorkoutsLog'
import ConditioningSessionsLog from '../components/ConditioningSessionsLog'
import ConditioningRecords from '../components/conditioning/ConditioningRecords'
import FitnessWeeklyPlanner from '../components/FitnessWeeklyPlanner'
import FitnessCoach, { type CoachView } from '../components/coach/FitnessCoach'
import CoachWeekDrawer from '../components/coach/CoachWeekDrawer'
import FitnessGoals from '../components/fitnessGoals/FitnessGoals'
import BodyMetrics from '../components/BodyMetrics'
import FitnessExportCenter from '../components/FitnessExportCenter'
import { FITNESS_TABS, fitnessParams, fitnessPlace, type FitnessTab } from '../lib/fitnessNav'

const TAB_META: Record<FitnessTab, { label: string; icon: string }> = {
    planner: { label: 'Planner', icon: 'fa-solid fa-table-cells' },
    library: { label: 'Library', icon: 'fa-solid fa-dumbbell' },
    history: { label: 'History', icon: 'fa-solid fa-clock-rotate-left' },
    coach: { label: 'Coach', icon: 'fa-solid fa-compass' },
    body: { label: 'Body', icon: 'fa-solid fa-weight-scale' },
}

const LIBRARY_VIEWS = [
    { value: 'workouts', label: 'Workouts' },
    { value: 'conditioning', label: 'Conditioning' },
    { value: 'exercises', label: 'Exercises' },
    { value: 'plans', label: 'Plans' },
]

const HISTORY_VIEWS = [
    { value: 'strength', label: 'Strength' },
    { value: 'conditioning', label: 'Conditioning' },
    { value: 'records', label: 'Conditioning records' },
]

/**
 * Fitness, one question to a tab: what am I doing (Planner), what can I do
 * (Library), what have I done (History), how am I getting on (Coach) and how
 * is my weight going (Body). See lib/fitnessNav for how the URL holds the place.
 */
export default function Fitness() {
    const [searchParams, setSearchParams] = useSearchParams()
    const { tab, view } = fitnessPlace(searchParams.get('tab'), searchParams.get('view'))
    // The view each tab was left on, so coming back to it doesn't start over.
    const [lastView, setLastView] = useState<Partial<Record<FitnessTab, string>>>({})
    const [exportOpen, setExportOpen] = useState(false)
    const [ideasOpen, setIdeasOpen] = useState(false)
    // Set when applying a plan sends us to the planner, so it opens on the week
    // the plan actually starts rather than on this one. Cleared as soon as the
    // user picks a tab themselves, so the planner goes back to opening on today.
    const [plannerStart, setPlannerStart] = useState<string | null>(null)

    const go = useCallback(
        (to: FitnessTab, toView = '') => {
            setLastView((prev) => ({ ...prev, [tab]: view, [to]: toView }))
            setSearchParams(fitnessParams({ tab: to, view: toView }))
        },
        [tab, view, setSearchParams]
    )
    const openPlanner = (startOn: string | null = null) => {
        setIdeasOpen(false)
        setPlannerStart(startOn)
        go('planner')
    }

    /** The Library tab's head, with everything but "New …" in one menu. */
    const libraryHeader = (items: MenuEntry[]) => (
        <div className="mb-6 sm:mb-8">
            <div className="flex items-end justify-between gap-4">
                <PageHero title="Library" className="min-w-0 flex-1" />
                <DropdownMenu
                    align="right"
                    size="medium"
                    trigger={
                        <button type="button" aria-label="Library options" className={`${ICON_BUTTON} ${ICON_BUTTON_SIZE.md}`}>
                            <i className="fa-solid fa-ellipsis" aria-hidden="true" />
                        </button>
                    }
                    items={[
                        ...items,
                        ...(items.length ? ['divider' as const] : []),
                        { label: 'Export fitness data…', icon: 'fa-solid fa-file-export', onClick: () => setExportOpen(true) },
                    ]}
                />
            </div>
            <div className="mt-5 sm:mt-6">
                <TextTabs label="Library" value={view} onChange={(v) => go('library', v)} options={LIBRARY_VIEWS} />
            </div>
        </div>
    )

    return (
        <ModuleLayout
            asideLabel="Library"
            sectionsLabel="Fitness"
            sections={FITNESS_TABS.map((t) => ({
                ...TAB_META[t],
                active: t === tab,
                onClick: () => {
                    setPlannerStart(null)
                    if (t !== tab) go(t, lastView[t])
                },
            }))}
        >
            <main className="px-5 pb-24 pt-5 sm:px-10 sm:pt-8">
                {tab === 'planner' && (
                    // Keyed so a fresh week request remounts the planner on it.
                    <FitnessWeeklyPlanner
                        key={plannerStart ?? 'today'}
                        startOn={plannerStart ?? undefined}
                        onIdeas={() => setIdeasOpen(true)}
                    />
                )}

                {tab === 'library' &&
                    (view === 'plans' ? (
                        <PlanLibrary header={libraryHeader} onApplied={openPlanner} />
                    ) : view === 'conditioning' ? (
                        <ConditioningLibrary header={libraryHeader} />
                    ) : (
                        <StrengthLibraries view={view === 'exercises' ? 'exercises' : 'workouts'} header={libraryHeader} />
                    ))}

                {tab === 'history' && (
                    <>
                        <PageHero title="History" />
                        <div className="mb-6 mt-5 sm:mb-8 sm:mt-6">
                            <TextTabs label="History" value={view} onChange={(v) => go('history', v)} options={HISTORY_VIEWS} />
                        </div>
                        {view === 'records' ? (
                            <ConditioningRecords />
                        ) : view === 'conditioning' ? (
                            <ConditioningSessionsLog />
                        ) : (
                            <WorkoutsLog />
                        )}
                    </>
                )}

                {tab === 'coach' &&
                    (view === 'goals' ? (
                        <FitnessGoals onBack={() => go('coach', 'progress')} />
                    ) : (
                        <FitnessCoach
                            view={view as CoachView}
                            onView={(v) => go('coach', v)}
                            onOpenGoals={() => go('coach', 'goals')}
                            onOpenIdeas={() => setIdeasOpen(true)}
                            onOpenPlanner={() => openPlanner()}
                        />
                    ))}

                {tab === 'body' && <BodyMetrics />}

                <CoachWeekDrawer
                    open={ideasOpen}
                    onClose={() => setIdeasOpen(false)}
                    onOpenPlanner={tab === 'planner' ? undefined : () => openPlanner()}
                />
                <FitnessExportCenter open={exportOpen} onClose={() => setExportOpen(false)} />
            </main>
        </ModuleLayout>
    )
}
