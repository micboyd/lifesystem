import { Response } from 'express'
import { Types } from 'mongoose'
import { AuthRequest } from '../middleware/auth'
import AccessToken, { type IAccessToken } from '../models/AccessToken'
import {
    MAX_ACTIVE_TOKENS,
    generateToken,
    readExpiry,
    readScopes,
    readTokenName,
} from '../lib/accessTokens'
import { recordAudit } from '../lib/audit'
import OAuthGrant from '../models/OAuthGrant'
import OAuthClient from '../models/OAuthClient'

/**
 * Personal access tokens: list, create, revoke. Only a signed-in browser
 * session reaches these — the auth middleware turns tokens away from
 * /api/tokens — so a token can never make or revoke tokens.
 */

/** What the list shows of a token. Never the hash. */
function view(t: IAccessToken) {
    return {
        _id: String(t._id),
        name: t.name,
        prefix: t.prefix,
        scopes: t.scopes,
        createdAt: t.createdAt,
        lastUsedAt: t.lastUsedAt,
        expiresAt: t.expiresAt,
    }
}

/** GET /api/tokens — the user's live tokens (not revoked), newest first. */
export async function listTokens(req: AuthRequest, res: Response) {
    const tokens = await AccessToken.find({ user: req.userId, revokedAt: null }).sort({ createdAt: -1 })
    res.json({ message: 'OK', data: tokens.map(view) })
}

/**
 * POST /api/tokens — body `{ name, scopes: ['read'] | ['read','write'], expiresInDays?: 30|90|365|null }`.
 * The response carries the token itself, once; only its hash is kept.
 */
export async function createToken(req: AuthRequest, res: Response) {
    const name = readTokenName(req.body?.name)
    if (!name) {
        res.status(400).json({ message: 'Give the token a name (up to 60 characters).' })
        return
    }
    const scopes = readScopes(req.body?.scopes)
    if (!scopes) {
        res.status(400).json({ message: 'scopes must be ["read"] or ["read", "write"].' })
        return
    }
    const now = new Date()
    const expiry = readExpiry(req.body?.expiresInDays, now)
    if (!expiry) {
        res.status(400).json({ message: 'expiresInDays must be 30, 90, 365 or null.' })
        return
    }
    const active = await AccessToken.countDocuments({ user: req.userId, revokedAt: null })
    if (active >= MAX_ACTIVE_TOKENS) {
        res.status(400).json({ message: `You already have ${MAX_ACTIVE_TOKENS} tokens. Revoke one first.` })
        return
    }

    const { token, hash, prefix } = generateToken()
    const doc = await AccessToken.create({
        user: req.userId,
        name,
        prefix,
        hash,
        scopes,
        expiresAt: expiry.expiresAt,
    })
    await recordAudit(req, 'token.create', { tokenId: String(doc._id), name, scopes, expiresAt: expiry.expiresAt })
    res.status(201).json({ message: 'Token created', data: { ...view(doc), token } })
}

/** DELETE /api/tokens/:id — revoke. The record stays (marked revoked) for the audit trail. */
export async function revokeToken(req: AuthRequest, res: Response) {
    if (!Types.ObjectId.isValid(req.params.id)) {
        res.status(404).json({ message: 'Token not found' })
        return
    }
    const doc = await AccessToken.findOneAndUpdate(
        { _id: req.params.id, user: req.userId, revokedAt: null },
        { $set: { revokedAt: new Date() } },
        { new: true }
    )
    if (!doc) {
        res.status(404).json({ message: 'Token not found' })
        return
    }
    await recordAudit(req, 'token.revoke', { tokenId: String(doc._id), name: doc.name })
    res.json({ message: 'Token revoked', data: { _id: String(doc._id) } })
}

// ── Connected apps (OAuth) ────────────────────────────────────────────────────

/**
 * GET /api/tokens/connections — apps connected through OAuth (Claude's
 * connector), one per connection: the newest live grant of each family.
 */
export async function listConnections(req: AuthRequest, res: Response) {
    const now = new Date()
    const grants = await OAuthGrant.find({ user: req.userId, revokedAt: null, refreshExpiresAt: { $gt: now } })
        .sort({ createdAt: -1 })
        .lean()
    const families = new Map<string, (typeof grants)[number]>()
    const firstSeen = new Map<string, Date>()
    const lastUsed = new Map<string, Date | null>()
    for (const g of grants) {
        const f = String(g.family)
        if (!families.has(f)) families.set(f, g)
        firstSeen.set(f, g.createdAt)
        const used = g.lastUsedAt ?? null
        const prev = lastUsed.get(f) ?? null
        if (used && (!prev || used > prev)) lastUsed.set(f, used)
    }
    const clients = await OAuthClient.find({ clientId: { $in: [...new Set(grants.map((g) => g.clientId))] } }).lean()
    const names = new Map(clients.map((c) => [c.clientId, c.clientName]))
    const data = [...families.entries()]
        .filter(([, g]) => !g.rotatedAt)
        .map(([family, g]) => ({
            _id: family,
            name: names.get(g.clientId) ?? 'MCP client',
            scopes: g.scopes,
            connectedAt: firstSeen.get(family),
            lastUsedAt: lastUsed.get(family) ?? null,
        }))
    res.json({ message: 'OK', data })
}

/** DELETE /api/tokens/connections/:id — disconnect an app (revokes every token of the connection). */
export async function revokeConnection(req: AuthRequest, res: Response) {
    if (!Types.ObjectId.isValid(req.params.id)) {
        res.status(404).json({ message: 'Connection not found' })
        return
    }
    const r = await OAuthGrant.updateMany(
        { family: req.params.id, user: req.userId, revokedAt: null },
        { $set: { revokedAt: new Date() } }
    )
    if (r.modifiedCount === 0) {
        res.status(404).json({ message: 'Connection not found' })
        return
    }
    await recordAudit(req, 'oauth.revoke', { family: req.params.id })
    res.json({ message: 'Disconnected', data: { _id: req.params.id } })
}
