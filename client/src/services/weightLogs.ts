import api from './api'
import type { ApiResponse, BodyFatMethod, BodyMeasurements, WeightLog } from '../types'

/**
 * One weigh-in as it is sent. Every measurement is optional and every omitted
 * one is *cleared* server-side, so a partial payload is a deliberate erasure —
 * send what the reading actually contained.
 */
export interface WeightLogPayload extends BodyMeasurements {
    /** "YYYY-MM-DD" — the day the reading was taken. */
    date: string
    /** Bodyweight in kilograms. */
    weight: number
    /** Waist in centimetres; omit or send undefined to clear. */
    waist?: number
    /** Body fat percentage; omit or send undefined to clear. */
    bodyFat?: number
    /** How the body fat was measured; sent with body fat. */
    bodyFatMethod?: BodyFatMethod
    notes?: string
}

/** List weigh-ins oldest-first, optionally from `since` (YYYY-MM-DD) onwards. */
export async function listWeightLogs(since?: string): Promise<WeightLog[]> {
    const res = await api.get<ApiResponse<WeightLog[]>>('/weight-logs', {
        params: since ? { since } : undefined,
    })
    return res.data.data
}

/** Record a weigh-in, replacing any existing reading for the same date. */
export async function saveWeightLog(payload: WeightLogPayload): Promise<WeightLog> {
    const res = await api.post<ApiResponse<WeightLog>>('/weight-logs', payload)
    return res.data.data
}

/**
 * Correct an existing weigh-in by id — its date too. Its photos follow it to
 * the new date; a day that already has a weigh-in is refused (409).
 */
export async function updateWeightLog(id: string, payload: WeightLogPayload): Promise<WeightLog> {
    const res = await api.put<ApiResponse<WeightLog>>(`/weight-logs/${id}`, payload)
    return res.data.data
}

/** Deletes the weigh-in and every photo in it. */
export async function deleteWeightLog(id: string): Promise<void> {
    await api.delete(`/weight-logs/${id}`)
}
