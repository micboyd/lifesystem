import { Schema, model, Document, Types } from 'mongoose'

export const AUDIT_SOURCES = ['web', 'mcp', 'pat'] as const
export type AuditSource = (typeof AUDIT_SOURCES)[number]

/**
 * One applied write, recorded after the fact: who made it, through what, and
 * what it changed. Dry runs aren't recorded. Entries are never edited or
 * deleted by the app.
 */
export interface IAuditLog extends Document {
    user: Types.ObjectId
    /** web = the browser; mcp = the MCP server; pat = any other token caller. */
    source: AuditSource
    tokenId: Types.ObjectId | null
    /** The MCP tool, when the MCP server named one. */
    tool: string | null
    /** What was done, e.g. "finance.import" or "token.create". */
    action: string
    method: string
    route: string
    summary: Record<string, unknown>
    /** Field-level changes; dropped (with `truncated`) when too large to keep. */
    changes: unknown[]
    truncated: boolean
    createdAt: Date
}

const auditLogSchema = new Schema<IAuditLog>(
    {
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        source: { type: String, enum: AUDIT_SOURCES, required: true },
        tokenId: { type: Schema.Types.ObjectId, ref: 'AccessToken', default: null },
        tool: { type: String, default: null },
        action: { type: String, required: true },
        method: { type: String, required: true },
        route: { type: String, required: true },
        summary: { type: Schema.Types.Mixed, default: {} },
        changes: { type: [Schema.Types.Mixed], default: [] },
        truncated: { type: Boolean, default: false },
    },
    { timestamps: { createdAt: true, updatedAt: false }, minimize: false }
)

auditLogSchema.index({ user: 1, createdAt: -1 })
auditLogSchema.index({ tokenId: 1, createdAt: -1 })

export default model<IAuditLog>('AuditLog', auditLogSchema)
