import { Types } from 'mongoose'
import {
    EditBlocksInput,
    blockDatesError,
    blockRange,
    blocksOverlap,
    type ApplyError,
    type ApplyResult,
    type BlockView,
    type Change,
} from '@adminlife/shared'
import Block from '../models/Block'
import type { AuditContext } from '../lib/audit'
import { recordAuditFor } from '../lib/audit'
import { newAuditId, runWrite, type WriteDeps } from './apply'
import { ukToday } from './nutrition'
import { applyResult, plain, zodErrors } from './refs'

/**
 * Blocks: reading them, and the one write path the app and edit_blocks share.
 * Overlaps are checked on the final result of the whole call, so two blocks
 * can move together. Deletes are outright, as on the calendar; the audit
 * entry keeps each removed block whole.
 */

const defaultDeps: Pick<WriteDeps, 'audit' | 'newAuditId'> = { audit: recordAuditFor, newAuditId }

interface Fields {
    name: string
    startDate: string
    endDate: string
    color: string
    note?: string
}
type BlockLean = Fields & { _id: Types.ObjectId }

const FIELDS = ['name', 'startDate', 'endDate', 'color', 'note'] as const
const fieldsOf = (b: Fields): Fields => ({ name: b.name, startDate: b.startDate, endDate: b.endDate, color: b.color, ...(b.note && { note: b.note }) })
const keyOf = (b: Fields) => `${b.name} · ${blockRange(b)}`

/** Blocks touching the range, first to last. An end left out is open. */
export async function readBlocks(userId: string, q: { start?: string; end?: string }, today = ukToday()): Promise<BlockView[]> {
    const blocks = await Block.find({
        user: userId,
        ...(q.end && { startDate: { $lte: q.end } }),
        ...(q.start && { endDate: { $gte: q.start } }),
    })
        .sort({ startDate: 1 })
        .lean<BlockLean[]>()
    return blocks.map((b) => ({ id: String(b._id), ...fieldsOf(b), current: b.startDate <= today && today <= b.endDate }))
}

export async function applyEditBlocks(
    ctx: AuditContext,
    payload: unknown,
    opts: { dryRun: boolean },
    deps: Pick<WriteDeps, 'audit' | 'newAuditId'> = defaultDeps
): Promise<ApplyResult<Record<string, unknown>>> {
    const parsed = EditBlocksInput.safeParse(payload)
    if (!parsed.success) return applyResult({ errors: zodErrors(parsed.error), warnings: [], changes: [] }, opts)
    const input = parsed.data
    if (!input.add?.length && !input.update?.length && !input.remove?.length)
        return applyResult({ errors: [{ path: '', message: 'Send at least one block to add, update or remove.' }], warnings: [], changes: [] }, opts)

    const user = ctx.userId
    const stored = await Block.find({ user }).sort({ startDate: 1 }).lean<BlockLean[]>()
    const byId = new Map(stored.map((b) => [String(b._id), b]))
    const errors: ApplyError[] = []
    const warnings: string[] = []
    const changes: Change[] = []
    const creates: Fields[] = []
    const updates: { id: string; fields: Fields }[] = []
    const removes: string[] = []
    /** Blocks this call adds or changes, with where each was asked for. */
    const changed: { path: string; fields: Fields }[] = []

    const claimed = new Map<string, string>()
    const claim = (ref: string, path: string): BlockLean | null => {
        const block = byId.get(ref.trim().toLowerCase())
        if (!block) {
            errors.push({ path, message: `No block has the id ${ref}.` })
            return null
        }
        const id = String(block._id)
        if (claimed.has(id)) {
            errors.push({ path, message: `“${block.name}” is already changed by ${claimed.get(id)}; change each block once.` })
            return null
        }
        claimed.set(id, path)
        return block
    }
    const checkDates = (fields: Fields, path: string): boolean => {
        const message = blockDatesError(fields)
        if (message) errors.push({ path, message })
        return !message
    }

    input.add?.forEach((a, i) => {
        const path = `add.${i}`
        const fields = fieldsOf({ name: a.name, startDate: a.start_date, endDate: a.end_date, color: a.color ?? 'neutral', note: a.note })
        if (!checkDates(fields, path)) return
        creates.push(fields)
        changed.push({ path, fields })
        changes.push({ op: 'create', entity: 'Block', key: keyOf(fields), after: { ...fields } })
    })

    input.update?.forEach((u, i) => {
        const path = `update.${i}`
        const block = claim(u.id, path)
        if (!block) return
        const before = fieldsOf(block)
        const fields = fieldsOf({
            name: u.name ?? before.name,
            startDate: u.start_date ?? before.startDate,
            endDate: u.end_date ?? before.endDate,
            color: u.color ?? before.color,
            note: u.note === undefined ? before.note : (u.note ?? undefined),
        })
        if (!checkDates(fields, path)) return
        changed.push({ path, fields })
        const moved = FIELDS.filter((k) => before[k] !== fields[k])
        if (!moved.length) {
            warnings.push(`${path}: “${block.name}” already looks like that; nothing to change.`)
            return
        }
        updates.push({ id: String(block._id), fields })
        changes.push({
            op: 'update',
            entity: 'Block',
            id: String(block._id),
            key: keyOf(before),
            before: Object.fromEntries(moved.map((k) => [k, before[k] ?? null])),
            after: Object.fromEntries(moved.map((k) => [k, fields[k] ?? null])),
        })
    })

    input.remove?.forEach((r, i) => {
        const block = claim(r.id, `remove.${i}`)
        if (!block) return
        removes.push(String(block._id))
        changes.push({ op: 'delete', entity: 'Block', id: String(block._id), key: keyOf(block), before: plain(block) })
    })

    // Each added or changed block against the untouched ones and the ones before it in the call.
    const settled: Fields[] = stored.filter((b) => !claimed.has(String(b._id)))
    for (const { path, fields } of changed) {
        for (const other of settled) {
            if (blocksOverlap(fields, other)) errors.push({ path, message: `“${fields.name}” overlaps “${other.name}” (${blockRange(other)}).` })
        }
        settled.push(fields)
    }

    return runWrite(ctx, 'calendar.edit_blocks', { errors, warnings, changes }, opts, deps, async (session) => {
        if (removes.length) await Block.deleteMany({ _id: { $in: removes }, user }, { session })
        for (const { id, fields } of updates) {
            await Block.updateOne({ _id: id, user }, fields.note ? { $set: fields } : { $set: fields, $unset: { note: 1 } }, { session })
        }
        if (creates.length) await Block.create(creates.map((c) => ({ user, ...c })), { session, ordered: true })
        return new Map() // The changes already carry each removed block whole.
    })
}
