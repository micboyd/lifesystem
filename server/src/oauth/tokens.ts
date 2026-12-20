import { randomBytes } from 'crypto'
import { hashToken } from '../lib/accessTokens'

/**
 * OAuth secrets for the Claude connector. Like personal access tokens they
 * are 32 random bytes behind a prefix, and only their SHA-256 hash is stored
 * (the same `hashToken`), so a database leak hands out nothing usable.
 */
export const ACCESS_TOKEN_PREFIX = 'aloat_'
export const REFRESH_TOKEN_PREFIX = 'alort_'
export const AUTH_CODE_PREFIX = 'alcode_'

/** Lifetimes. Access tokens are short; the refresh token renews them. */
export const ACCESS_TOKEN_TTL_SEC = 60 * 60
export const REFRESH_TOKEN_TTL_SEC = 30 * 24 * 60 * 60
export const AUTH_CODE_TTL_SEC = 5 * 60

export function isOAuthAccessToken(credential: string): boolean {
    return credential.startsWith(ACCESS_TOKEN_PREFIX)
}

/** A new secret with the given prefix, and the hash to store for it. */
export function newSecret(prefix: string): { value: string; hash: string } {
    const value = prefix + randomBytes(32).toString('base64url')
    return { value, hash: hashToken(value) }
}
