import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import mongoose, { Types } from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import Calendar from '../models/Calendar'
import Event from '../models/Event'
import AuditLog from '../models/AuditLog'
import type { AuditContext } from '../lib/audit'
import { applyEditCalendarEvents, applyEditCalendars, readCalendar } from './calendar'

let mongo: MongoMemoryReplSet
beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
    await mongoose.connect(mongo.getUri())
    await Calendar.syncIndexes()
}, 120_000)
afterAll(async () => {
    await mongoose.disconnect()
    await mongo?.stop()
})

const userId = new Types.ObjectId().toHexString()
const other = new Types.ObjectId().toHexString()
const ctx: AuditContext = {
    userId,
    auth: { kind: 'oauth', tokenId: new Types.ObjectId().toHexString(), clientId: 'claude', scopes: ['read', 'write'] },
    source: 'mcp',
    tool: 'test',
    method: 'TOOL',
    route: '/mcp',
}
const MODELS = [Calendar, Event, AuditLog]
const snapshot = async () => JSON.stringify(await Promise.all(MODELS.map((m) => (m as typeof AuditLog).collection.find({}).toArray())))
const apply = (p: unknown, dryRun = false) => applyEditCalendarEvents(ctx, p, { dryRun })

let life: string, gym: string, dinner: string, weekly: string, imported: string
beforeEach(async () => {
    await Promise.all(MODELS.map((m) => (m as typeof AuditLog).collection.deleteMany({})))
    life = String((await Calendar.create({ user: userId, name: 'Life', isDefault: true, order: 0 }))._id)
    gym = String((await Calendar.create({ user: userId, name: 'Gym', color: 'teal', order: 1 }))._id)
    const base = { user: userId, eventType: 'general', allDay: false }
    dinner = String((await Event.create({ ...base, calendar: life, title: 'Dinner with Sam', startDate: '2027-01-08', startPart: 'evening', endDate: '2027-01-08', endPart: 'evening', time: '19:30' }))._id)
    weekly = String(
        (await Event.create({ ...base, calendar: gym, title: 'Swim', startDate: '2027-01-04', startPart: 'morning', endDate: '2027-01-04', endPart: 'morning', recurrence: { frequency: 'weekly' } }))._id
    )
    imported = String(
        (await Event.create({ ...base, calendar: life, title: 'Standup', startDate: '2027-01-05', startPart: 'morning', endDate: '2027-01-05', endPart: 'morning', source: 'ical', externalUid: 'u1', occurrenceDate: '2027-01-05' }))._id
    )
    await Event.create({ ...base, user: other, calendar: new Types.ObjectId(), title: 'Not mine', startDate: '2027-01-06', startPart: 'morning', endDate: '2027-01-06', endPart: 'morning' })
})

describe('readCalendar', () => {
    it('lists calendars and the range’s events, repeats expanded, imported marked, other users left out', async () => {
        const out = await readCalendar(userId, { start: '2027-01-04', end: '2027-01-12' })
        expect(out.calendars.map((c) => c.name)).toEqual(['Life', 'Gym'])
        expect(out.events.map((e) => `${e.title} ${e.startDate}`)).toEqual([
            'Swim 2027-01-04',
            'Standup 2027-01-05',
            'Dinner with Sam 2027-01-08',
            'Swim 2027-01-11',
        ])
        expect(out.events[0]).toMatchObject({ id: weekly, calendar: 'Gym', recurrence: { frequency: 'weekly' }, seriesStart: '2027-01-04' })
        expect(out.events[1]).toMatchObject({ imported: true })
        expect(out.events[2]).toMatchObject({ id: dinner, time: '19:30', startPart: 'evening' })
    })

    it('filters by calendar and text', async () => {
        expect((await readCalendar(userId, { start: '2027-01-04', end: '2027-01-12', calendar: 'gym' })).events).toHaveLength(2)
        expect((await readCalendar(userId, { start: '2027-01-04', end: '2027-01-12', query: 'sam' })).events.map((e) => e.id)).toEqual([dinner])
        await expect(readCalendar(userId, { start: '2027-01-04', end: '2027-01-12', calendar: 'Work' })).rejects.toThrow(/No calendar/)
    })
})

