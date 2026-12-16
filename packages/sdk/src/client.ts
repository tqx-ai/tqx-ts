import * as v from 'valibot'

import {
  TqxApiError,
  TqxConfigurationError,
  TqxNetworkError,
  TqxProtocolError,
  TqxValidationError,
} from './errors'
import {
  ApiEnvelopeSchema,
  ApiKeyVerificationDataSchema,
  HealthDataSchema,
  type ApiKeyVerificationResult,
  type HealthData,
} from './schemas'
import APIs from './config/APIs'
import { ResearchApiClient, type ResearchApi } from './research/api'
import { TradingApiClient, type TradingApi } from './trading/trading-api'
import {
  UserApiClient,
  type UserApi,
  type VerifyApiKeyOptions,
  type UserInfo,
} from './user/user-api'
import { BugsApiClient, type BugsApi } from './bug-report/bug-report-api'

export type { TradingApi } from './trading/trading-api'
export type { UserApi } from './user/user-api'
export type { BugsApi } from './bug-report/bug-report-api'

export interface TqxClientOptions {
  /** Runtime configuration source. Defaults to process.env. */
  environment?: { TQX_BASE_URL?: string }
  baseUrl?: string
  tradingBaseUrl?: string
  apiKey?: string
  fetch?: typeof globalThis.fetch
  clientMac?: string
  clientVersion?: string
  /** Self-reported source for trading order submissions, such as `codex`. */
  clientSource?: string
}

export interface AuthApi {
  verify(options?: VerifyApiKeyOptions): Promise<ApiKeyVerificationResult>
}

interface RequestOptions<TSchema extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>> {
  baseUrl?: string
  schema: TSchema
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  query?: Record<string, string | number | undefined>
  body?: unknown
  headers?: Record<string, string>
  authenticated?: boolean
  responseType?: 'openapi' | 'openapi-envelope' | 'gateway'
}

const MAX_REQUEST_ATTEMPTS = 3
const INITIAL_RETRY_DELAY_MS = 100
const RETRYABLE_HTTP_STATUS_CODES = new Set([502, 503, 504])
const VerifyApiKeyOptionsSchema = v.optional(v.object({ activateAgent: v.optional(v.boolean()) }))
const ClientSourceSchema = v.optional(
  v.pipe(v.string(), v.trim(), v.regex(/^[a-z][a-z0-9-]{0,31}$/)),
)
const ApiKeyVerificationEnvelopeSchema = v.pipe(
  v.object({ message: v.string(), data: ApiKeyVerificationDataSchema }),
  v.transform(({ data, message }) => ({ ...data, message })),
)

export class TqxClient {
  readonly auth: AuthApi
  readonly trading: TradingApi
  readonly research: ResearchApi
  readonly user: UserApi
  readonly bugs: BugsApi

  readonly #baseUrl?: string
  readonly #tradingBaseUrl: string
  readonly #apiKey?: string
  readonly #clientMac?: string
  readonly #clientVersion?: string
  readonly #clientSource?: string
  readonly #fetch: typeof globalThis.fetch

  constructor(clientOptions: TqxClientOptions) {
    const runtimeBaseUrl =
      (clientOptions.environment ?? process.env).TQX_BASE_URL?.trim() || undefined
    const defaultBaseUrl = runtimeBaseUrl ?? clientOptions.baseUrl ?? __TQX_BUILD_DEFAULT_BASE_URL__
    this.#baseUrl =
      defaultBaseUrl === undefined ? undefined : normalizeBaseUrl(defaultBaseUrl, 'gateway')
    this.#tradingBaseUrl = normalizeBaseUrl(
      runtimeBaseUrl ??
        clientOptions.tradingBaseUrl ??
        (__TQX_BUILD_DEFAULT_TRADING_BASE_URL__.trim() || defaultBaseUrl),
      'openapi',
    )
    this.#apiKey = clientOptions.apiKey?.trim() || undefined
    this.#clientMac = normalizeClientMac(clientOptions.clientMac)
    this.#clientVersion = normalizeClientVersion(clientOptions.clientVersion)
    const clientSource = v.safeParse(ClientSourceSchema, clientOptions.clientSource)
    if (!clientSource.success) {
      throw new TqxConfigurationError(
        'clientSource must be a lowercase slug of at most 32 characters',
      )
    }
    this.#clientSource = clientSource.output
    this.#fetch = clientOptions.fetch ?? globalThis.fetch
    if (typeof this.#fetch !== 'function') {
      throw new TqxConfigurationError('A Fetch API implementation is required')
    }

