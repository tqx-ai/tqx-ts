import { isUtf8 } from 'node:buffer'
import { lstat, readdir, readFile, realpath } from 'node:fs/promises'
import { basename, isAbsolute, posix, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as v from 'valibot'

import { DEFAULT_PLUGIN_NAME } from './config'
import { DEFAULT_WEB_BASE_URL } from './utils/config'
import { createDeterministicZip } from './utils/zip'

export const PLUGIN_SOURCE_DIRECTORY = fileURLToPath(
  new URL('../../../plugins/agent-plugin', import.meta.url),
)
export const PLUGIN_LICENSE_FILE = resolve(PLUGIN_SOURCE_DIRECTORY, 'LICENSE')
const ANTIGRAVITY_SCHEMA_URL = 'https://antigravity.google/schemas/v1/plugin.json'
const ANTIGRAVITY_PLUGIN_NAME = 'tqx'
const ANTIGRAVITY_DESCRIPTION =
  'Research Hong Kong and US equities with TQX. Build factors, run Qube backtests, inspect balances and positions, and trade with delegated authority.'
export const PLUGIN_ROUTES = {
  claude: '/mcp/plugins/claude.zip',
  antigravity: '/mcp/plugins/antigravity.zip',
  chatgpt: '/mcp/plugins/chatgpt.zip',
} as const

export type PluginTarget = keyof typeof PLUGIN_ROUTES

export interface PluginArchive {
  readonly version: string
  readonly filename: string
  readonly bytes: Uint8Array
}

interface BuildPluginOptions {
  readonly resourceUrl: string
  readonly pluginName?: string
  readonly displayName?: string
  readonly webBaseUrl?: string
  readonly sourceDirectory?: string
  readonly licenseFile?: string
}

const nonEmptyString = v.pipe(v.string(), v.trim(), v.nonEmpty())

const openAiInterfaceSchema = v.looseObject({
  displayName: v.optional(nonEmptyString),
  shortDescription: v.optional(nonEmptyString),
  longDescription: v.optional(nonEmptyString),
  supportURL: v.optional(nonEmptyString),
  privacyPolicyURL: v.optional(nonEmptyString),
  termsOfServiceURL: v.optional(nonEmptyString),
  composerIcon: v.optional(nonEmptyString),
  composerIconDark: v.optional(nonEmptyString),
  logo: v.optional(nonEmptyString),
  logoDark: v.optional(nonEmptyString),
  defaultPrompt: v.optional(v.array(nonEmptyString)),
})

const canonicalManifestSchema = v.looseObject({
  $schema: v.literal('https://agent-plugins.org/schemas/1.0.0/plugin.schema.json'),
  name: nonEmptyString,
  version: nonEmptyString,
  description: nonEmptyString,
  author: v.looseObject({
    name: nonEmptyString,
    url: v.optional(nonEmptyString),
  }),
  homepage: v.optional(nonEmptyString),
  repository: v.optional(nonEmptyString),
  license: v.optional(nonEmptyString),
  keywords: v.optional(v.array(nonEmptyString)),
  extensions: v.looseObject({
    'com.openai': v.looseObject({
      onboardingSkill: v.optional(nonEmptyString),
      interface: openAiInterfaceSchema,
    }),
  }),
})

const mcpServerEntrySchema = v.looseObject({
  type: v.literal('streamable-http'),
  url: nonEmptyString,
  headers: v.optional(v.record(v.string(), nonEmptyString)),
})

const canonicalMcpSchema = v.looseObject({
  $schema: v.literal('https://agent-plugins.org/schemas/1.0.0/mcp.schema.json'),
  mcpServers: v.record(nonEmptyString, mcpServerEntrySchema),
})

const claudeMetadataFields = [
  'name',
  'version',
  'description',
  'author',
  'homepage',
  'repository',
  'license',
  'keywords',
] as const

const claudePresentationFields = [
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

function zipPluginFiles(
  files: Record<string, Uint8Array>,
  pluginName: string,
  links: ReadonlyMap<string, string>,
): Uint8Array {
  const escapedLinks = [...links.keys()].map((url) => url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const linkPattern = new RegExp(
    '(?:' + escapedLinks.join('|') + ')(?=$|[/?#\\s"\'<>\\x60)\\]])',
    'g',
  )
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true })
  const encoder = new TextEncoder()
  for (const [path, bytes] of Object.entries(files)) {
    if (bytes.includes(0) || !isUtf8(bytes)) continue
    const text = decoder.decode(bytes)
    let updated = text.replaceAll(DEFAULT_PLUGIN_NAME, pluginName)
    if (path.endsWith('.md') || path.endsWith('plugin.json')) {
      updated = updated.replaceAll(linkPattern, (url) => links.get(url)!)
    }
    if (updated !== text) files[path] = encoder.encode(updated)
  }
  return createDeterministicZip(files)
}

function buildPluginServerUrl(resourceUrl: string, canonical: URL): string {
  if (
    canonical.protocol !== 'https:' ||
    canonical.username ||
    canonical.password ||
    canonical.hash
  ) {
    throw new Error(`Canonical MCP server URL must be HTTPS without credentials: ${canonical.href}`)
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

/** Resolve the download URL alongside the public MCP endpoint. */
export function resolvePluginUrl(resourceUrl: string, target: PluginTarget): string {
  const url = new URL(resourceUrl)
  url.search = ''
  url.hash = ''
  url.pathname = `${url.pathname.replace(/\/$/, '')}/plugins/${target}.zip`
  return url.href
}

/** Build the hosted plugin ZIPs from one snapshot of the portable source. */
export async function buildPluginArchives(
  options: BuildPluginOptions,
): Promise<Record<PluginTarget, PluginArchive>> {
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
  const { interface: presentation, onboardingSkill } = manifest.extensions['com.openai']
  const pluginName = options.pluginName ?? DEFAULT_PLUGIN_NAME
  const displayName = options.displayName
  if (displayName !== undefined && displayName !== presentation.displayName) {
    presentation.displayName = displayName
    presentation.shortDescription = presentation.shortDescription?.replace(
      'with TQX',
      () => `with ${displayName}`,
    )
    presentation.longDescription = presentation.longDescription?.replace(
      'your TQX account',
      () => `your ${displayName} account`,
    )
  }

  const claudeManifest: Record<string, unknown> = {}
  for (const field of claudeMetadataFields) {
    if (manifest[field] !== undefined) claudeManifest[field] = manifest[field]
  }
  for (const [from, to] of claudePresentationFields) {
    if (presentation[from] !== undefined) claudeManifest[to] = presentation[from]
  }

  const antigravityDescription =
    displayName !== undefined && displayName !== 'TQX'
      ? ANTIGRAVITY_DESCRIPTION.replace('with TQX.', () => `with ${displayName}.`)
      : ANTIGRAVITY_DESCRIPTION
  const antigravityKeywords = manifest.keywords?.map((keyword) => keyword.toLowerCase())
  const antigravityManifest: Record<string, unknown> = {
    $schema: ANTIGRAVITY_SCHEMA_URL,
    name: pluginName === DEFAULT_PLUGIN_NAME ? ANTIGRAVITY_PLUGIN_NAME : pluginName,
    version: manifest.version,
    description: antigravityDescription,
    displayName: presentation.displayName,
    author: { name: manifest.author.name, url: manifest.author.url },
    homepage: manifest.homepage,
    repository: manifest.repository,
    ...(manifest.license !== undefined ? { license: manifest.license } : {}),
    ...(antigravityKeywords?.length ? { keywords: [...new Set(antigravityKeywords)] } : {}),
  }
  const suggestedPrompts = presentation.defaultPrompt?.slice(0, 3)
  if (suggestedPrompts?.length) antigravityManifest.suggestedPrompts = suggestedPrompts

  const claudeServers: Record<string, unknown> = {}
  const antigravityServers: Record<string, unknown> = {}
  const chatgptServers: Record<string, unknown> = {}
  const links = new Map<string, string>()
  for (const [name, entry] of Object.entries(mcp.mcpServers)) {
    const canonical = new URL(entry.url)
    const url = buildPluginServerUrl(options.resourceUrl, canonical)
    claudeServers[name] = { type: 'http', url, headers: entry.headers }
    antigravityServers[name] = { url, headers: entry.headers }
    chatgptServers[name] = { ...entry, url }
    if (name === 'tqx') {
      canonical.search = ''
      links.set(canonical.href, options.resourceUrl)
    }
  }
  links.set(DEFAULT_WEB_BASE_URL, options.webBaseUrl ?? DEFAULT_WEB_BASE_URL)

  const sharedFiles: Record<string, Uint8Array> = {
    'README.md': readmeBytes,
    LICENSE: licenseBytes,
  }
  await collectSkills(source, sharedFiles)
  if (
    onboardingSkill !== undefined &&
    (!/^\.\/skills\/[^/]+\/SKILL\.md$/.test(onboardingSkill) ||
      !Object.hasOwn(sharedFiles, onboardingSkill.slice(2)))
  ) {
    throw new Error(`ChatGPT onboardingSkill must reference a packaged skill: ${onboardingSkill}`)
  }

  const assetPaths = new Set<string>()
  for (const field of ['composerIcon', 'composerIconDark', 'logo', 'logoDark'] as const) {
    const path = presentation[field]
    if (path === undefined) continue
    const archivePath = path.slice(2)
    const inAssets = path.startsWith('./com.openai/assets/') || path.startsWith('./assets/')
    if (!inAssets || path.includes('\\') || posix.normalize(path) !== archivePath) {
      throw new Error(`ChatGPT ${field} must use a normalized plugin-relative asset path: ${path}`)
    }
    assetPaths.add(path)
  }
  const chatgptAssets = Object.fromEntries(
    await Promise.all(
      [...assetPaths].map(async (path) => [path.slice(2), await readContainedFile(source, path)]),
    ),
  )

  const nativeFiles = Object.fromEntries(
    Object.entries(sharedFiles).filter(([path]) => !path.endsWith('/agents/openai.yaml')),
  )
  if (presentation.logo !== undefined) {
    const logoPath = `assets/${basename(presentation.logo)}`
    claudeManifest.icon = `./${logoPath}`
    antigravityManifest.logo = logoPath
    nativeFiles[logoPath] = chatgptAssets[presentation.logo.slice(2)]!
  }

  const version = manifest.version
  return {
    claude: {
      version,
      filename: `tqx-claude-v${version}.zip`,
      bytes: zipPluginFiles(
        {
          ...nativeFiles,
          '.claude-plugin/plugin.json': jsonBytes(claudeManifest),
          '.mcp.json': jsonBytes({ mcpServers: claudeServers }),
        },
        pluginName,
        links,
      ),
    },
    antigravity: {
      version,
      filename: `tqx-antigravity-v${version}.zip`,
      bytes: zipPluginFiles(
        {
          ...nativeFiles,
          'plugin.json': jsonBytes(antigravityManifest),
          'mcp_config.json': jsonBytes({ mcpServers: antigravityServers }),
        },
        pluginName,
        links,
      ),
    },
    chatgpt: {
      version,
      filename: `tqx-chatgpt-v${version}.zip`,
      bytes: zipPluginFiles(
        {
          ...sharedFiles,
          ...chatgptAssets,
          'plugin.json': jsonBytes({
            ...manifest,
            extensions: { 'com.openai': manifest.extensions['com.openai'] },
          }),
          'mcp.json': jsonBytes({ ...mcp, mcpServers: chatgptServers }),
        },
        pluginName,
        links,
      ),
    },
  }
}
