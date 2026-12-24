import { Response } from 'express'
import { AuthRequest } from '../middleware/auth'
import BudgetSpend from '../models/BudgetSpend'
import FinanceRow from '../models/FinanceRow'
import StarlingExclusion, { IStarlingExclusion } from '../models/StarlingExclusion'
import StarlingMonth from '../models/StarlingMonth'
import {
    StarlingError,
    StarlingFeedItem,
    getAccountBalance,
    getFeedBetween,
    getMainAccountSource,
    getSpaceBalance,
    listSpaces,
    listSpacesCached,
    minorToMajor,
    starlingConfigured,
} from '../lib/starling'

const MONTH_RE = /^\d{4}-\d{2}$/

// The calendar we bucket transactions into — should match what you see in the
// Starling app (and the rest of the app's dates).
const LOCAL_TZ = 'Europe/London'

// Card auths that never actually left the account — ignore so they don't inflate a budget.
const NON_SPENDING_STATUSES = new Set(['DECLINED', 'REFUSED', 'REVERSED'])

// Moving money between a space and your main balance shows on the feed but is not
// spending — exclude it so top-ups/withdrawals don't count against the budget.
const NON_SPENDING_SOURCES = new Set(['INTERNAL_TRANSFER'])

/**
 * UTC window to fetch, widened a day either side of the target month. We over-fetch
 * and then bucket by LOCAL date, so a transaction near a month boundary lands in the
 * right month regardless of the UTC/BST offset.
 */
function monthFetchWindow(month: string): { min: string; max: string } {
    const [y, m] = month.split('-').map(Number)
    const start = new Date(Date.UTC(y, m - 1, 1))
    start.setUTCDate(start.getUTCDate() - 1)
    const end = new Date(Date.UTC(y, m, 1))
    end.setUTCDate(end.getUTCDate() + 1)
    return { min: start.toISOString(), max: end.toISOString() }
}

/** The local (Europe/London) calendar date "YYYY-MM-DD" an instant falls on. */
function localDate(iso: string): string {
    // en-CA renders as YYYY-MM-DD; the timeZone shifts it to the local calendar day.
    return new Date(iso).toLocaleDateString('en-CA', { timeZone: LOCAL_TZ })
}

function isNonSpending(it: StarlingFeedItem): boolean {
    return NON_SPENDING_STATUSES.has(it.status) || NON_SPENDING_SOURCES.has(it.source ?? '')
}

/** Feed items for a Space, scoped to the local calendar month, split into
 *  genuine spend (what the budget imports) vs everything else (what explains
 *  a balance/budget mismatch — transfers, refunds, declined card auths). */
function classifyMonth(
    items: StarlingFeedItem[],
    month: string
): { spends: StarlingFeedItem[]; movements: StarlingFeedItem[] } {
    const inMonth = items.filter((it) => localDate(it.transactionTime).slice(0, 7) === month)
    const spends = inMonth.filter((it) => it.direction === 'OUT' && !isNonSpending(it))
    const movements = inMonth.filter((it) => !(it.direction === 'OUT' && !isNonSpending(it)))
    return { spends, movements }
}

type MovementReason = 'transfer_in' | 'transfer_out' | 'refund' | 'declined' | 'reversed'

function movementReason(it: StarlingFeedItem): MovementReason {
    if (NON_SPENDING_SOURCES.has(it.source ?? ''))
        return it.direction === 'IN' ? 'transfer_in' : 'transfer_out'
    if (it.status === 'DECLINED' || it.status === 'REFUSED') return 'declined'
    if (it.status === 'REVERSED') return 'reversed'
    return 'refund' // direction IN, a real refund/payment received — not counted as negative spend
}

function handleStarlingError(res: Response, err: unknown): boolean {
    if (err instanceof StarlingError) {
        res.status(err.status).json({ message: err.message })
        return true
    }
    return false
}

/** GET /finances/starling/spaces — list linkable Spaces (spending + savings). */
export async function listStarlingSpaces(req: AuthRequest, res: Response) {
    if (!starlingConfigured()) {
        res.status(501).json({ message: 'Starling is not configured on the server' })
        return
    }
    try {
        const spaces = await listSpaces()
        res.json({ message: 'OK', data: spaces })
    } catch (err) {
        if (handleStarlingError(res, err)) return
        throw err
    }
}

