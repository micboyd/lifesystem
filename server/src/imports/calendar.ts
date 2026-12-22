import { Types, type ClientSession } from 'mongoose'
import {
    ApiError,
    EditCalendarEventsInput,
    EditCalendarsInput,
    type ApplyError,
    type ApplyResult,
    type CalendarEventView,
    type CalendarRead,
    type Change,
} from '@adminlife/shared'
import Calendar from '../models/Calendar'
import Event, { PARTS, type Part } from '../models/Event'
import { ensureDefaultCalendar } from '../lib/calendars'
import { eventsBetween } from '../lib/eventSlots'
import { expandRecurring } from '../lib/recurrence'
import { parseBody, slotOrdinal, type EventFields } from '../controllers/eventController'
import { recordAuditFor, type AuditContext } from '../lib/audit'
import { inTransaction } from '../lib/transaction'
import { applyResult, nameKey, plain, resolveRef, zodErrors } from './refs'

/**
 * The calendar MCP tools' server side. Events are checked with the event
 * editor's own rules (controllers/eventController parseBody, and its clash
 * rule: two events on one calendar can't share a part of a day). A real run
 * writes in one transaction with its audit entry. Deletes are outright, as in
 * the app; the audit entry keeps each removed document whole.
 */

export interface CalendarDeps {
    audit: typeof recordAuditFor
    newAuditId(): string
}

const defaultDeps: CalendarDeps = {
    audit: recordAuditFor,
    newAuditId: () => new Types.ObjectId().toHexString(),
}

type Lean = Record<string, unknown> & { _id: Types.ObjectId }
type CalLean = Lean & { name: string; color: string; isDefault: boolean; visible: boolean; order: number }
type EventLean = Lean & EventFields & { calendar: Types.ObjectId; source?: string; exdates?: string[] }

const sid = (v: unknown) => String(v)
const addDays = (date: string, n: number) => {
    const [y, m, d] = date.split('-').map(Number)
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}
const isRealDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && addDays(v, 0) === v
const READ_ONLY = 'is an imported meeting: it is read-only here (change it in Google Calendar).'

async function run<S extends Record<string, unknown>>(
    ctx: AuditContext,
    action: string,
    p: { errors: ApplyError[]; warnings: string[]; changes: Change[]; extra?: S },
    opts: { dryRun: boolean },
    deps: CalendarDeps,
    execute: (session: ClientSession) => Promise<void>
): Promise<ApplyResult<S>> {
    if (p.errors.length || opts.dryRun || p.changes.length === 0) return applyResult(p, { dryRun: opts.dryRun })
    const auditId = deps.newAuditId()
    const result = applyResult(p, { dryRun: false, auditId })
    const summary = { created: result.summary.created, updated: result.summary.updated, deleted: result.summary.deleted }
    try {
        await inTransaction(async (session) => {
            await execute(session)
            await deps.audit(ctx, action, summary, result.changes, auditId, session)
        })
    } catch (err) {
        await deps.audit(ctx, action, { ...summary, failed: true, rolledBack: true, error: String((err as Error)?.message ?? err) }, result.changes, auditId)
        throw err
    }
    return result
}

// ---------------------------------------------------------------- read

