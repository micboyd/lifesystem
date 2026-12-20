import express, { Router, type Request, type Response } from 'express'
import cors from 'cors'
import bcrypt from 'bcryptjs'
import User from '../models/User'
import { TOKEN_SCOPES } from '../lib/accessTokens'
import { RateLimiter } from '../lib/rateLimit'
import { CONSENT_TTL_MS, extraRedirectUris, signRequest, verifyRequest, withQuery } from './core'
import { consentPage, errorPage } from './consentPage'
import { mcpUrlFor, oauthSecret, publicBaseUrl } from './config'
import { mongoOAuthStore, type OAuthStore } from './store'
import { OAuthError, checkAuthorizeRequest, exchangeCode, issueCode, refreshGrant, registerClient, revokeToken } from './service'

/**
 * The OAuth 2.1 authorization server Claude's connector talks to, mounted at
 * the root of the API host:
 *
 *   GET  /.well-known/oauth-protected-resource[/mcp]   RFC 9728
 *   GET  /.well-known/oauth-authorization-server       RFC 8414
 *   POST /register                                     RFC 7591
 *   GET  /authorize, POST /authorize                   consent + sign-in
 *   POST /token                                        code (PKCE S256) and refresh
 *   POST /revoke                                       RFC 7009
 */

export const registerLimiter = new RateLimiter(20, 60 * 60_000)
export const loginFailureLimiter = new RateLimiter(5, 15 * 60_000)
export const tokenEndpointLimiter = new RateLimiter(60, 60_000)

