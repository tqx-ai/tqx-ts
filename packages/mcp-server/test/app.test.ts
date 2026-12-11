import {
  CLIENT_CAPABILITIES_META_KEY,
  PROTOCOL_VERSION_META_KEY,
} from '@modelcontextprotocol/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { version } from '../package.json'
import { createApp } from '../src/app'
import { createOAuthFixture, testConfig } from './helpers/oauth'
import { expectPngIcons } from './helpers/icons'
import { researchConfig } from './helpers/research'

const oauth = await createOAuthFixture()
const accessToken = await oauth.sign()
const disposals: Array<() => void> = []

afterEach(() => {
  disposals.splice(0).forEach((dispose) => dispose())
})

function testApp(options: Parameters<typeof createApp>[0] = {}) {
  const app = createApp({ config: testConfig, fetch: oauth.fetch, ...options })
  disposals.push(app.dispose)
  return app
}

type ProtocolVersion = '2025-11-25' | '2026-07-28'

function request(
  app: ReturnType<typeof createApp>,
  protocolVersion: ProtocolVersion,
  method: string,
  params: Record<string, unknown>,
  id: number | undefined,
) {
  const modern = protocolVersion === '2026-07-28'
  return app.request('http://127.0.0.1/mcp', {
    method: 'POST',
    headers: {
      Host: '127.0.0.1',
      Authorization: `Bearer ${accessToken}`,
      ...(method === 'initialize' ? {} : { 'MCP-Protocol-Version': protocolVersion }),
      ...(modern ? { 'Mcp-Method': method } : {}),
      ...(modern && typeof params.name === 'string' ? { 'Mcp-Name': params.name } : {}),
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id,
      method,
      params: {
        ...params,
        ...(modern
          ? {
              _meta: {
                [PROTOCOL_VERSION_META_KEY]: protocolVersion,
                [CLIENT_CAPABILITIES_META_KEY]: {},
              },
            }
          : {}),
      },
    }),
  })
}

async function readResponse(response: Response, protocolVersion: ProtocolVersion) {
  expect(response.status).toBe(200)
  const text = await response.text()
  // The stateless legacy transport replies with one JSON-RPC message in an SSE event.
  const data = response.headers.get('Content-Type')?.includes('text/event-stream')
    ? text
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice('data:'.length).trimStart())
        .join('\n')
    : text
  const body = JSON.parse(data)
  expect(body).toMatchObject({ jsonrpc: '2.0', id: 1 })
  if (body.result) {
    if (protocolVersion === '2026-07-28') {
      expect(body.result.resultType).toBe('complete')
    } else {
      expect(body.result).not.toHaveProperty('resultType')
    }
  }
  return body
}

describe('MCP server', () => {
  it('serves a health check', async () => {
    const response = await testApp().request('http://127.0.0.1/healthz', {
      headers: { Host: '127.0.0.1' },
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ok' })
  })

  it('serves public Markdown setup guides with the configured MCP resource URL', async () => {
    const app = createApp({
      config: { ...testConfig, webBaseUrl: 'https://web.example.test' },
      verifier: {
        verifyAccessToken: () => {
          throw new Error('Public setup documentation should not authenticate')
        },
      },
    })
    const base = 'http://127.0.0.1/mcp/'
    const readGuide = (path: string, method = 'GET') =>
      app.request(new URL(path, base), { method, headers: { Host: '127.0.0.1' } })
    const response = await readGuide('setup.md')
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('text/markdown; charset=utf-8')
    expect(response.headers.has('WWW-Authenticate')).toBe(false)
    const index = await response.text()
    const expectedPluginUrl = `${testConfig.resourceUrl}/plugins/claude.zip`
    expect(index).toContain(testConfig.resourceUrl)
    expect(index).toContain(expectedPluginUrl)
    expect(index).toContain(`${testConfig.resourceUrl}/plugins/antigravity.zip`)
    expect(index).toContain(
      `curl -fsSL '${testConfig.resourceUrl}/plugins/antigravity.zip' -o tqx-antigravity.zip`,
    )
    expect(index).toContain('agy plugin install ./tqx-antigravity-plugin')
    expect(index).toContain('### ChatGPT Work')
    expect(index).toContain(`[tqx-chatgpt.zip](${testConfig.resourceUrl}/plugins/chatgpt.zip)`)
    expect(index).not.toContain('https://web.example.test/mcp')
    expect(index).not.toMatch(/\{\{[A-Z0-9_]+\}\}/)

    const links = Array.from(index.matchAll(/\]\((\.\/setup\/[^)]+\.md)\)/g), (match) => match[1]!)
    expect(links).toEqual([
      './setup/codex.md',
      './setup/claude-code.md',
      './setup/claude-desktop.md',
      './setup/generic.md',
    ])
    await Promise.all(
      links.map(async (link) => {
        const guide = await readGuide(link)
        expect(guide.status).toBe(200)
        expect(guide.headers.get('Content-Type')).toBe('text/markdown; charset=utf-8')
        const body = await guide.text()
        expect(body).toContain(testConfig.resourceUrl)
        expect(body).not.toMatch(/\{\{[A-Z0-9_]+\}\}/)
        if (link === './setup/claude-desktop.md' || link === './setup/claude-code.md') {
          expect(body).toContain(expectedPluginUrl)
        }
      }),
    )

    const head = await readGuide('setup.md', 'HEAD')
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')
    expect((await readGuide('setup')).status).toBe(404)
    expect((await readGuide('setup/unknown.md')).status).toBe(404)
    expect((await readGuide('setup.md', 'POST')).status).toBe(404)
  })
})

