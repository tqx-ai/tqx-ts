// @vitest-environment happy-dom
// @vitest-environment-options { "settings": { "navigation": { "disableMainFrameNavigation": true, "disableChildPageNavigation": true } } }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import type { App as VueApp } from 'vue'

import App from '../src/ui/qube/factor/App.vue'
import type { FactorHostActions, FactorHostEvents } from '../src/ui/qube/factor/adapters/host'
import type { FactorQueryResult } from '../src/research/factor-report/contract'
import { ReportLoadError } from '../src/ui/qube/backtest/adapters/load-error'
import { readFactorReplay } from '../src/ui/qube/factor/adapters/replay'
import { summarizeFactorReport } from '../src/research/factor-report/project'
import { RESTORE_GRACE_MS } from '../src/ui/qube/factor/use-factor-report'
import { fixture } from '../src/ui/qube/factor/dev/fixtures'
import { BACKTEST_WEB_BASE_URL_META } from '../src/utils/backtest-html'

const bridge = vi.hoisted(() => ({ connect: vi.fn() }))
vi.mock('../src/ui/qube/factor/adapters/host', () => ({ connectFactorHost: bridge.connect }))

let events: FactorHostEvents, app: VueApp, root: HTMLElement, actions: FactorHostActions
let webBaseUrlMeta: HTMLMetaElement
const runtimeWebBaseUrl = 'https://runtime-web.example.test'
const pending: Array<{ resolve(value: FactorQueryResult): void; reject(reason: Error): void }> = []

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
      () => new Promise<FactorQueryResult>((resolve, reject) => pending.push({ resolve, reject })),
    ),
    display: vi.fn(async () => {}),
    analyze: vi.fn(async () => {}),
    openLink: vi.fn(async () => {}),
    dispose: vi.fn(),
  }
  bridge.connect.mockImplementation((handlers: FactorHostEvents) => {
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
  events.input({ type: 'qube', analysisId: fixture('us-momentum').analysisId })
  events.result(fixture('us-momentum'))
  await settle()
})

afterEach(() => {
  app.unmount()
  webBaseUrlMeta.remove()
  root.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('compact factor analysis card', () => {
  it('renders group curves, legend toggles, six key metrics, direct details link, and signature', async () => {
    const sample = fixture('us-momentum')
    expect(root.querySelector('h1')!.textContent).toBe('Dual-MA standardized spread')
    expect(root.querySelector('.report-subtitle')!.textContent).toBe(
      'US · SP500 · 2025-01-02 — 2025-06-30',
    )
    expect(root.querySelectorAll('.plot path.group-line')).toHaveLength(7)
    expect(
      [...root.querySelectorAll('.metric-label')].map((node) =>
        node.firstChild?.textContent?.trim(),
      ),
    ).toEqual([
      'Factor return',
      'Annualized return',
      'Sharpe ratio',
      'Max drawdown',
      'Mean IC',
      'Rank IC',
    ])
    expect(
      [...root.querySelectorAll('.metric-value')].map((node) => node.textContent?.trim()),
    ).toEqual(['19.23%', '10.03%', '0.35', '28.81%', '0.0030', '-0.0074'])
    expect(root.querySelector('.strategy-id')!.textContent).toContain(sample.summary.factorId)

    // Toggle one series off via legend
    click('[data-series-toggle="group_1"]')
    await settle()
    expect(root.querySelectorAll('.plot path.group-line')).toHaveLength(6)

    // Direct details link points to the exact factor analysis run
    const link = root.querySelector<HTMLAnchorElement>('.card-footer .strategy-link')!
    expect(link.href).toBe(sample.factorUrl)
    link.click()
    expect(actions.openLink).toHaveBeenCalledWith(sample.factorUrl)

    const signature = root.querySelector('.report-footer')!
    expect(signature.textContent).toContain('Painted by TQX')
    expect(signature.closest('.report')).toBeNull()
  })

  it('inspects multi-series dates with keyboard and forwards selection to Analyze', async () => {
    root
      .querySelector('.plot svg')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }))
    await settle()
    click('[data-action="analyze"]')
    expect(actions.analyze).toHaveBeenCalledWith(
      expect.objectContaining({
        analysisId: fixture('us-momentum').analysisId,
        factorId: fixture('us-momentum').summary.factorId,
        selectedSample: expect.objectContaining({
          date: fixture('us-momentum').chart!.dates.at(-1),
        }),
      }),
    )
  })

  it('recovers from summary chartPreview without server tools, or via server tool recovery', async () => {
    const saved = fixture('us-momentum')
    app.unmount()
    root.replaceChildren()
    vi.useFakeTimers()
    app = createApp({ render: () => h(App) })
    app.mount(root)

    connect(false)
    const summary = summarizeFactorReport(saved)
    events.replay(readFactorReplay({ structuredContent: summary }))
    events.input({ type: 'qube', analysisId: saved.analysisId })
    await waitForRecovery()
    expect(root.querySelectorAll('.plot path.group-line')).toHaveLength(7)
    expect(actions.query).not.toHaveBeenCalled()

    // Fallback Open in browser URL uses runtime origin with run & factor_view query
    app.unmount()
    root.replaceChildren()
    app = createApp({ render: () => h(App) })
    app.mount(root)
    connect(false)
    events.replay({
      identity: { type: 'qube', analysisId: saved.analysisId },
      summary: { ...saved.summary, factorUrl: undefined },
      reason: 'missing',
    })
    await waitForRecovery()
    const link = root.querySelector<HTMLAnchorElement>('.chart-empty .strategy-link')!
    expect(link.href).toBe(
      `${runtimeWebBaseUrl}/qube/factors/${saved.summary.factorId}?run=${saved.analysisId}&factor_view=analyses`,
    )
  })

  it('stops on identity conflict during recovery', async () => {
    const saved = fixture('us-momentum')
    app.unmount()
    root.replaceChildren()
    vi.useFakeTimers()
    app = createApp({ render: () => h(App) })
    app.mount(root)

    connect(true)
    events.input({ type: 'qube', analysisId: saved.analysisId })
    events.replay({
      identity: { type: 'qube', analysisId: saved.analysisId },
      summary: saved.summary,
      reason: 'missing',
    })
    await waitForRecovery()
    expect(actions.query).toHaveBeenCalledOnce()
    pending[0]!.reject(new ReportLoadError('IDENTITY_MISMATCH'))
    await settle()
    expect(root.querySelector('.alert')!.textContent).toContain('identity mismatch')
    expect(root.querySelector('[data-action="refresh"]')).toBeNull()
  })
})
