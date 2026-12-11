import type { FactorChartData } from '../../../research/factor-report/contract'
import { formatReturnValue } from './format'

export const FACTOR_SERIES_COLORS = [
  '#5BA9F6',
  '#5BD0A0',
  '#F5D74E',
  '#E06A82',
  '#7C5BD0',
  '#5BD0CB',
  '#F59E5B',
  '#D0915B',
] as const

const NS = 'http://www.w3.org/2000/svg'

function svg(tag: string, attributes: Record<string, string | number>) {
  const element = document.createElementNS(NS, tag)
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value))
  return element
}

export function seriesColor(index: number): string {
  return FACTOR_SERIES_COLORS[index % FACTOR_SERIES_COLORS.length]!
}

export interface FactorChartInspection {
  date: string
  values: Record<string, number | null>
}

export interface FactorChartOptions {
  height?: number
  hiddenKeys: ReadonlySet<string>
  inspect(sample: FactorChartInspection | null): void
}

export function renderFactorChart(
  container: HTMLElement,
  data: FactorChartData,
  options: FactorChartOptions,
) {
  container.replaceChildren()
  const visible = data.series
    .map((series, index) => ({ series, color: seriesColor(index) }))
    .filter(({ series }) => !options.hiddenKeys.has(series.key))

  const allValues = visible.flatMap(({ series }) =>
    series.values.filter((value): value is number => value !== null),
  )

  if (!data.dates.length || !visible.length || !allValues.length) {
    const empty = document.createElement('p')
    empty.className = 'chart-empty'
    empty.textContent = visible.length
      ? 'No group return values available.'
      : 'Select a series to show its curve.'
    container.append(empty)
    return () => {}
  }

  const width = Math.max(260, container.clientWidth),
    height = options.height ?? 196,
    left = 8,
    right = 52,
    top = 14,
    bottom = 30

  let min = Math.min(...allValues),
    max = Math.max(...allValues)
  const pad = (max - min) * 0.14 || Math.abs(max) * 0.05 || 0.1
  min -= pad
  max += pad

  const count = data.dates.length
  const x = (index: number) =>
    left + (count === 1 ? 0.5 : index / (count - 1)) * (width - left - right)
  const y = (value: number) => top + ((max - value) / (max - min)) * (height - top - bottom)

  const root = svg('svg', {
    viewBox: `0 0 ${width} ${height}`,
    role: 'group',
    tabindex: 0,
    'aria-label':
      'Cumulative group return curves. Use left and right arrows to inspect returned dates.',
  })
  root.classList.add('factor-chart')

  for (let i = 0; i <= 4; i++) {
    const value = min + ((max - min) * i) / 4
    root.append(
      svg('line', { x1: left, x2: width - right, y1: y(value), y2: y(value), class: 'grid-line' }),
    )
    const label = svg('text', { x: width - right + 10, y: y(value) + 4, class: 'axis-label' })
    label.textContent = formatReturnValue(value, 2)
    root.append(label)
  }

  if (min < 0 && max > 0) {
    root.append(
      svg('line', {
        x1: left,
        x2: width - right,
        y1: y(0),
        y2: y(0),
        class: 'zero-line',
      }),
    )
  }

  const ticks = Math.min(width < 420 ? 2 : 3, count)
  for (let i = 0; i < ticks; i++) {
    const index = Math.round((i * (count - 1)) / Math.max(1, ticks - 1))
    const label = svg('text', {
      x: x(index),
      y: height - 8,
      'text-anchor': i === 0 ? 'start' : i === ticks - 1 ? 'end' : 'middle',
      class: 'axis-label',
    })
    label.textContent = data.dates[index]!.slice(0, 10)
    root.append(label)
  }

  for (const { series, color } of visible) {
    let path = '',
      open = false
    const nonNull: Array<{ index: number; value: number }> = []
    series.values.forEach((value, index) => {
      if (value === null) {
        open = false
        return
      }
      nonNull.push({ index, value })
      path += `${open ? 'L' : 'M'}${x(index).toFixed(2)},${y(value).toFixed(2)} `
      open = true
    })
    root.append(
      svg('path', {
        d: path,
        class: 'group-line',
        stroke: color,
        fill: 'none',
        'vector-effect': 'non-scaling-stroke',
        'data-series': series.key,
      }),
    )
    if (nonNull.length === 1) {
      root.append(
        svg('circle', {
          cx: x(nonNull[0]!.index),
          cy: y(nonNull[0]!.value),
          r: 3.5,
          fill: color,
          class: 'curve-dot',
        }),
      )
    }
  }

  const crosshair = svg('line', {
    x1: 0,
    x2: 0,
    y1: top,
    y2: height - bottom,
    class: 'crosshair',
    visibility: 'hidden',
  })
  const dots = visible.map(({ color }) =>
    svg('circle', { cx: 0, cy: 0, r: 3.2, fill: color, class: 'curve-dot', visibility: 'hidden' }),
  )
  root.append(crosshair, ...dots)

  const tooltip = document.createElement('div')
  tooltip.className = 'chart-tooltip'
  tooltip.hidden = true
  tooltip.setAttribute('role', 'status')
  tooltip.setAttribute('aria-live', 'off')
  const dateEl = document.createElement('div')
  dateEl.className = 'tooltip-date'
  const listEl = document.createElement('ul')
  listEl.className = 'tooltip-list'
  tooltip.append(dateEl, listEl)

  let activeIndex = 0,
    pinned = false

  function hide() {
    tooltip.hidden = true
    crosshair.setAttribute('visibility', 'hidden')
    for (const dot of dots) dot.setAttribute('visibility', 'hidden')
    options.inspect(null)
  }

  function show(next: number) {
    activeIndex = Math.max(0, Math.min(count - 1, next))
    const date = data.dates[activeIndex]!
    dateEl.textContent = date
    listEl.replaceChildren()
    const inspectedValues: Record<string, number | null> = {}
    const px = x(activeIndex)
    for (const name of ['x1', 'x2']) crosshair.setAttribute(name, String(px))
    crosshair.setAttribute('visibility', 'visible')

    visible.forEach(({ series, color }, idx) => {
      const value = series.values[activeIndex] ?? null
      inspectedValues[series.key] = value
      const dot = dots[idx]!
      if (value === null) {
        dot.setAttribute('visibility', 'hidden')
      } else {
        dot.setAttribute('cx', String(px))
        dot.setAttribute('cy', String(y(value)))
        dot.setAttribute('visibility', 'visible')
      }
      const row = document.createElement('li')
      const swatch = document.createElement('span')
      swatch.className = 'tooltip-swatch'
      swatch.style.background = color
      const nameSpan = document.createElement('span')
      nameSpan.className = 'tooltip-name'
      nameSpan.textContent = series.label
      const valStrong = document.createElement('strong')
      valStrong.textContent = formatReturnValue(value, 4)
      row.append(swatch, nameSpan, valStrong)
      listEl.append(row)
    })

    tooltip.hidden = false
    const pixelX = (px / width) * container.clientWidth
    const tooltipWidth = tooltip.offsetWidth || 168
    const preferredLeft =
      pixelX + 14 + tooltipWidth <= container.clientWidth - 4
        ? pixelX + 14
        : pixelX - tooltipWidth - 14
    tooltip.style.left = `${Math.max(4, Math.min(container.clientWidth - tooltipWidth - 4, preferredLeft))}px`
    tooltip.style.top = '8px'
    options.inspect({ date, values: inspectedValues })
  }

  function selectIndex(event: MouseEvent): number {
    const box = root.getBoundingClientRect()
    if (!box.width) return 0
    const unit = Math.max(
      0,
      Math.min(
        1,
        (((event.clientX - box.left) / box.width) * width - left) / (width - left - right),
      ),
    )
    return Math.round(unit * (count - 1))
  }

  root.addEventListener('pointermove', (event) => {
    if (!pinned && event instanceof PointerEvent && event.pointerType !== 'touch') {
      tooltip.setAttribute('aria-live', 'off')
      show(selectIndex(event))
    }
  })
  root.addEventListener('pointerleave', () => {
    if (!pinned) hide()
  })
  root.addEventListener('click', (event) => {
    if (event instanceof MouseEvent) {
      const next = selectIndex(event)
      if (pinned && next === activeIndex) {
        pinned = false
        hide()
      } else {
        pinned = true
        show(next)
      }
    }
  })
  root.addEventListener('keydown', (event) => {
    if (!(event instanceof KeyboardEvent)) return
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape']
    if (!keys.includes(event.key)) return
    event.preventDefault()
    pinned = false
    tooltip.setAttribute('aria-live', 'polite')
    if (event.key === 'Escape') hide()
    else
      show(
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? count - 1
            : activeIndex + (event.key === 'ArrowRight' ? 1 : -1),
      )
  })
  root.addEventListener('blur', () => {
    if (!pinned) hide()
  })

  container.append(root, tooltip)
  return () => {
    options.inspect(null)
    container.replaceChildren()
  }
}