/**
 * POST /finances/starling/sync — body { rowId, month }.
 * Pulls the linked Space's feed for the month and upserts money-out items as
 * budget transactions (keyed on the Starling feed item id, so re-syncing is safe).
 */
export async function syncStarlingRow(req: AuthRequest, res: Response) {
    if (!starlingConfigured()) {
        res.status(501).json({ message: 'Starling is not configured on the server' })
        return
    }

    const { rowId, month } = req.body
    if (typeof month !== 'string' || !MONTH_RE.test(month)) {
        res.status(400).json({ message: 'month must be YYYY-MM' })
        return
    }

    const row = await FinanceRow.findOne({ _id: rowId, user: req.userId })
    if (!row) {
        res.status(404).json({ message: 'Row not found' })
        return
    }
    if (!row.starlingCategoryUid) {
        res.status(400).json({ message: 'This budget is not linked to a Starling Space' })
        return
    }

    const { min, max } = monthFetchWindow(month)
    let items: StarlingFeedItem[]
    try {
        items = await getFeedBetween(row.starlingCategoryUid, min, max)
    } catch (err) {
        if (handleStarlingError(res, err)) return
        throw err
    }

    const { spends: candidateSpends } = classifyMonth(items, month)

    // Transactions the user has deliberately deleted or moved elsewhere stay gone,
    // even though Starling itself still shows them under this Space.
    const excludedUids = new Set(
        (await StarlingExclusion.find({ user: req.userId }).select('feedItemUid').lean()).map(
            (e) => e.feedItemUid
        )
    )
    const spends = candidateSpends.filter((it) => !excludedUids.has(it.feedItemUid))
    const skipped = candidateSpends.length - spends.length

    let imported = 0
    let updated = 0
    const seenUids: string[] = []
    for (const it of spends) {
        const date = localDate(it.transactionTime)
        const amount = minorToMajor(it.amount.minorUnits)
        const note = (it.counterPartyName || it.reference || '').trim().slice(0, 200)

        const set: Record<string, unknown> = { row: row._id, date, amount }
        if (note) set.note = note

        const result = await BudgetSpend.updateOne(
            { user: req.userId, starlingFeedItemUid: it.feedItemUid },
            { $set: set },
            { upsert: true }
        )
        seenUids.push(it.feedItemUid)
        if (result.upsertedCount) imported++
        else if (result.modifiedCount) updated++
    }

    // Reconcile: drop transactions we imported for this budget/month before that no
    // longer qualify (e.g. a transfer moved back, or a payment later reversed). Only
    // ever touches Starling-imported spends — manual ones have no feedItemUid.
    const removal = await BudgetSpend.deleteMany({
        user: req.userId,
        row: row._id,
        date: { $regex: `^${month}` },
        starlingFeedItemUid: { $exists: true, $nin: seenUids },
    })
    const removed = removal.deletedCount ?? 0

    // Current balance too, so the client can refresh its mismatch check without a
    // second round trip.
    let balance: number | null = null
    try {
        balance = await getSpaceBalance(row.starlingCategoryUid)
    } catch {
        // Non-fatal — the sync itself succeeded, just skip the balance refresh.
    }

    res.json({
        message: 'Synced',
        data: { imported, updated, removed, skipped, total: spends.length, balance },
    })
}

/**
 * GET /finances/starling/reconcile?rowId=&month= — read-only. Explains a gap between
 * the linked Space's current balance and the budget's "remaining" figure by listing
 * everything in the month that moved the Space's money without counting as spend:
 * transfers in/out, refunds, and declined/reversed card auths.
 */
export async function getStarlingReconciliation(req: AuthRequest, res: Response) {
    if (!starlingConfigured()) {
        res.status(501).json({ message: 'Starling is not configured on the server' })
        return
    }

    const { rowId, month } = req.query
    if (typeof month !== 'string' || !MONTH_RE.test(month)) {
        res.status(400).json({ message: 'month must be YYYY-MM' })
        return
    }

    const row = await FinanceRow.findOne({ _id: rowId, user: req.userId })
    if (!row) {
        res.status(404).json({ message: 'Row not found' })
        return
    }
    if (!row.starlingCategoryUid) {
        res.status(400).json({ message: 'This budget is not linked to a Starling Space' })
        return
    }

    const { min, max } = monthFetchWindow(month)
    let items: StarlingFeedItem[]
    let balance: number | null
    try {
        ;[items, balance] = await Promise.all([
            getFeedBetween(row.starlingCategoryUid, min, max),
            getSpaceBalance(row.starlingCategoryUid),
        ])
    } catch (err) {
        if (handleStarlingError(res, err)) return
        throw err
    }

    const { movements } = classifyMonth(items, month)
    const data = movements
        .map((it) => ({
            date: localDate(it.transactionTime),
            amount: minorToMajor(it.amount.minorUnits),
            direction: it.direction,
            reason: movementReason(it),
            counterPartyName: it.counterPartyName,
        }))
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))

    res.json({ message: 'OK', data: { balance, movements: data } })
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** Longest range the spend endpoint will fetch in one go — about two months. */
const MAX_SPEND_RANGE_DAYS = 70

