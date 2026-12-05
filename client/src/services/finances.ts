import api from './api'
import { monthsBeforeSinceRollingStart, type BudgetMonthRecords } from '../lib/budget'
import type {
    ApiResponse,
    FinanceGroup,
    FinancePot,
    FinanceRow,
    FinanceEntry,
    BudgetSpend,
    BudgetExclusion,
    ExclusionBudget,
    BudgetTopUp,
    FinanceSubItem,
    StarlingSpace,
    StarlingSpendItem,
    StarlingBalance,
    StarlingHistory,
    StarlingMovement,
    StarlingExclusion,
} from '../types'
import type { AmountScope, DeleteMode } from '../lib/finance'

/**
 * Add-scope for new groups/rows: visible from this month on, this month only,
 * or a fixed inclusive month range.
 */
export type AddScope = 'all' | 'month' | 'range'

// ── Groups ────────────────────────────────────────────────────────────────────

export async function listGroups(): Promise<FinanceGroup[]> {
    const res = await api.get<ApiResponse<FinanceGroup[]>>('/finances/groups')
    return res.data.data
}

export async function createGroup(
    name: string,
    type: 'income' | 'expense' | 'savings',
    scope: AddScope = 'all',
    month?: string,
    extra?: { recurringAmount?: number },
    endMonth?: string
): Promise<FinanceGroup> {
    // "all" = from `month` onward; "month" = that single month only;
    // "range" = `month` through `endMonth`, both inclusive.
    const end = scope === 'month' ? month : scope === 'range' ? (endMonth ?? month) : null
    const lifecycle = month ? { startMonth: month, endMonth: end } : {}
    const res = await api.post<ApiResponse<FinanceGroup>>('/finances/groups', {
        name,
        type,
        ...lifecycle,
        ...(extra ?? {}),
    })
    return res.data.data
}

export async function updateGroup(
    id: string,
    fields: Partial<
        Pick<FinanceGroup, 'name' | 'type' | 'order' | 'currentBalance' | 'annualInterestRate' | 'starlingCategoryUid'>
    >
): Promise<FinanceGroup> {
    const res = await api.put<ApiResponse<FinanceGroup>>(`/finances/groups/${id}`, fields)
    return res.data.data
}

/**
 * Delete a group. `mode` controls scope: 'all' removes it everywhere (and its
 * rows/entries), 'onward' ends it before `month`, 'month' hides just `month`.
 * Soft modes return the updated group; 'all' returns null.
 */
export async function deleteGroup(
    id: string,
    mode: DeleteMode = 'all',
    month?: string
): Promise<FinanceGroup | null> {
    const res = await api.delete<ApiResponse<FinanceGroup | null>>(`/finances/groups/${id}`, {
        params: { mode, ...(month && { month }) },
    })
    return res.data.data ?? null
}

// ── Pots ──────────────────────────────────────────────────────────────────────

export async function listPots(groupId?: string): Promise<FinancePot[]> {
    const res = await api.get<ApiResponse<FinancePot[]>>('/finances/pots', {
        params: groupId ? { group: groupId } : undefined,
    })
    return res.data.data
}

export async function createPot(groupId: string, name: string): Promise<FinancePot> {
    const res = await api.post<ApiResponse<FinancePot>>('/finances/pots', { group: groupId, name })
    return res.data.data
}

export async function updatePot(id: string, name: string): Promise<FinancePot> {
    const res = await api.put<ApiResponse<FinancePot>>(`/finances/pots/${id}`, { name })
    return res.data.data
}

export async function deletePot(id: string): Promise<void> {
    await api.delete(`/finances/pots/${id}`)
}

// ── Rows ──────────────────────────────────────────────────────────────────────

export async function listRows(): Promise<FinanceRow[]> {
    const res = await api.get<ApiResponse<FinanceRow[]>>('/finances/rows')
    return res.data.data
}

export async function createRow(
    group: string,
    name: string,
    recurringAmount?: number,
    recurring?: boolean,
    month?: string,
    startMonth?: string,
    pot?: string
): Promise<FinanceRow> {
    const res = await api.post<ApiResponse<FinanceRow>>('/finances/rows', {
        group,
        name,
        recurringAmount,
        recurring,
        ...(month && { month }),
        ...(startMonth && { startMonth }),
        ...(pot && { pot }),
    })
    return res.data.data
}

