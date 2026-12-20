import type { NextFunction, Response } from 'express'
import { isAccessToken } from '../lib/accessTokens'
import { lookupPat, touchPat, type AuthRequest } from '../middleware/auth'
import { tokenFailureLimiter } from '../lib/rateLimit'
import { isOAuthAccessToken } from '../oauth/tokens'
import { verifyAccessToken } from '../oauth/service'
import { mongoOAuthStore, type OAuthStore } from '../oauth/store'
import { mcpUrlFor, publicBaseUrl } from '../oauth/config'

/**
 * Who is calling /mcp. An OAuth access token (Claude's connector) or a
 * personal access token (Claude Code / Desktop with a header). Browser
 * session JWTs aren't accepted here.
 *
 * Without a usable token the answer is 401 with a WWW-Authenticate header
 * pointing at the protected-resource metadata (RFC 9728), which is how
 * Claude discovers where to sign in.
 */
export function mcpAuth(store: OAuthStore = mongoOAuthStore) {
    return async (req: AuthRequest, res: Response, next: NextFunction) => {
        const base = publicBaseUrl(req)
        const metadata = `${base}/.well-known/oauth-protected-resource/mcp`
        const deny = (status: number, message: string, error?: string) => {
            const params = [`resource_metadata="${metadata}"`]
            if (error) params.push(`error="${error}"`, `error_description="${message.replace(/"/g, "'")}"`)
            res.set('WWW-Authenticate', `Bearer ${params.join(', ')}`)
            res.status(status).json({ jsonrpc: '2.0', error: { code: -32001, message }, id: null })
        }

        const header = req.headers.authorization ?? ''
        const credential = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
        if (!credential) return deny(401, 'Sign in to AdminLife to use this connector.')

        const ip = req.ip ?? 'unknown'
        const now = new Date()
        if (isAccessToken(credential)) {
            const found = await lookupPat(credential, ip, now)
            if (!found.ok) {
                if (found.retryAfterSec) res.set('Retry-After', String(found.retryAfterSec))
                return deny(found.status, found.message, found.status === 401 ? 'invalid_token' : undefined)
            }
            touchPat(found.token, now, ip)
            req.userId = String(found.token.user)
            req.auth = { kind: 'pat', tokenId: String(found.token._id), scopes: found.token.scopes }
            return next()
        }

        if (isOAuthAccessToken(credential)) {
            const failures = tokenFailureLimiter.check(ip)
            if (!failures.ok) {
                res.set('Retry-After', String(failures.retryAfterSec))
                return deny(429, 'Too many invalid tokens. Try again later.')
            }
            const found = await verifyAccessToken(store, credential, mcpUrlFor(base), now)
            if (!found) {
                tokenFailureLimiter.take(ip)
                return deny(401, 'The access token is invalid or has expired.', 'invalid_token')
            }
            req.userId = found.userId
            req.auth = { kind: 'oauth', tokenId: found.grant.family, clientId: found.grant.clientId, scopes: found.grant.scopes }
            return next()
        }

        tokenFailureLimiter.take(ip)
        return deny(401, 'Use an AdminLife OAuth or personal access token.', 'invalid_token')
    }
}
