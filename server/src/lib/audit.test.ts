import { describe, expect, it } from 'vitest'
import { MAX_CHANGES_BYTES, auditEntry, auditSource, capChanges, readToolName } from './audit'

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