    this.trading = new TradingApiClient((path, options) =>
      this.#request(path, { ...options, baseUrl: this.#tradingBaseUrl }),
    )
    this.research = new ResearchApiClient(
      (path, options) =>
        this.#request(path, { ...options, baseUrl: this.#baseUrl, responseType: 'gateway' }),
      (path, options) => this.#stream(path, options),
    )
    this.user = new UserApiClient({
      request: (path, options) =>
        this.#request(path, { ...options, baseUrl: this.#baseUrl, responseType: 'gateway' }),
      verify: async (options) => {
        const input = v.safeParse(VerifyApiKeyOptionsSchema, options)
        if (!input.success) throw new TqxValidationError('Invalid SDK input', input.issues)
        const activateAgent = input.output?.activateAgent
        return this.#request(APIs.AUTH_VERIFY, {
          baseUrl: this.#tradingBaseUrl,
          responseType: 'openapi-envelope',
          query: { activate_agent: activateAgent?.toString() },
          schema: ApiKeyVerificationEnvelopeSchema,
        })
      },
      getStatus: () =>
        this.#request(APIs.HEALTH, {
          baseUrl: this.#tradingBaseUrl,
          authenticated: false,
          schema: HealthDataSchema,
        }),
    })
    this.bugs = new BugsApiClient((path, options) =>
      this.#request(path, { ...options, baseUrl: this.#tradingBaseUrl }),
    )
    this.auth = { verify: (options) => this.user.verify(options) }
  }

  getUserInfo(): Promise<UserInfo> {
    return this.user.getUserInfo()
  }

  health(): Promise<HealthData> {
    return this.user.getStatus()
  }

  async #request<TSchema extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>>(
    path: string,
    options: RequestOptions<TSchema>,
  ): Promise<v.InferOutput<TSchema>> {
    const { url, requestInit } = this.#prepareRequest(path, options)
    const method = requestInit.method
    const headers = new Headers(requestInit.headers)
    const retryableRequest =
      method === 'GET' || headers.has('Idempotency-Key') || hasRequestId(requestInit.body)
    let lastRetryableResponse: RetryableResponseMetadata | undefined

    /* eslint-disable no-await-in-loop */
    for (let attempt = 1; attempt <= MAX_REQUEST_ATTEMPTS; attempt += 1) {
      let response: Response
      try {
        response = await this.#fetch(url, requestInit)
      } catch (error) {
        if (retryableRequest && attempt < MAX_REQUEST_ATTEMPTS) {
          await sleep(retryDelay(attempt))
          continue
        }
        throw new TqxNetworkError('Unable to reach the TQX API', {
          cause: error,
          status: lastRetryableResponse?.status,
          requestId: lastRetryableResponse?.requestId,
          url: lastRetryableResponse?.url ?? url.toString(),
          attempts: attempt,
        })
      }

      if (
        retryableRequest &&
        RETRYABLE_HTTP_STATUS_CODES.has(response.status) &&
        attempt < MAX_REQUEST_ATTEMPTS
      ) {
        lastRetryableResponse = {
          status: response.status,
          requestId: response.headers.get('X-Request-ID'),
          url: response.url || url.toString(),
        }
        await discardResponseBody(response)
        await sleep(retryDelay(attempt))
        continue
      }
      return decodeResponse(response, url, options)
    }
    /* eslint-enable no-await-in-loop */
    throw new TqxNetworkError('Unable to reach the TQX API', {
      status: lastRetryableResponse?.status,
      requestId: lastRetryableResponse?.requestId,
      url: lastRetryableResponse?.url ?? url.toString(),
      attempts: MAX_REQUEST_ATTEMPTS,
    })
  }

  #prepareRequest(path: string, options: Omit<RequestOptions<v.UnknownSchema>, 'schema'>) {
    const authenticated = options.authenticated ?? true
    if (authenticated && !this.#apiKey) {
      throw new TqxConfigurationError('An API key is required for this request')
    }

    const baseUrl = options.baseUrl ?? this.#baseUrl
    if (!baseUrl) {
      throw new TqxConfigurationError(
        'baseUrl is required because the SDK was built without TQX_BUILD_BASE_URL',
      )
    }
    const url = new URL(path, `${baseUrl}/`)
    for (const [name, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined) url.searchParams.set(name, String(value))
    }

    const method = options.method ?? 'GET'
    const headers = new Headers(options.headers)
    headers.set('Accept', 'application/json')
    if (authenticated) headers.set('X-API-Key', this.#apiKey!)
    if (this.#clientMac) headers.set('X-TQX-Client-MAC', this.#clientMac)
    if (this.#clientVersion) headers.set('X-TQX-Client-Version', this.#clientVersion)
    if (path === APIs.ORDERS && method === 'POST' && this.#clientSource) {
      headers.set('X-TQX-Client-Source', this.#clientSource)
    }
    if (options.body !== undefined) headers.set('Content-Type', 'application/json')
    const requestInit: RequestInit = {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }
    return { url, requestInit }
  }

  async #stream(
    path: string,
    options: { query: Record<string, string | number | undefined>; signal?: AbortSignal },
  ): Promise<Response> {
    const { url, requestInit } = this.#prepareRequest(path, {
      baseUrl: this.#baseUrl,
      query: options.query,
    })
    const headers = new Headers(requestInit.headers)
    headers.set('Accept', 'text/event-stream')
    let response: Response
    try {
      response = await this.#fetch(url, { ...requestInit, headers, signal: options.signal })
    } catch (cause) {
      throw new TqxNetworkError('Unable to reach the TQX API', { cause, url: url.toString() })
    }
    if (!response.ok)
      await decodeResponse(response, url, { schema: v.unknown(), responseType: 'gateway' })
    if (
      !response.body ||
      !response.headers.get('Content-Type')?.toLowerCase().startsWith('text/event-stream')
    ) {
      await discardResponseBody(response)
      throw protocolError(response, 'The TQX API returned an invalid research event stream', url)
    }
    return response
  }
}

