import { afterEach, describe, expect, it, vi } from 'vitest'

import { createApp } from '../src/app'
import { TradingError } from '../src/trading/errors'
import { expectPngIcons } from './helpers/icons'
import { createOAuthFixture, testConfig } from './helpers/oauth'
import { envelope, researchConfig } from './helpers/research'

const oauth = await createOAuthFixture()
const tradingOnlyToken = await oauth.sign({ sub: '42', scope: 'trade:read' })
const researchToken = await oauth.sign({
  sub: '99',
  scope: 'profile:read research:read trade:read',
})
const disposals: Array<() => void> = []

afterEach(() => {
  disposals.splice(0).forEach((dispose) => dispose())
})

function setup() {
  const fetch = vi.fn<typeof globalThis.fetch>()
  const exchange = vi.fn(async ({ scopes }: { scopes: readonly string[] }) => ({
    token: 'user-info-api-token',
    scopes,
    expiresAt: Date.now() + 300_000,
  }))
  const app = createApp({
    config: testConfig,
    fetch: oauth.fetch,
    tradingConfig: null,
    researchConfig,
    research: { fetch, exchange },
  })
  disposals.push(app.dispose)

  function rpc(method: string, params: Record<string, unknown> = {}, bearer = tradingOnlyToken) {
    return app.request('http://127.0.0.1/mcp', {
      method: 'POST',
      headers: {
        Host: '127.0.0.1',
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        Origin: 'http://localhost:6274',
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': '2026-07-28',
        'Mcp-Method': method,
        ...(typeof params.name === 'string' ? { 'Mcp-Name': params.name } : {}),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method,
        params: {
          ...params,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
  }

  async function call(args: Record<string, unknown> = {}, bearer = tradingOnlyToken) {
    const response = await rpc('tools/call', { name: 'tqx_user_info', arguments: args }, bearer)
    return { response, body: await response.json() }
  }

  return { fetch, exchange, rpc, call }
}

describe('User MCP tool (tqx_user_info)', () => {
  it('advertises tqx_user_info as a read-only profile tool with PNG icon', async () => {
    const s = setup()
    const body = await (await s.rpc('tools/list', {}, '')).json()
    const tool = body.result.tools.find((entry: { name: string }) => entry.name === 'tqx_user_info')
    expect(tool).toBeDefined()
    expectPngIcons(tool.icons)
    expect(tool['_meta']).toMatchObject({
      ui: { visibility: ['model'] },
      securitySchemes: [{ type: 'oauth2', scopes: [] }],
    })
    expect(tool.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    })
    expect(tool.inputSchema).toMatchObject({
      type: 'object',
      properties: {},
      additionalProperties: false,
    })
    expect(s.exchange).not.toHaveBeenCalled()
  })

  it('fetches uid, email, username, avatarUrl, and scopes via the profile exchange for a trading-only MCP token', async () => {
    const s = setup()
    s.fetch.mockResolvedValue(
      envelope({
        id: 42,
        email: 'trader@example.test',
        username: 'alice',
        avatarUrl: 'https://cdn.example.test/avatars/alice.png',
        phoneNumber: '13800138000',
        countryCode: '+86',
        language: 1,
        tradingLevel: 1,
        q1Score: 2,
        betaStatus: '1',
      }),
    )

    const { response, body } = await s.call({}, tradingOnlyToken)
    expect(response.status).toBe(200)
    expect(body.result.isError).toBeUndefined()
    expect(body.result.structuredContent).toEqual({
      uid: '42',
      email: 'trader@example.test',
      username: 'alice',
      avatarUrl: 'https://cdn.example.test/avatars/alice.png',
      scopes: ['trade:read'],
    })
    expect(JSON.parse(body.result.content[0].text)).toEqual(body.result.structuredContent)
    expect(s.exchange).toHaveBeenCalledWith({
      subjectToken: tradingOnlyToken,
      resource: researchConfig.resource,
      scopes: [],
    })
    expect(s.fetch).toHaveBeenCalledTimes(1)
    const [url, init] = s.fetch.mock.calls[0]!
    expect(String(url)).toBe(`${researchConfig.baseUrl}user/info`)
    expect(init?.method).toBe('GET')
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer user-info-api-token')
  })

  it('normalizes missing or null profile fields to null and strips sensitive upstream fields', async () => {
    const s = setup()
    s.fetch.mockResolvedValue(
      envelope({
        id: 99,
        username: 'phone_user',
        email: null,
        phoneNumber: '13900139000',
      }),
    )

    const { body } = await s.call({}, researchToken)
    expect(body.result.isError).toBeUndefined()
    expect(body.result.structuredContent).toEqual({
      uid: '99',
      email: null,
      username: 'phone_user',
      avatarUrl: null,
      scopes: ['profile:read', 'research:read', 'trade:read'],
    })
    expect(s.exchange).toHaveBeenCalledWith(expect.objectContaining({ scopes: ['profile:read'] }))
    expect(body.result.content[0].text).not.toContain('13900139000')
  })

  it('challenges insufficient profile scope with metadata fallback scopes', async () => {
    const s = setup()
    s.fetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          code: 'insufficient_scope',
          message: 'INSUFFICIENT_SCOPE',
          timestamp: Date.now(),
        }),
        {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    )

    const { body } = await s.call({}, tradingOnlyToken)
    expect(body.result.isError).toBe(true)
    expect(body.result['_meta']['mcp/www_authenticate'][0]).toContain('resource_metadata=')
  })

  it('challenges anonymous requests and returns inline OAuth challenge when exchange fails', async () => {
    const s = setup()
    const anonymous = await s.rpc('tools/call', { name: 'tqx_user_info', arguments: {} }, '')
    expect(anonymous.status).toBe(401)
    expect(s.exchange).not.toHaveBeenCalled()

    s.exchange.mockRejectedValueOnce(new TradingError('authorization', 'Session revoked'))
    const { response, body } = await s.call({}, tradingOnlyToken)
    expect(response.status).toBe(200)
    expect(body.result.isError).toBe(true)
    expect(body.result.structuredContent.error.code).toBe('AUTHORIZATION_REQUIRED')
    expect(body.result['_meta']['mcp/www_authenticate'][0]).toContain('resource_metadata=')
  })

  it('evicts cached scope-free token and retries once on upstream 401', async () => {
    const s = setup()
    s.exchange
      .mockResolvedValueOnce({
        token: 'stale-token',
        scopes: [],
        expiresAt: Date.now() + 300_000,
      })
      .mockResolvedValueOnce({
        token: 'fresh-token',
        scopes: [],
        expiresAt: Date.now() + 300_000,
      })
    s.fetch
      .mockResolvedValueOnce(new Response('unauthorized', { status: 401 }))
      .mockResolvedValueOnce(
        envelope({ id: 42, email: 'retry@example.test', username: 'bob', avatarUrl: null }),
      )

    const { body } = await s.call({}, tradingOnlyToken)
    expect(body.result.isError).toBeUndefined()
    expect(body.result.structuredContent).toEqual({
      uid: '42',
      email: 'retry@example.test',
      username: 'bob',
      avatarUrl: null,
      scopes: ['trade:read'],
    })
    expect(s.exchange).toHaveBeenCalledTimes(2)
    expect(s.fetch).toHaveBeenCalledTimes(2)
    expect(new Headers(s.fetch.mock.calls[1]![1]?.headers).get('Authorization')).toBe(
      'Bearer fresh-token',
    )
  })

  it.each([{}, { unexpected: true }, { id: 0, username: 'alice' }, { id: 999, username: 'other' }])(
    'rejects unrecognized or mismatched upstream user info payload: %j',
    async (payload) => {
      const s = setup()
      s.fetch.mockResolvedValueOnce(envelope(payload))

      const { response, body } = await s.call({}, tradingOnlyToken)
      expect(response.status).toBe(200)
      expect(body.result.isError).toBe(true)
      expect(body.result.structuredContent.error.code).toBe('INVALID_RESPONSE')
    },
  )

  it('rejects unexpected input arguments', async () => {
    const s = setup()
    const { body } = await s.call({ extra: 'nope' }, tradingOnlyToken)
    expect(body.result.isError).toBe(true)
    expect(body.result.content[0].text).toContain('Invalid arguments for tool tqx_user_info:')
    expect(s.exchange).not.toHaveBeenCalled()
  })
})
