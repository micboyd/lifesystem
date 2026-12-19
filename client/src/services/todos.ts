import api from './api'
import type { RestoreItem } from './restore'
import type { ApiResponse, Todo, TodoSummary } from '../types'

export async function listTodos(from: string, to: string = from): Promise<Todo[]> {
    const res = await api.get<ApiResponse<Todo[]>>('/todos', { params: { from, to } })
    return res.data.data
}

export async function todoSummary(date: string): Promise<TodoSummary> {
    const res = await api.get<ApiResponse<TodoSummary>>('/todos/summary', { params: { date } })
    return res.data.data
}

/** Open items left on days before `before`. */
export async function listOverdue(before: string): Promise<Todo[]> {
    const res = await api.get<ApiResponse<Todo[]>>('/todos/overdue', { params: { before } })
    return res.data.data
}

export interface TodoInput {
    text: string
    date?: string
    parent?: string | null
    notes?: string
    flagged?: boolean
}

export async function createTodo(input: TodoInput): Promise<Todo> {
    const res = await api.post<ApiResponse<Todo>>('/todos', input)
    return res.data.data
}

export async function updateTodo(
    id: string,
    fields: Partial<Pick<Todo, 'text' | 'notes' | 'done' | 'flagged' | 'order' | 'parent'>>
): Promise<Todo> {
    const res = await api.put<ApiResponse<Todo>>(`/todos/${id}`, fields)
    return res.data.data
}

export async function reorderTodos(ids: string[]): Promise<void> {
    await api.put('/todos/reorder', { ids })
}

/** Deletes the item and everything nested under it. */
export async function deleteTodo(id: string): Promise<RestoreItem[]> {
    const res = await api.delete<ApiResponse<{ ids: string[]; docs: object[] }>>(`/todos/${id}`)
    return [{ kind: 'todo', docs: res.data.data.docs }]
}

/** Moves items (with their sub-items) to another day. */
export async function moveTodos(ids: string[], date: string, openOnly = false): Promise<number> {
    const res = await api.post<ApiResponse<{ moved: number }>>('/todos/move', { ids, date, openOnly })
    return res.data.data.moved
}

/** Copies items (with their sub-items, unticked) to a day, or under a parent. */
export async function copyTodos(ids: string[], target: { date: string; parent?: string }): Promise<Todo[]> {
    const res = await api.post<ApiResponse<Todo[]>>('/todos/copy', { ids, ...target })
    return res.data.data
}
