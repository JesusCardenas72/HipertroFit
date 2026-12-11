/* Builds the MCP server with every tool registered. Shared by the stdio entry (one server for
   the whole process) and the HTTP entry (a fresh server per request, stateless). */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { TOOLS } from './tools.js'

export const SERVER_INFO = { name: 'opengym', version: '0.2.0' }

export function buildServer() {
  const server = new McpServer(SERVER_INFO)
  for (const t of TOOLS) {
    server.tool(
      t.name,
      t.description,
      t.schema,
      async (params) => {
        try {
          const result = t.handler(params || {})
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] }
        } catch (err) {
          const code = err.code || 'ERROR'
          return {
            isError: true,
            content: [{ type: 'text', text: `${code}: ${err.message}` }]
          }
        }
      }
    )
  }
  return server
}
