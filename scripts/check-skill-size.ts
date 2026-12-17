import { basename, extname, relative, resolve } from 'node:path'

import { collectSkillFiles, type PluginFiles } from './lib/plugin-distribution'

const MAX_FILE_BYTES = 100_000
const MAX_SKILL_BYTES = 400_000

const SCAN_EXEMPT_EXTENSIONS = new Set([
  '.avi',
  '.bmp',
  '.eot',
  '.gif',
  '.ico',
  '.jpeg',
  '.jpg',
  '.mov',
  '.mp3',
  '.mp4',
  '.pdf',
  '.png',
  '.svg',
  '.ttf',
  '.wav',
  '.woff',
  '.woff2',
])
const SCAN_EXEMPT_LOCKFILES = new Set([
  'bun.lock',
  'Cargo.lock',
  'composer.lock',
  'Gemfile.lock',
  'npm-shrinkwrap.json',
  'package-lock.json',
  'pnpm-lock.yaml',
  'poetry.lock',
  'uv.lock',
  'yarn.lock',
])

export function skillSizeErrors(files: PluginFiles): string[] {
  const totals = new Map<string, number>()
  const errors: string[] = []
  for (const [path, bytes] of Object.entries(files)) {
    if (SCAN_EXEMPT_LOCKFILES.has(basename(path))) continue
    if (SCAN_EXEMPT_EXTENSIONS.has(extname(path).toLowerCase())) continue

    const skill = path.split('/').slice(0, 2).join('/')
    const size = bytes.byteLength
    totals.set(skill, (totals.get(skill) ?? 0) + size)

    if (size > MAX_FILE_BYTES) {
      errors.push(`${path}: ${size} bytes exceeds the ${MAX_FILE_BYTES}-byte file limit`)
    }
  }

  for (const [skill, size] of totals) {
    if (size > MAX_SKILL_BYTES) {
      errors.push(`${skill}: ${size} bytes exceeds the ${MAX_SKILL_BYTES}-byte Skill limit`)
    }
  }
  return errors
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, '..')
  for (const source of [
    root,
    resolve(root, 'plugins/agent-plugin'),
    resolve(root, 'plugins/dsh-plugin'),
    resolve(root, 'plugins/grok-plugin'),
  ]) {
    const label = relative(root, source) || '.'
    const files: PluginFiles = {}
    collectSkillFiles(source, files, label)
    const errors = skillSizeErrors(files)
    for (const error of errors) console.error(`${label}/${error}`)
    if (errors.length) process.exitCode = 1
    else console.log(`Skill sizes within limits: ${label}/skills`)
  }
}
