import { Request, Response, NextFunction } from 'express'
import jwt from 'jsonwebtoken'
import AccessToken from '../models/AccessToken'
import {
    hashToken,
    isAccessToken,
    isBlockedForTokens,
    requiredScope,
    shouldTouchLastUsed,
    tokenUnusable,
    type TokenScope,
} from '../lib/accessTokens'
import { isOAuthAccessToken } from '../oauth/tokens'
import {
    tokenFailureLimiter,
    tokenReadLimiter,
    tokenWriteLimiter,
    type RateLimitResult,
} from '../lib/rateLimit'

/**
 * How a request proved who it is: a browser session (the login JWT), a
 * personal access token, or an OAuth access token issued to an MCP connector
 * (Claude). Everything downstream — scope checks, rate limits, the audit
 * log — works off `req.auth`, so each kind is handled the same way there.
 */
export type AuthInfo =
    | { kind: 'session' }
    | { kind: 'pat'; tokenId: string; scopes: TokenScope[] }
    | { kind: 'oauth'; tokenId: string; clientId: string; scopes: TokenScope[] }

export interface AuthRequest extends Request {
    userId?: string
    auth?: AuthInfo
    /** Set once this request's write has been written to the audit log. */
    auditId?: string
}

/** Whether `auth` carries `scope`. A browser session can do anything its user can. */
export function hasScope(auth: AuthInfo | undefined, scope: TokenScope): boolean {
    if (!auth) return false
    if (auth.kind === 'session') return true
    return auth.scopes.includes(scope)
}

/** Route guard: the caller's credential must carry `scope`. */
export function requireScope(scope: TokenScope) {
    return (req: AuthRequest, res: Response, next: NextFunction) => {
        if (hasScope(req.auth, scope)) {
            next()
            return
        }
        res.status(403).json({ message: `This token doesn’t have the "${scope}" scope.` })
    }
}

function tooMany(res: Response, limit: RateLimitResult, message: string) {
    res.setHeader('Retry-After', String(limit.retryAfterSec))
    res.status(429).json({ message })
}

/**
 * A request carrying a personal access token. Checked in order: guessing
 * (failed lookups per IP), the token itself, the routes no token may reach,
 * the token's scopes, then its rate limit.
 */
async function tokenAuth(req: AuthRequest, res: Response, next: NextFunction, credential: string) {
    const ip = req.ip ?? 'unknown'
    const failures = tokenFailureLimiter.check(ip)
    if (!failures.ok) {
        tooMany(res, failures, 'Too many invalid tokens. Try again later.')
        return
    }

    const now = new Date()
    const token = await AccessToken.findOne({ hash: hashToken(credential) })
    const unusable = token ? tokenUnusable(token, now) : 'unknown'
    if (!token || unusable) {
        tokenFailureLimiter.take(ip)
        res.status(401).json({
            message: unusable === 'expired' ? 'Token expired' : unusable === 'revoked' ? 'Token revoked' : 'Invalid token',
        })
        return
    }

    const path = `${req.baseUrl}${req.path}`
    if (isBlockedForTokens(path)) {
        res.status(403).json({ message: 'Access tokens can’t be used for account or token settings. Sign in instead.' })
        return
    }

    const scope = requiredScope(req.method)
    if (!token.scopes.includes(scope)) {
        res.status(403).json({ message: `This token doesn’t have the "${scope}" scope.` })
        return
    }

    const limiter = scope === 'write' ? tokenWriteLimiter : tokenReadLimiter
    const limit = limiter.take(String(token._id))
    if (!limit.ok) {
        tooMany(res, limit, 'Rate limit reached for this token. Try again shortly.')
        return
    }

    if (shouldTouchLastUsed(token.lastUsedAt, now)) {
        // Not awaited: a slow write here shouldn't slow the request down.
        AccessToken.updateOne({ _id: token._id }, { $set: { lastUsedAt: now, lastUsedIp: ip } }).catch((err) =>
            console.error('AccessToken lastUsedAt update failed:', err)
        )
    }

    req.userId = String(token.user)
    req.auth = { kind: 'pat', tokenId: String(token._id), scopes: token.scopes }
    next()
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
    const credential = req.headers.authorization?.split(' ')[1]
    if (!credential) {
        res.status(401).json({ message: 'No token provided' })
        return
    }
    if (isAccessToken(credential)) {
        await tokenAuth(req, res, next, credential)
        return
    }
    if (isOAuthAccessToken(credential)) {
        // OAuth tokens are issued for the MCP endpoint (their audience) only.
        res.status(401).json({ message: 'OAuth access tokens only work on /mcp.' })
        return
    }
    try {
        const decoded = jwt.verify(credential, process.env.JWT_SECRET!) as { userId: string }
        req.userId = decoded.userId
        req.auth = { kind: 'session' }
        next()
    } catch {
        res.status(401).json({ message: 'Invalid token' })
    }
}
