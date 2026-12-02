// @vitest-environment happy-dom
// @vitest-environment-options { "settings": { "navigation": { "disableMainFrameNavigation": true, "disableChildPageNavigation": true } } }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import type { App as VueApp } from 'vue'

import App from '../src/ui/qube/backtest/App.vue'
import FrozenParameters from '../src/ui/qube/backtest/components/FrozenParameters.vue'
import type { HostActions, HostEvents } from '../src/ui/qube/backtest/adapters/host'
import type { QueryResult } from '../src/research/backtest-report/contract'
import { ReportLoadError } from '../src/ui/qube/backtest/adapters/load-error'
import { readReplay } from '../src/ui/qube/backtest/adapters/replay'
import { summarizeReport } from '../src/research/backtest-report/project'
import { RESTORE_GRACE_MS } from '../src/ui/qube/backtest/use-report'
import { fixture } from '../src/ui/qube/backtest/dev/fixtures'
import { BACKTEST_WEB_BASE_URL_META } from '../src/utils/backtest-html'

const bridge = vi.hoisted(() => ({ connect: vi.fn() }))
vi.mock('../src/ui/qube/backtest/adapters/host', () => ({ connectHost: bridge.connect }))

let events: HostEvents, app: VueApp, root: HTMLElement, actions: HostActions
let webBaseUrlMeta: HTMLMetaElement
const runtimeWebBaseUrl = 'https://runtime-web.example.test'
const pending: Array<{ resolve(value: QueryResult): void; reject(reason: Error): void }> = []
async function settle() {
  await nextTick()
  await Promise.resolve()
  await nextTick()
}
function click(selector: string) {
  root.querySelector<HTMLElement>(selector)!.click()
}
const connect = (canQuery = true) =>
  events.context(
    { displayMode: 'inline' },
    { ...(canQuery ? { serverTools: {} } : {}), message: { text: {} } },
  )
