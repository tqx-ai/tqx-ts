import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'

import { collectDshPluginFiles, dshPluginSources } from './lib/dsh-plugin'

// The published package is staged rather than packed in place: the shared TQX
// skills live in plugins/agent-plugin and are copied in here, so the bundle
// directory stays the DSH-only source of truth and the tarball is complete.
const root = resolve(import.meta.dirname, '..')
const outputDirectory = resolve(root, 'dist/dsh-plugin')
const files = collectDshPluginFiles(dshPluginSources(root))

rmSync(outputDirectory, { recursive: true, force: true })
for (const [path, content] of Object.entries(files)) {
  const destination = resolve(outputDirectory, path)
  mkdirSync(dirname(destination), { recursive: true })
  writeFileSync(destination, content)
}

const manifest = JSON.parse(readFileSync(resolve(outputDirectory, 'package.json'), 'utf8')) as {
  name: string
  version: string
}
process.stdout.write(
  `ok - Staged ${manifest.name}@${manifest.version} with ${Object.keys(files).length} files at ${relative(root, outputDirectory)}\n`,
)
