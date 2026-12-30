import { useCallback, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import ModuleLayout from '../components/ModuleLayout'
import { ICON_BUTTON, ICON_BUTTON_SIZE, PageHero, TextTabs } from '../components/Blok'
import DropdownMenu, { type MenuEntry } from '../components/DropdownMenu'
import StrengthLibraries from '../components/StrengthLibraries'
import ConditioningLibrary from '../components/ConditioningLibrary'
import PlanLibrary from '../components/PlanLibrary'
import WorkoutsLog from '../components/WorkoutsLog'
import ConditioningSessionsLog from '../components/ConditioningSessionsLog'
import ConditioningRecords from '../components/conditioning/ConditioningRecords'
import WeekBar from '../components/planner/WeekBar'
import FitnessWeeklyPlanner from '../components/FitnessWeeklyPlanner'
import FitnessCoach, { type CoachView } from '../components/coach/FitnessCoach'
import CoachWeekDrawer from '../components/coach/CoachWeekDrawer'
import BodyMetrics from '../components/BodyMetrics'
import FitnessExportCenter from '../components/FitnessExportCenter'
import { FITNESS_TABS, fitnessParams, fitnessPlace, type FitnessTab } from '../lib/fitnessNav'
import { todayKey } from '../lib/calendar'
import { weekFromUrl, weekToUrl } from '../lib/weekInUrl'
import { FITNESS_GOALS, isOldFitnessGoalsLink } from '../lib/goalLinks'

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
    const today = todayKey()
    // The planner's week. The other tabs aren't about one, so it's only in the planner's URL.
    const week = weekFromUrl(searchParams.get('week'), today)
    const [lastWeek, setLastWeek] = useState(week)
    const setWeek = (monday: string) => {
        setLastWeek(monday)
        setSearchParams(weekToUrl(monday, today), { replace: true })
    }
    // The view each tab was left on, so coming back to it doesn't start over.
    const [lastView, setLastView] = useState<Partial<Record<FitnessTab, string>>>({})
    const [exportOpen, setExportOpen] = useState(false)
    const [ideasOpen, setIdeasOpen] = useState(false)
    // Set when applying a plan sends us to the planner, so it opens on the day
    // the plan starts. Cleared as soon as the user picks a tab themselves.
    const [plannerStart, setPlannerStart] = useState<string | null>(null)

    const go = useCallback(
        (to: FitnessTab, toView = '', toWeek?: string) => {
            setLastView((prev) => ({ ...prev, [tab]: view, [to]: toView }))
            if (toWeek) setLastWeek(toWeek)
            setSearchParams({
                ...fitnessParams({ tab: to, view: toView }),
                ...(to === 'planner' ? weekToUrl(toWeek ?? lastWeek, todayKey()) : {}),
            })
        },
        [tab, view, lastWeek, setSearchParams]
    )
    const openPlanner = (startOn: string | null = null) => {
        setIdeasOpen(false)
        setPlannerStart(startOn)
        go('planner', '', weekFromUrl(startOn, today))
    }

    if (isOldFitnessGoalsLink(searchParams.get('tab'), searchParams.get('view')))
        return <Navigate to={FITNESS_GOALS} replace />

    /** The Library tab's head, with everything but "New …" in one menu. */
    const libraryHeader = (items: MenuEntry[]) => (
        <div className="mb-6 sm:mb-8">
            <div className="flex items-center justify-between gap-4 sm:items-end">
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
            {tab === 'planner' && <WeekBar week={week} onWeek={setWeek} />}
            <main className="px-5 pb-24 pt-5 sm:px-10 sm:pt-8">
                {tab === 'planner' && (
                    <FitnessWeeklyPlanner
                        week={week}
                        onWeek={setWeek}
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

                {tab === 'coach' && (
                    <FitnessCoach
                        view={view as CoachView}
                        onView={(v) => go('coach', v)}
                        onOpenIdeas={() => setIdeasOpen(true)}
                        onOpenPlanner={() => openPlanner()}
                    />
                )}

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
