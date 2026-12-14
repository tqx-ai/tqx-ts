import * as v from 'valibot'

import { id, integer, finite, status, revision, time, date } from '../../utils/research-values'

export const FACTOR_REPORT_META = 'tqx.trade/factor-analysis-view'
export const FACTOR_SUMMARY_BUDGET = 16_384
export const FACTOR_UI_BUDGET = 524_288
export const FACTOR_CHART_MAX_POINTS = 600
export const FACTOR_CHART_PREVIEW_MAX_POINTS = 48
export const FACTOR_CHART_MAX_SERIES = 24

const text = (max = 200) => v.pipe(v.string(), v.maxLength(max))
const nullableNumber = v.nullable(finite)
const identity = { schemaVersion: v.literal(1), type: v.literal('qube'), analysisId: id }
const factorUrl = v.optional(v.pipe(v.string(), v.url(), v.regex(/^https?:\/\//)))

export const factorViewInput = v.strictObject({ type: v.literal('qube'), analysisId: id })
export const factorQueryInput = v.strictObject({
  ...factorViewInput.entries,
  operation: v.literal('overview'),
})

const metric = v.object({ value: nullableNumber, source: v.nullable(text(80)) })

export const factorMetricKeys = [
  'totalReturn',
  'annualReturn',
  'maxDrawdown',
  'sharpe',
  'icMean',
  'rankIc',
  'icIr',
  'monotonicity',
] as const

const metrics = v.object({
  totalReturn: metric,
  annualReturn: metric,
  maxDrawdown: metric,
  sharpe: metric,
  icMean: metric,
  rankIc: metric,
  icIr: metric,
  monotonicity: metric,
})

const section = v.object({
  state: v.pipe(
    v.picklist(['ready', 'empty', 'error']),
    v.description(
      'Chart data availability: ready means cumulative group return curves are available, empty means no points, and error means chart extraction failed. This is not the host UI rendering state.',
    ),
  ),
  code: v.optional(text(128)),
  message: v.optional(text(300)),
})

const factorSummary = v.object({
  ...identity,
  factorId: id,
  factorUrl,
  title: text(),
  market: v.nullable(v.picklist(['hk', 'us'])),
  status,
  terminal: v.boolean(),
  progress: v.nullable(v.pipe(finite, v.minValue(0), v.maxValue(100))),
  period: v.object({ from: v.nullable(date), to: v.nullable(date) }),
  groupNumber: v.nullable(v.pipe(integer, v.minValue(2), v.maxValue(20))),
  rebalanceDays: v.nullable(v.pipe(integer, v.minValue(1), v.maxValue(365))),
  factorDirection: v.nullable(v.picklist([1, -1])),
  stockPool: v.nullable(text(80)),
  sourceRevision: v.nullable(revision),
  configRevision: v.nullable(revision),
  metrics,
  fetchedAt: time,
  warnings: v.pipe(v.array(text(300)), v.maxLength(20)),
  sections: v.object({ chart: section }),
})

export const factorSummarySchema = v.pipe(
  factorSummary,
  v.transform((summary) => {
    // These legacy sources only occurred when borrowing another group's drawdown.
    const { source } = summary.metrics.maxDrawdown
    if (source !== 'highestGroup.maxDrawdown' && source !== 'highestGroup.max_drawdown')
      return summary
    return {
      ...summary,
      metrics: { ...summary.metrics, maxDrawdown: { value: null, source: null } },
    }
  }),
)

function createFactorChartSchema(maxPoints: number) {
  const seriesItem = v.object({
    key: text(64),
    label: text(80),
    values: v.pipe(v.array(nullableNumber), v.minLength(1), v.maxLength(maxPoints)),
  })
  return v.pipe(
    v.object({
      dates: v.pipe(v.array(text(40)), v.minLength(1), v.maxLength(maxPoints)),
      series: v.pipe(v.array(seriesItem), v.minLength(1), v.maxLength(FACTOR_CHART_MAX_SERIES)),
      sourceCount: integer,
      sampled: v.boolean(),
    }),
    v.check(
      (chart) =>
        chart.series.every((item) => item.values.length === chart.dates.length) &&
        chart.series.some((item) => item.values.some((value) => value !== null)),
      'Expected aligned factor chart series with at least one numeric value',
    ),
  )
}

export const factorChartSchema = createFactorChartSchema(FACTOR_CHART_MAX_POINTS)
export const factorChartPreviewSchema = createFactorChartSchema(FACTOR_CHART_PREVIEW_MAX_POINTS)

// Keep transforms out of the tool output schema so toolSchema can export JSON Schema.
export const factorViewSummarySchema = v.object({
  ...factorSummary.entries,
  chartPreview: v.optional(factorChartPreviewSchema),
})

export const factorReportSchema = v.object({
  ...identity,
  operation: v.literal('overview'),
  factorUrl,
  summary: factorSummarySchema,
  chart: v.nullable(factorChartSchema),
})

export const factorQueryResultSchema = factorReportSchema

export type FactorIdentity = v.InferOutput<typeof factorViewInput>
export type FactorSummary = v.InferOutput<typeof factorSummarySchema>
export type FactorViewSummary = v.InferOutput<typeof factorViewSummarySchema>
export type FactorChartData = v.InferOutput<typeof factorChartSchema>
export type FactorReport = v.InferOutput<typeof factorReportSchema>
export type FactorQuery = v.InferOutput<typeof factorQueryInput>
export type FactorQueryResult = v.InferOutput<typeof factorQueryResultSchema>
