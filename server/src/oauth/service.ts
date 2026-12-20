import { randomBytes } from 'crypto'
import { Types } from 'mongoose'
import { hashToken, type TokenScope } from '../lib/accessTokens'
import {
    isAllowedRedirectUri,
    isValidChallenge,
    narrowScopes,
    parseScope,
    resourceMatches,
    verifyPkce,
    withQuery,
    type AuthorizeRequest,
} from './core'
import type { GrantRecord, OAuthStore } from './store'
import {
    ACCESS_TOKEN_PREFIX,
    ACCESS_TOKEN_TTL_SEC,
    AUTH_CODE_PREFIX,
    AUTH_CODE_TTL_SEC,
    REFRESH_TOKEN_PREFIX,
    REFRESH_TOKEN_TTL_SEC,
    newSecret,
} from './tokens'

/**
 * The OAuth 2.1 flows for the Claude connector: registration (RFC 7591),
 * the authorization request, the code exchange with PKCE (S256 only),
 * refresh with rotation and replay detection, revocation, and checking an
 * access token on /mcp.
 */

/** An error answered as RFC 6749 `{ error, error_description }`. */
export class OAuthError extends Error {
    constructor(
        readonly error: string,
        readonly description: string,
        readonly status = 400
    ) {
        super(description)
        this.name = 'OAuthError'
    }
}

const GRANT_TYPES = ['authorization_code', 'refresh_token']

// ── Registration ─────────────────────────────────────────────────────────────

export async function registerClient(store: OAuthStore, body: unknown, ip: string | null, extraRedirects: string[] = []) {
    const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
    const uris = b.redirect_uris
    if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10)
        throw new OAuthError('invalid_redirect_uri', 'redirect_uris must list 1–10 URIs.')
    for (const uri of uris) {
        if (!isAllowedRedirectUri(uri, extraRedirects))
            throw new OAuthError('invalid_redirect_uri', `This server doesn't accept the redirect URI ${String(uri).slice(0, 200)}.`)
    }
    if (b.token_endpoint_auth_method !== undefined && b.token_endpoint_auth_method !== 'none')
        throw new OAuthError('invalid_client_metadata', 'Only public clients (token_endpoint_auth_method "none") are supported; use PKCE.')
    if (b.grant_types !== undefined && (!Array.isArray(b.grant_types) || !b.grant_types.every((g) => GRANT_TYPES.includes(g))))
        throw new OAuthError('invalid_client_metadata', 'grant_types may only be authorization_code and refresh_token.')
    if (b.response_types !== undefined && (!Array.isArray(b.response_types) || !b.response_types.every((r) => r === 'code')))
        throw new OAuthError('invalid_client_metadata', 'response_types may only be "code".')

    const clientName = typeof b.client_name === 'string' && b.client_name.trim() ? b.client_name.trim().slice(0, 100) : 'MCP client'
    const clientId = `alc_${randomBytes(16).toString('base64url')}`
    const redirectUris = [...new Set(uris as string[])]
    await store.createClient({ clientId, clientName, redirectUris }, ip)
    return {
        client_id: clientId,
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_name: clientName,
        redirect_uris: redirectUris,
        grant_types: GRANT_TYPES,
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
    }
}

// ── The authorization request ────────────────────────────────────────────────

export type AuthorizeCheck =
    | { ok: true; request: Omit<AuthorizeRequest, 'exp'> }
    /** Can't trust the redirect URI: show the error on our own page. */
    | { ok: false; page: string }
    /** The redirect URI is good: send the error back to the client. */
    | { ok: false; redirect: string }

const one = (v: unknown) => (Array.isArray(v) ? undefined : typeof v === 'string' ? v : undefined)

