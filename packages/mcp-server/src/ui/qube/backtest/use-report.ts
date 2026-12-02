import { computed, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'

import type {
  Identity,
  QueryResult,
  Report,
  Summary,
} from '../../../research/backtest-report/contract'
import {
  connectHost,
  type HostActions,
  type HostCapabilities,
  type HostContext,
  type HostInfo,
} from './adapters/host'
import type { Replay } from './adapters/replay'
import { loadErrorMessage, ReportLoadError } from './adapters/load-error'
import { identityKey } from './format'
import { applyHostLayout, clearHostLayout } from './adapters/layout'

// Allow input, history and initialization to arrive in any order before recovering.
export const RESTORE_GRACE_MS = 700
export function useReport() {
  const identity = shallowRef<Identity>(),
    report = shallowRef<Report>()
  const snapshot = shallowRef<Summary>()
  const summary = computed(() => report.value?.summary ?? snapshot.value)
  const host = shallowRef<HostActions>(),
    context = shallowRef<HostContext>({})
  const capabilities = shallowRef<HostCapabilities>({}),
    alert = shallowRef('')
  const hostInfo = shallowRef<HostInfo>()
  const connected = shallowRef(false),
    refreshing = shallowRef(false),
    blocked = shallowRef(false),
    autoPending = shallowRef(true)
  const attempted = new Set<string>()
  let awaitingInput: Report | Replay | undefined
  let active = true,
    refreshRequest = 0,
    automaticStopped = false
  let restoreTimer: ReturnType<typeof setTimeout> | undefined
  const canQuery = computed(() => connected.value && !!capabilities.value.serverTools)
  const canRetry = computed(() => canQuery.value && !!identity.value && !blocked.value)
  const needsRecovery = computed(
    () => !report.value || report.value.summary.sections.chart.state === 'error',
  )
  const showRecovery = computed(() => needsRecovery.value || refreshing.value)
  const fullscreen = computed(() => context.value.displayMode === 'fullscreen')
  function cancelRefresh() {
    refreshRequest++
    refreshing.value = false
    clearTimeout(restoreTimer)
    restoreTimer = undefined
  }
  function accept(data: QueryResult, buffer = false) {
    if (!active || data.operation !== 'overview') return
    if (identity.value && identityKey(identity.value) !== identityKey(data)) {
      if (buffer) awaitingInput = data
      return
    }
    cancelRefresh()
    identity.value = { type: data.type, runId: data.runId }
    const nextReport = {
      ...data,
      strategyUrl:
        data.strategyUrl ??
        data.summary.strategyUrl ??
        (report.value?.runId === data.runId ? report.value.strategyUrl : undefined) ??
        (snapshot.value?.runId === data.runId ? snapshot.value.strategyUrl : undefined),
    }
    // Compare the bounded validated payload, not just fetchedAt: equal timestamps
    // can still carry a repaired chart or changed metrics.
    if (!report.value || JSON.stringify(nextReport) !== JSON.stringify(report.value))
      report.value = nextReport
    snapshot.value = undefined
    autoPending.value = false
    blocked.value = false
    automaticStopped = false
    alert.value =
      data.summary.sections.chart.state === 'error'
        ? (data.summary.sections.chart.message ??
          'The report summary is available, but the chart could not be loaded. Retry loading this report.')
        : ''
  }
  function replay(data: Replay) {
    if (!active) return
    if (
      data.identity &&
      identity.value &&
      identityKey(data.identity) !== identityKey(identity.value)
    ) {
      awaitingInput = data
      // Do not query using an input that conflicts with the only historical result.
      if (!report.value) {
        blocked.value = true
        autoPending.value = false
        alert.value = loadErrorMessage(new ReportLoadError('IDENTITY_MISMATCH'))
        cancelRefresh()
      }
      return
    }
    if (report.value) return
    if (data.preview) {
      accept(data.preview)
      return
    }
    if (data.identity) identity.value = data.identity
    snapshot.value = data.summary ?? snapshot.value
    if (automaticStopped || (identity.value && attempted.has(identityKey(identity.value)))) return
    scheduleRestore()
    if (data.reason === 'incompatible')
      alert.value = 'The saved report format has changed. Restoring the current report data…'
  }
  function scheduleRestore() {
    if (restoreTimer !== undefined) return
    if (!active || report.value || refreshing.value || blocked.value || automaticStopped) return
    if (identity.value && attempted.has(identityKey(identity.value))) {
      autoPending.value = false
      return
    }
    autoPending.value = true
    alert.value = identity.value
      ? 'Restoring this report from its backtest ID…'
      : 'Waiting for the saved backtest report…'
    restoreTimer = setTimeout(() => {
      restoreTimer = undefined
      if (!active || report.value || blocked.value || automaticStopped || !connected.value) return
      if (!identity.value) {
        autoPending.value = false
        alert.value =
          'Cannot identify this backtest. Reopen the original report from the conversation.'
      } else if (connected.value && !canQuery.value) {
        autoPending.value = false
        alert.value = summary.value
          ? 'This host cannot reload report data. Showing the saved summary.'
          : 'This host cannot reload report data. Reopen in a host with server tool access.'
      } else if (canQuery.value && !attempted.has(identityKey(identity.value))) {
        attempted.add(identityKey(identity.value))
        void refresh()
      }
    }, RESTORE_GRACE_MS)
  }
  onMounted(() => {
    host.value = connectHost({
      input(next) {
        if (!active) return
        if (identity.value && identityKey(identity.value) !== identityKey(next)) {
          report.value = snapshot.value = undefined
          alert.value = ''
          blocked.value = false
          automaticStopped = false
          cancelRefresh()
        }
        identity.value = next
        const buffered = awaitingInput
        awaitingInput = undefined
        if (buffered && 'operation' in buffered && identityKey(buffered) === identityKey(next))
          accept(buffered)
        else if (
          buffered &&
          !('operation' in buffered) &&
          buffered.identity &&
          identityKey(buffered.identity) === identityKey(next)
        ) {
          blocked.value = false
          replay(buffered)
        }
        scheduleRestore()
      },
      result: (data) => accept(data, true),
      replay,
      context(next, caps, info) {
        if (!active) return
        context.value = next
        capabilities.value = caps
        hostInfo.value = info
        connected.value = true
        scheduleRestore()
      },
      error(message, fatal = false) {
        if (!active) return
        cancelRefresh()
        autoPending.value = false
        automaticStopped = true
        blocked.value = fatal
        alert.value = message
      },
      teardown() {
        active = false
        awaitingInput = undefined
        connected.value = false
        autoPending.value = false
        cancelRefresh()
        alert.value = 'Report disconnected. Reopen this card to reconnect.'
      },
    })
    scheduleRestore()
  })
  watch(
    canQuery,
    (enabled) => {
      if (!enabled) cancelRefresh()
    },
    { flush: 'sync' },
  )
  watch(
    context,
    (next) => {
      applyHostLayout(next)
      for (const side of ['top', 'right', 'bottom', 'left'] as const)
        document.documentElement.style.setProperty(
          `--safe-${side}`,
          `${next.safeAreaInsets?.[side] ?? 0}px`,
        )
    },
    { flush: 'sync' },
  )
  async function refresh() {
    if (!active || !canRetry.value || !host.value || refreshing.value) return
    const current = ++refreshRequest,
      key = identityKey(identity.value!)
    autoPending.value = false
    refreshing.value = true
    alert.value = summary.value
      ? 'Restoring chart data… Saved metrics remain visible until loading completes.'
      : 'Loading this backtest report…'
    try {
      const data = await host.value.query({ ...identity.value!, operation: 'overview' })
      if (
        active &&
        current === refreshRequest &&
        identity.value &&
        identityKey(identity.value) === key
      ) {
        if (identityKey(data) !== key) throw new ReportLoadError('IDENTITY_MISMATCH')
        accept(data)
      }
    } catch (error) {
      if (active && current === refreshRequest) {
        alert.value = loadErrorMessage(error)
        blocked.value = error instanceof ReportLoadError && error.code === 'IDENTITY_MISMATCH'
      }
    } finally {
      if (current === refreshRequest) refreshing.value = false
    }
  }
  async function analyze(selection: Record<string, unknown>) {
    if (!report.value || !connected.value) return
    try {
      await host.value?.analyze({
        type: report.value.type,
        runId: report.value.runId,
        metrics: report.value.summary.metrics,
        ...selection,
      })
    } catch {
      alert.value = 'The host could not send this analysis request.'
    }
  }
  async function openLink(url: string) {
    if (!connected.value || !host.value) return
    try {
      await host.value.openLink(url)
    } catch {
      if (active) alert.value = 'The host could not open this strategy. You can copy its link.'
    }
  }
  onBeforeUnmount(() => {
    active = false
    awaitingInput = undefined
    cancelRefresh()
    host.value?.dispose()
    clearHostLayout()
    for (const side of ['top', 'right', 'bottom', 'left'])
      document.documentElement.style.removeProperty(`--safe-${side}`)
  })
  return {
    identity,
    report,
    summary,
    host,
    hostInfo,
    context,
    capabilities,
    alert,
    canQuery,
    canRetry,
    autoPending,
    showRecovery,
    connected,
    refreshing,
    fullscreen,
    refresh,
    analyze,
    openLink,
  }
}
