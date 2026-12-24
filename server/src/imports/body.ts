import { Types } from 'mongoose'
import {
    SaveBodyLogInput,
    TAPE_FIELDS,
    judging,
    type ApplyError,
    type ApplyResult,
    type BodyLogView,
    type BodyReadingInputT,
    type BodyReadingView,
    type Change,
} from '@adminlife/shared'
import WeightLog, { type IWeightLog } from '../models/WeightLog'
import { photoCountsOn } from '../controllers/weightLogController'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import { newAuditId, runWrite, type WriteDeps } from './apply'
import { ukToday } from './nutrition'
import { plain, zodErrors } from './refs'

/**
 * The body-measurement tools' server side. One reading per day. Unlike the
 * app's own save, which re-saves a whole reading, a field the tool leaves out
 * keeps its value and null clears it.
 */

const defaultDeps: WriteDeps = { audit: recordAuditFor, newAuditId, today: () => ukToday() }

/** Smoothing needs history before the window, so the trend at `start` isn't just the first reading. */
const WARM_UP_DAYS = 120

const shift = (date: string, n: number) => judging.dates.addDays(date, n)
const round = (n: number, dp = 2) => Math.round(n * 10 ** dp) / 10 ** dp

/** Tool field → WeightLog field, for everything a reading can carry. */
const FIELD_MAP: Record<string, keyof IWeightLog> = {
    weight_kg: 'weight',
    body_fat_pct: 'bodyFat',
    body_fat_method: 'bodyFatMethod',
    ...TAPE_FIELDS,
    notes: 'notes',
}

type LeanLog = Record<string, unknown> & { _id: Types.ObjectId; date: string; weight: number }

function view(log: LeanLog, trendKg: number | undefined, trendFat: number | undefined, photos: number): BodyReadingView {
    const out: Record<string, unknown> = { date: log.date, weight_kg: log.weight, trend_kg: round(trendKg ?? log.weight) }
    for (const [tool, field] of Object.entries(FIELD_MAP)) {
        if (tool === 'weight_kg') continue
        const v = log[field as string]
        if (v !== undefined && v !== null && v !== '') out[tool] = v
    }
    if (trendFat !== undefined && log.bodyFat !== undefined) out.trend_body_fat_pct = round(trendFat, 1)
    if (photos) out.photos = photos
    return out as unknown as BodyReadingView
}

export async function readBodyLog(userId: string, q: { start: string; end: string }): Promise<BodyLogView> {
    const logs = (await WeightLog.find({ user: userId, date: { $gte: shift(q.start, -WARM_UP_DAYS), $lte: q.end } })
        .sort({ date: 1 })
        .lean()) as unknown as LeanLog[]
    const asLogs = logs as unknown as judging.judgingTypes.WeightLog[]
    const trend = new Map(judging.weightTrend.trendSeries(asLogs).map((p) => [p.date, p.trend]))
    const fat = new Map(judging.weightTrend.bodyFatSeries(asLogs).map((p) => [p.date, p.trend]))
    const inRange = logs.filter((l) => l.date >= q.start)
    const photos = await photoCountsOn(userId, inRange.map((l) => l.date))
    const readings = inRange.map((l) => view(l, trend.get(l.date), fat.get(l.date), photos.get(l.date) ?? 0))
    const rate = judging.weightTrend.weeklyRate(judging.weightTrend.trendSeries(asLogs))
    const last = readings[readings.length - 1]
    return {
        start: q.start,
        end: q.end,
        readings,
        kg_per_week: rate === null ? null : round(rate),
        two_week_averages: judging.weightTrend.fortnightAverages(inRange, q.end).map((f) => ({
            start: f.start,
            end: f.end,
            average_kg: f.averageKg,
            readings: f.readings,
        })),
        latest: last
            ? {
                  date: last.date,
                  weight_kg: last.weight_kg,
                  trend_kg: last.trend_kg,
                  ...(last.body_fat_pct !== undefined && { body_fat_pct: last.body_fat_pct }),
                  ...(last.body_fat_method && { body_fat_method: last.body_fat_method }),
              }
            : null,
    }
}

/** The $set / $unset a reading asks for against what's stored (or nothing, for a new day). */
function diffReading(r: BodyReadingInputT, held: LeanLog | null) {
    const set: Record<string, unknown> = {}
    const unset: Record<string, 1> = {}
    const before: Record<string, unknown> = {}
    for (const [tool, field] of Object.entries(FIELD_MAP)) {
        const sent = (r as Record<string, unknown>)[tool]
        if (sent === undefined) continue
        const old = held?.[field as string]
        const value = typeof sent === 'string' ? sent.trim() : sent
        if (value === null || value === '') {
            if (old !== undefined && old !== null) {
                unset[field as string] = 1
                before[field as string] = old
            }
        } else if (old !== value) {
            set[field as string] = value
            if (held) before[field as string] = old ?? null
        }
    }
    return { set, unset, before }
}

