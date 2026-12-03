import type { McpServer } from '@modelcontextprotocol/server'
import { requireScopes } from '@modelcontextprotocol/server'

import { operations } from '../../trading/operations'
import { controlSchema } from '../../trading/schemas'
import { registerTradingTool, result, type TradingToolContext } from './shared'

export function registerControl(server: McpServer, context: TradingToolContext): void {
  registerTradingTool(
    server,
    context,
    {
      name: 'tqx_trading_control',
      schema: controlSchema,
      write: true,
      scopeChallenge: requireScopes(operations.hold.scope),
      oauthScopes: [operations.hold.scope],
      idempotent: true,
      description:
        'Mark the selected trading account active for today with action hold. Requires trade:read and a fresh token exchange. Uses the server activity_date. With all-account authorization, pass request.agentId.',
    },
    async (request, auth) =>
      result(
        'trading.control',
        await context.gateway.call(auth, 'hold', { agentId: request.agentId }),
        context.now,
      ),
  )
}
