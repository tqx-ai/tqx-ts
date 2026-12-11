import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { createApp } from '../src/app'
import { TradingError } from '../src/trading/errors'
import {
  FACTOR_CHART_PREVIEW_MAX_POINTS,
  FACTOR_REPORT_META,
  FACTOR_SUMMARY_BUDGET,
} from '../src/research/factor-report/contract'
import {
  FACTOR_REPORT_MIME,
  FACTOR_REPORT_URI,
  factorReportPath,
} from '../src/apps/qube/factor/resource'
import { createOAuthFixture, testConfig } from './helpers/oauth'
import { envelope, ID, RUN, researchConfig, run } from './helpers/research'

const oauth = await createOAuthFixture()
const readToken = await oauth.sign({ scope: 'research:read' })
const runToken = await oauth.sign({ scope: 'research:run' })
const disposals: Array<() => void> = []
const buildWebBaseUrl = 'https://ignored-build-web.example.test'

beforeAll(() => {
  execFileSync('bun', ['run', '--cwd', 'packages/mcp-server', 'build:ui'], {
    stdio: 'pipe',
    env: { ...process.env, NODE_ENV: 'production', TQX_WEB_BASE_URL: buildWebBaseUrl },
  })
})

afterEach(() => {
  disposals.splice(0).forEach((dispose) => dispose())
})

function factorReturnChart(count = 6) {
  const dates = Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10),
  )
  return {
    return_chart: {
      x: [{ data: dates }],
      y: [
        { name: 'group_1', data: dates.map((_, i) => Number((-0.01 * i).toFixed(4))) },
        { name: 'group_5', data: dates.map((_, i) => Number((0.02 * i).toFixed(4))) },
        { name: 'long_short', data: dates.map((_, i) => Number((0.03 * i).toFixed(4))) },
      ],
    },
  }
}