export async function readCalendar(userId: string, q: { start: string; end: string; calendar?: string; query?: string }): Promise<CalendarRead> {
    await ensureDefaultCalendar(userId)
    const calendars = await Calendar.find({ user: userId }).sort({ order: 1, name: 1 }).lean<CalLean[]>()
    const names = new Map(calendars.map((c) => [sid(c._id), c.name]))
    let only: string | undefined
    if (q.calendar) {
        const r = resolveRef(calendars, q.calendar, 'calendar')
        if (!r.item) throw new ApiError(400, r.error!)
        only = sid(r.item._id)
    }
    const needle = q.query?.trim().toLowerCase()
    const events = (await eventsBetween(userId, q.start, q.end)) as unknown as EventLean[]
    const seriesIds = [...new Set(events.filter((e) => e.recurrence).map((e) => sid(e._id)))]
    const seriesStart = new Map(
        (seriesIds.length ? await Event.find({ _id: { $in: seriesIds } }).select('startDate').lean<EventLean[]>() : []).map((m) => [sid(m._id), m.startDate])
    )
    const out: CalendarEventView[] = []
    for (const e of events) {
        if (only && sid(e.calendar) !== only) continue
        if (needle && ![e.title, e.notes, e.location].some((t) => typeof t === 'string' && t.toLowerCase().includes(needle))) continue
        out.push({
            id: sid(e._id),
            calendar: names.get(sid(e.calendar)) ?? 'Unknown',
            title: e.title,
            startDate: e.startDate,
            endDate: e.endDate,
            allDay: !!e.allDay,
            startPart: e.startPart,
            endPart: e.endPart,
            ...(e.time && { time: e.time }),
            ...(e.notes && { notes: e.notes }),
            ...(e.location && { location: e.location }),
            eventType: e.eventType,
            ...(e.alcohol && { alcohol: true }),
            ...(e.ignoreClash && { ignoreClash: true }),
            ...(e.recurrence && { recurrence: { frequency: e.recurrence.frequency, ...(e.recurrence.endsOn && { endsOn: e.recurrence.endsOn }) } }),
            ...(e.recurrence && { seriesStart: seriesStart.get(sid(e._id)) }),
            ...(e.source && { imported: true }),
        })
    }
    return {
        start: q.start,
        end: q.end,
        calendars: calendars.map((c) => ({ id: sid(c._id), name: c.name, color: c.color, isDefault: !!c.isDefault, visible: c.visible !== false })),
        events: out,
    }
}

// ---------------------------------------------------------------- events

/** The tool's snake_case fields, as the event editor's body. */
interface ToolFields {
    title?: string
    start_date?: string
    end_date?: string
    all_day?: boolean
    start_part?: Part
    end_part?: Part
    time?: string | null
    notes?: string | null
    location?: string | null
    event_type?: string
    alcohol?: boolean
    ignore_clash?: boolean
    recurrence?: { frequency: string; ends_on?: string } | null
}

/** The editor body for a stored event, so an update can lay only the sent fields over it. */
function bodyOf(e: Partial<EventFields>): Record<string, unknown> {
    return {
        title: e.title,
        startDate: e.startDate,
        endDate: e.endDate,
        allDay: e.allDay,
        startPart: e.startPart,
        endPart: e.endPart,
        time: e.time,
        notes: e.notes,
        location: e.location,
        eventType: e.eventType,
        alcohol: e.alcohol,
        ignoreClash: e.ignoreClash,
        recurrence: e.recurrence ? { frequency: e.recurrence.frequency, endsOn: e.recurrence.endsOn } : undefined,
    }
}

function partFromTime(time: string): Part {
    const h = Number(time.slice(0, 2))
    return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'
}

