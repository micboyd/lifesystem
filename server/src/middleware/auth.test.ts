import { beforeEach, describe, expect, it, vi } from 'vitest'
import jwt from 'jsonwebtoken'
import { hashToken } from '../lib/accessTokens'
import { hasScope, requireAuth, requireScope } from './auth'

const stored = new Map<string, Record<string, unknown>>()
const updateOne = vi.fn(() => Promise.resolve({}))

vi.mock('../models/AccessToken', () => ({
    default: {
        findOne: vi.fn(async ({ hash }: { hash: string }) => stored.get(hash) ?? null),
        updateOne: (...args: unknown[]) => updateOne(...(args as [])),
    },
}))

type Req = Parameters<typeof requireAuth>[0]

const TOKEN = 'alpat_testtokentesttokentesttokentesttokentest01'
let ipCounter = 0

function makeReq(opts: { auth?: string; method?: string; baseUrl?: string; path?: string; ip?: string }) {
    return {
        headers: opts.auth ? { authorization: `Bearer ${opts.auth}` } : {},
        method: opts.method ?? 'GET',
        baseUrl: opts.baseUrl ?? '/api/meals',
        path: opts.path ?? '/',
        ip: opts.ip ?? `10.0.0.${++ipCounter}`,
    } as unknown as Req
}

function makeRes() {
    const res = {
        statusCode: 200,
        body: undefined as unknown,
        headers: {} as Record<string, string>,
        status(code: number) {
            res.statusCode = code
            return res
        },
        json(body: unknown) {
            res.body = body
            return res
        },
        setHeader(k: string, v: string) {
            res.headers[k] = v
        },
    }
    return res
}

async function run(req: Req) {
    const res = makeRes()
    const next = vi.fn()
    await requireAuth(req, res as never, next)
    return { res, next }
}

function storeToken(fields: Record<string, unknown> = {}) {
    stored.set(hashToken(TOKEN), {
        _id: 'tok1',
        user: 'user1',
        scopes: ['read'],
        lastUsedAt: null,
        revokedAt: null,
        expiresAt: null,
        ...fields,
    })
}

beforeEach(() => {
    stored.clear()
    updateOne.mockClear()
    process.env.JWT_SECRET = 'test-secret'
})

describe('requireAuth with a session JWT', () => {
    it('works as before and marks the request as a session', async () => {
        const token = jwt.sign({ userId: 'user1' }, 'test-secret')
        const req = makeReq({ auth: token, method: 'POST', baseUrl: '/api/users', path: '/me' })
        const { res, next } = await run(req)
        expect(next).toHaveBeenCalled()
        expect(res.statusCode).toBe(200)
        expect(req.userId).toBe('user1')
        expect(req.auth).toEqual({ kind: 'session' })
    })

    it('rejects a missing or bad JWT', async () => {
        expect((await run(makeReq({}))).res.statusCode).toBe(401)
        expect((await run(makeReq({ auth: 'not-a-jwt' }))).res.statusCode).toBe(401)
    })
})

