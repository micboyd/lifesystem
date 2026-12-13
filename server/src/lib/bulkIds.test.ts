import { describe, expect, it } from 'vitest'
import { Types } from 'mongoose'
import { MAX_BULK_IDS, readBulkIds } from './bulkIds'

describe('readBulkIds', () => {
    const a = new Types.ObjectId().toString()
    const b = new Types.ObjectId().toString()

    it('reads valid ids once each', () => {
        const ids = readBulkIds({ ids: [a, b, a, 'nope', 4] })
        expect(ids?.map(String)).toEqual([a, b])
    })

    it('refuses an empty, missing or oversized list', () => {
        expect(readBulkIds({ ids: [] })).toBeNull()
        expect(readBulkIds({})).toBeNull()
        expect(readBulkIds(null)).toBeNull()
        expect(readBulkIds({ ids: ['x', 'y'] })).toBeNull()
        expect(readBulkIds({ ids: Array(MAX_BULK_IDS + 1).fill(a) })).toBeNull()
    })
})
