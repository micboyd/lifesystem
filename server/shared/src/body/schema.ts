import { z } from 'zod'
import { DateString } from '../nutrition/schema'
import { BODY_FAT_METHODS } from '../judging/types'

/**
 * Inputs for the body-measurement tools. One reading per day. On a day that
 * already has one, a field left out keeps its value and null clears it.
 */

export { BODY_FAT_METHODS }
export type { BodyFatMethod } from '../judging/types'

/** The most days get_body_log reads at once. */
export const MAX_BODY_LOG_DAYS = 731

const cm = z.number().positive().max(300).nullable().optional()

/** Tool field → WeightLog field, for every tape measurement. */
export const TAPE_FIELDS = {
    waist_cm: 'waist',
    chest_cm: 'chest',
    hips_cm: 'hips',
    neck_cm: 'neck',
    arm_left_cm: 'armLeft',
    arm_right_cm: 'armRight',
    thigh_left_cm: 'thighLeft',
    thigh_right_cm: 'thighRight',
} as const

export const BodyReadingInput = z.object({
    date: DateString,
    weight_kg: z.number().positive().max(400).optional().describe('Needed for a new day. Can’t be cleared.'),
    body_fat_pct: z.number().positive().max(100).nullable().optional(),
    body_fat_method: z.enum(BODY_FAT_METHODS).nullable().optional().describe('scan (DEXA or similar), scale (smart scales) or estimate.'),
    waist_cm: cm,
    chest_cm: cm,
    hips_cm: cm,
    neck_cm: cm,
    arm_left_cm: cm,
    arm_right_cm: cm,
    thigh_left_cm: cm,
    thigh_right_cm: cm,
    notes: z.string().max(2000).nullable().optional(),
})
export type BodyReadingInputT = z.infer<typeof BodyReadingInput>

export const SaveBodyLogInput = z.object({
    readings: z.array(BodyReadingInput).max(400).optional(),
    remove: z.array(DateString).max(400).optional().describe('Days whose reading to remove. A day with progress photos is refused.'),
})
export type SaveBodyLogInputT = z.infer<typeof SaveBodyLogInput>
