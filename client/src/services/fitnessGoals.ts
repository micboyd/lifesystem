import api from './api'
import type { ApiResponse, FitnessGoal } from '../types'

export type FitnessGoalInput = Partial<Omit<FitnessGoal, '_id' | 'createdAt' | 'updatedAt'>>

export async function listFitnessGoals(): Promise<FitnessGoal[]> {
    return (await api.get<ApiResponse<FitnessGoal[]>>('/fitness-goals')).data.data
}

export async function createFitnessGoal(fields: FitnessGoalInput): Promise<FitnessGoal> {
    return (await api.post<ApiResponse<FitnessGoal>>('/fitness-goals', fields)).data.data
}

export async function updateFitnessGoal(
    id: string,
    fields: FitnessGoalInput
): Promise<FitnessGoal> {
    return (await api.put<ApiResponse<FitnessGoal>>(`/fitness-goals/${id}`, fields)).data.data
}

export async function deleteFitnessGoal(id: string): Promise<void> {
    await api.delete(`/fitness-goals/${id}`)
}

/** Moves the ticked goals' start date; any whose deadline is before it are skipped. */
export async function setFitnessGoalsStartDate(
    ids: string[],
    startDate: string
): Promise<{ updated: number; skipped: number; goals: FitnessGoal[] }> {
    const res = await api.post<
        ApiResponse<{ updated: number; skipped: number; goals: FitnessGoal[] }>
    >('/fitness-goals/bulk-start-date', { ids, startDate })
    return res.data.data
}
