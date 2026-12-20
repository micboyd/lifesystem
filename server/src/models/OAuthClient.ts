import { Schema, model, Document } from 'mongoose'

/**
 * An OAuth client that registered itself (dynamic client registration,
 * RFC 7591) — in practice Claude's connector, the MCP Inspector or Claude
 * Code. Public clients only: there is no client secret; PKCE protects the
 * code exchange instead.
 */
export interface IOAuthClient extends Document {
    clientId: string
    clientName: string
    redirectUris: string[]
    createdIp: string | null
    createdAt: Date
    updatedAt: Date
}

const oauthClientSchema = new Schema<IOAuthClient>(
    {
        clientId: { type: String, required: true, unique: true },
        clientName: { type: String, required: true, maxlength: 100 },
        redirectUris: { type: [String], required: true },
        createdIp: { type: String, default: null },
    },
    { timestamps: true }
)

export default model<IOAuthClient>('OAuthClient', oauthClientSchema)
