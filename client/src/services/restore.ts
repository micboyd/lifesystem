import api from './api'
import type { ApiResponse } from '../types'

/** The collections whose deletes can be undone (mirrors server/src/lib/restore.ts). */
export type RestoreKind =
    | 'fitnessPlanEntry'
    | 'fitnessPlanNote'
    | 'mealPlanEntry'
    | 'event'
    | 'timebox'
    | 'todo'
    | 'totalRow'
    | 'totalValue'

/**
 * What it takes to undo one delete: the deleted documents, as the server
 * returned them, or the day to take back off a repeating series' skip list.
 */
export type RestoreItem =
    | { kind: RestoreKind; docs: object[] }
    | { kind: 'event' | 'timebox'; unskip: { id: string; date: string } }

/** Put deleted documents back with their original ids. Returns how many came back. */
export async function restoreDeleted(items: RestoreItem[]): Promise<number> {
    const res = await api.post<ApiResponse<{ restored: number }>>('/restore', { items })
    return res.data.data.restored
}
