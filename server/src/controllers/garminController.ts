import { Response } from 'express'
import { AuthRequest } from '../middleware/auth'
import FitnessPlanEntry from '../models/FitnessPlanEntry'
import type { IConditioningSession } from '../models/ConditioningSession'
import {
    connectGarmin,
    disconnectGarmin,
    garminStatus,
    mongoSyncStore,
    providerFor,
    submitGarminMfa,
} from '../garmin/account'
import { GARMIN_ERROR_STATUS, GarminError, isGarminError } from '../garmin/provider'
import { entryGarminState, previewSession, sendEntry, type SyncSession } from '../garmin/sync'
import GarminActivity, { type IGarminActivity } from '../models/GarminActivity'
import { checkActivities, linkByHand, rangeIsValid, unlinkActivity } from '../garmin/activities'
import { pullDailyCalories, todayCalories } from '../garmin/dailyCalories'
import { MAX_PULL_DAYS, MAX_STORED_DAYS, pullDailySteps, stepRangeIsValid, storedSteps } from '../garmin/dailySteps'
import { historyState, londonToday, startHistorySync, storedHistory } from '../garmin/history'
import GarminSnapshot from '../models/GarminSnapshot'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Every Garmin handler runs through this: a Garmin failure goes back as its own
 * fixed message and code, and anything else as a plain 500. Nothing from the
 * request — the password above all — or from Garmin is ever logged or echoed.
 */
export function handle(fn: (req: AuthRequest, res: Response) => Promise<void>) {
    return async (req: AuthRequest, res: Response) => {
        try {
            await fn(req, res)
        } catch (err) {
            if (isGarminError(err)) {
                res.status(GARMIN_ERROR_STATUS[err.code]).json({ message: err.message, code: err.code })
                return
            }
            console.error(`Garmin route failed: ${err instanceof Error ? err.name : 'unknown error'}`)
            res.status(500).json({ message: 'Something went wrong.', code: 'error' })
        }
    }
}

function toSyncSession(s: IConditioningSession): SyncSession {
    return {
        _id: String(s._id),
        name: s.name,
        duration: s.duration,
        warmUp: s.warmUp,
        main: s.main,
        coolDown: s.coolDown,
        watchSteps: s.watchSteps,
    }
}

/** A conditioning entry of the caller's, with its session. */
async function loadEntry(req: AuthRequest) {
    const entry = await FitnessPlanEntry.findOne({
        _id: req.params.id,
        user: req.userId,
        kind: 'conditioning',
    }).populate<{ session: IConditioningSession | null }>('session')
    if (!entry || !entry.session) throw new GarminError('not_found')
    return { entry, session: toSyncSession(entry.session) }
}

/** GET /api/garmin/status */
export const status = handle(async (req, res) => {
    res.json({ message: 'OK', data: await garminStatus(req.userId!) })
})

/** POST /api/garmin/connect — { email, password } → { status: connected | needs_mfa } */
export const connect = handle(async (req, res) => {
    const { email, password } = req.body ?? {}
    if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
        res.status(400).json({ message: 'Email and password are required.', code: 'bad_request' })
        return
    }
    const result = await connectGarmin(req.userId!, email.trim(), password)
    res.json({ message: 'OK', data: { status: result } })
})

/** POST /api/garmin/connect/mfa — { code } */
export const connectMfa = handle(async (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : ''
    if (!/^\d{4,8}$/.test(code)) {
        res.status(400).json({ message: 'Enter the code Garmin sent you.', code: 'bad_request' })
        return
    }
    await submitGarminMfa(req.userId!, code)
    res.json({ message: 'OK', data: { status: 'connected' } })
})

/** DELETE /api/garmin/connect */
export const disconnect = handle(async (req, res) => {
    await disconnectGarmin(req.userId!)
    res.json({ message: 'Disconnected' })
})

/**
 * GET /api/garmin/entries?start&end — where each conditioning entry in the range
 * stands on Garmin. Keyed by entry id; strength entries aren't included.
 */
export const entryStates = handle(async (req, res) => {
    const { start, end } = req.query
    if (typeof start !== 'string' || typeof end !== 'string' || !DATE_RE.test(start) || !DATE_RE.test(end)) {
        res.status(400).json({ message: 'start and end (YYYY-MM-DD) are required', code: 'bad_request' })
        return
    }
    const entries = await FitnessPlanEntry.find({
        user: req.userId,
        kind: 'conditioning',
        date: { $gte: start, $lte: end },
    }).populate<{ session: IConditioningSession | null }>('session')
    // One preview per session, however many days it's on.
    const hashes = new Map<string, string>()
    // Runs linked to these entries, for the row to say how far.
    const runs = await GarminActivity.find({ user: req.userId, entry: { $in: entries.map((e) => e._id) } })
        .select('entry summary.distanceM summary.movingS summary.durationS')
        .lean()
    const runByEntry = new Map(runs.map((r) => [String(r.entry), r.summary]))
    const data: Record<
        string,
        {
            state: string
            lastSentAt: Date | null
            scheduledDate: string | null
            activity: { distanceM: number | null; durationS: number | null } | null
        }
    > = {}
    for (const e of entries) {
        if (!e.session) continue
        const sid = String(e.session._id)
        if (!hashes.has(sid)) hashes.set(sid, previewSession(toSyncSession(e.session)).hash)
        data[String(e._id)] = {
            state: entryGarminState({ _id: String(e._id), date: e.date, garmin: e.garmin }, hashes.get(sid)!),
            lastSentAt: e.garmin?.lastSentAt ?? null,
            scheduledDate: e.garmin?.scheduledDate ?? null,
            activity: runByEntry.has(String(e._id))
                ? {
                      distanceM: runByEntry.get(String(e._id))!.distanceM ?? null,
                      durationS: runByEntry.get(String(e._id))!.movingS ?? runByEntry.get(String(e._id))!.durationS ?? null,
                  }
                : null,
        }
    }
    res.json({ message: 'OK', data })
})