function hasRequestId(body: BodyInit | null | undefined): boolean {
  if (typeof body !== 'string') return false
  try {
    const value: unknown = JSON.parse(body)
    return (
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      typeof (value as Record<string, unknown>).request_id === 'string' &&
      ((value as Record<string, unknown>).request_id as string).length > 0
    )
  } catch {
    return false
  }
}

const CLIENT_MAC_PATTERN = /^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/
const CLIENT_VERSION_PATTERN = /^[\x20-\x7e]{1,128}$/

function normalizeClientMac(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const normalized = value.trim().replaceAll('-', ':').toUpperCase()
  if (!CLIENT_MAC_PATTERN.test(normalized)) {
    throw new TqxConfigurationError('clientMac must be a valid MAC address')
  }
  return normalized
}

function normalizeClientVersion(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const normalized = value.trim()
  if (!CLIENT_VERSION_PATTERN.test(normalized)) {
    throw new TqxConfigurationError(
      'clientVersion must be a non-empty printable value of at most 128 characters',
    )
  }
  return normalized
}

interface RetryableResponseMetadata {
  status: number
  requestId: string | null
  url: string | null
}

function protocolError(response: Response, message: string, requestUrl: URL): TqxProtocolError {
  return new TqxProtocolError(
    message,
    response.status,
    response.headers.get('X-Request-ID'),
    response.headers.get('Content-Type'),
    response.url || requestUrl.toString(),
  )
}

async function decodeResponse<TSchema extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>>(
  response: Response,
  url: URL,
  options: RequestOptions<TSchema>,
): Promise<v.InferOutput<TSchema>> {
  if (response.status === 204) {
    const dataResult = v.safeParse(options.schema, undefined)
    if (!dataResult.success) {
      throw protocolError(response, 'The TQX API returned invalid response data', url)
    }
    return dataResult.output
  }

  let raw: unknown
  try {
    raw = await response.json()
  } catch {
    throw protocolError(response, 'The TQX API returned a non-JSON response', url)
  }

  let data: unknown
  if (options.responseType === 'gateway') {
    data = decodeGatewayResponse(raw, response)
  } else {
    const envelope = decodeOpenApiResponse(raw, response)
    data = options.responseType === 'openapi-envelope' ? envelope : envelope.data
  }

  const dataResult = v.safeParse(options.schema, data)
  if (!dataResult.success) {
    throw protocolError(response, 'The TQX API returned invalid response data', url)
  }
  return dataResult.output
}

