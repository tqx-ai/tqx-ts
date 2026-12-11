import { App, PostMessageTransport } from '@modelcontextprotocol/ext-apps'
import type { McpUiHostCapabilities, McpUiHostContext } from '@modelcontextprotocol/ext-apps'
import * as v from 'valibot'

import {
  FACTOR_REPORT_META,
  factorQueryResultSchema,
  factorViewInput,
} from '../../../../research/factor-report/contract'
import type {
  FactorIdentity,
  FactorQuery,
  FactorQueryResult,
  FactorSummary,
} from '../../../../research/factor-report/contract'
import { measureHostSize } from '../../backtest/adapters/layout'
import {
  loadErrorMessage,
  ReportLoadError,
  toolLoadError,
} from '../../backtest/adapters/load-error'
import { readFactorReplay, type FactorReplay } from './replay'
import { createFactorResearchQuery } from './research'

const object = v.record(v.string(), v.unknown())
const requestOptions = { timeout: 20_000, maxTotalTimeout: 20_000 }

export type HostContext = McpUiHostContext
export type HostCapabilities = McpUiHostCapabilities
export type HostInfo = NonNullable<ReturnType<App['getHostVersion']>>

export interface FactorHostActions {
  query(input: FactorQuery): Promise<FactorQueryResult>
  display(mode: 'inline' | 'fullscreen'): Promise<void>
  analyze(context: Record<string, unknown>): Promise<void>
  openLink(url: string): Promise<void>
  dispose(): void
}

export interface FactorHostEvents {
  input(identity: FactorIdentity): void
  result(data: FactorQueryResult): void
  replay(data: FactorReplay): void
  context(context: HostContext, capabilities: HostCapabilities, info?: HostInfo): void
  error(message: string, fatal?: boolean): void
  teardown(): void
}

