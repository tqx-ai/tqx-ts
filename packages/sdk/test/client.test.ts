import { afterEach, describe, expect, it, vi } from 'vitest'
import { safeParse } from 'valibot'

import {
  ApiKeyVerificationDataSchema,
  TqxApiError,
  TqxClient,
  TqxConfigurationError,
  TqxNetworkError,
  TqxProtocolError,
  TqxValidationError,
  type TqxClientOptions,
  PositionDataSchema,
  TradeDataSchema,
  TradingAccountDataSchema,
} from '../src/index'

const now = '2026-07-21T12:00:00Z'

const removedResearchBaseUrlOption: TqxClientOptions = {
  baseUrl: 'https://research-api.example.test',
  // @ts-expect-error researchBaseUrl was removed; use baseUrl for research requests.
  researchBaseUrl: 'https://legacy-research-api.example.test',
}
void removedResearchBaseUrlOption

function response(
  data: unknown,
  init: ResponseInit = {},
  envelope: {
    requestId?: string
    code?: string
    message?: string
  } = {},
): Response {
  return Response.json(
    {
      code: envelope.code ?? '0',
      message: envelope.message ?? 'success',
      data,
      request_id: envelope.requestId ?? 'request-1',
      timestamp: 1_753_094_400_000,
    },
    init,
  )
}

afterEach(() => {
  vi.unstubAllEnvs?.()
  vi.useRealTimers()
})

