/**
 * The contract every importer's apply function returns (docs/mcp-plan.md §3.2).
 * A dry run and a real run return the same shape; only a real run writes,
 * and only a real run carries an `auditId`.
 */

export type ChangeOp = 'create' | 'update' | 'delete' | 'place'

/** One document-level write, with the fields it touches. */
export interface Change {
    op: ChangeOp
    /** The model written: 'FinanceRow', 'Meal', 'FitnessPlanEntry', … */
    entity: string
    /** Missing on a create (the id doesn't exist yet). */
    id?: string
    /** A human handle: a name, or "Group → Row". */
    key: string
    /** Updates: the changed fields' old values. Deletes: the whole document. */
    before?: Record<string, unknown>
    /** Creates: the new document. Updates: the changed fields' new values. */
    after?: Record<string, unknown>
}

export interface ApplyError {
    /** Where in the payload the problem is ('' for the whole payload). */
    path: string
    message: string
}

/** A choice the caller has to make before the write can go ahead. */
export interface Decision {
    kind: string
    key: string
    options: string[]
    message: string
}

export interface ApplyResult<S = Record<string, never>> {
    dryRun: boolean
    /** False when there are errors; then nothing was written. */
    ok: boolean
    errors: ApplyError[]
    warnings: string[]
    decisions?: Decision[]
    summary: { created: number; updated: number; deleted: number } & S
    changes: Change[]
    /** The audit entry for an applied write. */
    auditId?: string
}

/** Count creates, updates and deletes in a change list. */
export function countChanges(changes: Change[]): { created: number; updated: number; deleted: number } {
    let created = 0
    let updated = 0
    let deleted = 0
    for (const c of changes) {
        if (c.op === 'create' || c.op === 'place') created += 1
        else if (c.op === 'update') updated += 1
        else deleted += 1
    }
    return { created, updated, deleted }
}
