/* Remote MCP over Streamable HTTP, for clients that run in someone else's cloud (Meta Muse,
   claude.ai connectors…) and therefore cannot spawn the stdio process on your machine.

   Stateless: every POST gets a fresh server + transport, so there is no session table to leak
   and any replica can answer. Still read-only — the same tools as stdio, nothing writes.

   Auth is one shared secret (MCP_TOKEN, at least 32 chars), accepted two ways because connector
   UIs differ in what they let you type:
     - Authorization: Bearer <token>      preferred: never ends up in an access log
     - <MCP_PATH>/<token>                 for UIs that only take a URL
   Without a valid token the server answers 401 before the MCP layer sees the request. */
import http from 'node:http'
import crypto from 'node:crypto'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { buildServer } from './server.js'

export const MIN_TOKEN_LENGTH = 32

function sameSecret(a, b) {
  // Hash first so the comparison is constant-time regardless of length.
  const ha = crypto.createHash('sha256').update(String(a)).digest()
  const hb = crypto.createHash('sha256').update(String(b)).digest()
  return crypto.timingSafeEqual(ha, hb)
}

function json(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers })
  res.end(JSON.stringify(body))
}

// JSON-RPC error shape, so an MCP client shows the message instead of a parse failure.
function rpcError(res, status, message, headers) {
  json(res, status, { jsonrpc: '2.0', error: { code: -32000, message }, id: null }, headers)
}

/** Which token a request presented, and whether it hit the MCP endpoint at all. */
export function readRequest(req, basePath) {
  const url = new URL(req.url, 'http://localhost')
  const p = url.pathname.replace(/\/+$/, '') || '/'
  let token = null
  const auth = req.headers.authorization || ''
  const m = /^Bearer\s+(.+)$/i.exec(auth)
  if (m) token = m[1].trim()
  if (p === basePath) return { mcp: true, token }
  if (p.startsWith(basePath + '/')) {
    const rest = p.slice(basePath.length + 1)
    if (rest && !rest.includes('/')) return { mcp: true, token: token || decodeURIComponent(rest) }
  }
  return { mcp: false, token }
}

export function createHandler({ token, path: basePath = '/mcp', log = () => {} }) {
  if (!token || token.length < MIN_TOKEN_LENGTH) {
    throw new Error(`MCP_TOKEN must be set and at least ${MIN_TOKEN_LENGTH} characters long (try: openssl rand -hex 32)`)
  }
  basePath = '/' + basePath.replace(/^\/+|\/+$/g, '')

  return async function handle(req, res) {
    const { mcp, token: given } = readRequest(req, basePath)

    if (!mcp) {
      if (req.method === 'GET' && new URL(req.url, 'http://localhost').pathname === '/health') {
        return json(res, 200, { ok: true })
      }
      return json(res, 404, { error: 'not found' })
    }

    if (!given || !sameSecret(given, token)) {
      log(`401 ${req.method} from ${req.headers['x-real-ip'] || req.socket.remoteAddress}`)
      return rpcError(res, 401, 'Unauthorized', { 'WWW-Authenticate': 'Bearer realm="opengym-mcp"' })
    }

    // Stateless mode has no standalone SSE stream and no sessions to delete.
    if (req.method !== 'POST') {
      return rpcError(res, 405, 'Method not allowed', { Allow: 'POST' })
    }

    const server = buildServer()
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    res.on('close', () => { transport.close(); server.close() })
    try {
      await server.connect(transport)
      await transport.handleRequest(req, res)
    } catch (err) {
      log(`500 ${err.message}`)
      if (!res.headersSent) rpcError(res, 500, 'Internal server error')
    }
  }
}

export function startHttp({
  port = Number(process.env.MCP_PORT) || 8787,
  host = process.env.MCP_HOST || '0.0.0.0',
  token = process.env.MCP_TOKEN,
  path = process.env.MCP_PATH || '/mcp'
} = {}) {
  const log = (msg) => console.error(`[opengym-mcp] ${msg}`)
  const handler = createHandler({ token, path, log })
  const srv = http.createServer(handler)
  srv.listen(port, host, () => log(`HTTP transport listening on ${host}:${port}${path}`))
  return srv
}