describe('applyEditCalendarEvents', () => {
    it('a dry run writes nothing; a real run adds with defaults and is audited', async () => {
        const before = await snapshot()
        const add = [{ title: 'Pub quiz', start_date: '2027-01-07', time: '20:00', alcohol: true }]
        const dry = await apply({ add }, true)
        expect(dry).toMatchObject({ ok: true, dryRun: true, summary: { created: 1 } })
        expect(dry.changes[0].after).toMatchObject({ calendar: 'Life', startPart: 'evening', endPart: 'evening', endDate: '2027-01-07' })
        expect(await snapshot()).toBe(before)

        const real = await apply({ add })
        expect(real.ok).toBe(true)
        const ev = await Event.findOne({ title: 'Pub quiz' }).lean()
        expect(ev).toMatchObject({ calendar: new Types.ObjectId(life), startPart: 'evening', alcohol: true, time: '20:00' })
        expect(await AuditLog.findById(real.auditId).lean()).toMatchObject({ action: 'calendar.edit_events', source: 'mcp' })
    })

    it('needs a part of the day, all_day or a time', async () => {
        const r = await apply({ add: [{ title: 'Something', start_date: '2027-01-07' }] })
        expect(r.ok).toBe(false)
        expect(r.errors[0].message).toMatch(/start_part or a time/)
    })

    it('refuses a clash on the same calendar but allows it on another, and checks the batch against itself', async () => {
        const clash = await apply({ add: [{ title: 'Drinks', start_date: '2027-01-08', start_part: 'evening' }] })
        expect(clash.errors[0].message).toMatch(/clashes with “Dinner with Sam”/)
        expect((await apply({ add: [{ title: 'Drinks', start_date: '2027-01-08', start_part: 'evening', calendar: 'Gym' }] }, true)).ok).toBe(true)
        const self = await apply({ add: [
            { title: 'A', start_date: '2027-01-09', start_part: 'morning', end_part: 'afternoon' },
            { title: 'B', start_date: '2027-01-09', start_part: 'afternoon' },
        ] }, true)
        expect(self.errors).toEqual([{ path: 'add.1', message: expect.stringMatching(/“B” clashes with “A”/) }])
        // Moving the dinner away frees its slot in the same batch.
        const swap = await apply({ update: [{ id: dinner, start_date: '2027-01-09' }], add: [{ title: 'Drinks', start_date: '2027-01-08', start_part: 'evening' }] }, true)
        expect(swap.ok).toBe(true)
    })

    it('updates only the fields sent, and null clears', async () => {
        const r = await apply({ update: [{ id: dinner, start_date: '2027-01-15', notes: 'Booked', time: null }] })
        expect(r.ok).toBe(true)
        expect(r.changes[0]).toMatchObject({ op: 'update', before: { startDate: '2027-01-08', endDate: '2027-01-08', time: '19:30' }, after: { startDate: '2027-01-15', notes: 'Booked', time: null } })
        const ev = await Event.findById(dinner).lean()
        expect(ev).toMatchObject({ title: 'Dinner with Sam', startDate: '2027-01-15', endDate: '2027-01-15', startPart: 'evening', notes: 'Booked' })
        expect(ev!.time).toBeUndefined()
    })

    it('moves an event to another calendar by name', async () => {
        await apply({ update: [{ id: dinner, calendar: 'gym' }] })
        expect(String((await Event.findById(dinner).lean())!.calendar)).toBe(gym)
    })

    it('one occurrence of a series: change detaches it, remove excludes it', async () => {
        const r = await apply({
            update: [{ id: weekly, occurrence_date: '2027-01-11', start_part: 'evening', title: 'Late swim' }],
            remove: [{ id: weekly, occurrence_date: '2027-01-18' }],
        })
        expect(r.ok).toBe(true)
        expect((await Event.findById(weekly).lean())!.exdates).toEqual(['2027-01-11', '2027-01-18'])
        const out = await readCalendar(userId, { start: '2027-01-04', end: '2027-01-25', calendar: 'Gym' })
        expect(out.events.map((e) => `${e.title} ${e.startDate} ${e.startPart}`)).toEqual([
            'Swim 2027-01-04 morning',
            'Late swim 2027-01-11 evening',
            'Swim 2027-01-25 morning',
        ])
        const bad = await apply({ remove: [{ id: weekly, occurrence_date: '2027-01-05' }] })
        expect(bad.errors[0].message).toMatch(/no occurrence starting on 2027-01-05/)
    })

    it('deletes an event (a series whole), warns about repeats, and keeps the document in the audit', async () => {
        const r = await apply({ remove: [{ id: weekly }, { id: dinner }] })
        expect(r.ok).toBe(true)
        expect(r.warnings.join(' ')).toMatch(/“Swim” repeats/)
        expect(await Event.countDocuments({ _id: { $in: [weekly, dinner] } })).toBe(0)
        const audit = await AuditLog.findById(r.auditId).lean()
        expect((audit!.changes as { before: { title: string } }[]).map((c) => c.before.title)).toEqual(['Swim', 'Dinner with Sam'])
    })

    it('refuses imported meetings, unknown ids, other users’ events and double edits, writing nothing', async () => {
        const before = await snapshot()
        const notMine = String((await Event.findOne({ user: other }).lean())!._id)
        const before2 = await snapshot()
        const r = await apply({
            update: [{ id: imported, title: 'x' }, { id: dinner, notes: 'a' }],
            remove: [{ id: new Types.ObjectId().toHexString() }, { id: notMine }, { id: dinner }],
            add: [{ title: 'Fine', start_date: '2027-02-01', all_day: true }],
        })
        expect(r.ok).toBe(false)
        expect(r.errors.map((e) => e.path)).toEqual(['update.0', 'remove.0', 'remove.1', 'remove.2'])
        expect(r.errors[0].message).toMatch(/read-only/)
        expect(await snapshot()).toBe(before2)
        expect(before2).toBe(before)
    })
})

