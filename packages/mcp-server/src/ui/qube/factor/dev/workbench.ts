import * as v from 'valibot'

import { factorReportSchema } from '../../../../research/factor-report/contract'
import type { FactorReport } from '../../../../research/factor-report/contract'
import { fixtureResearch } from '../adapters/fixture'
import type { FactorResearchCall } from '../adapters/research'
import { fixture, scenarios, type FactorScenario } from './fixtures'
import { recoveryCases, replayResult, recoveryError, type FactorRecoveryCase } from './recovery'

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
let frame = find<HTMLIFrameElement>('app')
const trace = find('trace'),
  status = find('status')
const scenario = find<HTMLSelectElement>('scenario'),
  width = find<HTMLSelectElement>('width')
const delivery = find<HTMLSelectElement>('delivery'),
  latency = find<HTMLInputElement>('latency')
const reject = find<HTMLInputElement>('reject'),
  limited = find<HTMLInputElement>('text-host')
const displayMode = find<HTMLSelectElement>('display-mode')
const heightConstraint = find<HTMLSelectElement>('height-constraint')
const reuseView = find<HTMLInputElement>('reuse-view')
const params = new URLSearchParams(location.search)
const recovery = find<HTMLSelectElement>('recovery')

for (const [value, [label]] of Object.entries(recoveryCases)) {
  const option = document.createElement('option')
  option.value = value
  option.textContent = label
  recovery.append(option)
}
recovery.value = Object.hasOwn(recoveryCases, params.get('recovery') ?? '')
  ? params.get('recovery')!
  : 'complete'
const recoveryMode = () => recovery.value as FactorRecoveryCase

function applyRecovery() {
  limited.checked = recoveryMode() === 'limited'
  find<HTMLInputElement>('stall').checked = recoveryMode() === 'timeout'
  reject.checked = false
  latency.value = recoveryMode() === 'loading' ? '3000' : '150'
  find('expectation').textContent = recoveryCases[recoveryMode()][1]
}
applyRecovery()

if (['natural', 'max:600', 'max:800', 'fixed:640'].includes(params.get('height') ?? ''))
  heightConstraint.value = params.get('height')!
const buildMode = find<HTMLSelectElement>('build')
buildMode.value = params.get('build') === 'hmr' ? 'hmr' : 'production'
const devConfig = fetch('/dev-config').then((response) => response.json()) as Promise<{
  hmrUrl: string
  webBaseUrl: string
}>

for (const name of scenarios) {
  const option = document.createElement('option')
  option.value = option.textContent = name
  scenario.append(option)
}
scenario.value = scenarios.includes(params.get('scenario') as FactorScenario)
  ? params.get('scenario')!
  : 'us-momentum'
if (['320', '480', '720', '960'].includes(params.get('width') ?? ''))
  width.value = params.get('width')!

let generation = 0,
  mode = params.get('mode') === 'fullscreen' ? 'fullscreen' : 'inline'
displayMode.value = mode
let data = fixture(scenario.value as FactorScenario),
  query = fixtureResearch(data),
  recording: FactorReport | undefined
let html = ''
let allowedWebOrigin = 'https://www.tqx.ai'
void devConfig.then((cfg) => {
  try {
    allowedWebOrigin = new URL(cfg.webBaseUrl).origin
  } catch {
    allowedWebOrigin = 'https://www.tqx.ai'
  }
})

function log(message: string) {
  trace.textContent =
    `${new Date().toISOString().slice(11, 23)} ${message}\n${trace.textContent ?? ''}`.slice(
      0,
      8000,
    )
}
function send(message: Record<string, unknown>) {
  frame.contentWindow?.postMessage({ jsonrpc: '2.0', ...message }, '*')
}
function notification(method: string, payload: Record<string, unknown>) {
  log(`host → ${method}`)
  send({ method, params: payload })
}
function heightBounds() {
  const [kind, value] = heightConstraint.value.split(':')
  return kind === 'fixed'
    ? { height: Number(value) }
    : kind === 'max'
      ? { maxHeight: Number(value) }
      : {}
}
function context() {
  return {
    theme: 'dark',
    displayMode: mode,
    availableDisplayModes: limited.checked ? ['inline'] : ['inline', 'fullscreen'],
    containerDimensions:
      mode === 'fullscreen'
        ? { width: Math.max(960, Number(width.value)), height: 820 }
        : { width: Number(width.value), ...heightBounds() },
    safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 },
  }
}

