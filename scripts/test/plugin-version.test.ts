import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '../..')
const readRepositoryJson = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'))

it('resolves the Grok Build marketplace entry to the shared Agent Plugin', () => {
  const source = 'plugins/agent-plugin'
  const manifest = readRepositoryJson(`${source}/plugin.json`)
  const marketplace = readRepositoryJson('.cursor-plugin/marketplace.json')
  expect(marketplace.plugins).toEqual([
    { name: manifest.name, source, description: manifest.description },
  ])
  expect(manifest.license).toBe('MIT')
  expect(existsSync(join(root, source, '.cursor-plugin'))).toBe(false)
  expect(readFileSync(join(root, source, 'LICENSE'), 'utf8')).toMatch(/^MIT License/)
})

it('keeps the repository Claude marketplace in sync with the portable plugin', () => {
  const source = 'plugins/agent-plugin'
  const workspace = readRepositoryJson('package.json')
  const manifest = readRepositoryJson(`${source}/plugin.json`)
  const { mcpServers } = readRepositoryJson(`${source}/mcp.json`)
  const marketplace = readRepositoryJson('.claude-plugin/marketplace.json')

  expect(marketplace.name).toBe('tqx-plugins')
  expect(marketplace.owner).toEqual(manifest.author)
  expect(marketplace.plugins).toHaveLength(1)
  expect(marketplace.plugins[0]).toMatchObject({
    name: manifest.name,
    displayName: manifest.extensions['com.openai'].interface.displayName,
    source: `./${source}`,
    version: workspace.version,
    description: manifest.description,
    author: manifest.author,
    homepage: manifest.homepage,
    repository: manifest.repository,
    license: manifest.license,
    strict: false,
  })
  expect(manifest.version).toBe(workspace.version)
  expect(mcpServers.tqx.headers['X-TQX-Skill-Bundle-Version']).toBe(workspace.version)
  expect(marketplace.plugins[0].mcpServers).toEqual(
    Object.fromEntries(
      Object.entries(mcpServers).map(([name, server]) => [
        name,
        { ...(server as Record<string, unknown>), type: 'http' },
      ]),
    ),
  )

  for (const skill of ['tqx-setup', 'tqx-trading', 'tqx-data', 'tqx-research']) {
    expect(existsSync(join(root, source, 'skills', skill, 'SKILL.md'))).toBe(true)
  }
  for (const path of ['.claude-plugin/plugin.json', '.mcp.json']) {
    expect(existsSync(join(root, source, path))).toBe(false)
  }
})

it('synchronizes bundle headers and marketplace MCP configuration on version bumps', () => {
  const temporaryDirectory = mkdtempSync(join(tmpdir(), 'tqx-plugin-version-'))
  try {
    mkdirSync(join(temporaryDirectory, 'scripts'))
    cpSync(
      resolve(root, 'scripts/sync-plugin-version.ts'),
      join(temporaryDirectory, 'scripts/sync-plugin-version.ts'),
    )
    cpSync(
      resolve(root, 'plugins/agent-plugin'),
      join(temporaryDirectory, 'plugins/agent-plugin'),
      { recursive: true },
    )
    cpSync(resolve(root, 'plugins/dsh-plugin'), join(temporaryDirectory, 'plugins/dsh-plugin'), {
      recursive: true,
    })
    cpSync(resolve(root, '.claude-plugin'), join(temporaryDirectory, '.claude-plugin'), {
      recursive: true,
    })
    writeFileSync(
      join(temporaryDirectory, 'package.json'),
      JSON.stringify({ version: '1.2.3-beta.1' }),
    )

    execFileSync('bun', ['scripts/sync-plugin-version.ts'], {
      cwd: temporaryDirectory,
      stdio: 'pipe',
    })

    const read = (path: string) => JSON.parse(readFileSync(join(temporaryDirectory, path), 'utf8'))
    const manifest = read('plugins/agent-plugin/plugin.json')
    const server = read('plugins/agent-plugin/mcp.json').mcpServers.tqx
    const marketplace = read('.claude-plugin/marketplace.json').plugins[0]
    expect(manifest.version).toBe('1.2.3-beta.1')
    expect(server).toMatchObject({
      type: 'streamable-http',
      url: 'https://www.tqx.ai/mcp?tqx_distribution=agent-plugin',
      headers: {
        'X-TQX-Distribution': 'agent-plugin',
        'X-TQX-Skill-Bundle-Version': '1.2.3-beta.1',
      },
    })
    expect(marketplace.version).toBe(manifest.version)
    expect(marketplace.mcpServers.tqx).toEqual({ ...server, type: 'http' })
    expect(read('plugins/dsh-plugin/package.json').version).toBe('1.2.3-beta.1')
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true })
  }
})
