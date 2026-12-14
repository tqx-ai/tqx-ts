import * as v from 'valibot'

import { date, revision } from '../../utils/research-values'
import { ResearchError } from '../errors'
import { runOutput } from '../schemas'
import {
  FACTOR_CHART_MAX_POINTS,
  FACTOR_CHART_MAX_SERIES,
  FACTOR_CHART_PREVIEW_MAX_POINTS,
  FACTOR_SUMMARY_BUDGET,
  FACTOR_UI_BUDGET,
  factorChartPreviewSchema,
  factorChartSchema,
  factorReportSchema,
  factorSummarySchema,
  factorViewSummarySchema,
} from './contract'
import type { FactorChartData, FactorReport, FactorSummary, FactorViewSummary } from './contract'

function validate<T extends v.GenericSchema>(schema: T, value: unknown): v.InferOutput<T> {
  const parsed = v.safeParse(schema, value)
  if (!parsed.success)
    throw new ResearchError('INVALID_RESPONSE', 'Invalid factor analysis report data')
  return parsed.output
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function parseNumeric(value: unknown): { value: number; wasPercent: boolean } | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? { value, wasPercent: false } : null
  }
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  const wasPercent = trimmed.endsWith('%')
  const raw = (wasPercent ? trimmed.slice(0, -1).trim() : trimmed).replaceAll(',', '')
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) return null
  const n = Number(raw)
  return Number.isFinite(n) ? { value: n, wasPercent } : null
}

function ratioNumber(value: unknown): number | null {
  const parsed = parseNumeric(value)
  if (!parsed) return null
  return parsed.wasPercent ? parsed.value / 100 : parsed.value
}

function plainNumber(value: unknown): number | null {
  const parsed = parseNumeric(value)
  if (!parsed || parsed.wasPercent) return null
  return parsed.value
}

function chartPointNumber(value: unknown): number | null {
  let raw: unknown =
    value !== null && typeof value === 'object' && !Array.isArray(value) && 'value' in value
      ? (value as Record<string, unknown>).value
      : value
  if (Array.isArray(raw)) raw = raw.at(-1)
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null
  const parsed = parseNumeric(raw)
  return parsed ? parsed.value : null
}

const string = (value: unknown, max = 200) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max
    ? value.trim()
    : null

const validDate = (value: unknown) => (v.safeParse(date, value).success ? (value as string) : null)
const validRevision = (value: unknown) =>
  v.safeParse(revision, value).success ? (value as number) : null

function pickMetric(
  parser: (value: unknown) => number | null,
  sources: Array<readonly [string, unknown]>,
  fallback?: { value: number | null; source: string | null },
): { value: number | null; source: string | null } {
  for (const [sourceKey, rawValue] of sources) {
    const value = parser(rawValue)
    if (value !== null) return { value, source: sourceKey }
  }
  return fallback ?? { value: null, source: null }
}

export interface FactorRunMetadata {
  title?: unknown
  market?: unknown
  performancePreview?: unknown
  factorData?: unknown
  groupReturnSummary?: unknown
  returnChart?: unknown
  fallbackGrouping?: Pick<FactorSummary, 'groupNumber' | 'factorDirection'>
  fallbackMetrics?: FactorSummary['metrics']
}

