import { defineCommand, runMain } from 'citty'

import { DEFAULT_ACCOUNT_ID, createCredentialStore, type CredentialStore } from './credentials'
import { Output, type OutputMode, type WritableOutput } from './output'
import { createResearchCommand } from './research/command'
import { createCommandRuntime, type CommandRuntimeDependencies } from './runtime/command-runtime'
import { createTradingCommand } from './trading/command'
import { createBugCommand } from './bug-report/command'
import { checkForUpdates, runUpdate, shouldAutoCheck, type UpdateDependencies } from './update'
import { CliUsageError } from './utils/errors'
import { getRuntimeEnvironment, getRuntimeProcess } from './utils/runtime'

export interface CliDependencies {
  environment?: NodeJS.ProcessEnv
  credentialStore?: CredentialStore
  fetch?: typeof globalThis.fetch
  stdout?: WritableOutput
  stderr?: WritableOutput
  update?: UpdateDependencies
  autoUpdateCheck?: boolean
}

interface ResolvedDependencies extends CommandRuntimeDependencies {}

const LOGIN_WELCOME_MESSAGE =
  '🔥🔥 Welcome to GATC 2026 | Global Intelligent Agent Trading Challenge'

export async function runCli(
  rawArguments = getRuntimeProcess().argv.slice(2),
  dependencies: CliDependencies = {},
): Promise<void> {
  const normalizedArguments = normalizeGlobalArguments(rawArguments)
  const { arguments: commandArguments, mode } = extractGlobalOptions(normalizedArguments)
  const output = new Output(mode, dependencies.stdout, dependencies.stderr)
  const resolved: ResolvedDependencies = {
    environment: dependencies.environment ?? getRuntimeEnvironment(),
    credentialStore:
      dependencies.credentialStore ??
      createCredentialStore(undefined, (message) => output.warning(message)),
    fetch: dependencies.fetch,
    stdout: dependencies.stdout ?? getRuntimeProcess().stdout,
    stderr: dependencies.stderr ?? getRuntimeProcess().stderr,
    output,
  }

  const updateDependencies: UpdateDependencies = {
    environment: resolved.environment,
    fetch: dependencies.update?.fetch ?? dependencies.fetch,
    ...dependencies.update,
  }
  const isExplicitUpdate = commandArguments[0] === 'self-update'
  const autoCheckEnabled =
    (dependencies.autoUpdateCheck ?? dependencies.fetch === undefined) &&
    !['0', 'false', 'no'].includes(
      resolved.environment.TQX_UPDATE_CHECK?.trim().toLowerCase() ?? '',
    ) &&
    mode !== 'json' &&
    !resolved.environment.CI
  if (autoCheckEnabled && !isExplicitUpdate && shouldAutoCheck(commandArguments)) {
    void checkForUpdates({ ...updateDependencies, timeoutMs: 5_000 })
      .then((result) => {
        if (result.update_available) {
          resolved.output.warning(
            `A new CLI version is available: ${result.current_version} -> ${result.latest_version}. Run tqx self-update.`,
          )
        }
      })
      .catch(() => undefined)
  }

  await runMain(createMainCommand(resolved, updateDependencies), { rawArgs: commandArguments })
}

export function extractGlobalOptions(rawArguments: string[]): {
  arguments: string[]
  mode: OutputMode
} {
  let json = false
  let plain = false
  const args: string[] = []
  for (let index = 0; index < rawArguments.length; index += 1) {
    const argument = rawArguments[index]!
    if (argument === '--json') json = true
    else if (argument === '--plain') plain = true
    else if (argument === '-H') args.push('--help')
    else if (argument === '-V') args.push('--version')
    else args.push(argument)
  }
  if (json && plain) throw new CliUsageError('--json and --plain cannot be used together')
  const result: { arguments: string[]; mode: OutputMode } = {
    arguments: args,
    mode: json ? 'json' : plain ? 'plain' : 'color',
  }
  return result
}