export async function updateRow(
    id: string,
    fields: Partial<
        Pick<
            FinanceRow,
            'name' | 'order' | 'recurring' | 'budgeted' | 'budgetType' | 'starlingCategoryUid'
        > & {
            /** YYYY-MM tracking starts (sent when switching tracking on). */
            trackedFrom: string | null
            recurringAmount: number | null
            /** £/week for weekly budgets; the server keeps recurringAmount in step. */
            weeklyAmount: number | null
            /** Monday carry rolls from (null = no carry). */
            carryFrom: string | null
            /** How an amount edit applies: everywhere, or from `month` onwards. */
            amountScope: AmountScope
            /** YYYY-MM the 'onward' scope starts from (the viewed month). */
            month: string
            /** Monday a weekly 'onward' edit starts from. */
            week: string
        }
    >
): Promise<FinanceRow> {
    const res = await api.put<ApiResponse<FinanceRow>>(`/finances/rows/${id}`, fields)
    return res.data.data
}

/**
 * Delete a row. `mode` mirrors {@link deleteGroup}; soft modes only apply to
 * recurring rows (one-time rows live in a single month and are removed outright).
 * Soft modes return the updated row; 'all' returns null.
 */
export async function deleteRow(
    id: string,
    mode: DeleteMode = 'all',
    month?: string
): Promise<FinanceRow | null> {
    const res = await api.delete<ApiResponse<FinanceRow | null>>(`/finances/rows/${id}`, {
        params: { mode, ...(month && { month }) },
    })
    return res.data.data ?? null
}

// ── Entries ───────────────────────────────────────────────────────────────────

export async function listPaid(month: string): Promise<string[]> {
    const res = await api.get<ApiResponse<string[]>>('/finances/paid', { params: { month } })
    return res.data.data
}

export async function setPaid(rowId: string, month: string, paid: boolean): Promise<void> {
    await api.put(`/finances/paid/${rowId}/${month}`, { paid })
}

/**
 * Budget records for every month between ROLLING_CARRY_FROM and `month` (not
 * included) — what carryIntoMonth needs to roll the carry in. Empty while
 * `month` is the start month itself.
 */
export async function listCarryHistory(month: string): Promise<Map<string, BudgetMonthRecords>> {
    const months = monthsBeforeSinceRollingStart(month)
    const loaded = await Promise.all(
        months.map((m) =>
            Promise.all([listEntries(m), listBudgetSpends({ month: m }), listBudgetExclusions(m), listBudgetTopUps(m)]).then(
                ([entries, spends, exclusions, topUps]): [string, BudgetMonthRecords] => [
                    m,
                    { entries, spends, excluded: new Set(exclusions.map((x) => x.date)), topUps },
                ]
            )
        )
    )
    return new Map(loaded)
}

export async function listEntries(month: string): Promise<FinanceEntry[]> {
    const res = await api.get<ApiResponse<FinanceEntry[]>>('/finances/entries', {
        params: { month },
    })
    return res.data.data
}

export async function setEntry(
    rowId: string,
    month: string,
    amount: number | null
): Promise<FinanceEntry | null> {
    const res = await api.put<ApiResponse<FinanceEntry | null>>(
        `/finances/entries/${rowId}/${month}`,
        { amount }
    )
    return res.data.data
}

// ── Budget daily spends ───────────────────────────────────────────────────────

export async function listBudgetSpends(
    params: { month: string } | { date: string }
): Promise<BudgetSpend[]> {
    const res = await api.get<ApiResponse<BudgetSpend[]>>('/finances/budget-spends', { params })
    return res.data.data
}

/** Log a single transaction against a row on a date. */
export async function createBudgetSpend(
    rowId: string,
    date: string,
    amount: number,
    note?: string
): Promise<BudgetSpend> {
    const res = await api.post<ApiResponse<BudgetSpend>>('/finances/budget-spends', {
        row: rowId,
        date,
        amount,
        ...(note && { note }),
    })
    return res.data.data
}