export async function checkAuthorizeRequest(
    store: OAuthStore,
    q: Record<string, unknown>,
    ctx: { mcpUrl: string; issuer: string }
): Promise<AuthorizeCheck> {
    const clientId = one(q.client_id)
    const client = clientId ? await store.findClient(clientId) : null
    if (!client) return { ok: false, page: 'This app isn’t registered with AdminLife. Remove the connector and add it again.' }

    let redirectUri = one(q.redirect_uri)
    if (!redirectUri && client.redirectUris.length === 1) redirectUri = client.redirectUris[0]
    if (!redirectUri || !client.redirectUris.includes(redirectUri))
        return { ok: false, page: 'The redirect address doesn’t match the one this app registered.' }

    const state = one(q.state) ?? null
    const fail = (error: string, description: string) => ({
        ok: false as const,
        redirect: withQuery(redirectUri!, { error, error_description: description, state, iss: ctx.issuer }),
    })
    if (one(q.response_type) !== 'code') return fail('unsupported_response_type', 'Only response_type=code is supported.')
    const challenge = one(q.code_challenge)
    if (!isValidChallenge(challenge)) return fail('invalid_request', 'A PKCE code_challenge (S256) is required.')
    if (one(q.code_challenge_method) !== 'S256') return fail('invalid_request', 'code_challenge_method must be S256.')
    const scopes = parseScope(q.scope)
    if (!scopes) return fail('invalid_scope', 'Scopes are "read" and "write".')
    if (!resourceMatches(q.resource, ctx.mcpUrl)) return fail('invalid_target', `The only resource here is ${ctx.mcpUrl}.`)

    return {
        ok: true,
        request: { clientId: client.clientId, clientName: client.clientName, redirectUri, codeChallenge: challenge, scopes, resource: ctx.mcpUrl, state },
    }
}

/** After the user signs in and allows: a one-time code, and where to send it. */
export async function issueCode(
    store: OAuthStore,
    req: AuthorizeRequest,
    userId: string,
    scopes: TokenScope[],
    issuer: string,
    now: Date
): Promise<string> {
    const code = newSecret(AUTH_CODE_PREFIX)
    await store.createCode({
        hash: code.hash,
        clientId: req.clientId,
        userId,
        redirectUri: req.redirectUri,
        codeChallenge: req.codeChallenge,
        scopes,
        resource: req.resource,
        expiresAt: new Date(now.getTime() + AUTH_CODE_TTL_SEC * 1000),
        usedAt: null,
        family: null,
    })
    return withQuery(req.redirectUri, { code: code.value, state: req.state, iss: issuer })
}

// ── Tokens ───────────────────────────────────────────────────────────────────

export interface TokenResponse {
    access_token: string
    token_type: 'Bearer'
    expires_in: number
    refresh_token: string
    scope: string
}

async function issueGrant(
    store: OAuthStore,
    g: { family: string; userId: string; clientId: string; scopes: TokenScope[]; resource: string },
    now: Date
): Promise<TokenResponse> {
    const access = newSecret(ACCESS_TOKEN_PREFIX)
    const refresh = newSecret(REFRESH_TOKEN_PREFIX)
    await store.createGrant({
        ...g,
        accessHash: access.hash,
        accessExpiresAt: new Date(now.getTime() + ACCESS_TOKEN_TTL_SEC * 1000),
        refreshHash: refresh.hash,
        refreshExpiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_SEC * 1000),
        rotatedAt: null,
        revokedAt: null,
        lastUsedAt: null,
    })
    return {
        access_token: access.value,
        token_type: 'Bearer',
        expires_in: ACCESS_TOKEN_TTL_SEC,
        refresh_token: refresh.value,
        scope: g.scopes.join(' '),
    }
}

async function requireClient(store: OAuthStore, clientId: unknown) {
    const client = typeof clientId === 'string' ? await store.findClient(clientId) : null
    if (!client) throw new OAuthError('invalid_client', 'Unknown client_id.', 401)
    return client
}

