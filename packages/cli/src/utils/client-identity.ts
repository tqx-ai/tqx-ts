import { networkInterfaces } from 'node:os'

const MAC_PATTERN = /^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/

type EnvironmentMarker = readonly [name: string, value?: string]

type ClientSourceRule = {
  source: string
  markers: readonly EnvironmentMarker[]
}

// Match in order when a process inherits markers from more than one host.
const CLIENT_SOURCE_RULES: readonly ClientSourceRule[] = [
  { source: 'openclaw', markers: [['OPENCLAW_SHELL', 'exec']] },
  {
    source: 'cursor-cli',
    markers: [
      ['CURSOR_AGENT', '1'],
      ['CURSOR_AGENT', 'true'],
      ['CURSOR_EXTENSION_HOST_ROLE', 'agent-exec'],
    ],
  },
  {
    source: 'codex',
    markers: [['CODEX_CI', '1'], ['CODEX_THREAD_ID'], ['CODEX_SESSION_ID'], ['CODEX_SANDBOX']],
  },
  {
    source: 'claude',
    markers: [
      ['CLAUDE_CODE_CHILD_SESSION', '1'],
      ['CLAUDECODE', '1'],
      ['CLAUDE_CODE', '1'],
    ],
  },
  { source: 'github-copilot', markers: [['COPILOT_CLI', '1']] },
  { source: 'qwen-code', markers: [['QWEN_CODE', '1'], ['QWEN_CODE_SESSION_ID']] },
  {
    source: 'gemini',
    markers: [
      ['GEMINI_CLI', '1'],
      ['GEMINI_CLI_IN_SHELL', '1'],
    ],
  },
  { source: 'kilo-code', markers: [['KILO_PID']] },
  { source: 'cline', markers: [['CLINE_ACTIVE', 'true']] },
  { source: 'roo-code', markers: [['ROO_ACTIVE', 'true']] },
  { source: 'pi', markers: [['PI_SESSION_ID']] },
  {
    source: 'goose',
    markers: [
      ['GOOSE_TERMINAL', '1'],
      ['AGENT', 'goose'],
    ],
  },
  {
    source: 'hermes',
    markers: [['HERMES_AGENT', 'true'], ['HERMES_SESSION_ID'], ['HERMES_SESSION_KEY']],
  },
  {
    source: 'opencode',
    markers: [['OPENCODE', '1'], ['OPENCODE_SESSION_ID'], ['OPENCODE_CLIENT']],
  },
  { source: 'cursor', markers: [['CURSOR_TRACE_ID']] },
  { source: 'openclaw', markers: [['OPENCLAW_CLI', '1']] },
  {
    source: 'antigravity',
    markers: [
      ['ANTIGRAVITY_AGENT', '1'],
      ['ANTIGRAVITY_AGENT', 'true'],
    ],
  },
  {
    source: 'augment-cli',
    markers: [
      ['AUGMENT_AGENT', '1'],
      ['AUGMENT_AGENT', 'true'],
    ],
  },
  { source: 'codebuddy', markers: [['CODEBUDDY_SESSION_ID'], ['CODEBUDDY_EH_ROLE']] },
  { source: 'workbuddy', markers: [['WORKBUDDY_APP_NAME'], ['WORKBUDDY_PRODUCT_NAME']] },
  {
    source: 'trae',
    markers: [['TRAE_SANDBOX_CLI_PATH'], ['TRAE_STATIC_CLIENT_TYPE'], ['TRAE_CONFIG_CHANNEL']],
  },
  { source: 'qclaw', markers: [['QCLAW_DEVICE_ID'], ['QCLAW_USER_DATA_DIR']] },
  { source: 'kimi', markers: [['KIMI_SKILLS_ROOT']] },
  { source: 'doubao', markers: [['DOUBAO_OFFICE_APP_ID']] },
  { source: 'qwen-code', markers: [['AI_AGENT', 'qwen-code']] },
  {
    source: 'qwenwork',
    markers: [
      ['AI_AGENT', 'qwenwork'],
      ['AI_AGENT', 'qwenworkcn'],
    ],
  },
]

/** Detect the agent running the CLI without sending environment variable values. */
export function getClientSource(environment: NodeJS.ProcessEnv): string | undefined {
  const rule = CLIENT_SOURCE_RULES.find(({ markers }) =>
    markers.some(([name, expected]) => {
      const value = environment[name]?.trim()
      return expected === undefined ? Boolean(value) : value === expected
    }),
  )
  if (rule?.source === 'claude' && environment.CLAUDE_CODE_IS_COWORK === '1') return 'claude-cowork'
  return rule?.source
}

/** Returns one deterministic, non-loopback MAC from the CLI runtime. */
export function getLocalMacAddress(): string | undefined {
  try {
    const addresses = Object.values(networkInterfaces())
      .flatMap((entries) => entries ?? [])
      .filter((entry) => !entry.internal)
      .map((entry) => entry.mac.trim().toLowerCase().replaceAll('-', ':'))
      .filter((mac) => MAC_PATTERN.test(mac) && mac !== '00:00:00:00:00:00')

    return [...new Set(addresses)].toSorted()[0]
  } catch {
    return undefined
  }
}
