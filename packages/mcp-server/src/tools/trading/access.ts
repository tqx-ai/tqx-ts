import type { McpServer } from '@modelcontextprotocol/server'
import * as v from 'valibot'

import { tradingScopes } from '../../trading/schemas'
import { registerTradingTool, result, type TradingToolContext } from './shared'

export function registerAccess(server: McpServer, context: TradingToolContext): void {
  registerTradingTool(
    server,
    context,
    {
      name: 'tqx_trading_access',
      schema: v.strictObject({}),
      oauthScopes: [],
      scopeChallenge: () => undefined,
      description:
        'Inspect the authorized trading access. Returns whether the authorization is for no account, one account, or all owned accounts, the granted trading scopes, the number of currently usable accounts, and their Agent IDs. Use this before selecting request.agentId for other Trading tools.',
    },
    async (_request, auth) => {
      const scopes = tradingScopes.filter((scope) => auth.scopes.includes(scope))
      // An empty-scope exchange drops the account binding on write-only grants.
      const readScope = scopes.find((scope) => scope !== 'order:write')
      const { trading_access } = await context.gateway.call(auth, 'access', {
        tokenScopes: readScope ? [readScope] : scopes,
        query: { activate_agent: 'false' },
      })
      return result('trading.access', { ...trading_access, scopes }, context.now)
    },
  )
}
