import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { unzipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { buildChatgptPlugin, checkChatgptPlugin } from '../lib/chatgpt-plugin'

const root = resolve(import.meta.dirname, '../..')
let temporaryDirectory: string
let options: Parameters<typeof buildChatgptPlugin>[0]

beforeEach(() => {
  temporaryDirectory = mkdtempSync(join(tmpdir(), 'tqx-chatgpt-plugin-'))
  options = {
    sourceDirectory: join(temporaryDirectory, 'source'),
    outputDirectory: join(temporaryDirectory, 'chatgpt'),
    licenseFile: resolve(root, 'LICENSE'),
  }
  cpSync(resolve(root, 'plugins/agent-plugin'), options.sourceDirectory, { recursive: true })
})

afterEach(() => rmSync(temporaryDirectory, { recursive: true, force: true }))

describe('ChatGPT plugin distribution', () => {
  it('packages the portable manifests, skills, and OpenAI assets at the ZIP root', () => {
    mkdirSync(join(options.sourceDirectory, 'skills/tqx-setup/__pycache__'))
    writeFileSync(join(options.sourceDirectory, 'skills/tqx-setup/__pycache__/example.pyc'), '')
    writeFileSync(join(options.sourceDirectory, 'skills/tqx-setup/.env'), '')
    const archive = unzipSync(readFileSync(buildChatgptPlugin(options)))
    const json = (path: string) => JSON.parse(Buffer.from(archive[path]!).toString())
    const sourceJson = (path: string) =>
      JSON.parse(readFileSync(join(options.sourceDirectory, path), 'utf8'))

    const manifest = json('plugin.json')
    expect(manifest).toEqual(sourceJson('plugin.json'))
    expect(json('mcp.json')).toEqual(sourceJson('mcp.json'))
    const openai = manifest.extensions['com.openai']
    for (const path of [
      openai.onboardingSkill,
      openai.interface.composerIcon,
      openai.interface.composerIconDark,
      openai.interface.logo,
      openai.interface.logoDark,
      './skills/tqx-data/SKILL.md',
      './skills/tqx-research/SKILL.md',
      './skills/tqx-trading/SKILL.md',
      './skills/tqx-research/references/mcp.md',
    ]) {
      expect(Buffer.from(archive[path.slice(2)]!)).toEqual(
        readFileSync(join(options.sourceDirectory, path)),
      )
    }
    expect(
      Object.keys(archive)
        .filter((path) => !path.includes('/'))
        .toSorted(),
    ).toEqual(['LICENSE', 'README.md', 'mcp.json', 'plugin.json'])
    expect(Object.keys(archive).some((path) => /__pycache__|\/\.env$/.test(path))).toBe(false)
    expect(() => checkChatgptPlugin(options)).not.toThrow()
    writeFileSync(`${options.outputDirectory}.zip`, 'stale ZIP')
    expect(() => checkChatgptPlugin(options)).toThrow('ZIP is stale')
  })

  it('rejects a missing onboarding skill before replacing the existing archive', () => {
    const archive = buildChatgptPlugin(options)
    const original = readFileSync(archive)
    const path = join(options.sourceDirectory, 'plugin.json')
    const manifest = JSON.parse(readFileSync(path, 'utf8'))
    manifest.extensions['com.openai'].onboardingSkill = './skills/missing/SKILL.md'
    writeFileSync(path, JSON.stringify(manifest))

    expect(() => buildChatgptPlugin(options)).toThrow('must reference a packaged skill')
    expect(readFileSync(archive)).toEqual(original)
  })
})
