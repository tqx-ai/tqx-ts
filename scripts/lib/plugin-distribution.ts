import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

export type PluginFiles = Record<string, Uint8Array>

export function collectSkillFiles(source: string, files: PluginFiles, targetLabel: string): void {
  const skillsDirectory = resolve(source, 'skills')
  if (!lstatSync(skillsDirectory).isDirectory()) {
    throw new Error('Skills source must be a regular directory')
  }
  let skillCount = 0
  for (const entry of readdirSync(skillsDirectory).toSorted()) {
    const path = resolve(skillsDirectory, entry)
    const kind = lstatSync(path)
    if (kind.isSymbolicLink()) throw new Error(`Cannot bundle a symbolic link: ${path}`)
    if (!kind.isDirectory() || ignoredSourceEntry(entry)) continue
    if (!readdirSync(path).includes('SKILL.md')) continue
    readTree(path, `skills/${entry}`, files, true)
    skillCount += 1
  }
  if (skillCount === 0) {
    throw new Error(`${targetLabel} distribution requires at least one packaged skill`)
  }
}

export function readTree(
  directory: string,
  prefix: string,
  files: PluginFiles,
  source = false,
): void {
  for (const name of readdirSync(directory).toSorted()) {
    if (source && ignoredSourceEntry(name)) continue
    const path = resolve(directory, name)
    const key = prefix ? `${prefix}/${name}` : name
    const kind = lstatSync(path)
    if (kind.isDirectory()) readTree(path, key, files, source)
    else if (kind.isFile()) files[key] = readFileSync(path)
    else throw new Error(`Cannot bundle a non-regular file: ${path}`)
  }
}

function ignoredSourceEntry(name: string): boolean {
  return (
    name.startsWith('.') ||
    ['__pycache__', 'node_modules', 'Thumbs.db', 'desktop.ini', '__MACOSX'].includes(name) ||
    /\.py[co]$/.test(name)
  )
}
