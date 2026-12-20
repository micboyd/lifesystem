import { Router, type Response } from 'express'
import cors from 'cors'
import { StreamableHTTPServerTransport, createAdminLifeMcpServer } from '@adminlife/shared'
import type { AuthRequest } from '../middleware/auth'
import type { OAuthStore } from '../oauth/store'
import { mcpAuth } from './auth'
import { inProcessApi } from './inProcessApi'

export const MCP_SERVER_VERSION = '0.1.0'

/**
 * The remote MCP endpoint (Streamable HTTP, stateless): every POST gets a
 * fresh server and transport, answers with JSON, and is done. No sessions
 * are kept, so there is no event stream to GET and nothing to DELETE; both
 * answer 405, as the spec allows.
 */
export function mcpRouter(store?: OAuthStore): Router {
    const router = Router()
    router.use(
        cors({
            origin: '*',
            methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
            allowedHeaders: ['Authorization', 'Content-Type', 'Accept', 'Mcp-Session-Id', 'Mcp-Protocol-Version', 'Last-Event-ID'],
            exposedHeaders: ['WWW-Authenticate', 'Mcp-Session-Id', 'Mcp-Protocol-Version'],
        })
    )
    router.use(mcpAuth(store))

    router.post('/', async (req: AuthRequest, res: Response) => {
        const caller = { userId: req.userId!, auth: req.auth! }
        const server = createAdminLifeMcpServer((tool) => inProcessApi(caller, tool), { version: MCP_SERVER_VERSION })
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
        res.on('close', () => {
            transport.close().catch(() => {})
            server.close().catch(() => {})
        })
        await server.connect(transport)
        // The SDK reads its own `req.auth` shape; ours is already applied through inProcessApi.
        await transport.handleRequest(req as unknown as Parameters<typeof transport.handleRequest>[0], res, req.body)
    })

    const notAllowed = (_req: AuthRequest, res: Response) => {
        res.set('Allow', 'POST').status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed: this server is stateless, use POST.' }, id: null })
    }
    router.get('/', notAllowed)
    router.delete('/', notAllowed)
    return router
}
