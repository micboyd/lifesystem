import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ApiError, type ApiClientFactory } from './api'
import { TOOLS, type ToolDefinition } from './tools'

export const MCP_SERVER_NAME = 'adminlife'

const INSTRUCTIONS =
    'AdminLife is the user\'s personal life planner (finances, fitness, nutrition, calendar). ' +
    'These tools act on the user\'s real data as them. Write tools default to a dry run: always show the user ' +
    'the dry-run changes and get a clear yes before calling again with dry_run false. Some tools delete ' +
    '(delete_meals, clear_meal_planner, delete_nutrition_plan, delete_training_plan, delete_fitness_items, and removals in ' +
    'edit_fitness_planner, edit_calendar_events, edit_calendars and edit_blocks): before applying one, list every item it removes for the user. Each applied write ' +
    'is recorded in full in the audit log.'

function text(value: unknown): string {
    return typeof value === 'string' ? value : JSON.stringify(value, null, 2)
}

/**
 * An MCP server with every AdminLife tool registered. `apiFor` makes the
 * client a tool call goes through; the transport (stdio or Streamable HTTP)
 * is the caller's to connect.
 */
export function createAdminLifeMcpServer(
    apiFor: ApiClientFactory,
    opts: { version: string; tools?: ToolDefinition[] } = { version: '0.1.0' }
): McpServer {
    const server = new McpServer({ name: MCP_SERVER_NAME, version: opts.version }, { instructions: INSTRUCTIONS })
    for (const tool of opts.tools ?? TOOLS) {
        server.registerTool(
            tool.name,
            {
                title: tool.title,
                description: tool.description,
                inputSchema: tool.inputSchema,
                annotations: tool.annotations,
            },
            async (input: unknown) => {
                try {
                    const out = await tool.run(apiFor(tool.name), input as never)
                    return { content: [{ type: 'text' as const, text: text(out.result) }], isError: out.isError ?? false }
                } catch (err) {
                    const message =
                        err instanceof ApiError
                            ? `${err.message}${err.details ? `\n${text(err.details)}` : ''}`
                            : 'Something went wrong in AdminLife. Nothing was changed by this call unless it says otherwise.'
                    if (!(err instanceof ApiError)) console.error(`MCP tool ${tool.name} failed:`, err)
                    return { content: [{ type: 'text' as const, text: message }], isError: true }
                }
            }
        )
    }
    return server
}
