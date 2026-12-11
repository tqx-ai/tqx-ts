import { requireScopes } from '@modelcontextprotocol/server'
import type { AuthInfo, CallToolResult, McpServer } from '@modelcontextprotocol/server'

import { toolSchema } from '../../../utils/tool-schema'
import { toolIcons } from '../../../utils/icons'
import {
  isToolAuthError,
  oauthSecuritySchemes,
  toolAuthChallenge,
} from '../../../auth/tool-challenge'
import { researchError } from '../../../research/errors'
import { loadFactorReport, type FactorReportContext } from '../../../research/factor-report/load'
import {
  FACTOR_REPORT_META,
  factorViewInput,
  factorViewSummarySchema,
} from '../../../research/factor-report/contract'
import type { FactorReport } from '../../../research/factor-report/contract'
import { summarizeFactorReport } from '../../../research/factor-report/project'
import { factorViewGuidance } from '../../../research/factor-report/guidance'
import { FACTOR_REPORT_URI } from './resource'

function result(data: FactorReport): CallToolResult {
  const summary = summarizeFactorReport(data)
  return {
    structuredContent: summary,
    content: [
      { type: 'text', text: JSON.stringify(summary) },
      { type: 'text', text: factorViewGuidance },
    ],
    _meta: { [FACTOR_REPORT_META]: data },
  }
}

function failure(error: unknown, auth?: AuthInfo): CallToolResult {
  const output = { error: researchError(error) }
  return {
    isError: true,
    ...(isToolAuthError(error) ? { _meta: toolAuthChallenge(auth, ['research:read']) } : {}),
    structuredContent: output,
    content: [{ type: 'text', text: JSON.stringify(output) }],
  }
}

const annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
}

export function registerFactorApp(server: McpServer, context: FactorReportContext) {
  server.registerTool(
    'tqx_open_factor_analysis_view',
    {
      title: 'Qube factor analysis report',
      icons: toolIcons.tqx_research_call,
      description:
        'Show a read-only factor analysis report. Only TQX Qube is supported: pass type="qube". After a user-requested Qube factor analysis reaches status=succeeded, call this automatically unless the user requested text only. Use the submission response id as analysisId; do not ask the user for the type, ID, or another request to show results. Also reopens existing analyses. Does not start an analysis. ' +
        factorViewGuidance,
      inputSchema: toolSchema(factorViewInput),
      outputSchema: toolSchema(factorViewSummarySchema),
      annotations,
      scopeChallenge: requireScopes('research:read'),
      _meta: {
        ui: { resourceUri: FACTOR_REPORT_URI, visibility: ['model', 'app'] },
        ...oauthSecuritySchemes(['research:read']),
      },
    },
    async (input) => {
      try {
        return result(await loadFactorReport(context, input))
      } catch (error) {
        return failure(error, context.auth)
      }
    },
  )
}
