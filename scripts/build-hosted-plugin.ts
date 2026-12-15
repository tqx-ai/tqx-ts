import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { loadMcpPluginConfig } from '../packages/mcp-server/src/config'
import { buildPluginArchives, type PluginTarget } from '../packages/mcp-server/src/plugin-archives'
import { parseWebBaseUrl } from '../packages/mcp-server/src/utils/config'
import { buildDirectoryPlugin } from './build-openai-plugin'

const VALID_TARGETS: readonly PluginTarget[] = ['antigravity', 'claude', 'chatgpt']

export interface BuiltPluginFile {
  readonly filename: string
  readonly path: string
  readonly bytes: number
}

export interface BuildHostedPluginOptions {
  readonly outDir?: string
  readonly resourceUrl?: string
  readonly pluginName?: string
  readonly displayName?: string
  readonly webBaseUrl?: string
}

export function isPluginTarget(value: string): value is PluginTarget {
  return (VALID_TARGETS as readonly string[]).includes(value)
}

export async function writeHostedPluginArtifacts(
  target: PluginTarget,
  options: BuildHostedPluginOptions = {},
): Promise<BuiltPluginFile[]> {
  const outDir = resolve(options.outDir ?? 'dist')
  const resourceUrl = options.resourceUrl ?? 'https://www.tqx.ai/mcp'
  const archives = await buildPluginArchives({
    resourceUrl,
    pluginName: options.pluginName,
    displayName: options.displayName,
    webBaseUrl: options.webBaseUrl,
  })
  const primary = archives[target]

  mkdirSync(outDir, { recursive: true })
  const outputs: BuiltPluginFile[] = []

  const writeArtifact = (filename: string, bytes: Uint8Array) => {
    const path = resolve(outDir, filename)
    writeFileSync(path, bytes)
    outputs.push({ filename, path, bytes: bytes.byteLength })
  }

  writeArtifact(primary.filename, primary.bytes)

  if (target === 'chatgpt') {
    const directory = await buildDirectoryPlugin()
    writeArtifact(directory.filename, directory.bytes)
  }

  return outputs
}

function parseCliArgs(argv: readonly string[]): { target: PluginTarget; outDir: string } {
  let targetArg: string | undefined
  let outDir = 'dist'
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!
    if (arg === '--out-dir') {
      const value = argv[index + 1]
      if (!value) throw new Error('Missing value for --out-dir')
      outDir = value
      index += 1
    } else if (arg.startsWith('--out-dir=')) {
      const value = arg.slice('--out-dir='.length)
      if (!value) throw new Error('Missing value for --out-dir')
      outDir = value
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`)
    } else if (targetArg === undefined) {
      targetArg = arg
    } else {
      throw new Error(`Unexpected extra argument: ${arg}`)
    }
  }
  if (!targetArg || !isPluginTarget(targetArg)) {
    throw new Error(`Expected plugin target (${VALID_TARGETS.join(' | ')})`)
  }
  return { target: targetArg, outDir }
}

if (import.meta.main) {
  const { target, outDir } = parseCliArgs(process.argv.slice(2))
  const resourceUrl = process.env.TQX_MCP_RESOURCE_URL?.trim() || 'https://www.tqx.ai/mcp'
  const pluginConfig = loadMcpPluginConfig(process.env)
  const webBaseUrl = parseWebBaseUrl(
    process.env.TQX_WEB_BASE_URL,
    process.env.NODE_ENV === 'production',
  )
  const files = await writeHostedPluginArtifacts(target, {
    outDir,
    resourceUrl,
    ...pluginConfig,
    webBaseUrl,
  })
  for (const file of files) {
    process.stdout.write(`Created ${file.filename} (${file.bytes} bytes)\n`)
  }
}
