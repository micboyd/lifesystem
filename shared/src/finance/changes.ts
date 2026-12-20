import { countChanges, type ApplyResult, type Change } from '../diff'
import type { FinanceState, ImportChange, ImportOp, ImportPlan, ImportSummary, PotRef } from './plan'

/**
 * Turn the planner's ops into the field-level change list of the apply
 * contract: what each write touches, with before and after values, keyed by
 * names a person recognises ("Bills → Rent").
 */
export function financeChanges(ops: ImportOp[], state: FinanceState): Change[] {
    const groups = new Map(state.groups.map((g) => [g._id, g]))
    const rows = new Map(state.rows.map((r) => [r._id, r]))
    const pots = new Map(state.pots.map((p) => [p._id, p]))
    const newGroups: string[] = []
    const newPots: string[] = []

    const groupName = (ref: { id: string } | { newIndex: number }) =>
        'id' in ref ? (groups.get(ref.id)?.name ?? ref.id) : (newGroups[ref.newIndex] ?? `new group ${ref.newIndex + 1}`)
    const potName = (ref: PotRef | unknown): string | null => {
        if (ref === null || ref === undefined) return null
        if (typeof ref === 'object' && 'id' in (ref as object)) {
            const id = (ref as { id: string }).id
            return pots.get(id)?.name ?? id
        }
        if (typeof ref === 'object' && 'newIndex' in (ref as object)) return newPots[(ref as { newIndex: number }).newIndex] ?? null
        return String(ref)
    }
    const rowKey = (id: string) => {
        const r = rows.get(id)
        return r ? `${groups.get(r.group)?.name ?? r.group} → ${r.name}` : id
    }
    const pick = (doc: Record<string, unknown> | undefined, keys: string[]) =>
        Object.fromEntries(keys.map((k) => [k, k === 'pot' ? potName(doc?.[k] ? { id: doc[k] } : null) : (doc?.[k] ?? null)]))
    const withPot = (set: Record<string, unknown>) => ('pot' in set ? { ...set, pot: potName(set.pot) } : set)

    const out: Change[] = []
    for (const op of ops) {
        switch (op.kind) {
            case 'createGroup':
                newGroups[op.index] = op.name
                out.push({
                    op: 'create',
                    entity: 'FinanceGroup',
                    key: op.name,
                    after: { name: op.name, type: op.type, startMonth: op.startMonth, order: op.order },
                })
                break
            case 'updateGroup': {
                const g = groups.get(op.id)
                out.push({
                    op: 'update',
                    entity: 'FinanceGroup',
                    id: op.id,
                    key: g?.name ?? op.id,
                    before: pick(g as unknown as Record<string, unknown>, Object.keys(op.set)),
                    after: op.set,
                })
                break
            }
            case 'createPot':
                newPots[op.index] = op.name
                out.push({
                    op: 'create',
                    entity: 'FinancePot',
                    key: `${groupName(op.group)} → pot "${op.name}"`,
                    after: { group: groupName(op.group), name: op.name },
                })
                break
            case 'createRow': {
                const { kind: _kind, group, pot, ...rest } = op
                out.push({
                    op: 'create',
                    entity: 'FinanceRow',
                    key: `${groupName(group)} → ${op.name}`,
                    after: { group: groupName(group), pot: potName(pot), ...rest },
                })
                break
            }
            case 'updateRow':
                out.push({
                    op: 'update',
                    entity: 'FinanceRow',
                    id: op.id,
                    key: rowKey(op.id),
                    before: pick(rows.get(op.id) as unknown as Record<string, unknown>, Object.keys(op.set)),
                    after: withPot(op.set),
                })
                break
            case 'clearEntry': {
                const entry = state.entries.find((e) => e.row === op.row && e.month === op.month)
                out.push({
                    op: 'delete',
                    entity: 'FinanceEntry',
                    ...(entry?._id && { id: entry._id }),
                    key: `${rowKey(op.row)} (${op.month} manual figure)`,
                    before: { row: op.row, month: op.month, amount: entry?.amount ?? null },
                })
                break
            }
        }
    }
    return out
}

/** The finance-specific part of an apply result's summary. */
export interface FinancePlanSummary {
    month: string
    totals: ImportSummary['totals']
    groupsCreated: string[]
    /** Row by row, what the month shows before and after. */
    rows: ImportChange[]
    /** Rows in the app the plan doesn't mention — left as they are. */
    untouched: ImportSummary['untouched']
}

export type FinanceApplyResult = ApplyResult<FinancePlanSummary>

/** Build the apply-contract result for a planned finance import. */
export function financeApplyResult(
    plan: ImportPlan,
    state: FinanceState,
    opts: { dryRun: boolean; auditId?: string }
): FinanceApplyResult {
    const ok = plan.errors.length === 0
    const changes = ok ? financeChanges(plan.ops, state) : []
    const s = plan.summary
    return {
        dryRun: opts.dryRun,
        ok,
        errors: plan.errors.map((message) => ({ path: '', message })),
        warnings: s.warnings,
        summary: {
            ...countChanges(changes),
            month: s.month,
            totals: s.totals,
            groupsCreated: s.groupsCreated,
            rows: s.changes,
            untouched: s.untouched,
        },
        changes,
        ...(opts.auditId && { auditId: opts.auditId }),
    }
}