describe.each<ProtocolVersion>(['2025-11-25', '2026-07-28'])('MCP %s', (protocolVersion) => {
  let app: ReturnType<typeof createApp>
  let initialization: Awaited<ReturnType<typeof readResponse>>

  function call(method: string, params: Record<string, unknown> = {}) {
    return request(app, protocolVersion, method, params, 1)
  }

  beforeEach(async () => {
    app = testApp()
    if (protocolVersion === '2025-11-25') {
      initialization = await readResponse(
        await call('initialize', {
          protocolVersion,
          capabilities: {},
          clientInfo: { name: 'tqx-mcp-test', version: '1.0.0' },
        }),
        protocolVersion,
      )
      const notification = await request(
        app,
        protocolVersion,
        'notifications/initialized',
        {},
        undefined,
      )
      expect(notification.status).toBe(202)
      expect(await notification.text()).toBe('')
    }
  })

  it('discovers the server version and tool capability using the protocol lifecycle', async () => {
    const serverInfo = { name: '@tqx-ai/mcp-server', version }
    if (protocolVersion === '2025-11-25') {
      expectPngIcons(initialization.result.serverInfo.icons)
      expect(initialization.result.capabilities).not.toHaveProperty('prompts')
      expect(initialization).toMatchObject({
        result: {
          protocolVersion,
          capabilities: {
            tools: {},
            resources: {},
            extensions: { 'io.modelcontextprotocol/skills': { directoryRead: true } },
          },
          serverInfo,
        },
      })
    } else {
      // Modern clients discover directly without an initialize handshake.
      const body = await readResponse(await call('server/discover'), protocolVersion)
      expectPngIcons(body.result['_meta']['io.modelcontextprotocol/serverInfo'].icons)
      expect(body.result.capabilities).not.toHaveProperty('prompts')
      expect(body).toMatchObject({
        result: {
          supportedVersions: [protocolVersion],
          capabilities: {
            tools: {},
            resources: {},
            extensions: { 'io.modelcontextprotocol/skills': { directoryRead: true } },
          },
          ttlMs: 5 * 60 * 1000,
          cacheScope: 'private',
          _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo },
        },
      })
    }
  })

  it('advertises empty tools without configured runtimes and honors cache hints', async () => {
    const response = await call('tools/list')

    const body = await readResponse(response, protocolVersion)
    expect(body).toMatchObject({
      result: {
        tools: [],
      },
    })
    if (protocolVersion === '2026-07-28') {
      expect(body.result).toMatchObject({ ttlMs: 5 * 60 * 1000, cacheScope: 'public' })
    } else {
      expect(body.result).not.toHaveProperty('ttlMs')
      expect(body.result).not.toHaveProperty('cacheScope')
    }
  })

  it('advertises real tools with PNG icons and omits tqx_ping', async () => {
    const researchApp = testApp({ tradingConfig: null, researchConfig })
    const response = await request(researchApp, protocolVersion, 'tools/list', {}, 1)

    const body = await readResponse(response, protocolVersion)
    const tools = body.result.tools as Array<{
      name: string
      icons?: Parameters<typeof expectPngIcons>[0]
    }>
    expect(tools.map((tool) => tool.name)).not.toContain('tqx_ping')
    const explore = tools.find((tool) => tool.name === 'tqx_research_explore')
    expect(explore).toBeDefined()
    expectPngIcons(explore!.icons!)
  })

  it('handles concurrent tool calls independently for each caller', async () => {
    const researchApp = testApp({ tradingConfig: null, researchConfig })
    const actions = ['factor.analysis.result.get', 'backtest.result.get', 'backtest.chart.get']
    const responses = await Promise.all(
      actions.map(async (action) => {
        const response = await request(
          researchApp,
          protocolVersion,
          'tools/call',
          { name: 'tqx_research_explore', arguments: { action } },
          1,
        )
        return readResponse(response, protocolVersion)
      }),
    )

    responses.forEach((response, index) => {
      expect(response).toMatchObject({
        result: { structuredContent: { action: actions[index] } },
      })
    })
  })

  it.each([{ action: 42 }, { action: null }, { action: '' }, { unexpected: true }])(
    'rejects invalid tqx_research_explore arguments: %j',
    async (args) => {
      const researchApp = testApp({ tradingConfig: null, researchConfig })
      const response = await request(
        researchApp,
        protocolVersion,
        'tools/call',
        { name: 'tqx_research_explore', arguments: args },
        1,
      )

      expect(await readResponse(response, protocolVersion)).toMatchObject({
        result: {
          isError: true,
          content: [
            {
              type: 'text',
              text: expect.stringContaining('Invalid arguments for tool tqx_research_explore:'),
            },
          ],
        },
      })
    },
  )

  it('rejects unknown tools', async () => {
    const response = await call('tools/call', { name: 'unknown', arguments: {} })

    expect(await readResponse(response, protocolVersion)).toMatchObject({ error: { code: -32602 } })
  })
})
