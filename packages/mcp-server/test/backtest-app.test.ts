import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { createApp } from '../src/app'
import { TradingError } from '../src/trading/errors'
import {
  CHART_PREVIEW_MAX_POINTS,
  REPORT_META,
  SUMMARY_BUDGET,
} from '../src/research/backtest-report/contract'
import { REPORT_MIME, REPORT_URI, reportPath } from '../src/apps/qube/backtest/resource'
import { createOAuthFixture, testConfig } from './helpers/oauth'
import { chart, envelope, ID, RUN, researchConfig, run } from './helpers/research'

const oauth = await createOAuthFixture()
const readToken = await oauth.sign({ scope: 'research:read' })
const runToken = await oauth.sign({ scope: 'research:run' })
const disposals: Array<() => void> = []
const buildWebBaseUrl = 'https://ignored-build-web.example.test'
beforeAll(() => {
  execFileSync('bun', ['packages/mcp-server/scripts/build-backtest-app.ts'], {
    stdio: 'pipe',
    env: { ...process.env, NODE_ENV: 'production', TQX_WEB_BASE_URL: buildWebBaseUrl },
  })
})
afterEach(() => {
  disposals.splice(0).forEach((dispose) => dispose())
})

function setup(
  webBaseUrl = 'https://web.example.test',
  chartResponse: Record<string, unknown> = chart,
) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (url) => {
    const path = new URL(String(url)).pathname
    if (path.endsWith('/chart')) return envelope(chartResponse)
    if (path.endsWith(`/${RUN}`))
      return envelope({
        ...run('strategy'),
        title: 'Frozen report',
        market: 'us',
        parameters: { backtest: { init_balance: 1000 } },
      })
    if (path.endsWith('/strategies')) return envelope({ strategies: [], next_cursor: null })
    if (path.endsWith('/factors')) return envelope({ factors: [], next_cursor: null })
    return envelope({
      run_id: RUN,
      field: 'trades',
      offset: 0,
      limit: 5,
      total: 2,
      has_more: false,
      rows: [{ symbol: 'AAPL.US', price: '12.3456789', token: 'private' }],
    })
  })
  const exchange = vi.fn(async ({ scopes }: { scopes: readonly string[] }) => ({
    token: 'exchanged-secret',
    scopes,
    expiresAt: Date.now() + 300_000,
  }))
  const app = createApp({
    config: { ...testConfig, webBaseUrl },
    fetch: oauth.fetch,
    tradingConfig: null,
    researchConfig,
    research: { fetch, exchange },
  })
  disposals.push(app.dispose)
  async function rpc(
    method: string,
    params: Record<string, unknown> = {},
    bearer = readToken,
    apps = true,
    version = '2026-07-28',
  ) {
    const response = await app.request('http://127.0.0.1/mcp', {
      method: 'POST',
      headers: {
        Host: '127.0.0.1',
        Authorization: `Bearer ${bearer}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': version,
        ...(version === '2026-07-28'
          ? {
              'Mcp-Method': method,
              ...(typeof params.name === 'string'
                ? { 'Mcp-Name': params.name }
                : typeof params.uri === 'string'
                  ? { 'Mcp-Name': params.uri }
                  : {}),
            }
          : {}),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method,
        params: {
          ...params,
          ...(version === '2026-07-28'
            ? {
                _meta: {
                  'io.modelcontextprotocol/protocolVersion': version,
                  'io.modelcontextprotocol/clientCapabilities': apps
                    ? { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [REPORT_MIME] } } }
                    : {},
                },
              }
            : {}),
        },
      }),
    })
    const text = await response.text()
    const json = response.headers.get('Content-Type')?.includes('text/event-stream')
      ? text
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trim())
          .join('\n')
      : text
    return { response, body: JSON.parse(json) }
  }
  const call = (name: string, input: unknown, bearer = readToken, apps = true, version?: string) =>
    rpc('tools/call', { name, arguments: input }, bearer, apps, version)
  return { fetch, exchange, rpc, call }
}

describe('Qube MCP Apps integration', () => {
  it('advertises stable tools, exact URI, scopes and visibility for both host capabilities', async () => {
    const s = setup()
    const apps = (await s.rpc('tools/list')).body.result.tools
    const text = (await s.rpc('tools/list', {}, readToken, false)).body.result.tools
    expect(apps).toEqual(text)
    const view = apps.find((tool: { name: string }) => tool.name === 'tqx_open_backtest_view')
    expect(view['_meta'].ui).toEqual({ resourceUri: REPORT_URI, visibility: ['model', 'app'] })
    expect(view['_meta'].securitySchemes).toEqual([{ type: 'oauth2', scopes: ['research:read'] }])
    expect(view.inputSchema.required).toEqual(['type', 'runId'])
    expect(view.inputSchema.properties.type).toMatchObject({ const: 'qube' })
    expect(view.description).toContain('automatically')
    expect(view.description).toContain('submission response id')
    expect(view.description).toContain('The model always receives a JSON summary')
    expect(view.description).toContain('Do not call again merely because you received JSON')
    expect(
      view.outputSchema.properties.sections.properties.chart.properties.state.description,
    ).toContain('This is not the host UI rendering state')
    expect(apps.map((tool: { name: string }) => tool.name)).toEqual([
      'tqx_research_explore',
      'tqx_research_call',
      'tqx_open_backtest_view',
      'tqx_open_factor_analysis_view',
      'tqx_user_info',
    ])
    expect(
      apps.find((tool: { name: string }) => tool.name === 'tqx_research_call')['_meta'].ui,
    ).toEqual({ visibility: ['model', 'app'] })
    expect(
      apps.find((tool: { name: string }) => tool.name === 'tqx_research_call')['_meta'].ui,
    ).not.toHaveProperty('resourceUri')
    expect(s.exchange).not.toHaveBeenCalled()
  })
  it('returns an inline OAuth challenge when report loading loses authorization', async () => {
    const s = setup()
    s.exchange.mockRejectedValue(new TradingError('authorization', 'Authorization revoked'))
    const { response, body } = await s.call('tqx_open_backtest_view', { type: 'qube', runId: RUN })
    expect(response.status).toBe(200)
    expect(body.result.isError).toBe(true)
    expect(body.result.content).toHaveLength(1)
    expect(JSON.parse(body.result.content[0].text)).toEqual(body.result.structuredContent)
    const challenge = body.result['_meta']['mcp/www_authenticate'][0]
    expect(challenge).toContain('error="invalid_token"')
    expect(challenge).toContain('error_description=')
    expect(challenge).toContain('scope="research:read"')
    expect(challenge).toContain('resource_metadata=')
    expect(s.fetch).not.toHaveBeenCalled()
  })
  it.each(
    ['2025-11-25', '2026-07-28'].flatMap((version) =>
      [false, true].map((apps) => ({ version, apps })),
    ),
  )(
    'explains the summary without requiring model access to UI metadata ($version, Apps=$apps)',
    async ({ version, apps }) => {
      const s = setup()
      const { body } = await s.call(
        'tqx_open_backtest_view',
        { type: 'qube', runId: RUN },
        readToken,
        apps,
        version,
      )
      expect(body.result.isError).not.toBe(true)
      expect(body.result.structuredContent).toMatchObject({
        type: 'qube',
        runId: RUN,
        title: 'Frozen report',
        metrics: { sharpe: { value: 1.2 } },
        sections: { chart: { state: 'ready' } },
      })
      expect(body.result.structuredContent).not.toHaveProperty('chart')
      expect(JSON.parse(body.result.content[0].text)).toEqual(body.result.structuredContent)
      // Hosts may omit _meta from model context even while rendering its report.
      const modelResult = {
        content: body.result.content,
        structuredContent: body.result.structuredContent,
      }
      expect(modelResult.content).toHaveLength(2)
      expect(modelResult.content[1].type).toBe('text')
      const guidance = modelResult.content[1].text
      expect(guidance).toContain('including in MCP Apps hosts')
      expect(guidance).toContain('does not mean the report is missing')
      expect(guidance).toContain('ready does not confirm UI rendering')
      expect(guidance).toContain('Do not call again merely because you received JSON')
      expect(guidance).toContain('without asking for display confirmation')
      expect(guidance).toContain('never resubmit a backtest to repair display')
      expect(modelResult.structuredContent.chartPreview.points).toEqual(
        body.result['_meta'][REPORT_META].chart.points,
      )
      expect(body.result['_meta'][REPORT_META].chart.points).toHaveLength(1)
      expect(body.result['_meta'][REPORT_META].strategyUrl).toBe(
        `https://web.example.test/qube/strategies/${ID}`,
      )
      expect(body.result.structuredContent.strategyUrl).toBe(
        body.result['_meta'][REPORT_META].strategyUrl,
      )
      expect(JSON.stringify(body)).not.toMatch(/private-source|exchanged-secret|storage_path/)
      expect(s.fetch).toHaveBeenCalledTimes(2)
    },
  )
  it('bounds the strategy samples while preserving endpoint values and gaps', async () => {
    const points = Array.from({ length: 200 }, (_, index) => ({
      ts: new Date(Date.UTC(2025, 0, index + 1)).toISOString(),
      equity: index === 1 ? null : 1000 + index,
    }))
    const s = setup(undefined, { ...chart, points })
    const { body } = await s.call('tqx_open_backtest_view', { type: 'qube', runId: RUN })
    const preview = body.result.structuredContent.chartPreview
    expect(preview.points).toHaveLength(CHART_PREVIEW_MAX_POINTS)
    expect(preview.points[0]).toEqual(points[0])
    expect(preview.points.at(-1)).toEqual(points.at(-1))
    expect(preview.points[1].breakBefore).toBe(true)
    expect(preview.sampled).toBe(true)
    expect(new TextEncoder().encode(body.result.content[0].text).length).toBeLessThan(
      SUMMARY_BUDGET,
    )
    expect(body.result['_meta'][REPORT_META].chart.points).toHaveLength(points.length)
  })
  it('returns metrics with a chart error when the chart response fails validation', async () => {
    const s = setup(undefined, { ...chart, run_id: ID })
    const { body } = await s.call('tqx_open_backtest_view', { type: 'qube', runId: RUN })
    expect(body.result.structuredContent).toMatchObject({
      metrics: { sharpe: { value: 1.2 } },
      sections: { chart: { state: 'error', code: 'INVALID_RESPONSE' } },
    })
    expect(body.result.structuredContent).not.toHaveProperty('chartPreview')
    expect(body.result['_meta'][REPORT_META].chart).toBeNull()
  })
  it('rejects invalid inputs and scopes before token exchange', async () => {
    const s = setup()
    const invalid = await Promise.all(
      [{ runId: RUN }, { type: 'other', runId: RUN }, { type: 1, runId: RUN }].map((input) =>
        s.call('tqx_open_backtest_view', input),
      ),
    )
    for (const response of invalid) expect(response.body.result.isError).toBe(true)
    const forbidden = await s.call('tqx_open_backtest_view', { type: 'qube', runId: RUN }, runToken)
    expect(forbidden.response.status).toBe(403)
    expect(forbidden.response.headers.get('WWW-Authenticate')).toContain('research:read')
    const query = await s.call('tqx_research_call', {
      action: 'backtest.result.get',
      input: { runId: RUN, field: 'trades', limit: 501 },
    })
    expect(query.body.result.isError).toBe(true)
    expect(s.exchange).not.toHaveBeenCalled()
    expect(s.fetch).not.toHaveBeenCalled()
  })
  it('serves self-contained HTML with a runtime origin from the same build', async () => {
    const s = setup()
    const { body } = await s.rpc('resources/read', { uri: REPORT_URI })
    expect(body.error).toBeUndefined()
    const resource = body.result.contents[0]
    expect(resource).toMatchObject({
      uri: REPORT_URI,
      mimeType: REPORT_MIME,
      _meta: {
        ui: {
          prefersBorder: false,
          csp: { connectDomains: [], resourceDomains: [], frameDomains: [] },
        },
      },
    })
    expect(resource.text.includes('View details')).toBe(true)
    expect(resource.text.includes('Painted by TQX')).toBe(true)
    expect(resource.text).toContain('ui/initialize')
    const template = await readFile(reportPath, 'utf8')
    const runtimeMeta = '<meta name="tqx-web-base-url" content="https://web.example.test">'
    expect(template).not.toContain('name="tqx-web-base-url" content=')
    expect(resource.text).not.toContain(buildWebBaseUrl)
    expect(resource.text).toContain(runtimeMeta)
    expect(resource.text.replace(runtimeMeta + '\n', '')).toBe(template)
    const other = setup('https://uat.example.test')
    const otherRead = await other.rpc('resources/read', { uri: REPORT_URI })
    expect(otherRead.body.result.contents[0].text).toBe(
      resource.text.replace(
        runtimeMeta,
        '<meta name="tqx-web-base-url" content="https://uat.example.test">',
      ),
    )
    expect(resource.text).not.toMatch(
      /hk-loss|Synthetic instrument|Local fixture|exchanged-secret|script src=|APP_SCRIPT|__VUE_HMR_RUNTIME__|You are running a development build/,
    )
    expect(Buffer.byteLength(resource.text)).toBeLessThan(1_048_576)
    expect(s.fetch).not.toHaveBeenCalled()
    expect(s.exchange).not.toHaveBeenCalled()
    expect((await s.rpc('resources/read', { uri: REPORT_URI }, runToken)).response.status).toBe(403)
  })
  it('serves UI pagination through the unchanged public Research action', async () => {
    const s = setup()
    const { body } = await s.call('tqx_research_call', {
      action: 'backtest.result.get',
      input: { runId: RUN, field: 'trades', offset: 0, limit: 5 },
    })
    expect(body.result.isError).not.toBe(true)
    expect(body.result.structuredContent).toMatchObject({
      runId: RUN,
      field: 'trades',
      offset: 0,
      limit: 5,
      rows: [{ symbol: 'AAPL.US', price: '12.3456789' }],
    })
    expect(body.result['_meta']).not.toHaveProperty(REPORT_META)
    expect(JSON.parse(body.result.content[0].text)).toEqual(body.result.structuredContent)
    expect(s.fetch).toHaveBeenCalledTimes(1)
    expect(String(s.fetch.mock.calls[0]?.[0])).toContain('field=trades&offset=0&limit=5')
    for (const [, init] of s.fetch.mock.calls) expect(init?.method).toBe('GET')
    const forbidden = await s.call(
      'tqx_research_call',
      {
        action: 'backtest.result.get',
        input: { runId: RUN, field: 'trades' },
      },
      runToken,
    )
    expect(forbidden.response.status).toBe(403)
  })
  it('merges the UI resource exactly once into signed business pagination', async () => {
    const s = setup()
    s.fetch.mockImplementation(async (url) => {
      const target = new URL(String(url)),
        limit = Number(target.searchParams.get('limit'))
      if (target.pathname.endsWith('/factors')) return envelope({ factors: [], next_cursor: null })
      return envelope({
        strategies: target.searchParams.has('cursor')
          ? []
          : Array.from({ length: limit }, (_, i) => ({
              id: i === 0 ? ID : i.toString(16).padStart(24, '0'),
              title: `Strategy ${i}`,
            })),
        next_cursor: target.searchParams.has('cursor') ? null : 'next-page',
      })
    })
    const first = (await s.rpc('resources/list')).body.result
    expect(first.resources).toHaveLength(50)
    expect(first.resources[0].uri).toBe(REPORT_URI)
    expect(new URL(String(s.fetch.mock.calls[0]?.[0])).searchParams.get('limit')).toBe('48')
    const next = (await s.rpc('resources/list', { cursor: first.nextCursor })).body.result
    expect(next.resources).toEqual([])
    expect(next.nextCursor).toBeUndefined()
    const text = (await s.rpc('resources/list', {}, readToken, false)).body.result
    expect(text.resources.some((item: { uri: string }) => item.uri === REPORT_URI)).toBe(false)
  })
  it.each(['2025-03-26', '2025-06-18', '2025-11-25'])(
    'serves legacy stateless resources without assuming Apps support (%s)',
    async (version) => {
      const s = setup()
      const { response, body } = await s.rpc('resources/list', {}, readToken, true, version)
      expect(response.status).toBe(200)
      expect(body.result.resources).toEqual([])
      const read = await s.rpc('resources/read', { uri: REPORT_URI }, readToken, true, version)
      expect(read.response.status).toBe(200)
      expect(read.body.result.contents[0].mimeType).toBe(REPORT_MIME)
    },
  )
  it('documents automatic native reporting after successful same-run polling', async () => {
    const s = setup()
    const { body } = await s.call('tqx_research_explore', { action: 'strategy.backtest.submit' })
    expect(body.result.structuredContent.documentation).toContain(
      'automatically call tqx_open_backtest_view',
    )
    expect(body.result.structuredContent.documentation).toContain('never resubmit')
    expect(body.result.structuredContent.documentation).toContain(
      'Do not call again merely because you received JSON',
    )
  })
})