export function connectFactorHost(events: FactorHostEvents): FactorHostActions {
  const app = new App(
    { name: 'TQX Qube Factor Analysis', version: '1.0.0' },
    { availableDisplayModes: ['inline', 'fullscreen'] },
    { autoResize: false, strict: true },
  )
  let active = true,
    ready = false,
    resizeFrame = 0
  let teardownTimer: ReturnType<typeof setTimeout> | undefined
  let summary: FactorSummary | undefined
  let identity: FactorIdentity | undefined
  let pendingSummary: FactorSummary | undefined

  function remember(next: FactorSummary) {
    if (!identity || (identity.analysisId === next.analysisId && identity.type === next.type))
      summary = next
    else pendingSummary = next
  }

  const query = createFactorResearchQuery(
    async (action, input) => {
      if (!active || !ready || !app.getHostCapabilities()?.serverTools)
        throw new Error('Host connection unavailable')
      return app.callServerTool(
        { name: 'tqx_research_call', arguments: { action, input } },
        requestOptions,
      )
    },
    () => summary,
  )

  function shutdown() {
    if (!active) return
    active = ready = false
    observer?.disconnect()
    cancelAnimationFrame(resizeFrame)
    clearTimeout(teardownTimer)
    window.removeEventListener('pagehide', dispose)
    events.teardown()
  }

  function dispose() {
    clearTimeout(teardownTimer)
    shutdown()
    void app.close().catch(() => {})
  }

  function publishContext() {
    if (!active) return
    events.context(
      app.getHostContext() ?? {},
      app.getHostCapabilities() ?? {},
      app.getHostVersion(),
    )
    notifySize()
  }

  function accept(callback: () => void) {
    if (!active) return
    try {
      callback()
    } catch {
      events.error('Report data unavailable or incompatible. Retry loading this report.')
    }
  }

  app.ontoolinput = (params) =>
    accept(() => {
      identity = v.parse(factorViewInput, params.arguments)
      if (
        pendingSummary?.analysisId === identity.analysisId &&
        pendingSummary.type === identity.type
      ) {
        summary = pendingSummary
        pendingSummary = undefined
      }
      if (summary?.analysisId !== identity.analysisId || summary.type !== identity.type)
        summary = undefined
      events.input(identity)
    })

  app.ontoolresult = (params) => {
    if (!active) return
    if (params.isError) {
      events.error(loadErrorMessage(toolLoadError(params)))
      return
    }
    let replay: FactorReplay
    try {
      replay = readFactorReplay(params)
    } catch (error) {
      events.error(
        loadErrorMessage(error),
        error instanceof ReportLoadError && error.code === 'IDENTITY_MISMATCH',
      )
      return
    }
    let data: FactorQueryResult
    try {
      data = readFactorToolResult(params)
    } catch {
      if (replay.summary) remember(replay.summary)
      events.replay(replay)
      return
    }
    accept(() => {
      remember(data.summary)
      events.result(data)
    })
  }

  app.ontoolcancelled = () => {
    if (active) events.error('Tool call cancelled. Previously loaded data is retained.')
  }
  app.onhostcontextchanged = () => {
    if (ready) publishContext()
  }
  app.onteardown = () => {
    shutdown()
    teardownTimer = setTimeout(dispose, 0)
    return {}
  }
  // eslint-disable-next-line unicorn/prefer-add-event-listener -- MCP Protocol exposes onclose, not a DOM event.
  app.onclose = () => {
    if (ready) shutdown()
  }
  // eslint-disable-next-line unicorn/prefer-add-event-listener -- MCP Protocol exposes onerror, not a DOM event.
  app.onerror = () => {
    if (active) events.error('Host communication failed. Retry loading this report.')
  }

  let lastSize: { width?: number; height?: number } | undefined
  let lastLayout = ''
  function notifySize() {
    if (!observer || !active || !ready) return
    cancelAnimationFrame(resizeFrame)
    resizeFrame = requestAnimationFrame(() => {
      if (!active || !ready) return
      const context = app.getHostContext() ?? {}
      const layout = JSON.stringify([context.displayMode, context.containerDimensions])
      if (layout !== lastLayout) lastSize = undefined
      lastLayout = layout
      const size = measureHostSize(context)
      if (size.width === undefined && size.height === undefined) return
      if (size.width === lastSize?.width && size.height === lastSize?.height) return
      lastSize = size
      void app.sendSizeChanged(size).catch(() => {
        lastSize = undefined
      })
    })
  }

  const observer =
    typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(notifySize)
  window.addEventListener('pagehide', dispose)
  if (window.parent === window) {
    events.error(
      'Open this report in an MCP Apps host. For local preview, use the development workbench.',
    )
  } else {
    void app
      .connect(new PostMessageTransport(window.parent, window.parent), requestOptions)
      .then(() => {
        if (!active) return
        ready = true
        publishContext()
        observer?.observe(document.body)
      })
      .catch(() => {
        if (active) events.error('Unable to connect to the MCP Apps host.')
        dispose()
      })
  }

  return {
    async query(input) {
      return query(input)
    },
    async display(mode) {
      if (!active || !ready || !app.getHostContext()?.availableDisplayModes?.includes(mode))
        throw new Error('Display mode unavailable')
      await app.requestDisplayMode({ mode }, requestOptions)
    },
    async openLink(url) {
      if (!active || !ready || !app.getHostCapabilities()?.openLinks)
        throw new Error('This host does not support external links')
      const result = await app.openLink({ url }, requestOptions)
      if (result.isError) throw new Error('Host did not open the link')
    },
    async analyze(context) {
      if (!active || !ready || !app.getHostCapabilities()?.message?.text)
        throw new Error('This host does not support conversation messages')
      if (app.getHostCapabilities()?.updateModelContext)
        await app.updateModelContext({ structuredContent: context }, requestOptions)
      const result = await app.sendMessage(
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `Analyze this Qube factor analysis view using the actual metrics and group return data: ${JSON.stringify(context)}`,
            },
          ],
        },
        requestOptions,
      )
      if (result.isError) throw new Error('Host did not deliver the analysis request')
    },
    dispose,
  }
}

export function readFactorToolResult(result: Record<string, unknown>): FactorQueryResult {
  if (result.isError) throw new Error('Report query failed. Retry without starting a new analysis.')
  const meta = v.parse(object, result['_meta'])
  const value = meta[FACTOR_REPORT_META]
  if (JSON.stringify(value)?.length > 600_000)
    throw new Error('Report response exceeds the UI limit')
  const data = v.parse(factorQueryResultSchema, value)
  if (data.summary.type !== data.type || data.summary.analysisId !== data.analysisId)
    throw new Error('Report identity mismatch')
  return data
}