let inlineHeight = 520
function resize() {
  frame.style.width = `${mode === 'fullscreen' ? Math.max(960, Number(width.value)) : width.value}px`
  const bounds = heightBounds()
  const height = bounds.height ?? Math.min(inlineHeight, bounds.maxHeight ?? Infinity)
  frame.style.height = `${mode === 'fullscreen' ? 820 : height}px`
}

const input = () =>
  notification('ui/notifications/tool-input', {
    arguments: { type: data.type, analysisId: data.analysisId },
  })
const deliverResult = () =>
  notification('ui/notifications/tool-result', replayResult(data, recoveryMode()))

function deliver() {
  if (recoveryMode() === 'unidentified') {
    deliverResult()
    return
  }
  if (['input-only', 'slow-initialize'].includes(recoveryMode())) {
    input()
    return
  }
  if (delivery.value === 'result-first') {
    deliverResult()
    input()
  } else {
    input()
    deliverResult()
  }
  if (delivery.value === 'duplicate') deliverResult()
  if (delivery.value === 'stale') {
    const stale = structuredClone(data)
    stale.analysisId = stale.summary.analysisId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
    notification('ui/notifications/tool-result', replayResult(stale, 'complete'))
  }
}

let queryAttempt = 0
async function restart(preserve = false) {
  const current = ++generation
  queryAttempt = 0
  const previous = frame
  frame = previous.cloneNode(false) as HTMLIFrameElement
  frame.removeAttribute('src')
  frame.removeAttribute('srcdoc')
  previous.replaceWith(frame)
  status.textContent = 'Connecting'
  if (limited.checked) mode = 'inline'
  displayMode.value = mode
  displayMode.disabled = limited.checked
  if (!preserve) data = recording ?? fixture(scenario.value as FactorScenario)
  query = fixtureResearch(data)
  if (buildMode.value === 'hmr') {
    frame.removeAttribute('srcdoc')
    frame.sandbox.value = 'allow-scripts allow-same-origin'
    const config = await devConfig
    if (current !== generation) return
    frame.src = config.hmrUrl
  } else {
    frame.removeAttribute('src')
    frame.sandbox.value = 'allow-scripts'
    html = await (await fetch('/app.html')).text()
    if (current !== generation) return
    const policy =
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'"
    frame.srcdoc = html
      .replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="${policy}">`)
      .replace(
        '</head>',
        '<style>html,body,#root{margin-top:0;margin-bottom:0;padding-top:0;padding-bottom:0}</style></head>',
      )
  }
  resize()
  const search = new URLSearchParams({
    scenario: scenario.value,
    recovery: recovery.value,
    width: width.value,
    mode,
    build: buildMode.value,
    height: heightConstraint.value,
  })
  history.replaceState(null, '', `?${search}`)
}

function isAllowedFactorLink(urlText: unknown): urlText is string {
  if (typeof urlText !== 'string') return false
  try {
    const parsed = new URL(urlText)
    return (
      (parsed.origin === allowedWebOrigin || parsed.origin === 'https://www.tqx.ai') &&
      /^\/qube\/factors\/[a-f\d]{24}$/i.test(parsed.pathname)
    )
  } catch {
    return false
  }
}

window.addEventListener('message', (event) => {
  if (event.source !== frame.contentWindow || event.data?.jsonrpc !== '2.0') return
  const message = event.data as {
    id?: string | number
    method?: string
    params?: Record<string, unknown>
  }
  const current = generation,
    args = message.params ?? {}
  if (message.id === 'teardown') {
    status.textContent = 'Disconnected'
    log('App acknowledged teardown')
    return
  }
  if (!message.method) return
  const started = performance.now()
  log(
    `app → ${message.method}${message.id === undefined ? '' : ` #${message.id}`} · ${new TextEncoder().encode(JSON.stringify(event.data)).length} bytes`,
  )
  const respond = (result: unknown) => {
    if (current === generation) send({ id: message.id, result })
  }
  if (message.method === 'ui/initialize') {
    const initialized = {
      protocolVersion: '2026-01-26',
      hostInfo: { name: 'TQX local simulator', version: '1.0.0' },
      hostCapabilities: limited.checked
        ? { openLinks: {} }
        : { serverTools: {}, message: { text: {} }, updateModelContext: {}, openLinks: {} },
      hostContext: context(),
    }
    if (recoveryMode() === 'slow-initialize') setTimeout(() => respond(initialized), 1500)
    else respond(initialized)
  } else if (message.method === 'ui/notifications/initialized') {
    status.textContent = 'Connected'
    deliver()
  } else if (message.method === 'ui/notifications/size-changed') {
    if (mode !== 'fullscreen' && typeof args.height === 'number') {
      inlineHeight = Math.max(0, args.height)
      resize()
    }
  } else if (message.method === 'tools/call') {
    if (find<HTMLInputElement>('stall').checked) {
      log('Response dropped for timeout simulation')
      return
    }
    const readQuery = query
    const request = args.arguments as {
      action: Parameters<FactorResearchCall>[0]
      input: Record<string, unknown>
    }
    if (request?.action === 'factor.analysis.get') queryAttempt++
    const injectedCode = recoveryError(recoveryMode(), queryAttempt)
    setTimeout(
      async () => {
        if (current !== generation) return
        try {
          if (reject.checked || args.name !== 'tqx_research_call')
            throw new Error('Injected query error')
          if (injectedCode) {
            respond({
              isError: true,
              structuredContent: { error: { code: injectedCode } },
              content: [{ type: 'text', text: 'Simulated recovery failure' }],
            })
            log(`host → ${injectedCode} #${message.id}`)
            return
          }
          const result = await readQuery(request.action, request.input)
          respond(result)
          log(
            `host → result #${message.id} · ${Math.round(performance.now() - started)} ms · ${new TextEncoder().encode(JSON.stringify(result)).length} bytes`,
          )
        } catch {
          respond({
            isError: true,
            content: [{ type: 'text', text: 'Local fixture query rejected' }],
          })
          log(`host → query error #${message.id}`)
        }
      },
      Math.max(0, Math.min(5000, Number(latency.value) || 0)),
    )
  } else if (message.method === 'ui/open-link') {
    if (!isAllowedFactorLink(args.url)) {
      respond({ isError: true })
      return
    }
    window.open(args.url, '_blank', 'noopener,noreferrer')
    respond({})
    log('Factor link opened in a new tab')
  } else if (message.method === 'ui/request-display-mode') {
    if (!limited.checked) mode = args.mode === 'fullscreen' ? 'fullscreen' : 'inline'
    displayMode.value = mode
    resize()
    respond({ mode })
    notification('ui/notifications/host-context-changed', context())
  } else if (message.method === 'ui/update-model-context' || message.method === 'ui/message') {
    respond({})
    log('Conversation context accepted locally; no external message sent')
  } else if (message.id !== undefined)
    send({ id: message.id, error: { code: -32601, message: 'Unsupported local method' } })
})