export function projectFactorRun(
  data: Record<string, unknown>,
  fetchedAt: string,
  metadata: FactorRunMetadata = {},
): FactorSummary {
  const run = record(validate(runOutput('factor_analysis'), data))
  const runMetrics = record(run.metrics)
  const preview = record(metadata.performancePreview)
  const params = record(run.parameters)

  const combined: Record<string, unknown> = { ...runMetrics, ...preview }
  if (Array.isArray(metadata.factorData)) {
    for (const item of metadata.factorData) {
      const row = record(item)
      const rawIndicator = typeof row.indicator === 'string' ? row.indicator : ''
      const key = rawIndicator.replace(/^factor\.series\./, '')
      const value = row.factor_value ?? row.factor1
      if (key && value !== null && value !== undefined && value !== '') combined[key] = value
    }
  }

  const groupNumberRaw = plainNumber(params.group_number ?? metadata.fallbackGrouping?.groupNumber)
  const groupNumber =
    groupNumberRaw !== null &&
    Number.isInteger(groupNumberRaw) &&
    groupNumberRaw >= 2 &&
    groupNumberRaw <= 20
      ? groupNumberRaw
      : null
  const rebalanceRaw = plainNumber(params.adjustment_cycle)
  const rebalanceDays =
    rebalanceRaw !== null &&
    Number.isInteger(rebalanceRaw) &&
    rebalanceRaw >= 1 &&
    rebalanceRaw <= 365
      ? rebalanceRaw
      : null
  const directionRaw = plainNumber(
    params.factor_direction ?? metadata.fallbackGrouping?.factorDirection,
  )
  const factorDirection = directionRaw === 1 || directionRaw === -1 ? directionRaw : null

  const byKey = record(record(metadata.groupReturnSummary).by_key)
  const selectedGroup = record(
    byKey[factorDirection === -1 ? 'group_1' : `group_${groupNumber ?? 5}`],
  )

  const market = metadata.market === 'hk' || metadata.market === 'us' ? metadata.market : null
  const progress = plainNumber(record(run.progress).percent)
  const prev = metadata.fallbackMetrics

  const chartTotalReturn = extractFactorTotalReturn(metadata.returnChart, {
    groupNumber,
    factorDirection,
  })
  const totalReturn = pickMetric(
    ratioNumber,
    [
      ['total_return', combined.total_return],
      ['total_return', runMetrics.total_return],
      ...(chartTotalReturn ? [[chartTotalReturn.source, chartTotalReturn.value] as const] : []),
    ],
    prev?.totalReturn,
  )
  const annualReturn = pickMetric(
    ratioNumber,
    [
      ['annual_return', combined.annual_return],
      ['annualizedReturn', combined.annualizedReturn],
      ['annual_return', runMetrics.annual_return],
      ['annualizedReturn', runMetrics.annualizedReturn],
      ['group.annualizedReturn', selectedGroup.annualizedReturn],
    ],
    prev?.annualReturn,
  )
  const maxDrawdown = pickMetric(
    ratioNumber,
    [
      ['max_drawdown', combined.max_drawdown],
      ['maxDrawdown', combined.maxDrawdown],
      ['group.maxDrawdown', selectedGroup.maxDrawdown],
      ['group.max_drawdown', selectedGroup.max_drawdown],
    ],
    prev?.maxDrawdown,
  )
  const sharpe = pickMetric(
    plainNumber,
    [
      ['sharpe', combined.sharpe],
      ['sharpeRatio', combined.sharpeRatio],
      ['sharpe', runMetrics.sharpe],
      ['sharpeRatio', runMetrics.sharpeRatio],
      ['group.sharpeRatio', selectedGroup.sharpeRatio],
    ],
    prev?.sharpe,
  )
  const icMean = pickMetric(
    plainNumber,
    [
      ['IC_mean', combined.IC_mean],
      ['ic_mean', combined.ic_mean],
      ['ic', combined.ic],
    ],
    prev?.icMean,
  )
  const rankIc = pickMetric(
    plainNumber,
    [
      ['rank_ic_mean', runMetrics.rank_ic_mean],
      ['Rank_IC', combined.Rank_IC],
      ['rank_ic_mean', combined.rank_ic_mean],
      ['rank_ic', combined.rank_ic],
    ],
    prev?.rankIc,
  )
  const icIr = pickMetric(
    plainNumber,
    [
      ['IC_IR', combined.IC_IR],
      ['ic_ir', combined.ic_ir],
    ],
    prev?.icIr,
  )
  const monotonicity = pickMetric(
    plainNumber,
    [['monotonicity', combined.monotonicity]],
    prev?.monotonicity,
  )

  return validate(factorSummarySchema, {
    schemaVersion: 1,
    type: 'qube',
    analysisId: run.id,
    factorId: run.resourceId,
    title: string(metadata.title) || 'Factor analysis report',
    market,
    status: run.status,
    terminal: run.terminal,
    progress: progress !== null && progress >= 0 && progress <= 100 ? progress : null,
    period: { from: validDate(params.period_start), to: validDate(params.period_end) },
    groupNumber,
    rebalanceDays,
    factorDirection,
    stockPool: string(params.stock_pool, 80),
    sourceRevision: validRevision(run.sourceRevision),
    configRevision: validRevision(run.configRevision),
    metrics: {
      totalReturn,
      annualReturn,
      maxDrawdown,
      sharpe,
      icMean,
      rankIc,
      icIr,
      monotonicity,
    },
    fetchedAt,
    warnings: [
      ...(run.status !== 'succeeded'
        ? ['This analysis has not succeeded. Available figures may be intermediate.']
        : []),
      ...(market === null ? ['Analysis market is unavailable.'] : []),
      ...(run.status === 'failed'
        ? ['Remote Research analysis failed; inspect the run in Qube for diagnostics.']
        : []),
    ],
    sections: { chart: { state: 'empty' } },
  })
}