describe('requireAuth with an access token', () => {
    it('signs the request in as the token’s owner', async () => {
        storeToken()
        const req = makeReq({ auth: TOKEN })
        const { next } = await run(req)
        expect(next).toHaveBeenCalled()
        expect(req.userId).toBe('user1')
        expect(req.auth).toEqual({ kind: 'pat', tokenId: 'tok1', scopes: ['read'] })
        expect(updateOne).toHaveBeenCalledTimes(1)
    })

    it('does not rewrite lastUsedAt within a minute', async () => {
        storeToken({ lastUsedAt: new Date() })
        await run(makeReq({ auth: TOKEN }))
        expect(updateOne).not.toHaveBeenCalled()
    })

    it('rejects unknown, revoked and expired tokens', async () => {
        expect((await run(makeReq({ auth: TOKEN }))).res.body).toEqual({ message: 'Invalid token' })
        storeToken({ revokedAt: new Date() })
        expect((await run(makeReq({ auth: TOKEN }))).res.body).toEqual({ message: 'Token revoked' })
        storeToken({ expiresAt: new Date(Date.now() - 1000) })
        const { res, next } = await run(makeReq({ auth: TOKEN }))
        expect(res.statusCode).toBe(401)
        expect(res.body).toEqual({ message: 'Token expired' })
        expect(next).not.toHaveBeenCalled()
    })

    it('needs the write scope to change data', async () => {
        storeToken({ scopes: ['read'] })
        const { res, next } = await run(makeReq({ auth: TOKEN, method: 'POST', baseUrl: '/api/meals', path: '/import' }))
        expect(res.statusCode).toBe(403)
        expect(next).not.toHaveBeenCalled()

        storeToken({ scopes: ['read', 'write'] })
        expect((await run(makeReq({ auth: TOKEN, method: 'POST', baseUrl: '/api/meals', path: '/import' }))).next).toHaveBeenCalled()
    })

    it('is refused on account and token routes, whatever its scopes', async () => {
        storeToken({ scopes: ['read', 'write'] })
        for (const [baseUrl, path, method] of [
            ['/api/users', '/me/password', 'PUT'],
            ['/api/users', '/me', 'GET'],
            ['/api/tokens', '/', 'POST'],
            ['/api/garmin', '/connect', 'POST'],
        ]) {
            const { res, next } = await run(makeReq({ auth: TOKEN, baseUrl, path, method }))
            expect(res.statusCode).toBe(403)
            expect(next).not.toHaveBeenCalled()
        }
    })

    it('stops an IP after repeated bad tokens', async () => {
        const ip = '192.0.2.50'
        for (let i = 0; i < 10; i++) expect((await run(makeReq({ auth: TOKEN, ip }))).res.statusCode).toBe(401)
        const { res } = await run(makeReq({ auth: TOKEN, ip }))
        expect(res.statusCode).toBe(429)
        expect(Number(res.headers['Retry-After'])).toBeGreaterThan(0)
    })

    it('rate-limits writes per token', async () => {
        storeToken({ _id: 'tok-writes', scopes: ['read', 'write'] })
        const write = () => run(makeReq({ auth: TOKEN, method: 'POST', baseUrl: '/api/meals', path: '/import' }))
        for (let i = 0; i < 20; i++) expect((await write()).next).toHaveBeenCalled()
        const { res, next } = await write()
        expect(res.statusCode).toBe(429)
        expect(next).not.toHaveBeenCalled()
    })
})

describe('scopes', () => {
    it('lets a session do anything and tokens only what they carry', () => {
        expect(hasScope({ kind: 'session' }, 'write')).toBe(true)
        expect(hasScope({ kind: 'pat', tokenId: 't', scopes: ['read'] }, 'read')).toBe(true)
        expect(hasScope({ kind: 'pat', tokenId: 't', scopes: ['read'] }, 'write')).toBe(false)
        expect(hasScope({ kind: 'oauth', tokenId: 't', clientId: 'c', scopes: ['read', 'write'] }, 'write')).toBe(true)
        expect(hasScope(undefined, 'read')).toBe(false)
    })

    it('requireScope answers 403 without the scope', () => {
        const res = makeRes()
        const next = vi.fn()
        requireScope('write')({ auth: { kind: 'pat', tokenId: 't', scopes: ['read'] } } as never, res as never, next)
        expect(next).not.toHaveBeenCalled()
        expect(res.statusCode).toBe(403)
        const ok = vi.fn()
        requireScope('write')({ auth: { kind: 'session' } } as never, makeRes() as never, ok)
        expect(ok).toHaveBeenCalled()
    })
})

describe('OAuth tokens on /api', () => {
    it('are refused: their audience is /mcp', async () => {
        const res = makeRes()
        const next = vi.fn()
        await requireAuth(makeReq({ auth: 'aloat_abc' }), res as never, next)
        expect(next).not.toHaveBeenCalled()
        expect(res.statusCode).toBe(401)
    })
})