/** Lay the sent fields over `base` (an editor body). Returns the body or a problem. */
function overlay(base: Record<string, unknown>, f: ToolFields, isAdd: boolean): Record<string, unknown> | string {
    const b = { ...base }
    const set = <K extends keyof ToolFields>(k: K, to: string) => {
        if (f[k] !== undefined) b[to] = f[k] === null ? undefined : f[k]
    }
    set('title', 'title')
    set('start_date', 'startDate')
    set('end_date', 'endDate')
    set('all_day', 'allDay')
    set('time', 'time')
    set('notes', 'notes')
    set('location', 'location')
    set('event_type', 'eventType')
    set('alcohol', 'alcohol')
    set('ignore_clash', 'ignoreClash')
    if (f.recurrence !== undefined) b.recurrence = f.recurrence === null ? undefined : { frequency: f.recurrence.frequency, endsOn: f.recurrence.ends_on }

    for (const d of [b.startDate, b.endDate, (b.recurrence as { endsOn?: string } | undefined)?.endsOn]) {
        if (typeof d === 'string' && !isRealDate(d)) return `${d} is not a real date.`
    }
    // A moved start drags a one-day event's end with it, unless an end was sent.
    if (isAdd && b.endDate === undefined) b.endDate = b.startDate
    if (!isAdd && f.start_date !== undefined && f.end_date === undefined && base.startDate === base.endDate) b.endDate = b.startDate

    if (b.allDay !== true) {
        if (f.start_part !== undefined) b.startPart = f.start_part
        else if (f.time) b.startPart = partFromTime(f.time)
        else if (isAdd || base.allDay === true) return 'Give all_day true, a start_part or a time.'
        const at = (p: unknown) => PARTS.indexOf(p as Part)
        if (f.end_part !== undefined) b.endPart = f.end_part
        else if (
            isAdd ||
            base.allDay === true ||
            b.endPart === undefined ||
            b.endPart === 'na' ||
            b.startPart === 'na' ||
            (b.endDate === b.startDate && at(b.endPart) < at(b.startPart))
        )
            b.endPart = b.startPart
    }
    return b
}

/** A planned final event, for the clash check. */
interface Planned {
    path: string
    calendar: string
    fields: EventFields
    ignoreId?: string
}

function slotSpan(f: EventFields): [number, number] | null {
    if (f.startPart === 'na' || f.recurrence) return null
    const start = f.allDay ? 'morning' : f.startPart
    const end = f.allDay ? 'evening' : f.endPart
    return [slotOrdinal(f.startDate, start as Part), slotOrdinal(f.endDate, end as Part)]
}

const keyOf = (title: string, date: string) => `${title} · ${date}`

/** Fields that differ between two editor bodies: [before, after]. */
function diffFields(before: Record<string, unknown>, after: Record<string, unknown>) {
    const b: Record<string, unknown> = {}
    const a: Record<string, unknown> = {}
    for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)) {
            b[k] = before[k] ?? null
            a[k] = after[k] ?? null
        }
    }
    return { before: b, after: a }
}

function setUnset(f: EventFields, calendar: string) {
    const $set: Record<string, unknown> = {
        title: f.title,
        calendar: new Types.ObjectId(calendar),
        eventType: f.eventType,
        allDay: f.allDay,
        startDate: f.startDate,
        startPart: f.startPart,
        endDate: f.endDate,
        endPart: f.endPart,
        ignoreClash: f.ignoreClash,
        alcohol: f.alcohol,
    }
    const $unset: Record<string, 1> = {}
    for (const k of ['notes', 'location', 'time', 'recurrence'] as const) {
        if (f[k] !== undefined) $set[k] = f[k]
        else $unset[k] = 1
    }
    return Object.keys($unset).length ? { $set, $unset } : { $set }
}

