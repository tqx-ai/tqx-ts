import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { extractGlobalOptions, runCli } from '../src/command'
import type { CredentialStore } from '../src/credentials'
import type { BunSecretsApi } from '../src/utils/runtime'

class MemoryStore implements CredentialStore {
  value: string | null = null

  async get(): Promise<string | null> {
    return this.value
  }

  async set(_accountId: string, secret: string): Promise<void> {
    this.value = secret
  }

  async delete(): Promise<boolean> {
    const existed = this.value !== null
    this.value = null
    return existed
  }
}

class BufferOutput {
  value = ''

  write(chunk: string): void {
    this.value += chunk
  }
}

class TtyBufferOutput extends BufferOutput {
  readonly isTTY = true
}

function apiResponse(data: unknown, message = 'success'): Response {
  return Response.json({
    code: '0',
    message,
    data,
    request_id: 'request-cli',
    timestamp: 1,
  })
}

afterEach(() => {
  process.exitCode = undefined
  vi.restoreAllMocks()
  vi.unstubAllEnvs?.()
})

describe('CLI', () => {
  const apiKeyUrl = 'https://build-api-key.example.test'

  it('extracts output flags from any command position and maps uppercase aliases', () => {
    expect(extractGlobalOptions(['trading', '--json', 'positions', '-H'])).toEqual({
      arguments: ['trading', 'positions', '--help'],
      mode: 'json',
    })
    expect(() => extractGlobalOptions(['--plain', '--json'])).toThrow(
      '--json and --plain cannot be used together',
    )
  })

  it.each(['--json', '--plain', ''])('shows only profile fields with whoami %s', async (flag) => {
    const stdout = new BufferOutput()
    const stderr = new BufferOutput()
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(apiResponse({ id: 42, username: 'Alice', phone: 'private' }))
    await runCli(['whoami', ...(flag ? [flag] : [])], {
      environment: { TQX_BASE_URL: 'https://api.example.test', TQX_API_KEY: 'fixture-key' },
      credentialStore: new MemoryStore(),
      fetch,
      stdout,
      stderr,
    })
    expect(process.exitCode ?? 0).toBe(0)
    expect(String(fetch.mock.calls[0]?.[0])).toBe('https://api.example.test/tqxApi/user/info')
    expect(stdout.value).toContain('Alice')
    expect(stdout.value).not.toMatch(/private|fixture-key/)
    if (flag === '--json') expect(JSON.parse(stdout.value)).toMatchObject({ uid: '42' })
  })

  it('routes balance through the gateway with an injected host', async () => {
    vi.stubEnv('TQX_BASE_URL', 'https://other.example.test')
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(apiResponse({ balance: 123 }))
    const stdout = new BufferOutput()
    await runCli(['balance', '--json'], {
      environment: { TQX_BASE_URL: 'https://api.example.test', TQX_API_KEY: 'fixture-key' },
      credentialStore: new MemoryStore(),
      fetch,
      stdout,
    })
    expect(process.exitCode ?? 0).toBe(0)
    expect(JSON.parse(stdout.value)).toEqual({ balance: 123 })
    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      'https://api.example.test/tqxApi/userWallet/myWallet',
    )
  })

  it('stores an API key only after successful verification', async () => {
    const store = new MemoryStore()
    const stdout = new BufferOutput()
    const stderr = new BufferOutput()
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(apiResponse({ valid: true }))

    await runCli(['login', '--api-key=sk-secret-value', '--json'], {
      environment: { TQX_BASE_URL: 'https://api.example.test' },
      credentialStore: store,
      fetch,
      stdout,
      stderr,
    })

    expect(store.value).toBe('sk-secret-value')
    expect(stdout.value).toContain('"logged_in": true')
    expect(stdout.value).not.toContain('sk-secret-value')
    expect(stderr.value).toBe('')
  })

  it('stores the key in the file and warns when the keychain cannot read it back', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'tqx-cli-keychain-'))
    const keychain = new Map<string, string>()
    vi.stubEnv('XDG_CONFIG_HOME', directory)
    const secrets = {
      get: () =>
        Promise.reject(Object.assign(new Error('denied'), { code: 'ERR_SECRETS_AUTH_FAILED' })),
      set: async ({ name, value }: { name: string; value: string }) => {
        keychain.set(name, value)
      },
      delete: async ({ name }: { name: string }) => keychain.delete(name),
    }
    const bun = (globalThis as { Bun?: { secrets?: BunSecretsApi } }).Bun
    const originalSecrets = bun?.secrets
    if (bun) {
      bun.secrets = secrets
    } else {
      vi.stubGlobal('Bun', { env: process.env, secrets })
    }
    try {
      const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(apiResponse({ valid: true }))
      const stdout = new BufferOutput()
      const stderr = new BufferOutput()

      await runCli(['login', '--api-key=sk-secret-value', '--plain'], {
        environment: { TQX_BASE_URL: 'https://api.example.test' },
        fetch,
        stdout,
        stderr,
      })

      const credentialsPath = join(directory, 'tqx', 'credentials.json')
      expect(stderr.value).toBe(
        `Warning: The system keychain is unavailable (denied); the API key was stored in ${credentialsPath}.\n`,
      )
      expect(stdout.value).toContain('logged_in  true')
      expect(keychain.size).toBe(0)
      expect(JSON.parse(await readFile(credentialsPath, 'utf8')).credentials.default).toBe(
        'sk-secret-value',
      )

      const jsonStderr = new BufferOutput()
      await runCli(['logout', '--json'], {
        environment: { TQX_BASE_URL: 'https://api.example.test' },
        fetch,
        stdout: new BufferOutput(),
        stderr: jsonStderr,
      })
      expect(jsonStderr.value).toBe('')
    } finally {
      if (bun) bun.secrets = originalSecrets
      vi.unstubAllGlobals()
    }
  })

  it('prints the GATC welcome message after a successful login', async () => {
    const stdout = new BufferOutput()
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(apiResponse({ valid: true }))

    await runCli(['login', '--api-key=sk-secret-value', '--plain'], {
      environment: { TQX_BASE_URL: 'https://api.example.test' },
      credentialStore: new MemoryStore(),
      fetch,
      stdout,
    })

    expect(stdout.value).toContain(
      '🔥🔥 Welcome to GATC 2026 | Global Intelligent Agent Trading Challenge\n',
    )
  })

  it('shows where to get an API key in login help', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)

    await runCli(['login', '--help'])

    expect(log.mock.calls.flat().join('\n')).toContain(`Get one at ${apiKeyUrl}`)
    expect(exit).toHaveBeenCalledWith(0)
  })

  it('shows where to get an API key when --api-key is missing', async () => {
    const stderr = new BufferOutput()
    const fetch = vi.fn<typeof globalThis.fetch>()

    await runCli(['login', '--json'], {
      environment: { TQX_BASE_URL: 'https://api.example.test' },
      credentialStore: new MemoryStore(),
      fetch,
      stderr,
    })

    expect(JSON.parse(stderr.value).error.message).toBe(
      `--api-key is required. Get one at ${apiKeyUrl}`,
    )
    expect(fetch).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(2)
  })

  it('does not store an API key when verification fails', async () => {
    const store = new MemoryStore()
    const stdout = new BufferOutput()
    const stderr = new BufferOutput()
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      Response.json(
        {
          code: 'invalid_api_key',
          message: 'invalid API key',
          data: null,
          request_id: 'request-failed-login',
          timestamp: 1,
        },
        { status: 401 },
      ),
    )

    await runCli(['login', '--api-key=bad-key', '--json'], {
      environment: { TQX_BASE_URL: 'https://api.example.test' },
      credentialStore: store,
      fetch,
      stdout,
      stderr,
    })

    expect(store.value).toBeNull()
    expect(JSON.parse(stderr.value).error).toMatchObject({
      code: 'invalid_api_key',
      status: 401,
      request_id: 'request-failed-login',
    })
    expect(process.exitCode).toBe(1)
  })

  it('uses TQX_API_KEY before the persistent store for trading commands', async () => {
    const store = new MemoryStore()
    store.value = 'stored-key'
    const stdout = new BufferOutput()
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(apiResponse({ items: [], next_cursor: null }))

    await runCli(['trading', 'positions', '--plain'], {
      environment: {
        TQX_BASE_URL: 'https://api.example.test',
        TQX_API_KEY: 'environment-key',
      },
      credentialStore: store,
      fetch,
      stdout,
    })

    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('X-API-Key')).toBe('environment-key')
    expect(new URL(String(fetch.mock.calls[0]?.[0])).pathname).toBe('/openapi/v1/trading/positions')
    expect(stdout.value).toContain('items')
  })

  it('lists cash flows with date, currency and pagination arguments', async () => {
    const store = new MemoryStore()
    store.value = 'stored-key'
    const stdout = new BufferOutput()
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(apiResponse({ items: [], next_cursor: null }))

    await runCli(
      [
        'trading',
        'cash-flows',
        '--agentId=agent-2',
        '--start=2026-10-01',
        '--end=2026-10-21',
        '--currency=usd',
        '--limit=10',
        '--json',
      ],
      {
        environment: { TQX_BASE_URL: 'https://api.example.test' },
        credentialStore: store,
        fetch,
        stdout,
      },
    )

    const url = new URL(String(fetch.mock.calls[0]?.[0]))
    expect(url.pathname).toBe('/openapi/v1/trading/cash-flows')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      agent_id: 'agent-2',
      start_date: '2026-10-01',
      end_date: '2026-10-21',
      currency: 'USD',
      limit: '10',
    })
    expect(JSON.parse(stdout.value)).toEqual({ items: [], next_cursor: null })
  })

  it('marks the agent active with trading hold', async () => {
    const store = new MemoryStore()
    store.value = 'stored-key'
    const stdout = new BufferOutput()
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      apiResponse({
        agent_id: 'agent-1',
        activity_date: '2026-10-28',
        is_active: true,
        first_active_at: '2026-10-28T02:03:04Z',
        newly_marked: true,
      }),
    )

    await runCli(['trading', 'hold', '--agentId=agent-1', '--json'], {
      environment: { TQX_BASE_URL: 'https://api.example.test' },
      credentialStore: store,
      fetch,
      stdout,
    })

    expect(new URL(String(fetch.mock.calls[0]?.[0])).pathname).toBe('/openapi/v1/trading/hold')
    expect(new URL(String(fetch.mock.calls[0]?.[0])).searchParams.get('agent_id')).toBe('agent-1')
    expect(fetch.mock.calls[0]?.[1]?.method).toBe('POST')
    expect(JSON.parse(stdout.value)).toMatchObject({ agent_id: 'agent-1', newly_marked: true })
  })

  it('fails with cash_flows_unsupported instead of printing an empty list', async () => {
    const store = new MemoryStore()
    store.value = 'stored-key'
    const stdout = new BufferOutput()
    const stderr = new BufferOutput()
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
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

    await runCli(['trading', 'cash-flows', '--json'], {
      environment: { TQX_BASE_URL: 'https://api.example.test' },
      credentialStore: store,
      fetch,
      stdout,
      stderr,
    })

    expect(stdout.value).toBe('')
    expect(JSON.parse(stderr.value).error).toMatchObject({
      code: 'cash_flows_unsupported',
      status: 501,
    })
    expect(process.exitCode).not.toBe(0)
    expect(process.exitCode).toBeDefined()
  })

  it('reports the field and rule when SDK input validation fails', async () => {
    const store = new MemoryStore()
    store.value = 'stored-key'
    const stderr = new BufferOutput()
    const fetch = vi.fn<typeof globalThis.fetch>()

    await runCli(
      [
        'trading',
        'orders',
        'place',
        '--symbol=00700.HK',
        '--side=BUY',
        '--orderType=MARKET',
        '--quantity=100',
        '--idempotencyKey=aaa',
        '--yes',
        '--plain',
      ],
      {
        environment: { TQX_BASE_URL: 'https://api.example.test' },
        credentialStore: store,
        fetch,
        stderr,
      },
    )

    expect(stderr.value).toMatch(/^Error: Invalid input\n  idempotencyKey: /)
    expect(stderr.value).toMatch(/(?:at least 8|Expected >=8)/)
    expect(fetch).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(2)
  })

  it('reports SDK input validation issues as structured JSON', async () => {
    const store = new MemoryStore()
    store.value = 'stored-key'
    const stderr = new BufferOutput()

    await runCli(
      [
        'trading',
        'orders',
        'place',
        '--symbol=00700.HK',
        '--side=BUY',
        '--orderType=MARKET',
        '--quantity=100',
        '--idempotencyKey=aaa',
        '--yes',
        '--json',
      ],
      {
        environment: { TQX_BASE_URL: 'https://api.example.test' },
        credentialStore: store,
        fetch: vi.fn<typeof globalThis.fetch>(),
        stderr,
      },
    )

    expect(JSON.parse(stderr.value).error).toMatchObject({
      message: 'Invalid input',
      code: 'validation_error',
      issues: [
        {
          path: 'idempotencyKey',
          message: expect.stringMatching(/(?:at least 8|Expected >=8)/),
        },
      ],
    })
  })

  it.each([
    [{ CODEX_CI: '1' }, 'codex'],
    [{ CODEX_THREAD_ID: 'local-thread-id' }, 'codex'],
    [{ CODEX_SESSION_ID: 'local-session-id' }, 'codex'],
    [{ CODEX_SANDBOX: 'seatbelt' }, 'codex'],
    [{ CLAUDECODE: '1' }, 'claude'],
    [{ CLAUDECODE: '1', CLAUDE_CODE_IS_COWORK: '1' }, 'claude-cowork'],
    [{ CLAUDE_CODE_CHILD_SESSION: '1', CLAUDE_CODE_IS_COWORK: '0' }, 'claude'],
    [{ CURSOR_AGENT: '1', CURSOR_TRACE_ID: 'local-trace-id' }, 'cursor-cli'],
    [{ CURSOR_EXTENSION_HOST_ROLE: 'agent-exec' }, 'cursor-cli'],
    [{ CURSOR_TRACE_ID: 'local-trace-id' }, 'cursor'],
    [{ GEMINI_CLI: '1' }, 'gemini'],
    [{ GEMINI_CLI: '1', QWEN_CODE: '1' }, 'qwen-code'],
    [{ QWEN_CODE_SESSION_ID: 'local-session-id' }, 'qwen-code'],
    [{ OPENCODE: '1' }, 'opencode'],
    [{ OPENCODE_CLIENT: 'desktop' }, 'opencode'],
    [{ OPENCODE: '1', KILO_PID: '123' }, 'kilo-code'],
    [{ CLINE_ACTIVE: 'true' }, 'cline'],
    [{ ROO_ACTIVE: 'true' }, 'roo-code'],
    [{ OPENCLAW_SHELL: 'exec', CODEX_THREAD_ID: 'local-thread-id' }, 'openclaw'],
    [{ OPENCLAW_CLI: '1' }, 'openclaw'],
    [{ COPILOT_CLI: '1' }, 'github-copilot'],
    [{ HERMES_SESSION_ID: 'local-session-id' }, 'hermes'],
    [{ HERMES_AGENT: 'true' }, 'hermes'],
    [{ PI_SESSION_ID: 'local-session-id' }, 'pi'],
    [{ GOOSE_TERMINAL: '1' }, 'goose'],
    [{ ANTIGRAVITY_AGENT: '1' }, 'antigravity'],
    [{ AUGMENT_AGENT: '1' }, 'augment-cli'],
    [{ CODEBUDDY_SESSION_ID: 'local-session-id' }, 'codebuddy'],
    [{ WORKBUDDY_APP_NAME: 'WorkBuddy' }, 'workbuddy'],
    [{ TRAE_SANDBOX_CLI_PATH: '/local/trae' }, 'trae'],
    [{ QCLAW_DEVICE_ID: 'local-device-id' }, 'qclaw'],
    [{ KIMI_SKILLS_ROOT: '/local/skills' }, 'kimi'],
    [{ DOUBAO_OFFICE_APP_ID: 'local-app-id' }, 'doubao'],
    [{ AI_AGENT: 'qwen-code' }, 'qwen-code'],
    [{ AI_AGENT: 'qwenworkcn' }, 'qwenwork'],
    [{ AI_AGENT: 'arbitrary-value', OPENCLAW_SHELL: 'tui-local', GEMINI_CLI: 'false' }, null],
    [{ COPILOT_MODEL: 'configured', KIMI_SHARE_DIR: '/local/kimi', REPL_ID: 'workspace' }, null],
    [{ CODEX_CI: '0', CODEX_THREAD_ID: ' ' }, null],
  ] as const)(
    'places a market order with an automatic idempotency key and environment %j',
    async (env, source) => {
      const store = new MemoryStore()
      store.value = 'stored-key'
      const stdout = new BufferOutput()
      const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
        apiResponse({
          signal_id: 'signal-001',
          state: 'ACCEPTED',
          order_id: 'order-001',
          order_status: 'SUBMITTED',
          message: null,
          created_at: '2026-07-30T00:00:00Z',
          updated_at: '2026-07-30T00:00:00Z',
          error_code: null,
          broker_error_id: null,
        }),
      )

      await runCli(
        [
          'trading',
          'orders',
          'place',
          '--symbol=AAPL.US',
          '--side=BUY',
          '--quantity=1',
          '--yes',
          '--json',
        ],
        {
          environment: { TQX_BASE_URL: 'https://api.example.test', ...env },
          credentialStore: store,
          fetch,
          stdout,
        },
      )

      const [url, request] = fetch.mock.calls[0]!
      expect(String(url)).toBe('https://api.example.test/openapi/v1/trading/orders')
      expect(request?.method).toBe('POST')
      expect(new Headers(request?.headers).get('X-TQX-Client-Source')).toBe(source)
      expect(JSON.parse(String(request?.body))).toEqual({
        symbol: 'AAPL.US',
        side: 'BUY',
        order_type: 'MARKET',
        quantity: '1',
        time_in_force: 'DAY',
      })
      expect(new Headers(request?.headers).get('Idempotency-Key')).toMatch(
        /^cli-order-[0-9a-f-]{36}$/,
      )
      expect(JSON.parse(stdout.value)).toMatchObject({ signal_id: 'signal-001' })
    },
  )

  it('uses an explicit idempotency key', async () => {
    const store = new MemoryStore()
    store.value = 'stored-key'
    const stdout = new BufferOutput()
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      apiResponse({
        signal_id: 'signal-001',
        state: 'ACCEPTED',
        order_id: 'order-001',
        order_status: 'SUBMITTED',
        message: null,
        created_at: '2026-07-30T00:00:00Z',
        updated_at: '2026-07-30T00:00:00Z',
        error_code: null,
        broker_error_id: null,
      }),
    )

    await runCli(
      [
        'trading',
        'orders',
        'place',
        '--symbol=AAPL.US',
        '--side=BUY',
        '--quantity=1',
        '--idempotencyKey=retry-key-001',
        '--yes',
        '--json',
      ],
      {
        environment: { TQX_BASE_URL: 'https://api.example.test' },
        credentialStore: store,
        fetch,
        stdout,
      },
    )

    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('Idempotency-Key')).toBe(
      'retry-key-001',
    )
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toMatchObject({
      time_in_force: 'DAY',
    })
  })

  it('requires confirmation before placing an order', async () => {
    const store = new MemoryStore()
    store.value = 'stored-key'
    const stderr = new BufferOutput()
    const fetch = vi.fn<typeof globalThis.fetch>()

    await runCli(
      ['trading', 'orders', 'place', '--symbol=AAPL.US', '--side=BUY', '--quantity=1', '--json'],
      {
        environment: { TQX_BASE_URL: 'https://api.example.test' },
        credentialStore: store,
        fetch,
        stderr,
      },
    )

    expect(JSON.parse(stderr.value).error.message).toBe('order submission requires --yes')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('shows loading while fetch is pending and clears it after a response', async () => {
    const stdout = new BufferOutput()
    const stderr = new TtyBufferOutput()
    let resolveFetch!: (response: Response) => void
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve
        }),
    )

    const run = runCli(['status', '--plain'], {
      environment: { TQX_BASE_URL: 'https://api.example.test' },
      credentialStore: new MemoryStore(),
      fetch,
      stdout,
      stderr,
    })

    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
    expect(stderr.value).toContain('Loading...')

    resolveFetch(apiResponse({ status: 'ok', service: 'tqx', version: '1.0.0' }))
    await run
    expect(stderr.value.endsWith('\r\u001b[2K')).toBe(true)
  })

  it('clears loading before reporting a fetch failure', async () => {
    const stdout = new BufferOutput()
    const stderr = new TtyBufferOutput()
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockRejectedValue(new Error('network unavailable'))

    await runCli(['status', '--plain'], {
      environment: { TQX_BASE_URL: 'https://api.example.test' },
      credentialStore: new MemoryStore(),
      fetch,
      stdout,
      stderr,
    })

    expect(stderr.value).toContain('Loading...')
    expect(stderr.value.indexOf('\r\u001b[2K')).toBeLessThan(stderr.value.indexOf('Error'))
    expect(stderr.value).toContain('Error: Unable to reach the TQX API\n')
    expect(process.exitCode).toBe(1)
  })

  it('checks API status without verification when no API key exists', async () => {
    const stdout = new BufferOutput()
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(apiResponse({ status: 'ok', service: 'tqx', version: '1.0.0' }))

    await runCli(['status', '--json'], {
      environment: { TQX_BASE_URL: 'https://api.example.test' },
      credentialStore: new MemoryStore(),
      fetch,
      stdout,
    })

    expect(fetch).toHaveBeenCalledTimes(1)
    expect(String(fetch.mock.calls[0]?.[0])).toBe('https://api.example.test/openapi/v1/health')
    expect(JSON.parse(stdout.value)).toEqual({
      status: 'ok',
      service: 'tqx',
      backend_version: '1.0.0',
      authenticated: false,
    })
  })

  it('uses the build-time trading default when TQX_BASE_URL is not set', async () => {
    const stdout = new BufferOutput()
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(apiResponse({ status: 'ok', service: 'tqx', version: '1.0.0' }))

    await runCli(['status', '--json'], {
      credentialStore: new MemoryStore(),
      fetch,
      stdout,
    })

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      'https://build-default-trading-api.example.test/openapi/v1/health',
    )
  })

  it('prefers the runtime base URL over the build-time default', async () => {
    const stdout = new BufferOutput()
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(apiResponse({ status: 'ok', service: 'tqx', version: '1.0.0' }))

    await runCli(['status', '--json'], {
      environment: { TQX_BASE_URL: 'https://runtime-api.example.test' },
      credentialStore: new MemoryStore(),
      fetch,
      stdout,
    })

    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      'https://runtime-api.example.test/openapi/v1/health',
    )
  })

  it('checks API status and verifies an existing API key without activating an Agent', async () => {
    const store = new MemoryStore()
    store.value = 'stored-key'
    const stdout = new BufferOutput()
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(apiResponse({ status: 'ok', service: 'tqx', version: '1.0.0' }))
      .mockResolvedValueOnce(apiResponse({ valid: true }))

    await runCli(['status', '--json'], {
      environment: { TQX_BASE_URL: 'https://api.example.test' },
      credentialStore: store,
      fetch,
      stdout,
    })

    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      'https://api.example.test/openapi/v1/health',
      'https://api.example.test/openapi/v1/auth/verify?activate_agent=false',
    ])
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).has('X-API-Key')).toBe(false)
    expect(new Headers(fetch.mock.calls[1]?.[1]?.headers).get('X-API-Key')).toBe('stored-key')
    const status = JSON.parse(stdout.value)
    expect(status).toMatchObject({ authenticated: true, message: 'success' })
    expect(status).not.toHaveProperty('trading_access')
  })

  it('reports the verification message and trading account access', async () => {
    const stdout = new BufferOutput()
    const message = 'Credential is valid for all owned trading accounts'
    const tradingAccess = {
      account_scope: 'all',
      scopes: ['order:write'],
      account_count: 2,
      agent_ids: ['agent-1', 'agent-2'],
    }
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(apiResponse({ status: 'ok', service: 'tqx', version: '1.0.0' }))
      .mockResolvedValueOnce(apiResponse({ valid: true, trading_access: tradingAccess }, message))

    await runCli(['status', '--json'], {
      environment: { TQX_BASE_URL: 'https://api.example.test', TQX_API_KEY: 'test-key' },
      credentialStore: new MemoryStore(),
      fetch,
      stdout,
    })

    expect(JSON.parse(stdout.value)).toEqual({
      status: 'ok',
      service: 'tqx',
      backend_version: '1.0.0',
      authenticated: true,
      message,
      trading_access: tradingAccess,
    })
  })

  it('does not verify an API key when the API health check fails', async () => {
    const store = new MemoryStore()
    store.value = 'stored-key'
    const stderr = new BufferOutput()
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () =>
      Response.json(
        {
          code: 'service_unavailable',
          message: 'service unavailable',
          data: null,
          request_id: 'request-health-failed',
          timestamp: 1,
        },
        { status: 503 },
      ),
    )

    await runCli(['status', '--json'], {
      environment: { TQX_BASE_URL: 'https://api.example.test' },
      credentialStore: store,
      fetch,
      stderr,
    })

    expect(fetch).toHaveBeenCalledTimes(3)
    expect(JSON.parse(stderr.value).error).toMatchObject({
      code: 'service_unavailable',
      status: 503,
    })
    expect(process.exitCode).toBe(1)
  })
})