function setup(webBaseUrl = 'https://web.example.test', rawOverride: Record<string, unknown> = {}) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (url) => {
    const path = new URL(String(url)).pathname
    if (path.endsWith(`/${RUN}`))
      return envelope({
        ...run('factor'),
        title: 'Dual-MA standardized spread',
        market: 'us',
        params: {
          period_start: '2025-01-01',
          period_end: '2025-06-30',
          adjustment_cycle: 1,
          group_number: 5,
          factor_direction: 1,
          stock_pool: 'SP500',
        },
        metrics: {
          total_return: '19.23%',
          annual_return: 0.1003,
          max_drawdown: 0.2881,
          sharpe: 0.3456,
          rank_ic_mean: -0.0074,
        },
        results: {
          factor_data: [
            { indicator: 'factor.series.IC_mean', factor_value: 0.003 },
            { indicator: 'IC_IR', factor_value: 0.0121 },
            { indicator: 'monotonicity', factor_value: 0.9 },
          ],
          return_chart: factorReturnChart(),
        },
        ...rawOverride,
      })
    if (path.endsWith('/strategies')) return envelope({ strategies: [], next_cursor: null })
    if (path.endsWith('/factors')) return envelope({ factors: [], next_cursor: null })
    return envelope({})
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
    demoPing: false,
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
                    ? {
                        extensions: {
                          'io.modelcontextprotocol/ui': { mimeTypes: [FACTOR_REPORT_MIME] },
                        },
                      }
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

describe('Qube Factor Analysis MCP App integration', () => {
  it('advertises tqx_open_factor_analysis_view with exact URI, scopes and visibility', async () => {
    const s = setup()
    const tools = (await s.rpc('tools/list')).body.result.tools
    const view = tools.find(
      (tool: { name: string }) => tool.name === 'tqx_open_factor_analysis_view',
    )
    expect(view['_meta'].ui).toEqual({
      resourceUri: FACTOR_REPORT_URI,
      visibility: ['model', 'app'],
    })
    expect(view['_meta'].securitySchemes).toEqual([{ type: 'oauth2', scopes: ['research:read'] }])
    expect(view.inputSchema.required).toEqual(['type', 'analysisId'])
    expect(view.inputSchema.properties.type).toMatchObject({ const: 'qube' })
    expect(view.description).toContain('automatically')
    expect(view.description).toContain('submission response id')
    expect(s.exchange).not.toHaveBeenCalled()
  })

  it('returns an inline OAuth challenge when factor report loading loses authorization', async () => {
    const s = setup()
    s.exchange.mockRejectedValue(new TradingError('authorization', 'Authorization revoked'))
    const { response, body } = await s.call('tqx_open_factor_analysis_view', {
      type: 'qube',
      analysisId: RUN,
    })
    expect(response.status).toBe(200)
    expect(body.result.isError).toBe(true)
    const challenge = body.result['_meta']['mcp/www_authenticate'][0]
    expect(challenge).toContain('scope="research:read"')
    expect(s.fetch).not.toHaveBeenCalled()
  })

  it('returns bounded summary, direct analysis URL, and full group chart in _meta', async () => {
    const s = setup()
    const { body } = await s.call('tqx_open_factor_analysis_view', {
      type: 'qube',
      analysisId: RUN,
    })
    expect(body.result.isError).not.toBe(true)
    const expectedUrl = `https://web.example.test/qube/factors/${ID}?run=${RUN}&factor_view=analyses`
    expect(body.result.structuredContent).toMatchObject({
      type: 'qube',
      analysisId: RUN,
      factorId: ID,
      factorUrl: expectedUrl,
      title: 'Dual-MA standardized spread',
      market: 'us',
      metrics: {
        totalReturn: { value: 0.1923, source: 'total_return' },
        annualReturn: { value: 0.1003, source: 'annual_return' },
        maxDrawdown: { value: 0.2881, source: 'max_drawdown' },
        sharpe: { value: 0.3456, source: 'sharpe' },
        icMean: { value: 0.003, source: 'IC_mean' },
        rankIc: { value: -0.0074, source: 'rank_ic_mean' },
        icIr: { value: 0.0121, source: 'IC_IR' },
        monotonicity: { value: 0.9, source: 'monotonicity' },
      },
      sections: { chart: { state: 'ready' } },
    })
    expect(body.result.content).toHaveLength(2)
    expect(body.result.content[1].text).toContain('never resubmit a factor analysis')
    expect(body.result['_meta'][FACTOR_REPORT_META].factorUrl).toBe(expectedUrl)
    expect(
      body.result['_meta'][FACTOR_REPORT_META].chart.series.map((x: { label: string }) => x.label),
    ).toEqual(['Group 1', 'Group 5', 'Long/short'])
    expect(s.fetch).toHaveBeenCalledTimes(1)
  })

  it('downsamples chartPreview within summary budget while preserving endpoints', async () => {
    const s = setup(undefined, { results: { return_chart: factorReturnChart(180) } })
    const { body } = await s.call('tqx_open_factor_analysis_view', {
      type: 'qube',
      analysisId: RUN,
    })
    const preview = body.result.structuredContent.chartPreview
    expect(preview.dates).toHaveLength(FACTOR_CHART_PREVIEW_MAX_POINTS)
    expect(preview.dates[0]).toBe('2025-01-01')
    expect(preview.dates.at(-1)).toBe(new Date(Date.UTC(2025, 0, 180)).toISOString().slice(0, 10))
    expect(preview.sampled).toBe(true)
    expect(new TextEncoder().encode(body.result.content[0].text).length).toBeLessThan(
      FACTOR_SUMMARY_BUDGET,
    )
    expect(body.result['_meta'][FACTOR_REPORT_META].chart.dates).toHaveLength(180)
  })

  it('rejects invalid inputs and insufficient scopes before token exchange', async () => {
    const s = setup()
    const invalid = await Promise.all(
      [{ analysisId: RUN }, { type: 'other', analysisId: RUN }, { type: 'qube', runId: RUN }].map(
        (input) => s.call('tqx_open_factor_analysis_view', input),
      ),
    )
    for (const res of invalid) expect(res.body.result.isError).toBe(true)
    const forbidden = await s.call(
      'tqx_open_factor_analysis_view',
      { type: 'qube', analysisId: RUN },
      runToken,
    )
    expect(forbidden.response.status).toBe(403)
    expect(s.exchange).not.toHaveBeenCalled()
    expect(s.fetch).not.toHaveBeenCalled()
  })

  it('serves self-contained HTML with runtime origin injection and strict CSP', async () => {
    const s = setup()
    const { body } = await s.rpc('resources/read', { uri: FACTOR_REPORT_URI })
    expect(body.error).toBeUndefined()
    const resource = body.result.contents[0]
    expect(resource).toMatchObject({
      uri: FACTOR_REPORT_URI,
      mimeType: FACTOR_REPORT_MIME,
      _meta: {
        ui: {
          prefersBorder: false,
          csp: { connectDomains: [], resourceDomains: [], frameDomains: [] },
        },
      },
    })
    expect(resource.text).toContain('View details')
    expect(resource.text).toContain('Painted by TQX')
    expect(resource.text).toContain('ui/initialize')
    const template = await readFile(factorReportPath, 'utf8')
    const runtimeMeta = '<meta name="tqx-web-base-url" content="https://web.example.test">'
    expect(template).not.toContain('name="tqx-web-base-url" content=')
    expect(resource.text).not.toContain(buildWebBaseUrl)
    expect(resource.text).toContain(runtimeMeta)
    expect(resource.text).not.toMatch(
      /us-momentum|script src=|__VUE_HMR_RUNTIME__|You are running a development build/,
    )
    expect(Buffer.byteLength(resource.text)).toBeLessThan(1_048_576)
    expect(
      (await s.rpc('resources/read', { uri: FACTOR_REPORT_URI }, runToken)).response.status,
    ).toBe(403)
  })

  it('documents automatic factor reporting in tqx_research_explore', async () => {
    const s = setup()
    const { body } = await s.call('tqx_research_explore', { action: 'factor.analysis.submit' })
    expect(body.result.structuredContent.documentation).toContain(
      'automatically call tqx_open_factor_analysis_view',
    )
    expect(body.result.structuredContent.documentation).toContain(
      'never resubmit a factor analysis',
    )
  })
})
