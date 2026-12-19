import type { AuthRequest } from '../middleware/auth'
import AuditLog, { type AuditSource } from '../models/AuditLog'

/** The header the MCP server sends to say it is the caller, e.g. "mcp/0.1.0". */
export const CLIENT_HEADER = 'x-adminlife-client'
/** The header naming the MCP tool that made the request. */
export const TOOL_HEADER = 'x-adminlife-tool'

/** Changes above this size (as JSON) are dropped from the entry; the summary stays. */
export const MAX_CHANGES_BYTES = 1_000_000

/**
 * Where a request came from. A token whose caller says it is the MCP server
 * is `mcp`; any other token is `pat`; a browser session is `web`. The header
 * is only believed on a token request, so a browser can't pass as MCP.
 */
export function auditSource(auth: AuthRequest['auth'], clientHeader: unknown): AuditSource {
    if (auth?.kind !== 'pat') return 'web'
    return typeof clientHeader === 'string' && clientHeader.toLowerCase().startsWith('mcp/') ? 'mcp' : 'pat'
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
    const source = auditSource(req.auth, req.headers[CLIENT_HEADER])
    return {
        user: req.userId!,
        source,
        tokenId: req.auth?.kind === 'pat' ? req.auth.tokenId : null,
        tool: source === 'mcp' ? readToolName(req.headers[TOOL_HEADER]) : null,
        action,
        method: req.method,
        route: `${req.baseUrl}${req.path}`,
        summary,
        ...capChanges(changes),
    }
}

/** Record an applied write. Returns the entry's id, which the response can carry. */
export async function recordAudit(
    req: Parameters<typeof auditEntry>[0],
    action: string,
    summary: Record<string, unknown>,
    changes: unknown[] = []
): Promise<string> {
    const doc = await AuditLog.create(auditEntry(req, action, summary, changes))
    return String(doc._id)
}