describe('TqxClient', () => {
  it('uses the build-time trading default when no URL is provided', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(response({ status: 'ok', service: 'panda_openapi', version: '1.0.0' }))
    const client = new TqxClient({ fetch })

    await client.health()

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      'https://build-default-trading-api.example.test/openapi/v1/health',
    )
  })

  it('uses the trading default for User API status and verification', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(response({ status: 'ok', service: 'panda_openapi', version: '1.0.0' }))
      .mockResolvedValueOnce(response({ valid: true }))
    const client = new TqxClient({ apiKey: 'key', fetch })

    await client.user.getStatus()
    await client.user.verify()

    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      'https://build-default-trading-api.example.test/openapi/v1/health',
      'https://build-default-trading-api.example.test/openapi/v1/auth/verify',
    ])
  })

  it('lets a runtime base URL override both explicit client base URLs', async () => {
    vi.stubEnv('TQX_BASE_URL', 'https://runtime-api.example.test')
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        Response.json({
          code: 0,
          data: { id: 42, email: null, username: 'Alice', avatarUrl: null },
        }),
      )
      .mockResolvedValueOnce(response({ items: [], next_cursor: null }))
    const client = new TqxClient({
      baseUrl: 'https://explicit-api.example.test/tqxApi',
      tradingBaseUrl: 'https://explicit-trading.example.test',
      apiKey: 'key',
      fetch,
    })

    await client.user.getUserInfo()
    await client.trading.listPositions()

    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      'https://runtime-api.example.test/tqxApi/user/info',
      'https://runtime-api.example.test/openapi/v1/trading/positions',
    ])
  })

  it.each(['', '/', '/tqxApi', '/tqxApi/'])(
    'resolves gateway and trading paths with suffix %j',
    async (suffix) => {
      vi.stubEnv('TQX_BASE_URL', `https://runtime-api.example.test${suffix}`)
      const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(Response.json({ code: 0, data: { balance: 123 } }))
        .mockResolvedValueOnce(response({ items: [], next_cursor: null }))
      const client = new TqxClient({ apiKey: 'key', fetch })
      await client.user.getBalance()
      await client.trading.listPositions()
      expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
        'https://runtime-api.example.test/tqxApi/userWallet/myWallet',
        'https://runtime-api.example.test/openapi/v1/trading/positions',
      ])
    },
  )

  it('uses TQX_BASE_URL as the runtime override for every request group', async () => {
    vi.stubEnv('TQX_BASE_URL', 'https://runtime-api.example.test')
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(response({ status: 'ok', service: 'panda_openapi', version: '1.0.0' }))
      .mockResolvedValueOnce(response({ valid: true }))
      .mockResolvedValueOnce(
        Response.json({
          code: 0,
          data: {
            factors: [],
            has_more: false,
            next_cursor: null,
            counts: { all: 0, hk: 0, us: 0 },
          },
        }),
      )
    const client = new TqxClient({ apiKey: 'key', clientSource: ' codex ', fetch })

    await client.health()
    await client.auth.verify()
    await client.research.listFactors()

    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      'https://runtime-api.example.test/openapi/v1/health',
      'https://runtime-api.example.test/openapi/v1/auth/verify',
      'https://runtime-api.example.test/tqxApi/qube/api/factors?limit=24',
    ])
    expect(
      fetch.mock.calls.map(([, init]) => new Headers(init?.headers).get('X-TQX-Client-Source')),
    ).toEqual([null, null, null])
  })

  it.each(['', 'Codex CLI', 'codex,claude', 'a'.repeat(33)])(
    'rejects invalid client source %j',
    (clientSource) => {
      expect(() => new TqxClient({ clientSource })).toThrow(TqxConfigurationError)
    },
  )

  it('uses baseUrl for research and tradingBaseUrl for OpenAPI requests', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(response({ valid: true }))
      .mockResolvedValueOnce(
        Response.json({
          code: 0,
          data: {
            id: '507f1f77bcf86cd799439011',
            title: 'close',
            code_type: 'formula',
            market: 'hk',
            source_revision: 1,
            config_revision: 1,
            parameters: {},
          },
        }),
      )
    const client = new TqxClient({
      baseUrl: 'https://research-api.example.test/',
      tradingBaseUrl: 'https://trading-api.example.test/',
      apiKey: 'key',
      fetch,
    })

    await client.auth.verify()
    await expect(
      client.research.createFactor({
        requestId: 'client-create-1',
        title: 'close',
        code: 'close',
        codeType: 'formula',
        market: 'hk',
      }),
    ).resolves.toMatchObject({ id: '507f1f77bcf86cd799439011', market: 'hk' })

    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      'https://trading-api.example.test/openapi/v1/auth/verify',
      'https://research-api.example.test/tqxApi/qube/api/factors',
    ])
  })

  it('reads only the public profile via the authenticated gateway and rejects invalid identities', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        Response.json({ code: '200', data: { id: 42, username: 'Alice', phone: 'private' } }),
      )
      .mockResolvedValueOnce(Response.json({ code: '200', data: { id: 0 } }))
      .mockResolvedValueOnce(
        Response.json(
          { code: 'insufficient_scope', message: 'INSUFFICIENT_SCOPE' },
          { status: 403 },
        ),
      )
    const client = new TqxClient({ baseUrl: 'https://example.test/tqxApi', apiKey: 'key', fetch })
    await expect(client.getUserInfo()).resolves.toEqual({
      uid: '42',
      username: 'Alice',
      email: null,
      avatarUrl: null,
    })
    const [url, init] = fetch.mock.calls[0]!
    expect(String(url)).toBe('https://example.test/tqxApi/user/info')
    expect(init?.method).toBe('GET')
    expect(new Headers(init?.headers).get('X-API-Key')).toBe('key')
    await expect(client.user.getUserInfo()).rejects.toBeInstanceOf(TqxProtocolError)
    await expect(client.getUserInfo()).rejects.toBeInstanceOf(TqxApiError)
  })

  it('uses the non-trading base URL for the User API balance endpoint', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(Response.json({ code: 0, data: { balance: 123.0 } }))
    const client = new TqxClient({
      baseUrl: 'https://user-api.example.test/pandaApi',
      tradingBaseUrl: 'https://trading-api.example.test',
      apiKey: 'key',
      fetch,
    })

    await expect(client.user.getBalance()).resolves.toEqual({ balance: 123.0 })

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      'https://user-api.example.test/pandaApi/userWallet/myWallet',
    )
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('X-API-Key')).toBe('key')
  })

  it('uses the build-time base URL for the User API balance endpoint', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(Response.json({ code: 0, data: { balance: '123.00' } }))
    const client = new TqxClient({ apiKey: 'key', fetch })

    await client.user.getBalance()

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      'https://build-default-api.example.test/tqxApi/userWallet/myWallet',
    )
  })

  it('normalizes wallet-shaped balance responses to balance', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(
        Response.json({ code: 0, data: { userId: 7, computingPower: '123.00', bamboo: '9.00' } }),
      )
    const client = new TqxClient({
      baseUrl: 'https://user-api.example.test/pandaApi',
      apiKey: 'key',
      fetch,
    })

    await expect(client.user.getBalance()).resolves.toEqual({ balance: '123.00' })
  })

  it('rejects an explicitly empty base URL', () => {
    expect(() => new TqxClient({ baseUrl: '', fetch: vi.fn() })).toThrow(TqxConfigurationError)
  })

  it('calls public health without an API key', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(response({ status: 'ok', service: 'panda_openapi', version: '1.0.0' }))
    const client = new TqxClient({ baseUrl: 'https://api.example.test/', fetch })

    await expect(client.health()).resolves.toEqual({
      status: 'ok',
      service: 'panda_openapi',
      version: '1.0.0',
    })
    const [url, init] = fetch.mock.calls[0]!
    expect(String(url)).toBe('https://build-default-trading-api.example.test/openapi/v1/health')
    expect(new Headers(init?.headers).has('X-API-Key')).toBe(false)
  })

  it('verifies an API key through the authenticated endpoint', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response({ valid: true }))
    const client = new TqxClient({
      baseUrl: 'https://api.example.test',
      apiKey: 'sk-test-1234567890123456',
      fetch,
    })

    await expect(client.auth.verify()).resolves.toEqual({ valid: true, message: 'success' })
    const headers = new Headers(fetch.mock.calls[0]?.[1]?.headers)
    expect(headers.get('X-API-Key')).toBe('sk-test-1234567890123456')
  })

  it('validates unwrapped verification data with the public schema', () => {
    expect(safeParse(ApiKeyVerificationDataSchema, { valid: true })).toMatchObject({
      success: true,
      output: { valid: true },
    })
    expect(
      safeParse(ApiKeyVerificationDataSchema, { message: 'success', data: { valid: true } })
        .success,
    ).toBe(false)
  })

  it.each([true, false])(
    'can explicitly set Agent activation to %s when verifying',
    async (activateAgent) => {
      const tradingAccess = {
        account_scope: 'single',
        scopes: ['trade:read'],
        account_count: null,
        agent_ids: null,
      }
      const message = 'Trading account binding status is unavailable'
      const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValue(
          response({ valid: true, trading_access: tradingAccess }, {}, { message }),
        )
      const client = new TqxClient({ apiKey: 'key', fetch })

      await expect(client.auth.verify({ activateAgent })).resolves.toEqual({
        valid: true,
        message,
        trading_access: tradingAccess,
      })
      const [url, init] = fetch.mock.calls[0]!
      expect(new URL(String(url)).searchParams.get('activate_agent')).toBe(String(activateAgent))
      expect(init?.method).toBe('GET')
    },
  )

  it('rejects invalid verification options before fetching', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
    const client = new TqxClient({ apiKey: 'key', fetch })

    await expect(
      // @ts-expect-error JavaScript callers can pass a non-boolean.
      client.user.verify({ activateAgent: 'false' }),
    ).rejects.toBeInstanceOf(TqxValidationError)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('encodes list filters as query parameters', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(response({ items: [], next_cursor: null }))
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'key', fetch })

    await client.trading.listPositions({
      agentId: 'agent-2',
      symbol: '00700.HK',
      market: 'HK',
      limit: 10,
      cursor: 'opaque+/=',
    })

    const url = new URL(String(fetch.mock.calls[0]?.[0]))
    expect(Object.fromEntries(url.searchParams)).toEqual({
      agent_id: 'agent-2',
      symbol: '00700.HK',
      market: 'HK',
      limit: '10',
      cursor: 'opaque+/=',
    })
  })

  it('retries idempotent GET requests after transient network failures', async () => {
    vi.useFakeTimers()
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockRejectedValueOnce(new TypeError('fetch failed again'))
      .mockResolvedValueOnce(response({ status: 'ok', service: 'panda_openapi', version: '1.0.0' }))
    const client = new TqxClient({ tradingBaseUrl: 'https://api.example.test', fetch })

    const promise = client.health()

    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(99)
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetch).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(199)
    expect(fetch).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetch).toHaveBeenCalledTimes(3)

    await expect(promise).resolves.toEqual({
      status: 'ok',
      service: 'panda_openapi',
      version: '1.0.0',
    })
  })

  it.each([502, 503, 504] as const)('retries GET requests after %s responses', async (status) => {
    vi.useFakeTimers()
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        Response.json(
          {
            code: 'service_unavailable',
            message: 'service unavailable',
            data: null,
            request_id: `request-${status}`,
            timestamp: 1,
          },
          {
            status,
            headers: { 'X-Request-ID': `request-${status}` },
          },
        ),
      )
      .mockResolvedValueOnce(response({ status: 'ok', service: 'panda_openapi', version: '1.0.0' }))
    const client = new TqxClient({ tradingBaseUrl: 'https://api.example.test', fetch })

    const promise = client.health()

    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(100)
    expect(fetch).toHaveBeenCalledTimes(2)

    await expect(promise).resolves.toEqual({
      status: 'ok',
      service: 'panda_openapi',
      version: '1.0.0',
    })
  })

  it('preserves the latest retryable response metadata when retries exhaust on a network error', async () => {
    vi.useFakeTimers()
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        Response.json(
          {
            code: 'service_unavailable',
            message: 'service unavailable',
            data: null,
            request_id: 'request-503',
            timestamp: 1,
          },
          {
            status: 503,
            headers: { 'X-Request-ID': 'request-503' },
          },
        ),
      )
      .mockRejectedValueOnce(new TypeError('network unavailable'))
      .mockRejectedValueOnce(new TypeError('network unavailable again'))
    const client = new TqxClient({ tradingBaseUrl: 'https://api.example.test', fetch })

    const error = client.health().catch((caught: unknown) => caught)

    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(100)
    expect(fetch).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(200)
    expect(fetch).toHaveBeenCalledTimes(3)

    await expect(error).resolves.toMatchObject({
      message: 'Unable to reach the TQX API',
      status: 503,
      requestId: 'request-503',
      url: 'https://api.example.test/openapi/v1/health',
    })
  })

  it.each([408, 429] as const)('does not retry GET requests after %s responses', async (status) => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        Response.json(
          {
            code: status === 408 ? 'request_timeout' : 'rate_limited',
            message: status === 408 ? 'request timed out' : 'rate limited',
            data: null,
            request_id: `request-${status}`,
            timestamp: 1,
          },
          {
            status,
            headers: { 'X-Request-ID': `request-${status}` },
          },
        ),
      )
      .mockResolvedValueOnce(response({ status: 'ok', service: 'panda_openapi', version: '1.0.0' }))
    const client = new TqxClient({ tradingBaseUrl: 'https://api.example.test', fetch })

    const error = await client.health().catch((caught: unknown) => caught)

    expect(fetch).toHaveBeenCalledTimes(1)
    expect(error).toBeInstanceOf(TqxApiError)
    expect(error).toMatchObject({
      status,
      code: status === 408 ? 'request_timeout' : 'rate_limited',
      requestId: `request-${status}`,
    })
  })

  it('maps place-order input to the OpenAPI request', async () => {
    const signal = {
      signal_id: 'signal-001',
      state: 'ACCEPTED',
      order_id: 'order-1',
      order_status: 'SUBMITTED',
      message: null,
      created_at: now,
      updated_at: now,
      error_code: null,
      broker_error_id: null,
    }
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(response(signal, { status: 202 }))
    const client = new TqxClient({
      tradingBaseUrl: 'https://api.example.test',
      apiKey: 'key',
      clientSource: ' codex ',
      fetch,
    })

    await expect(
      client.trading.placeOrder({
        agentId: 'agent-2',
        symbol: ' aapl.us ',
        side: 'BUY',
        orderType: 'LIMIT',
        quantity: '2',
        price: '185.50',
        reason: ' breakout ',
        idempotencyKey: 'signal-001',
      }),
    ).resolves.toEqual(signal)

    const [url, init] = fetch.mock.calls[0]!
    expect(new URL(String(url)).searchParams.get('agent_id')).toBe('agent-2')
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('Idempotency-Key')).toBe('signal-001')
    expect(new Headers(init?.headers).get('X-TQX-Client-Source')).toBe('codex')
    expect(JSON.parse(String(init?.body))).toEqual({
      symbol: 'AAPL.US',
      side: 'BUY',
      order_type: 'LIMIT',
      quantity: '2',
      price: '185.50',
      reason: 'breakout',
      time_in_force: 'DAY',
    })
  })

  it('forwards optional client audit headers without changing the request body', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(response({ status: 'ok', service: 'panda_openapi', version: '1.0.0' }))
    const client = new TqxClient({
      tradingBaseUrl: 'https://api.example.test',
      clientMac: 'aa-bb-cc-dd-ee-ff',
      clientVersion: '1.0.0 (beta)',
      fetch,
    })

    await client.health()

    const headers = new Headers(fetch.mock.calls[0]?.[1]?.headers)
    expect(headers.get('X-TQX-Client-MAC')).toBe('AA:BB:CC:DD:EE:FF')
    expect(headers.get('X-TQX-Client-Version')).toBe('1.0.0 (beta)')
  })

  it('does not retry writes without an idempotency key', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new TypeError('fetch failed'))
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'key', fetch })

    await expect(
      client.trading.modifyOrder({
        orderId: 'order-1',
        price: '185.50',
      }),
    ).rejects.toBeInstanceOf(TqxNetworkError)

    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('retries idempotent writes that include an idempotency key', async () => {
    vi.useFakeTimers()
    const signal = {
      signal_id: 'signal-retry-001',
      state: 'ACCEPTED',
      order_id: 'order-1',
      order_status: 'SUBMITTED',
      message: null,
      created_at: now,
      updated_at: now,
      error_code: null,
      broker_error_id: null,
    }
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        Response.json(
          {
            code: 'service_unavailable',
            message: 'service unavailable',
            data: null,
            request_id: 'request-503',
            timestamp: 1,
          },
          {
            status: 503,
            headers: { 'X-Request-ID': 'request-503' },
          },
        ),
      )
      .mockResolvedValueOnce(response(signal, { status: 202 }, { requestId: 'request-202' }))
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'key', fetch })

    const promise = client.trading.placeOrder({
      symbol: 'AAPL.US',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: '2',
      price: '185.50',
      idempotencyKey: 'signal-retry-001',
    })

    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(100)
    expect(fetch).toHaveBeenCalledTimes(2)

    await expect(promise).resolves.toEqual(signal)
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('Idempotency-Key')).toBe(
      'signal-retry-001',
    )
  })

  it('retries research writes that carry a request_id body', async () => {
    vi.useFakeTimers()
    const factor = {
      id: '507f1f77bcf86cd799439011',
      title: 'close',
      description: '',
      market: 'hk',
      code_type: 'formula',
      source_revision: 1,
      config_revision: 1,
      parameters: {},
    }
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        Response.json(
          { code: 'service_unavailable', message: 'service unavailable' },
          { status: 503 },
        ),
      )
      .mockResolvedValueOnce(response(factor, { status: 201 }))
    const client = new TqxClient({
      baseUrl: 'https://api.example.test/tqxApi',
      apiKey: 'key',
      fetch,
    })

    const promise = client.research.createFactor({
      requestId: 'factor-create-retry',
      title: 'close',
      description: '',
      code: 'close',
      codeType: 'formula',
      market: 'hk',
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(100)
    await expect(promise).resolves.toMatchObject({ id: factor.id })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('accepts signal diagnostics when querying a signal', async () => {
    const signal = {
      signal_id: 'signal-001',
      state: 'ACCEPTED',
      order_id: 'order-1',
      order_status: 'SUBMITTED',
      message: null,
      created_at: now,
      updated_at: now,
      error_code: null,
      broker_error_id: null,
    }
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response(signal))
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'key', fetch })

    await expect(client.trading.getSignal('signal-001')).resolves.toEqual(signal)
  })

  it('parses funds-rejection diagnostics fields when querying a rejected signal', async () => {
    const signal = {
      signal_id: 'signal-funds-rejected',
      state: 'REJECTED',
      order_id: null,
      order_status: 'REJECTED',
      message:
        'insufficient buying power: order value is USD 1855.00, available buying power is USD 500.00, shortfall is USD 1355.00.',
      created_at: now,
      updated_at: now,
      error_code: null,
      broker_error_id: null,
      rejection_reason: 'insufficient buying power',
      symbol: 'AAPL.US',
      requested_price: '185.50',
      requested_value: '1855.00',
      available_buying_power: '500.00',
      shortfall: '1355.00',
      currency: 'USD',
      time_in_force: 'DAY',
      market_session: 'REGULAR',
      effective_trade_date: '2026-07-21',
      expire_at: now,
    }
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response(signal))
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'key', fetch })

    await expect(client.trading.getSignal('signal-funds-rejected')).resolves.toEqual(signal)
  })

  it('parses position-rejection diagnostics fields when querying a rejected signal', async () => {
    const signal = {
      signal_id: 'signal-position-rejected',
      state: 'REJECTED',
      order_id: null,
      order_status: 'REJECTED',
      message:
        '00700.HK has 50 shares available; requested 100, exceeding by 50. Short selling is not permitted.',
      created_at: now,
      updated_at: now,
      error_code: null,
      broker_error_id: null,
      rejection_reason: 'insufficient position',
      symbol: '00700.HK',
      total_quantity: '50',
      requested_quantity: '100',
      available_quantity: '50',
      excess_quantity: '50',
      short_selling_allowed: false,
    }
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response(signal))
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'key', fetch })

    await expect(client.trading.getSignal('signal-position-rejected')).resolves.toEqual(signal)
  })

  it('parses session and cancellation metadata when querying an order', async () => {
    const order = {
      order_id: 'order-session-1',
      client_order_id: 'client-order-1',
      symbol: '00700.HK',
      symbol_name: 'Tencent',
      market: 'HK',
      currency: 'HKD',
      side: 'SELL',
      order_type: 'LIMIT',
      status: 'CANCELLING',
      quantity: '100',
      price: '350.00',
      filled_quantity: '0',
      remaining_quantity: '100',
      average_fill_price: null,
      submitted_at: now,
      updated_at: now,
      time_in_force: 'DAY',
      market_session: 'REGULAR',
      effective_trade_date: '2026-07-21',
      expire_at: now,
      cancel_request_id: 'cancel-request-1',
    }
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response(order))
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'key', fetch })

    await expect(client.trading.getOrder('order-session-1')).resolves.toEqual(order)
  })

  it('rejects invalid order styles before making a request', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'key', fetch })

    await expect(
      client.trading.placeOrder({
        symbol: 'AAPL.US',
        side: 'BUY',
        orderType: 'MARKET',
        quantity: '1',
        price: '100',
        idempotencyKey: 'signal-002',
      }),
    ).rejects.toBeInstanceOf(TqxValidationError)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('explains idempotency key validation failures', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'key', fetch })

    const error = await client.trading
      .placeOrder({
        symbol: '00700.HK',
        side: 'BUY',
        orderType: 'MARKET',
        quantity: '100',
        idempotencyKey: 'aaa',
      })
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(TqxValidationError)
    expect(error).toMatchObject({
      issues: [
        {
          message: 'Must be at least 8 characters',
          path: [{ key: 'idempotencyKey' }],
        },
      ],
    })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('throws a typed API error for non-success envelopes', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      Response.json(
        {
          code: 'invalid_api_key',
          message: 'API key is invalid',
          data: null,
          request_id: 'request-401',
          timestamp: 1,
        },
        { status: 401 },
      ),
    )
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'bad', fetch })

    const error = await client.auth.verify().catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(TqxApiError)
    expect(error).toMatchObject({ status: 401, code: 'invalid_api_key', requestId: 'request-401' })
  })

  it('preserves the agent cooldown order rejection code and message', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      Response.json(
        {
          code: 'agent_cooldown',
          message: 'order rejected: the bound agent is in cooldown and cannot place orders',
          data: null,
          request_id: 'request-cooldown',
          timestamp: 1,
        },
        { status: 409 },
      ),
    )
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'key', fetch })

    const error = await client.trading
      .placeOrder({
        symbol: '00700.HK',
        side: 'BUY',
        orderType: 'MARKET',
        quantity: '100',
        idempotencyKey: 'signal-cooldown',
      })
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(TqxApiError)
    expect(error).toMatchObject({
      code: 'agent_cooldown',
      message: 'order rejected: the bound agent is in cooldown and cannot place orders',
      status: 409,
      requestId: 'request-cooldown',
    })
  })

  it('preserves business data attached to API errors', async () => {
    const rejection = {
      signal_id: 'signal-rejected',
      state: 'REJECTED',
      order_id: null,
      order_status: 'REJECTED',
      message: 'insufficient funds or buying power',
      error_code: 'ORDER_INSERT_ERROR_20001',
      broker_error_id: 20001,
      rejection_reason: 'broker says buying power is insufficient',
      created_at: now,
      updated_at: now,
    }
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      Response.json(
        {
          code: 'insufficient_funds',
          message: rejection.message,
          data: rejection,
          request_id: 'request-rejected',
          timestamp: 1,
        },
        { status: 409 },
      ),
    )
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'key', fetch })

    const error = await client.trading
      .placeOrder({
        symbol: '00700.HK',
        side: 'BUY',
        orderType: 'MARKET',
        quantity: '100',
        idempotencyKey: 'signal-rejected',
      })
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(TqxApiError)
    expect(error).toMatchObject({
      code: 'insufficient_funds',
      status: 409,
      data: rejection,
    })
  })

  it('preserves classified 422 rejection details without reclassifying them', async () => {
    const rejection = {
      signal_id: 'signal-lot-size',
      state: 'REJECTED',
      order_id: null,
      order_status: 'REJECTED',
      message: 'order quantity does not match the market lot size',
      error_code: 'ORDER_INSERT_ERROR_5001',
      broker_error_id: -110045,
      rejection_reason: 'Huatai rejected the quantity: invalid lot size',
      created_at: now,
      updated_at: now,
    }
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      Response.json(
        {
          code: 'invalid_lot_size',
          message: rejection.message,
          data: rejection,
          request_id: 'request-lot-size',
          timestamp: 1,
        },
        { status: 422 },
      ),
    )
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'key', fetch })

    const error = await client.trading
      .placeOrder({
        symbol: '00700.HK',
        side: 'SELL',
        orderType: 'LIMIT',
        quantity: '100',
        price: '350',
        idempotencyKey: 'signal-lot-size',
      })
      .catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(TqxApiError)
    expect(error).toMatchObject({
      status: 422,
      code: 'invalid_lot_size',
      requestId: 'request-lot-size',
      data: { rejection_reason: rejection.rejection_reason, broker_error_id: -110045 },
    })
  })

  it('rejects successful responses whose data violates the schema', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response({ valid: false }))
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'key', fetch })

    await expect(client.auth.verify()).rejects.toBeInstanceOf(TqxProtocolError)
  })

  it('reports non-JSON response diagnostics', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response('<html>upstream unavailable</html>', {
        status: 500,
        headers: {
          'Content-Type': 'text/html',
          'X-Request-ID': 'request-non-json',
        },
      }),
    )
    const client = new TqxClient({
      baseUrl: 'https://api.example.test/pandaApi',
      apiKey: 'key',
      fetch,
    })

    const error = await client.research.listFactors().catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(TqxProtocolError)
    expect(error).toMatchObject({
      status: 500,
      requestId: 'request-non-json',
      contentType: 'text/html',
      url: 'https://api.example.test/pandaApi/qube/api/factors?limit=24',
    })
  })

  it('does not treat a direct research payload with a code field as a gateway envelope', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      Response.json({
        code: 'python source',
        request_id: 'raw-result',
        rows: [],
        total: 0,
        offset: 0,
        limit: 1,
        has_more: false,
      }),
    )
    const client = new TqxClient({
      baseUrl: 'https://api.example.test/tqxApi',
      apiKey: 'key',
      fetch,
    })
    await expect(
      client.research.getBacktestResultPage('507f1f77bcf86cd799439011', { field: 'trades' }),
    ).resolves.toMatchObject({ rows: [], total: 0 })
  })

  it('covers the remaining account, order, trade and signal operations', async () => {
    const account = {
      account_id: 101,
      future_field: 'preserved',
      mode: 'PAPER',
      base_currency: 'HKD',
      total_assets: '1000.00',
      cash: '500.00',
      available_cash: '450.00',
      frozen_cash: '50.00',
      buying_power: '450.00',
      market_value: '500.00',
      unrealized_pnl: '10.00',
      as_of: now,
      is_stale: false,
    }
    const order = {
      order_id: 'order/1',
      client_order_id: null,
      symbol: 'AAPL.US',
      symbol_name: 'Apple',
      market: 'US',
      currency: 'USD',
      side: 'BUY',
      order_type: 'LIMIT',
      status: 'SUBMITTED',
      quantity: '2',
      price: '185.50',
      filled_quantity: '0',
      remaining_quantity: '2',
      average_fill_price: null,
      submitted_at: now,
      updated_at: now,
    }
    const trade = {
      trade_id: 'trade-1',
      order_id: 'order/1',
      symbol: 'AAPL.US',
      symbol_name: 'Apple',
      market: 'US',
      currency: 'USD',
      side: 'BUY',
      quantity: '2',
      price: '185.50',
      amount: '371.00',
      commission: '1.00',
      executed_at: now,
    }
    const signal = {
      signal_id: 'signal-remaining',
      state: 'ACCEPTED',
      order_id: 'order/1',
      order_status: 'SUBMITTED',
      message: null,
      created_at: now,
      updated_at: now,
    }
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(response(account))
      .mockResolvedValueOnce(response({ items: [order], next_cursor: null }))
      .mockResolvedValueOnce(response(order))
      .mockResolvedValueOnce(response({ order_id: 'order/1', accepted: true }, { status: 202 }))
      .mockResolvedValueOnce(response({ order_id: 'order/1', accepted: true }, { status: 202 }))
      .mockResolvedValueOnce(response({ items: [trade], next_cursor: null }))
      .mockResolvedValueOnce(response(signal))
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'key', fetch })

    await expect(
      client.trading.getAccount({ currency: 'HKD', agentId: 'agent-2' }),
    ).resolves.toEqual(account)
    expect(safeParse(TradingAccountDataSchema, { ...account, account_id: '101' }).success).toBe(
      true,
    )
    expect(
      safeParse(TradingAccountDataSchema, { ...account, mode: 'LIVE', broker: 'future_broker' })
        .success,
    ).toBe(true)
    for (const broker of [null, '', 42]) {
      expect(
        safeParse(TradingAccountDataSchema, { ...account, mode: 'LIVE', broker }).success,
      ).toBe(false)
    }
    await expect(client.trading.listOrders({ limit: 1, agentId: 'agent-2' })).resolves.toEqual({
      items: [order],
      next_cursor: null,
    })
    await expect(client.trading.getOrder('order/1', { agentId: 'agent-2' })).resolves.toEqual(order)
    await expect(
      client.trading.modifyOrder({ orderId: 'order/1', price: '186.00', agentId: 'agent-2' }),
    ).resolves.toEqual({ order_id: 'order/1', accepted: true })
    await expect(client.trading.cancelOrder('order/1', { agentId: 'agent-2' })).resolves.toEqual({
      order_id: 'order/1',
      accepted: true,
    })
    await expect(
      client.trading.listTrades({ market: 'US', orderId: 'order/1', limit: 5, agentId: 'agent-2' }),
    ).resolves.toEqual({ items: [trade], next_cursor: null })
    await expect(
      client.trading.getSignal('signal-remaining', { agentId: 'agent-2' }),
    ).resolves.toEqual(signal)

    for (const [url, init] of fetch.mock.calls) {
      expect(new URL(String(url)).searchParams.get('agent_id')).toBe('agent-2')
      expect(new Headers(init?.headers).get('X-API-Key')).toBe('key')
    }
    await expect(client.trading.getAccount({ agentId: 'invalid id' })).rejects.toBeInstanceOf(
      TqxValidationError,
    )
    expect(fetch).toHaveBeenCalledTimes(7)
    expect(String(fetch.mock.calls[2]?.[0])).toContain('/orders/order%2F1')
    expect(fetch.mock.calls[3]?.[1]?.method).toBe('PATCH')
    expect(fetch.mock.calls[4]?.[1]?.method).toBe('DELETE')
    expect(String(fetch.mock.calls[5]?.[0])).toContain('order_id=order%2F1')
  })

  it('lists cash flows with snake_case query parameters', async () => {
    const flow = {
      flow_id: 'LPabc',
      currency: 'USD',
      amount: '-338.20',
      direction: 'OUT',
      category: null,
      symbol: 'AVGO.US',
      occurred_at: '2026-10-21T14:31:02Z',
      business_date: null,
      settle_date: null,
      settlement_status: null,
      reference_id: null,
      order_id: null,
      broker_type: null,
      business_name: 'BuyContract-Stocks',
      description: 'AVGO',
    }
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(response({ items: [flow], next_cursor: 'next' }))
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'key', fetch })

    await expect(
      client.trading.listCashFlows({
        agentId: 'agent-2',
        startDate: '2026-10-01',
        endDate: '2026-10-21',
        currency: 'USD',
        limit: 20,
      }),
    ).resolves.toEqual({ items: [flow], next_cursor: 'next' })

    const url = new URL(String(fetch.mock.calls[0]?.[0]))
    expect(url.pathname).toBe('/openapi/v1/trading/cash-flows')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      agent_id: 'agent-2',
      start_date: '2026-10-01',
      end_date: '2026-10-21',
      currency: 'USD',
      limit: '20',
    })
  })

  it('marks the agent active for today with the hold endpoint', async () => {
    const activity = {
      agent_id: 'agent-1',
      activity_date: '2026-10-28',
      is_active: true,
      first_active_at: '2026-10-28T02:03:04Z',
      newly_marked: true,
    }
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(async () => response(activity))
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'key', fetch })

    await expect(client.trading.hold()).resolves.toEqual(activity)

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      'https://build-default-trading-api.example.test/openapi/v1/trading/hold',
    )
    expect(fetch.mock.calls[0]?.[1]?.method).toBe('POST')
    expect(fetch.mock.calls[0]?.[1]?.body).toBeUndefined()
    await expect(client.trading.hold({ agentId: 'agent-1' })).resolves.toEqual(activity)
    expect(new URL(String(fetch.mock.calls[1]?.[0])).searchParams.get('agent_id')).toBe('agent-1')
  })

  it('rejects malformed cash flow dates before sending a request', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'key', fetch })

    await expect(client.trading.listCashFlows({ startDate: '2026/10/01' })).rejects.toBeInstanceOf(
      TqxValidationError,
    )
    expect(fetch).not.toHaveBeenCalled()
  })

  it('surfaces cash_flows_unsupported as an API error instead of an empty list', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(
      Response.json(
        {
          code: 'cash_flows_unsupported',
          message: 'cash flows are not available for this trading channel',
          data: { feature: 'cash_flows' },
          request_id: 'request-unsupported',
          timestamp: 1,
        },
        { status: 501 },
      ),
    )
    const client = new TqxClient({ baseUrl: 'https://api.example.test', apiKey: 'key', fetch })

    await expect(client.trading.listCashFlows()).rejects.toMatchObject({
      code: 'cash_flows_unsupported',
      status: 501,
    })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

describe('trade fee fields', () => {
  const trade = {
    trade_id: 'trade-1',
    order_id: 'order-1',
    symbol: '02015.HK',
    symbol_name: 'Li Auto',
    market: 'HK',
    currency: 'HKD',
    side: 'SELL',
    quantity: '100',
    price: '44.9',
    amount: '4490',
    commission: '3.0',
    executed_at: now,
  }

  it('accepts trades from servers that do not send fee fields', () => {
    expect(safeParse(TradeDataSchema, trade).success).toBe(true)
  })

  it('accepts total and itemized fees, or null when unavailable', () => {
    expect(
      safeParse(TradeDataSchema, {
        ...trade,
        total_fees: '23.57',
        fees: { commission: '3.0', stamp_duty: '5.0' },
      }).success,
    ).toBe(true)
    expect(safeParse(TradeDataSchema, { ...trade, total_fees: null, fees: null }).success).toBe(
      true,
    )
  })

  it('rejects non-string fee amounts', () => {
    expect(safeParse(TradeDataSchema, { ...trade, fees: { commission: 3 } }).success).toBe(false)
  })
})

describe('additive currency and cash fields', () => {
  const account = {
    account_id: 'LBPT10100047',
    mode: 'LIVE',
    base_currency: 'HKD',
    total_assets: '13742308.18',
    cash: '8524679.52',
    available_cash: '-1827995.3',
    frozen_cash: '0.0',
    buying_power: '11021745.41',
    market_value: '5515583.2187',
    unrealized_pnl: '-429204.8021',
    as_of: now,
    is_stale: false,
  }

  it('accepts accounts with or without per-currency cash balances', () => {
    expect(safeParse(TradingAccountDataSchema, account).success).toBe(true)
    expect(safeParse(TradingAccountDataSchema, { ...account, cash_balances: null }).success).toBe(
      true,
    )
    expect(
      safeParse(TradingAccountDataSchema, {
        ...account,
        cash_balances: [
          {
            currency: 'USD',
            available_cash: '601202.10',
            frozen_cash: '0',
            settling_cash: null,
            withdrawable_cash: null,
          },
        ],
      }).success,
    ).toBe(true)
  })

  it('accepts a position price currency that differs from the amount currency', () => {
    const position = {
      symbol: 'XPEV.US',
      symbol_name: 'XPeng',
      market: 'US',
      currency: 'HKD',
      side: 'LONG',
      quantity: '18700',
      available_quantity: '18700',
      average_cost: '10.64',
      last_price: '9.07',
      market_value: '1328835.6323',
      unrealized_pnl: '-230018.9573',
      unrealized_pnl_ratio: '-0.147556',
      as_of: now,
    }
    expect(safeParse(PositionDataSchema, position).success).toBe(true)
    expect(safeParse(PositionDataSchema, { ...position, price_currency: 'USD' }).success).toBe(true)
    expect(safeParse(PositionDataSchema, { ...position, price_currency: null }).success).toBe(true)
  })
})