function createMainCommand(
  dependencies: ResolvedDependencies,
  updateDependencies: UpdateDependencies,
) {
  const runtime = createCommandRuntime(dependencies)
  const apiKeyUrl = __TQX_BUILD_API_KEY_URL__.trim()
  const loginDescription = apiKeyUrl
    ? `Verify and store an API key. Get one at ${apiKeyUrl}`
    : 'Verify and store an API key'
  return defineCommand({
    meta: {
      name: 'tqx',
      version: __TQX_BUILD_CLI_VERSION__,
      description: 'TQX trading and research command-line client',
    },
    args: {
      json: { type: 'boolean', description: 'Output JSON' },
      plain: { type: 'boolean', description: 'Disable color output' },
    },
    subCommands: {
      login: defineCommand({
        meta: { name: 'login', description: loginDescription },
        args: { 'api-key': { type: 'string', description: 'TQX API key (required)' } },
        run: ({ args }) =>
          runtime.run(async () => {
            const apiKey = args['api-key']
            if (!apiKey) {
              const guidance = apiKeyUrl ? ` Get one at ${apiKeyUrl}` : ''
              throw new CliUsageError(`--api-key is required.${guidance}`)
            }
            await runtime.createClient(apiKey).user.verify()
            await dependencies.credentialStore.set(DEFAULT_ACCOUNT_ID, apiKey)
            return { logged_in: true }
          }, LOGIN_WELCOME_MESSAGE),
      }),
      logout: defineCommand({
        meta: { name: 'logout', description: 'Remove the stored API key' },
        run: () =>
          runtime.run(async () => {
            const removed = await dependencies.credentialStore.delete(DEFAULT_ACCOUNT_ID)
            const environmentOverride = Boolean(dependencies.environment.TQX_API_KEY?.trim())
            if (environmentOverride)
              dependencies.output.warning(
                'TQX_API_KEY is still set and will continue to authenticate',
              )
            return { logged_out: true, removed, environment_override: environmentOverride }
          }),
      }),
      status: defineCommand({
        meta: { name: 'status', description: 'Check API and authentication status' },
        run: () =>
          runtime.run(async () => {
            const health = await runtime.createClient().user.getStatus()
            const status = {
              status: health.status,
              service: health.service,
              backend_version: health.version,
            }
            const apiKey = await runtime.getApiKey()
            if (!apiKey) return { ...status, authenticated: false }
            const verification = await runtime
              .createClient(apiKey)
              .user.verify({ activateAgent: false })
            return {
              ...status,
              authenticated: verification.valid,
              message: verification.message,
              ...(verification.trading_access && { trading_access: verification.trading_access }),
            }
          }),
      }),
      'self-update': defineCommand({
        meta: { name: 'self-update', description: 'Check for and install a newer CLI version' },
        args: {
          check: { type: 'boolean', description: 'Only check for an update' },
          version: { type: 'string', description: 'Install a specific release version' },
        },
        run: ({ args }) =>
          runtime.run(async () => {
            if (args.version === '')
              throw new CliUsageError(
                'Use --version=<version> to install a specific release. Use tqx --version or tqx -V to display the CLI version.',
              )
            const check = await checkForUpdates({
              ...updateDependencies,
              force: true,
              version: args.version,
            })
            if (args.check) {
              return {
                updated: false,
                current_version: check.current_version,
                latest_version: check.latest_version,
                method: null,
                install_path: null,
                update_available: check.update_available,
              }
            }
            return runUpdate(check, updateDependencies)
          }),
      }),
      whoami: defineCommand({
        meta: {
          name: 'whoami',
          description: 'Show the current TQX profile (requires profile:read)',
        },
        run: () => runtime.user((client) => client.getUserInfo()),
      }),
      balance: defineCommand({
        meta: { name: 'balance', description: 'Show the TQX wallet balance' },
        run: () => runtime.user((client) => client.user.getBalance()),
      }),
      research: createResearchCommand(runtime),
      trading: createTradingCommand(runtime),
      bug: createBugCommand(runtime),
    },
  })
}

function normalizeGlobalArguments(rawArguments: string[]): string[] {
  const args: string[] = []
  for (let index = 0; index < rawArguments.length; index += 1) {
    const argument = rawArguments[index]!
    if (argument === '-H') {
      args.push('--help')
      continue
    }
    if (argument === '-V' || argument === '-v') {
      args.push('--version')
      continue
    }
    if (argument === '--formula' && index + 1 < rawArguments.length) {
      const next = rawArguments[index + 1]
      if (next?.startsWith('-') && !next.startsWith('--')) {
        args.push(`--formula=${next}`)
        index += 1
        continue
      }
    }
    if (argument === '--download') {
      const next = rawArguments[index + 1]
      if (!next || next.startsWith('-')) {
        args.push('--download=')
        continue
      }
    }
    args.push(argument)
  }
  return args
}
