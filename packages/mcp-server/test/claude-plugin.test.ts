import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { unzipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'

import { buildClaudePlugin } from '../../../scripts/lib/claude-plugin'
import { createApp } from '../src/app'
import {
  buildClaudePluginArchive,
  CLAUDE_PLUGIN_ROUTE,
  PLUGIN_LICENSE_FILE,
  PLUGIN_SOURCE_DIRECTORY,
  resolveClaudePluginUrl,
} from '../src/claude-plugin'
import { logPath } from '../src/utils/request-logging'
import { createDeterministicZip } from '../src/utils/zip'
import { testConfig } from './helpers/oauth'

const workspaceRoot = resolve(import.meta.dirname, '../../..')
const disposals: Array<() => void> = []

afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose()
})

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  disposals.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

describe('Hosted Claude plugin ZIP', () => {
  it('serves a public, deterministic, version-matched Claude plugin ZIP wired to resourceUrl', async () => {
    const uatConfig = {
      ...testConfig,
      resourceUrl: 'https://tqxtest.uatpandaai.com/mcp',
      allowedHosts: ['tqxtest.uatpandaai.com'],
    }
    const app = createApp({
      config: uatConfig,
      verifier: {
        verifyAccessToken: () => {
          throw new Error('Public plugin download should not require authentication')
        },
      },
    })

    const manifest = JSON.parse(
      readFileSync(resolve(PLUGIN_SOURCE_DIRECTORY, 'plugin.json'), 'utf8'),
    ) as { version: string; name: string }

    const response = await app.request(`https://tqxtest.uatpandaai.com${CLAUDE_PLUGIN_ROUTE}`, {
      headers: { Host: 'tqxtest.uatpandaai.com' },
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('application/zip')
    expect(response.headers.get('Content-Disposition')).toBe(
      `attachment; filename="tqx-claude-v${manifest.version}.zip"`,
    )
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=300')
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(response.headers.has('WWW-Authenticate')).toBe(false)
    expect(response.headers.get('X-Request-ID')).toBeTruthy()

    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(Number(response.headers.get('Content-Length'))).toBe(bytes.byteLength)

    const entries = unzipSync(bytes)
    const pluginJson = JSON.parse(Buffer.from(entries['.claude-plugin/plugin.json']!).toString())
    const mcpJson = JSON.parse(Buffer.from(entries['.mcp.json']!).toString())

    expect(pluginJson).toMatchObject({
      name: manifest.name,
      version: manifest.version,
      displayName: 'TQX',
      icon: './assets/logo.png',
    })
    expect(pluginJson).not.toHaveProperty('$schema')
    expect(pluginJson).not.toHaveProperty('extensions')

    expect(mcpJson).toEqual({
      mcpServers: {
        tqx: {
          type: 'http',
          url: 'https://tqxtest.uatpandaai.com/mcp?tqx_distribution=agent-plugin',
          headers: {
            'X-TQX-Distribution': 'agent-plugin',
            'X-TQX-Skill-Bundle-Version': manifest.version,
          },
        },
      },
    })

    expect(entries).toHaveProperty('README.md')
    expect(entries).toHaveProperty('LICENSE')
    expect(entries).toHaveProperty('assets/logo.png')
    expect(entries).toHaveProperty('skills/tqx-setup/SKILL.md')
    expect(entries).toHaveProperty('skills/tqx-trading/SKILL.md')
    expect(entries).toHaveProperty('skills/tqx-research/SKILL.md')
    expect(entries).toHaveProperty('skills/tqx-data/SKILL.md')
    expect(entries).not.toHaveProperty('plugin.json')
    expect(entries).not.toHaveProperty('mcp.json')
    expect(entries).not.toHaveProperty('AGENTS.md')

    const head = await app.request(`https://tqxtest.uatpandaai.com${CLAUDE_PLUGIN_ROUTE}`, {
      method: 'HEAD',
      headers: { Host: 'tqxtest.uatpandaai.com' },
    })
    expect(head.status).toBe(200)
    expect(head.headers.get('Content-Type')).toBe('application/zip')
    expect(head.headers.get('Content-Length')).toBe(String(bytes.byteLength))
    expect((await head.arrayBuffer()).byteLength).toBe(0)

    const post = await app.request(`https://tqxtest.uatpandaai.com${CLAUDE_PLUGIN_ROUTE}`, {
      method: 'POST',
      headers: { Host: 'tqxtest.uatpandaai.com' },
    })
    expect(post.status).toBe(404)
  })

  it('matches the packaged scripts/lib/claude-plugin.ts file set byte-for-byte for production URL', async () => {
    const outDir = join(tempDir('tqx-claude-parity-'), 'claude-plugin')
    const scriptZipPath = buildClaudePlugin({
      sourceDirectory: PLUGIN_SOURCE_DIRECTORY,
      outputDirectory: outDir,
      licenseFile: PLUGIN_LICENSE_FILE,
    })
    const scriptEntries = unzipSync(readFileSync(scriptZipPath))

    const serverArchive = await buildClaudePluginArchive({
      resourceUrl: 'https://www.tqx.ai/mcp',
    })
    const serverEntries = unzipSync(serverArchive.bytes)

    expect(Object.keys(serverEntries).toSorted()).toEqual(Object.keys(scriptEntries).toSorted())
    for (const [path, expected] of Object.entries(scriptEntries)) {
      expect(Buffer.from(serverEntries[path]!)).toEqual(Buffer.from(expected))
    }

    const second = await buildClaudePluginArchive({ resourceUrl: 'https://www.tqx.ai/mcp' })
    expect(Buffer.from(second.bytes)).toEqual(Buffer.from(serverArchive.bytes))
  })

  it('supports disabling the hosted route with claudePlugin: null and resolves same-origin URLs', async () => {
    const app = createApp({ config: testConfig, claudePlugin: null })
    const response = await app.request(`http://127.0.0.1${CLAUDE_PLUGIN_ROUTE}`, {
      headers: { Host: '127.0.0.1' },
    })
    expect(response.status).toBe(404)

    expect(resolveClaudePluginUrl('https://www.tqx.ai/mcp')).toBe(
      'https://www.tqx.ai/mcp/plugins/claude.zip',
    )
    expect(resolveClaudePluginUrl('https://tqxtest.uatpandaai.com/mcp/')).toBe(
      'https://tqxtest.uatpandaai.com/mcp/plugins/claude.zip',
    )
    expect(resolveClaudePluginUrl('https://example.test/prefix/mcp?ignored=1#frag')).toBe(
      'https://example.test/prefix/mcp/plugins/claude.zip',
    )
  })

  it('filters local caches/dotfiles and rejects symlinks or path traversal in plugin sources', async () => {
    const dir = tempDir('tqx-claude-filter-')
    const source = join(dir, 'source')
    cpSync(PLUGIN_SOURCE_DIRECTORY, source, { recursive: true })
    mkdirSync(join(source, 'skills/tqx-data/__pycache__'))
    writeFileSync(join(source, 'skills/tqx-data/__pycache__/tmp.pyc'), 'cache')
    writeFileSync(join(source, 'skills/tqx-data/.DS_Store'), 'junk')
    writeFileSync(join(source, 'skills/tqx-data/.env'), 'SECRET=1')

    const archive = await buildClaudePluginArchive({
      resourceUrl: 'https://www.tqx.ai/mcp',
      sourceDirectory: source,
    })
    const entries = unzipSync(archive.bytes)
    expect(Object.keys(entries).some((name) => /__pycache__|\.DS_Store|\.env/.test(name))).toBe(
      false,
    )

    symlinkSync(dir, join(source, 'skills/tqx-data/escape'), 'junction')
    await expect(
      buildClaudePluginArchive({
        resourceUrl: 'https://www.tqx.ai/mcp',
        sourceDirectory: source,
      }),
    ).rejects.toThrow('non-regular file')
  })

  it('rejects unsafe archive paths and round-trips empty and compressible files', () => {
    const encoder = new TextEncoder()
    const zip = createDeterministicZip({
      'empty.txt': new Uint8Array(),
      'small.txt': encoder.encode('hi'),
      'nested/repeated.txt': encoder.encode('hello world '.repeat(200)),
    })
    const entries = unzipSync(zip)
    expect(Buffer.from(entries['empty.txt']!).toString()).toBe('')
    expect(Buffer.from(entries['small.txt']!).toString()).toBe('hi')
    expect(Buffer.from(entries['nested/repeated.txt']!).toString()).toBe('hello world '.repeat(200))

    for (const badPath of ['', '/etc/passwd', '../escape', 'a/../b', 'a\\b', 'dir/']) {
      expect(() => createDeterministicZip({ [badPath]: new Uint8Array([1]) })).toThrow(
        'Invalid archive entry path',
      )
    }
  })

  it('aligns Docker build context and runtime layout with hosted Claude plugin assets and logPath', () => {
    expect(PLUGIN_SOURCE_DIRECTORY).toBe(resolve(workspaceRoot, 'plugins/agent-plugin'))
    expect(PLUGIN_LICENSE_FILE).toBe(resolve(workspaceRoot, 'LICENSE'))

    const dockerfile = readFileSync(
      resolve(workspaceRoot, 'packages/mcp-server/docker/Dockerfile'),
      'utf8',
    )
    const dockerignore = readFileSync(
      resolve(workspaceRoot, 'packages/mcp-server/docker/Dockerfile.dockerignore'),
      'utf8',
    )
    expect(dockerfile).toContain('COPY --chown=bun:bun LICENSE /app/LICENSE')
    expect(dockerfile).toContain(
      'COPY --chown=bun:bun plugins/agent-plugin/plugin.json plugins/agent-plugin/mcp.json plugins/agent-plugin/README.md /app/plugins/agent-plugin/',
    )
    expect(dockerfile).toContain(
      'COPY --chown=bun:bun plugins/agent-plugin/com.openai/assets/logo.png /app/plugins/agent-plugin/com.openai/assets/logo.png',
    )
    expect(dockerignore).toContain('!LICENSE')
    expect(dockerignore).toContain('!plugins/agent-plugin/plugin.json')
    expect(dockerignore).toContain('!plugins/agent-plugin/mcp.json')
    expect(dockerignore).toContain('!plugins/agent-plugin/README.md')
    expect(dockerignore).toContain('!plugins/agent-plugin/com.openai/assets/logo.png')

    expect(logPath('/mcp/plugins/claude.zip')).toBe('/mcp/plugins/claude.zip')
    expect(logPath('/mcp/setup.md')).toBe('/mcp/setup.md')
    expect(logPath('/mcp/setup/claude-desktop.md')).toBe('/mcp/setup/claude-desktop.md')
    expect(logPath('/mcp/plugins/unknown.zip')).toBe('[unmatched]')
  })
})
