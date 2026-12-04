import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'tqx-hosted-plugins-'))

try {
  for (const [target, command] of [
    ['antigravity', 'agy'],
    ['claude', 'claude'],
  ] as const) {
    const archive = archives[target]
    const directory = join(temporaryDirectory, target)
    for (const [path, bytes] of Object.entries(unzipSync(archive.bytes))) {
      const file = join(directory, path)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, bytes)
    }

    process.stdout.write(`Validating ${target} plugin (${archive.filename}) with ${command}\n`)
    const { error, status, signal } = spawnSync(
      command,
      ['plugin', 'validate', '--strict', directory],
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
  }
} finally {
  rmSync(temporaryDirectory, { recursive: true, force: true })
}