/** Edit an existing transaction's amount and/or note. */
export async function updateBudgetSpend(
    id: string,
    fields: { amount?: number; note?: string | null }
): Promise<BudgetSpend> {
    const res = await api.put<ApiResponse<BudgetSpend>>(`/finances/budget-spends/${id}`, fields)
    return res.data.data
}

/** Remove a transaction. */
export async function deleteBudgetSpend(id: string): Promise<void> {
    await api.delete(`/finances/budget-spends/${id}`)
}

/**
 * Reassign a transaction to a different budget. If it was imported from Starling,
 * this also detaches it from that link server-side — the underlying transaction is
 * still attributed to the original Space in Starling's feed, so without detaching,
 * a future sync of the original budget would silently move it back.
 */
export async function moveBudgetSpend(id: string, rowId: string): Promise<BudgetSpend> {
    const res = await api.put<ApiResponse<BudgetSpend>>(`/finances/budget-spends/${id}/move`, {
        row: rowId,
    })
    return res.data.data
}

// ── Starling Bank ─────────────────────────────────────────────────────────────

/** List linkable Starling Spaces. Throws 501 if Starling isn't configured server-side. */
export async function listStarlingSpaces(): Promise<StarlingSpace[]> {
    const res = await api.get<ApiResponse<StarlingSpace[]>>('/finances/starling/spaces')
    return res.data.data
}

/**
 * Every money-out transaction across the main account and all spaces for [from, to]
 * (inclusive, YYYY-MM-DD). Throws 501 if Starling isn't configured.
 */
export async function listStarlingSpend(from: string, to: string): Promise<StarlingSpendItem[]> {
    const res = await api.get<ApiResponse<StarlingSpendItem[]>>('/finances/starling/spend', {
        params: { from, to },
    })
    return res.data.data
}

export interface StarlingSyncResult {
    imported: number
    updated: number
    removed: number
    /** Transactions Starling still shows, but you'd previously deleted or moved away
     *  — correctly left out rather than re-added. */
    skipped: number
    total: number
    /** The Space's current balance right after syncing, if it could be fetched. */
    balance: number | null
}

/** Pull the linked Space's transactions for a month into the budget's spends. */
export async function syncStarlingSpace(
    rowId: string,
    month: string
): Promise<StarlingSyncResult> {
    const res = await api.post<ApiResponse<StarlingSyncResult>>('/finances/starling/sync', {
        rowId,
        month,
    })
    return res.data.data
}

export interface StarlingReconciliation {
    balance: number | null
    movements: StarlingMovement[]
}

/**
 * Read-only explanation for a Space balance / budget-remaining mismatch: everything
 * in the month that moved the Space's money without counting as budget spend.
 */
export async function getStarlingReconciliation(
    rowId: string,
    month: string
): Promise<StarlingReconciliation> {
    const res = await api.get<ApiResponse<StarlingReconciliation>>('/finances/starling/reconcile', {
        params: { rowId, month },
    })
    return res.data.data
}

/** List transactions deleted or moved away from a Starling-linked budget. */
export async function listStarlingExclusions(): Promise<StarlingExclusion[]> {
    const res = await api.get<ApiResponse<StarlingExclusion[]>>('/finances/starling/exclusions')
    return res.data.data
}

/** Clear the removed list: archives every live entry (nothing is deleted). */
export async function archiveStarlingExclusions(): Promise<{ archived: number; archivedAt: string }> {
    const res = await api.post<ApiResponse<{ archived: number; archivedAt: string }>>(
        '/finances/starling/exclusions/archive'
    )
    return res.data.data
}

/** Undo a delete or move: restores the transaction and lets it sync normally again. */
export async function recoverStarlingExclusion(id: string): Promise<BudgetSpend> {
    const res = await api.post<ApiResponse<BudgetSpend>>(
        `/finances/starling/exclusions/${id}/recover`
    )
    return res.data.data
}

// ── Budget top-ups ────────────────────────────────────────────────────────────

