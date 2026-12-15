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

import { createApp } from '../src/app'
import {
  buildPluginArchives,
  PLUGIN_LICENSE_FILE,
  PLUGIN_ROUTES,
  PLUGIN_SOURCE_DIRECTORY,
  resolvePluginUrl,
} from '../src/plugin-archives'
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

describe('Hosted plugin ZIPs', () => {
  it.each(Object.keys(PLUGIN_ROUTES) as Array<keyof typeof PLUGIN_ROUTES>)(
    'serves a public, version-matched %s ZIP configured for UAT',
    async (target) => {
      const uatConfig = {
        ...testConfig,
        resourceUrl: 'https://tqxtest.uatpandaai.com/mcp',
        pluginName: 'tqx-uat-plugin',
        displayName: 'TQX UAT',
        webBaseUrl: 'https://web.uat.example.test',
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
      )

      const route = PLUGIN_ROUTES[target]
      const response = await app.request(`https://tqxtest.uatpandaai.com${route}`, {
        headers: { Host: 'tqxtest.uatpandaai.com' },
      })
      expect(response.status).toBe(200)
      expect(response.headers.get('Content-Type')).toBe('application/zip')
      expect(response.headers.get('Content-Disposition')).toBe(
        `attachment; filename="tqx-${target}-v${manifest.version}.zip"`,
      )
      expect(response.headers.get('Cache-Control')).toBe('public, max-age=300')
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
      expect(response.headers.has('WWW-Authenticate')).toBe(false)
      expect(response.headers.get('X-Request-ID')).toBeTruthy()

      const bytes = new Uint8Array(await response.arrayBuffer())
      expect(Number(response.headers.get('Content-Length'))).toBe(bytes.byteLength)

      const entries = unzipSync(bytes)
      const isClaude = target === 'claude'
      const isChatgpt = target === 'chatgpt'
      const pluginPath = isClaude ? '.claude-plugin/plugin.json' : 'plugin.json'
      const mcpPath = { claude: '.mcp.json', antigravity: 'mcp_config.json', chatgpt: 'mcp.json' }[
        target
      ]
      const pluginJson = JSON.parse(Buffer.from(entries[pluginPath]!).toString())
      const mcpJson = JSON.parse(Buffer.from(entries[mcpPath]!).toString())
      expect(pluginJson.homepage).toBe(uatConfig.webBaseUrl)
      expect(pluginJson.author.url).toBe(uatConfig.webBaseUrl)

      if (isChatgpt) {
        expect(pluginJson.name).toBe(uatConfig.pluginName)
        expect(pluginJson.version).toBe(manifest.version)
        expect(Object.keys(pluginJson.extensions)).toEqual(['com.openai'])
        expect(pluginJson.extensions['com.openai'].interface).toMatchObject({
          displayName: 'TQX UAT',
          shortDescription: 'Invest and trade with TQX UAT',
          longDescription: expect.stringContaining('your TQX UAT account'),
          websiteURL: uatConfig.webBaseUrl,
          supportURL: 'https://docs.tqx.ai/more/contact-us',
          privacyPolicyURL: `${uatConfig.webBaseUrl}/auth/privacy-policy`,
          termsOfServiceURL: `${uatConfig.webBaseUrl}/auth/user-agreement`,
        })
        const { onboardingSkill, interface: presentation } = manifest.extensions['com.openai']
        for (const path of [
          presentation.composerIcon,
          presentation.composerIconDark,
          presentation.logo,
          presentation.logoDark,
        ]) {
          expect(Buffer.from(entries[path.slice(2)]!)).toEqual(
            readFileSync(join(PLUGIN_SOURCE_DIRECTORY, path)),
          )
        }
        expect(pluginJson.extensions['com.openai'].onboardingSkill).toBe(onboardingSkill)
        expect(
          Object.keys(entries)
            .filter((path) => !path.includes('/'))
            .toSorted(),
        ).toEqual(['LICENSE', 'README.md', 'mcp.json', 'plugin.json'])
      } else {
        expect(pluginJson).toMatchObject({
          name: uatConfig.pluginName,
          version: manifest.version,
          displayName: 'TQX UAT',
          ...(isClaude
            ? { icon: './assets/logo.png' }
            : {
                $schema: 'https://antigravity.google/schemas/v1/plugin.json',
                description: expect.stringContaining('with TQX UAT.'),
                license: manifest.license,
                logo: 'assets/logo.png',
              }),
        })
        if (isClaude) {
          expect(pluginJson).not.toHaveProperty('$schema')
        } else {
          expect(pluginJson.keywords).toEqual(
            manifest.keywords.map((keyword: string) => keyword.toLowerCase()),
          )
        }
        expect(pluginJson).not.toHaveProperty('extensions')
        expect(entries).toHaveProperty('assets/logo.png')
        if (isClaude) {
          expect(pluginJson.privacyPolicyUrl).toBe(`${uatConfig.webBaseUrl}/auth/privacy-policy`)
          expect(pluginJson.termsOfServiceUrl).toBe(`${uatConfig.webBaseUrl}/auth/user-agreement`)
        }
      }

      expect(mcpJson).toEqual({
        ...(isChatgpt
          ? { $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json' }
          : {}),
        mcpServers: {
          tqx: {
            ...(isClaude ? { type: 'http' } : {}),
            ...(isChatgpt ? { type: 'streamable-http' } : {}),
            url: 'https://tqxtest.uatpandaai.com/mcp?tqx_distribution=agent-plugin',
            headers: {
              'X-TQX-Distribution': 'agent-plugin',
              'X-TQX-Skill-Bundle-Version': manifest.version,
            },
          },
        },
      })

      const readme = Buffer.from(entries['README.md']!).toString('utf8')
      expect(readme).toContain(`\`${uatConfig.resourceUrl}\``)
      expect(readme).not.toContain('https://www.tqx.ai/mcp')
      expect(readme).toContain(`${uatConfig.webBaseUrl}/auth/privacy-policy`)
      const setup = Buffer.from(entries['skills/tqx-setup/SKILL.md']!).toString()
      expect(setup).toContain(uatConfig.resourceUrl)
      const authentication = Buffer.from(
        entries['skills/tqx-data/references/authentication.md']!,
      ).toString()
      expect(authentication).toContain(`${uatConfig.webBaseUrl}/user-center?tab=dev-settings`)
      expect(authentication).not.toContain('https://www.tqx.ai')
      expect(Buffer.from(entries.LICENSE!).toString()).toMatch(/^MIT License/)
      expect(entries).toHaveProperty('skills/tqx-setup/SKILL.md')
      expect(entries).toHaveProperty('skills/tqx-trading/SKILL.md')
      expect(entries).toHaveProperty('skills/tqx-research/SKILL.md')
      expect(entries).toHaveProperty('skills/tqx-data/SKILL.md')
      expect(entries).not.toHaveProperty(isClaude ? 'plugin.json' : '.claude-plugin/plugin.json')
      for (const otherMcpPath of ['.mcp.json', 'mcp_config.json', 'mcp.json']) {
        if (otherMcpPath !== mcpPath) expect(entries).not.toHaveProperty(otherMcpPath)
      }
      expect(Object.keys(entries).some((path) => path.startsWith('.cursor-plugin/'))).toBe(false)
      expect(Object.keys(entries).some((path) => path.endsWith('/agents/openai.yaml'))).toBe(
        isChatgpt,
      )
      expect(entries).not.toHaveProperty('AGENTS.md')

      const head = await app.request(`https://tqxtest.uatpandaai.com${route}`, {
        method: 'HEAD',
        headers: { Host: 'tqxtest.uatpandaai.com' },
      })
      expect(head.status).toBe(200)
      expect(head.headers.get('Content-Type')).toBe('application/zip')
      expect(head.headers.get('Content-Length')).toBe(String(bytes.byteLength))
      expect((await head.arrayBuffer()).byteLength).toBe(0)

      const post = await app.request(`https://tqxtest.uatpandaai.com${route}`, {
        method: 'POST',
        headers: { Host: 'tqxtest.uatpandaai.com' },
      })
      expect(post.status).toBe(404)
    },
  )

  it('rewrites every occurrence of the plugin name in bundled text and preserves binary files', async () => {
    const source = join(tempDir('tqx-plugin-name-'), 'source')
    cpSync(PLUGIN_SOURCE_DIRECTORY, source, { recursive: true })
    const sharedPaths = ['README.md', 'skills/tqx-setup/name.txt']
    const iconPath = 'com.openai/assets/icon.svg'
    const paths = [...sharedPaths, iconPath]
    const originalText = 'tqx-agent-plugin tqx-agent-plugin:skill\n'
    for (const path of paths) {
      writeFileSync(
        join(source, path),
        path === 'README.md' ? originalText : `\ufeff${originalText}`,
      )
    }

    const binary = Buffer.from('tqx-agent-plugin\0')
    const binaryPath = 'skills/tqx-setup/content.bin'
    writeFileSync(join(source, binaryPath), binary)

    const options = { resourceUrl: 'https://www.tqx.ai/mcp', sourceDirectory: source }
    const renamed = await buildPluginArchives({ ...options, pluginName: 'tqx-uat-plugin' })
    const manifest = JSON.parse(
      Buffer.from(unzipSync(renamed.chatgpt.bytes)['plugin.json']!).toString(),
    )
    expect(manifest.extensions['com.openai'].interface.displayName).toBe('TQX')
    const renamedText = 'tqx-uat-plugin tqx-uat-plugin:skill\n'
    for (const target of ['claude', 'antigravity', 'chatgpt'] as const) {
      const entries = unzipSync(renamed[target].bytes)
      for (const path of target === 'chatgpt' ? paths : sharedPaths) {
        const expected = path === 'README.md' ? renamedText : `\ufeff${renamedText}`
        expect(Buffer.from(entries[path]!).toString()).toBe(expected)
      }
      expect(Buffer.from(entries[binaryPath]!)).toEqual(binary)
    }
    expect(readFileSync(join(source, 'README.md'), 'utf8')).toBe(originalText)
  })

  it('builds reproducible archives with native metadata and canonical shared files', async () => {
    const options = { resourceUrl: 'https://www.tqx.ai/mcp' }
    const first = await buildPluginArchives(options)
    const second = await buildPluginArchives(options)
    expect(second).toEqual(first)

    const canonical = JSON.parse(readFileSync(join(PLUGIN_SOURCE_DIRECTORY, 'plugin.json'), 'utf8'))
    const presentation = canonical.extensions['com.openai'].interface
    const claude = unzipSync(first.claude.bytes)
    const antigravity = unzipSync(first.antigravity.bytes)
    const chatgpt = unzipSync(first.chatgpt.bytes)
    expect(JSON.parse(Buffer.from(claude['.claude-plugin/plugin.json']!).toString()).name).toBe(
      'tqx-agent-plugin',
    )
    expect(JSON.parse(Buffer.from(chatgpt['plugin.json']!).toString())).toEqual({
      ...canonical,
      extensions: { 'com.openai': canonical.extensions['com.openai'] },
    })
    expect(JSON.parse(Buffer.from(antigravity['plugin.json']!).toString())).toEqual({
      $schema: 'https://antigravity.google/schemas/v1/plugin.json',
      name: 'tqx',
      version: canonical.version,
      description:
        'Research Hong Kong and US equities with TQX. Build factors, run Qube backtests, inspect balances and positions, and trade with delegated authority.',
      displayName: presentation.displayName,
      author: { name: canonical.author.name, url: canonical.author.url },
      homepage: canonical.homepage,
      repository: canonical.repository,
      license: canonical.license,
      keywords: canonical.keywords.map((keyword: string) => keyword.toLowerCase()),
      logo: 'assets/logo.png',
      suggestedPrompts: presentation.defaultPrompt.slice(0, 3),
    })

    const shared = Object.keys(claude).filter((path) => !path.startsWith('.'))
    expect(Object.keys(antigravity).toSorted()).toEqual(
      [...shared, 'mcp_config.json', 'plugin.json'].toSorted(),
    )
    for (const path of shared) {
      expect(antigravity[path]).toEqual(claude[path])
    }
    const skillPaths = shared.filter((path) => path.startsWith('skills/'))
    expect(
      Object.keys(chatgpt).filter(
        (path) => path.startsWith('skills/') && !path.endsWith('/agents/openai.yaml'),
      ),
    ).toEqual(skillPaths)
    for (const path of skillPaths) {
      expect(chatgpt[path]).toEqual(claude[path])
    }
    for (const path of ['README.md', 'skills/tqx-data/scripts/tqx_data_auth.py']) {
      expect(Buffer.from(claude[path]!)).toEqual(readFileSync(join(PLUGIN_SOURCE_DIRECTORY, path)))
    }
    expect(Buffer.from(claude.LICENSE!)).toEqual(readFileSync(PLUGIN_LICENSE_FILE))
  })

  it('supports disabling a single hosted route and resolves same-origin URLs', async () => {
    const app = createApp({ config: testConfig, plugins: { claude: null } })
    const request = (path: string) =>
      app.request(`http://127.0.0.1${path}`, {
        headers: { Host: '127.0.0.1' },
      })
    expect((await request(PLUGIN_ROUTES.claude)).status).toBe(404)
    expect((await request(PLUGIN_ROUTES.antigravity)).status).toBe(200)
    expect((await request(PLUGIN_ROUTES.chatgpt)).status).toBe(200)

    expect(resolvePluginUrl('https://www.tqx.ai/mcp', 'claude')).toBe(
      'https://www.tqx.ai/mcp/plugins/claude.zip',
    )
    expect(resolvePluginUrl('https://tqxtest.uatpandaai.com/mcp/', 'antigravity')).toBe(
      'https://tqxtest.uatpandaai.com/mcp/plugins/antigravity.zip',
    )
    expect(resolvePluginUrl('https://example.test/prefix/mcp?ignored=1#frag', 'chatgpt')).toBe(
      'https://example.test/prefix/mcp/plugins/chatgpt.zip',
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
    mkdirSync(join(source, 'skills/undiscovered/nested'), { recursive: true })
    writeFileSync(join(source, 'skills/undiscovered/nested/SKILL.md'), 'not a top-level skill')

    const plugins = await buildPluginArchives({
      resourceUrl: 'https://www.tqx.ai/mcp',
      sourceDirectory: source,
    })
    for (const { bytes } of Object.values(plugins)) {
      const entries = unzipSync(bytes)
      expect(
        Object.keys(entries).some((name) => /undiscovered|__pycache__|\.DS_Store|\.env/.test(name)),
      ).toBe(false)
    }

    symlinkSync(dir, join(source, 'skills/tqx-data/escape'), 'junction')
    await expect(
      buildPluginArchives({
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

  it('rejects invalid portable MCP transport and logos outside the source', async () => {
    const dir = tempDir('tqx-plugin-invalid-')
    const source = join(dir, 'source')
    cpSync(PLUGIN_SOURCE_DIRECTORY, source, { recursive: true })
    const options = { resourceUrl: 'https://www.tqx.ai/mcp', sourceDirectory: source }
    const mcpPath = join(source, 'mcp.json')
    const manifestPath = join(source, 'plugin.json')
    const canonicalMcp = readFileSync(mcpPath, 'utf8')
    const mcp = JSON.parse(canonicalMcp)
    mcp.mcpServers.tqx = { type: 'stdio', command: 'node' }
    writeFileSync(mcpPath, JSON.stringify(mcp))
    await expect(buildPluginArchives(options)).rejects.toThrow('streamable-http')

    writeFileSync(mcpPath, canonicalMcp)
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    manifest.extensions['com.openai'].interface.logo = './../outside.png'
    writeFileSync(manifestPath, JSON.stringify(manifest))
    await expect(buildPluginArchives(options)).rejects.toThrow(
      'normalized plugin-relative asset path',
    )
  })

  it('rejects missing ChatGPT onboarding skills and invalid presentation paths', async () => {
    const source = join(tempDir('tqx-chatgpt-invalid-'), 'source')
    cpSync(PLUGIN_SOURCE_DIRECTORY, source, { recursive: true })
    const options = { resourceUrl: 'https://www.tqx.ai/mcp', sourceDirectory: source }
    const manifestPath = join(source, 'plugin.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    const openai = manifest.extensions['com.openai']

    const onboardingSkill = openai.onboardingSkill
    openai.onboardingSkill = './skills/missing/SKILL.md'
    writeFileSync(manifestPath, JSON.stringify(manifest))
    await expect(buildPluginArchives(options)).rejects.toThrow('must reference a packaged skill')

    openai.onboardingSkill = onboardingSkill
    openai.interface.composerIconDark = './com.openai/assets/../icon.svg'
    writeFileSync(manifestPath, JSON.stringify(manifest))
    await expect(buildPluginArchives(options)).rejects.toThrow(
      'ChatGPT composerIconDark must use a normalized plugin-relative asset path',
    )
  })

  it('aligns Docker build context and runtime layout with hosted plugin assets and logPath', () => {
    expect(PLUGIN_SOURCE_DIRECTORY).toBe(resolve(workspaceRoot, 'plugins/agent-plugin'))
    expect(PLUGIN_LICENSE_FILE).toBe(resolve(PLUGIN_SOURCE_DIRECTORY, 'LICENSE'))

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
      'COPY --chown=bun:bun plugins/agent-plugin/plugin.json plugins/agent-plugin/mcp.json plugins/agent-plugin/README.md plugins/agent-plugin/LICENSE /app/plugins/agent-plugin/',
    )
    expect(dockerfile).toContain(
      'COPY --chown=bun:bun plugins/agent-plugin/com.openai/assets/icon.svg plugins/agent-plugin/com.openai/assets/logo.png /app/plugins/agent-plugin/com.openai/assets/',
    )
    expect(dockerignore).toContain('!LICENSE')
    expect(dockerignore).toContain('!plugins/agent-plugin/LICENSE')
    expect(dockerignore).toContain('!plugins/agent-plugin/plugin.json')
    expect(dockerignore).toContain('!plugins/agent-plugin/mcp.json')
    expect(dockerignore).toContain('!plugins/agent-plugin/README.md')
    expect(dockerignore).toContain('!plugins/agent-plugin/com.openai/assets/logo.png')
    expect(dockerignore).toContain('!plugins/agent-plugin/com.openai/assets/icon.svg')

    expect(logPath('/mcp/plugins/claude.zip')).toBe('/mcp/plugins/claude.zip')
    expect(logPath('/mcp/plugins/antigravity.zip')).toBe('/mcp/plugins/antigravity.zip')
    expect(logPath('/mcp/plugins/chatgpt.zip')).toBe('/mcp/plugins/chatgpt.zip')
    expect(logPath('/mcp/setup.md')).toBe('/mcp/setup.md')
    expect(logPath('/mcp/setup/claude-desktop.md')).toBe('/mcp/setup/claude-desktop.md')
    expect(logPath('/mcp/plugins/unknown.zip')).toBe('[unmatched]')
  })
})
