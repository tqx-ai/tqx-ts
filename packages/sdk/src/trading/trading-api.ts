import * as v from 'valibot'

import { TqxValidationError } from '../errors'
import {
  AccountOptionsSchema,
  AgentActivityDataSchema,
  CancelOrderDataSchema,
  CashFlowsDataSchema,
  CashFlowsOptionsSchema,
  ModifyOrderDataSchema,
  ModifyOrderInputSchema,
  OrderDataSchema,
  OrdersDataSchema,
  PaginationOptionsSchema,
  PlaceOrderInputSchema,
  PositionsDataSchema,
  PositionsOptionsSchema,
  SignalDataSchema,
  TradesDataSchema,
  TradesOptionsSchema,
  TradingAccountDataSchema,
  TradingAgentOptionsSchema,
  type AccountOptions,
  type AgentActivityData,
  type CancelOrderData,
  type CashFlowsData,
  type CashFlowsOptions,
  type ModifyOrderData,
  type ModifyOrderInput,
  type OrderData,
  type OrdersData,
  type PaginationOptions,
  type PlaceOrderInput,
  type PositionsData,
  type PositionsOptions,
  type SignalData,
  type TradesData,
  type TradesOptions,
  type TradingAccountData,
  type TradingAgentOptions,
} from './schemas'
import APIs from '../config/APIs'

export interface TradingApi {
  getAccount(options?: AccountOptions): Promise<TradingAccountData>
  listPositions(options?: PositionsOptions): Promise<PositionsData>
  listOrders(options?: PaginationOptions): Promise<OrdersData>
  getOrder(orderId: string, options?: TradingAgentOptions): Promise<OrderData>
  /** Returns a signal envelope; `state` is not the linked order's final status. */
  placeOrder(input: PlaceOrderInput): Promise<SignalData>
  modifyOrder(input: ModifyOrderInput): Promise<ModifyOrderData>
  /** Acknowledges a cancellation request; it does not confirm `CANCELLED`. */
  cancelOrder(orderId: string, options?: TradingAgentOptions): Promise<CancelOrderData>
  listTrades(options?: TradesOptions): Promise<TradesData>
  /**
   * Lists broker cash-ledger rows in their native currency. Rejects with
   * `TqxApiError` code `cash_flows_unsupported` when the account's channel
   * cannot provide a complete ledger; an empty list is never used for that.
   */
  listCashFlows(options?: CashFlowsOptions): Promise<CashFlowsData>
  /** Marks the agent active for today without placing a trade. */
  hold(options?: TradingAgentOptions): Promise<AgentActivityData>
  getSignal(signalId: string, options?: TradingAgentOptions): Promise<SignalData>
}

export interface TradingRequestOptions<
  TSchema extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>,
> {
  schema: TSchema
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  query?: Record<string, string | number | undefined>
  body?: unknown
  headers?: Record<string, string>
}

export type TradingRequest = <TSchema extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>>(
  path: string,
  options: TradingRequestOptions<TSchema>,
) => Promise<v.InferOutput<TSchema>>

/**
 * Maps the public trading API to validated OpenAPI requests.
 * Transport and response-envelope handling remain owned by TqxClient.
 */
export class TradingApiClient implements TradingApi {
  readonly #request: TradingRequest

  constructor(request: TradingRequest) {
    this.#request = request
  }

