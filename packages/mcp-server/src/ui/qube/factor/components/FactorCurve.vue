<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { FactorReport } from '../../../../research/factor-report/contract'
import LoadingIndicator from '../../../components/LoadingIndicator.vue'
import { renderFactorChart, seriesColor } from '../chart'

const props = defineProps<{ report?: FactorReport; loading?: boolean }>()
const emit = defineEmits<{ selection: [value: Record<string, unknown>] }>()

const hiddenKeys = ref<string[]>([])
const plot = ref<HTMLElement>()
let cleanup = () => {},
  observer: ResizeObserver | undefined

const legend = computed(() =>
  (props.report?.chart?.series ?? []).map((item, index) => ({
    key: item.key,
    label: item.label,
    color: seriesColor(index),
    hidden: hiddenKeys.value.includes(item.key),
  })),
)

const note = computed(() => {
  const chart = props.report?.chart
  if (!chart) return ''
  return chart.sampled ? 'Sampled group return curves' : ''
})

function toggleSeries(key: string) {
  hiddenKeys.value = hiddenKeys.value.includes(key)
    ? hiddenKeys.value.filter((item) => item !== key)
    : [...hiddenKeys.value, key]
}

function draw() {
  if (!plot.value) return
  cleanup()
  const report = props.report
  if (!report?.chart) {
    plot.value.replaceChildren()
    return
  }
  const hidden = new Set(hiddenKeys.value)
  cleanup = renderFactorChart(plot.value, report.chart, {
    height: 196,
    hiddenKeys: hidden,
    inspect: (sample) =>
      emit('selection', {
        selectedSample: sample,
        hiddenSeries: [...hidden],
        sampled: report.chart?.sampled,
      }),
  })
}

watch(
  () => props.report?.analysisId,
  () => {
    hiddenKeys.value = []
  },
)
watch([() => props.report, hiddenKeys], draw, { flush: 'post' })

onMounted(() => {
  draw()
  let width = plot.value?.clientWidth
  observer = new ResizeObserver(() => {
    if (plot.value?.clientWidth !== width) {
      width = plot.value?.clientWidth
      draw()
    }
  })
  if (plot.value) observer.observe(plot.value)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  cleanup()
})
</script>

<template>
  <section class="card-curve" aria-label="Cumulative group returns">
    <div v-if="legend.length" class="curve-legend" role="group" aria-label="Group return series">
      <button
        v-for="item in legend"
        :key="item.key"
        type="button"
        class="legend-item"
        :class="{ 'is-hidden': item.hidden }"
        :aria-pressed="!item.hidden"
        :data-series-toggle="item.key"
        @click="toggleSeries(item.key)"
      >
        <span class="legend-dot" :style="{ background: item.color }" aria-hidden="true"></span>
        <span>{{ item.label }}</span>
      </button>
    </div>
    <div class="curve-stage" :aria-busy="loading">
      <div ref="plot" class="plot"></div>
      <LoadingIndicator
        v-if="loading"
        class="curve-loading"
        label="Loading factor analysis chart"
      />
      <div v-else-if="!report?.chart" class="chart-empty">
        <slot name="empty">Group return chart unavailable.</slot>
      </div>
    </div>
    <p v-if="note" class="curve-note">{{ note }}</p>
  </section>
</template>

<style scoped>
.curve-stage {
  position: relative;
}
.curve-loading {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
}
</style>
