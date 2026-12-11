import type { AuthInfo } from '@modelcontextprotocol/server'

import { buildFactorUrl } from '../../utils/factor-url'
import { ResearchError, researchError } from '../errors'
import type { ResearchGateway } from '../gateway'
import { readFactorAnalysis } from '../factors'
import * as p from '../projections'
import { buildFactorReport, projectFactorChart, projectFactorRun } from './project'
import type { FactorIdentity, FactorReport } from './contract'

export interface FactorReportContext {
  webBaseUrl?: string
  auth?: AuthInfo
  gateway: ResearchGateway
  now?: () => number
}

function request(context: FactorReportContext) {
  const auth = context.auth
  if (!auth?.scopes.includes('research:read'))
    throw new ResearchError('AUTHORIZATION_REQUIRED', 'Research action authorization required')
  return (input: Parameters<ResearchGateway['request']>[2]) =>
    context.gateway.request(auth, 'research:read', input)
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

export async function loadFactorReport(
  context: FactorReportContext,
  input: FactorIdentity,
): Promise<FactorReport> {
  const read = request(context)
  const raw = await readFactorAnalysis(read, input.analysisId)
  const results = raw.results === undefined ? raw : record(raw.results)
  const rawReturnChart = results.return_chart ?? raw.return_chart
  const summary = projectFactorRun(
    p.run(raw, 'factor'),
    new Date((context.now ?? Date.now)()).toISOString(),
    {
      title: raw.title,
      market: raw.market,
      performancePreview: results.performance_preview ?? raw.performance_preview,
      factorData: results.factor_data ?? raw.factor_data,
      groupReturnSummary: results.group_return_summary ?? raw.group_return_summary,
      returnChart: rawReturnChart,
    },
  )
  const factorUrl = buildFactorUrl(summary.factorId, summary.analysisId, context.webBaseUrl)
  summary.factorUrl = factorUrl

  let chart = null
  let chartError: { code: string; message: string } | undefined
  if (summary.status === 'succeeded') {
    try {
      chart = projectFactorChart(rawReturnChart)
    } catch (error) {
      chartError = researchError(error)
    }
  }
  return buildFactorReport(summary, chart, chartError)
}
