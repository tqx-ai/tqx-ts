import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { unzipSync, strToU8 } from 'fflate'

import { version } from '../package.json'
import { buildPluginArchives } from '../packages/mcp-server/src/plugin-archives'
import manifest from '../plugins/agent-plugin/plugin.json'
import config from '../plugins/agent-plugin/mcp.json'
import { readTree, type PluginFiles } from './lib/plugin-distribution'

export async function grokFiles(): Promise<PluginFiles> {
  const resource = new URL(config.mcpServers.tqx.url)
  resource.search = ''
  // Reuse the native HTTP transport and skill filtering of the hosted Claude archive.
  const { claude } = await buildPluginArchives({ resourceUrl: resource.href })
  if (
    claude.version !== version ||
    config.mcpServers.tqx.headers['X-TQX-Skill-Bundle-Version'] !== version
  ) {
    throw new Error('Synchronize Agent Plugin versions before building Grok')
  }
  const files = unzipSync(claude.bytes)
  delete files['.claude-plugin/plugin.json']
  delete files['README.md']
  for (const path of Object.keys(files)) {
    if (path.includes('/tests/')) delete files[path]
  }
  const { author, homepage, repository, license } = manifest
  const grok = {
    name: 'tqx',
    version,
    description:
      'Research HK and US equities, backtest strategies, inspect portfolios and manage authorized orders with TQX.',
    author,
    homepage,
    repository,
    license,
    keywords: ['tqx', 'tqx research', 'tqx trading', 'tqx market data'],
    mcpServers: './.mcp.json',
  }
  const grokJson = JSON.stringify(grok, null, 2).replace(
    `  "keywords": [
    "tqx",
    "tqx research",
    "tqx trading",
    "tqx market data"
  ],`,
    `  "keywords": ["tqx", "tqx research", "tqx trading", "tqx market data"],`,
  )
  files['.grok-plugin/plugin.json'] = strToU8(grokJson + '\n')
  return files
}

export function syncGrokPlugin(directory: string, files: PluginFiles, check: boolean) {
  const actual: PluginFiles = {}
  readTree(directory, '', actual)
  if (!actual['README.md']?.length) throw new Error('Missing Grok README.md')
  delete actual['README.md']
  const stale = Object.keys(actual).filter((path) => !Object.hasOwn(files, path))
  const changed = Object.keys(files).filter(
    (path) => !actual[path] || !Buffer.from(files[path]!).equals(actual[path]!),
  )
  if (check && (stale.length || changed.length)) {
    throw new Error(
      `Grok plugin differs at ${[...stale, ...changed].join(', ')}. Run bun run plugin:grok:build`,
    )
  }
  for (const path of stale) {
    if (!path.startsWith('skills/')) throw new Error(`Unexpected Grok file: ${path}`)
    rmSync(resolve(directory, path))
  }
  for (const path of changed) {
    const destination = resolve(directory, path)
    mkdirSync(dirname(destination), { recursive: true })
    writeFileSync(destination, files[path]!)
  }
}

if (import.meta.main) {
  const check = process.argv.includes('--check')
  syncGrokPlugin(resolve(import.meta.dirname, '../plugins/grok-plugin'), await grokFiles(), check)
  console.log(`ok - Grok Build plugin ${version} ${check ? 'verified' : 'synchronized'}`)
}
