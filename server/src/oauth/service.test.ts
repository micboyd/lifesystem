import { describe, expect, it } from 'vitest'
import { randomBytes } from 'crypto'
import { hashToken } from '../lib/accessTokens'
import { isAllowedRedirectUri, parseScope, s256, signRequest, verifyPkce, verifyRequest } from './core'
import { memoryOAuthStore } from './store'
import {
    OAuthError,
    checkAuthorizeRequest,
    exchangeCode,
    issueCode,
    refreshGrant,
    registerClient,
    revokeToken,
    verifyAccessToken,
} from './service'

const ISSUER = 'https://api.example.test'
const MCP = `${ISSUER}/mcp`
const CLAUDE = 'https://claude.ai/api/mcp/auth_callback'
const verifier = () => randomBytes(32).toString('base64url')

async function setup() {
    const mem = memoryOAuthStore()
    const reg = await registerClient(mem.store, { client_name: 'Claude', redirect_uris: [CLAUDE] }, '1.2.3.4')
    return { ...mem, clientId: reg.client_id }
}

/** Walk the authorize step and return the code and the verifier that goes with it. */
async function authorize(store: ReturnType<typeof memoryOAuthStore>['store'], clientId: string, extra: Record<string, string> = {}) {
    const v = verifier()
    const check = await checkAuthorizeRequest(
        store,
        { client_id: clientId, redirect_uri: CLAUDE, response_type: 'code', code_challenge: s256(v), code_challenge_method: 'S256', state: 'st', ...extra },
        { mcpUrl: MCP, issuer: ISSUER }
    )
    if (!check.ok) throw new Error(JSON.stringify(check))
    const redirect = await issueCode(store, { ...check.request, exp: Date.now() + 60_000 }, 'user1', check.request.scopes, ISSUER, new Date())
    const url = new URL(redirect)
    return { code: url.searchParams.get('code')!, verifier: v, url }
}

async function expectOAuthError(p: Promise<unknown>, error: string) {
    await expect(p).rejects.toBeInstanceOf(OAuthError)
    await p.catch((e: OAuthError) => expect(e.error).toBe(error))
}

describe('pure rules', () => {
    it('PKCE accepts only the matching, well-formed verifier', () => {
        const v = verifier()
        expect(verifyPkce(v, s256(v))).toBe(true)
        expect(verifyPkce(verifier(), s256(v))).toBe(false)
        expect(verifyPkce('short', s256('short'))).toBe(false)
        expect(verifyPkce(undefined, s256(v))).toBe(false)
        expect(verifyPkce(v, v.slice(0, 43))).toBe(false) // "plain" isn't accepted
    })

    it('redirect URIs: Claude, loopback, configured extras only', () => {
        expect(isAllowedRedirectUri(CLAUDE)).toBe(true)
        expect(isAllowedRedirectUri('http://localhost:6274/oauth/callback')).toBe(true)
        expect(isAllowedRedirectUri('http://127.0.0.1:33418/callback')).toBe(true)
        expect(isAllowedRedirectUri('https://evil.example/cb')).toBe(false)
        expect(isAllowedRedirectUri('http://claude.ai/api/mcp/auth_callback')).toBe(false)
        expect(isAllowedRedirectUri('https://localhost/cb')).toBe(false)
        expect(isAllowedRedirectUri('http://localhost/cb#frag')).toBe(false)
        expect(isAllowedRedirectUri('https://my.app/cb', ['https://my.app/cb'])).toBe(true)
    })

    it('scopes: absent is everything, write brings read, unknown is refused', () => {
        expect(parseScope(undefined)).toEqual(['read', 'write'])
        expect(parseScope('write')).toEqual(['read', 'write'])
        expect(parseScope('read')).toEqual(['read'])
        expect(parseScope('read admin')).toBeNull()
    })

    it('the consent request is tamper-proof and expires', () => {
        const req = { clientId: 'c', clientName: 'n', redirectUri: CLAUDE, codeChallenge: 'x', scopes: ['read' as const], resource: MCP, state: null, exp: Date.now() + 1000 }
        const signed = signRequest(req, 's'.repeat(32))
        expect(verifyRequest(signed, 's'.repeat(32), Date.now())).toEqual(req)
        expect(verifyRequest(signed, 't'.repeat(32), Date.now())).toBeNull()
        const [payload, sig] = signed.split('.')
        const forged = Buffer.from(JSON.stringify({ ...req, scopes: ['read', 'write'] })).toString('base64url')
        expect(verifyRequest(`${forged}.${sig}`, 's'.repeat(32), Date.now())).toBeNull()
        expect(verifyRequest(`${payload}.${sig}`, 's'.repeat(32), Date.now() + 5000)).toBeNull()
    })
})

