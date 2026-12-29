import api from './api'
import type { ApiResponse, Block, BlockInput } from '../types'

/** Blocks touching the range, both ends included. */
export async function listBlocks(start: string, end: string): Promise<Block[]> {
    const res = await api.get<ApiResponse<Block[]>>('/blocks', { params: { start, end } })
    return res.data.data
}

/** Add a block, or change the one with `id`. Refused if it overlaps another. */
export async function saveBlock(input: BlockInput, id?: string): Promise<void> {
    const fields = { name: input.name, start_date: input.startDate, end_date: input.endDate, color: input.color }
    await api.post('/blocks/apply', id ? { update: [{ id, ...fields, note: input.note || null }] } : { add: [{ ...fields, note: input.note }] })
}

export async function deleteBlock(id: string): Promise<void> {
    await api.post('/blocks/apply', { remove: [{ id }] })
}
