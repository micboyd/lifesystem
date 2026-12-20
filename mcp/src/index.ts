#!/usr/bin/env node
import { StdioServerTransport, createAdminLifeMcpServer } from '@adminlife/shared'
import { httpApi } from './api'

/**
 * AdminLife's MCP server over stdio, for Claude Desktop and Claude Code.
 *
 *   ADMINLIFE_API_URL   the API host, e.g. https://<app>.herokuapp.com
 *   ADMINLIFE_TOKEN     a personal access token (Profile → Access tokens)
 *
 * stdout carries the protocol, so anything else goes to stderr.
 */
const VERSION = '0.1.0'

async function main() {
    const baseUrl = process.env.ADMINLIFE_API_URL
    const token = process.env.ADMINLIFE_TOKEN
    if (!baseUrl || !token) {
        console.error('Set ADMINLIFE_API_URL (the API host) and ADMINLIFE_TOKEN (a personal access token from Profile → Access tokens).')
        process.exit(1)
    }
    if (!token.startsWith('alpat_')) {
        console.error('ADMINLIFE_TOKEN should be a personal access token (it starts with alpat_).')
        process.exit(1)
    }
    const server = createAdminLifeMcpServer(httpApi({ baseUrl, token, version: VERSION }), { version: VERSION })
    await server.connect(new StdioServerTransport())
    console.error(`AdminLife MCP ${VERSION} ready (${baseUrl})`)
}

main().catch((err) => {
    console.error('AdminLife MCP failed to start:', err)
    process.exit(1)
})
