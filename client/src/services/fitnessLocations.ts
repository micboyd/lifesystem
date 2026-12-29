import api from './api'
import type { ApiResponse, FitnessLocation, FitnessLocationColor } from '../types'

export async function listLocations(): Promise<FitnessLocation[]> {
    const res = await api.get<ApiResponse<FitnessLocation[]>>('/fitness-plan/locations')
    return res.data.data
}

export async function createLocation(fields: { name: string; color: FitnessLocationColor }): Promise<FitnessLocation> {
    const res = await api.post<ApiResponse<FitnessLocation>>('/fitness-plan/locations', fields)
    return res.data.data
}

export async function updateLocation(
    id: string,
    fields: Partial<Pick<FitnessLocation, 'name' | 'color'>>
): Promise<FitnessLocation> {
    const res = await api.put<ApiResponse<FitnessLocation>>(`/fitness-plan/locations/${id}`, fields)
    return res.data.data
}

/** Delete a location; planner items there are left without one. */
export async function deleteLocation(id: string): Promise<void> {
    await api.delete(`/fitness-plan/locations/${id}`)
}
