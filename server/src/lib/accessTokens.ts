import { createHash, randomBytes } from 'crypto'

/**
 * Personal access tokens: the pure parts (making, hashing, reading scopes and
 * deciding what a token may reach). The model and middleware build on these.
 *
 * A token is `alpat_` followed by 32 random bytes in base64url. That much
 * entropy means a plain SHA-256 is the right hash: it can be looked up by an
 * index, where a slow salted hash (bcrypt) would mean checking every token.
 */

export const TOKEN_PREFIX = 'alpat_'
export const TOKEN_SCOPES = ['read', 'write'] as const
export type TokenScope = (typeof TOKEN_SCOPES)[number]

/** Most live (unrevoked) tokens one user may hold. */
export const MAX_ACTIVE_TOKENS = 20

/** Expiry choices, in days; null is "never". */
export const TOKEN_EXPIRY_DAYS = [30, 90, 365, null] as const

/** How many characters of the token the list shows, prefix included. */
const DISPLAY_CHARS = TOKEN_PREFIX.length + 6

export function hashToken(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex')
}

/** A new token, its hash for storage and the short prefix shown in the list. */
export function generateToken(): { token: string; hash: string; prefix: string } {
    const token = TOKEN_PREFIX + randomBytes(32).toString('base64url')
    return { token, hash: hashToken(token), prefix: token.slice(0, DISPLAY_CHARS) }
}

/** Whether a bearer credential is a personal access token rather than a session JWT. */
export function isAccessToken(credential: string): boolean {
    return credential.startsWith(TOKEN_PREFIX)
}

/**
 * The scopes a create request asked for. `write` brings `read` with it: a
 * token that can change data but not read it back is never what is wanted.
 * Null when the input isn't a non-empty list of known scopes.
 */
export function readScopes(raw: unknown): TokenScope[] | null {
    if (!Array.isArray(raw) || raw.length === 0) return null
    if (!raw.every((s) => TOKEN_SCOPES.includes(s as TokenScope))) return null
    const set = new Set(raw as TokenScope[])
    if (set.has('write')) set.add('read')
    return TOKEN_SCOPES.filter((s) => set.has(s))
}

/** A token's name: trimmed, 1–60 characters. Null when unusable. */
export function readTokenName(raw: unknown): string | null {
    if (typeof raw !== 'string') return null
    const name = raw.trim()
    return name && name.length <= 60 ? name : null
}

/**
 * When a token made now should expire. `undefined` (left out) and null both
 * mean never; anything else must be one of TOKEN_EXPIRY_DAYS.
 */
export function readExpiry(raw: unknown, now: Date): { expiresAt: Date | null } | null {
    if (raw === undefined || raw === null) return { expiresAt: null }
    if (typeof raw !== 'number' || !(TOKEN_EXPIRY_DAYS as readonly (number | null)[]).includes(raw)) return null
    return { expiresAt: new Date(now.getTime() + raw * 86_400_000) }
}

/** The scope a request needs: reading for safe methods, writing for the rest. */
export function requiredScope(method: string): TokenScope {
    return ['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase()) ? 'read' : 'write'
}

/**
 * Routes a token may never reach, whatever its scopes: the account itself
 * (password, email, profile), token management, and linking Garmin. A leaked
 * token can then read and change data, but can't lock its owner out or mint
 * itself successors.
 */
export const TOKEN_BLOCKED_PATHS = ['/api/users', '/api/tokens', '/api/garmin/connect'] as const

export function isBlockedForTokens(path: string): boolean {
    const p = path.toLowerCase().replace(/\/+$/, '')
    return TOKEN_BLOCKED_PATHS.some((b) => p === b || p.startsWith(`${b}/`))
}

/** Why a stored token can't be used now, or null when it can. */
export function tokenUnusable(
    t: { revokedAt?: Date | null; expiresAt?: Date | null },
    now: Date
): 'revoked' | 'expired' | null {
    if (t.revokedAt) return 'revoked'
    if (t.expiresAt && t.expiresAt.getTime() <= now.getTime()) return 'expired'
    return null
}

/** `lastUsedAt` is written at most this often per token, so reads stay reads. */
export const LAST_USED_EVERY_MS = 60_000

export function shouldTouchLastUsed(lastUsedAt: Date | null | undefined, now: Date): boolean {
    return !lastUsedAt || now.getTime() - lastUsedAt.getTime() >= LAST_USED_EVERY_MS
}
