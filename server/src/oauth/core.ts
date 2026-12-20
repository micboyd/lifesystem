import { createHash, createHmac, timingSafeEqual } from 'crypto'
import { TOKEN_SCOPES, type TokenScope } from '../lib/accessTokens'

/**
 * The pure rules of the OAuth 2.1 server: PKCE, redirect URIs, scopes,
 * resource indicators, and signing the consent form. No I/O, for tests.
 */

// ── PKCE (S256 only) ─────────────────────────────────────────────────────────

/** RFC 7636 §4.1: 43–128 characters from the unreserved set. */
const VERIFIER_RE = /^[A-Za-z0-9\-._~]{43,128}$/
/** A SHA-256 challenge in base64url is always 43 characters. */
const CHALLENGE_RE = /^[A-Za-z0-9\-_]{43}$/

export function isValidChallenge(challenge: unknown): challenge is string {
    return typeof challenge === 'string' && CHALLENGE_RE.test(challenge)
}

export function s256(verifier: string): string {
    return createHash('sha256').update(verifier, 'ascii').digest('base64url')
}

/** Whether `verifier` is well-formed and hashes to `challenge`. */
export function verifyPkce(verifier: unknown, challenge: string): boolean {
    if (typeof verifier !== 'string' || !VERIFIER_RE.test(verifier)) return false
    const a = Buffer.from(s256(verifier))
    const b = Buffer.from(challenge)
    return a.length === b.length && timingSafeEqual(a, b)
}

// ── Redirect URIs ────────────────────────────────────────────────────────────

/** Claude's connector callbacks. */
export const CLAUDE_REDIRECT_URIS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback']

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * Who may register. A public registration endpoint plus a consent page is
 * a phishing kit if any redirect is allowed, so only these are: Claude's
 * callbacks, loopback addresses on any port (the MCP Inspector, Claude Code,
 * Claude Desktop), and any extra exact URIs in OAUTH_EXTRA_REDIRECT_URIS.
 */
export function isAllowedRedirectUri(uri: unknown, extra: string[] = []): uri is string {
    if (typeof uri !== 'string' || uri.length > 500) return false
    let u: URL
    try {
        u = new URL(uri)
    } catch {
        return false
    }
    if (u.hash || u.username || u.password) return false
    if (CLAUDE_REDIRECT_URIS.includes(uri) || extra.includes(uri)) return true
    return u.protocol === 'http:' && LOOPBACK_HOSTS.has(u.hostname)
}

export function extraRedirectUris(env = process.env.OAUTH_EXTRA_REDIRECT_URIS): string[] {
    return (env ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
}

// ── Scopes ───────────────────────────────────────────────────────────────────

/**
 * A space-separated scope string. Absent means everything. `write` brings
 * `read` with it, as for personal tokens. Null when a scope is unknown.
 */
export function parseScope(raw: unknown): TokenScope[] | null {
    if (raw === undefined || raw === null || raw === '') return [...TOKEN_SCOPES]
    if (typeof raw !== 'string') return null
    const asked = raw.split(' ').filter(Boolean)
    if (!asked.every((s) => (TOKEN_SCOPES as readonly string[]).includes(s))) return null
    const set = new Set(asked as TokenScope[])
    if (set.has('write')) set.add('read')
    return TOKEN_SCOPES.filter((s) => set.has(s))
}

/** Narrowing on refresh: the new scopes must be within the old ones. */
export function narrowScopes(granted: TokenScope[], raw: unknown): TokenScope[] | null {
    if (raw === undefined || raw === null || raw === '') return granted
    const asked = parseScope(raw)
    if (!asked || !asked.every((s) => granted.includes(s))) return null
    return asked
}

// ── Resource indicators (RFC 8707) ───────────────────────────────────────────

const trimSlash = (s: string) => s.replace(/\/+$/, '')

/** A requested resource must be this server's /mcp. Absent means /mcp. */
export function resourceMatches(raw: unknown, mcpUrl: string): boolean {
    if (raw === undefined || raw === null || raw === '') return true
    return typeof raw === 'string' && trimSlash(raw) === trimSlash(mcpUrl)
}

// ── The signed consent request ───────────────────────────────────────────────

/** What /authorize checked, carried through the consent form unchanged. */
export interface AuthorizeRequest {
    clientId: string
    clientName: string
    redirectUri: string
    codeChallenge: string
    scopes: TokenScope[]
    resource: string
    state: string | null
    /** Unix ms after which the form is stale. */
    exp: number
}

export const CONSENT_TTL_MS = 10 * 60 * 1000

/** `payload.signature`, both base64url. HMAC-SHA256 with OAUTH_SECRET. */
export function signRequest(req: AuthorizeRequest, secret: string): string {
    const payload = Buffer.from(JSON.stringify(req)).toString('base64url')
    const sig = createHmac('sha256', secret).update(payload).digest('base64url')
    return `${payload}.${sig}`
}

export function verifyRequest(signed: unknown, secret: string, now: number): AuthorizeRequest | null {
    if (typeof signed !== 'string') return null
    const [payload, sig] = signed.split('.')
    if (!payload || !sig) return null
    const expected = Buffer.from(createHmac('sha256', secret).update(payload).digest('base64url'))
    const given = Buffer.from(sig)
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null
    try {
        const req = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as AuthorizeRequest
        return typeof req.exp === 'number' && req.exp > now ? req : null
    } catch {
        return null
    }
}

/** `uri` with the query parameters added (existing ones kept). */
export function withQuery(uri: string, params: Record<string, string | null | undefined>): string {
    const u = new URL(uri)
    for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined) u.searchParams.set(k, v)
    return u.toString()
}
