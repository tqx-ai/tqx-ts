import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { strFromU8 } from 'fflate'
import { expect, it } from 'vitest'

import { version } from '../../package.json'
import { grokFiles } from '../build-grok-plugin'

const root = resolve(import.meta.dirname, '../..')

it('builds an independent Grok plugin from the Agent Plugin source', async () => {
  const files = await grokFiles()
  const manifest = JSON.parse(strFromU8(files['.grok-plugin/plugin.json']!))
  const mcp = JSON.parse(strFromU8(files['.mcp.json']!))

  expect(manifest).toMatchObject({
    name: 'tqx',
    version,
    mcpServers: './.mcp.json',
    license: 'MIT',
  })
  expect(mcp.mcpServers.tqx).toMatchObject({
    type: 'http',
    url: 'https://www.tqx.ai/mcp?tqx_distribution=agent-plugin',
    headers: {
      'X-TQX-Distribution': 'agent-plugin',
      'X-TQX-Skill-Bundle-Version': version,
    },
  })
  for (const skill of ['tqx-data', 'tqx-research', 'tqx-setup', 'tqx-trading']) {
    expect(files[`skills/${skill}/SKILL.md`]).toBeDefined()
  }
  expect(files['README.md']).toBeUndefined()
  expect(existsSync(resolve(root, 'plugins/agent-plugin/.mcp.json'))).toBe(false)
})

it('keeps the Grok package free of Claude and source-only test files', async () => {
  const files = await grokFiles()
  expect(Object.keys(files).some((path) => path.startsWith('.claude-plugin/'))).toBe(false)
  expect(Object.keys(files).some((path) => path.includes('/tests/'))).toBe(false)
})
