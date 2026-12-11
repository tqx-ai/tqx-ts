<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { FactorSummary } from '../../../../research/factor-report/contract'
import { numeric } from '../format'

const props = defineProps<{ summary?: FactorSummary }>()
const emit = defineEmits<{ toggleHelp: [] }>()

const metrics = [
  [
    'totalReturn',
    'Factor return',
    'percent',
    'Cumulative return of the target quantile group selected by factor direction over the analysis period.',
  ],
  [
    'annualReturn',
    'Annualized return',
    'percent',
    'Engine annualized return of the target factor group. Short analysis windows can amplify this figure.',
  ],
  [
    'sharpe',
    'Sharpe ratio',
    'ratio2',
    'Return relative to volatility reported by the factor engine for the target group.',
  ],
  [
    'maxDrawdown',
    'Max drawdown',
    'drawdown',
    'Largest peak-to-trough decline reported for the factor analysis; lower is better.',
  ],
  [
    'icMean',
    'Mean IC',
    'ratio4',
    'Full-period mean correlation between factor values and next-period returns.',
  ],
  [
    'rankIc',
    'Rank IC',
    'ratio4',
    'Mean Spearman rank correlation between factor values and next-period returns, less sensitive to outliers.',
  ],
] as const

type MetricKey = (typeof metrics)[number][0]
type MetricFormat = (typeof metrics)[number][2]

const help = ref<{ button: HTMLButtonElement; message: string }>(),
  tooltip = ref<HTMLElement>()
const position = ref({ left: '12px', top: '0px' })
let pinned = false,
  timer: ReturnType<typeof setTimeout> | undefined

const message = computed(() => help.value?.message ?? '')

function formatMetric(key: MetricKey, kind: MetricFormat): string {
  const value = props.summary?.metrics[key].value
  if (value == null) return '—'
  if (kind === 'percent' || kind === 'drawdown') return `${numeric(value * 100, 2)}%`
  if (kind === 'ratio4') return numeric(value, 4)
  return numeric(value, 2)
}

function toneClass(key: MetricKey, kind: MetricFormat) {
  const value = props.summary?.metrics[key].value
  if (value == null || value === 0) return {}
  if (kind === 'drawdown') return { negative: true }
  return { positive: value > 0, negative: value < 0 }
}

function close() {
  clearTimeout(timer)
  help.value = undefined
  pinned = false
}

async function show(event: Event, index: number) {
  clearTimeout(timer)
  const button = event.currentTarget as HTMLButtonElement,
    [key, , , explanation] = metrics[index]!
  const source = props.summary?.metrics[key].source
  help.value = {
    button,
    message: `${explanation}${source ? ` Source: ${source}.` : ' Metric unavailable.'}`,
  }
  await nextTick()
  if (!tooltip.value || help.value?.button !== button) return
  const card = button.closest('.report')!.getBoundingClientRect(),
    box = button.getBoundingClientRect()
  position.value = {
    left: `${Math.max(12, Math.min(card.width - tooltip.value.offsetWidth - 12, box.left - card.left - 8))}px`,
    top: `${box.bottom - card.top + 10}px`,
  }
}

function keepOpen() {
  clearTimeout(timer)
}

function leave() {
  if (!pinned) timer = setTimeout(close, 140)
}

function toggle(event: Event, index: number) {
  emit('toggleHelp')
  if (help.value?.button === event.currentTarget && pinned) close()
  else {
    void show(event, index)
    pinned = true
  }
}

function outside(event: PointerEvent) {
  if (
    event.target !== help.value?.button &&
    !(event.target instanceof Node && tooltip.value?.contains(event.target))
  )
    close()
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') close()
}

onMounted(() => {
  document.addEventListener('pointerdown', outside)
  document.addEventListener('keydown', onKey)
  document.addEventListener('scroll', close, true)
})

onBeforeUnmount(() => {
  close()
  document.removeEventListener('pointerdown', outside)
  document.removeEventListener('keydown', onKey)
  document.removeEventListener('scroll', close, true)
})
</script>

<template>
  <section class="metrics" aria-label="Full-period factor analysis metrics">
    <div
      v-for="([key, label, kind], index) in metrics"
      :key="key"
      class="metric"
      :class="{ 'metric-primary': index === 0 }"
    >
      <div class="metric-label">
        {{ label
        }}<button
          type="button"
          class="metric-info"
          :aria-label="`About ${label.toLowerCase()}`"
          :aria-describedby="help?.button.dataset.metric === key ? 'metric-tooltip' : undefined"
          :data-metric="key"
          @pointerenter="show($event, index)"
          @focus="show($event, index)"
          @pointerleave="leave"
          @blur="close"
          @click="toggle($event, index)"
        >
          i
        </button>
      </div>
      <div class="metric-value" :class="toneClass(key, kind)">
        {{ formatMetric(key, kind) }}
      </div>
    </div>
    <div
      v-show="help"
      id="metric-tooltip"
      ref="tooltip"
      class="metric-tooltip"
      role="tooltip"
      :style="position"
      @pointerenter="keepOpen"
      @pointerleave="leave"
    >
      {{ message }}
    </div>
  </section>
</template>
