import { useEffect, useState } from 'react'
import Spinner from '../Spinner'
import Alert from '../Alert'
import PhaseLibrary from './PhaseLibrary'
import PhaseExportDrawer from './PhaseExportDrawer'
import PlanDrawer from './PlanDrawer'
import JsonImportPanel from '../JsonImportPanel'
import type { NutritionPhase } from '../../types'
import * as phaseService from '../../services/nutritionPhases'
import { bulkDeleteNutritionPhases } from '../../services/bulkDelete'

/** The message an API error carries, or a fallback. */
function errorMessage(err: unknown, fallback: string): string {
    const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
    return message ?? fallback
}

/**
 * Plans tab: the one place nutrition plans (NutritionPhase in the data) are created, edited and deleted.
 *
 * Other screens (Timeline, Stats, the planner) only read them — the same
 * arrangement as training plans in Fitness.
 */
export default function PhasesTab({
    openPhaseId,
    onOpened,
}: {
    /** A phase to open for editing on arrival — set when coming from the Timeline page. */
    openPhaseId?: string | null
    onOpened?: () => void
}) {
    const [phases, setPhases] = useState<NutritionPhase[]>([])
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState<string | null>(null)
    const [importing, setImporting] = useState(false)
    const [exporting, setExporting] = useState(false)
    // The plan drawer: null = closed, 'new', or the plan being edited.
    const [drawer, setDrawer] = useState<NutritionPhase | 'new' | null>(null)
    const editing = drawer && drawer !== 'new' ? drawer : null

    function reload() {
        return phaseService
            .listNutritionPhases()
            .then(setPhases)
            .catch((err) => setLoadError(errorMessage(err, 'Could not load your plans.')))
            .finally(() => setLoading(false))
    }

    useEffect(() => {
        void reload()
    }, [])

    async function bulkDelete(ids: string[]) {
        await bulkDeleteNutritionPhases(ids)
        const gone = new Set(ids)
        setPhases((prev) => prev.filter((p) => !gone.has(p._id)))
    }


    if (loading) {
        return (
            <div className="flex justify-center py-16">
                <Spinner size="lg" />
            </div>
        )
    }
    if (loadError) return <Alert variant="danger">{loadError}</Alert>

    if (importing) {
        return (
            <JsonImportPanel
                heading="Import plans"
                description="Paste one or many plans — dates, direction and daily targets. Nothing goes on the planner."
                template={BASIC_TEMPLATE}
                notes={<BasicImportNotes />}
                itemNoun="plan"
                onBack={() => setImporting(false)}
                doImport={(data, overwrite) => phaseService.importNutritionPhases(basicOnly(data), overwrite)}
                resource="nutrition-phases"
                existingItems={phases}
                onLibraryChanged={() => void reload()}
                onImported={async () => {
                    await reload()
                    setImporting(false)
                }}
            />
        )
    }

    return (
        <>
            <PhaseLibrary
                phases={phases}
                onBulkDelete={bulkDelete}
                onImport={() => setImporting(true)}
                onNew={() => setDrawer('new')}
                onOpen={setDrawer}
                onExport={() => setExporting(true)}
                // Only handed over once phases have loaded, so the request can't be
                // consumed against an empty list and silently dropped.
                openPhaseId={openPhaseId}
                onOpened={onOpened}
            />
            <PlanDrawer
                open={drawer !== null}
                plan={editing}
                onClose={() => setDrawer(null)}
                onSaved={(plan) => setPhases((prev) => [...prev.filter((p) => p._id !== plan._id), plan])}
                onDeleted={(id) => setPhases((prev) => prev.filter((p) => p._id !== id))}
            />
            <PhaseExportDrawer
                open={exporting}
                phases={phases}
                onClose={() => setExporting(false)}
            />
        </>
    )
}

// ─── Import ─────────────────────────────────────────────────────────────────────

/** What an imported plan keeps. Anything else in the paste (menu, putOnPlanner, goal…) is dropped. */
const BASIC_KEYS = ['name', 'startDate', 'endDate', 'kind', 'targets', 'weeklyRate', 'notes'] as const

function basicPlan(plan: unknown): unknown {
    if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return plan
    const src = plan as Record<string, unknown>
    return Object.fromEntries(BASIC_KEYS.filter((k) => k in src).map((k) => [k, src[k]]))
}

/** A paste reduced to basic plans: a list, `{ plans: [...] }`, or one plan. */
function basicOnly(data: unknown): unknown {
    if (Array.isArray(data)) return data.map(basicPlan)
    if (data && typeof data === 'object' && Array.isArray((data as { plans?: unknown }).plans))
        return { ...(data as object), plans: (data as { plans: unknown[] }).plans.map(basicPlan) }
    return basicPlan(data)
}

/** The basic import format: dates and targets, no meal week. */
const BASIC_TEMPLATE = `[
  // One object per plan. "name", "startDate" and "endDate" are required.
  {
    "name": "Winter cut",
    "startDate": "2026-11-30",                      // YYYY-MM-DD, inclusive
    "endDate": "2027-02-28",
    "kind": "cut",                                  // cut | maintain | gain (default maintain)
    "targets": { "calories": 2400, "protein": 200, "carbs": 220, "fat": 70 },
    "weeklyRate": -0.5,                             // optional, kg/week
    "notes": "Two batch cooks a week"               // optional
  }
]
`

function BasicImportNotes() {
    const f = (s: string) => <span className="font-semibold text-neutral-700">{s}</span>
    return (
        <>
            <p>
                {f('name')}, {f('startDate')} and {f('endDate')} are required; dates are YYYY-MM-DD and inclusive.{' '}
                {f('kind')} is {f('cut')}, {f('maintain')} or {f('gain')} — maintain if left out.
            </p>
            <p>
                {f('targets')} are the daily {f('calories')}, {f('protein')}, {f('carbs')} and {f('fat')} the planner
                shows for each day, and adds up for the week. Leave any out for no target on that one.
            </p>
            <p>
                A plan only guides — no meals go on the planner. Anything else in the paste ({f('menu')},{' '}
                {f('putOnPlanner')}, {f('goal')}…) is ignored.
            </p>
        </>
    )
}