export async function applyEditCalendarEvents(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: CalendarDeps = defaultDeps) {
    const parsed = EditCalendarEventsInput.safeParse(payload)
    if (!parsed.success) return applyResult({ errors: zodErrors(parsed.error), warnings: [], changes: [] }, opts)
    const input = parsed.data
    const userId = ctx.userId
    if (!input.add?.length && !input.update?.length && !input.remove?.length)
        return applyResult({ errors: [{ path: '', message: 'Send at least one event to add, update or remove.' }], warnings: [], changes: [] }, opts)

    const fallback = await ensureDefaultCalendar(userId)
    const calendars = await Calendar.find({ user: userId }).lean<CalLean[]>()
    const calName = new Map(calendars.map((c) => [sid(c._id), c.name]))
    const hidden = new Set(calendars.filter((c) => c.visible === false).map((c) => sid(c._id)))
    const errors: ApplyError[] = []
    const warnings: string[] = []
    const changes: Change[] = []
    const planned: Planned[] = []
    const creates: { fields: EventFields; calendar: string }[] = []
    const updates: { id: string; fields: EventFields; calendar: string }[] = []
    const exdates = new Map<string, string[]>()
    const deletes: string[] = []

    const pickCalendar = (ref: string | undefined, path: string, current?: string): string | null => {
        if (ref === undefined) return current ?? sid(fallback._id)
        const r = resolveRef(calendars, ref, 'calendar')
        if (!r.item) {
            errors.push({ path, message: r.error! })
            return null
        }
        return sid(r.item._id)
    }
    const check = (path: string, body: Record<string, unknown> | string): EventFields | null => {
        const f = typeof body === 'string' ? body : parseBody(body)
        if (typeof f === 'string') {
            errors.push({ path, message: f })
            return null
        }
        return f
    }
    const noteHidden = (cal: string, title: string) => {
        if (hidden.has(cal)) warnings.push(`“${title}” is on ${calName.get(cal)}, which is hidden: it shows only as a dot until that calendar is shown.`)
    }

    // Which events the batch touches, and how (an event changes once, but a series can lose several occurrences).
    const ids = [...(input.update ?? []), ...(input.remove ?? [])].map((u) => u.id.trim())
    const valid = ids.filter((id) => /^[a-f0-9]{24}$/i.test(id))
    const stored = valid.length ? await Event.find({ user: userId, _id: { $in: valid } }).lean<EventLean[]>() : []
    const byId = new Map(stored.map((e) => [sid(e._id), e]))
    const seen = new Map<string, string>()
    const claim = (id: string, occ: string | undefined, path: string): boolean => {
        const k = occ ?? '*'
        const prev = [...seen.entries()].find(([key]) => key === `${id}|${k}` || (key.startsWith(`${id}|`) && (k === '*' || key.endsWith('|*'))))
        if (prev) {
            errors.push({ path, message: `This event is already changed by ${prev[1]}; change each event once.` })
            return false
        }
        seen.set(`${id}|${k}`, path)
        return true
    }
    const find = (id: string, path: string): EventLean | null => {
        const e = byId.get(id.trim().toLowerCase())
        if (!e) {
            errors.push({ path, message: `No event has the id ${id}.` })
            return null
        }
        if (e.source) {
            errors.push({ path, message: `“${e.title}” ${READ_ONLY}` })
            return null
        }
        return e
    }
    /** The occurrence of series `e` that starts on `date`, if the series has one there. */
    const occurrence = (e: EventLean, date: string, path: string) => {
        if (!e.recurrence) {
            errors.push({ path, message: `“${e.title}” doesn’t repeat: leave out occurrence_date.` })
            return null
        }
        const occ = expandRecurring({ ...e } as EventLean, date, date).find((o) => o.startDate === date)
        if (!occ) {
            errors.push({ path, message: `“${e.title}” has no occurrence starting on ${date}.` })
            return null
        }
        return occ
    }

    input.add?.forEach((a, i) => {
        const path = `add.${i}`
        const cal = pickCalendar(a.calendar, `${path}.calendar`)
        const f = check(path, overlay({}, a as ToolFields, true))
        if (!cal || !f) return
        creates.push({ fields: f, calendar: cal })
        planned.push({ path, calendar: cal, fields: f })
        changes.push({ op: 'create', entity: 'Event', key: keyOf(f.title, f.startDate), after: { calendar: calName.get(cal), ...plain(f) } })
        noteHidden(cal, f.title)
    })

    input.update?.forEach((u, i) => {
        const path = `update.${i}`
        const e = find(u.id, path)
        if (!e || !claim(sid(e._id), u.occurrence_date, path)) return
        const current = sid(e.calendar)
        const cal = pickCalendar(u.calendar, `${path}.calendar`, current)
        if (!cal) return
        if (u.occurrence_date) {
            const occ = occurrence(e, u.occurrence_date, path)
            if (!occ) return
            const f = check(path, overlay({ ...bodyOf(occ), recurrence: undefined }, { ...(u as ToolFields), recurrence: undefined }, false))
            if (!f) return
            if (u.recurrence) warnings.push(`${path}: recurrence is ignored when changing one occurrence; it becomes a one-off event.`)
            exdates.set(sid(e._id), [...(exdates.get(sid(e._id)) ?? []), u.occurrence_date])
            creates.push({ fields: f, calendar: cal })
            planned.push({ path, calendar: cal, fields: f })
            changes.push({
                op: 'update',
                entity: 'Event',
                id: sid(e._id),
                key: keyOf(e.title, u.occurrence_date),
                before: { exdates: e.exdates ?? [] },
                after: { exdates: [...(e.exdates ?? []), u.occurrence_date], detached: u.occurrence_date },
            })
            changes.push({ op: 'create', entity: 'Event', key: keyOf(f.title, f.startDate), after: { calendar: calName.get(cal), ...plain(f), detachedFrom: sid(e._id) } })
            if (cal !== current) noteHidden(cal, f.title)
            return
        }
        const base = bodyOf(e)
        const f = check(path, overlay(base, u as ToolFields, false))
        if (!f) return
        const d = diffFields({ ...base, calendar: calName.get(current) }, { ...bodyOf(f), calendar: calName.get(cal) })
        if (!Object.keys(d.after).length) {
            warnings.push(`${path}: “${e.title}” already looks like that; nothing to change.`)
            return
        }
        updates.push({ id: sid(e._id), fields: f, calendar: cal })
        planned.push({ path, calendar: cal, fields: f, ignoreId: sid(e._id) })
        changes.push({ op: 'update', entity: 'Event', id: sid(e._id), key: keyOf(e.title, e.startDate), before: d.before, after: d.after })
        if (cal !== current) noteHidden(cal, f.title)
    })

    input.remove?.forEach((r, i) => {
        const path = `remove.${i}`
        const e = find(r.id, path)
        if (!e || !claim(sid(e._id), r.occurrence_date, path)) return
        if (r.occurrence_date) {
            if (!occurrence(e, r.occurrence_date, path)) return
            const prior = exdates.get(sid(e._id)) ?? []
            exdates.set(sid(e._id), [...prior, r.occurrence_date])
            changes.push({
                op: 'update',
                entity: 'Event',
                id: sid(e._id),
                key: keyOf(e.title, r.occurrence_date),
                before: { exdates: e.exdates ?? [] },
                after: { exdates: [...(e.exdates ?? []), r.occurrence_date], removedOccurrence: r.occurrence_date },
            })
            return
        }
        deletes.push(sid(e._id))
        changes.push({ op: 'delete', entity: 'Event', id: sid(e._id), key: keyOf(e.title, e.startDate), before: { ...plain(e), calendarName: calName.get(sid(e.calendar)) } })
        if (e.recurrence) warnings.push(`“${e.title}” repeats (${e.recurrence.frequency}): removing it deletes every occurrence. Send occurrence_date to remove just one.`)
    })

    // Clashes, against what the calendar will hold after the batch.
    const spans = planned.map((p) => ({ p, span: slotSpan(p.fields) })).filter((x) => x.span)
    if (spans.length && !errors.length) {
        const from = spans.reduce((m, x) => (x.p.fields.startDate < m ? x.p.fields.startDate : m), '9999-12-31')
        const to = spans.reduce((m, x) => (x.p.fields.endDate > m ? x.p.fields.endDate : m), '0000-01-01')
        const gone = new Set([...deletes, ...updates.map((u) => u.id)])
        const others = (
            await Event.find({
                user: userId,
                calendar: { $in: [...new Set(spans.map((x) => x.p.calendar))] },
                startDate: { $lte: to },
                endDate: { $gte: from },
                startPart: { $ne: 'na' },
                recurrence: { $exists: false },
            }).lean<EventLean[]>()
        ).filter((e) => !gone.has(sid(e._id)))
        spans.forEach(({ p, span }, i) => {
            const [s, en] = span!
            const hit =
                others.find((o) => sid(o.calendar) === p.calendar && sid(o._id) !== p.ignoreId && overlaps(slotSpan(o)!, s, en)) ??
                spans.slice(0, i).find((x) => x.p.calendar === p.calendar && overlaps(x.span!, s, en))?.p.fields
            if (hit) {
                errors.push({
                    path: p.path,
                    message: `“${p.fields.title}” clashes with “${hit.title}” (${hit.startDate}) on ${calName.get(p.calendar)}: another event already occupies that part of the day. Use another calendar, another part of the day, or start_part "na".`,
                })
            }
        })
    }

    return run(ctx, 'calendar.edit_events', { errors, warnings, changes }, opts, deps, async (session) => {
        const o = { session }
        for (const id of deletes) await Event.deleteOne({ _id: id, user: userId }, o)
        for (const u of updates) await Event.updateOne({ _id: u.id, user: userId }, setUnset(u.fields, u.calendar), o)
        for (const [id, dates] of exdates) await Event.updateOne({ _id: id, user: userId }, { $addToSet: { exdates: { $each: dates } } }, o)
        if (creates.length) await Event.create(creates.map((c) => ({ user: userId, calendar: c.calendar, ...c.fields })), { ...o, ordered: true })
    })
}

