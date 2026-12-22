import type { AuthRequest } from '../middleware/auth'
import type { ClientSession } from 'mongoose'
import AuditLog, { type AuditSource } from '../models/AuditLog'

/** The header the MCP server sends to say it is the caller, e.g. "mcp/0.1.0". */
export const CLIENT_HEADER = 'x-adminlife-client'
/** The header naming the MCP tool that made the request. */
export const TOOL_HEADER = 'x-adminlife-tool'

/** Changes above this size (as JSON) are dropped from the entry; the summary stays. */
export const MAX_CHANGES_BYTES = 1_000_000

/**
 * Where a request came from. An OAuth token is only ever issued to an MCP
 * connector, so it is `mcp`. A personal token whose caller says it is the
 * MCP server is `mcp`; any other token is `pat`; a browser session is `web`.
 * The header is only believed on a token request, so a browser can't pass
 * as MCP.
 */
export function auditSource(auth: AuthRequest['auth'], clientHeader: unknown): AuditSource {
    if (auth?.kind === 'oauth') return 'mcp'
    if (auth?.kind !== 'pat') return 'web'
    return typeof clientHeader === 'string' && clientHeader.toLowerCase().startsWith('mcp/') ? 'mcp' : 'pat'
}

/**
 * Who made a write and through what — everything an audit entry needs that
 * isn't the write itself. Built from an HTTP request, or directly by the
 * in-process MCP server, which has no per-tool request.
 */
export interface AuditContext {
    userId: string
    auth?: AuthRequest['auth']
    source: AuditSource
    tool?: string | null
    method: string
    route: string
}

export function contextFromRequest(
    req: Pick<AuthRequest, 'userId' | 'auth' | 'method' | 'baseUrl' | 'path' | 'headers'>
): AuditContext {
    const source = auditSource(req.auth, req.headers[CLIENT_HEADER])
    return {
        userId: req.userId!,
        auth: req.auth,
        source,
        tool: source === 'mcp' ? readToolName(req.headers[TOOL_HEADER]) : null,
        method: req.method,
        route: `${req.baseUrl}${req.path}`,
    }
}

/** The entry to store for a write made in `ctx`. Pure, for tests. */
export function auditEntryFor(
    ctx: AuditContext,
    action: string,
    summary: Record<string, unknown>,
    changes: unknown[] = []
) {
    const auth = ctx.auth
    return {
        user: ctx.userId,
        source: ctx.source,
        tokenId: auth && auth.kind !== 'session' ? auth.tokenId : null,
        tool: ctx.tool ? readToolName(ctx.tool) : null,
        action,
        method: ctx.method,
        route: ctx.route,
        summary,
        ...capChanges(changes),
    }
}

/**
 * Record a write made in `ctx`. Returns the entry's id. Pass `id` when the
 * write needs to name its audit entry before it exists (soft deletes record
 * the audit id they were made under).
 */
export async function recordAuditFor(
    ctx: AuditContext,
    action: string,
    summary: Record<string, unknown>,
    changes: unknown[] = [],
    id?: string,
    session?: ClientSession
): Promise<string> {
    const entry = { ...(id && { _id: id }), ...auditEntryFor(ctx, action, summary, changes) }
    // Inside a transaction, the entry lands with the write or not at all.
    const doc = session ? (await AuditLog.create([entry], { session }))[0] : await AuditLog.create(entry)
    return String(doc._id)
}

/** The MCP tool name from its header: short identifier characters only. */
export function readToolName(raw: unknown): string | null {
    return typeof raw === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(raw) ? raw : null
}

/** Keep `changes` only when it is small enough to store. */
export function capChanges(changes: unknown[]): { changes: unknown[]; truncated: boolean } {
    const size = Buffer.byteLength(JSON.stringify(changes), 'utf8')
    return size > MAX_CHANGES_BYTES ? { changes: [], truncated: true } : { changes, truncated: false }
}

/** Build the entry for an applied write made by `req`. Pure, for tests. */
export function auditEntry(
    req: Pick<AuthRequest, 'userId' | 'auth' | 'method' | 'baseUrl' | 'path' | 'headers'>,
    action: string,
    summary: Record<string, unknown>,
    changes: unknown[] = []
) {
    return auditEntryFor(contextFromRequest(req), action, summary, changes)
}

/**
 * Record an applied write made by `req`. Returns the entry's id, which the
 * response can carry. Marks the request as audited, so the catch-all
 * `auditWrites` middleware doesn't log it a second time.
 */
export async function recordAudit(
    req: Parameters<typeof auditEntry>[0] & { auditId?: string },
    action: string,
    summary: Record<string, unknown>,
    changes: unknown[] = []
): Promise<string> {
    const doc = await AuditLog.create(auditEntry(req, action, summary, changes))
    req.auditId = String(doc._id)
    return req.auditId
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/** The action name the catch-all middleware gives a write: "post /api/meals/:id". */
export function genericAction(method: string, baseUrl: string, routePath: unknown, path: string): string {
    const route = typeof routePath === 'string' ? `${baseUrl}${routePath}` : `${baseUrl}${path}`
    return `${method.toLowerCase()} ${route.replace(/\/+$/, '') || '/'}`
}

/**
 * Catch-all audit: every write that succeeds (2xx) and wasn't already logged
 * by its handler gets an entry, web included. Bodies aren't stored (they can
 * hold passwords); the entry says which route ran, on which ids. Handlers
 * that know what they changed (imports) call `recordAudit` with the diff.
 */
export function auditWrites(
    req: AuthRequest,
    res: { statusCode: number; on(event: 'finish', cb: () => void): unknown },
    next: () => void
) {
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
        next()
        return
    }
    // By 'finish' the handler has run, so req.userId, req.route and req.params are set.
    res.on('finish', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) return
        if (!req.userId || req.auditId) return
        const ctx = contextFromRequest(req)
        const action = genericAction(req.method, req.baseUrl, req.route?.path, req.path)
        recordAuditFor({ ...ctx, route: action.split(' ')[1] }, action, {
            status: res.statusCode,
            params: { ...(req.params ?? {}) },
        }).catch((err) => console.error('Audit write failed:', err))
    })
    next()
}
