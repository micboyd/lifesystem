import { z } from 'zod'
import { DateString } from '../nutrition/schema'
import { GOAL_TIERS } from './tiers'

/**
 * Inputs for the goal tools. A goal is stored once, in one of two models: a
 * fitness goal (lift, reps, run, body) read from the logs, or a life goal (a
 * number, or milestones). The tools show them as one list and match names
 * across both.
 */

export const GOAL_STATUSES = ['active', 'completed', 'abandoned'] as const
export const GOAL_VERDICTS = ['done', 'on_track', 'at_risk', 'missed', 'no_data'] as const

const Ref = z.string().min(1).max(200)

export const ServedByInput = z.object({
    training_plans: z.array(Ref).max(20).optional().describe('Training plans, by name or id.'),
    nutrition_plans: z.array(Ref).max(20).optional().describe('Nutrition Plans, by name or id.'),
    areas: z.array(z.string().min(1).max(80)).max(20).optional().describe('Free text, such as "Rugby" or "Life plan".'),
})

export const CheckpointInput = z.object({
    due: DateString,
    label: z.string().min(1).max(200),
    weight_kg: z.number().positive().optional().describe('A lift’s weight, or a bodyweight for a body goal.'),
    body_fat_pct: z.number().positive().max(100).optional(),
    distance_km: z.number().positive().optional(),
    time_min: z.number().positive().optional(),
    reps: z.number().int().positive().optional(),
    value: z.number().optional().describe('Number goals: the running total due by then.'),
    done: z.boolean().optional().describe('For a checkpoint with no number: ticked by hand.'),
})

export const MilestoneInput = z.object({
    title: z.string().min(1).max(200),
    due: DateString.optional(),
    target_value: z.number().optional().describe('For a goal with a number: the running total due by then.'),
    done: z.boolean().optional(),
})

export const GoalTrack = z.discriminatedUnion('type', [
    z.object({ type: z.literal('lift'), exercise: z.string().min(1).max(120), kg: z.number().positive(), reps: z.number().int().positive() }),
    z.object({ type: z.literal('reps'), exercise: z.string().min(1).max(120), reps: z.number().int().positive() }),
    z.object({
        type: z.literal('run'),
        km: z.number().positive(),
        minutes: z.number().positive().nullable().optional(),
        on_date: DateString.nullable().optional().describe('Only a run on this day completes it (a race).'),
    }),
    z.object({
        type: z.literal('body'),
        kg: z.number().positive().nullable().optional(),
        body_fat_pct: z.number().positive().max(100).nullable().optional(),
        needs_scan: z.boolean().optional().describe('Only a scan’s body fat can complete it.'),
    }),
    z.object({ type: z.literal('number'), unit: z.string().min(1).max(40), start: z.number(), target: z.number() }),
    z.object({ type: z.literal('milestones'), milestones: z.array(MilestoneInput).max(50).optional() }),
])
export type GoalTrackT = z.infer<typeof GoalTrack>

export const GoalInput = z.object({
    name: Ref.describe('The goal’s name (or id) to edit, or the name of a new goal.'),
    new_name: z.string().min(1).max(120).optional(),
    start: DateString.optional().describe('Logs from this day on count. New goals default to today.'),
    due: DateString.nullable().optional(),
    status: z.enum(GOAL_STATUSES).optional(),
    tier: z
        .enum(GOAL_TIERS)
        .nullable()
        .optional()
        .describe('How much it matters, as the user chose it. null: a supporting goal. Leave it out to keep the current tier.'),
    notes: z.string().max(2000).nullable().optional(),
    served_by: ServedByInput.optional().describe('Replaces what serves the goal.'),
    checkpoints: z.array(CheckpointInput).max(50).optional().describe('Replaces the checkpoints. Life goals keep them as milestones.'),
    track: GoalTrack.optional().describe('What the goal measures. Needed for a new goal.'),
})
export type GoalInputT = z.infer<typeof GoalInput>

export const SaveGoalsInput = z.object({
    goals: z.array(GoalInput).max(50).optional(),
    log: z
        .array(
            z.object({
                goal: Ref,
                date: DateString,
                value: z.number().describe('The running total on that day, not the change.'),
                note: z.string().max(400).optional(),
                remove: z.boolean().optional().describe('true: remove that day’s entry.'),
            })
        )
        .max(200)
        .optional()
        .describe('Entries for number goals. One per day: a second for the same day replaces it.'),
    tick: z
        .array(z.object({ goal: Ref, checkpoint: z.string().min(1).max(200).describe('Its label, or its due date.'), done: z.boolean() }))
        .max(100)
        .optional()
        .describe('Tick or untick checkpoints or milestones by hand.'),
})
export type SaveGoalsInputT = z.infer<typeof SaveGoalsInput>

export const DeleteGoalsInput = z.object({ goals: z.array(Ref).min(1).max(100) })
