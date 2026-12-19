import { describe, expect, it } from 'vitest'
import {
    TOKEN_PREFIX,
    generateToken,
    hashToken,
    isAccessToken,
    isBlockedForTokens,
    readExpiry,
    readScopes,
    readTokenName,
    requiredScope,
    shouldTouchLastUsed,
    tokenUnusable,
} from './accessTokens'

describe('generateToken', () => {
    it('makes a prefixed, high-entropy token whose hash is what gets stored', () => {
        const { token, hash, prefix } = generateToken()
        expect(token.startsWith(TOKEN_PREFIX)).toBe(true)
        expect(token.length).toBeGreaterThanOrEqual(TOKEN_PREFIX.length + 43)
        expect(hash).toBe(hashToken(token))
        expect(hash).toMatch(/^[a-f0-9]{64}$/)
        expect(token.startsWith(prefix)).toBe(true)
        expect(prefix.length).toBe(TOKEN_PREFIX.length + 6)
    })

    it('never repeats', () => {
        const seen = new Set(Array.from({ length: 200 }, () => generateToken().token))
        expect(seen.size).toBe(200)
    })
})

describe('isAccessToken', () => {
    it('tells tokens from session JWTs', () => {
        expect(isAccessToken(generateToken().token)).toBe(true)
        expect(isAccessToken('eyJhbGciOiJIUzI1NiJ9.e30.sig')).toBe(false)
    })
})

describe('readScopes', () => {
    it('accepts read, and gives write read too', () => {
        expect(readScopes(['read'])).toEqual(['read'])
        expect(readScopes(['write'])).toEqual(['read', 'write'])
        expect(readScopes(['write', 'read', 'write'])).toEqual(['read', 'write'])
    })
    it('rejects anything else', () => {
        expect(readScopes([])).toBeNull()
        expect(readScopes(['admin'])).toBeNull()
        expect(readScopes(['read', 'delete'])).toBeNull()
        expect(readScopes('read')).toBeNull()
        expect(readScopes(undefined)).toBeNull()
    })
})

describe('readTokenName', () => {
    it('trims and limits to 60 characters', () => {
        expect(readTokenName('  Claude Desktop ')).toBe('Claude Desktop')
        expect(readTokenName('')).toBeNull()
        expect(readTokenName('   ')).toBeNull()
        expect(readTokenName('x'.repeat(61))).toBeNull()
        expect(readTokenName(42)).toBeNull()
    })
})

describe('readExpiry', () => {
    const now = new Date('2026-12-19T12:00:00Z')
    it('allows the listed day counts and never', () => {
        expect(readExpiry(30, now)).toEqual({ expiresAt: new Date('2027-01-18T12:00:00Z') })
        expect(readExpiry(null, now)).toEqual({ expiresAt: null })
        expect(readExpiry(undefined, now)).toEqual({ expiresAt: null })
    })
    it('rejects other values', () => {
        expect(readExpiry(7, now)).toBeNull()
        expect(readExpiry('30', now)).toBeNull()
    })
})

describe('requiredScope', () => {
    it('needs read for safe methods and write for the rest', () => {
        expect(requiredScope('GET')).toBe('read')
        expect(requiredScope('head')).toBe('read')
        for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) expect(requiredScope(m)).toBe('write')
    })
})

describe('isBlockedForTokens', () => {
    it('blocks account, token and Garmin-linking routes', () => {
        for (const p of [
            '/api/users/me',
            '/api/users/me/password',
            '/api/users',
            '/api/tokens',
            '/api/tokens/abc',
            '/api/garmin/connect',
            '/api/garmin/connect/mfa',
            '/API/Users/me/',
        ])
            expect(isBlockedForTokens(p)).toBe(true)
    })
    it('lets data routes through', () => {
        for (const p of ['/api/meals', '/api/finances/import', '/api/garmin/entries', '/api/usersettings', '/api/tokensx'])
            expect(isBlockedForTokens(p)).toBe(false)
    })
})

describe('tokenUnusable', () => {
    const now = new Date('2026-12-19T12:00:00Z')
    it('spots revoked and expired tokens', () => {
        expect(tokenUnusable({ revokedAt: now }, now)).toBe('revoked')
        expect(tokenUnusable({ expiresAt: now }, now)).toBe('expired')
        expect(tokenUnusable({ expiresAt: new Date('2027-01-01') }, now)).toBeNull()
        expect(tokenUnusable({ revokedAt: null, expiresAt: null }, now)).toBeNull()
    })
})

describe('shouldTouchLastUsed', () => {
    const now = new Date('2026-12-19T12:00:00Z')
    it('writes at most once a minute', () => {
        expect(shouldTouchLastUsed(null, now)).toBe(true)
        expect(shouldTouchLastUsed(new Date(now.getTime() - 30_000), now)).toBe(false)
        expect(shouldTouchLastUsed(new Date(now.getTime() - 60_000), now)).toBe(true)
    })
})