/** How long a fetched range is reused. A report page and the dashboard banner
 *  both ask for the same days within moments of each other; Starling doesn't
 *  need to hear about it twice. */
const SPEND_CACHE_MS = 5 * 60_000
/** A range that ended before today can't change, bar the odd late refund. */
const PAST_SPEND_CACHE_MS = 6 * 60 * 60_000
const SPEND_FEED_CONCURRENCY = 3
/** Rate-limit retries stop waiting this long into a request, well inside Heroku's 30s cut-off. */
const SPEND_RETRY_BUDGET_MS = 20_000
/** `balance` is read alongside the payments, so the two always agree. Undefined = never asked for. */
const spendCache = new Map<string, { at: number; data: FlowItem[]; balance?: number | null }>()

/** Reads under way, so two parts of a page asking at once share one. */
const spendInFlight = new Map<string, Promise<{ data: FlowItem[]; balance?: number | null }>>()

/** On the feed, but the money hasn't moved (yet), so it's neither spend nor off the balance. */
const NOT_MOVED_STATUSES = new Set(['UPCOMING', 'UPCOMING_CANCELLED', 'RETRYING', 'ACCOUNT_CHECK'])

/** One payment in or out, as the Statement reads it. */
export interface FlowItem {
    id: string
    /** Local calendar day, YYYY-MM-DD. */
    date: string
    time: string
    /** Pounds, always positive. */
    amount: number
    merchant: string | null
    category: string | null
    space: string
    direction: 'IN' | 'OUT'
    /** How it moved, e.g. MASTER_CARD, FASTER_PAYMENTS_IN, DIRECT_DEBIT. */
    source: string | null
}

/**
 * Every genuine payment in and out across the main account and every space
 * between two local dates. Declines, reversals and money moved between your own
 * balances are left out on both sides, so a top-up from main to a space is
 * neither spend nor income.
 */
export async function fetchFlow(from: string, to: string, deadline: number): Promise<FlowItem[]> {
    const start = new Date(`${from}T00:00:00Z`)
    const end = new Date(`${to}T00:00:00Z`)
    // Widen a day either side and bucket by local date, as the monthly sync does.
    start.setUTCDate(start.getUTCDate() - 1)
    end.setUTCDate(end.getUTCDate() + 2)

    const [main, allSpaces] = await Promise.all([getMainAccountSource(), listSpacesCached()])
    const spaces = [main, ...allSpaces.filter((s) => s.id !== main.id)]
    // A few at a time: firing every feed at once is what trips Starling's rate limit.
    const feeds: StarlingFeedItem[][] = []
    for (let i = 0; i < spaces.length; i += SPEND_FEED_CONCURRENCY) {
        const batch = spaces.slice(i, i + SPEND_FEED_CONCURRENCY)
        feeds.push(
            ...(await Promise.all(batch.map((s) => getFeedBetween(s.id, start.toISOString(), end.toISOString(), deadline))))
        )
    }
    return feeds
        .flatMap((items, i) =>
            items
                // CATEGORY = the other side is one of your own spaces.
                .filter((it) => !isNonSpending(it) && !NOT_MOVED_STATUSES.has(it.status) && it.counterPartyType !== 'CATEGORY')
                .map(
                    (it): FlowItem => ({
                        id: it.feedItemUid,
                        date: localDate(it.transactionTime),
                        time: it.transactionTime,
                        amount: minorToMajor(it.amount.minorUnits),
                        merchant: (it.counterPartyName || it.reference || '').trim() || null,
                        category: it.spendingCategory ?? null,
                        space: spaces[i].name,
                        direction: it.direction,
                        source: it.source ?? null,
                    })
                )
        )
        .filter((t) => t.date >= from && t.date <= to)
        .sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0))
}