/** GET /api/garmin/entries/:id/preview — the steps that would be sent. */
export const preview = handle(async (req, res) => {
    const { entry, session } = await loadEntry(req)
    const p = previewSession(session)
    res.json({
        message: 'OK',
        data: {
            name: p.name,
            steps: p.steps,
            approximated: p.approximated,
            source: p.source,
            state: entryGarminState({ _id: String(entry._id), date: entry.date, garmin: entry.garmin }, p.hash),
            lastSentAt: entry.garmin?.lastSentAt ?? null,
            scheduledDate: entry.garmin?.scheduledDate ?? null,
        },
    })
})

/** POST /api/garmin/entries/:id/send — create or update, schedule, push. */
export const send = handle(async (req, res) => {
    const { entry, session } = await loadEntry(req)
    const provider = await providerFor(req.userId!)
    const result = await sendEntry(
        { _id: String(entry._id), date: entry.date, garmin: entry.garmin },
        session,
        provider,
        mongoSyncStore(req.userId!)
    )
    res.json({
        message: result.message,
        data: {
            state: 'sent',
            pushed: result.pushed,
            lastSentAt: result.garmin.lastSentAt,
            scheduledDate: result.garmin.scheduledDate,
        },
    })
})

// ─── Finished runs ────────────────────────────────────────────────────────────

/**
 * POST /api/garmin/activities/check — { from, to, force? } → links made, and
 * what could be picked by hand for days still unlinked.
 */
export const checkRuns = handle(async (req, res) => {
    const { from, to, force } = req.body ?? {}
    if (typeof from !== 'string' || typeof to !== 'string' || !DATE_RE.test(from) || !DATE_RE.test(to) || !rangeIsValid(from, to)) {
        res.status(400).json({ message: 'from and to (YYYY-MM-DD, up to 14 days) are required', code: 'bad_request' })
        return
    }
    res.json({ message: 'OK', data: await checkActivities(req.userId!, from, to, { force: force === true }) })
})

/**
 * POST /api/garmin/daily-energy/pull { from, to, today } — fill finished days'
 * calories out from Garmin. `today` is the browser's, since the server can't
 * know the user's time zone; nothing on or after it is pulled.
 */
export const pullCalories = handle(async (req, res) => {
    const { from, to, today } = req.body ?? {}
    const dates = [from, to, today]
    if (!dates.every((d) => typeof d === 'string' && DATE_RE.test(d)) || !rangeIsValid(from, to)) {
        res.status(400).json({ message: 'from, to and today (YYYY-MM-DD, up to 14 days) are required', code: 'bad_request' })
        return
    }
    res.json({ message: 'OK', data: await pullDailyCalories(req.userId!, from, to, today) })
})

/**
 * GET /api/garmin/daily-energy/today?date — calories burned so far on the
 * browser's today, from Garmin. Read-only: nothing is stored.
 */
export const caloriesToday = handle(async (req, res) => {
    const { date } = req.query
    if (typeof date !== 'string' || !DATE_RE.test(date)) {
        res.status(400).json({ message: 'date (YYYY-MM-DD) is required', code: 'bad_request' })
        return
    }
    res.json({ message: 'OK', data: { date, kcal: await todayCalories(req.userId!, date) } })
})

function validStepRange(from: unknown, to: unknown, maxDays: number): boolean {
    return (
        typeof from === 'string' &&
        typeof to === 'string' &&
        DATE_RE.test(from) &&
        DATE_RE.test(to) &&
        stepRangeIsValid(from, to, maxDays)
    )
}

/** GET /api/garmin/steps?from&to — the days already copied from Garmin. Doesn't call Garmin. */
export const listSteps = handle(async (req, res) => {
    const { from, to } = req.query
    if (!validStepRange(from, to, MAX_STORED_DAYS)) {
        res.status(400).json({ message: `from and to (YYYY-MM-DD, up to ${MAX_STORED_DAYS} days) are required`, code: 'bad_request' })
        return
    }
    res.json({ message: 'OK', data: await storedSteps(req.userId!, from as string, to as string) })
})

