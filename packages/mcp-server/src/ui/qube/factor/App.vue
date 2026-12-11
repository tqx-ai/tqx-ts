<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import BrandSignature from '../backtest/components/BrandSignature.vue'
import { useButtonSound } from '../backtest/use-button-sound'
import FactorCurve from './components/FactorCurve.vue'
import FactorMetricsPanel from './components/FactorMetricsPanel.vue'
import { buildFactorDetailsUrl } from './factor-url'
import { useFactorReport } from './use-factor-report'

const {
  identity,
  report,
  summary,
  capabilities,
  alert,
  connected,
  fullscreen,
  analyze,
  openLink,
  showRecovery,
  canRetry,
  autoPending,
  refreshing,
  refresh,
} = useFactorReport()

const playButtonSound = useButtonSound()
const selection = shallowRef<Record<string, unknown>>({})
const canOpenLink = computed(() => connected.value && !!capabilities.value.openLinks)
const detailsUrl = computed(() => report.value?.factorUrl ?? summary.value?.factorUrl)
const recoveryUrl = computed(() => {
  if (!showRecovery.value || canRetry.value || refreshing.value || autoPending.value) return
  return (
    detailsUrl.value ??
    (summary.value && buildFactorDetailsUrl(summary.value.factorId, summary.value.analysisId))
  )
})

const subtitle = computed(() => {
  const s = summary.value
  if (!s) return ''
  const parts: string[] = []
  if (s.market) parts.push(s.market.toUpperCase())
  if (s.stockPool) parts.push(s.stockPool)
  if (s.period.from && s.period.to) parts.push(`${s.period.from} — ${s.period.to}`)
  return parts.join(' · ')
})

watch(
  () => identity.value?.analysisId,
  () => {
    selection.value = {}
  },
)

function details(event: MouseEvent) {
  if (!canOpenLink.value) return
  event.preventDefault()
  void openLink((event.currentTarget as HTMLAnchorElement).href)
}

function analyzeSelection() {
  void playButtonSound()
  void analyze(selection.value)
}
</script>

<template>
  <main id="factor-app" class="preview" :data-mode="fullscreen ? 'fullscreen' : 'inline'">
    <article class="report" aria-labelledby="report-title">
      <div class="report-body">
        <header class="report-heading">
          <div class="heading-copy">
            <h1 id="report-title">{{ summary?.title ?? 'Factor analysis report' }}</h1>
            <p v-if="subtitle" class="report-subtitle">{{ subtitle }}</p>
          </div>
          <button
            v-if="showRecovery && (canRetry || autoPending)"
            type="button"
            data-action="refresh"
            class="secondary analyze-button"
            :disabled="!canRetry || refreshing || autoPending"
            :aria-busy="refreshing || autoPending"
            @click="refresh"
          >
            Retry
          </button>
          <button
            v-else-if="!showRecovery && connected && capabilities.message?.text"
            type="button"
            data-action="analyze"
            class="secondary analyze-button"
            :disabled="!report"
            @click="analyzeSelection"
          >
            <svg
              aria-hidden="true"
              width="12"
              height="12"
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              stroke-linejoin="round"
            >
              <path d="M6 1 7.4 4.6 11 6 7.4 7.4 6 11 4.6 7.4 1 6 4.6 4.6Z" />
            </svg>
            Analyze
          </button>
        </header>
        <div
          v-if="alert || showRecovery"
          class="alert"
          role="status"
          :aria-busy="refreshing || autoPending"
        >
          <span>{{ alert || 'Waiting for the saved factor analysis report…' }}</span>
        </div>
        <div v-if="summary && summary.status !== 'succeeded'" class="alert" role="status">
          {{ summary.status }}{{ summary.progress === null ? '' : ` · ${summary.progress}%` }}
        </div>
        <div class="card-content">
          <FactorCurve
            :key="identity?.analysisId"
            :report="report"
            :loading="refreshing || autoPending"
            @selection="selection = $event"
          >
            <template v-if="recoveryUrl" #empty>
              <a
                class="strategy-link secondary"
                :href="recoveryUrl"
                target="_blank"
                rel="noopener noreferrer"
                @click="details"
                >Open in browser <span aria-hidden="true">↗</span></a
              >
            </template>
          </FactorCurve>
          <FactorMetricsPanel
            :key="identity?.analysisId"
            :summary="summary"
            @toggle-help="playButtonSound"
          />
        </div>
        <footer class="card-footer">
          <div class="strategy-id">
            <span>Factor ID</span><code>{{ summary?.factorId ?? '—' }}</code>
          </div>
          <a
            v-if="report && detailsUrl && !recoveryUrl"
            class="strategy-link"
            :href="detailsUrl"
            target="_blank"
            rel="noopener noreferrer"
            @click="details"
            >View details <span aria-hidden="true">↗</span></a
          >
        </footer>
      </div>
    </article>
    <BrandSignature />
  </main>
</template>
