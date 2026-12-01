import { DEFAULT_WEB_BASE_URL } from './config'

export const BACKTEST_WEB_BASE_URL_META = 'tqx-web-base-url'

export function injectBacktestWebBaseUrl(html: string, webBaseUrl = DEFAULT_WEB_BASE_URL): string {
  if (!html.includes('</head>')) throw new Error('Backtest App HTML is missing </head>')
  const content = webBaseUrl
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
  const meta = `<meta name="${BACKTEST_WEB_BASE_URL_META}" content="${content}">`
  return html.replace('</head>', () => `${meta}\n</head>`)
}
