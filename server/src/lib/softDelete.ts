import type { ClientSession, Model, Query, Schema } from 'mongoose'

/**
 * Soft deletes (docs/mcp-plan.md §3.6a), as a Mongoose plugin.
 *
 * A model with the plugin never loses documents to a delete. `deleteOne`,
 * `deleteMany` and `findOneAndDelete` stamp `deletedAt` instead, and every
 * read and update leaves stamped documents out — so to every existing caller
 * (lists, totals, the sheet, clear-all) a deleted document is gone exactly as
 * before, and it can still be put back.
 *
 * Upserts are the one exception. A unique key (FinanceEntry's
 * user + row + month) still holds a soft-deleted document, so an upsert on
 * that key revives it with the new values instead of colliding with it.
 *
 * Pass `{ withDeleted: true }` as a query option to see deleted documents.
 */

export interface SoftDeleteBy {
    source: string
    tokenId?: string | null
    auditId?: string | null
}

export interface SoftDeleteFields {
    deletedAt: Date | null
    deletedBy: SoftDeleteBy | null
}

/** What a soft delete reports, shaped like Mongo's delete result so callers needn't change. */
export interface SoftDeleteResult {
    acknowledged: boolean
    deletedCount: number
}

/** Run the write in a transaction. */
export interface SoftDeleteOptions {
    session?: ClientSession
}

export interface SoftDeleteStatics {
    softDeleteOne(filter: Record<string, unknown>, by?: SoftDeleteBy, opts?: SoftDeleteOptions): Promise<SoftDeleteResult>
    softDeleteMany(filter: Record<string, unknown>, by?: SoftDeleteBy, opts?: SoftDeleteOptions): Promise<SoftDeleteResult>
    restoreDeleted(filter: Record<string, unknown>, opts?: SoftDeleteOptions): Promise<number>
}

const READ_AND_UPDATE = [
    'find',
    'findOne',
    'findOneAndUpdate',
    'findOneAndReplace',
    'countDocuments',
    'distinct',
    'updateOne',
    'updateMany',
    'replaceOne',
] as const

/** Applied to a query: leave deleted documents out, or revive one on upsert. Exported for tests. */
export function scopeQuery(q: Query<unknown, unknown>) {
    const opts = q.getOptions() as { withDeleted?: boolean; upsert?: boolean }
    if (opts.withDeleted) return
    const filter = q.getFilter()
    if (Object.prototype.hasOwnProperty.call(filter, 'deletedAt')) return
    if (opts.upsert) {
        const update = (q.getUpdate() ?? {}) as Record<string, unknown>
        const set = { ...((update.$set as Record<string, unknown>) ?? {}), deletedAt: null, deletedBy: null }
        q.setUpdate({ ...update, $set: set })
        return
    }
    q.where({ deletedAt: null })
}

export function softDeletePlugin(schema: Schema) {
    schema.add({
        deletedAt: { type: Date, default: null },
        deletedBy: {
            type: new (schema.constructor as typeof Schema)(
                { source: String, tokenId: String, auditId: String },
                { _id: false }
            ),
            default: null,
        },
    })

    for (const op of READ_AND_UPDATE) {
        schema.pre(op, function (this: Query<unknown, unknown>) {
            scopeQuery(this)
        })
    }
    schema.pre('aggregate', function () {
        const first = this.pipeline()[0] as unknown as Record<string, unknown> | undefined
        if ((this.options as { withDeleted?: boolean }).withDeleted) return
        if (first && '$match' in first && 'deletedAt' in (first.$match as object)) return
        this.pipeline().unshift({ $match: { deletedAt: null } })
    })

    const stamp = (by?: SoftDeleteBy) => ({
        $set: { deletedAt: new Date(), deletedBy: by ? { source: by.source, tokenId: by.tokenId ?? null, auditId: by.auditId ?? null } : { source: 'web' } },
    })

    const withSession = (opts?: SoftDeleteOptions) => (opts?.session ? { session: opts.session } : {})
    schema.statics.softDeleteOne = async function (this: Model<unknown>, filter: Record<string, unknown>, by?: SoftDeleteBy, opts?: SoftDeleteOptions) {
        const r = await this.updateOne(filter, stamp(by), withSession(opts))
        return { acknowledged: r.acknowledged, deletedCount: r.modifiedCount }
    }
    schema.statics.softDeleteMany = async function (this: Model<unknown>, filter: Record<string, unknown>, by?: SoftDeleteBy, opts?: SoftDeleteOptions) {
        const r = await this.updateMany(filter, stamp(by), withSession(opts))
        return { acknowledged: r.acknowledged, deletedCount: r.modifiedCount }
    }
    /** Clear `deletedAt` on matching deleted documents. Returns how many came back. */
    schema.statics.restoreDeleted = async function (this: Model<unknown>, filter: Record<string, unknown>, opts?: SoftDeleteOptions) {
        const r = await this.updateMany(
            { ...filter, deletedAt: { $ne: null } },
            { $set: { deletedAt: null, deletedBy: null } },
            { withDeleted: true, ...withSession(opts) } as never
        )
        return r.modifiedCount
    }

    // Existing callers keep calling delete; it is soft for them too.
    schema.statics.deleteOne = function (this: Model<unknown>, filter: Record<string, unknown> = {}) {
        return (this as unknown as SoftDeleteStatics).softDeleteOne(filter)
    }
    schema.statics.deleteMany = function (this: Model<unknown>, filter: Record<string, unknown> = {}) {
        return (this as unknown as SoftDeleteStatics).softDeleteMany(filter)
    }
    schema.statics.findOneAndDelete = function (this: Model<unknown>, filter: Record<string, unknown> = {}) {
        return this.findOneAndUpdate(filter, stamp(), { new: false })
    }
}
