import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { unzipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'

import { version } from '../../package.json'
import { writeHostedPluginArtifacts } from '../build-hosted-plugin'

const disposals: Array<() => void> = []

afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose()
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tqx-hosted-build-'))
  disposals.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

describe('writeHostedPluginArtifacts', () => {
  it('writes a single validated-shape Antigravity ZIP with plugin name tqx', async () => {
    const outDir = tempDir()
    const files = await writeHostedPluginArtifacts('antigravity', { outDir })
    expect(files.map((file) => file.filename)).toEqual([`tqx-antigravity-v${version}.zip`])

    const entries = unzipSync(readFileSync(files[0]!.path))
    const manifest = JSON.parse(Buffer.from(entries['plugin.json']!).toString('utf8'))
    expect(manifest).toMatchObject({
      $schema: 'https://antigravity.google/schemas/v1/plugin.json',
      name: 'tqx',
      displayName: 'TQX',
      version,
      license: 'MIT',
      logo: 'assets/logo.png',
    })
  })

  it('writes the Claude plugin ZIP without altering its tqx-agent-plugin identity', async () => {
    const outDir = tempDir()
    const files = await writeHostedPluginArtifacts('claude', { outDir })
    expect(files.map((file) => file.filename)).toEqual([`tqx-claude-v${version}.zip`])

    const entries = unzipSync(readFileSync(files[0]!.path))
    const manifest = JSON.parse(
      Buffer.from(entries['.claude-plugin/plugin.json']!).toString('utf8'),
    )
    expect(manifest.name).toBe('tqx-agent-plugin')
    expect(manifest.version).toBe(version)
  })

  it('writes both the hosted ChatGPT ZIP and the OpenAI Directory submission ZIP', async () => {
    const outDir = tempDir()
    const files = await writeHostedPluginArtifacts('chatgpt', { outDir })
    expect(files.map((file) => file.filename)).toEqual([
      `tqx-chatgpt-v${version}.zip`,
      `tqx-openai-directory-v${version}.zip`,
    ])
  })
})