function retryDelay(attempt: number): number {
  return INITIAL_RETRY_DELAY_MS * 2 ** (attempt - 1)
}

function sleep(delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, delayMs)
  })
}

async function discardResponseBody(response: Response): Promise<void> {
  if (!response.body) return
  try {
    await response.body.cancel()
  } catch {
    // Ignore cancellation failures and continue with the retry loop.
  }
}

function decodeOpenApiResponse(raw: unknown, response: Response) {
  const envelopeResult = v.safeParse(ApiEnvelopeSchema, raw)
  if (!envelopeResult.success) {
    throw new TqxProtocolError(
      'The TQX API returned an invalid response envelope',
      response.status,
      response.headers.get('X-Request-ID'),
      response.headers.get('Content-Type'),
      response.url || null,
    )
  }
  const envelope = envelopeResult.output
  if (!response.ok || envelope.code !== '0') {
    throw new TqxApiError(
      envelope.message,
      response.status,
      envelope.code,
      envelope.request_id,
      envelope.data,
    )
  }
  return envelope
}

function decodeGatewayResponse(raw: unknown, response: Response): unknown {
  const record = isRecord(raw) ? raw : undefined
  const envelope = record !== undefined && isGatewayEnvelope(record)
  const code = envelope && record !== undefined ? gatewayCode(record) : undefined
  const requestId = envelope
    ? (stringOrNull(record.request_id) ?? response.headers.get('X-Request-ID'))
    : response.headers.get('X-Request-ID')
  const data = envelope && 'data' in record ? record.data : raw
  const message =
    !response.ok || envelope
      ? gatewayMessage(record, response.statusText || 'TQX gateway request failed')
      : response.statusText || 'TQX gateway request failed'

  if (!response.ok) {
    const detailCode =
      record && isRecord(record.detail) && typeof record.detail.code === 'string'
        ? record.detail.code
        : undefined
    throw new TqxApiError(
      message,
      response.status,
      detailCode ??
        code ??
        (record && typeof record.code !== 'undefined'
          ? String(record.code)
          : `http_${response.status}`),
      requestId,
      record && 'data' in record
        ? record.data
        : record && 'detail' in record
          ? record.detail
          : data,
    )
  }
  if (code !== undefined && !['0', '200', 'COMMON_SUCCESS'].includes(code)) {
    throw new TqxApiError(message, response.status, code, requestId, data)
  }
  return data
}

function isGatewayEnvelope(record: Record<string, unknown>): boolean {
  // Resource source text is also named code; resource identity distinguishes it from an envelope.
  if ('id' in record || 'code_type' in record) return false
  const hasEnvelopeMarker = 'data' in record || 'detail' in record || 'msgKey' in record
  return hasEnvelopeMarker && gatewayCode(record) !== undefined
}

function gatewayCode(record: Record<string, unknown>): string | undefined {
  if (typeof record.code === 'number' && Number.isFinite(record.code)) return String(record.code)
  if (typeof record.code !== 'string') return undefined
  const code = record.code.trim()
  return code || undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function gatewayMessage(record: Record<string, unknown> | undefined, fallback: string): string {
  if (!record) return fallback
  const detail = record.detail
  if (typeof detail === 'string') return detail
  if (isRecord(detail) && typeof detail.message === 'string') return detail.message
  if (detail !== undefined) return JSON.stringify(detail)
  if (typeof record.message === 'string') return record.message
  if (typeof record.msgKey === 'string') return record.msgKey
  return fallback
}

function normalizeBaseUrl(baseUrl: string | undefined, group: 'gateway' | 'openapi'): string {
  const trimmed = baseUrl?.trim().replace(/\/+$/, '')
  if (!trimmed) {
    throw new TqxConfigurationError(
      'baseUrl is required because the SDK was built without TQX_BUILD_BASE_URL',
    )
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new TqxConfigurationError('baseUrl must be an absolute HTTP(S) URL')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new TqxConfigurationError('baseUrl must use HTTP or HTTPS')
  }
  if (group === 'gateway' && parsed.pathname === '/') parsed.pathname = APIs.GATEWAY_PREFIX
  return parsed.toString().replace(/\/$/, '')
}
