import { describe, expect, it } from 'vitest'
import { Types } from 'mongoose'
import { MAX_RESTORE_DOCS, parseRestoreItems, prepareDoc } from './restore'

describe('parseRestoreItems', () => {
    const id = new Types.ObjectId().toString()

    it('reads whole-document and unskip items', () => {
        const items = parseRestoreItems([
            { kind: 'todo', docs: [{ _id: id, title: 'Milk' }] },
            { kind: 'event', unskip: { id, date: '2026-12-18' } },
        ])
        expect(items).toEqual([
            { kind: 'todo', docs: [{ _id: id, title: 'Milk' }] },
            { kind: 'event', unskip: { id, date: '2026-12-18' } },
        ])
    })

    it('refuses anything malformed rather than restoring half of it', () => {
        expect(parseRestoreItems([])).toBeNull()
        expect(parseRestoreItems(null)).toBeNull()
        expect(parseRestoreItems([{ kind: 'user', docs: [{ _id: id }] }])).toBeNull()
        expect(parseRestoreItems([{ kind: 'todo', docs: [{ title: 'no id' }] }])).toBeNull()
        expect(parseRestoreItems([{ kind: 'todo', docs: [{ _id: 'nope' }] }])).toBeNull()
        expect(parseRestoreItems([{ kind: 'todo', unskip: { id, date: '2026-12-18' } }])).toBeNull()
        expect(parseRestoreItems([{ kind: 'timebox', unskip: { id, date: '18/12' } }])).toBeNull()
        expect(
            parseRestoreItems([
                { kind: 'totalValue', docs: Array(MAX_RESTORE_DOCS + 1).fill({ _id: id }) },
            ])
        ).toBeNull()
    })
})

describe('prepareDoc', () => {
    it('forces the owner and drops the version key', () => {
        const doc = prepareDoc('todo', { _id: 'a', user: 'someone-else', __v: 3, order: 2 }, 'me')
        expect(doc).toEqual({ _id: 'a', user: 'me', order: 2 })
    })

    it('clears a planned session’s Garmin placement, which the delete took off the watch', () => {
        const doc = prepareDoc('fitnessPlanEntry', { _id: 'a', garmin: { scheduleId: 'x' } }, 'me')
        expect(doc.garmin).toBeNull()
    })
})
