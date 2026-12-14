import * as v from 'valibot'

import {
  FACTOR_UI_BUDGET,
  factorQueryInput,
  factorQueryResultSchema,
} from '../../../../research/factor-report/contract'
import type {
  FactorQuery,
  FactorQueryResult,
  FactorSummary,
} from '../../../../research/factor-report/contract'
import {
  buildFactorReport,
  enforceFactorBudget,
  projectFactorChart,
  projectFactorRun,
} from '../../../../research/factor-report/project'
import {
  loadErrorMessage,
  ReportLoadError,
  toolLoadError,
} from '../../backtest/adapters/load-error'
import { buildFactorDetailsUrl } from '../factor-url'

type Action = 'factor.analysis.get' | 'factor.analysis.result.get'
export type FactorResearchCall = (
  action: Action,
  input: Record<string, unknown>,
) => Promise<Record<string, unknown>>

const object = v.record(v.string(), v.unknown())
// Raw return_chart pages carry multiple unsampled charts; extract and sample before applying FACTOR_UI_BUDGET.
const RAW_RESULT_BUDGET = 4 * 1024 * 1024

function rowsToObject(rows: unknown): Record<string, unknown> {
  if (!Array.isArray(rows)) return {}
  return Object.fromEntries(
    rows
      .filter((item): item is Record<string, unknown> => item !== null && typeof item === 'object')
      .filter((item) => typeof item.key === 'string')
      .map((item) => [item.key as string, item.value]),
  )
}

export function createFactorResearchQuery(
  call: FactorResearchCall,
  current: () => FactorSummary | undefined,
) {
  return async (input: FactorQuery): Promise<FactorQueryResult> => {
    const query = v.parse(factorQueryInput, input)
    async function read(action: Action, args: Record<string, unknown>, budget = FACTOR_UI_BUDGET) {
      const result = await call(action, args)
      if (result.isError) throw toolLoadError(result)
      const data = v.parse(object, result.structuredContent)
      enforceFactorBudget(data, budget)
      if ((action === 'factor.analysis.get' ? data.id : data.analysisId) !== query.analysisId)
        throw new ReportLoadError('IDENTITY_MISMATCH')
      return data
    }

    const previous = current()
    const state = await read('factor.analysis.get', { analysisId: query.analysisId })
    const metadata =
      previous?.analysisId === query.analysisId && previous.type === query.type
        ? previous
        : undefined
    if (metadata && state.resourceId !== metadata.factorId)
      throw new ReportLoadError('IDENTITY_MISMATCH')

    let factorData: unknown
    let groupReturnSummary: unknown
    let rawReturnChartRows: unknown
    let chart = null
    let chartError: { code: string; message: string } | undefined

    if (state.status === 'succeeded') {
      const [chartRes, factorDataRes, groupRes] = await Promise.allSettled([
        read(
          'factor.analysis.result.get',
          {
            analysisId: query.analysisId,
            field: 'return_chart',
            offset: 0,
            limit: 100,
          },
          RAW_RESULT_BUDGET,
        ),
        read(
          'factor.analysis.result.get',
          {
            analysisId: query.analysisId,
            field: 'factor_data',
            offset: 0,
            limit: 100,
          },
          RAW_RESULT_BUDGET,
        ),
        read(
          'factor.analysis.result.get',
          {
            analysisId: query.analysisId,
            field: 'group_return_summary',
            offset: 0,
            limit: 100,
          },
          RAW_RESULT_BUDGET,
        ),
      ])
      if (
        chartRes.status === 'rejected' &&
        chartRes.reason instanceof ReportLoadError &&
        chartRes.reason.code === 'IDENTITY_MISMATCH'
      )
        throw chartRes.reason
      if (
        factorDataRes.status === 'rejected' &&
        factorDataRes.reason instanceof ReportLoadError &&
        factorDataRes.reason.code === 'IDENTITY_MISMATCH'
      )
        throw factorDataRes.reason
      if (
        groupRes.status === 'rejected' &&
        groupRes.reason instanceof ReportLoadError &&
        groupRes.reason.code === 'IDENTITY_MISMATCH'
      )
        throw groupRes.reason

      if (factorDataRes.status === 'fulfilled') factorData = factorDataRes.value.rows
      if (groupRes.status === 'fulfilled') groupReturnSummary = rowsToObject(groupRes.value.rows)

      if (chartRes.status === 'fulfilled') {
        rawReturnChartRows = chartRes.value.rows
        try {
          chart = projectFactorChart(rawReturnChartRows)
        } catch (error) {
          chartError = { code: 'CHART_UNAVAILABLE', message: loadErrorMessage(error) }
        }
      } else {
        chartError = { code: 'CHART_UNAVAILABLE', message: loadErrorMessage(chartRes.reason) }
      }
    }

    const summary = projectFactorRun(state, new Date().toISOString(), {
      title: metadata?.title,
      market: metadata?.market,
      factorData,
      groupReturnSummary,
      returnChart: rawReturnChartRows,
      fallbackGrouping: metadata,
      fallbackMetrics: metadata?.metrics,
    })
    summary.factorUrl =
      metadata?.factorUrl ?? buildFactorDetailsUrl(summary.factorId, summary.analysisId)

    const result = buildFactorReport(summary, chart, chartError)
    enforceFactorBudget(result, FACTOR_UI_BUDGET)
    return v.parse(factorQueryResultSchema, result)
  }
}