function overlaps([s, e]: [number, number], s2: number, e2: number) {
    return s <= e2 && s2 <= e
}

// ---------------------------------------------------------------- calendars

export async function applyEditCalendars(ctx: AuditContext, payload: unknown, opts: { dryRun: boolean }, deps: CalendarDeps = defaultDeps) {
    const parsed = EditCalendarsInput.safeParse(payload)
    if (!parsed.success) return applyResult({ errors: zodErrors(parsed.error), warnings: [], changes: [] }, opts)
    const input = parsed.data
    const userId = ctx.userId
    if (!input.add?.length && !input.update?.length && !input.remove?.length)
        return applyResult({ errors: [{ path: '', message: 'Send at least one calendar to add, update or remove.' }], warnings: [], changes: [] }, opts)

    await ensureDefaultCalendar(userId)
    const calendars = await Calendar.find({ user: userId }).sort({ order: 1 }).lean<CalLean[]>()
    const errors: ApplyError[] = []
    const warnings: string[] = []
    const changes: Change[] = []
    const touched = new Map<string, string>()
    const names = new Map(calendars.map((c) => [sid(c._id), nameKey(c.name)]))
    let defaultId = sid(calendars.find((c) => c.isDefault)!._id)
    const oldDefault = defaultId

    const pick = (ref: string, path: string) => {
        const r = resolveRef(calendars, ref, 'calendar')
        if (!r.item) {
            errors.push({ path, message: r.error! })
            return null
        }
        const id = sid(r.item._id)
        if (touched.has(id)) {
            errors.push({ path, message: `${r.item.name} is already changed by ${touched.get(id)}; change each calendar once.` })
            return null
        }
        touched.set(id, path)
        return r.item
    }

    const updates: { id: string; set: Record<string, unknown> }[] = []
    input.update?.forEach((u, i) => {
        const path = `update.${i}`
        const c = pick(u.calendar, path)
        if (!c) return
        const set: Record<string, unknown> = {}
        if (u.name !== undefined && u.name !== c.name) set.name = u.name
        if (u.color !== undefined && u.color !== c.color) set.color = u.color
        if (u.visible !== undefined && u.visible !== c.visible) set.visible = u.visible
        if (u.make_default && !c.isDefault) {
            if (defaultId !== oldDefault) return void errors.push({ path, message: 'Only one calendar can be made the default.' })
            defaultId = sid(c._id)
            set.isDefault = true
            if (c.visible === false) set.visible = true
        }
        if (set.name) names.set(sid(c._id), nameKey(set.name as string))
        if (!Object.keys(set).length) return void warnings.push(`${path}: ${c.name} already looks like that; nothing to change.`)
        updates.push({ id: sid(c._id), set })
        changes.push({
            op: 'update',
            entity: 'Calendar',
            id: sid(c._id),
            key: c.name,
            before: Object.fromEntries(Object.keys(set).map((k) => [k, c[k] ?? null])),
            after: set,
        })
    })
    for (const u of updates) {
        if (u.id === defaultId && u.set.visible === false)
            errors.push({ path: `${touched.get(u.id)}.visible`, message: 'The default calendar is always shown: it can’t be hidden.' })
    }
    if (defaultId !== oldDefault) {
        const was = calendars.find((c) => sid(c._id) === oldDefault)!
        changes.push({ op: 'update', entity: 'Calendar', id: oldDefault, key: was.name, before: { isDefault: true }, after: { isDefault: false } })
    }

    const removes: CalLean[] = []
    for (const [i, ref] of (input.remove ?? []).entries()) {
        const path = `remove.${i}`
        const c = pick(ref, path)
        if (!c) continue
        if (sid(c._id) === defaultId) {
            errors.push({ path, message: `${c.name} is the default calendar and can’t be deleted. Make another calendar the default first.` })
            continue
        }
        names.delete(sid(c._id))
        removes.push(c)
    }
    const fallbackName = (input.update ?? []).find((u) => u.make_default)?.name ?? calendars.find((c) => sid(c._id) === defaultId)!.name
    const moved: Record<string, number> = {}
    for (const c of removes) {
        const n = await Event.countDocuments({ user: userId, calendar: c._id })
        moved[c.name] = n
        changes.push({ op: 'delete', entity: 'Calendar', id: sid(c._id), key: c.name, before: plain(c), after: { eventsMovedTo: fallbackName, movedEvents: n } })
        if (n) warnings.push(`${n} ${n === 1 ? 'event' : 'events'} on ${c.name} move to ${fallbackName}.`)
    }

    let order = Math.max(-1, ...calendars.map((c) => c.order ?? 0))
    const adds: Record<string, unknown>[] = []
    input.add?.forEach((a, i) => {
        const key = nameKey(a.name)
        if ([...names.values()].includes(key)) return void errors.push({ path: `add.${i}.name`, message: `You already have a calendar called “${a.name}”.` })
        names.set(`new${i}`, key)
        const doc = { name: a.name, color: a.color ?? 'neutral', visible: a.visible !== false, isDefault: false, order: ++order }
        adds.push(doc)
        changes.push({ op: 'create', entity: 'Calendar', key: a.name, after: doc })
    })
    for (const u of updates) {
        if (!u.set.name) continue
        const key = nameKey(u.set.name as string)
        if ([...names.entries()].some(([id, n]) => n === key && id !== u.id))
            errors.push({ path: touched.get(u.id)!, message: `You already have a calendar called “${u.set.name}”.` })
    }

    return run(ctx, 'calendar.edit_calendars', { errors, warnings, changes, extra: { movedEvents: moved } }, opts, deps, async (session) => {
        const o = { session }
        if (defaultId !== oldDefault) await Calendar.updateOne({ _id: oldDefault, user: userId }, { $set: { isDefault: false } }, o)
        // Renames go via a temporary name, so two calendars can swap names in one batch.
        for (const u of updates) if (u.set.name) await Calendar.updateOne({ _id: u.id, user: userId }, { $set: { name: `~${u.id}` } }, o)
        for (const u of updates) await Calendar.updateOne({ _id: u.id, user: userId }, { $set: u.set }, o)
        for (const c of removes) {
            await Event.updateMany({ user: userId, calendar: c._id }, { $set: { calendar: new Types.ObjectId(defaultId) } }, o)
            await Calendar.deleteOne({ _id: c._id, user: userId }, o)
        }
        if (adds.length) await Calendar.create(adds.map((a) => ({ user: userId, ...a })), { ...o, ordered: true })
    })
}
