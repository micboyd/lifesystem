import { Schema, model, Document, Types } from 'mongoose'
import { TOKEN_SCOPES, type TokenScope } from '../lib/accessTokens'

/**
 * A one-time authorization code, handed to the client's redirect URI after
 * the user signs in on the consent page. Only its hash is stored. Mongo's
 * TTL monitor removes it a while after it expires.
 */
export interface IOAuthCode extends Document {
    hash: string
    clientId: string
    user: Types.ObjectId
    redirectUri: string
    codeChallenge: string
    scopes: TokenScope[]
    resource: string
    expiresAt: Date
    usedAt: Date | null
    /** The token family issued for this code, so a replayed code can revoke it. */
    family: Types.ObjectId | null
    createdAt: Date
}

const oauthCodeSchema = new Schema<IOAuthCode>(
    {
        hash: { type: String, required: true, unique: true },
        clientId: { type: String, required: true },
        user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        redirectUri: { type: String, required: true },
        codeChallenge: { type: String, required: true },
        scopes: { type: [String], enum: TOKEN_SCOPES, required: true },
        resource: { type: String, required: true },
        expiresAt: { type: Date, required: true },
        usedAt: { type: Date, default: null },
        family: { type: Schema.Types.ObjectId, default: null },
    },
    { timestamps: { createdAt: true, updatedAt: false } }
)

// Gone an hour after expiry (kept that long so a replay can still be spotted).
oauthCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 })

export default model<IOAuthCode>('OAuthCode', oauthCodeSchema)