export async function listBudgetTopUps(month: string): Promise<BudgetTopUp[]> {
    const res = await api.get<ApiResponse<BudgetTopUp[]>>('/finances/budget-topups', {
        params: { month },
    })
    return res.data.data
}

/** Add extra money to a budget, dated today — boosts what's left from today onward.
 * kind 'refill' instead records money moved back into the linked space (e.g. from
 * the day-off pot): it squares the bank balance without raising the budget.
 * kind 'withdrawal' is the mirror of a top-up: money taken out of the budget for
 * something else, lowering what's left (and the daily/weekly allowance) forward. */
export async function createBudgetTopUp(
    rowId: string,
    date: string,
    amount: number,
    kind: 'topup' | 'refill' | 'withdrawal' = 'topup',
    note?: string
): Promise<BudgetTopUp> {
    const res = await api.post<ApiResponse<BudgetTopUp>>('/finances/budget-topups', {
        row: rowId,
        date,
        amount,
        kind,
        ...(note && { note }),
    })
    return res.data.data
}

/** Undo a top-up. */
export async function deleteBudgetTopUp(id: string): Promise<void> {
    await api.delete(`/finances/budget-topups/${id}`)
}

// ── Budget day exclusions ─────────────────────────────────────────────────────

export async function listBudgetExclusions(month: string): Promise<BudgetExclusion[]> {
    const res = await api.get<ApiResponse<BudgetExclusion[]>>('/finances/budget-exclusions', {
        params: { month },
    })
    return res.data.data
}

export async function setBudgetExclusion(
    date: string,
    excluded: boolean
): Promise<BudgetExclusion | null> {
    const res = await api.put<ApiResponse<BudgetExclusion | null>>(
        `/finances/budget-exclusions/${date}`,
        { excluded }
    )
    return res.data.data
}

// ── Exclusion budgets ─────────────────────────────────────────────────────────

export interface ExclusionBudgetPayload {
    dates: string[]
    amount: number
    /** Funding budget row id; null clears a previously set row. */
    row?: string | null
    label?: string
    note?: string
}

export async function listExclusionBudgets(month: string): Promise<ExclusionBudget[]> {
    const res = await api.get<ApiResponse<ExclusionBudget[]>>('/finances/exclusion-budgets', {
        params: { month },
    })
    return res.data.data
}

/** Assign an alternate budget pot to a set of excluded days. */
export async function createExclusionBudget(payload: ExclusionBudgetPayload): Promise<ExclusionBudget> {
    const res = await api.post<ApiResponse<ExclusionBudget>>('/finances/exclusion-budgets', payload)
    return res.data.data
}

export async function updateExclusionBudget(
    id: string,
    payload: Partial<ExclusionBudgetPayload>
): Promise<ExclusionBudget> {
    const res = await api.put<ApiResponse<ExclusionBudget>>(
        `/finances/exclusion-budgets/${id}`,
        payload
    )
    return res.data.data
}

export async function deleteExclusionBudget(id: string): Promise<void> {
    await api.delete(`/finances/exclusion-budgets/${id}`)
}

// ── Row breakdown sub-items ───────────────────────────────────────────────────

export async function listSubItems(rowId: string, month?: string): Promise<FinanceSubItem[]> {
    const params: Record<string, string> = { row: rowId }
    if (month) params.month = month
    const res = await api.get<ApiResponse<FinanceSubItem[]>>('/finances/sub-items', { params })
    return res.data.data
}

export async function createSubItem(
    rowId: string,
    name: string,
    amount: number,
    month?: string
): Promise<FinanceSubItem> {
    const res = await api.post<ApiResponse<FinanceSubItem>>('/finances/sub-items', {
        row: rowId,
        name,
        amount,
        ...(month && { month }),
    })
    return res.data.data
}

export async function updateSubItem(
    id: string,
    fields: Partial<Pick<FinanceSubItem, 'name' | 'amount' | 'order' | 'paid'>>
): Promise<FinanceSubItem> {
    const res = await api.put<ApiResponse<FinanceSubItem>>(`/finances/sub-items/${id}`, fields)
    return res.data.data
}