/**
 * GET /finances/starling/spend?from=YYYY-MM-DD&to=YYYY-MM-DD[&in=1] — every
 * genuine money-out transaction across the main account and every space,
 * bucketed by local date. With `in=1`, money coming in is included too (each
 * item carries `direction`), read from the same feeds at no extra cost, and a
 * range reaching today also gets `balance`: the total across every space right
 * now, which the Statement works back from to the 1st of the month.
 * Independent of budgets and syncs.
 */
export async function getStarlingSpend(req: AuthRequest, res: Response) {
    if (!starlingConfigured()) {
        res.status(501).json({ message: 'Starling is not configured on the server' })
        return
    }

    const { from, to } = req.query
    const withIn = req.query.in === '1'
    if (
        typeof from !== 'string' ||
        typeof to !== 'string' ||
        !DATE_RE.test(from) ||
        !DATE_RE.test(to) ||
        from > to
    ) {
        res.status(400).json({ message: 'from and to must be YYYY-MM-DD, from on or before to' })
        return
    }
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_SPEND_RANGE_DAYS) {
        res.status(400).json({ message: `Range can be at most ${MAX_SPEND_RANGE_DAYS} days` })
        return
    }

    const pick = (all: FlowItem[]) => (withIn ? all : all.filter((t) => t.direction === 'OUT'))
    const finished = to < localDate(new Date().toISOString())
    const wantsBalance = withIn && !finished
    let flow: { data: FlowItem[]; balance: number | null | undefined }
    try {
        flow = await loadFlow(String(req.userId), from, to, wantsBalance)
    } catch (err) {
        if (handleStarlingError(res, err)) return
        throw err
    }
    res.json({ message: 'OK', data: pick(flow.data), balance: wantsBalance ? (flow.balance ?? null) : null })
}

/**
 * The account's money in and out between two days, cached and shared between
 * callers asking at once (the Statement, the weekly review and the MCP).
 */
async function loadFlow(userId: string, from: string, to: string, wantsBalance: boolean): Promise<{ data: FlowItem[]; balance: number | null | undefined }> {
    const key = `${userId}|${from}|${to}`
    const hit = spendCache.get(key)
    const finished = to < localDate(new Date().toISOString())
    if (hit && Date.now() - hit.at < (finished ? PAST_SPEND_CACHE_MS : SPEND_CACHE_MS) && (!wantsBalance || hit.balance !== undefined))
        return { data: hit.data, balance: hit.balance }

    const flightKey = `${key}|${wantsBalance}`
    let flight = spendInFlight.get(flightKey)
    if (!flight) {
        flight = Promise.all([
            fetchFlow(from, to, Date.now() + SPEND_RETRY_BUDGET_MS),
            // The payments still matter without it.
            wantsBalance
                ? getAccountBalance().then(
                      (b) => b.total,
                      () => null
                  )
                : undefined,
        ])
            .then(([data, balance]) => ({ data, balance }))
            .finally(() => spendInFlight.delete(flightKey))
        spendInFlight.set(flightKey, flight)
    }
    const { data, balance } = await flight
    spendCache.set(key, { at: Date.now(), data, balance })
    return { data, balance }
}

/** Money out between two days, as GET /finances/starling/spend gives it; null when Starling isn't set up. */
export async function spendBetween(userId: string, from: string, to: string): Promise<FlowItem[] | null> {
    if (!starlingConfigured()) return null
    return (await loadFlow(userId, from, to, false)).data.filter((t) => t.direction === 'OUT')
}

// ── Balance ───────────────────────────────────────────────────────────────────

const BALANCE_CACHE_MS = 2 * 60_000
const balanceCache = new Map<string, { at: number; data: unknown }>()

/**
 * GET /finances/starling/balance — what's in the account right now: the main
 * balance, what's sitting in spaces, and the total. For the Statement's "what's
 * really yours" card. Cached briefly; balances move, but not by the second.
 */
export async function getStarlingBalance(req: AuthRequest, res: Response) {
    if (!starlingConfigured()) {
        res.status(501).json({ message: 'Starling is not configured on the server' })
        return
    }
    const key = String(req.userId)
    const hit = balanceCache.get(key)
    if (hit && Date.now() - hit.at < BALANCE_CACHE_MS) {
        res.json({ message: 'OK', data: hit.data })
        return
    }
    try {
        const { main, total } = await getAccountBalance()
        const data = { main, spaces: Math.round((total - main) * 100) / 100, total, asOf: new Date().toISOString() }
        balanceCache.set(key, { at: Date.now(), data })
        res.json({ message: 'OK', data })
    } catch (err) {
        if (handleStarlingError(res, err)) return
        throw err
    }
}

