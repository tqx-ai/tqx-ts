import { lstat, readdir, readFile, realpath } from 'node:fs/promises'
import { basename, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as v from 'valibot'

import { createDeterministicZip } from './utils/zip'

export const PLUGIN_SOURCE_DIRECTORY = fileURLToPath(
  new URL('../../../plugins/agent-plugin', import.meta.url),
)
export const PLUGIN_LICENSE_FILE = fileURLToPath(new URL('../../../LICENSE', import.meta.url))
export const CLAUDE_PLUGIN_ROUTE = '/mcp/plugins/claude.zip'

export interface ClaudePluginArchive {
  readonly version: string
  readonly filename: string
  readonly bytes: Uint8Array
}

export interface BuildClaudePluginOptions {
  readonly resourceUrl: string
  readonly sourceDirectory?: string
  readonly licenseFile?: string
}

const nonEmptyString = v.pipe(v.string(), v.trim(), v.nonEmpty())

const openAiInterfaceSchema = v.looseObject({
  displayName: v.optional(nonEmptyString),
  supportURL: v.optional(nonEmptyString),
  privacyPolicyURL: v.optional(nonEmptyString),
  termsOfServiceURL: v.optional(nonEmptyString),
  logo: v.optional(nonEmptyString),
})

const canonicalManifestSchema = v.looseObject({
  $schema: v.literal('https://agent-plugins.org/schemas/1.0.0/plugin.schema.json'),
  name: nonEmptyString,
  version: nonEmptyString,
  description: nonEmptyString,
  author: v.looseObject({
    name: nonEmptyString,
  }),
  homepage: v.optional(nonEmptyString),
  repository: v.optional(nonEmptyString),
  license: v.optional(nonEmptyString),
  keywords: v.optional(v.array(nonEmptyString)),
  extensions: v.looseObject({
    'com.openai': v.looseObject({
      interface: openAiInterfaceSchema,
    }),
  }),
})

const mcpServerEntrySchema = v.object({
  type: v.literal('streamable-http'),
  url: nonEmptyString,
  headers: v.optional(v.record(v.string(), nonEmptyString)),
})

const canonicalMcpSchema = v.looseObject({
  $schema: v.literal('https://agent-plugins.org/schemas/1.0.0/mcp.schema.json'),
  mcpServers: v.record(nonEmptyString, mcpServerEntrySchema),
})

const metadataFields = [
  'name',
  'version',
  'description',
  'author',
  'homepage',
  'repository',
  'license',
  'keywords',
] as const

const presentationFieldMap = [
  ['displayName', 'displayName'],
  ['supportURL', 'supportUrl'],
  ['privacyPolicyURL', 'privacyPolicyUrl'],
  ['termsOfServiceURL', 'termsOfServiceUrl'],
] as const

function isIgnoredEntry(name: string): boolean {
  return (
    name.startsWith('.') ||
    ['__pycache__', 'node_modules', 'Thumbs.db', 'desktop.ini', '__MACOSX'].includes(name) ||
    /\.py[co]$/.test(name)
  )
}

function contained(root: string, candidate: string): boolean {
  const child = relative(root, candidate)
  return child !== '..' && !child.startsWith(`..${sep}`) && !isAbsolute(child)
}

async function readContainedFile(root: string, relativePath: string): Promise<Uint8Array> {
  if (!relativePath.startsWith('./') || !contained(root, resolve(root, relativePath))) {
    throw new Error(`Plugin file must stay inside its source directory: ${relativePath}`)
  }
  const resolved = resolve(root, relativePath)
  const [canonicalPath, stats] = await Promise.all([realpath(resolved), lstat(resolved)])
  if (!contained(root, canonicalPath) || !stats.isFile()) {
    throw new Error(`Plugin file must be a contained regular file: ${relativePath}`)
  }
  return new Uint8Array(await readFile(resolved))
}

async function readTree(
  directory: string,
  prefix: string,
  files: Record<string, Uint8Array>,
): Promise<void> {
  const entries = (await readdir(directory)).toSorted().filter((name) => !isIgnoredEntry(name))
  await Promise.all(
    entries.map(async (name) => {
      const path = resolve(directory, name)
      const key = prefix ? `${prefix}/${name}` : name
      const stats = await lstat(path)
      if (stats.isDirectory()) {
        await readTree(path, key, files)
      } else if (stats.isFile()) {
        files[key] = new Uint8Array(await readFile(path))
      } else {
        throw new Error(`Cannot bundle a non-regular file: ${path}`)
      }
    }),
  )
}

async function collectSkills(source: string, files: Record<string, Uint8Array>): Promise<void> {
  const skillsDirectory = resolve(source, 'skills')
  const stats = await lstat(skillsDirectory)
  if (!stats.isDirectory()) {
    throw new Error('Skills source must be a regular directory')
  }
  const entries = (await readdir(skillsDirectory)).toSorted()
  const bundled = await Promise.all(
    entries.map(async (entry) => {
      const path = resolve(skillsDirectory, entry)
      const entryStats = await lstat(path)
      if (entryStats.isSymbolicLink()) throw new Error(`Cannot bundle a symbolic link: ${path}`)
      if (!entryStats.isDirectory() || isIgnoredEntry(entry)) return false
      if (!(await readdir(path)).includes('SKILL.md')) return false
      await readTree(path, `skills/${entry}`, files)
      return true
    }),
  )
  if (!bundled.some(Boolean)) {
    throw new Error(`No packaged skills found in ${skillsDirectory}`)
  }
}

function jsonBytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`)
}

function buildPluginServerUrl(resourceUrl: string, canonicalUrl: string): string {
  const canonical = new URL(canonicalUrl)
  if (
    canonical.protocol !== 'https:' ||
    canonical.username ||
    canonical.password ||
    canonical.hash
  ) {
    throw new Error(`Canonical MCP server URL must be HTTPS without credentials: ${canonicalUrl}`)
  }
  const target = new URL(resourceUrl)
  if (
    (target.protocol !== 'https:' && target.protocol !== 'http:') ||
    target.username ||
    target.password ||
    target.hash
  ) {
    throw new Error(`Invalid MCP resource URL for plugin bundle: ${resourceUrl}`)
  }
  for (const [key, value] of canonical.searchParams) {
    target.searchParams.set(key, value)
  }
  return target.href
}

/** Resolve the same-origin Claude plugin download URL alongside the MCP endpoint. */
export function resolveClaudePluginUrl(resourceUrl: string): string {
  const url = new URL(resourceUrl)
  url.search = ''
  url.hash = ''
  url.pathname = `${url.pathname.replace(/\/$/, '')}/plugins/claude.zip`
  return url.href
}

/** Build a deterministic Claude plugin ZIP wired to the server's configured MCP resource URL. */
export async function buildClaudePluginArchive(
  options: BuildClaudePluginOptions,
): Promise<ClaudePluginArchive> {
  const source = await realpath(options.sourceDirectory ?? PLUGIN_SOURCE_DIRECTORY)
  const licensePath = options.licenseFile ?? PLUGIN_LICENSE_FILE
  const decoder = new TextDecoder()

  const [manifestBytes, mcpBytes, readmeBytes, licenseBytes] = await Promise.all([
    readContainedFile(source, './plugin.json'),
    readContainedFile(source, './mcp.json'),
    readContainedFile(source, './README.md'),
    readFile(licensePath).then((buf) => new Uint8Array(buf)),
  ])

  const manifest = v.parse(canonicalManifestSchema, JSON.parse(decoder.decode(manifestBytes)))
  const mcp = v.parse(canonicalMcpSchema, JSON.parse(decoder.decode(mcpBytes)))
  const presentation = manifest.extensions['com.openai'].interface

  const native: Record<string, unknown> = {}
  for (const field of metadataFields) {
    if (manifest[field] !== undefined) native[field] = manifest[field]
  }
  for (const [from, to] of presentationFieldMap) {
    if (presentation[from] !== undefined) native[to] = presentation[from]
  }

  const files: Record<string, Uint8Array> = {}
  if (presentation.logo !== undefined) {
    const iconName = basename(presentation.logo)
    native.icon = `./assets/${iconName}`
    files[`assets/${iconName}`] = await readContainedFile(source, presentation.logo)
  }

  const servers: Record<string, unknown> = {}
  for (const [name, entry] of Object.entries(mcp.mcpServers)) {
    const url = buildPluginServerUrl(options.resourceUrl, entry.url)
    servers[name] = entry.headers
      ? { type: 'http', url, headers: entry.headers }
      : { type: 'http', url }
  }

  await collectSkills(source, files)

  files['.claude-plugin/plugin.json'] = jsonBytes(native)
  files['.mcp.json'] = jsonBytes({ mcpServers: servers })
  files['README.md'] = readmeBytes
  files.LICENSE = licenseBytes

  return {
    version: manifest.version,
    filename: `tqx-claude-v${manifest.version}.zip`,
    bytes: createDeterministicZip(files),
  }
}
