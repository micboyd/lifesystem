import {
    SaveSavingsTargetInput,
    judging,
    type ApplyError,
    type ApplyResult,
    type Change,
    type SavingsTargetsView,
} from '@adminlife/shared'
import SavingsTarget from '../models/SavingsTarget'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import { newAuditId, runWrite, type WriteDeps } from './apply'
import { ukToday } from './nutrition'
import { applyResult, plain, resolveRef, sameValue, zodErrors } from './refs'

/**
 * get_savings_targets and save_savings_target. The figures come from the
 * app's own calculation (shared judging/savingsPlans planFigures), so a plan
 * Claude makes reads exactly as one made in the app's plan drawer.
 */

const sp = judging.savingsPlans
type Saved = judging.judgingTypes.SavingsTarget
const defaultDeps: WriteDeps = { audit: recordAuditFor, newAuditId, today: () => ukToday() }
const pence = (n: number) => Math.round(n * 100) / 100

async function loadPlans(userId: string): Promise<Saved[]> {
    const rows = await SavingsTarget.find({ user: userId }).sort({ order: 1, createdAt: -1 }).lean()
    return JSON.parse(JSON.stringify(rows)) as Saved[]
}

export async function readSavingsTargets(userId: string, today = ukToday()): Promise<SavingsTargetsView> {
    const now = today.slice(0, 7)
    const plans = sp.sortPlans(await loadPlans(userId))
    const counted = plans.filter(sp.isIncluded)
    const next = sp.nextChange(counted, now)
    return {
        month: now,
        plans: plans.map((p) => ({
            id: String(p._id),
            name: p.name,
            mode: p.mode ?? 'target',
            target_amount: pence(p.targetAmount),
            monthly: pence(p.requiredMonthly),
            starting_balance: pence(p.startingBalance),
            annual_interest_rate: p.annualInterestRate,
            start_month: p.startMonth,
            end_month: p.targetMonth,
            on_track: p.onTrack,
            contribution_months: p.contributionMonths,
            total_contributions: pence(p.totalContributions),
            interest_earned: pence(p.interestEarned),
            status: sp.planStatus(p, now).text,
            priority: !!p.priority,
            included: sp.isIncluded(p),
            worked_out_in: p.savedMonth,
            ...(p.notes ? { notes: p.notes } : {}),
        })),
        combined_monthly: pence(sp.combinedMonthly(counted, now)),
        ...(next
            ? { next_change: { month: next.month, from: pence(next.from), to: pence(next.to), ending: next.ending.map((p) => p.name), starting: next.starting.map((p) => p.name) } }
            : {}),
        finishing: sp
            .finishMilestones(counted, now)
            .filter((m) => m.monthsAway >= 0)
            .map((m) => ({ name: m.plan.name, month: m.month, months_away: m.monthsAway, monthly_after: pence(m.monthlyAfter) })),
    }
}

const NUMBER_FIELDS = ['mode', 'target_amount', 'monthly_amount', 'starting_balance', 'annual_interest_rate', 'start_month', 'end_month'] as const

