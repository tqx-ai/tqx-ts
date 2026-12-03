import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { describe, expect, it } from 'vitest'

import { collectDshPluginFiles, dshPluginSources } from '../lib/dsh-plugin'

const root = resolve(import.meta.dirname, '../..')
const sources = dshPluginSources(root)
const files = collectDshPluginFiles(sources)
const text = (path: string): string => {
  const content = files[path]
  if (content === undefined) throw new Error(`${path} is not in the bundle`)
  return new TextDecoder().decode(content)
}

describe('DeepSeek Harness bundle', () => {
  it('publishes as a scoped package that mounts its own Host plugin', () => {
    expect(JSON.parse(text('package.json')).name).toBe('@tqx-ai/dsh-plugin')
    expect(text('cordis.patch.yml')).toContain("name: '@tqx-ai/dsh-plugin'")
  })

  it('copies the shared skills from the Agent Plugin', () => {
    for (const skill of ['tqx-data', 'tqx-research', 'tqx-trading']) {
      expect(files[`skills/${skill}/SKILL.md`]).toBeDefined()
    }
  })

  it('keeps the DSH-specific setup skill instead of the Agent Plugin one', () => {
    expect(files['skills/tqx-dsh-setup/SKILL.md']).toBeDefined()
    expect(files['skills/tqx-setup/SKILL.md']).toBeUndefined()
    expect(files['skills/dsh-bundle-guide/SKILL.md']).toBeUndefined()
  })

  it('rewrites shared skill links to the bundle setup skill', () => {
    for (const skill of ['tqx-data', 'tqx-research', 'tqx-trading']) {
      const body = text(`skills/${skill}/SKILL.md`)
      expect(body).not.toContain('../tqx-setup/SKILL.md')
      expect(body).not.toContain('[tqx-setup]')
      expect(body).not.toContain('`tqx-setup`')
    }
    expect(text('skills/tqx-data/SKILL.md')).toContain('[tqx-dsh-setup](../tqx-dsh-setup/SKILL.md)')
  })

  it('omits source-only material from the published files', () => {
    expect(Object.keys(files).some((path) => path.split('/')[2] === 'tests')).toBe(false)
  })

  it('ships the repository LICENSE and display resources the manifest exports', () => {
    expect(Buffer.from(files.LICENSE!)).toEqual(readFileSync(sources.licenseFile))
    for (const path of [
      'icon.svg',
      'locale/en.json',
      'locale/zh-HK.json',
      'docs/DETAIL.md',
      'docs/DETAIL.zh-HK.md',
    ]) {
      expect(files[path]).toBeDefined()
    }
  })

  it('registers all staged skills through index.js including CRLF frontmatter', async () => {
    const temporaryDirectory = mkdtempSync(join(tmpdir(), 'tqx-dsh-plugin-'))
    try {
      for (const [path, content] of Object.entries(files)) {
        const destination = resolve(temporaryDirectory, path)
        mkdirSync(dirname(destination), { recursive: true })
        writeFileSync(destination, content)
      }
      const setupSkillPath = resolve(temporaryDirectory, 'skills/tqx-dsh-setup/SKILL.md')
      writeFileSync(setupSkillPath, readFileSync(setupSkillPath, 'utf8').replace(/\n/g, '\r\n'))

      const plugin = (await import(
        pathToFileURL(resolve(temporaryDirectory, 'index.js')).href
      )) as {
        apply: (ctx: {
          skills: {
            registerProvider: (
              factory: () => {
                list: (options?: { signal?: AbortSignal }) => Promise<{
                  candidates: { name: string; locator: string }[]
                  complete: boolean
                }>
                get: (candidate: { name: string; locator: string }) => Promise<
                  | {
                      content: string
                      metadata: Record<string, string>
                    }
                  | undefined
                >
              },
            ) => void
          }
        }) => void
      }

      let providerFactory:
        | (() => {
            list: (options?: { signal?: AbortSignal }) => Promise<{
              candidates: { name: string; locator: string }[]
              complete: boolean
            }>
            get: (candidate: { name: string; locator: string }) => Promise<
              | {
                  content: string
                  metadata: Record<string, string>
                }
              | undefined
            >
          })
        | undefined
      plugin.apply({
        skills: {
          registerProvider(factory) {
            providerFactory = factory
          },
        },
      })

      expect(providerFactory).toBeDefined()
      const provider = providerFactory!()
      const listed = await provider.list()
      expect(listed.complete).toBe(true)
      expect(listed.candidates.map((candidate) => candidate.name)).toEqual([
        'tqx-data',
        'tqx-dsh-setup',
        'tqx-research',
        'tqx-trading',
      ])

      const setupCandidate = listed.candidates.find(
        (candidate) => candidate.name === 'tqx-dsh-setup',
      )
      expect(setupCandidate).toBeDefined()
      const setupSkill = await provider.get(setupCandidate!)
      expect(setupSkill?.metadata.name).toBe('tqx-dsh-setup')
      expect(setupSkill?.content).toContain('# TQX MCP Setup in DeepSeek Harness')
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true })
    }
  })
})
