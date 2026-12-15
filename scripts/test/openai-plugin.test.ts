import { expect, it } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { buildDirectoryPlugin } from '../build-openai-plugin'
import { version } from '../../package.json'
import { buildPluginArchives } from '../../packages/mcp-server/src/plugin-archives'

it('builds a portable directory archive with one protected remote and no private bindings', async () => {
  const files = unzipSync((await buildDirectoryPlugin()).bytes)
  const { chatgpt } = await buildPluginArchives({ resourceUrl: 'https://www.tqx.ai/mcp' })
  const original = unzipSync(chatgpt.bytes)
  expect(Object.keys(files).toSorted()).toEqual(Object.keys(original).toSorted())
  for (const [path, bytes] of Object.entries(original)) {
    if (path !== 'plugin.json' && path !== 'mcp.json')
      expect(Buffer.from(files[path]!).equals(bytes), path).toBe(true)
  }
  const plugin = JSON.parse(strFromU8(files['plugin.json']!))
  expect(plugin.version).toBe(version)
  const openai = plugin.extensions['com.openai']
  expect(openai.interface.shortDescription.length).toBeLessThanOrEqual(30)
  expect(openai.review.test_cases.positive).toHaveLength(5)
  expect(openai.review.test_cases.negative).toHaveLength(3)
  for (const key of ['websiteURL', 'privacyPolicyURL', 'supportURL', 'termsOfServiceURL'])
    expect(new URL(openai.interface[key]).protocol).toBe('https:')
  const png = Buffer.from(files[openai.interface.logo.slice(2)]!)
  expect(png.readUInt32BE(16)).toBe(png.readUInt32BE(20))
  expect(png.readUInt32BE(16)).toBeGreaterThanOrEqual(256)
  expect(png.length).toBeLessThanOrEqual(5 * 1024 * 1024)
  expect(JSON.parse(strFromU8(files['mcp.json']!)).mcpServers).toEqual({
    tqx: {
      type: 'streamable-http',
      url: 'https://www.tqx.ai/mcp?tqx_distribution=agent-plugin',
      extensions: {
        'com.openai': {
          auth: {
            type: 'oauth',
            authorizationUrl: 'https://oauth.tqx.ai/oauth/authorize',
            tokenUrl: 'https://oauth.tqx.ai/oauth/token',
            client: { mode: 'cimd' },
          },
        },
      },
    },
  })
})
