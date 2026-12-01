import { BACKTEST_WEB_BASE_URL_META } from '../../../utils/backtest-html'
import { buildStrategyUrl } from '../../../utils/strategy-url'

export function buildBacktestStrategyUrl(strategyId: string): string {
  const webBaseUrl = document.querySelector<HTMLMetaElement>(
    `meta[name="${BACKTEST_WEB_BASE_URL_META}"]`,
  )?.content
  return buildStrategyUrl(strategyId, webBaseUrl || undefined)
}
