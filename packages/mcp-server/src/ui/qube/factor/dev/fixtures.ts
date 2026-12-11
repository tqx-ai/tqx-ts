import type { FactorReport } from '../../../../research/factor-report/contract'

const ID = '0123456789abcdef01234567'
const ANALYSIS = '89abcdef0123456789abcdef'
const DAY = 86_400_000

function dates(count: number, start = '2025-01-02') {
  const base = Date.parse(`${start}T00:00:00Z`)
  return Array.from({ length: count }, (_, i) =>
    new Date(base + i * DAY).toISOString().slice(0, 10),
  )
}

function groupSeries(count: number, direction: 1 | -1) {
  const specs = [
    ['group_1', 'Group 1', -0.0005 * direction],
    ['group_2', 'Group 2', 0.0001 * direction],
    ['group_3', 'Group 3', 0.0004 * direction],
    ['group_4', 'Group 4', 0.0009 * direction],
    ['group_5', 'Group 5', 0.0016 * direction],
    ['long_short', 'Long/short', 0.0021 * direction],
    ['long_short_2', 'Long/short (2)', 0.0012 * direction],
  ] as const
  return specs.map(([key, label, drift], sIndex) => {
    let acc = 0
    const values = Array.from({ length: count }, (_, i) => {
      if (i === 0) return 0
      const wave = Math.sin((i + sIndex * 3) / 6.5) * 0.012 + Math.cos(i / 11 + sIndex) * 0.007
      acc = Number((acc + drift + wave * 0.25).toFixed(4))
      return acc
    })
    return { key, label, values }
  })
}

const m = (value: number | null, source: string | null) => ({ value, source })

export const scenarios = [
  'us-momentum',
  'hk-reversal',
  'missing',
  'chart-error',
  'failed',
  'running',
] as const

export type FactorScenario = (typeof scenarios)[number]

export function fixture(name: FactorScenario): FactorReport {
  const us = name !== 'hk-reversal'
  const count = 120
  const dateList = dates(count)
  const factorUrl = `https://www.tqx.ai/qube/factors/${ID}?run=${ANALYSIS}&factor_view=analyses`
  const base: FactorReport = {
    schemaVersion: 1,
    type: 'qube',
    analysisId: ANALYSIS,
    operation: 'overview',
    factorUrl,
    summary: {
      schemaVersion: 1,
      type: 'qube',
      analysisId: ANALYSIS,
      factorId: ID,
      factorUrl,
      title: us ? 'Dual-MA standardized spread' : 'HK 20D mean reversion',
      market: name === 'missing' ? null : us ? 'us' : 'hk',
      status: name === 'failed' ? 'failed' : name === 'running' ? 'running' : 'succeeded',
      terminal: name !== 'running',
      progress: name === 'running' ? 62 : 100,
      period: { from: '2025-01-02', to: '2025-06-30' },
      groupNumber: 5,
      rebalanceDays: 1,
      factorDirection: us ? 1 : -1,
      stockPool: name === 'missing' ? null : us ? 'SP500' : 'HSI',
      sourceRevision: 4,
      configRevision: 3,
      metrics:
        name === 'missing'
          ? {
              totalReturn: m(null, null),
              annualReturn: m(null, null),
              maxDrawdown: m(null, null),
              sharpe: m(null, null),
              icMean: m(null, null),
              rankIc: m(null, null),
              icIr: m(null, null),
              monotonicity: m(null, null),
            }
          : us
            ? {
                totalReturn: m(0.1923, 'total_return'),
                annualReturn: m(0.1003, 'annual_return'),
                maxDrawdown: m(0.2881, 'max_drawdown'),
                sharpe: m(0.3456, 'sharpe'),
                icMean: m(0.003, 'IC_mean'),
                rankIc: m(-0.0074, 'rank_ic_mean'),
                icIr: m(0.0121, 'IC_IR'),
                monotonicity: m(0.9, 'monotonicity'),
              }
            : {
                totalReturn: m(-0.0482, 'total_return'),
                annualReturn: m(-0.0914, 'annual_return'),
                maxDrawdown: m(0.124, 'max_drawdown'),
                sharpe: m(-0.48, 'sharpe'),
                icMean: m(-0.0142, 'IC_mean'),
                rankIc: m(-0.0185, 'rank_ic_mean'),
                icIr: m(-0.112, 'IC_IR'),
                monotonicity: m(0.72, 'monotonicity'),
              },
      fetchedAt: '2026-12-11T04:00:00Z',
      warnings: [],
      sections: { chart: { state: 'ready' } },
    },
    chart: {
      dates: dateList,
      series: groupSeries(count, us ? 1 : -1),
      sourceCount: count,
      sampled: false,
    },
  }
  if (name === 'chart-error') {
    base.chart = null
    base.summary.sections.chart = {
      state: 'error',
      code: 'RESULT_TOO_LARGE',
      message: 'Group return chart payload exceeded the output limit.',
    }
  }
  if (name === 'failed' || name === 'running') {
    base.chart = null
    base.summary.sections.chart = { state: 'empty' }
  }
  return base
}