function formatSeriesLabel(name: string, index: number): string {
  const group = /^group_?(\d+)$/i.exec(name)
  if (group) return `Group ${group[1]}`
  if (name === 'long_short') return 'Long/short'
  if (name === 'long_short_2') return 'Long/short (2)'
  return name.slice(0, 80) || `Series ${index + 1}`
}

function formatDateLabel(value: unknown): string {
  if (typeof value === 'string') return value.trim().slice(0, 40)
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function unwrapChartMap(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) {
    const entries = Object.fromEntries(
      value
        .filter(
          (item): item is Record<string, unknown> => item !== null && typeof item === 'object',
        )
        .filter((item) => typeof item.key === 'string')
        .map((item) => [item.key as string, item.value]),
    )
    return Object.keys(entries).length ? entries : null
  }
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null
}

function unwrapSingleChart(value: unknown): Record<string, unknown> | null {
  const obj = unwrapChartMap(value)
  if (!obj) return null
  if ('option' in obj && obj.option && typeof obj.option === 'object') {
    const nested = unwrapSingleChart(obj.option)
    if (nested) return nested
  }
  if (Array.isArray(obj.y) || Array.isArray(obj.series)) return obj
  return null
}

function unwrapReturnChart(value: unknown): Record<string, unknown> | null {
  const obj = unwrapChartMap(value)
  if (!obj) return null
  if ('return_chart' in obj && obj.return_chart && typeof obj.return_chart === 'object') {
    const nested = unwrapReturnChart(obj.return_chart)
    if (nested) return nested
  }
  return unwrapSingleChart(obj)
}

function lastChartValue(chart: Record<string, unknown> | null, seriesName?: string): number | null {
  if (!chart) return null
  const rawSeries = Array.isArray(chart.y)
    ? chart.y
    : Array.isArray(chart.series)
      ? chart.series
      : null
  if (!rawSeries?.length) return null
  const target = seriesName
    ? rawSeries.find((entry) => record(entry).name === seriesName)
    : rawSeries[0]
  const data = Array.isArray(record(target).data) ? (record(target).data as unknown[]) : []
  for (let i = data.length - 1; i >= 0; i--) {
    const n = chartPointNumber(data[i])
    if (n !== null) return n
  }
  return null
}

export function extractFactorTotalReturn(
  rawReturnChart: unknown,
  params: { groupNumber: number | null; factorDirection: 1 | -1 | null },
): { value: number; source: string } | null {
  const root = unwrapChartMap(rawReturnChart)
  if (!root) return null
  const simple = unwrapSingleChart(root.simple_return_chart)
  const simpleLast = lastChartValue(simple)
  if (simpleLast !== null) return { value: simpleLast, source: 'simple_return_chart' }
  if (params.factorDirection === 1 || params.factorDirection === -1) {
    const targetGroup = params.factorDirection === -1 ? 1 : (params.groupNumber ?? 5)
    const seriesName = `group_${targetGroup}`
    const groupLast = lastChartValue(unwrapReturnChart(root), seriesName)
    if (groupLast !== null) return { value: groupLast, source: `return_chart.${seriesName}` }
  }
  return null
}

function sampleIndices(count: number, maxPoints: number): number[] {
  if (count <= maxPoints) return Array.from({ length: count }, (_, index) => index)
  return Array.from({ length: maxPoints }, (_, index) =>
    Math.round((index * (count - 1)) / Math.max(1, maxPoints - 1)),
  )
}

