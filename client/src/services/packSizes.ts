import api from './api'
import type { ApiResponse } from '../types'
import type { PackSize } from '../lib/shopping'

/**
 * Pack sizes: how each ingredient is sold ("a head of broccoli ≈ 380 g"), one
 * per ingredient, shared by every recipe — what the shopping list's "≈ 3 heads" comes from.
 */

export async function listPackSizes(): Promise<PackSize[]> {
    return (await api.get<ApiResponse<PackSize[]>>('/shopping/units')).data.data
}

/** Sets one ingredient's size — adds it, or replaces the one it has. */
export async function savePackSize(name: string, unit: string, grams: number): Promise<PackSize> {
    return (await api.put<ApiResponse<PackSize>>('/shopping/units', { name, unit, grams })).data
        .data
}

export async function deletePackSize(id: string): Promise<void> {
    await api.delete(`/shopping/units/${id}`)
}
