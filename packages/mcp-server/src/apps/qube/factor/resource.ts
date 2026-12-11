import { readFile } from 'node:fs/promises'
import { RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server'
import { ProtocolError, ProtocolErrorCode, requireScopes } from '@modelcontextprotocol/server'
import type { AuthInfo, McpServer, Resource } from '@modelcontextprotocol/server'

import { injectBacktestWebBaseUrl } from '../../../utils/backtest-html'

export const FACTOR_REPORT_URI = 'ui://tqx/qube/factor/analysis-v1.html'
export const FACTOR_REPORT_MIME = RESOURCE_MIME_TYPE
export const factorReportPath = new URL(
  '../../../../dist/apps/qube/factor/analysis-v1.html',
  import.meta.url,
)
export const factorReportResource: Resource = {
  name: 'qube-factor-analysis-report',
  title: 'TQX Qube factor analysis report',
  uri: FACTOR_REPORT_URI,
  mimeType: FACTOR_REPORT_MIME,
  description: 'Interactive read-only report for a Qube factor analysis.',
}

export async function readFactorReportHtml(webBaseUrl?: string) {
  let html: string
  try {
    html = await readFile(factorReportPath, 'utf8')
  } catch {
    throw new Error(
      'Factor Analysis App build missing; run bun run --cwd packages/mcp-server build:ui',
    )
  }
  return injectBacktestWebBaseUrl(html, webBaseUrl)
}

export function registerFactorReportResource(
  server: McpServer,
  auth?: AuthInfo,
  webBaseUrl?: string,
) {
  server.registerResource(
    factorReportResource.name,
    FACTOR_REPORT_URI,
    {
      title: factorReportResource.title,
      mimeType: FACTOR_REPORT_MIME,
      description: factorReportResource.description,
      scopeChallenge: requireScopes('research:read'),
    },
    async () => {
      if (!auth?.scopes.includes('research:read'))
        throw new ProtocolError(
          ProtocolErrorCode.InvalidRequest,
          'Research resource authorization required',
        )
      try {
        return {
          contents: [
            {
              uri: FACTOR_REPORT_URI,
              mimeType: FACTOR_REPORT_MIME,
              text: await readFactorReportHtml(webBaseUrl),
              _meta: {
                ui: {
                  prefersBorder: false,
                  csp: {
                    connectDomains: [],
                    resourceDomains: [],
                    frameDomains: [],
                    baseUriDomains: [],
                  },
                  permissions: {},
                },
              },
            },
          ],
        }
      } catch {
        throw new ProtocolError(
          ProtocolErrorCode.InternalError,
          'Factor Analysis App build unavailable',
        )
      }
    },
  )
}
