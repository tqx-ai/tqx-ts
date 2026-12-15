import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { collectSkillFiles, readTree, type PluginFiles } from './plugin-distribution'

/**
 * Skills that the Agent Plugin owns and this bundle reuses at build time.
 * `tqx-setup` is intentionally absent: DSH has no interactive OAuth flow, so the
 * bundle ships its own credential-reference version as `tqx-dsh-setup`.
 */
const SHARED_SKILLS = ['tqx-data', 'tqx-research', 'tqx-trading'] as const

/**
 * Rewrites applied to copied skills so their cross-links stay inside this
 * bundle. The Agent Plugin names its setup Skill `tqx-setup`; here that name is
 * taken by a different Skill, so the copies must point at `tqx-dsh-setup`.
 */
const REFERENCE_REWRITES: readonly (readonly [RegExp, string])[] = [
  [/\[tqx-setup\]\(\.\.\/tqx-setup\/SKILL\.md\)/g, '[tqx-dsh-setup](../tqx-dsh-setup/SKILL.md)'],
  [/\.\.\/tqx-setup\/SKILL\.md/g, '../tqx-dsh-setup/SKILL.md'],
  [/`tqx-setup`/g, '`tqx-dsh-setup`'],
]

/** Source-only material that must not ship in the published bundle. */
const EXCLUDED_SEGMENTS = new Set(['tests'])

export interface DshPluginSources {
  /** Canonical Agent Plugins package that owns the shared skills. */
  agentPluginDirectory: string
  /** This bundle's own source directory. */
  bundleDirectory: string
  /** Repository LICENSE file shipped with every published package. */
  licenseFile: string
}

/**
 * Apply the bundle's reference rewrites to one copied Markdown file.
 * @param path - path inside the package.
 * @param content - the Agent Plugin's file contents.
 * @returns the bytes to publish.
 */
function rewriteSharedFile(path: string, content: Uint8Array): Uint8Array {
  if (!path.endsWith('.md')) return content
  let text = new TextDecoder().decode(content)
  for (const [pattern, replacement] of REFERENCE_REWRITES) text = text.replace(pattern, replacement)
  return new TextEncoder().encode(text)
}

/**
 * Collect every file the published DeepSeek Harness bundle contains.
 *
 * The bundle directory owns the DSH-only files (manifest, patch, Host plugin,
 * locale, docs, icon, and its own skills). The shared TQX skills are read from
 * the Agent Plugin at build time, so the two packages never hold divergent
 * copies and the published tarball is self-contained.
 * @param sources - absolute source directories.
 * @returns file contents keyed by their path inside the package.
 */
export function collectDshPluginFiles(sources: DshPluginSources): PluginFiles {
  const files: PluginFiles = {}
  readTree(sources.bundleDirectory, '', files, true)
  files['index.js'] = execFileSync('bun', [
    'build',
    '--no-bundle',
    '--target=node',
    '--format=esm',
    resolve(sources.bundleDirectory, 'index.ts'),
  ])
  delete files['index.ts']

  const shared: PluginFiles = {}
  collectSkillFiles(sources.agentPluginDirectory, shared, 'Agent Plugin')
  for (const skill of SHARED_SKILLS) {
    const prefix = `skills/${skill}/`
    const entries = Object.entries(shared).filter(
      ([path]) => path.startsWith(prefix) && !EXCLUDED_SEGMENTS.has(path.split('/')[2] ?? ''),
    )
    if (entries.length === 0) {
      throw new Error(`Agent Plugin is missing the shared skill ${skill}`)
    }
    for (const [path, content] of entries) {
      if (files[path] !== undefined) {
        throw new Error(
          `The bundle already ships ${path}; remove it from the bundle or the shared skill list`,
        )
      }
      files[path] = rewriteSharedFile(path, content)
    }
  }
  files['skills/LICENSE.agent-plugin'] = readFileSync(
    resolve(sources.agentPluginDirectory, 'LICENSE'),
  )
  files.LICENSE = readFileSync(sources.licenseFile)
  return files
}

/** Resolve the bundle source directories and license from the workspace root. */
export function dshPluginSources(root: string): DshPluginSources {
  return {
    agentPluginDirectory: resolve(root, 'plugins/agent-plugin'),
    bundleDirectory: resolve(root, 'plugins/dsh-plugin'),
    licenseFile: resolve(root, 'LICENSE'),
  }
}
