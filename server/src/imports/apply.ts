import { Types, type ClientSession } from 'mongoose'
import type { ApplyError, ApplyResult, Change } from '@adminlife/shared'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import type { SoftDeleteBy } from '../lib/softDelete'
import { inTransaction } from '../lib/transaction'
import { applyResult } from './refs'

/**
 * The end every MCP write shares: nothing on errors, a dry run or no changes;
 * else `execute` and one audit entry in one transaction. Each removed
 * document `execute` returns goes into the audit entry whole. A failure rolls
 * back and is itself recorded.
 */

export interface WriteDeps {
    audit: typeof recordAuditFor
    newAuditId(): string
    today(): string
}

export function by(ctx: AuditContext, auditId: string): SoftDeleteBy {
    return { source: ctx.source, tokenId: ctx.auth && ctx.auth.kind !== 'session' ? ctx.auth.tokenId : null, auditId }
}

export function withRemovedDocs(changes: Change[], removed: Map<string, Record<string, unknown>>): Change[] {
    return changes.map((c) => (c.op === 'delete' && c.id && removed.has(c.id) ? { ...c, before: removed.get(c.id) } : c))
}

export const newAuditId = () => new Types.ObjectId().toHexString()

export interface Prepared<S> {
    errors: ApplyError[]
    warnings: string[]
    changes: Change[]
    extra?: S
}

export async function runWrite<S extends Record<string, unknown>>(
    ctx: AuditContext,
    action: string,
    p: Prepared<S>,
    opts: { dryRun: boolean },
    deps: Pick<WriteDeps, 'audit' | 'newAuditId'>,
    execute: (session: ClientSession, by: SoftDeleteBy) => Promise<Map<string, Record<string, unknown>>>,
    transaction: typeof inTransaction = inTransaction
): Promise<ApplyResult<S>> {
    if (p.errors.length || opts.dryRun || p.changes.length === 0) return applyResult(p, { dryRun: opts.dryRun })
    const auditId = deps.newAuditId()
    const result = applyResult(p, { dryRun: false, auditId })
    const summary = { created: result.summary.created, updated: result.summary.updated, deleted: result.summary.deleted }
    try {
        await transaction(async (session) => {
            const removed = await execute(session, by(ctx, auditId))
            await deps.audit(ctx, action, summary, withRemovedDocs(result.changes, removed), auditId, session)
        })
    } catch (err) {
        await deps.audit(ctx, action, { ...summary, failed: true, rolledBack: true, error: String((err as Error)?.message ?? err) }, result.changes, auditId)
        throw err
    }
    return result
}
