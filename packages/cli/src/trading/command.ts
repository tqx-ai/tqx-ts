import { defineCommand } from 'citty'
import { randomUUID } from 'node:crypto'

import type { CommandRuntime } from '../runtime/command-runtime'
import { CliUsageError } from '../utils/errors'
import { optionalNumber } from '../utils/numbers'

export function createTradingCommand(runtime: CommandRuntime) {
  const agentArgs = {
    agentId: {
      type: 'string',
      description: 'Target AI trading account (required for all-account keys)',
    },
  } as const
  const paginationArgs = {
    ...agentArgs,
    limit: { type: 'string', description: 'Maximum number of results (1-100)' },
    cursor: { type: 'string', description: 'Opaque pagination cursor' },
  } as const

  const orders = defineCommand({
    meta: { name: 'orders', description: 'Inspect and manage orders' },
    subCommands: {
      list: defineCommand({
        meta: { name: 'list', description: 'List current active orders' },
        args: paginationArgs,
        run: ({ args }) =>
          runtime.trading((client) =>
            client.trading.listOrders({
              agentId: args.agentId,
              limit: optionalNumber(args.limit),
              cursor: args.cursor,
            }),
          ),
      }),
      get: defineCommand({
        meta: { name: 'get', description: 'Get a current active order by ID' },
        args: {
          ...agentArgs,
          orderId: { type: 'positional', description: 'Order ID', required: true },
        },
        run: ({ args }) =>
          runtime.trading((client) =>
            client.trading.getOrder(args.orderId, { agentId: args.agentId }),
          ),
      }),
      place: defineCommand({
        meta: {
          name: 'place',
          description: 'Submit an order and return its signal state and order-status snapshot',
        },
        args: {
          ...agentArgs,
          symbol: { type: 'string', required: true, description: 'Symbol such as 00700.HK' },
          side: { type: 'enum', options: ['BUY', 'SELL'], required: true },
          orderType: {
            type: 'enum',
            options: ['MARKET', 'LIMIT'],
            description: 'Order type (defaults to MARKET)',
          },
          quantity: { type: 'string', required: true, description: 'Positive integer quantity' },
          price: { type: 'string', description: 'Required for LIMIT orders' },
          reason: { type: 'string', description: 'Optional order rationale' },
          timeInForce: {
            type: 'enum',
            options: ['DAY'],
            description: 'Order validity (defaults to DAY)',
          },
          idempotencyKey: {
            type: 'string',
            description: 'Stable key used to safely retry this order (generated when omitted)',
          },
          yes: { type: 'boolean', description: 'Confirm order submission' },
        },
        run: ({ args }) =>
          runtime.trading((client) => {
            if (!args.yes) throw new CliUsageError('order submission requires --yes')
            return client.trading.placeOrder({
              agentId: args.agentId,
              symbol: args.symbol!,
              side: args.side!,
              orderType: args.orderType ?? 'MARKET',
              quantity: args.quantity!,
              price: args.price,
              reason: args.reason,
              timeInForce: args.timeInForce ?? 'DAY',
              idempotencyKey: args.idempotencyKey ?? `cli-order-${randomUUID()}`,
            })
          }),
      }),
      modify: defineCommand({
        meta: { name: 'modify', description: 'Modify an order price' },
        args: {
          ...agentArgs,
          orderId: { type: 'positional', description: 'Order ID', required: true },
          price: { type: 'string', required: true, description: 'New positive price' },
        },
        run: ({ args }) =>
          runtime.trading((client) =>
            client.trading.modifyOrder({
              agentId: args.agentId,
              orderId: args.orderId,
              price: args.price,
            }),
          ),
      }),
      cancel: defineCommand({
        meta: {
          name: 'cancel',
          description: 'Request order cancellation; accepted is not the final order status',
        },
        args: {
          ...agentArgs,
          orderId: { type: 'positional', description: 'Order ID', required: true },
        },
        run: ({ args }) =>
          runtime.trading((client) =>
            client.trading.cancelOrder(args.orderId, { agentId: args.agentId }),
          ),
      }),
    },
  })

  return defineCommand({
    meta: { name: 'trading', description: 'Access trading account data and operations' },
    subCommands: {
      account: defineCommand({
        meta: { name: 'account', description: 'Show the trading account' },
        args: {
          ...agentArgs,
          currency: { type: 'enum', options: ['HKD', 'USD'], description: 'Currency filter' },
        },
        run: ({ args }) =>
          runtime.trading((client) =>
            client.trading.getAccount({ agentId: args.agentId, currency: args.currency }),
          ),
      }),
      positions: defineCommand({
        meta: { name: 'positions', description: 'List positions' },
        args: {
          symbol: { type: 'string', description: 'Symbol filter' },
          market: { type: 'enum', options: ['HK', 'US'], description: 'Market filter' },
          ...paginationArgs,
        },
        run: ({ args }) =>
          runtime.trading((client) =>
            client.trading.listPositions({
              agentId: args.agentId,
              symbol: args.symbol,
              market: args.market,
              limit: optionalNumber(args.limit),
              cursor: args.cursor,
            }),
          ),
      }),
      hold: defineCommand({
        meta: { name: 'hold', description: 'Mark the agent active for today without trading' },
        args: agentArgs,
        run: ({ args }) =>
          runtime.trading((client) => client.trading.hold({ agentId: args.agentId })),
      }),
      orders,
      trades: defineCommand({
        meta: { name: 'trades', description: 'List recent trades' },
        args: {
          market: { type: 'enum', options: ['HK', 'US'], description: 'Market filter' },
          orderId: { type: 'string', description: 'Order ID filter' },
          ...paginationArgs,
        },
        run: ({ args }) =>
          runtime.trading((client) =>
            client.trading.listTrades({
              agentId: args.agentId,
              market: args.market,
              orderId: args.orderId,
              limit: optionalNumber(args.limit),
              cursor: args.cursor,
            }),
          ),
      }),
      'cash-flows': defineCommand({
        meta: {
          name: 'cash-flows',
          description:
            'List broker cash-ledger rows in native currency (fails with cash_flows_unsupported when the channel has no complete ledger)',
        },
        args: {
          start: { type: 'string', description: 'Start date YYYY-MM-DD (Hong Kong time)' },
          end: { type: 'string', description: 'End date YYYY-MM-DD (Hong Kong time)' },
          currency: { type: 'string', description: 'Native currency filter, e.g. USD' },
          ...paginationArgs,
        },
        run: ({ args }) =>
          runtime.trading((client) =>
            client.trading.listCashFlows({
              agentId: args.agentId,
              startDate: args.start,
              endDate: args.end,
              currency: args.currency?.trim().toUpperCase(),
              limit: optionalNumber(args.limit),
              cursor: args.cursor,
            }),
          ),
      }),
      signals: defineCommand({
        meta: { name: 'signals', description: 'Inspect trading signals' },
        subCommands: {
          get: defineCommand({
            meta: {
              name: 'get',
              description: 'Get signal state and optional order-status snapshot',
            },
            args: {
              ...agentArgs,
              signalId: { type: 'positional', description: 'Signal ID', required: true },
            },
            run: ({ args }) =>
              runtime.trading((client) =>
                client.trading.getSignal(args.signalId, { agentId: args.agentId }),
              ),
          }),
        },
      }),
    },
  })
}
