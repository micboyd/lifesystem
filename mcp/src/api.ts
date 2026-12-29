import {
    ApiError,
    type ApiClient,
    type ApiClientFactory,
    type ApplyResult,
    type BlockView,
    type BodyLogView,
    type GoalsView,
    type TrainingPlansView,
    type PersonalBestsView,
    type SavingsTargetsView,
    type WeeklyReviewView,
    type CalendarRead,
    type FinanceApplyResult,
    type FinanceMonth,
    type FitnessLibraryView,
    type FitnessPlannerView,
    type MealLibraryItem,
    type MealPlanner,
    type NutritionPlanView,
} from '@adminlife/shared'

/**
 * The ApiClient for the stdio build: the AdminLife REST API over HTTPS with
 * a personal access token. Every request says it comes from the MCP server
 * and which tool made it, which the audit log records.
 */
export interface HttpApiOptions {
    /** The API host, e.g. https://<app>.herokuapp.com (a trailing /api is fine). */
    baseUrl: string
    token: string
    version: string
    fetch?: typeof fetch
}

export function normaliseBaseUrl(raw: string): string {
    return raw.trim().replace(/\/+$/, '').replace(/\/api$/, '')
}

export function httpApi(opts: HttpApiOptions): ApiClientFactory {
    const base = normaliseBaseUrl(opts.baseUrl)
    const doFetch = opts.fetch ?? fetch

    return (tool: string): ApiClient => {
        async function call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
            const res = await doFetch(`${base}/api${path}`, {
                method,
                headers: {
                    Authorization: `Bearer ${opts.token}`,
                    'X-AdminLife-Client': `mcp/${opts.version}`,
                    'X-AdminLife-Tool': tool,
                    Accept: 'application/json',
                    ...(body !== undefined && { 'Content-Type': 'application/json' }),
                },
                ...(body !== undefined && { body: JSON.stringify(body) }),
            })
            const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
            return { status: res.status, json }
        }
        const fail = (status: number, json: Record<string, unknown>) =>
            new ApiError(status, typeof json.message === 'string' ? json.message : `AdminLife answered ${status}.`)

        return {
            async getFinanceMonth(month) {
                const { status, json } = await call('GET', `/export/finance-month?month=${encodeURIComponent(month)}`)
                if (status !== 200) throw fail(status, json)
                return json.data as FinanceMonth
            },
            async applyFinancePlan(plan, { dryRun }) {
                const { status, json } = await call('POST', `/finances/import${dryRun ? '?dryRun=1' : ''}`, plan)
                // A plan with errors comes back as a 400 that still carries the full result.
                if ((status === 200 || status === 400) && json.result) return json.result as FinanceApplyResult
                throw fail(status, json)
            },
            async getMealLibrary(q) {
                const params = new URLSearchParams()
                if (q.query) params.set('query', q.query)
                if (q.types?.length) params.set('types', q.types.join(','))
                return read<MealLibraryItem[]>(`/export/meals${params.size ? `?${params}` : ''}`)
            },
            async getNutritionPlans(q) {
                return read<NutritionPlanView[]>(`/export/nutrition-plans${q.activeOnly ? `?active_on=${encodeURIComponent(q.date)}` : ''}`)
            },
            async getMealPlanner(q) {
                return read<MealPlanner>(`/export/meal-planner?start=${encodeURIComponent(q.start)}&end=${encodeURIComponent(q.end)}`)
            },
            planMeals: (input, { dryRun }) => write('/meal-plan/apply', input, dryRun),
            saveMeals: (input, { dryRun }) => write('/meals/save', input, dryRun),
            adjustPlanTargets: (input, { dryRun }) => write('/nutrition-phases/adjust-targets', input, dryRun),
            deleteMeals: (input, { dryRun }) => write('/meals/delete', input, dryRun),
            clearMealPlanner: (input, { dryRun }) => write('/meal-plan/clear-range', input, dryRun),
            createNutritionPlan: (input, { dryRun }) => write('/nutrition-phases/create', input, dryRun),
            editNutritionPlan: (input, { dryRun }) => write('/nutrition-phases/edit', input, dryRun),
            deleteNutritionPlan: (input, { dryRun }) => write('/nutrition-phases/delete', input, dryRun),
            async getFitnessLibrary(q) {
                const params = new URLSearchParams({ scope: q.scope })
                if (q.query) params.set('query', q.query)
                return read<FitnessLibraryView>(`/export/fitness-library?${params}`)
            },
            async getFitnessPlanner(q) {
                return read<FitnessPlannerView>(
                    `/export/fitness-planner?start=${encodeURIComponent(q.start)}&end=${encodeURIComponent(q.end)}${q.details ? '&details=1' : ''}`
                )
            },
            saveFitnessLibrary: (input, { dryRun }) => write('/fitness-library/save', input, dryRun),
            editFitnessPlanner: (input, { dryRun }) => write('/fitness-plan/apply', input, dryRun),
            deleteFitnessItems: (input, { dryRun }) => write('/fitness-library/delete', input, dryRun),
            async getCalendar(q) {
                const params = new URLSearchParams({ start: q.start, end: q.end })
                if (q.calendar) params.set('calendar', q.calendar)
                if (q.query) params.set('query', q.query)
                return read<CalendarRead>(`/export/calendar?${params}`)
            },
            editCalendarEvents: (input, { dryRun }) => write('/events/apply', input, dryRun),
            editCalendars: (input, { dryRun }) => write('/calendars/apply', input, dryRun),
            getBlocks: (q) => {
                const params = new URLSearchParams()
                if (q.start) params.set('start', q.start)
                if (q.end) params.set('end', q.end)
                return read<BlockView[]>(`/blocks${params.size ? `?${params}` : ''}`)
            },
            editBlocks: (input, { dryRun }) => write('/blocks/apply', input, dryRun),
            getBodyLog: (q) => read<BodyLogView>(`/export/body-log?${new URLSearchParams({ start: q.start, end: q.end })}`),
            saveBodyLog: (input, { dryRun }) => write('/weight-logs/apply', input, dryRun),
            getGoals: (q) => {
                const params = new URLSearchParams()
                if (q.status) params.set('status', q.status)
                if (q.dueBefore) params.set('due_before', q.dueBefore)
                if (q.tier) params.set('tier', q.tier)
                return read<GoalsView>(`/export/goals${params.size ? `?${params}` : ''}`)
            },
            saveGoals: (input, { dryRun }) => write('/goals/apply', input, dryRun),
            deleteGoals: (input, { dryRun }) => write('/goals/delete', input, dryRun),
            getTrainingPlans: (q) => {
                const params = new URLSearchParams()
                if (q.plan) params.set('plan', q.plan)
                if (q.schedule) params.set('schedule', '1')
                return read<TrainingPlansView>(`/export/training-plans${params.size ? `?${params}` : ''}`)
            },
            saveTrainingPlan: (input, { dryRun }) => write('/plans/save', input, dryRun),
            deleteTrainingPlan: (input, { dryRun }) => write('/plans/delete', input, dryRun),
            saveFitnessLogs: (input, { dryRun }) => write('/workout-logs/apply', input, dryRun),
            getSavingsTargets: () => read<SavingsTargetsView>('/export/savings-targets'),
            getWeeklyReview: (q) => read<WeeklyReviewView>(`/export/weekly-review?today=${q.today}`),
            saveSavingsTarget: (input, { dryRun }) => write('/savings-targets/save', input, dryRun),
            getPersonalBests: (q) => {
                const params = new URLSearchParams()
                if (q.exercise) params.set('exercise', q.exercise)
                if (q.since) params.set('since', q.since)
                return read<PersonalBestsView>(`/export/personal-bests${params.size ? `?${params}` : ''}`)
            },
        }

        async function read<T>(path: string): Promise<T> {
            const { status, json } = await call('GET', path)
            if (status !== 200) throw fail(status, json)
            return json.data as T
        }

        // A payload with errors comes back as a 400 that still carries the full result.
        async function write<S>(path: string, input: unknown, dryRun: boolean): Promise<ApplyResult<S>> {
            const { status, json } = await call('POST', `${path}${dryRun ? '?dryRun=1' : ''}`, input)
            if ((status === 200 || status === 400) && json.result) return json.result as ApplyResult<S>
            throw fail(status, json)
        }
    }
}
