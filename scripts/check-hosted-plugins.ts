import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { unzipSync } from 'fflate'

import { loadMcpPluginConfig } from '../packages/mcp-server/src/config'
import { buildPluginArchives } from '../packages/mcp-server/src/plugin-archives'
import { parseWebBaseUrl } from '../packages/mcp-server/src/utils/config'

const resourceUrl = process.env.TQX_MCP_RESOURCE_URL?.trim() || 'https://www.tqx.ai/mcp'
const pluginConfig = loadMcpPluginConfig(process.env)
const webBaseUrl = parseWebBaseUrl(
  process.env.TQX_WEB_BASE_URL,
  process.env.NODE_ENV === 'production',
)
const archives = await buildPluginArchives({ resourceUrl, ...pluginConfig, webBaseUrl })
// Grok discovers the bundled MCP server in the Claude archive's .mcp.json.
const VALIDATORS = [
  { target: 'antigravity', archive: 'antigravity', command: 'agy', flags: ['--strict'] },
  { target: 'claude', archive: 'claude', command: 'claude', flags: ['--strict'] },
  { target: 'grok', archive: 'claude', command: 'grok', flags: [] },
] as const

const requestedTargets = new Set(process.argv.slice(2))
for (const target of requestedTargets) {
  if (!VALIDATORS.some((validator) => validator.target === target)) {
    throw new Error(`Unknown validator target: ${target}. Expected antigravity, claude or grok.`)
  }
}
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'tqx-hosted-plugins-'))
try {
  for (const { target, archive: archiveTarget, command, flags } of VALIDATORS) {
    if (
      requestedTargets.size &&
      !requestedTargets.has(target) &&
      !requestedTargets.has(archiveTarget)
    )
      continue
    const archive = archives[archiveTarget]
    const directory = join(temporaryDirectory, target)
    for (const [path, bytes] of Object.entries(unzipSync(archive.bytes))) {
      const file = join(directory, path)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, bytes)
    }

    process.stdout.write(
      `Validating ${archiveTarget} plugin (${archive.filename}) with ${command}\n`,
    )
    const { error, status, signal } = spawnSync(
      command,
      ['plugin', 'validate', ...flags, directory],
      {
        stdio: 'inherit',
      },
    )
    if (error)
      throw new Error(
        `Could not run ${command} plugin validate. Check that ${command} is on PATH.`,
        { cause: error },
      )
    if (status !== 0)
      throw new Error(`${command} plugin validate failed (${signal ?? `exit ${status}`})`)

    if (target === 'antigravity') {
      verifyAntigravityInstall(directory, join(temporaryDirectory, 'antigravity-home'))
    }
  }
} finally {
  rmSync(temporaryDirectory, { recursive: true, force: true })
}

interface InstalledAntigravityPlugin {
  readonly name: string
  readonly enabled: boolean
  readonly version: string
  readonly skills: readonly string[]
  readonly mcpServers: readonly string[]
}

function verifyAntigravityInstall(pluginDirectory: string, isolatedHome: string): void {
  mkdirSync(isolatedHome, { recursive: true })
  const env = {
    ...process.env,
    HOME: isolatedHome,
    USERPROFILE: isolatedHome,
    XDG_CONFIG_HOME: join(isolatedHome, '.config'),
  }

  process.stdout.write(`Installing antigravity plugin in isolated HOME with agy\n`)
  const install = spawnSync('agy', ['plugin', 'install', pluginDirectory], {
    env,
    stdio: 'inherit',
  })
  if (install.error) {
    throw new Error('Could not run agy plugin install. Check that agy is on PATH.', {
      cause: install.error,
    })
  }
  if (install.status !== 0) {
    throw new Error(`agy plugin install failed (${install.signal ?? `exit ${install.status}`})`)
  }

  const list = spawnSync('agy', ['plugin', 'list', '--json'], {
    env,
    encoding: 'utf8',
  })
  if (list.error) {
    throw new Error('Could not run agy plugin list --json. Check that agy is on PATH.', {
      cause: list.error,
    })
  }
  if (list.status !== 0) {
    throw new Error(
      `agy plugin list --json failed (${list.signal ?? `exit ${list.status}`})\n${list.stderr}`,
    )
  }

  const manifest = JSON.parse(readFileSync(join(pluginDirectory, 'plugin.json'), 'utf8')) as {
    name: string
    version: string
  }
  const mcpConfig = JSON.parse(readFileSync(join(pluginDirectory, 'mcp_config.json'), 'utf8')) as {
    mcpServers: Record<string, unknown>
  }
  const expectedSkills = readdirSync(join(pluginDirectory, 'skills'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted()
  const expectedMcpServers = Object.keys(mcpConfig.mcpServers).toSorted()

  const plugins = JSON.parse(list.stdout) as InstalledAntigravityPlugin[]
  const installed = plugins.find((plugin) => plugin.name === manifest.name)
  if (!installed) {
    throw new Error(`agy plugin list --json did not include installed plugin ${manifest.name}`)
  }
  if (!installed.enabled) {
    throw new Error(`Installed antigravity plugin ${manifest.name} is unexpectedly disabled`)
  }
  if (installed.version !== manifest.version) {
    throw new Error(
      `Installed antigravity plugin version ${installed.version} did not match ${manifest.version}`,
    )
  }
  if (installed.skills.toSorted().join(',') !== expectedSkills.join(',')) {
    throw new Error(
      `Installed antigravity skills [${installed.skills.join(', ')}] did not match [${expectedSkills.join(', ')}]`,
    )
  }
  if (installed.mcpServers.toSorted().join(',') !== expectedMcpServers.join(',')) {
    throw new Error(
      `Installed antigravity MCP servers [${installed.mcpServers.join(', ')}] did not match [${expectedMcpServers.join(', ')}]`,
    )
  }

  process.stdout.write(
    `ok - Installed ${installed.name}@${installed.version} with agy (${expectedSkills.length} skills, ${expectedMcpServers.length} MCP server)\n`,
  )
}
