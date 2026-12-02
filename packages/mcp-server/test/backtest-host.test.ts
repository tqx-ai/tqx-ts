import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { connectHost, readToolResult, type HostEvents } from '../src/ui/qube/backtest/adapters/host'
import { REPORT_META } from '../src/research/backtest-report/contract'
import { fixture } from '../src/ui/qube/backtest/dev/fixtures'
import { fixtureResearch } from '../src/ui/qube/backtest/adapters/fixture'

beforeEach(() => {
  vi.spyOn(console, 'debug').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
async function flush() {
  // Drain successive SDK transport and schema-validation microtasks, including under fake timers.
  await Array.from({ length: 12 }).reduce<Promise<void>>(
    (task) => task.then(() => {}),
    Promise.resolve(),
  )
}
async function setup() {
  const postMessage = vi.fn(),
    parent = { postMessage }
  const listeners = new Map<string, EventListener>()
  vi.stubGlobal('window', {
    parent,
    addEventListener: (name: string, handler: EventListener) => listeners.set(name, handler),
    removeEventListener: (name: string) => listeners.delete(name),
  })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  const events: HostEvents = {
    input: vi.fn(),
    result: vi.fn(),
    replay: vi.fn(),
    context: vi.fn(),
    error: vi.fn(),
    teardown: vi.fn(),
  }
  const host = connectHost(events)
  async function receive(message: Record<string, unknown>, source: unknown = parent) {
    listeners.get('message')?.({
      source,
      data: { jsonrpc: '2.0', ...message },
    } as unknown as Event)
    await flush()
  }
  await flush()
  async function initialize(openLinks = true, capabilities: Record<string, unknown> = {}) {
    const initial = postMessage.mock.calls[0]![0]
    expect(initial).toMatchObject({
      method: 'ui/initialize',
      params: {
        protocolVersion: '2026-01-26',
        appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] },
      },
    })
    await receive({
      id: initial.id,
      result: {
        protocolVersion: '2026-01-26',
        hostInfo: { name: 'Test host', version: '1' },
        hostCapabilities: {
          serverTools: {},
          message: { text: {} },
          updateModelContext: {},
          ...(openLinks ? { openLinks: {} } : {}),
          ...capabilities,
        },
        hostContext: { displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'] },
      },
    })
  }
  return { host, events, receive, initialize, postMessage, listeners, parent }
}
const report = fixture('hk-loss')
const result = () => ({
  content: [],
  structuredContent: report.summary,
  _meta: { [REPORT_META]: report },
})

describe('official MCP Apps SDK adapter', () => {
  it('uses SDK openLink and handles host denial and disconnect', async () => {
    const s = await setup()
    await s.initialize()
    const url = 'https://www.tqx.ai/qube/strategies/0123456789abcdef01234567'
    const opened = s.host.openLink(url)
    await flush()
    let request = s.postMessage.mock.calls.at(-1)![0]
    expect(request).toMatchObject({ method: 'ui/open-link', params: { url } })
    await s.receive({ id: request.id, result: {} })
    await opened
    const denied = s.host.openLink(url)
    const rejection = expect(denied).rejects.toThrow('Host did not open the link')
    await flush()
    request = s.postMessage.mock.calls.at(-1)![0]
    await s.receive({ id: request.id, result: { isError: true } })
    await rejection
    s.host.dispose()
    await expect(s.host.openLink(url)).rejects.toThrow('does not support external links')
  })
  it('does not send link requests without the host capability', async () => {
    const s = await setup()
    await s.initialize(false)
    const sent = s.postMessage.mock.calls.length
    await expect(s.host.openLink('https://www.tqx.ai')).rejects.toThrow(
      'does not support external links',
    )
    expect(s.postMessage).toHaveBeenCalledTimes(sent)
    s.host.dispose()
  })
  it('does not send unsupported text messages or tool requests', async () => {
    const s = await setup()
    await s.initialize(false, { message: {}, serverTools: undefined })
    const sent = s.postMessage.mock.calls.length
    await expect(s.host.analyze({ runId: report.runId })).rejects.toThrow('conversation messages')
    await expect(
      s.host.query({ type: 'qube', runId: report.runId, operation: 'overview' }),
    ).rejects.toThrow('unavailable')
    expect(s.postMessage).toHaveBeenCalledTimes(sent)
    s.host.dispose()
  })
  it('registers handlers before initialization and accepts result-before-input notifications', async () => {
    const s = await setup()
    await s.receive({ method: 'ui/notifications/tool-result', params: result() })
    await s.receive({
      method: 'ui/notifications/tool-input',
      params: { arguments: { type: 'qube', runId: report.runId } },
    })
    expect(s.events.result).toHaveBeenCalledWith(report)
    expect(s.events.input).toHaveBeenCalledWith({ type: 'qube', runId: report.runId })
    await s.initialize()
    expect(s.postMessage).toHaveBeenLastCalledWith(
      { jsonrpc: '2.0', method: 'ui/notifications/initialized' },
      '*',
    )
    expect(s.events.context).toHaveBeenCalledWith(
      expect.objectContaining({ displayMode: 'inline' }),
      expect.objectContaining({ serverTools: {} }),
      { name: 'Test host', version: '1' },
    )
    s.host.dispose()
  })
  it('reports natural height again when the host returns to inline without a content resize', async () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      frames.push(callback),
    )
    vi.stubGlobal('document', {
      body: {},
      documentElement: {
        getBoundingClientRect: () => ({ height: 1284 }),
        clientWidth: 720,
      },
    })
    const s = await setup()
    await s.initialize()
    frames.shift()!(0)
    const context = (displayMode: string) =>
      s.receive({
        method: 'ui/notifications/host-context-changed',
        params: {
          displayMode,
          containerDimensions: displayMode === 'fullscreen' ? { width: 960, height: 820 } : {},
        },
      })
    await context('fullscreen')
    frames.shift()!(0)
    await context('inline')
    expect(frames).toHaveLength(1)
    frames.shift()!(0)
    expect(s.postMessage).toHaveBeenLastCalledWith(
      {
        jsonrpc: '2.0',
        method: 'ui/notifications/size-changed',
        params: { height: 1284, width: 720 },
      },
      '*',
    )
    await context('inline')
    await context('fullscreen')
    const sent = s.postMessage.mock.calls.length
    frames.shift()!(0)
    expect(s.postMessage).toHaveBeenCalledTimes(sent)
    s.host.dispose()
  })
  it('uses SDK source validation and merges partial host context updates', async () => {
    const s = await setup()
    await s.receive({ method: 'ui/notifications/tool-result', params: result() }, {})
    expect(s.events.result).not.toHaveBeenCalled()
    await s.initialize()
    await s.receive({ method: 'ui/notifications/host-context-changed', params: { theme: 'dark' } })
    expect(s.events.context).toHaveBeenLastCalledWith(
      expect.objectContaining({ theme: 'dark', displayMode: 'inline' }),
      expect.objectContaining({ serverTools: {} }),
      { name: 'Test host', version: '1' },
    )
    s.host.dispose()
  })
  it('negotiates only flexible axes, respects changing limits and suppresses duplicate sizes', async () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      frames.push(callback),
    )
    vi.stubGlobal('document', {
      body: {},
      documentElement: {
        getBoundingClientRect: () => ({ height: 1284 }),
        clientWidth: 720,
      },
    })
    const s = await setup()
    await s.initialize()
    frames.shift()!(0)
    await (
      [
        [{ width: 720, maxHeight: 800 }, { height: 800 }],
        [{ width: 720, maxHeight: 600 }, { height: 600 }],
        [{ maxWidth: 500, height: 640 }, { width: 500 }],
        [{ width: 720, height: 640 }, undefined],
        [{ width: 720 }, { height: 1284 }],
      ] as const
    ).reduce<Promise<void>>(async (previous, [containerDimensions, size]) => {
      await previous
      const update = () =>
        s.receive({
          method: 'ui/notifications/host-context-changed',
          params: { containerDimensions },
        })
      await update()
      const sent = s.postMessage.mock.calls.length
      frames.shift()!(0)
      await flush()
      if (size)
        expect(s.postMessage).toHaveBeenLastCalledWith(
          { jsonrpc: '2.0', method: 'ui/notifications/size-changed', params: size },
          '*',
        )
      else expect(s.postMessage).toHaveBeenCalledTimes(sent)
      const afterSize = s.postMessage.mock.calls.length
      await update()
      frames.shift()!(0)
      await flush()
      expect(s.postMessage).toHaveBeenCalledTimes(afterSize)
    }, Promise.resolve())
    s.host.dispose()
  })
  it('uses SDK tools/call and rejects mismatched TQX response identities', async () => {
    const s = await setup()
    await s.initialize()
    const input = { type: 'qube', runId: report.runId, operation: 'chart', maxPoints: 600 } as const
    const promise = s.host.query(input)
    await flush()
    const request = s.postMessage.mock.calls.at(-1)![0]
    expect(request).toMatchObject({
      method: 'tools/call',
      params: {
        name: 'tqx_research_call',
        arguments: { action: 'backtest.chart.get', input: { runId: report.runId, maxPoints: 600 } },
      },
    })
    const output = await fixtureResearch(report)('backtest.chart.get', {
      runId: report.runId,
      maxPoints: 600,
    })
    await s.receive({ id: request.id, result: output })
    await expect(promise).resolves.toMatchObject({
      runId: report.runId,
      operation: 'chart',
      chart: report.chart,
    })
    const stale = structuredClone(report)
    stale.runId = stale.summary.runId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
    const next = s.host.query(input)
    const rejection = expect(next).rejects.toThrow('identity mismatch')
    await flush()
    await s.receive({
      id: s.postMessage.mock.calls.at(-1)![0].id,
      result: await fixtureResearch(stale)('backtest.chart.get', {
        runId: stale.runId,
        maxPoints: 600,
      }),
    })
    await rejection
    s.host.dispose()
  })
  it('acknowledges teardown before closing and rejects pending queries', async () => {
    vi.useFakeTimers()
    const s = await setup()
    await s.initialize()
    const pending = s.host.query({ type: 'qube', runId: report.runId, operation: 'overview' })
    const rejection = expect(pending).rejects.toThrow(/closed/i)
    await s.receive({ id: 'teardown', method: 'ui/resource-teardown', params: {} })
    expect(s.events.teardown).toHaveBeenCalledOnce()
    expect(s.postMessage).toHaveBeenLastCalledWith(
      { jsonrpc: '2.0', id: 'teardown', result: {} },
      '*',
    )
    await vi.advanceTimersByTimeAsync(0)
    await rejection
    expect(s.listeners.size).toBe(0)
    s.host.dispose()
    expect(s.events.teardown).toHaveBeenCalledOnce()
  })
  it('bounds SDK host waits and validates TQX payloads with Valibot', async () => {
    vi.useFakeTimers()
    const s = await setup()
    await s.initialize()
    const pending = s.host.query({ type: 'qube', runId: report.runId, operation: 'overview' })
    const rejection = expect(pending).rejects.toThrow(/timed out/i)
    await vi.advanceTimersByTimeAsync(20_000)
    await rejection
    expect(() => readToolResult({ isError: true })).toThrow('without starting a new backtest')
    await s.receive({
      method: 'ui/notifications/tool-result',
      params: { content: [], _meta: { [REPORT_META]: { unsafe: true } } },
    })
    expect(s.events.replay).toHaveBeenCalledWith({
      reason: 'incompatible',
      identity: undefined,
      summary: undefined,
    })
    s.host.dispose()
  })
  it('replays validated history summaries and restores through existing read-only tools', async () => {
    const s = await setup()
    await s.receive({
      method: 'ui/notifications/tool-result',
      params: { content: [{ type: 'text', text: JSON.stringify(report.summary) }] },
    })
    expect(s.events.replay).toHaveBeenCalledWith({
      reason: 'missing',
      identity: { type: 'qube', runId: report.runId },
      summary: report.summary,
    })
    await s.receive({
      method: 'ui/notifications/tool-input',
      params: { arguments: { type: 'qube', runId: report.runId } },
    })
    await s.initialize()
    const restored = s.host.query({ type: 'qube', runId: report.runId, operation: 'overview' })
    await flush()
    const requests = s.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message.method === 'tools/call')
    expect(requests.map((message) => message.params.arguments.action)).toEqual([
      'strategy.backtest.get',
      'backtest.chart.get',
    ])
    await requests.reduce<Promise<void>>(async (previous, request) => {
      await previous
      const { action, input } = request.params.arguments
      await s.receive({ id: request.id, result: await fixtureResearch(report)(action, input) })
    }, Promise.resolve())
    await expect(restored).resolves.toMatchObject({
      runId: report.runId,
      summary: { title: report.summary.title, market: report.summary.market },
      chart: report.chart,
    })
    s.host.dispose()
  })
  it('parses text-only history once and preserves text-only authorization failures', async () => {
    const s = await setup()
    const text = JSON.stringify(report.summary)
    const parse = vi.spyOn(JSON, 'parse')
    try {
      await s.receive({
        method: 'ui/notifications/tool-result',
        params: { structuredContent: null, content: [{ type: 'text', text }] },
      })
      expect(parse.mock.calls.filter(([value]) => value === text)).toHaveLength(1)
      expect(s.events.replay).toHaveBeenCalledOnce()
      await s.receive({
        method: 'ui/notifications/tool-result',
        params: {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({ error: { code: 'AUTHORIZATION_REQUIRED', details: null } }),
            },
          ],
        },
      })
      expect(s.events.error).toHaveBeenCalledWith(expect.stringContaining('Reconnect TQX'))
    } finally {
      parse.mockRestore()
      s.host.dispose()
    }
  })
  it('rejects conflicting public and private history identities even with valid private data', async () => {
    const s = await setup()
    const params = result()
    params.structuredContent = { ...report.summary, runId: 'aaaaaaaaaaaaaaaaaaaaaaaa' }
    await s.receive({ method: 'ui/notifications/tool-result', params })
    expect(s.events.error).toHaveBeenCalledWith(expect.stringContaining('identity mismatch'), true)
    expect(s.events.result).not.toHaveBeenCalled()
    expect(s.events.replay).not.toHaveBeenCalled()
    s.host.dispose()
  })
  it('uses SDK message/context APIs and cleans up on pagehide without a host teardown', async () => {
    const s = await setup()
    await s.initialize()
    const analysis = s.host.analyze({ runId: report.runId })
    await flush()
    let request = s.postMessage.mock.calls.at(-1)![0]
    expect(request.method).toBe('ui/update-model-context')
    await s.receive({ id: request.id, result: {} })
    request = s.postMessage.mock.calls.at(-1)![0]
    expect(request.method).toBe('ui/message')
    await s.receive({ id: request.id, result: {} })
    await analysis
    s.listeners.get('pagehide')!(new Event('pagehide'))
    await flush()
    expect(s.events.teardown).toHaveBeenCalledOnce()
    expect(s.listeners.size).toBe(0)
    await expect(
      s.host.query({ type: 'qube', runId: report.runId, operation: 'overview' }),
    ).rejects.toThrow('unavailable')
  })
})
