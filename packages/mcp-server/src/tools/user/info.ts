import type { AuthInfo, CallToolResult, McpServer } from '@modelcontextprotocol/server'
import * as v from 'valibot'

import { SUPPORTED_SCOPES } from '../../auth/scopes'
import { isToolAuthError, oauthSecuritySchemes, toolAuthChallenge } from '../../auth/tool-challenge'
import { ResearchError, researchError } from '../../research/errors'
import type { ResearchGateway } from '../../research/gateway'
import { toolIcons } from '../../utils/icons'
import { toolSchema } from '../../utils/tool-schema'
import { userInfoInput, userInfoOutputSchema, userInfoResponseSchema } from './schemas'

function result(output: Record<string, unknown>, isError = false): CallToolResult {
  return {
    ...(isError ? { isError: true } : {}),
    structuredContent: output,
    content: [{ type: 'text', text: JSON.stringify(output) }],
  }
}

export function registerUserInfoTool(
  server: McpServer,
  context: { auth?: AuthInfo; gateway: ResearchGateway },
): void {
  server.registerTool(
    'tqx_user_info',
    {
      icons: toolIcons.tqx_user_info,
      description:
        'Read the currently authenticated TQX user profile and session info (uid, email, username, avatarUrl, scopes). Requires a valid MCP session and no extra business scope.',
      inputSchema: toolSchema(userInfoInput),
      // Any authenticated MCP token may read basic user profile info via a scope-free exchange.
      scopeChallenge: () => undefined,
      _meta: { ui: { visibility: ['model'] }, ...oauthSecuritySchemes([]) },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      try {
        const uid =
          typeof context.auth?.extra?.sub === 'string' ? context.auth.extra.sub.trim() : ''
        if (!context.auth || !uid)
          throw new ResearchError('AUTHORIZATION_REQUIRED', 'User info authorization required')
        const raw = await context.gateway.getUserInfo(context.auth)
        const profile = v.safeParse(userInfoResponseSchema, raw)
        if (!profile.success || profile.output.id !== uid)
          throw new ResearchError('INVALID_RESPONSE', 'Invalid user info response')
        const scopes = SUPPORTED_SCOPES.filter((scope) => context.auth!.scopes.includes(scope))
        const output = v.safeParse(userInfoOutputSchema, {
          uid,
          email: profile.output.email,
          username: profile.output.username,
          avatarUrl: profile.output.avatarUrl,
          scopes,
        })
        if (!output.success)
          throw new ResearchError('INVALID_RESPONSE', 'Invalid user info response')
        return result(output.output)
      } catch (error) {
        return {
          ...result({ error: researchError(error) }, true),
          ...(isToolAuthError(error) ? { _meta: toolAuthChallenge(context.auth, []) } : {}),
        }
      }
    },
  )
}
