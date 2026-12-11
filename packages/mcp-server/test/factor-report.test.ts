import { describe, expect, it } from 'vitest'

import {
  FACTOR_CHART_MAX_POINTS,
  FACTOR_CHART_PREVIEW_MAX_POINTS,
  FACTOR_SUMMARY_BUDGET,
  FACTOR_UI_BUDGET,
} from '../src/research/factor-report/contract'
import {
  buildFactorReport,
  projectFactorChart,
  projectFactorRun,
  summarizeFactorReport,
} from '../src/research/factor-report/project'
import { createFactorResearchQuery } from '../src/ui/qube/factor/adapters/research'
import { fixtureResearch } from '../src/ui/qube/factor/adapters/fixture'
import { fixture } from '../src/ui/qube/factor/dev/fixtures'
import { buildFactorUrl } from '../src/utils/factor-url'

const FACTOR_ID = '0123456789abcdef01234567'
const ANALYSIS_ID = '89abcdef0123456789abcdef'

describe('factor report projection and URLs', () => {
  it('builds direct factor analysis URLs and factor-only fallbacks', () => {
    expect(buildFactorUrl(FACTOR_ID, ANALYSIS_ID, 'https://uat.tqx.ai')).toBe(
      `https://uat.tqx.ai/qube/factors/${FACTOR_ID}?run=${ANALYSIS_ID}&factor_view=analyses`,
    )
    expect(buildFactorUrl(FACTOR_ID, undefined, 'https://uat.tqx.ai')).toBe(
      `https://uat.tqx.ai/qube/factors/${FACTOR_ID}`,
    )
  })

  it('normalizes percent strings, factor_data rows, and direction-selected group fallbacks', () => {
    const summary = projectFactorRun(
      {
        kind: 'factor_analysis',
        id: ANALYSIS_ID,
        resourceId: FACTOR_ID,
        status: 'succeeded',
        terminal: true,
        parameters: {
          period_start: '2025-01-01',
          period_end: '2025-12-31',
          group_number: 5,
          adjustment_cycle: 5,
          factor_direction: -1,
          stock_pool: 'HSI',
        },
        metrics: {
          total_return: '12.50%',
          rank_ic_mean: -0.0215,
        },
      },
      '2026-12-11T04:00:00Z',
      {
        title: 'HK reversal',
        market: 'hk',
        factorData: [
          { indicator: 'factor.series.IC_mean', factor_value: '-0.015' },
          { indicator: 'IC_IR', factor_value: -0.25 },
          { indicator: 'monotonicity', factor_value: '0.88' },
        ],
        groupReturnSummary: {
          by_key: {
            group_1: { annualizedReturn: '18.4%', maxDrawdown: '9.5%', sharpeRatio: 1.42 },
            group_5: { annualizedReturn: '-5.0%', maxDrawdown: '30.0%', sharpeRatio: -0.3 },
          },
        },
      },
    )
    expect(summary.metrics).toEqual({
      totalReturn: { value: 0.125, source: 'total_return' },
      annualReturn: { value: 0.184, source: 'group.annualizedReturn' },
      maxDrawdown: { value: 0.095, source: 'group.maxDrawdown' },
      sharpe: { value: 1.42, source: 'group.sharpeRatio' },
      icMean: { value: -0.015, source: 'IC_mean' },
      rankIc: { value: -0.0215, source: 'rank_ic_mean' },
      icIr: { value: -0.25, source: 'IC_IR' },
      monotonicity: { value: 0.88, source: 'monotonicity' },
    })
  })

  it('extracts and downsamples multi-series return charts from nested option and row payloads', () => {
    const dates = Array.from({ length: 800 }, (_, i) => `2024-${String(i + 1).padStart(4, '0')}`)
    const chart = projectFactorChart([
      {
        key: 'return_chart',
        value: {
          option: {
            xAxis: { data: dates },
            series: [
              { name: 'group_1', data: dates.map((_, i) => ({ value: i * 0.001 })) },
              { name: 'long_short', data: dates.map((_, i) => [i, i * 0.002]) },
              { name: 'long_short_2', data: dates.map(() => null) },
            ],
          },
        },
      },
    ])
    expect(chart).not.toBeNull()
    expect(chart!.dates).toHaveLength(FACTOR_CHART_MAX_POINTS)
    expect(chart!.dates[0]).toBe(dates[0])
    expect(chart!.dates.at(-1)).toBe(dates.at(-1))
    expect(chart!.sampled).toBe(true)
    expect(chart!.sourceCount).toBe(800)
    expect(chart!.series.map((item) => [item.key, item.label])).toEqual([
      ['group_1', 'Group 1'],
      ['long_short', 'Long/short'],
    ])

    const summary = projectFactorRun(
      {
        kind: 'factor_analysis',
        id: ANALYSIS_ID,
        resourceId: FACTOR_ID,
        status: 'succeeded',
        terminal: true,
      },
      '2026-12-11T04:00:00Z',
    )
    const report = buildFactorReport(summary, chart)
    const viewSummary = summarizeFactorReport(report)
    expect(viewSummary.chartPreview?.dates).toHaveLength(FACTOR_CHART_PREVIEW_MAX_POINTS)
    expect(viewSummary.chartPreview?.dates[0]).toBe(dates[0])
    expect(viewSummary.chartPreview?.dates.at(-1)).toBe(dates.at(-1))
  })

  it('recovers a full factor overview through the public Research adapter', async () => {
    const sample = fixture('us-momentum')
    const query = createFactorResearchQuery(fixtureResearch(sample), () => sample.summary)
    const recovered = await query({
      type: 'qube',
      analysisId: sample.analysisId,
      operation: 'overview',
    })
    expect(recovered.summary.title).toBe(sample.summary.title)
    expect(recovered.summary.market).toBe('us')
    expect(recovered.chart?.series).toHaveLength(7)
    expect(recovered.summary.sections.chart.state).toBe('ready')
  })

  it('preserves all 22 series for 20-group analyses and keeps preview within summary budget', () => {
    const dates = Array.from(
      { length: 120 },
      (_, i) => `2025-01-${String((i % 28) + 1).padStart(2, '0')}`,
    )
    const rawSeries = [
      ...Array.from({ length: 20 }, (_item, g) => ({
        name: `group_${g + 1}`,
        data: dates.map((_date, i) => Number(((g - 9) * 0.001 * i).toFixed(4))),
      })),
      { name: 'long_short', data: dates.map((_, i) => Number((0.02 * i).toFixed(4))) },
      { name: 'long_short_2', data: dates.map((_, i) => Number((0.01 * i).toFixed(4))) },
    ]
    const chart = projectFactorChart({ x: [{ data: dates }], y: rawSeries })
    expect(chart).not.toBeNull()
    expect(chart!.series).toHaveLength(22)
    expect(chart!.series.map((s) => s.key).slice(-3)).toEqual([
      'group_20',
      'long_short',
      'long_short_2',
    ])

    const summary = projectFactorRun(
      {
        kind: 'factor_analysis',
        id: ANALYSIS_ID,
        resourceId: FACTOR_ID,
        status: 'succeeded',
        terminal: true,
        parameters: { group_number: 20, factor_direction: 1 },
      },
      '2026-12-11T04:00:00Z',
      { returnChart: { return_chart: { x: [{ data: dates }], y: rawSeries } } },
    )
    expect(summary.metrics.totalReturn).toEqual({
      value: rawSeries[19]!.data.at(-1),
      source: 'return_chart.group_20',
    })
    const report = buildFactorReport(summary, chart)
    const viewSummary = summarizeFactorReport(report)
    expect(viewSummary.chartPreview?.series).toHaveLength(22)
    expect(new TextEncoder().encode(JSON.stringify(viewSummary)).length).toBeLessThanOrEqual(
      FACTOR_SUMMARY_BUDGET,
    )
  })

  it('recovers oversized raw return_chart pages (>512 KiB) and populates totalReturn and factorUrl on input-only recovery', async () => {
    const dates = Array.from({ length: 750 }, (_, i) =>
      new Date(Date.UTC(2023, 0, i + 1)).toISOString().slice(0, 10),
    )
    const makeSeries = () => [
      ...Array.from({ length: 20 }, (_item, g) => ({
        name: `group_${g + 1}`,
        data: dates.map((_date, i) =>
          Number(((g + 1) * 0.000314159265 * i + 0.1234567891).toFixed(10)),
        ),
      })),
      {
        name: 'long_short',
        data: dates.map((_date, i) => Number((0.000812345678 * i + 0.1234567891).toFixed(10))),
      },
      {
        name: 'long_short_2',
        data: dates.map((_date, i) => Number((0.000512345678 * i + 0.1234567891).toFixed(10))),
      },
    ]
    const returnChartPayload = {
      analysisId: ANALYSIS_ID,
      field: 'return_chart',
      rows: [
        { key: 'return_chart', value: { x: [{ data: dates }], y: makeSeries() } },
        { key: 'excess_chart', value: { x: [{ data: dates }], y: makeSeries() } },
        {
          key: 'simple_return_chart',
          value: {
            x: [{ data: dates }],
            y: [
              { name: 'factor_return', data: dates.map((_, i) => Number((0.0005 * i).toFixed(4))) },
            ],
          },
        },
        { key: 'extra_chart', value: { x: [{ data: dates }], y: makeSeries() } },
      ],
      total: 4,
      offset: 0,
      limit: 100,
      hasMore: false,
    }
    expect(new TextEncoder().encode(JSON.stringify(returnChartPayload)).length).toBeGreaterThan(
      FACTOR_UI_BUDGET,
    )

    const query = createFactorResearchQuery(
      async (action, input) => {
        if (action === 'factor.analysis.get') {
          return {
            structuredContent: {
              kind: 'factor_analysis',
              id: ANALYSIS_ID,
              resourceId: FACTOR_ID,
              status: 'succeeded',
              terminal: true,
              parameters: { group_number: 8, factor_direction: 1 },
              metrics: { rank_ic_mean: 0.0412 },
            },
          }
        }
        if (input.field === 'return_chart') return { structuredContent: returnChartPayload }
        if (input.field === 'factor_data') {
          return {
            structuredContent: {
              analysisId: ANALYSIS_ID,
              field: 'factor_data',
              rows: [{ indicator: 'IC_mean', factor_value: 0.0321 }],
              total: 1,
              offset: 0,
              limit: 100,
              hasMore: false,
            },
          }
        }
        return {
          structuredContent: {
            analysisId: ANALYSIS_ID,
            field: 'group_return_summary',
            rows: [],
            total: 0,
            offset: 0,
            limit: 100,
            hasMore: false,
          },
        }
      },
      () => undefined,
    )

    const recovered = await query({
      type: 'qube',
      analysisId: ANALYSIS_ID,
      operation: 'overview',
    })
    expect(recovered.summary.sections.chart.state).toBe('ready')
    expect(recovered.chart?.dates).toHaveLength(FACTOR_CHART_MAX_POINTS)
    expect(recovered.chart?.sampled).toBe(true)
    expect(recovered.summary.metrics.totalReturn).toEqual({
      value: Number((0.0005 * 749).toFixed(4)),
      source: 'simple_return_chart',
    })
    expect(recovered.factorUrl).toBe(
      `https://www.tqx.ai/qube/factors/${FACTOR_ID}?run=${ANALYSIS_ID}&factor_view=analyses`,
    )
    expect(recovered.summary.factorUrl).toBe(recovered.factorUrl)
    expect(new TextEncoder().encode(JSON.stringify(recovered)).length).toBeLessThanOrEqual(
      FACTOR_UI_BUDGET,
    )
  })
})