const form = express.urlencoded({ extended: false, limit: '20kb' })
// Browser-based clients (the MCP Inspector) call these directly; no cookies are involved.
const open = cors({ origin: '*', methods: ['GET', 'POST', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization', 'MCP-Protocol-Version'] })

function oauthFail(res: Response, err: unknown) {
    if (err instanceof OAuthError) {
        res.status(err.status).set('Cache-Control', 'no-store').json({ error: err.error, error_description: err.description })
        return
    }
    throw err
}

function tooMany(res: Response, retryAfterSec: number) {
    res.set('Retry-After', String(retryAfterSec)).status(429).json({ error: 'slow_down', error_description: 'Too many requests. Try again shortly.' })
}

/** Body params, plus a client_id from HTTP Basic if that's how the client sent it. */
function params(req: Request): Record<string, unknown> {
    const body = { ...((req.body as Record<string, unknown>) ?? {}) }
    const basic = req.headers.authorization?.match(/^Basic (.+)$/)
    if (basic && body.client_id === undefined) {
        const id = Buffer.from(basic[1], 'base64').toString('utf8').split(':')[0]
        if (id) body.client_id = decodeURIComponent(id)
    }
    return body
}

function htmlHeaders(res: Response, redirectUri?: string) {
    // Chrome applies form-action to the redirect after the POST, so the client's origin must be allowed.
    const formAction = ["'self'", redirectUri ? new URL(redirectUri).origin : ''].filter(Boolean).join(' ')
    res.set({
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; form-action ${formAction}; frame-ancestors 'none'; base-uri 'none'`,
    })
}

export function oauthRouter(store: OAuthStore = mongoOAuthStore): Router {
    const router = Router()
    router.use(['/.well-known', '/register', '/token', '/revoke'], open)

    const protectedResource = (req: Request, res: Response) => {
        const base = publicBaseUrl(req)
        res.json({
            resource: mcpUrlFor(base),
            authorization_servers: [base],
            scopes_supported: TOKEN_SCOPES,
            bearer_methods_supported: ['header'],
            resource_name: 'AdminLife',
        })
    }
    router.get('/.well-known/oauth-protected-resource', protectedResource)
    router.get('/.well-known/oauth-protected-resource/mcp', protectedResource)

    router.get('/.well-known/oauth-authorization-server', (req, res) => {
        const base = publicBaseUrl(req)
        res.json({
            issuer: base,
            authorization_endpoint: `${base}/authorize`,
            token_endpoint: `${base}/token`,
            registration_endpoint: `${base}/register`,
            revocation_endpoint: `${base}/revoke`,
            response_types_supported: ['code'],
            grant_types_supported: ['authorization_code', 'refresh_token'],
            code_challenge_methods_supported: ['S256'],
            token_endpoint_auth_methods_supported: ['none'],
            revocation_endpoint_auth_methods_supported: ['none'],
            scopes_supported: TOKEN_SCOPES,
            authorization_response_iss_parameter_supported: true,
        })
    })

    // OAuth needs OAUTH_SECRET; without it the endpoints say so rather than half-work.
    router.use(['/register', '/authorize', '/token'], (_req, res, next) => {
        if (oauthSecret()) return next()
        res.status(503).json({ error: 'temporarily_unavailable', error_description: 'OAuth is not configured on this server (OAUTH_SECRET).' })
    })

    router.post('/register', form, async (req, res) => {
        const limit = registerLimiter.take(req.ip ?? 'unknown')
        if (!limit.ok) return tooMany(res, limit.retryAfterSec)
        try {
            res.status(201).set('Cache-Control', 'no-store').json(await registerClient(store, req.body, req.ip ?? null, extraRedirectUris()))
        } catch (err) {
            oauthFail(res, err)
        }
    })

    router.get('/authorize', async (req, res) => {
        const base = publicBaseUrl(req)
        const check = await checkAuthorizeRequest(store, req.query as Record<string, unknown>, { mcpUrl: mcpUrlFor(base), issuer: base })
        if (!check.ok) {
            if ('redirect' in check) return res.redirect(302, check.redirect)
            htmlHeaders(res)
            return res.status(400).send(errorPage(check.page))
        }
        const signedRequest = signRequest({ ...check.request, exp: Date.now() + CONSENT_TTL_MS }, oauthSecret()!)
        htmlHeaders(res, check.request.redirectUri)
        res.send(consentPage({ signedRequest, ...check.request }))
    })

    router.post('/authorize', form, async (req, res) => {
        const base = publicBaseUrl(req)
        const body = (req.body ?? {}) as Record<string, unknown>
        const request = verifyRequest(body.request, oauthSecret()!, Date.now())
        if (!request) {
            htmlHeaders(res)
            return res.status(400).send(errorPage('This sign-in form has expired. Go back to Claude and connect again.'))
        }
        if (body.action === 'deny') {
            return res.redirect(302, withQuery(request.redirectUri, { error: 'access_denied', error_description: 'The user said no.', state: request.state, iss: base }))
        }

        const ip = req.ip ?? 'unknown'
        const email = typeof body.email === 'string' ? body.email.trim() : ''
        const again = (status: number, error: string) => {
            htmlHeaders(res, request.redirectUri)
            res.status(status).send(consentPage({ signedRequest: String(body.request), ...request, email, error }))
        }
        const failures = loginFailureLimiter.check(ip)
        if (!failures.ok) return again(429, 'Too many wrong passwords. Wait a few minutes and try again.')

        const user = email ? await User.findOne({ email }) : null
        const password = typeof body.password === 'string' ? body.password : ''
        if (!user || !(await bcrypt.compare(password, user.password))) {
            loginFailureLimiter.take(ip)
            return again(401, 'That email and password don’t match.')
        }

        const scopes = request.scopes.includes('write') && body.allow_write !== 'on' ? (['read'] as const) : request.scopes
        const redirect = await issueCode(store, request, String(user._id), [...scopes], base, new Date())
        res.redirect(302, redirect)
    })

    router.post('/token', form, async (req, res) => {
        const limit = tokenEndpointLimiter.take(req.ip ?? 'unknown')
        if (!limit.ok) return tooMany(res, limit.retryAfterSec)
        const p = params(req)
        try {
            const now = new Date()
            const tokens =
                p.grant_type === 'authorization_code'
                    ? await exchangeCode(store, p, now)
                    : p.grant_type === 'refresh_token'
                      ? await refreshGrant(store, p, now)
                      : (() => {
                            throw new OAuthError('unsupported_grant_type', 'grant_type must be authorization_code or refresh_token.')
                        })()
            res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache' }).json(tokens)
        } catch (err) {
            oauthFail(res, err)
        }
    })

    router.post('/revoke', form, async (req, res) => {
        const limit = tokenEndpointLimiter.take(req.ip ?? 'unknown')
        if (!limit.ok) return tooMany(res, limit.retryAfterSec)
        await revokeToken(store, params(req), new Date())
        res.status(200).end()
    })

    return router
}