describe('applyEditCalendars', () => {
    const run = (p: unknown, dryRun = false) => applyEditCalendars(ctx, p, { dryRun })

    it('adds, renames, recolours and makes a new default', async () => {
        const r = await run({ add: [{ name: 'Work', color: 'blue' }], update: [{ calendar: 'gym', name: 'Training', make_default: true }] })
        expect(r.ok).toBe(true)
        const cals = await Calendar.find({ user: userId }).sort({ order: 1 }).lean()
        expect(cals.map((c) => [c.name, c.isDefault, c.order])).toEqual([
            ['Life', false, 0],
            ['Training', true, 1],
            ['Work', false, 2],
        ])
    })

    it('refuses duplicate names, hiding the default and deleting it', async () => {
        const r = await run({ add: [{ name: 'gym' }], update: [{ calendar: 'Life', visible: false }], remove: ['Life'] }, true)
        expect(r.ok).toBe(false)
        expect(r.errors.map((e) => e.path).sort()).toEqual(['add.0.name', 'remove.0', 'update.0.visible'])
    })

    it('deleting a calendar moves its events to the default', async () => {
        const dry = await run({ remove: ['Gym'] }, true)
        expect(dry).toMatchObject({ ok: true, summary: { deleted: 1, movedEvents: { Gym: 1 } } })
        expect(dry.warnings).toEqual(['1 event on Gym move to Life.'])
        await run({ remove: ['Gym'] })
        expect(await Calendar.exists({ _id: gym })).toBeNull()
        expect(String((await Event.findById(weekly).lean())!.calendar)).toBe(life)
    })

    it('can swap two names in one go', async () => {
        const r = await run({ update: [{ calendar: 'Life', name: 'Gym' }, { calendar: 'Gym', name: 'Life' }] })
        expect(r.ok).toBe(true)
        expect((await Calendar.findById(life).lean())!.name).toBe('Gym')
    })
})
