import { describe, expect, it, vi } from 'vitest'
import AuditLog from '../models/AuditLog'
import {
    MAX_CHANGES_BYTES,
    auditEntry,
    auditEntryFor,
    auditSource,
    auditWrites,
    capChanges,
    genericAction,
    readToolName,
} from './audit'

const pat = { kind: 'pat' as const, tokenId: '64b000000000000000000001', scopes: ['read' as const, 'write' as const] }

describe('auditSource', () => {
    it('believes the MCP header only on token requests', () => {
        expect(auditSource(pat, 'mcp/0.1.0')).toBe('mcp')
        expect(auditSource(pat, 'curl/8')).toBe('pat')
        expect(auditSource(pat, undefined)).toBe('pat')
        expect(auditSource({ kind: 'session' }, 'mcp/0.1.0')).toBe('web')
        expect(auditSource(undefined, undefined)).toBe('web')
    })
})

describe('readToolName', () => {
    it('keeps plain tool names only', () => {
        expect(readToolName('apply_finance_plan')).toBe('apply_finance_plan')
        expect(readToolName('Apply')).toBeNull()
        expect(readToolName('a'.repeat(65))).toBeNull()
        expect(readToolName(['x'])).toBeNull()
    })
})

describe('capChanges', () => {
    it('keeps small diffs and drops oversized ones', () => {
        expect(capChanges([{ op: 'create' }])).toEqual({ changes: [{ op: 'create' }], truncated: false })
        const big = [{ blob: 'x'.repeat(MAX_CHANGES_BYTES) }]
        expect(capChanges(big)).toEqual({ changes: [], truncated: true })
    })
})

describe('auditEntry', () => {
    const base = { userId: 'u1', method: 'POST', baseUrl: '/api/finances', path: '/import' }

    it('tags an MCP write with its token and tool', () => {
        const e = auditEntry(
            { ...base, auth: pat, headers: { 'x-adminlife-client': 'mcp/0.1.0', 'x-adminlife-tool': 'apply_finance_plan' } },
            'finance.import',
            { created: 1 },
            [{ op: 'create', entity: 'FinanceRow' }]
        )
        expect(e).toMatchObject({
            user: 'u1',
            source: 'mcp',
            tokenId: pat.tokenId,
            tool: 'apply_finance_plan',
            action: 'finance.import',
            method: 'POST',
            route: '/api/finances/import',
            summary: { created: 1 },
            truncated: false,
        })
    })

    it('records a browser write with no token or tool', () => {
        const e = auditEntry(
            { ...base, auth: { kind: 'session' }, headers: { 'x-adminlife-tool': 'apply_finance_plan' } },
            'finance.import',
            {}
        )
        expect(e).toMatchObject({ source: 'web', tokenId: null, tool: null, changes: [] })
    })
})

describe('oauth and context audit', () => {
    const oauth = { kind: 'oauth' as const, tokenId: '64b000000000000000000002', clientId: 'c1', scopes: ['read' as const] }

    it('treats OAuth tokens as MCP, whatever the headers say', () => {
        expect(auditSource(oauth, undefined)).toBe('mcp')
    })

    it('builds an entry from a context, keeping the tool and token', () => {
        const entry = auditEntryFor(
            { userId: 'u1', auth: oauth, source: 'mcp', tool: 'apply_finance_plan', method: 'TOOL', route: '/mcp' },
            'finance.import',
            { month: '2026-12' }
        )
        expect(entry).toMatchObject({ user: 'u1', source: 'mcp', tokenId: oauth.tokenId, tool: 'apply_finance_plan', route: '/mcp' })
    })

    it('names generic writes by their route pattern', () => {
        expect(genericAction('DELETE', '/api/meals', '/:id', '/64b')).toBe('delete /api/meals/:id')
        expect(genericAction('POST', '/api/meals', '/', '/')).toBe('post /api/meals')
        expect(genericAction('PATCH', '/api/x', undefined, '/y/')).toBe('patch /api/x/y')
    })
})

describe('auditWrites', () => {
    function fakeRes(status: number) {
        let finish: () => void = () => {}
        return {
            res: { statusCode: status, on: (_e: 'finish', cb: () => void) => (finish = cb) },
            finish: () => finish(),
        }
    }
    const base = { headers: {}, baseUrl: '/api/meals', path: '/1', route: { path: '/:id' }, params: { id: '1' } }

    it('skips reads, failures, anonymous and already-audited writes', async () => {
        const create = vi.spyOn(AuditLog, 'create').mockResolvedValue({ _id: 'a' } as never)
        const cases: [Record<string, unknown>, number][] = [
            [{ method: 'GET', userId: 'u' }, 200],
            [{ method: 'POST', userId: 'u' }, 400],
            [{ method: 'POST' }, 200],
            [{ method: 'POST', userId: 'u', auditId: 'x' }, 200],
        ]
        for (const [extra, status] of cases) {
            const { res, finish } = fakeRes(status)
            const next = vi.fn()
            auditWrites({ ...base, ...extra } as never, res, next)
            expect(next).toHaveBeenCalled()
            finish()
        }
        expect(create).not.toHaveBeenCalled()
        create.mockRestore()
    })

    it('logs a successful web write with its route and params, not its body', async () => {
        const create = vi.spyOn(AuditLog, 'create').mockResolvedValue({ _id: 'a' } as never)
        const { res, finish } = fakeRes(200)
        auditWrites({ ...base, method: 'DELETE', userId: 'u', auth: { kind: 'session' }, body: { password: 'x' } } as never, res, () => {})
        finish()
        expect(create).toHaveBeenCalledWith(
            expect.objectContaining({ user: 'u', source: 'web', action: 'delete /api/meals/:id', summary: { status: 200, params: { id: '1' } } })
        )
        expect(JSON.stringify(create.mock.calls[0][0])).not.toContain('password')
        create.mockRestore()
    })
})
