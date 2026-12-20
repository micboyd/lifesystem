import { Schema, model, Document, Types } from 'mongoose'
import { TOKEN_SCOPES, type TokenScope } from '../lib/accessTokens'

/**
 * One issued access + refresh token pair for an OAuth client. Refreshing
 * makes a new pair in the same `family` and marks this one rotated; the
 * family id is what the audit log and rate limits call the token, so it
 * stays the same across refreshes. Only hashes are stored.
 *
 * Revoking (from Profile, or a replayed refresh token) sets `revokedAt` on
 * the whole family. Nothing is deleted, so audit entries always resolve.
 */
export interface IOAuthGrant extends Document {
    family: Types.ObjectId
    user: Types.ObjectId
    clientId: string
    scopes: TokenScope[]
    resource: string
    accessHash: string
    accessExpiresAt: Date
    refreshHash: string
    refreshExpiresAt: Date
    rotatedAt: Date | null
    revokedAt: Date | null
    lastUsedAt: Date | null
    createdAt: Date
}

const oauthGrantSchema = new Schema<IOAuthGrant>(
    {
        family: { type: Schema.Types.ObjectId, required: true, index: true },
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        clientId: { type: String, required: true },
        scopes: { type: [String], enum: TOKEN_SCOPES, required: true },
        resource: { type: String, required: true },
        accessHash: { type: String, required: true, unique: true },
        accessExpiresAt: { type: Date, required: true },
        refreshHash: { type: String, required: true, unique: true },
        refreshExpiresAt: { type: Date, required: true },
        rotatedAt: { type: Date, default: null },
        revokedAt: { type: Date, default: null },
        lastUsedAt: { type: Date, default: null },
    },
    { timestamps: { createdAt: true, updatedAt: false } }
)

export default model<IOAuthGrant>('OAuthGrant', oauthGrantSchema)