export async function applySaveBodyLog(
    ctx: AuditContext,
    payload: unknown,
    opts: { dryRun: boolean },
    deps: WriteDeps = defaultDeps
): Promise<ApplyResult<Record<string, unknown>>> {
    const parsed = SaveBodyLogInput.safeParse(payload)
    if (!parsed.success) return { dryRun: opts.dryRun, ok: false, errors: zodErrors(parsed.error), warnings: [], summary: { created: 0, updated: 0, deleted: 0 }, changes: [] }
    const readings = parsed.data.readings ?? []
    const remove = parsed.data.remove ?? []
    const errors: ApplyError[] = []
    const warnings: string[] = []
    const changes: Change[] = []

    const dates = [...readings.map((r) => r.date), ...remove]
    const held = new Map(
        ((await WeightLog.find({ user: ctx.userId, date: { $in: dates } }).lean()) as unknown as LeanLog[]).map((l) => [l.date, l])
    )
    const seen = new Set<string>()
    const writes: { date: string; held: LeanLog | null; set: Record<string, unknown>; unset: Record<string, 1> }[] = []

    readings.forEach((r, i) => {
        const path = `readings.${i}`
        if (seen.has(r.date)) return void errors.push({ path, message: `${r.date} is sent twice: one reading per day.` })
        seen.add(r.date)
        if (remove.includes(r.date)) return void errors.push({ path, message: `${r.date} is both saved and removed.` })
        const old = held.get(r.date) ?? null
        if (!old && r.weight_kg === undefined) return void errors.push({ path, message: `${r.date} has no reading yet, so it needs weight_kg.` })
        const { set, unset, before } = diffReading(r, old)
        // Clearing body fat clears how it was measured.
        if (unset.bodyFat && old?.bodyFatMethod && !('bodyFatMethod' in set)) {
            unset.bodyFatMethod = 1
            before.bodyFatMethod = old.bodyFatMethod
        }
        const fatAfter = 'bodyFat' in set ? set.bodyFat : unset.bodyFat ? undefined : old?.bodyFat
        const methodAfter = 'bodyFatMethod' in set ? set.bodyFatMethod : unset.bodyFatMethod ? undefined : old?.bodyFatMethod
        if (methodAfter && fatAfter === undefined) errors.push({ path, message: `${r.date}: a body-fat method needs a body-fat figure.` })
        if (fatAfter !== undefined && 'bodyFat' in set && !methodAfter) warnings.push(`${r.date}: body fat saved without a method, so it can’t complete a goal that needs a scan.`)
        if (!Object.keys(set).length && !Object.keys(unset).length) return
        writes.push({ date: r.date, held: old, set, unset })
        changes.push(
            old
                ? { op: 'update', entity: 'WeightLog', id: String(old._id), key: r.date, before, after: { ...set, ...Object.fromEntries(Object.keys(unset).map((k) => [k, null])) } }
                : { op: 'create', entity: 'WeightLog', key: r.date, after: { date: r.date, ...set } }
        )
    })

    const photos = await photoCountsOn(ctx.userId, remove)
    const removing: LeanLog[] = []
    remove.forEach((date, i) => {
        const path = `remove.${i}`
        const old = held.get(date)
        if (!old) return void errors.push({ path, message: `There’s no reading on ${date}.` })
        const n = photos.get(date) ?? 0
        if (n) return void errors.push({ path, message: `${date} has ${n} progress photo${n === 1 ? '' : 's'}. Removing the reading would delete them too, so remove it in the app.` })
        if (removing.some((l) => l.date === date)) return
        removing.push(old)
        changes.push({ op: 'delete', entity: 'WeightLog', id: String(old._id), key: date, before: plain(old) })
    })

    return runWrite(ctx, 'save_body_log', { errors, warnings, changes }, opts, deps, async (session) => {
        const removed = new Map<string, Record<string, unknown>>()
        for (const w of writes) {
            await WeightLog.updateOne(
                { user: ctx.userId, date: w.date },
                { $set: w.set, ...(Object.keys(w.unset).length && { $unset: w.unset }) },
                { upsert: !w.held, session, runValidators: true }
            )
        }
        if (removing.length) {
            await WeightLog.deleteMany({ user: ctx.userId, _id: { $in: removing.map((l) => l._id) } }, { session })
            for (const l of removing) removed.set(String(l._id), plain(l))
        }
        return removed
    })
}
