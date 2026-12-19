import { Schema, model, Document, Types } from 'mongoose'
import { TOKEN_SCOPES, type TokenScope } from '../lib/accessTokens'

/**
 * A personal access token: how something other than the browser (the MCP
 * server, a script) calls the API as its owner. Only a SHA-256 hash of the
 * token is stored; the token itself is shown once, when it is made.
 *
 * Revoking sets `revokedAt` rather than deleting, so the audit log's
 * `tokenId` always points at something that says what the token was.
 */
export interface IAccessToken extends Document {
    user: Types.ObjectId
    name: string
    /** The token's first characters, enough to tell tokens apart in a list. */
    prefix: string
    hash: string
    scopes: TokenScope[]
    lastUsedAt: Date | null
    lastUsedIp: string | null
    expiresAt: Date | null
    revokedAt: Date | null
    createdAt: Date
    updatedAt: Date
}

const accessTokenSchema = new Schema<IAccessToken>(
    {
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        name: { type: String, required: true, trim: true, maxlength: 60 },
        prefix: { type: String, required: true },
        hash: { type: String, required: true, unique: true },
        scopes: { type: [String], enum: TOKEN_SCOPES, required: true },
        lastUsedAt: { type: Date, default: null },
        lastUsedIp: { type: String, default: null },
        expiresAt: { type: Date, default: null },
        revokedAt: { type: Date, default: null },
    },
    { timestamps: true }
)

export default model<IAccessToken>('AccessToken', accessTokenSchema)