/** grant_type=authorization_code */
export async function exchangeCode(store: OAuthStore, p: Record<string, unknown>, now: Date): Promise<TokenResponse> {
    const client = await requireClient(store, p.client_id)
    if (typeof p.code !== 'string' || !p.code) throw new OAuthError('invalid_request', 'code is required.')
    const hash = hashToken(p.code)
    const code = await store.findCode(hash)
    if (!code || code.clientId !== client.clientId) throw new OAuthError('invalid_grant', 'The code is not valid.')

    // A code works once. Seen again, someone may have copied it: revoke what it gave out.
    if (!(await store.useCode(hash, now))) {
        if (code.family) await store.revokeFamily(code.family, now)
        throw new OAuthError('invalid_grant', 'The code has already been used.')
    }
    // From here on the code is spent, whether or not the rest checks out.
    if (code.expiresAt.getTime() <= now.getTime()) throw new OAuthError('invalid_grant', 'The code has expired.')
    if (p.redirect_uri !== code.redirectUri) throw new OAuthError('invalid_grant', 'redirect_uri does not match the authorization request.')
    if (!verifyPkce(p.code_verifier, code.codeChallenge)) throw new OAuthError('invalid_grant', 'PKCE verification failed.')
    if (!resourceMatches(p.resource, code.resource)) throw new OAuthError('invalid_target', 'resource does not match the authorization request.')

    const family = new Types.ObjectId().toHexString()
    await store.setCodeFamily(hash, family)
    return issueGrant(store, { family, userId: code.userId, clientId: client.clientId, scopes: code.scopes, resource: code.resource }, now)
}

/** grant_type=refresh_token. The old pair stops working; the new one keeps its family. */
export async function refreshGrant(store: OAuthStore, p: Record<string, unknown>, now: Date): Promise<TokenResponse> {
    const client = await requireClient(store, p.client_id)
    if (typeof p.refresh_token !== 'string' || !p.refresh_token) throw new OAuthError('invalid_request', 'refresh_token is required.')
    const grant = await store.findGrantByRefresh(hashToken(p.refresh_token))
    if (!grant || grant.clientId !== client.clientId) throw new OAuthError('invalid_grant', 'The refresh token is not valid.')
    if (grant.revokedAt) throw new OAuthError('invalid_grant', 'The refresh token has been revoked.')
    if (grant.refreshExpiresAt.getTime() <= now.getTime()) throw new OAuthError('invalid_grant', 'The refresh token has expired.')
    if (!(await store.rotateGrant(grant.id, now))) {
        // A rotated refresh token came back: it leaked. End the whole connection.
        await store.revokeFamily(grant.family, now)
        throw new OAuthError('invalid_grant', 'The refresh token has already been used.')
    }
    const scopes = narrowScopes(grant.scopes, p.scope)
    if (!scopes) throw new OAuthError('invalid_scope', 'A refresh can only keep or narrow the scopes.')
    return issueGrant(store, { family: grant.family, userId: grant.userId, clientId: grant.clientId, scopes, resource: grant.resource }, now)
}

/** RFC 7009: revoke the connection a token belongs to. Unknown tokens are not an error. */
export async function revokeToken(store: OAuthStore, p: Record<string, unknown>, now: Date): Promise<void> {
    const token = typeof p.token === 'string' ? p.token : ''
    const hash = hashToken(token)
    const grant = token.startsWith(REFRESH_TOKEN_PREFIX)
        ? await store.findGrantByRefresh(hash)
        : token.startsWith(ACCESS_TOKEN_PREFIX)
          ? await store.findGrantByAccess(hash)
          : null
    if (grant && (typeof p.client_id !== 'string' || p.client_id === grant.clientId)) await store.revokeFamily(grant.family, now)
}

/** lastUsedAt is written at most this often per grant. */
const TOUCH_EVERY_MS = 60_000

/** Check an access token presented to /mcp. Null when it can't be used. */
export async function verifyAccessToken(
    store: OAuthStore,
    token: string,
    mcpUrl: string,
    now: Date
): Promise<{ userId: string; grant: GrantRecord } | null> {
    const grant = await store.findGrantByAccess(hashToken(token))
    if (!grant || grant.revokedAt) return null
    if (grant.accessExpiresAt.getTime() <= now.getTime()) return null
    if (!resourceMatches(grant.resource, mcpUrl)) return null
    if (!grant.lastUsedAt || now.getTime() - grant.lastUsedAt.getTime() >= TOUCH_EVERY_MS) {
        store.touchGrant(grant.id, now).catch((err) => console.error('OAuth lastUsedAt update failed:', err))
    }
    return { userId: grant.userId, grant }
}