export async function deleteSubItem(id: string): Promise<void> {
    await api.delete(`/finances/sub-items/${id}`)
}

/**
 * Money out and money in for [from, to], from the same Starling reads as listStarlingSpend.
 * `balance` is the total across the whole account, read at the same moment (null for past ranges).
 */
export async function listStarlingFlow(
    from: string,
    to: string
): Promise<{ out: StarlingSpendItem[]; in: StarlingSpendItem[]; balance: number | null }> {
    const res = await api.get<ApiResponse<StarlingSpendItem[]> & { balance?: number | null }>('/finances/starling/spend', { params: { from, to, in: '1' } })
    const all = res.data.data
    return { out: all.filter((t) => t.direction !== 'IN'), in: all.filter((t) => t.direction === 'IN'), balance: res.data.balance ?? null }
}

/** What's in the account right now. */
export async function getStarlingBalance(): Promise<StarlingBalance> {
    const res = await api.get<ApiResponse<StarlingBalance>>('/finances/starling/balance')
    return res.data.data
}

/** The last `months` finished months, from storage (fetched from Starling as needed). */
export async function getStarlingHistory(months = 12): Promise<StarlingHistory> {
    const res = await api.get<ApiResponse<StarlingHistory>>('/finances/starling/history', { params: { months } })
    return res.data.data
}

// ── Statement good/bad review ────────────────────────────────────────────────

export interface SpendReviewDto {
    month: string
    bad: string[]
    reportAt: string | null
}

/** One month's good/bad review; empty (no bad ids, no report) when none saved. */
export async function getSpendReview(month: string): Promise<SpendReviewDto> {
    const res = await api.get<ApiResponse<SpendReviewDto>>(`/finances/spend-reviews/${month}`)
    return res.data.data
}

/** Replace a month's review. Sending it empty deletes it. */
export async function putSpendReview(month: string, review: { bad: string[]; reportAt: string | null }): Promise<SpendReviewDto> {
    const res = await api.put<ApiResponse<SpendReviewDto>>(`/finances/spend-reviews/${month}`, review)
    return res.data.data
}

// ── Payment ↔ calendar event matches the user unticked ───────────────────────

export interface EventUnlinkDto {
    itemId: string
    eventKey: string
}

export async function listEventUnlinks(): Promise<EventUnlinkDto[]> {
    const res = await api.get<ApiResponse<EventUnlinkDto[]>>('/finances/event-unlinks')
    return res.data.data
}

/** linked: false unticks the match; true puts it back. */
export async function setEventUnlink(itemId: string, eventKey: string, linked: boolean): Promise<void> {
    await api.post('/finances/event-unlinks', { itemId, eventKey, linked })
}

// ── Plan import ───────────────────────────────────────────────────────────────

export type FinanceImportAction = 'add' | 'change' | 'same' | 'end' | 'one-off' | 'reopen' | 'missing'

export interface FinanceImportSummary {
    month: string
    changes: {
        group: string
        row: string
        action: FinanceImportAction
        from?: number
        to?: number
        weekly?: number
        note?: string
    }[]
    untouched: { group: string; row: string; amount: number }[]
    groupsCreated: string[]
    totals: { income: number; expense: number; savings: number; leftOver: number }
    warnings: string[]
}

/** Apply a finance plan document — or, with `dryRun`, preview what it would change. */
export async function importFinancePlan(doc: unknown, dryRun = false): Promise<FinanceImportSummary> {
    const res = await api.post<ApiResponse<FinanceImportSummary>>('/finances/import', doc, {
        params: dryRun ? { dryRun: '1' } : {},
    })
    return res.data.data
}

// ── Clear all ─────────────────────────────────────────────────────────────────

export interface ClearAllResult {
    removed: Record<string, number>
    /** Everything that was removed, to save as a backup file. */
    backup: Record<string, unknown>
}

/** Wipe the whole finance plan — sheet, budgets and savings plans. Bank data stays. */
export async function clearAllFinances(): Promise<ClearAllResult> {
    const res = await api.post<ApiResponse<ClearAllResult>>('/finances/clear-all', { confirm: 'CLEAR' })
    return res.data.data
}
