import { Types } from 'mongoose'
import {
    MONTH_RE,
    buildFinanceMonth,
    financeApplyResult,
    planFinanceImport,
    type FinanceApplyResult,
    type FinanceMonth,
    type FinanceState,
    type GroupRef,
    type ImportOp,
    type ImportPlan,
    type PotRef,
} from '@adminlife/shared'
import FinanceGroup from '../models/FinanceGroup'
import FinanceRow from '../models/FinanceRow'
import FinancePot from '../models/FinancePot'
import FinanceEntry from '../models/FinanceEntry'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import type { SoftDeleteBy } from '../lib/softDelete'

/**
 * Finance plan import, as the apply contract (docs/mcp-plan.md §3.2):
 * read the sheet → plan (pure, shared) → if it's a real run, execute the ops
 * and write one audit entry. The paste UI (POST /api/finances/import) and the
 * MCP tool both come through `applyFinance`, so a dry run in either shows
 * exactly what the other would write.
 */

/** Where the sheet is read from and written to. Mongo in the app; in memory in tests. */
export interface FinanceStore {
    /** Every group, row and pot, plus `month`'s entries (none if `month` isn't a valid month). */
    load(userId: string, month: string): Promise<FinanceState>
    /** Run the planner's ops in order. Removals are soft deletes, stamped with `by`. */
    execute(userId: string, ops: ImportOp[], by: SoftDeleteBy): Promise<void>
}

const id = (v: unknown) => String(v)

export const mongoFinanceStore: FinanceStore = {
    async load(userId, month) {
        const [groups, rows, pots, entries] = await Promise.all([
            FinanceGroup.find({ user: userId }).sort({ order: 1, createdAt: 1 }).lean(),
            FinanceRow.find({ user: userId }).sort({ order: 1, createdAt: 1 }).lean(),
            FinancePot.find({ user: userId }).lean(),
            MONTH_RE.test(month) ? FinanceEntry.find({ user: userId, month }).lean() : Promise.resolve([]),
        ])
        return {
            groups: groups.map((g) => ({ ...g, _id: id(g._id) })),
            rows: rows.map((r) => ({ ...r, _id: id(r._id), group: id(r.group), pot: r.pot ? id(r.pot) : null })),
            pots: pots.map((p) => ({ _id: id(p._id), group: id(p.group), name: p.name })),
            entries: entries.map((e) => ({ _id: id(e._id), row: id(e.row), month: e.month, amount: e.amount })),
        } as FinanceState
    },

    async execute(userId, ops, by) {
        const newGroupIds: Types.ObjectId[] = []
        const newPotIds: Types.ObjectId[] = []
        const groupId = (ref: GroupRef) => ('id' in ref ? ref.id : newGroupIds[ref.newIndex])
        const potId = (ref: PotRef) => (ref === null ? null : 'id' in ref ? ref.id : newPotIds[ref.newIndex])

        for (const op of ops) {
            switch (op.kind) {
                case 'createGroup': {
                    const g = await FinanceGroup.create({
                        user: userId,
                        name: op.name,
                        type: op.type,
                        order: op.order,
                        startMonth: op.startMonth,
                        endMonth: null,
                    })
                    newGroupIds[op.index] = g._id as Types.ObjectId
                    break
                }
                case 'updateGroup':
                    await FinanceGroup.updateOne({ _id: op.id, user: userId }, { $set: op.set })
                    break
                case 'createPot': {
                    const p = await FinancePot.create({ user: userId, group: groupId(op.group), name: op.name, order: op.order })
                    newPotIds[op.index] = p._id as Types.ObjectId
                    break
                }
                case 'createRow':
                    await FinanceRow.create({
                        user: userId,
                        group: groupId(op.group),
                        pot: potId(op.pot),
                        name: op.name,
                        order: op.order,
                        recurring: op.recurring,
                        month: op.month,
                        startMonth: op.startMonth,
                        recurringAmount: op.recurringAmount,
                        budgeted: op.budgeted,
                        budgetType: op.budgetType,
                        trackedFrom: op.trackedFrom,
                        weeklyAmount: op.weeklyAmount,
                    })
                    break
                case 'updateRow': {
                    const set = { ...op.set }
                    if (set.pot && typeof set.pot === 'object') set.pot = potId(set.pot as PotRef)
                    await FinanceRow.updateOne({ _id: op.id, user: userId }, { $set: set })
                    break
                }
                case 'clearEntry':
                    await FinanceEntry.softDeleteOne({ user: userId, row: op.row, month: op.month }, by)
                    break
            }
        }
    },
}

export interface FinanceDeps {
    store: FinanceStore
    audit: typeof recordAuditFor
    newAuditId(): string
}

const defaultDeps: FinanceDeps = {
    store: mongoFinanceStore,
    audit: recordAuditFor,
    newAuditId: () => new Types.ObjectId().toHexString(),
}

function planMonth(payload: unknown): string {
    const m = (payload as { month?: unknown } | null)?.month
    return typeof m === 'string' ? m.trim() : ''
}

/**
 * Plan a finance import and, unless it's a dry run (or the plan has errors),
 * apply it. Returns the apply-contract result and the planner's own output
 * (the paste UI still reads its summary).
 */
export async function applyFinance(
    ctx: AuditContext,
    payload: unknown,
    opts: { dryRun: boolean },
    deps: FinanceDeps = defaultDeps
): Promise<{ result: FinanceApplyResult; plan: ImportPlan }> {
    const state = await deps.store.load(ctx.userId, planMonth(payload))
    const plan = planFinanceImport(payload, state)
    if (plan.errors.length || opts.dryRun) {
        return { result: financeApplyResult(plan, state, { dryRun: opts.dryRun }), plan }
    }

    const auditId = deps.newAuditId()
    const result = financeApplyResult(plan, state, { dryRun: false, auditId })
    const tokenId = ctx.auth && ctx.auth.kind !== 'session' ? ctx.auth.tokenId : null
    const summary = {
        month: result.summary.month,
        created: result.summary.created,
        updated: result.summary.updated,
        deleted: result.summary.deleted,
        totals: result.summary.totals,
    }
    try {
        await deps.store.execute(ctx.userId, plan.ops, { source: ctx.source, tokenId, auditId })
    } catch (err) {
        // Some ops may have run: say so in the log, with the full intended diff.
        await deps.audit(ctx, 'finance.import', { ...summary, failed: true, error: String((err as Error)?.message ?? err) }, result.changes, auditId)
        throw err
    }
    await deps.audit(ctx, 'finance.import', summary, result.changes, auditId)
    return { result, plan }
}

/** One month of the sheet, for reading (GET /api/export/finance-month, get_finance_month). */
export async function readFinanceMonth(userId: string, month: string, store: FinanceStore = mongoFinanceStore): Promise<FinanceMonth> {
    return buildFinanceMonth(await store.load(userId, month), month)
}