async function waitForRecovery() {
  await vi.advanceTimersByTimeAsync(RESTORE_GRACE_MS)
  await settle()
}
beforeEach(async () => {
  webBaseUrlMeta = document.createElement('meta')
  webBaseUrlMeta.name = BACKTEST_WEB_BASE_URL_META
  webBaseUrlMeta.content = runtimeWebBaseUrl
  document.head.append(webBaseUrlMeta)
  pending.length = 0
  actions = {
    query: vi.fn(
      () => new Promise<QueryResult>((resolve, reject) => pending.push({ resolve, reject })),
    ),
    display: vi.fn(async () => {}),
    analyze: vi.fn(async () => {}),
    openLink: vi.fn(async () => {}),
    dispose: vi.fn(),
  }
  bridge.connect.mockImplementation((handlers: HostEvents) => {
    events = handlers
    return actions
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  root = document.createElement('div')
  document.body.append(root)
  app = createApp({ render: () => h(App) })
  app.mount(root)
  events.context(
    { displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'] },
    { serverTools: {}, message: { text: {} }, openLinks: {} },
  )
  events.input({ type: 'qube', runId: fixture('hk-loss').runId })
  events.result(fixture('hk-loss'))
  await settle()
})
afterEach(() => {
  app.unmount()
  webBaseUrlMeta.remove()
  root.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('frozen parameters', () => {
  it.each([
    ['the report URL', 'https://web.example.test'],
    ['the runtime origin for historical reports', undefined],
  ])('opens the Strategy ID using %s', (_label, origin) => {
    const summary = fixture('hk-loss').summary
    const path = `/qube/strategies/${summary.strategyId}`
    const strategyUrl = origin ? origin + path : undefined
    const onOpenLink = vi.fn()
    app.unmount()
    app = createApp({
      render: () =>
        h(FrozenParameters, {
          summary: { ...summary, strategyUrl },
          canOpenLink: true,
          onOpenLink,
        }),
    })
    app.mount(root)
    const link = root.querySelector<HTMLAnchorElement>('a.strategy-link')!
    expect(link.href).toBe((origin ?? runtimeWebBaseUrl) + path)
    link.click()
    expect(onOpenLink).toHaveBeenCalledExactlyOnceWith(link.href)
  })
})

describe('compact backtest card', () => {
  it('plays iidx on Analyze and metric help clicks without a Sound control', async () => {
    const audio = {
      state: 'suspended',
      destination: {},
      resume: vi.fn(async () => {
        audio.state = 'running'
      }),
      close: vi.fn(async () => {}),
      decodeAudioData: vi.fn(async (_bytes: ArrayBuffer) => ({})),
      createGain: vi.fn(() => ({ gain: { value: 1 }, connect: vi.fn() })),
      createBufferSource: vi.fn(() => ({ connect: vi.fn(), start })),
    }
    const start = vi.fn()
    const createContext = vi.fn(function () {
      return audio
    })
    vi.stubGlobal('AudioContext', createContext)
    expect(root.querySelector('.report-footer button')).toBeNull()
    expect(createContext).not.toHaveBeenCalled()

    click('[data-action="analyze"]')
    expect(audio.resume).toHaveBeenCalledOnce()
    expect(actions.analyze).toHaveBeenCalledOnce()
    await settle()
    const bytes = audio.decodeAudioData.mock.calls[0]![0]
    expect(new Uint8Array(bytes).slice(0, 3)).toEqual(new Uint8Array([73, 68, 51]))
    expect(start).toHaveBeenCalledExactlyOnceWith(0, expect.any(Number), 0.2)
    expect([1, 2, 3, 4]).toContain(start.mock.calls[0]![1])

    const info = root.querySelector<HTMLButtonElement>('.metric-info')!
    info.dispatchEvent(new Event('pointerenter', { bubbles: true }))
    await settle()
    expect(start).toHaveBeenCalledTimes(1)
    info.click()
    await settle()
    expect(start).toHaveBeenCalledTimes(2)
    expect(audio.decodeAudioData).toHaveBeenCalledOnce()
    app.unmount()
    expect(audio.close).toHaveBeenCalledOnce()
  })

  it('keeps analysis usable when the host rejects audio playback', async () => {
    vi.stubGlobal(
      'AudioContext',
      class {
        state = 'suspended'
        async resume() {
          throw new Error('Audio playback denied')
        }
        async decodeAudioData() {
          return {}
        }
        async close() {}
      },
    )
    click('[data-action="analyze"]')
    await settle()
    expect(actions.analyze).toHaveBeenCalledOnce()
    expect(root.querySelector('.alert')).toBeNull()
  })

  it('shows only the curve, four metrics and strategy identity, with analysis in the heading', () => {
    expect(root.querySelector('h1')!.textContent).toBe('Adaptive momentum')
    expect(root.querySelector('.plot svg')).not.toBeNull()
    expect(
      [...root.querySelectorAll('.metric-label')].map((node) =>
        node.firstChild?.textContent?.trim(),
      ),
    ).toEqual(['Total return', 'Annualized return', 'Sharpe ratio', 'Max drawdown'])
    expect(root.querySelector('.strategy-id')!.textContent).toContain(
      fixture('hk-loss').summary.strategyId,
    )
    expect(root.querySelector('.report-heading [data-action="analyze"]')).not.toBeNull()
    expect(
      root.querySelectorAll(
        'details, table, .query-controls, .secondary-metrics, [data-action="refresh"]',
      ),
    ).toHaveLength(0)
    const signature = root.querySelector('.report-footer')!
    expect(signature.textContent).toContain('Painted by TQX')
    expect(signature.querySelector('[aria-label="TQX"]')).not.toBeNull()
    expect(signature.closest('.report')).toBeNull()
    expect(root.querySelector('.report')!.nextElementSibling).toBe(signature)
    expect(actions.query).not.toHaveBeenCalled()
  })
  it('keeps the existing SVG for exact duplicate history but accepts changed data at the same fetchedAt', async () => {
    const svg = root.querySelector('.plot svg')
    events.result(structuredClone(fixture('hk-loss')))
    await settle()
    expect(root.querySelector('.plot svg')).toBe(svg)
    const repaired = fixture('hk-loss')
    repaired.summary.metrics.totalReturn.value = 0.2
    repaired.chart!.points[1]!.equity = 120_000
    events.result(repaired)
    await settle()
    expect(root.querySelector('.plot svg')).not.toBe(svg)
    expect(root.querySelector('.metric-primary .metric-value')!.textContent).toBe('20.00%')
  })
  it('opens the server-provided details URL through the host and reports rejection', async () => {
    const next = fixture('hk-loss')
    next.strategyUrl = `https://web.example.test/qube/strategies/${next.summary.strategyId}`
    next.summary.fetchedAt = '2026-01-01T00:00:00Z'
    events.result(next)
    await settle()
    const link = root.querySelector<HTMLAnchorElement>('.strategy-link')!
    expect(link.href).toBe(next.strategyUrl)
    expect(link.textContent).toContain('View details')
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })
    link.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(actions.openLink).toHaveBeenCalledWith(next.strategyUrl)
    vi.mocked(actions.openLink).mockRejectedValueOnce(new Error('Denied'))
    link.click()
    await settle()
    expect(root.querySelector('.alert')!.textContent).toContain('could not open this strategy')
  })
  it('keeps a normal external details link when the host cannot open links', async () => {
    events.context({ displayMode: 'inline' }, {})
    await settle()
    const link = root.querySelector<HTMLAnchorElement>('.strategy-link')!
    expect(link.target).toBe('_blank')
    expect(link.rel).toBe('noopener noreferrer')
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })
    link.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
    expect(actions.openLink).not.toHaveBeenCalled()
  })
  it('sends actual metrics and inspected samples to analysis', async () => {
    root
      .querySelector('.plot svg')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }))
    await settle()
    click('[data-action="analyze"]')
    expect(actions.analyze).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: fixture('hk-loss').runId,
        metrics: fixture('hk-loss').summary.metrics,
        selectedSample: expect.objectContaining({ series: 'strategy' }),
        complete: true,
      }),
    )
    events.context({ displayMode: 'inline' }, { message: {} })
    await settle()
    expect(root.querySelector('[data-action="analyze"]')).toBeNull()
  })
  it('accepts result-before-input for a new run and rejects stale results', async () => {
    const next = fixture('us-profit')
    next.runId = next.summary.runId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
    next.summary.strategyId = 'bbbbbbbbbbbbbbbbbbbbbbbb'
    next.strategyUrl = `https://other.example.test/qube/strategies/${next.summary.strategyId}`
    events.result(next)
    await settle()
    expect(root.querySelector('.metric-primary .metric-value')!.textContent).toBe('-5.06%')
    events.input({ type: 'qube', runId: next.runId })
    await settle()
    events.result(fixture('hk-loss'))
    await settle()
    expect(root.querySelector('.metric-primary .metric-value')!.textContent).toBe('21.90%')
    click('.strategy-link')
    expect(actions.openLink).toHaveBeenLastCalledWith(next.strategyUrl)
  })
  it.each(['missing', 'chart-error', 'failed', 'running'] as const)(
    'renders %s honestly',
    async (scenario) => {
      const next = fixture(scenario)
      next.runId = next.summary.runId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
      events.input({ type: 'qube', runId: next.runId })
      events.result(next)
      await settle()
      if (scenario === 'missing')
        expect([...root.querySelectorAll('.metric-value')].map((node) => node.textContent)).toEqual(
          ['—', '—', '—', '—'],
        )
      if (scenario === 'chart-error') expect(root.querySelector('.chart-empty')).not.toBeNull()
      if (scenario === 'failed' || scenario === 'running')
        expect(root.querySelector('.alert')!.textContent).toContain(scenario)
    },
  )
  it('preserves host constraints and cleans up on teardown', async () => {
    events.context(
      {
        containerDimensions: { maxWidth: 560, maxHeight: 600 },
        safeAreaInsets: { top: 8, right: 4, bottom: 6, left: 2 },
      },
      {},
    )
    await settle()
    expect(document.documentElement.style.maxHeight).toBe('600px')
    expect(document.documentElement.style.getPropertyValue('--safe-top')).toBe('8px')
    events.teardown()
    await settle()
    expect(root.querySelector('[data-action="analyze"]')).toBeNull()
    app.unmount()
    expect(actions.dispose).toHaveBeenCalledOnce()
    expect(document.documentElement.style.maxHeight).toBe('')
  })
})

