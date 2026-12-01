import { DEFAULT_WEB_BASE_URL } from './config'

export function buildStrategyUrl(strategyId: string, webBaseUrl = DEFAULT_WEB_BASE_URL): string {
  return new URL('/qube/strategies/' + encodeURIComponent(strategyId), webBaseUrl).href
}
