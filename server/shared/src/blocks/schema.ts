import { z } from 'zod'
import { CALENDAR_COLOURS } from '../calendar/schema'
import { DateString } from '../nutrition/schema'
import { BLOCK_NAME_MAX, BLOCK_NOTE_MAX } from './rules'

/** Inputs for the blocks MCP tools. They check shape; the server checks the dates are real and that no two blocks overlap. */

const Name = z.string().trim().min(1).max(BLOCK_NAME_MAX)
const Note = z.string().trim().max(BLOCK_NOTE_MAX)
const Color = z.enum(CALENDAR_COLOURS)
const BlockId = z.string().min(1).describe('The block id, from get_blocks.')

export const EditBlocksInput = z.object({
    add: z
        .array(
            z.object({
                name: Name.describe('What the period is for, e.g. "Rugby and running base".'),
                start_date: DateString.describe('First day.'),
                end_date: DateString.describe('Last day, inclusive.'),
                color: Color.optional().describe('Defaults to neutral.'),
                note: Note.optional().describe('Plain text.'),
            })
        )
        .max(50)
        .optional(),
    update: z
        .array(
            z.object({
                id: BlockId,
                name: Name.optional(),
                start_date: DateString.optional(),
                end_date: DateString.optional().describe('Last day, inclusive.'),
                color: Color.optional(),
                note: Note.nullable().optional().describe('null removes the note.'),
            })
        )
        .max(50)
        .optional(),
    remove: z.array(z.object({ id: BlockId })).max(50).optional(),
})
export type EditBlocksInputT = z.infer<typeof EditBlocksInput>
