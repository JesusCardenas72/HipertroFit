#!/usr/bin/env node
/* openGym MCP server. Two transports, same read-only tools:
   - stdio (default): the LLM client (Claude Desktop, Cursor, Muse Code…) spawns this process
     locally, talks JSON-RPC over stdin/stdout, tears it down when the session ends.
   - http (`--http` or MCP_TRANSPORT=http): a remote endpoint for cloud agents such as the
     Meta Muse app, which cannot spawn a local process. Needs MCP_TOKEN. See src/http.js. */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { buildServer } from './server.js'
import { init, getUser } from './state.js'
import { startHttp } from './http.js'

// Fail fast on bad config so a misnamed OPENGYM_DATA doesn't silently answer every call with
// the no-state sentinel. Always register every tool so the LLM sees the full list at
// handshake, even when state didn't resolve.
try {
  init()
  const u = getUser()
  console.error(`[opengym-mcp] serving profile ${u.name} (${u.id})`)
} catch (e) {
  console.error(`[opengym-mcp] ${e.message}`)
  // Don't exit — keep the tool listings up so the user sees a useful error after fixing their
  // env and restarting.
}

const useHttp = process.argv.includes('--http') || (process.env.MCP_TRANSPORT || '').toLowerCase() === 'http'

if (useHttp) {
  try {
    startHttp()
  } catch (e) {
    console.error(`[opengym-mcp] ${e.message}`)
    process.exit(1)
  }
} else {
  const transport = new StdioServerTransport()
  await buildServer().connect(transport)
  // Process stays alive serving JSON-RPC over stdio until the LLM client disconnects.
}
