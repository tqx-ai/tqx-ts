import { mkdir, writeFile } from 'node:fs/promises'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { buildPluginArchives } from '../packages/mcp-server/src/plugin-archives'
import base from '../plugins/agent-plugin/plugin.json'
import config from '../plugins/agent-plugin/mcp.json'
import cases from '../plugins/agent-plugin/com.openai/review.json'

const json = (data: unknown) => strToU8(JSON.stringify(data, null, 2) + '\n')

export async function buildDirectoryPlugin() {
  const resource = new URL(config.mcpServers.tqx.url)
  resource.search = ''
  const { chatgpt } = await buildPluginArchives({ resourceUrl: resource.href })
  const files = unzipSync(chatgpt.bytes)
  const manifest: typeof base = JSON.parse(strFromU8(files['plugin.json']!))
  const mcp: typeof config = JSON.parse(strFromU8(files['mcp.json']!))
  const { type, url } = mcp.mcpServers.tqx
  const openai = manifest.extensions['com.openai']
  const listing = openai.interface
  const description =
    'Research Hong Kong and US equities with TQX. Build factors and strategies, run Qube backtests and compare performance, drawdowns and risk. Review portfolio balances, positions, orders and trades. With order permission, TQX can place, modify and cancel orders on the connected account. Paper accounts use simulated funds. Live orders can affect real funds. Local market data requires Python and a TQX API key.'
  files['plugin.json'] = json({
    ...manifest,
    description,
    extensions: {
      'com.openai': {
        ...openai,
        interface: {
          ...listing,
          category: 'Finance',
          shortDescription: 'Quant research and backtesting',
          longDescription: description,
          composerIcon: listing.logo,
          composerIconDark: listing.logoDark,
        },
        review: { prompts: listing.defaultPrompt, test_cases: cases },
        publication: {
          release_notes:
            'Initial release with factor research, strategy backtesting, portfolio monitoring and authorized order management.',
        },
      },
    },
  })
  // Public uploads use client-managed OAuth. The URL retains the local Skills marker.
  files['mcp.json'] = json({
    $schema: mcp.$schema,
    mcpServers: {
      tqx: {
        type,
        url,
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
    },
  })
  return {
    filename: `tqx-openai-directory-v${chatgpt.version}.zip`,
    bytes: zipSync(files, { mtime: new Date(2020, 0, 1) }),
  }
}
if (import.meta.main) {
  const archive = await buildDirectoryPlugin()
  await mkdir('dist', { recursive: true })
  await writeFile(`dist/${archive.filename}`, archive.bytes)
  console.log(`Created dist/${archive.filename}`)
}
