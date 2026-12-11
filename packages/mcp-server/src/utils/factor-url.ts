import { DEFAULT_WEB_BASE_URL } from './config'

export function buildFactorUrl(
  factorId: string,
  analysisId?: string,
  webBaseUrl = DEFAULT_WEB_BASE_URL,
): string {
  const url = new URL('/qube/factors/' + encodeURIComponent(factorId), webBaseUrl)
  if (analysisId) {
    url.searchParams.set('run', analysisId)
    url.searchParams.set('factor_view', 'analyses')
  }
  return url.href
}
