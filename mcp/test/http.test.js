// HTTP transport: token gate, path-token fallback, and a real MCP round trip
// (initialize → tools/list → tools/call) against the demo state.
import { describe, beforeAll, afterAll, test, expect } from 'vitest'
import http from 'node:http'
import { createHandler, readRequest, MIN_TOKEN_LENGTH } from '../src/http.js'
import { _seedStateForTests } from '../src/state.js'
import { buildDemoState } from '../../frontend/src/lib/demoSeed.js'
import { TOOLS } from '../src/tools.js'

const TOKEN = 'a'.repeat(MIN_TOKEN_LENGTH) + 'secret'
let srv, base

beforeAll(async () => {
  _seedStateForTests(buildDemoState())
  srv = http.createServer(createHandler({ token: TOKEN, path: '/mcp' }))
  await new Promise(r => srv.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${srv.address().port}`
})
afterAll(() => new Promise(r => srv.close(r)))

const HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }

function rpc(path, body, headers = {}) {
  return fetch(base + path, { method: 'POST', headers: { ...HEADERS, ...headers }, body: JSON.stringify(body) })
}

const INIT = {
  jsonrpc: '2.0', id: 1, method: 'initialize',
  params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '0' } }
}

describe('createHandler config', () => {
  test('refuses a missing or short token', () => {
    expect(() => createHandler({ token: '' })).toThrow(/MCP_TOKEN/)
    expect(() => createHandler({ token: 'short' })).toThrow(/MCP_TOKEN/)
  })
})

describe('readRequest', () => {
  const req = (url, auth) => ({ url, headers: auth ? { authorization: auth } : {} })
  test('bearer header on the base path', () => {
    expect(readRequest(req('/mcp', 'Bearer xyz'), '/mcp')).toEqual({ mcp: true, token: 'xyz' })
  })
  test('token in the path', () => {
    expect(readRequest(req('/mcp/xyz'), '/mcp')).toEqual({ mcp: true, token: 'xyz' })
  })
  test('other paths are not the endpoint', () => {
    expect(readRequest(req('/mcpx'), '/mcp').mcp).toBe(false)
    expect(readRequest(req('/mcp/a/b'), '/mcp').mcp).toBe(false)
  })
})

describe('auth', () => {
  test('401 without a token', async () => {
    const r = await rpc('/mcp', INIT)
    expect(r.status).toBe(401)
    expect(r.headers.get('www-authenticate')).toMatch(/Bearer/)
  })
  test('401 with a wrong token', async () => {
    const r = await rpc('/mcp', INIT, { Authorization: 'Bearer ' + 'b'.repeat(40) })
    expect(r.status).toBe(401)
    expect((await rpc('/mcp/' + 'b'.repeat(40), INIT)).status).toBe(401)
  })
  test('health needs no token, unknown paths 404', async () => {
    expect((await fetch(base + '/health')).status).toBe(200)
    expect((await fetch(base + '/elsewhere')).status).toBe(404)
  })
  test('GET on the endpoint is 405 (stateless, no SSE stream)', async () => {
    const r = await fetch(base + '/mcp', { headers: { Authorization: 'Bearer ' + TOKEN, Accept: 'text/event-stream' } })
    expect(r.status).toBe(405)
  })
})

describe('MCP round trip', () => {
  test('initialize with the bearer header', async () => {
    const r = await rpc('/mcp', INIT, { Authorization: 'Bearer ' + TOKEN })
    expect(r.status).toBe(200)
    const body = await r.json()
    expect(body.result.serverInfo.name).toBe('opengym')
  })

  test('tools/list with the path token lists every tool', async () => {
    const r = await rpc('/mcp/' + TOKEN, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
    expect(r.status).toBe(200)
    const names = (await r.json()).result.tools.map(t => t.name).sort()
    expect(names).toEqual(TOOLS.map(t => t.name).sort())
  })

  test('tools/call returns the profile', async () => {
    const r = await rpc('/mcp', {
      jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: TOOLS[0].name, arguments: {} }
    }, { Authorization: 'Bearer ' + TOKEN })
    expect(r.status).toBe(200)
    const body = await r.json()
    expect(body.result.content[0].type).toBe('text')
  })
})