describe('historical card recovery', () => {
  const saved = fixture('hk-loss')
  beforeEach(() => {
    app.unmount()
    root.replaceChildren()
    vi.useFakeTimers()
    app = createApp({ render: () => h(App) })
    app.mount(root)
  })
  const input = () => events.input({ type: 'qube', runId: saved.runId })
  const replay = () =>
    events.replay({
      identity: { type: 'qube', runId: saved.runId },
      summary: saved.summary,
      reason: 'missing',
    })
  it.each(['structured', 'text'])(
    'renders the curve from a %s summary with no private metadata or server tools',
    async (format) => {
      connect(false)
      const summary = summarizeReport(saved)
      events.replay(
        readReplay(
          format === 'structured'
            ? { structuredContent: summary }
            : { content: [{ type: 'text', text: JSON.stringify(summary) }] },
        ),
      )
      input()
      await waitForRecovery()
      expect(root.querySelector('.plot .strategy-line')).not.toBeNull()
      expect(root.querySelector('.alert')).toBeNull()
      expect(actions.query).not.toHaveBeenCalled()

      events.result(saved)
      events.replay(readReplay({ structuredContent: { ...summary, title: 'Stale preview' } }))
      await settle()
      expect(root.querySelector('h1')?.textContent).toBe(saved.summary.title)
    },
  )
  it('displays saved metrics before initialization, recovers once and keeps the same run', async () => {
    replay()
    input()
    await settle()
    expect(root.querySelector('[data-action="analyze"]')).toBeNull()
    expect(
      root.querySelector<HTMLButtonElement>('.report-heading [data-action="refresh"]')!.disabled,
    ).toBe(true)
    expect(root.querySelector('.report-heading [data-action="refresh"]')!.textContent?.trim()).toBe(
      'Retry',
    )
    expect(root.querySelector('.alert button')).toBeNull()
    expect(root.querySelector('.loading-indicator')).not.toBeNull()
    expect(root.querySelector('.chart-empty')).toBeNull()
    expect(root.querySelector('h1')!.textContent).toBe(saved.summary.title)
    expect(root.querySelector('.metric-primary .metric-value')!.textContent).toBe('-5.06%')
    expect(root.querySelector<HTMLButtonElement>('[data-action="analyze"]')).toBeNull()
    await waitForRecovery()
    expect(actions.query).not.toHaveBeenCalled()
    connect()
    await waitForRecovery()
    expect(actions.query).toHaveBeenCalledExactlyOnceWith({
      type: 'qube',
      runId: saved.runId,
      operation: 'overview',
    })
    expect(root.querySelector<HTMLButtonElement>('[data-action="refresh"]')!.disabled).toBe(true)
    pending[0]!.resolve(saved)
    await settle()
    expect(root.querySelector('.plot svg')).not.toBeNull()
    expect(root.querySelector('.loading-indicator')).toBeNull()
    expect(root.querySelector('[data-action="refresh"]')).toBeNull()
    expect(root.querySelector('[data-action="analyze"]')).not.toBeNull()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(actions.query).toHaveBeenCalledOnce()
  })
  it('keeps Loading during slow initialization and clears an expired identity warning when input arrives late', async () => {
    await waitForRecovery()
    expect(root.querySelector('.alert')!.textContent).not.toContain('Cannot identify')
    expect(root.querySelector('.loading-indicator')).not.toBeNull()
    connect()
    await waitForRecovery()
    expect(root.querySelector('.alert')!.textContent).toContain('Cannot identify')
    input()
    await settle()
    expect(root.querySelector('.alert')!.textContent).not.toContain('Cannot identify')
    expect(root.querySelector('.alert')!.getAttribute('aria-busy')).toBe('true')
    expect(root.querySelector('.loading-indicator')).not.toBeNull()
    expect(root.querySelector<HTMLButtonElement>('[data-action="refresh"]')!.disabled).toBe(true)
    await waitForRecovery()
    expect(actions.query).toHaveBeenCalledOnce()
    pending[0]!.resolve(saved)
    await settle()
    expect(root.querySelector('.plot svg')).not.toBeNull()
  })
  it('does not replace a blocked or stopped error when the first identity arrives late', async () => {
    connect()
    events.error('Reconnect TQX first.')
    input()
    await waitForRecovery()
    expect(root.querySelector('.alert')!.textContent).toBe('Reconnect TQX first.')
    expect(actions.query).not.toHaveBeenCalled()
    events.error('Report identity mismatch.', true)
    input()
    await waitForRecovery()
    expect(root.querySelector('.alert')!.textContent).toBe('Report identity mismatch.')
    expect(root.querySelector('[data-action="refresh"]')).toBeNull()
    expect(root.querySelector('.chart-empty a')).toBeNull()
  })
  it('does not schedule empty recovery timers or replace errors after an attempted recovery', async () => {
    connect()
    input()
    replay()
    await waitForRecovery()
    pending[0]!.reject(new Error('Request timed out'))
    await settle()
    const timers = vi.getTimerCount()
    events.context({ theme: 'dark' }, { serverTools: {} })
    events.context({ theme: 'light' }, { serverTools: {} })
    replay()
    await settle()
    expect(vi.getTimerCount()).toBe(timers)
    expect(root.querySelector('.alert')!.textContent).toContain('Loading timed out')
    expect(root.querySelector('.loading-indicator')).toBeNull()
    expect(root.querySelector<HTMLButtonElement>('[data-action="refresh"]')!.disabled).toBe(false)
  })
  it.each(['TIMEOUT', 'IDENTITY_MISMATCH'])(
    'shows chart errors once and removes stale details after Retry fails with %s',
    async (code) => {
      connect()
      input()
      const failed = fixture('chart-error')
      events.result(failed)
      await settle()
      const initialError = failed.summary.sections.chart.message!
      expect(root.textContent!.split(initialError)).toHaveLength(2)
      expect(root.querySelector('.chart-empty')!.textContent).toBe('Chart data unavailable.')
      click('[data-action="refresh"]')
      await settle()
      expect(root.querySelector('.chart-empty')).toBeNull()
      pending[0]!.reject(new ReportLoadError(code))
      await settle()
      expect(root.textContent).not.toContain(initialError)
      expect(root.querySelector('.alert')!.textContent).toContain(
        code === 'TIMEOUT' ? 'Loading timed out' : 'identity mismatch',
      )
      const retry = root.querySelector<HTMLButtonElement>('[data-action="refresh"]')
      if (code === 'IDENTITY_MISMATCH') {
        expect(retry).toBeNull()
        expect(root.querySelector('.chart-empty a')?.textContent).toContain('Open in browser')
      } else {
        expect(retry?.disabled).toBe(false)
        expect(root.querySelector('.chart-empty')?.textContent).toBe('Chart data unavailable.')
      }
    },
  )
  it('accepts a repaired chart when its fetchedAt is unchanged', async () => {
    connect()
    input()
    events.result(fixture('chart-error'))
    await settle()
    events.result(saved)
    await settle()
    expect(root.querySelector('.plot svg')).not.toBeNull()
    expect(root.querySelector('.alert')).toBeNull()
  })
  it('recovers input-only history but never reloads a valid complete snapshot', async () => {
    connect()
    input()
    events.result(saved)
    await waitForRecovery()
    expect(actions.query).not.toHaveBeenCalled()
    const next = { type: 'qube', runId: 'aaaaaaaaaaaaaaaaaaaaaaaa' } as const
    events.input(next)
    await waitForRecovery()
    expect(actions.query).toHaveBeenCalledExactlyOnceWith({ ...next, operation: 'overview' })
  })
  it.each([
    ['AUTHORIZATION_REQUIRED', 'Reconnect TQX'],
    ['NOT_FOUND', 'no longer available'],
    ['TIMEOUT', 'Loading timed out'],
    ['REPORT_UNAVAILABLE', 'Unable to load'],
  ])('preserves the summary after %s and supports explicit retry', async (code, message) => {
    connect()
    input()
    replay()
    await waitForRecovery()
    pending[0]!.reject(
      code === 'TIMEOUT' ? new Error('Request timed out') : new ReportLoadError(code!),
    )
    await settle()
    expect(root.querySelector('.alert')!.textContent).toContain(message)
    expect(root.querySelector('.metric-primary .metric-value')!.textContent).toBe('-5.06%')
    await vi.advanceTimersByTimeAsync(60_000)
    events.context({ theme: 'dark' }, { serverTools: {} })
    await waitForRecovery()
    expect(actions.query).toHaveBeenCalledOnce()
    click('[data-action="refresh"]')
    pending[1]!.resolve(saved)
    await settle()
    expect(root.querySelector('.plot svg')).not.toBeNull()
    expect(root.querySelector('.alert')).toBeNull()
  })
  it('shows summary-only limitations and never guesses a missing backtest ID', async () => {
    connect(false)
    events.replay({
      identity: { type: 'qube', runId: saved.runId },
      summary: { ...saved.summary, strategyUrl: undefined },
      reason: 'missing',
    })
    await waitForRecovery()
    expect(root.querySelector('.alert')!.textContent).toContain('cannot reload')
    expect(root.querySelector('[data-action="refresh"]')).toBeNull()
    const link = root.querySelector<HTMLAnchorElement>('.card-curve .chart-empty .strategy-link')!
    expect(link.textContent).toContain('Open in browser')
    expect(root.textContent).not.toContain('Chart data unavailable.')
    expect(link.href).toBe(`${runtimeWebBaseUrl}/qube/strategies/${saved.summary.strategyId}`)
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })
    link.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
    expect(link.target).toBe('_blank')
    expect(actions.openLink).not.toHaveBeenCalled()
    expect(actions.query).not.toHaveBeenCalled()
    app.unmount()
    app = createApp({ render: () => h(App) })
    app.mount(root)
    connect()
    events.replay({ reason: 'missing' })
    await waitForRecovery()
    expect(root.querySelector('.alert')!.textContent).toContain('Cannot identify')
    expect(root.querySelector('.chart-empty a')).toBeNull()
    expect(actions.query).not.toHaveBeenCalled()
  })
  it('opens the configured details URL when the host supports links but cannot retry', async () => {
    events.context({ displayMode: 'inline' }, { openLinks: {} })
    const strategyUrl = 'https://web.example.test/qube/strategies/' + saved.summary.strategyId
    events.replay({
      identity: { type: 'qube', runId: saved.runId },
      summary: { ...saved.summary, strategyUrl },
      reason: 'missing',
    })
    await waitForRecovery()
    const link = root.querySelector<HTMLAnchorElement>('.chart-empty .strategy-link')!
    expect(link.href).toBe(strategyUrl)
    expect(root.querySelector('.card-footer .strategy-link')).toBeNull()
    click('.chart-empty .strategy-link')
    expect(actions.openLink).toHaveBeenCalledExactlyOnceWith(strategyUrl)
    expect(actions.query).not.toHaveBeenCalled()
  })
  it('stops on identity conflicts and recovers buffered result-before-input for the correct run', async () => {
    connect()
    events.input({ type: 'qube', runId: 'aaaaaaaaaaaaaaaaaaaaaaaa' })
    replay()
    await waitForRecovery()
    expect(root.querySelector('.alert')!.textContent).toContain('identity mismatch')
    expect(actions.query).not.toHaveBeenCalled()
    input()
    await waitForRecovery()
    expect(actions.query).toHaveBeenCalledExactlyOnceWith({
      type: 'qube',
      runId: saved.runId,
      operation: 'overview',
    })
  })
  it('ignores replies from a previous recovery when complete history arrives or the run changes', async () => {
    connect()
    input()
    replay()
    await waitForRecovery()
    const fresh = fixture('us-profit')
    events.result(fresh)
    pending[0]!.resolve(saved)
    await settle()
    expect(root.querySelector('.metric-primary .metric-value')!.textContent).toBe('21.90%')
    events.input({ type: 'qube', runId: 'aaaaaaaaaaaaaaaaaaaaaaaa' })
    await waitForRecovery()
    events.input({ type: 'qube', runId: 'bbbbbbbbbbbbbbbbbbbbbbbb' })
    pending[1]!.resolve(saved)
    await settle()
    expect(root.querySelector('.plot svg')).toBeNull()
  })
  it('cancels scheduled recovery and ignores late replies after teardown', async () => {
    connect()
    input()
    replay()
    events.teardown()
    await waitForRecovery()
    expect(actions.query).not.toHaveBeenCalled()
    app.unmount()
    app = createApp({ render: () => h(App) })
    app.mount(root)
    connect()
    input()
    replay()
    await waitForRecovery()
    events.teardown()
    pending[0]!.resolve(saved)
    events.result(saved)
    await settle()
    expect(root.querySelector('.plot svg')).toBeNull()
    expect(root.querySelector('.alert')!.textContent).toContain('disconnected')
  })
  it('offers retry when only the chart failed and fails closed on a mismatched recovery response', async () => {
    connect()
    input()
    events.result(fixture('chart-error'))
    await settle()
    expect(root.querySelector('[data-action="refresh"]')).not.toBeNull()
    expect(actions.query).not.toHaveBeenCalled()
    click('[data-action="refresh"]')
    const wrong = structuredClone(saved)
    wrong.runId = wrong.summary.runId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
    pending[0]!.resolve(wrong)
    await settle()
    expect(root.querySelector('.alert')!.textContent).toContain('identity mismatch')
    expect(root.querySelector('[data-action="refresh"]')).toBeNull()
    expect(root.querySelector<HTMLAnchorElement>('.chart-empty a')?.href).toBe(saved.strategyUrl)
  })
})
