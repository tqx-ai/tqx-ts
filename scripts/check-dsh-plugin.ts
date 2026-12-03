import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { collectDshPluginFiles, dshPluginSources } from './lib/dsh-plugin'
import { readTree, type PluginFiles } from './lib/plugin-distribution'

const root = resolve(import.meta.dirname, '..')
const outputDirectory = resolve(root, 'dist/dsh-plugin')
const files = collectDshPluginFiles(dshPluginSources(root))

const manifestBytes = files['package.json']
if (manifestBytes === undefined) throw new Error('The bundle source has no package.json')
const manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as {
  license?: string
  name: string
  version: string
}
if (manifest.name !== '@tqx-ai/dsh-plugin') {
  throw new Error(`The bundle must publish as @tqx-ai/dsh-plugin, not ${manifest.name}`)
}
if (manifest.license !== 'GPL-3.0-only') {
  throw new Error(`The bundle license must be GPL-3.0-only, not ${manifest.license}`)
}

const patch = files['cordis.patch.yml']
if (patch === undefined) throw new Error('The bundle source has no cordis.patch.yml')
const patchText = new TextDecoder().decode(patch)
if (!patchText.includes(`name: '${manifest.name}'`)) {
  throw new Error(
    `cordis.patch.yml must mount this package (${manifest.name}) so its Host plugin loads`,
  )
}

const required = [
  'LICENSE',
  'index.js',
  'cordis.patch.yml',
  'icon.svg',
  'locale/en.json',
  'locale/zh-HK.json',
  'docs/DETAIL.md',
  'docs/DETAIL.zh-HK.md',
  'docs/preview.svg',
  'docs/preview.zh-HK.svg',
]
for (const path of required) {
  if (files[path] === undefined) throw new Error(`The bundle is missing ${path}`)
}

const skills = new Set(
  Object.keys(files)
    .filter((path) => path.endsWith('/SKILL.md'))
    .map((path) => path.split('/')[1] as string),
)
for (const skill of ['tqx-dsh-setup', 'tqx-trading', 'tqx-data', 'tqx-research']) {
  if (!skills.has(skill)) throw new Error(`The bundle is missing the ${skill} skill`)
}

if (!existsSync(outputDirectory)) {
  throw new Error('DeepSeek Harness bundle directory is missing; run bun run plugin:dsh:build')
}
const staged: PluginFiles = {}
readTree(outputDirectory, '', staged)
if (
  Object.keys(files).toSorted().join('\n') !== Object.keys(staged).toSorted().join('\n') ||
  Object.entries(files).some(([name, content]) => !Buffer.from(content).equals(staged[name]!))
) {
  throw new Error('DeepSeek Harness bundle directory is stale; run bun run plugin:dsh:build')
}

process.stdout.write(
  `ok - ${manifest.name}@${manifest.version} ships ${skills.size} skills in ${Object.keys(files).length} files and matches dist/dsh-plugin\n`,
)
