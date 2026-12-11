import { BACKTEST_WEB_BASE_URL_META } from '../../../utils/backtest-html'
import { buildFactorUrl } from '../../../utils/factor-url'

export function buildFactorDetailsUrl(factorId: string, analysisId?: string): string {
  const webBaseUrl =
    typeof document === 'undefined'
      ? undefined
      : document.querySelector<HTMLMetaElement>(`meta[name="${BACKTEST_WEB_BASE_URL_META}"]`)
          ?.content
  return buildFactorUrl(factorId, analysisId, webBaseUrl || undefined)
}