let runSequence = 0
scenario.addEventListener('change', () => {
  recording = undefined
  if (reuseView.checked && status.textContent === 'Connected') {
    queryAttempt = 0
    data = fixture(scenario.value as FactorScenario)
    data.analysisId = data.summary.analysisId = (++runSequence).toString(16).padStart(24, '0')
    query = fixtureResearch(data)
    deliver()
  } else void restart()
})
heightConstraint.addEventListener('change', () => {
  resize()
  notification('ui/notifications/host-context-changed', context())
})
displayMode.addEventListener('change', () => {
  mode = displayMode.value === 'fullscreen' && !limited.checked ? 'fullscreen' : 'inline'
  displayMode.value = mode
  resize()
  notification('ui/notifications/host-context-changed', context())
})
width.addEventListener('change', () => {
  resize()
  notification('ui/notifications/host-context-changed', context())
})
for (const element of [delivery, limited, buildMode])
  element.addEventListener('change', () => void restart())
recovery.addEventListener('change', () => {
  applyRecovery()
  void restart()
})
find('remount').addEventListener('click', () => {
  log(
    `Conversation switched / host restarted: replacing iframe, preserving analysis ${data.analysisId}`,
  )
  void restart(true)
})
find('restore-access').addEventListener('click', () => {
  recovery.value = 'summary'
  applyRecovery()
  const search = new URLSearchParams(location.search)
  search.set('recovery', recovery.value)
  history.replaceState(null, '', `?${search}`)
  log('Connection restored locally. Click Retry in the card; no remount required.')
})
find('restart').addEventListener('click', () => void restart())
find('teardown').addEventListener('click', () =>
  send({ id: 'teardown', method: 'ui/resource-teardown', params: {} }),
)
find<HTMLInputElement>('recording').addEventListener('change', async (event) => {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  try {
    if (file.size > 524_288) throw new Error('Recording exceeds 512 KiB')
    recording = v.parse(factorReportSchema, JSON.parse(await file.text()))
    await restart()
    log('Loaded sanitized overview locally')
  } catch {
    status.textContent = 'Invalid recording'
    log('Recording rejected by report schema or size limit')
  }
})

const changes = new EventSource('/events')
changes.addEventListener('message', (event) => {
  if (event.data === 'reload') location.reload()
  else if (buildMode.value === 'production') void restart()
})
void restart()
