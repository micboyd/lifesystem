import api from './api'
import type { GoalsView } from '@adminlife/shared/goals/read'
import type { GoalTier } from '@adminlife/shared/goals/tiers'
import type { ApiResponse, Goal, GoalMeasure, ServedBy } from '../types'

export interface GoalInput {
    title: string
    description?: string | null
    targetDate?: string | null
    progress?: number
    status?: Goal['status']
    progressMode?: Goal['progressMode']
    linkedHabits?: string[]
    startDate?: string
    measure?: Pick<GoalMeasure, 'unit' | 'start' | 'target'> | null
    servedBy?: ServedBy | null
    /** null clears it: a supporting goal. */
    goalTier?: GoalTier | null
}

export async function listGoals(): Promise<Goal[]> {
    const res = await api.get<ApiResponse<Goal[]>>('/goals')
    return res.data.data
}

export async function createGoal(input: GoalInput): Promise<Goal> {
    const res = await api.post<ApiResponse<Goal>>('/goals', input)
    return res.data.data
}

export async function updateGoal(id: string, input: Partial<GoalInput>): Promise<Goal> {
    const res = await api.put<ApiResponse<Goal>>(`/goals/${id}`, input)
    return res.data.data
}

export async function deleteGoal(id: string): Promise<void> {
    await api.delete(`/goals/${id}`)
}

export async function addMilestone(goalId: string, title: string): Promise<Goal> {
    const res = await api.post<ApiResponse<Goal>>(`/goals/${goalId}/milestones`, { title })
    return res.data.data
}

export async function updateMilestone(
    goalId: string,
    milestoneId: string,
    fields: {
        title?: string
        completed?: boolean
        notes?: string
        dueDate?: string | null
        targetValue?: number | null
    }
): Promise<Goal> {
    const res = await api.put<ApiResponse<Goal>>(
        `/goals/${goalId}/milestones/${milestoneId}`,
        fields
    )
    return res.data.data
}

export async function deleteMilestone(goalId: string, milestoneId: string): Promise<Goal> {
    const res = await api.delete<ApiResponse<Goal>>(`/goals/${goalId}/milestones/${milestoneId}`)
    return res.data.data
}

export async function reorderMilestones(goalId: string, ids: string[]): Promise<Goal> {
    const res = await api.put<ApiResponse<Goal>>(`/goals/${goalId}/milestones/order`, { ids })
    return res.data.data
}

/** Every goal, life and fitness, judged on the server the way the MCP judges them. */
export async function listAllGoals(): Promise<GoalsView> {
    const res = await api.get<ApiResponse<GoalsView>>('/export/goals')
    return res.data.data
}

/** A number goal's running total on a day; a second entry for the same day replaces it. */
export async function addGoalEntry(
    goalId: string,
    entry: { date: string; value: number; note?: string }
): Promise<Goal> {
    const res = await api.post<ApiResponse<Goal>>(`/goals/${goalId}/entries`, entry)
    return res.data.data
}

export async function deleteGoalEntry(goalId: string, date: string): Promise<Goal> {
    const res = await api.delete<ApiResponse<Goal>>(`/goals/${goalId}/entries/${date}`)
    return res.data.data
}
