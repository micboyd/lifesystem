/**
 * The SDK pieces the two builds need, re-exported so the server and mcp/
 * both use this package's copy of the SDK (one McpServer class, one set of
 * transports).
 */
export { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
export { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
export type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