export function projectFactorChart(
  rawChart: unknown,
  maxPoints = FACTOR_CHART_MAX_POINTS,
): FactorChartData | null {
  const chart = unwrapReturnChart(rawChart)
  if (!chart) return null
  const rawSeries = Array.isArray(chart.y)
    ? chart.y
    : Array.isArray(chart.series)
      ? chart.series
      : null
  if (!rawSeries || !rawSeries.length) return null

  const xSource = Array.isArray(chart.x) ? record(chart.x[0]) : record(chart.xAxis)
  const rawDates = Array.isArray(xSource.data) ? xSource.data : []

  const extractedSeries = rawSeries
    .slice(0, FACTOR_CHART_MAX_SERIES)
    .map((entry, index) => {
      const item = record(entry)
      const data = Array.isArray(item.data) ? item.data : []
      const key =
        typeof item.name === 'string' && item.name.trim()
          ? item.name.trim().slice(0, 64)
          : `series_${index + 1}`
      return {
        key,
        label: formatSeriesLabel(key, index),
        values: data.map(chartPointNumber),
      }
    })
    .filter((item) => item.values.some((value) => value !== null))

  if (!extractedSeries.length) return null

  const sourceCount = Math.max(
    rawDates.length,
    ...extractedSeries.map((item) => item.values.length),
  )
  if (!sourceCount) return null

  const fullDates = Array.from({ length: sourceCount }, (_, index) => {
    const label = formatDateLabel(rawDates[index])
    return label || String(index + 1)
  })
  const indices = sampleIndices(sourceCount, maxPoints)
  const sampled = indices.length < sourceCount

  const dates = indices.map((index) => fullDates[index]!)
  const series = extractedSeries.map((item) => ({
    key: item.key,
    label: item.label,
    values: indices.map((index) => item.values[index] ?? null),
  }))

  const projected = validate(factorChartSchema, {
    dates,
    series,
    sourceCount,
    sampled,
  })
  enforceFactorBudget(projected, FACTOR_UI_BUDGET - FACTOR_SUMMARY_BUDGET)
  return projected
}

export function enforceFactorBudget(value: unknown, limit: number) {
  if (new TextEncoder().encode(JSON.stringify(value)).length > limit)
    throw new ResearchError('RESULT_TOO_LARGE', 'Factor analysis report exceeds the output limit')
}

export function summarizeFactorReport({ summary, chart }: FactorReport): FactorViewSummary {
  if (!chart || summary.sections.chart.state !== 'ready') return summary
  for (const cap of [FACTOR_CHART_PREVIEW_MAX_POINTS, 24, 16, 8]) {
    const indices = sampleIndices(chart.dates.length, cap)
    const previewCandidate = {
      dates: indices.map((index) => chart.dates[index]!),
      series: chart.series.map((item) => ({
        key: item.key,
        label: item.label,
        values: indices.map((index) => item.values[index] ?? null),
      })),
      sourceCount: chart.sourceCount,
      sampled: chart.sampled || indices.length < chart.dates.length,
    }
    const preview = v.safeParse(factorChartPreviewSchema, previewCandidate)
    if (!preview.success) continue
    const output = v.safeParse(factorViewSummarySchema, {
      ...summary,
      chartPreview: preview.output,
    })
    if (
      output.success &&
      new TextEncoder().encode(JSON.stringify(output.output)).length <= FACTOR_SUMMARY_BUDGET
    ) {
      return output.output
    }
  }
  return summary
}

export function buildFactorReport(
  summary: FactorSummary,
  chart: FactorChartData | null,
  error?: { code: string; message: string },
): FactorReport {
  if (error) {
    summary.sections.chart = { state: 'error', ...error }
    summary.warnings.push(
      'Group return chart unavailable. Metrics remain available; retry loading.',
    )
  } else if (chart) {
    summary.sections.chart = { state: 'ready' }
    if (chart.sampled)
      summary.warnings.push('Group return curves are sampled; inspection snaps to returned points.')
  }
  enforceFactorBudget(summary, FACTOR_SUMMARY_BUDGET)
  const result = validate(factorReportSchema, {
    schemaVersion: 1,
    type: 'qube',
    analysisId: summary.analysisId,
    operation: 'overview',
    factorUrl: summary.factorUrl,
    summary,
    chart,
  })
  enforceFactorBudget(result, FACTOR_UI_BUDGET)
  return result
}
