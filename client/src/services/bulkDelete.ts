import api from './api'
import type { ApiResponse } from '../types'

/**
 * Every library's bulk delete: `POST <base>/bulk-delete` with `{ ids }`. The
 * server deletes each as its single delete would (same knock-on effects) and
 * answers how many went.
 */
export async function bulkDelete(base: string, ids: string[], extra: Record<string, unknown> = {}): Promise<number> {
    const res = await api.post<ApiResponse<{ deleted: number }>>(`${base}/bulk-delete`, { ids, ...extra })
    return res.data.data.deleted
}

export const bulkDeleteExercises = (ids: string[]) => bulkDelete('/exercises', ids)
export const bulkDeleteWorkouts = (ids: string[]) => bulkDelete('/workouts', ids)
export const bulkDeleteSessions = (ids: string[]) => bulkDelete('/conditioning', ids)
export const bulkDeleteMeals = (ids: string[]) => bulkDelete('/meals', ids)
export const bulkDeleteNutritionPhases = (ids: string[]) => bulkDelete('/nutrition-phases', ids)
/** Completed planner entries are kept, as the single delete's default tick does. */
export const bulkDeletePlans = (ids: string[], opts: { removeLibrary?: boolean } = {}) =>
    bulkDelete('/plans', ids, { keepCompleted: true, removeLibrary: !!opts.removeLibrary })
export const bulkDeleteRoutes = (ids: string[]) => bulkDelete('/walks/library', ids)
export const bulkDeleteBirthdays = (ids: string[]) => bulkDelete('/birthdays', ids)
/** Locked notes need their own password, so the server skips them. */
export const bulkDeleteNotes = (ids: string[]) => bulkDelete('/notes', ids)
export const bulkDeleteWorkoutLogs = (ids: string[]) => bulkDelete('/workout-logs', ids)
/** Each one's linked Garmin run is released, as a single delete does. */
export const bulkDeleteConditioningLogs = (ids: string[]) => bulkDelete('/conditioning-logs', ids)
export const bulkDeleteWeightLogs = (ids: string[]) => bulkDelete('/weight-logs', ids)
export const bulkDeleteFitnessGoals = (ids: string[]) => bulkDelete('/fitness-goals', ids)