export async function applySaveSavingsTarget(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: WriteDeps = defaultDeps): Promise<ApplyResult<Record<string, unknown>>> {
    const parsed = SaveSavingsTargetInput.safeParse(payload)
    if (!parsed.success) return applyResult({ errors: zodErrors(parsed.error), warnings: [], changes: [] }, opts)
    const d = parsed.data
    const now = deps.today().slice(0, 7)
    const errors: ApplyError[] = []
    const warnings: string[] = []
    const changes: Change[] = []
    const plans = await loadPlans(ctx.userId)

    const ref = d.target
    const found = ref ? resolveRef(plans as unknown as { _id: string; name: string }[], ref, 'savings target') : null
    if (found && !found.item) return applyResult({ errors: [{ path: 'target', message: found.error! }], warnings, changes }, opts)
    const existing = (found?.item as unknown as Saved | undefined) ?? null
    const name = d.name?.trim()
    if (!existing && !name) return applyResult({ errors: [{ path: 'name', message: 'A new plan needs a name.' }], warnings, changes }, opts)
    if (name) {
        const clash = plans.find((p) => p._id !== existing?._id && p.name.trim().toLowerCase() === name.toLowerCase())
        if (clash) errors.push({ path: 'name', message: `A plan called “${clash.name}” already exists (id ${clash._id}): name it as target to change it.` })
    }

    const numbersSent = NUMBER_FIELDS.some((k) => d[k] !== undefined) || d.rework === true
    let figures: judging.savingsPlans.PlanFigures | null = null
    if (!existing || numbersSent) {
        const mode = d.mode ?? existing?.mode ?? 'target'
        const inputs: judging.savingsPlans.PlanInputs = {
            mode,
            targetAmount: d.target_amount ?? (existing && (existing.mode ?? 'target') === 'target' ? existing.targetAmount : 0),
            monthlyAmount: d.monthly_amount ?? (existing && existing.mode === 'contribution' ? existing.requiredMonthly : 0),
            startingBalance: d.starting_balance ?? existing?.startingBalance ?? 0,
            annualInterestRate: d.annual_interest_rate ?? existing?.annualInterestRate ?? 0,
            startMonth: d.start_month ?? existing?.startMonth ?? now,
            endMonth: d.end_month ?? existing?.targetMonth ?? '',
        }
        if (!inputs.endMonth) errors.push({ path: 'end_month', message: 'A new plan needs an end_month.' })
        else if (mode === 'target' && d.monthly_amount !== undefined) errors.push({ path: 'monthly_amount', message: 'monthly_amount is for contribution mode; target mode works it out.' })
        else if (mode === 'contribution' && d.target_amount !== undefined) errors.push({ path: 'target_amount', message: 'target_amount is for target mode; contribution mode projects it.' })
        else {
            const out = judging.savingsPlans.planFigures(inputs, now)
            if ('error' in out) errors.push({ path: '', message: out.error })
            else figures = out
        }
    }

    const fields: Record<string, unknown> = {
        ...(name ? { name } : {}),
        ...(d.notes !== undefined ? { notes: d.notes?.trim() || null } : {}),
        ...(d.priority !== undefined ? { priority: d.priority } : {}),
        ...(d.included !== undefined ? { included: d.included } : {}),
        ...(figures ?? {}),
    }
    if (figures?.onTrack) warnings.push('Interest on what is saved already gets there: nothing to put away each month.')

    if (!existing) {
        const doc = { ...fields, ...(fields.notes === null ? { notes: undefined } : {}), order: 0 }
        changes.push({ op: 'create', entity: 'SavingsTarget', key: name!, after: plain(doc) })
        return runWrite(ctx, 'finance.save_savings_target', { errors, warnings, changes }, opts, deps, async (session) => {
            await SavingsTarget.create([{ user: ctx.userId, ...doc }], { session })
            return new Map()
        })
    }

    const set: Record<string, unknown> = {}
    const unset: Record<string, 1> = {}
    const before: Record<string, unknown> = {}
    const after: Record<string, unknown> = {}
    const current = existing as unknown as Record<string, unknown>
    const put = (k: string, v: unknown) => {
        before[k] = current[k] ?? null
        after[k] = v
        if (v === null) unset[k] = 1
        else set[k] = v
    }
    // The month worked out in only moves with the figures: a re-work giving the same numbers changes nothing.
    for (const [k, v] of Object.entries(fields)) if (k !== 'savedMonth' && !sameValue(v, current[k])) put(k, v)
    const figuresMoved = figures && Object.keys(figures).some((k) => k in before)
    if (figuresMoved && figures!.savedMonth !== existing.savedMonth) put('savedMonth', figures!.savedMonth)
    if (Object.keys(before).length === 0) warnings.push(`“${existing.name}” is already like that.`)
    else changes.push({ op: 'update', entity: 'SavingsTarget', id: String(existing._id), key: existing.name, before: plain(before), after: plain(after) })
    return runWrite(ctx, 'finance.save_savings_target', { errors, warnings, changes }, opts, deps, async (session) => {
        await SavingsTarget.updateOne(
            { _id: existing._id, user: ctx.userId },
            { ...(Object.keys(set).length ? { $set: set } : {}), ...(Object.keys(unset).length ? { $unset: unset } : {}) },
            { session }
        )
        return new Map()
    })
}