describe('registration', () => {
    it('refuses redirect URIs outside the allowlist and confidential clients', async () => {
        const { store } = memoryOAuthStore()
        await expectOAuthError(registerClient(store, { redirect_uris: ['https://evil.example/cb'] }, null), 'invalid_redirect_uri')
        await expectOAuthError(registerClient(store, { redirect_uris: [] }, null), 'invalid_redirect_uri')
        await expectOAuthError(registerClient(store, { redirect_uris: [CLAUDE], token_endpoint_auth_method: 'client_secret_basic' }, null), 'invalid_client_metadata')
        const ok = await registerClient(store, { redirect_uris: [CLAUDE] }, null)
        expect(ok).toMatchObject({ token_endpoint_auth_method: 'none', redirect_uris: [CLAUDE] })
    })
})

describe('authorization request', () => {
    it('shows an error page for unknown clients or unregistered redirects', async () => {
        const { store, clientId } = await setup()
        const base = { response_type: 'code', code_challenge: s256(verifier()), code_challenge_method: 'S256' }
        expect(await checkAuthorizeRequest(store, { ...base, client_id: 'nope', redirect_uri: CLAUDE }, { mcpUrl: MCP, issuer: ISSUER })).toMatchObject({ ok: false, page: expect.any(String) })
        expect(await checkAuthorizeRequest(store, { ...base, client_id: clientId, redirect_uri: 'https://evil.example/cb' }, { mcpUrl: MCP, issuer: ISSUER })).toMatchObject({ ok: false, page: expect.any(String) })
    })

    it('sends PKCE, scope and resource problems back to the client', async () => {
        const { store, clientId } = await setup()
        const base = { client_id: clientId, redirect_uri: CLAUDE, response_type: 'code', code_challenge: s256(verifier()), code_challenge_method: 'S256', state: 'st' }
        const err = async (q: Record<string, string>) => {
            const r = await checkAuthorizeRequest(store, { ...base, ...q }, { mcpUrl: MCP, issuer: ISSUER })
            if (r.ok || !('redirect' in r)) throw new Error('expected a redirect')
            const u = new URL(r.redirect)
            expect(u.searchParams.get('state')).toBe('st')
            return u.searchParams.get('error')
        }
        expect(await err({ code_challenge_method: 'plain' })).toBe('invalid_request')
        expect(await err({ code_challenge: '' })).toBe('invalid_request')
        expect(await err({ response_type: 'token' })).toBe('unsupported_response_type')
        expect(await err({ scope: 'admin' })).toBe('invalid_scope')
        expect(await err({ resource: 'https://other.example/mcp' })).toBe('invalid_target')
    })
})

describe('code exchange', () => {
    it('issues tokens for the right code, verifier and redirect', async () => {
        const { store, clientId } = await setup()
        const { code, verifier: v, url } = await authorize(store, clientId)
        expect(url.searchParams.get('state')).toBe('st')
        expect(url.searchParams.get('iss')).toBe(ISSUER)
        const tokens = await exchangeCode(store, { client_id: clientId, code, code_verifier: v, redirect_uri: CLAUDE }, new Date())
        expect(tokens).toMatchObject({ token_type: 'Bearer', scope: 'read write', expires_in: 3600 })
        expect(tokens.access_token.startsWith('aloat_')).toBe(true)
        const found = await verifyAccessToken(store, tokens.access_token, MCP, new Date())
        expect(found).toMatchObject({ userId: 'user1', grant: { clientId, scopes: ['read', 'write'] } })
    })

    it('stores only hashes', async () => {
        const mem = await setup()
        const { code, verifier: v } = await authorize(mem.store, mem.clientId)
        const tokens = await exchangeCode(mem.store, { client_id: mem.clientId, code, code_verifier: v, redirect_uri: CLAUDE }, new Date())
        expect([...mem.codes.keys()]).toEqual([hashToken(code)])
        expect(JSON.stringify(mem.grants)).not.toContain(tokens.access_token)
        expect(JSON.stringify(mem.grants)).not.toContain(tokens.refresh_token)
    })

    it('fails on a wrong, missing or malformed verifier — and the code is then spent', async () => {
        const { store, clientId } = await setup()
        for (const bad of [verifier(), undefined, 'x'.repeat(42)]) {
            const { code, verifier: v } = await authorize(store, clientId)
            await expectOAuthError(exchangeCode(store, { client_id: clientId, code, code_verifier: bad, redirect_uri: CLAUDE }, new Date()), 'invalid_grant')
            await expectOAuthError(exchangeCode(store, { client_id: clientId, code, code_verifier: v, redirect_uri: CLAUDE }, new Date()), 'invalid_grant')
        }
    })

    it('fails on a different redirect, client, expired code or unknown code', async () => {
        const { store, clientId } = await setup()
        const other = (await registerClient(store, { redirect_uris: [CLAUDE] }, null)).client_id
        const a = await authorize(store, clientId)
        await expectOAuthError(exchangeCode(store, { client_id: clientId, code: a.code, code_verifier: a.verifier, redirect_uri: 'http://localhost:1/cb' }, new Date()), 'invalid_grant')
        const b = await authorize(store, clientId)
        await expectOAuthError(exchangeCode(store, { client_id: other, code: b.code, code_verifier: b.verifier, redirect_uri: CLAUDE }, new Date()), 'invalid_grant')
        const c = await authorize(store, clientId)
        await expectOAuthError(exchangeCode(store, { client_id: clientId, code: c.code, code_verifier: c.verifier, redirect_uri: CLAUDE }, new Date(Date.now() + 10 * 60_000)), 'invalid_grant')
        await expectOAuthError(exchangeCode(store, { client_id: clientId, code: 'alcode_nope', code_verifier: c.verifier, redirect_uri: CLAUDE }, new Date()), 'invalid_grant')
        await expectOAuthError(exchangeCode(store, { client_id: 'unknown', code: c.code, code_verifier: c.verifier, redirect_uri: CLAUDE }, new Date()), 'invalid_client')
    })

    it('a replayed code revokes the tokens it gave out', async () => {
        const { store, clientId } = await setup()
        const { code, verifier: v } = await authorize(store, clientId)
        const p = { client_id: clientId, code, code_verifier: v, redirect_uri: CLAUDE }
        const tokens = await exchangeCode(store, p, new Date())
        await expectOAuthError(exchangeCode(store, p, new Date()), 'invalid_grant')
        expect(await verifyAccessToken(store, tokens.access_token, MCP, new Date())).toBeNull()
    })

    it('keeps a narrower scope chosen on the consent page', async () => {
        const { store, clientId } = await setup()
        const { code, verifier: v } = await authorize(store, clientId, { scope: 'read' })
        const tokens = await exchangeCode(store, { client_id: clientId, code, code_verifier: v, redirect_uri: CLAUDE }, new Date())
        expect(tokens.scope).toBe('read')
    })
})