  async getAccount(options: AccountOptions = {}): Promise<TradingAccountData> {
    const input = parseInput(AccountOptionsSchema, options)
    return this.#request(APIs.ACCOUNT, {
      schema: TradingAccountDataSchema,
      query: { agent_id: input.agentId, currency: input.currency },
    })
  }

  async listPositions(options: PositionsOptions = {}): Promise<PositionsData> {
    const input = parseInput(PositionsOptionsSchema, options)
    return this.#request(APIs.POSITIONS, {
      schema: PositionsDataSchema,
      query: {
        agent_id: input.agentId,
        symbol: input.symbol,
        market: input.market,
        limit: input.limit,
        cursor: input.cursor,
      },
    })
  }

  async listOrders(options: PaginationOptions = {}): Promise<OrdersData> {
    const input = parseInput(PaginationOptionsSchema, options)
    return this.#request(APIs.ORDERS, {
      schema: OrdersDataSchema,
      query: { agent_id: input.agentId, limit: input.limit, cursor: input.cursor },
    })
  }

  async getOrder(orderId: string, options: TradingAgentOptions = {}): Promise<OrderData> {
    const input = parseInput(TradingAgentOptionsSchema, options)
    return this.#request(`${APIs.ORDERS}/${encodeIdentifier(orderId, 'order ID')}`, {
      query: { agent_id: input.agentId },
      schema: OrderDataSchema,
    })
  }

  async placeOrder(input: PlaceOrderInput): Promise<SignalData> {
    const parsed = parseInput(PlaceOrderInputSchema, input)
    return this.#request(APIs.ORDERS, {
      schema: SignalDataSchema,
      query: { agent_id: parsed.agentId },
      method: 'POST',
      headers: { 'Idempotency-Key': parsed.idempotencyKey },
      body: {
        symbol: parsed.symbol,
        side: parsed.side,
        order_type: parsed.orderType,
        quantity: parsed.quantity,
        price: parsed.price,
        reason: parsed.reason || undefined,
        time_in_force: parsed.timeInForce ?? 'DAY',
      },
    })
  }

  async modifyOrder(input: ModifyOrderInput): Promise<ModifyOrderData> {
    const parsed = parseInput(ModifyOrderInputSchema, input)
    return this.#request(`${APIs.ORDERS}/${encodeIdentifier(parsed.orderId, 'order ID')}`, {
      schema: ModifyOrderDataSchema,
      query: { agent_id: parsed.agentId },
      method: 'PATCH',
      body: { price: parsed.price },
    })
  }

  async cancelOrder(orderId: string, options: TradingAgentOptions = {}): Promise<CancelOrderData> {
    const input = parseInput(TradingAgentOptionsSchema, options)
    return this.#request(`${APIs.ORDERS}/${encodeIdentifier(orderId, 'order ID')}`, {
      query: { agent_id: input.agentId },
      schema: CancelOrderDataSchema,
      method: 'DELETE',
    })
  }

  async listTrades(options: TradesOptions = {}): Promise<TradesData> {
    const input = parseInput(TradesOptionsSchema, options)
    return this.#request(APIs.TRADES, {
      schema: TradesDataSchema,
      query: {
        agent_id: input.agentId,
        market: input.market,
        order_id: input.orderId,
        limit: input.limit,
        cursor: input.cursor,
      },
    })
  }

  async listCashFlows(options: CashFlowsOptions = {}): Promise<CashFlowsData> {
    const input = parseInput(CashFlowsOptionsSchema, options)
    return this.#request(APIs.CASH_FLOWS, {
      schema: CashFlowsDataSchema,
      query: {
        agent_id: input.agentId,
        start_date: input.startDate,
        end_date: input.endDate,
        currency: input.currency,
        limit: input.limit,
        cursor: input.cursor,
      },
    })
  }

  async hold(options: TradingAgentOptions = {}): Promise<AgentActivityData> {
    const input = parseInput(TradingAgentOptionsSchema, options)
    return this.#request(APIs.HOLD, {
      query: { agent_id: input.agentId },
      schema: AgentActivityDataSchema,
      method: 'POST',
    })
  }

  async getSignal(signalId: string, options: TradingAgentOptions = {}): Promise<SignalData> {
    const input = parseInput(TradingAgentOptionsSchema, options)
    return this.#request(`${APIs.SIGNALS}/${encodeIdentifier(signalId, 'signal ID', 8)}`, {
      query: { agent_id: input.agentId },
      schema: SignalDataSchema,
    })
  }
}

function parseInput<TSchema extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>>(
  schema: TSchema,
  input: unknown,
): v.InferOutput<TSchema> {
  const result = v.safeParse(schema, input)
  if (!result.success) throw new TqxValidationError('Invalid SDK input', result.issues)
  return result.output
}

function encodeIdentifier(value: string, name: string, minLength = 1): string {
  const result = v.safeParse(v.pipe(v.string(), v.minLength(minLength), v.maxLength(128)), value)
  if (!result.success) throw new TqxValidationError(`Invalid ${name}`, result.issues)
  return encodeURIComponent(result.output)
}
