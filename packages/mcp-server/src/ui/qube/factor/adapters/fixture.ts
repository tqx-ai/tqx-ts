import type { FactorReport } from '../../../../research/factor-report/contract'
import type { FactorResearchCall } from './research'

function ok(structuredContent: Record<string, unknown>) {
  return { structuredContent, content: [{ type: 'text', text: JSON.stringify(structuredContent) }] }
}

function fail(code: string, message: string) {
  const structuredContent = { error: { code, message } }
  return {
    isError: true,
    structuredContent,
    content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
  }
}

export function fixtureResearch(report: FactorReport): FactorResearchCall {
  return async (action, input) => {
    const analysisId = String(input.analysisId ?? '')
    if (analysisId !== report.analysisId) return fail('NOT_FOUND', 'Unknown local fixture analysis')

    if (action === 'factor.analysis.get') {
      const m = report.summary.metrics
      return ok({
        kind: 'factor_analysis',
        id: report.analysisId,
        resourceId: report.summary.factorId,
        status: report.summary.status,
        terminal: report.summary.terminal,
        progress:
          report.summary.progress === null ? undefined : { percent: report.summary.progress },
        sourceRevision: report.summary.sourceRevision ?? undefined,
        configRevision: report.summary.configRevision ?? undefined,
        parameters: {
          period_start: report.summary.period.from,
          period_end: report.summary.period.to,
          group_number: report.summary.groupNumber,
          adjustment_cycle: report.summary.rebalanceDays,
          factor_direction: report.summary.factorDirection,
          stock_pool: report.summary.stockPool,
        },
        metrics: {
          total_return: m.totalReturn.value,
          annual_return: m.annualReturn.value,
          max_drawdown: m.maxDrawdown.value,
          sharpe: m.sharpe.value,
          IC_mean: m.icMean.value,
          rank_ic_mean: m.rankIc.value,
          IC_IR: m.icIr.value,
          monotonicity: m.monotonicity.value,
        },
      })
    }

    if (report.summary.status !== 'succeeded')
      return fail('RUN_NOT_READY', 'Factor results require a successful analysis')

    const field = String(input.field ?? '')
    if (field === 'return_chart') {
      if (!report.chart) return fail('RESULT_TOO_LARGE', 'Group return chart unavailable')
      return ok({
        analysisId: report.analysisId,
        field: 'return_chart',
        rows: [
          {
            key: 'return_chart',
            value: {
              x: [{ data: report.chart.dates }],
              y: report.chart.series.map((item) => ({ name: item.key, data: item.values })),
            },
          },
        ],
        total: 1,
        offset: 0,
        limit: Number(input.limit ?? 100),
        hasMore: false,
      })
    }

    if (field === 'factor_data') {
      const m = report.summary.metrics
      const rows = [
        { indicator: 'IC_mean', factor_value: m.icMean.value },
        { indicator: 'Rank_IC', factor_value: m.rankIc.value },
        { indicator: 'IC_IR', factor_value: m.icIr.value },
        { indicator: 'monotonicity', factor_value: m.monotonicity.value },
      ].filter((row) => row.factor_value !== null)
      return ok({
        analysisId: report.analysisId,
        field: 'factor_data',
        rows,
        total: rows.length,
        offset: 0,
        limit: Number(input.limit ?? 100),
        hasMore: false,
      })
    }

    if (field === 'group_return_summary') {
      return ok({
        analysisId: report.analysisId,
        field: 'group_return_summary',
        rows: [],
        total: 0,
        offset: 0,
        limit: Number(input.limit ?? 100),
        hasMore: false,
      })
    }

    return fail('INVALID_INPUT', 'Unsupported fixture field')
  }
}
