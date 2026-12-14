import type { McpServerFactory } from '@modelcontextprotocol/server'
import { McpServer, requireScopes } from '@modelcontextprotocol/server'
import { toStandardJsonSchema } from '@valibot/to-json-schema'
import * as v from 'valibot'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createApp } from '../src/app'
import { createServer } from '../src/server'
import { createOAuthFixture, testConfig } from './helpers/oauth'
import { researchConfig } from './helpers/research'

const oauth = await createOAuthFixture()
const token = await oauth.sign()
const disposals: Array<() => void> = []

afterEach(() => {
  disposals.splice(0).forEach((dispose) => dispose())
})

function call(
  app: ReturnType<typeof createApp>,
  authorization?: string,
  tool = 'tqx_research_explore',
  url = 'http://127.0.0.1/mcp',
  args: Record<string, unknown> = {},
) {
  return app.request(url, {
    method: 'POST',
    headers: {
      Host: '127.0.0.1',
      Origin: 'http://localhost:6274',
      ...(authorization ? { Authorization: authorization } : {}),
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2026-07-28',
      'Mcp-Method': 'tools/call',
      'Mcp-Name': tool,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: tool,
        arguments: args,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  })
}

function discovery(
  app: ReturnType<typeof createApp>,
  method: string,
  {
    modern = false,
    authorization,
    path = '/mcp',
  }: { modern?: boolean; authorization?: string; path?: string } = {},
) {
  return app.request(`http://127.0.0.1${path}`, {
    method: 'POST',
    headers: {
      Host: '127.0.0.1',
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(authorization !== undefined ? { Authorization: authorization } : {}),
      ...(modern ? { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': method } : {}),
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      ...(method === 'notifications/initialized' ? {} : { id: 1 }),
      method,
      params:
        method === 'initialize'
          ? {
              protocolVersion: '2025-11-25',
              capabilities: {},
              clientInfo: { name: 'anonymous-test', version: '1.0.0' },
            }
          : modern
            ? {
                _meta: {
                  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
                  'io.modelcontextprotocol/clientCapabilities': {},
                },
              }
            : {},
    }),
  })
}

describe('authenticated MCP requests', () => {
  it('challenges discovery on /mcp/oauth and accepts canonical MCP tokens', async () => {
    const app = createApp({ config: testConfig, fetch: oauth.fetch, skills: null })
    disposals.push(app.dispose)
    const path = '/mcp/oauth'
    const metadata = 'https://mcp.example.test/.well-known/oauth-protected-resource/mcp/oauth'
    await Promise.all(
      ['initialize', 'notifications/initialized', 'ping', 'server/discover', 'tools/list'].map(
        async (method) => {
          const modern = method === 'server/discover' || method === 'tools/list'
          const challenge = await discovery(app, method, { path, modern })
          expect(challenge.status).toBe(401)
          expect(challenge.headers.get('WWW-Authenticate')).toContain(
            `resource_metadata="${metadata}"`,
          )
          expect(challenge.headers.get('Cache-Control')).toBe('no-store')
          const retry = await discovery(app, method, {
            path,
            modern,
            authorization: `Bearer ${token}`,
          })
          if (method === 'notifications/initialized') {
            expect(retry.status).toBe(202)
          } else {
            expect(retry.status).toBe(200)
            expect(await retry.text()).toContain('"result"')
          }
        },
      ),
    )
  })

  it.each([
    ['', '/mcp/oauth'],
    ['/mcp', '/mcp/oauth'],
    ['/server/mcp', '/server/mcp/oauth'],
  ])('matches metadata to each public transport for resource path "%s"', async (base, alias) => {
    const origin = 'https://mcp.example.test'
    const config = { ...testConfig, resourceUrl: origin + base }
    const app = createApp({ config, fetch: oauth.fetch, skills: null })
    disposals.push(app.dispose)
    await Promise.all(
      [
        ['/mcp', base],
        ['/mcp/oauth', alias],
      ].map(async ([path, external]) => {
        const url = `${origin}/.well-known/oauth-protected-resource${external}`
        const challenge = await discovery(app, 'initialize', {
          path,
          authorization: 'Basic invalid',
        })
        expect(challenge.status).toBe(401)
        expect(challenge.headers.get('WWW-Authenticate')).toContain(`resource_metadata="${url}"`)
        const response = await app.request(url, { headers: { Host: 'mcp.example.test' } })
        expect(response.status).toBe(200)
        expect(await response.json()).toMatchObject({
          resource: origin + external,
          authorization_servers: [config.issuer],
        })
      }),
    )
  })

  it('allows an anonymous legacy handshake and tool listing, then challenges execution', async () => {
    const verifier = { verifyAccessToken: vi.fn() }
    const app = createApp({ config: testConfig, verifier })
    async function expectDiscovery(method: string, status = 200) {
      const response = await discovery(app, method)
      expect(response.status).toBe(status)
      expect(response.headers.has('WWW-Authenticate')).toBe(false)
      expect(response.headers.get('Cache-Control')).toBe('no-store')
      await response.text()
    }
    await expectDiscovery('initialize')
    await expectDiscovery('notifications/initialized', 202)
    await expectDiscovery('tools/list')
    await expectDiscovery('ping')
    expect(verifier.verifyAccessToken).not.toHaveBeenCalled()
    expect((await call(app)).status).toBe(401)
  })

  it('allows anonymous modern discovery with the same tool catalog as an authenticated client', async () => {
    const app = createApp({
      config: testConfig,
      fetch: oauth.fetch,
      tradingConfig: null,
      researchConfig,
    })
    disposals.push(app.dispose)
    const discover = await discovery(app, 'server/discover', { modern: true })
    expect(discover.status).toBe(200)
    expect((await discover.json()).result.capabilities).toHaveProperty('tools')
    const anonymous = await discovery(app, 'tools/list', { modern: true })
    const authenticated = await discovery(app, 'tools/list', {
      modern: true,
      authorization: `Bearer ${token}`,
    })
    expect(anonymous.status).toBe(200)
    expect(authenticated.status).toBe(200)
    const anonymousTools = (await anonymous.json()).result.tools
    expect(anonymousTools.length).toBeGreaterThan(0)
    expect(anonymousTools).toEqual((await authenticated.json()).result.tools)
    expect((await call(app)).status).toBe(401)
    expect((await call(app, `Bearer ${token}`)).status).toBe(200)
  })

  it.each(['Basic abc', 'Bearer invalid', ''])(
    'does not ignore credentials supplied during discovery: %j',
    async (authorization) => {
      const factory = vi.fn<McpServerFactory>(createServer)
      const app = createApp({ config: testConfig, fetch: oauth.fetch, serverFactory: factory })
      const response = await discovery(app, 'tools/list', { modern: true, authorization })
      expect(response.status).toBe(401)
      expect(factory).not.toHaveBeenCalled()
    },
  )

  it.each(['tools/call', 'resources/list', 'resources/read', 'prompts/get', 'skills/get'])(
    'does not let a forged discovery header expose %s',
    async (method) => {
      const factory = vi.fn<McpServerFactory>(createServer)
      const app = createApp({ config: testConfig, fetch: oauth.fetch, serverFactory: factory })
      const response = await app.request('http://127.0.0.1/mcp', {
        method: 'POST',
        headers: {
          Host: '127.0.0.1',
          'Content-Type': 'application/json',
          'Mcp-Method': 'tools/list',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: {} }),
      })
      expect(response.status).toBe(401)
      expect(factory).not.toHaveBeenCalled()
    },
  )

  it('does not exempt batches containing discovery and execution from authentication', async () => {
    const factory = vi.fn<McpServerFactory>(createServer)
    const app = createApp({ config: testConfig, fetch: oauth.fetch, serverFactory: factory })
    const response = await app.request('http://127.0.0.1/mcp', {
      method: 'POST',
      headers: { Host: '127.0.0.1', 'Content-Type': 'application/json' },
      body: JSON.stringify([
        { jsonrpc: '2.0', id: 1, method: 'tools/list' },
        { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'tqx_research_explore' } },
      ]),
    })
    expect(response.status).toBe(401)
    expect(factory).not.toHaveBeenCalled()
  })

  it.each([
    undefined,
    'Basic abc',
    'Bearer not-a-jwt',
    `Bearer ${token}, Bearer other`,
    `Bearer ${token} extra`,
  ])('rejects missing or ambiguous credentials before creating a server', async (authorization) => {
    const factory = vi.fn<McpServerFactory>(createServer)
    const app = createApp({ config: testConfig, fetch: oauth.fetch, serverFactory: factory })
    const response = await call(app, authorization)
    expect(response.status).toBe(401)
    expect(response.headers.get('WWW-Authenticate')).toContain('resource_metadata=')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:6274')
    expect(factory).not.toHaveBeenCalled()
  })

  it('does not accept a query parameter or a session header as credentials', async () => {
    const app = createApp({ config: testConfig, fetch: oauth.fetch })
    const response = await call(
      app,
      undefined,
      'tqx_research_explore',
      `http://127.0.0.1/mcp?access_token=${token}`,
    )
    expect(response.status).toBe(401)
    expect(await response.text()).not.toContain(token)
    const session = await app.request('http://127.0.0.1/mcp', {
      headers: { Host: '127.0.0.1', 'Mcp-Session-Id': 'session-123' },
    })
    expect(session.status).toBe(401)
  })

  it('passes each verified identity into its own request factory', async () => {
    const factory = vi.fn<McpServerFactory>((context) => {
      const server = createServer(context)
      server.registerTool('echo', {}, async () => ({ content: [{ type: 'text', text: 'ok' }] }))
      return server
    })
    const app = createApp({ config: testConfig, fetch: oauth.fetch, serverFactory: factory })
    const users = ['alice', 'bob', 'carol']
    const responses = await Promise.all(
      users.map(async (sub) => {
        const accessToken = await oauth.sign({ sub, client_id: `${sub}-client`, jti: `${sub}-jti` })
        return call(app, `Bearer ${accessToken}`, 'echo')
      }),
    )
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200])
    const identities = factory.mock.calls.map(([context]) => context!.authInfo!)
    expect(
      identities.map((auth) => `${auth.extra?.sub}:${auth.clientId}:${auth.extra?.jti}`).toSorted(),
    ).toEqual([
      'alice:alice-client:alice-jti',
      'bob:bob-client:bob-jti',
      'carol:carol-client:carol-jti',
    ])
    identities.forEach((auth) =>
      expect(auth.resourceMetadataUrl).toBe(
        'https://mcp.example.test/.well-known/oauth-protected-resource/mcp',
      ),
    )
  })

  it('returns the SDK scope challenge before invoking a protected tool', async () => {
    const execute = vi.fn(async () => ({ content: [{ type: 'text' as const, text: 'ok' }] }))
    const app = createApp({
      config: testConfig,
      fetch: oauth.fetch,
      serverFactory: () => {
        const server = new McpServer({ name: 'scope-test', version: '1.0.0' })
        server.registerTool(
          'protected',
          {
            inputSchema: toStandardJsonSchema(v.object({ name: v.string() })),
            scopeChallenge: requireScopes('research:run'),
          },
          execute,
        )
        return server
      },
    })
    const response = await call(app, `Bearer ${token}`, 'protected', undefined, { name: 'world' })
    expect(response.status).toBe(403)
    expect(response.headers.get('WWW-Authenticate')).toContain('error="insufficient_scope"')
    expect(response.headers.get('WWW-Authenticate')).toContain('scope="research:run"')
    expect(response.headers.get('WWW-Authenticate')).toContain('resource_metadata=')
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:6274')
    expect(execute).not.toHaveBeenCalled()
    const authorized = await call(
      app,
      `Bearer ${await oauth.sign({ scope: 'research:read research:run' })}`,
      'protected',
      undefined,
      { name: 'world' },
    )
    expect(authorized.status).toBe(200)
    expect(execute).toHaveBeenCalledTimes(1)
  })
})
