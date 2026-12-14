import api from './api'
import type { ApiResponse, FitnessGoal } from '../types'

export type FitnessGoalInput = Partial<Omit<FitnessGoal, '_id' | 'createdAt' | 'updatedAt'>>

export async function listFitnessGoals(): Promise<FitnessGoal[]> {
    return (await api.get<ApiResponse<FitnessGoal[]>>('/fitness-goals')).data.data
}

export async function createFitnessGoal(fields: FitnessGoalInput): Promise<FitnessGoal> {
    return (await api.post<ApiResponse<FitnessGoal>>('/fitness-goals', fields)).data.data
}

export async function updateFitnessGoal(id: string, fields: FitnessGoalInput): Promise<FitnessGoal> {
    return (await api.put<ApiResponse<FitnessGoal>>(`/fitness-goals/${id}`, fields)).data.data
}

export async function deleteFitnessGoal(id: string): Promise<void> {
    await api.delete(`/fitness-goals/${id}`)
}