/** POST /api/garmin/steps/pull { from, to } — refresh the range from Garmin; every stored day comes back. */
export const pullSteps = handle(async (req, res) => {
    const { from, to } = req.body ?? {}
    if (!validStepRange(from, to, MAX_PULL_DAYS)) {
        res.status(400).json({ message: `from and to (YYYY-MM-DD, up to ${MAX_PULL_DAYS} days) are required`, code: 'bad_request' })
        return
    }
    res.json({ message: 'OK', data: await pullDailySteps(req.userId!, from, to) })
})

/** GET /api/garmin/history — every stored day of watch data, and how the sync stands. Doesn't call Garmin. */
export const listHistory = handle(async (req, res) => {
    const [days, sync] = await Promise.all([storedHistory(req.userId!), historyState(req.userId!)])
    res.json({ message: 'OK', data: { days, sync } })
})

/** GET /api/garmin/history/state — how the background sync stands. Doesn't call Garmin. */
export const historySyncState = handle(async (req, res) => {
    res.json({ message: 'OK', data: await historyState(req.userId!) })
})

/**
 * POST /api/garmin/history/sync { today?, restart? } — start reading history
 * back from Garmin in the background. Answers straight away with the state.
 */
export const syncHistory = handle(async (req, res) => {
    const { today, restart } = req.body ?? {}
    const state = await startHistorySync(req.userId!, {
        today: typeof today === 'string' && DATE_RE.test(today) ? today : undefined,
        restart: restart === true,
    })
    res.json({ message: 'OK', data: state })
})

/** GET /api/garmin/coach — the last stored fitness snapshot, or null. Doesn't call Garmin. */
export const coachSnapshot = handle(async (req, res) => {
    const row = await GarminSnapshot.findOne({ user: req.userId }).lean()
    res.json({ message: 'OK', data: row ? { snapshot: row.data, fetchedAt: row.fetchedAt } : null })
})

/** POST /api/garmin/coach/refresh { today? } — read a fresh snapshot from Garmin and keep it. */
export const refreshCoachSnapshot = handle(async (req, res) => {
    const { today } = req.body ?? {}
    const day = typeof today === 'string' && DATE_RE.test(today) ? today : londonToday()
    const provider = await providerFor(req.userId!)
    const data = await provider.fitnessSnapshot(day)
    const fetchedAt = new Date()
    await GarminSnapshot.updateOne({ user: req.userId }, { $set: { data, fetchedAt } }, { upsert: true })
    res.json({ message: 'OK', data: { snapshot: data, fetchedAt } })
})

/** The stored run for the browser — everything but the owner and Mongo's own fields. */
function activityView(r: IGarminActivity) {
    return {
        activityId: r.activityId,
        date: r.date,
        entry: r.entry ? String(r.entry) : null,
        log: r.log ? String(r.log) : null,
        linkedBy: r.linkedBy,
        summary: r.summary,
        laps: r.laps,
        zones: r.zones,
        track: r.track,
        chart: r.chart,
        planned: r.planned,
    }
}

/** GET /api/garmin/activities/entry/:id — the run linked to a planned entry, or null. */
export const entryRun = handle(async (req, res) => {
    const r = await GarminActivity.findOne({ user: req.userId, entry: req.params.id })
    res.json({ message: 'OK', data: r ? activityView(r) : null })
})

/**
 * GET /api/garmin/activities?from=YYYY-MM-DD — every run kept in the app (not
 * the ones unlinked by hand), lightly: totals plus the time and distance
 * series, so fitness goals can find the fastest stretch of a set distance.
 */
export const listRuns = handle(async (req, res) => {
    const from = typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from) ? req.query.from : null
    const runs = await GarminActivity.find({ user: req.userId, dismissed: false, ...(from ? { date: { $gte: from } } : {}) })
        .select('activityId date summary chart.t chart.d')
        .sort({ date: 1 })
        .lean()
    res.json({
        message: 'OK',
        data: runs.map((r) => ({
            activityId: r.activityId,
            date: r.date,
            name: r.summary?.name ?? '',
            typeKey: r.summary?.typeKey ?? '',
            distanceM: r.summary?.distanceM ?? null,
            durationS: r.summary?.durationS ?? null,
            movingS: r.summary?.movingS ?? null,
            t: r.chart?.t ?? [],
            d: r.chart?.d ?? [],
        })),
    })
})

/** POST /api/garmin/activities/entry/:id/link — { activityId } */
export const linkRun = handle(async (req, res) => {
    const activityId = typeof req.body?.activityId === 'string' ? req.body.activityId : ''
    const r = await linkByHand(req.userId!, String(req.params.id), activityId)
    res.json({ message: 'Linked', data: activityView(r) })
})

/** POST /api/garmin/activities/entry/:id/unlink */
export const unlinkRun = handle(async (req, res) => {
    await unlinkActivity(req.userId!, String(req.params.id))
    res.json({ message: 'Unlinked' })
})