describe('refresh and revocation', () => {
    async function connected() {
        const s = await setup()
        const { code, verifier: v } = await authorize(s.store, s.clientId)
        const tokens = await exchangeCode(s.store, { client_id: s.clientId, code, code_verifier: v, redirect_uri: CLAUDE }, new Date())
        return { ...s, tokens }
    }

    it('rotates: the new pair works, the old pair stops, the family id stays', async () => {
        const { store, clientId, tokens } = await connected()
        const first = await verifyAccessToken(store, tokens.access_token, MCP, new Date())
        const next = await refreshGrant(store, { client_id: clientId, refresh_token: tokens.refresh_token }, new Date())
        const second = await verifyAccessToken(store, next.access_token, MCP, new Date())
        expect(second?.grant.family).toBe(first?.grant.family)
        expect(next.refresh_token).not.toBe(tokens.refresh_token)
    })

    it('a reused refresh token ends the whole connection', async () => {
        const { store, clientId, tokens } = await connected()
        const next = await refreshGrant(store, { client_id: clientId, refresh_token: tokens.refresh_token }, new Date())
        await expectOAuthError(refreshGrant(store, { client_id: clientId, refresh_token: tokens.refresh_token }, new Date()), 'invalid_grant')
        expect(await verifyAccessToken(store, next.access_token, MCP, new Date())).toBeNull()
        await expectOAuthError(refreshGrant(store, { client_id: clientId, refresh_token: next.refresh_token }, new Date()), 'invalid_grant')
    })

    it('refresh can narrow but not widen scopes, and needs the same client', async () => {
        const { store, clientId, tokens } = await connected()
        const other = (await registerClient(store, { redirect_uris: [CLAUDE] }, null)).client_id
        await expectOAuthError(refreshGrant(store, { client_id: other, refresh_token: tokens.refresh_token }, new Date()), 'invalid_grant')
        const narrowed = await refreshGrant(store, { client_id: clientId, refresh_token: tokens.refresh_token, scope: 'read' }, new Date())
        expect(narrowed.scope).toBe('read')
        await expectOAuthError(refreshGrant(store, { client_id: clientId, refresh_token: narrowed.refresh_token, scope: 'write' }, new Date()), 'invalid_scope')
    })

    it('expired access tokens, other resources and revoked connections are refused', async () => {
        const { store, tokens } = await connected()
        expect(await verifyAccessToken(store, tokens.access_token, MCP, new Date(Date.now() + 2 * 3600_000))).toBeNull()
        expect(await verifyAccessToken(store, tokens.access_token, 'https://other.example/mcp', new Date())).toBeNull()
        await revokeToken(store, { token: tokens.refresh_token }, new Date())
        expect(await verifyAccessToken(store, tokens.access_token, MCP, new Date())).toBeNull()
    })
})