// ── History ───────────────────────────────────────────────────────────────────

/** A finished month is re-read until this long after it ends, for late refunds. */
const MONTH_SETTLE_DAYS = 5
const MAX_HISTORY_MONTHS = 12
/** Stop starting a new month with less than this left of the request budget. */
const HISTORY_MIN_HEADROOM_MS = 7_000

function monthBounds(month: string): { from: string; to: string; settledBy: Date } {
    const [y, m] = month.split('-').map(Number)
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
    return {
        from: `${month}-01`,
        to: `${month}-${String(last).padStart(2, '0')}`,
        settledBy: new Date(Date.UTC(y, m - 1, last + 1 + MONTH_SETTLE_DAYS)),
    }
}

function shiftMonthKey(month: string, delta: number): string {
    const [y, m] = month.split('-').map(Number)
    const d = new Date(Date.UTC(y, m - 1 + delta, 1))
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/**
 * GET /finances/starling/history?months=12 — the last N finished months of
 * payments in and out, for trends and subscriptions. Read from the stored
 * months; any missing (or not yet settled) month is fetched from Starling and
 * stored, newest first, as many as fit in one request's time budget. `pending`
 * says how many are still to come, so the client can ask again.
 */
export async function getStarlingHistory(req: AuthRequest, res: Response) {
    if (!starlingConfigured()) {
        res.status(501).json({ message: 'Starling is not configured on the server' })
        return
    }
    const n = Math.min(MAX_HISTORY_MONTHS, Math.max(1, Number(req.query.months) || MAX_HISTORY_MONTHS))
    const thisMonth = localDate(new Date().toISOString()).slice(0, 7)
    const wanted = Array.from({ length: n }, (_, i) => shiftMonthKey(thisMonth, -(i + 1)))

    const stored = await StarlingMonth.find({ user: req.userId, month: { $in: wanted } })
    const byMonth = new Map(stored.map((d) => [d.month, d]))
    const stale = wanted.filter((m) => {
        const doc = byMonth.get(m)
        return !doc || doc.fetchedAt < monthBounds(m).settledBy
    })

    const deadline = Date.now() + SPEND_RETRY_BUDGET_MS
    let pending = 0
    let stopped = false
    for (const month of stale) {
        if (stopped || deadline - Date.now() < HISTORY_MIN_HEADROOM_MS) {
            pending++
            continue
        }
        const { from, to } = monthBounds(month)
        try {
            const items = await fetchFlow(from, to, deadline)
            const doc = await StarlingMonth.findOneAndUpdate(
                { user: req.userId, month },
                { items, fetchedAt: new Date() },
                { upsert: true, new: true }
            )
            byMonth.set(month, doc)
        } catch (err) {
            // Rate-limited or slow: keep what we have, stop asking, and let the client come back.
            if (err instanceof StarlingError) {
                pending++
                stopped = true
                continue
            }
            throw err
        }
    }

    const months = wanted
        .filter((m) => byMonth.has(m))
        .map((m) => ({ month: m, items: byMonth.get(m)!.items }))
    res.json({ message: 'OK', data: { months, pending } })
}

/**
 * GET /finances/starling/exclusions — transactions deleted or moved away from a
 * Starling-linked budget, kept out of future syncs. Feeds the "removed
 * transactions" drawer, which can send any of them back with recoverStarlingExclusion.
 *
 * Only returns tombstones that carry the full snapshot (reason/date/amount/etc).
 * Earlier tombstones — written before those fields existed — still do their job of
 * blocking re-import in syncStarlingRow, but have nothing to display or recover, so
 * they're left out here rather than shown with missing data.
 */
export async function listStarlingExclusions(req: AuthRequest, res: Response) {
    const exclusions = await StarlingExclusion.find({
        user: req.userId,
        reason: { $exists: true },
    }).sort({ createdAt: -1 })
    res.json({ message: 'OK', data: exclusions })
}

/**
 * POST /finances/starling/exclusions/archive — "Clear" the removed list. Nothing is
 * deleted: each live tombstone is stamped archivedAt, so it moves to the archive
 * view, keeps blocking re-import, and can still be recovered.
 */
export async function archiveStarlingExclusions(req: AuthRequest, res: Response) {
    const archivedAt = new Date()
    const result = await StarlingExclusion.updateMany(
        { user: req.userId, reason: { $exists: true }, archivedAt: null },
        { $set: { archivedAt } }
    )
    res.json({ message: 'Cleared', data: { archived: result.modifiedCount, archivedAt } })
}

/**
 * POST /finances/starling/exclusions/:id/recover — undo a delete or move.
 * - 'deleted': recreate the BudgetSpend from the stored snapshot, reattached to Starling.
 * - 'moved': send the still-live BudgetSpend back to its original budget and reattach it
 *   (falls back to recreating from the snapshot if that copy was itself deleted since).
 * Either way the tombstone is cleared, so normal syncing resumes for this transaction.
 */
export async function recoverStarlingExclusion(req: AuthRequest, res: Response) {
    const exclusion: IStarlingExclusion | null = await StarlingExclusion.findOne({
        _id: req.params.id,
        user: req.userId,
    })
    if (!exclusion) {
        res.status(404).json({ message: 'Nothing to recover' })
        return
    }

    const originalRow = await FinanceRow.findOne({
        _id: exclusion.originalRow,
        user: req.userId,
        budgeted: true,
    })
    if (!originalRow) {
        res.status(400).json({ message: 'The original budget no longer exists' })
        return
    }

    try {
        if (exclusion.reason === 'moved' && exclusion.spendId) {
            // The move actually went through and this tombstone is just its
            // safety-net record — recovering it here means undoing that move. Safe to
            // reattach Starling tracking and drop the tombstone: the transaction is
            // going back to exactly where Starling's own feed already says it
            // belongs, so no future sync can duplicate or reclaim it unexpectedly.
            const spend = await BudgetSpend.findOneAndUpdate(
                { _id: exclusion.spendId, user: req.userId },
                {
                    $set: {
                        row: exclusion.originalRow,
                        starlingFeedItemUid: exclusion.feedItemUid,
                    },
                },
                { new: true }
            )
            if (spend) {
                await exclusion.deleteOne()
                res.json({ message: 'Recovered', data: spend })
                return
            }
            // The moved copy is gone — the move itself never actually completed.
            // Fall through and recreate it, detached, at its intended destination.
        }

        let targetRowId = exclusion.originalRow
        if (exclusion.reason === 'moved') {
            let destinationRow = exclusion.movedToRow
                ? await FinanceRow.findOne({
                      _id: exclusion.movedToRow,
                      user: req.userId,
                      budgeted: true,
                  })
                : null
            // Legacy tombstones written before movedToRow existed only have the name.
            if (!destinationRow && exclusion.movedToRowName) {
                destinationRow = await FinanceRow.findOne({
                    user: req.userId,
                    name: exclusion.movedToRowName,
                    budgeted: true,
                })
            }
            if (destinationRow) targetRowId = destinationRow._id
        }

        // For 'deleted', this genuinely restores full Starling tracking — the
        // transaction only ever lived in one place, so there's nothing to duplicate.
        // For 'moved' with no live copy left to reattach, it has to stay detached:
        // reattaching starlingFeedItemUid here (and clearing the tombstone) would let
        // a future sync of the *original* budget re-import this same transaction as
        // if it were new — which is the exact bug this is fixing.
        const reattachStarling = exclusion.reason === 'deleted'

        const spend = await BudgetSpend.create({
            user: req.userId,
            row: targetRowId,
            date: exclusion.date,
            amount: exclusion.amount,
            note: exclusion.note,
            ...(reattachStarling && { starlingFeedItemUid: exclusion.feedItemUid }),
        })

        if (reattachStarling) {
            await exclusion.deleteOne()
        } else {
            // Keep the tombstone alive — it's still the only thing stopping the
            // original budget's sync from reclaiming this transaction — but point it
            // at the freshly recreated copy so a later Recover click does a clean
            // undo instead of repeating this same repair.
            exclusion.spendId = spend._id
            await exclusion.save()
        }

        res.json({ message: 'Recovered', data: spend })
    } catch (err: unknown) {
        if (err && typeof err === 'object' && 'code' in err && err.code === 11000) {
            res.status(409).json({ message: 'This transaction is already being tracked' })
            return
        }
        throw err
    }
}
