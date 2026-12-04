/**
 * TQX skill provider for DeepSeek Harness.
 *
 * Registers the skills/ directory shipped beside this file as one provider on
 * ctx.skills, so the bundle's SKILL.md folders become model-visible skills
 * without copying anything into the user's own skill roots. The provider reads
 * each SKILL.md from disk on demand, so editing a bundled skill takes effect in
 * later turns; the catalog itself is recomputed on every list.
 *
 * No third-party package is imported: this module must load inside a profile
 * that has no dependencies of its own beyond the DeepSeek Harness runtime.
 */

import { readdir, readFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

interface SkillSummary {
  name: string
  description: string
  invocation: { modelInvocable: boolean; userInvocable: boolean }
  provider: string
  source: 'bundled'
  resourceBase: { kind: 'directory'; path: string }
}

interface SkillCandidate extends SkillSummary {
  rank: number
  locator: string
}

interface SkillDefinition extends SkillSummary {
  content: string
  metadata: Record<string, string>
}

export interface SkillProvider {
  name: string
  list(options?: { signal?: AbortSignal }): Promise<{
    candidates: SkillCandidate[]
    complete: boolean
  }>
  get(candidate: SkillCandidate): Promise<SkillDefinition | undefined>
}

interface PluginContext {
  skills: { registerProvider(factory: () => SkillProvider): void }
}

/** Origin bucket for a packaged skill; the same value dsh-skill uses for bundled roots. */
const BUNDLED_SKILL_RANK = 600
const SKILL_PROVIDER_NAME = 'tqx-bundle'

/** Cordis plugin identity. */
export const name = 'tqx-skills'

/** Skill registry this plugin contributes to. */
export const inject = ['skills']

/**
 * Read the leading YAML frontmatter of a SKILL.md.
 * Supports the single-line `key: value` pairs the bundled skills use.
 * @param raw - the file contents.
 * @returns the frontmatter fields and the body after the closing delimiter.
 */
function parseSkillDocument(raw: string): { fields: Map<string, string>; body: string } {
  const normalized = raw.replace(/\r\n/g, '\n')
  if (!normalized.startsWith('---\n')) throw new Error('missing YAML frontmatter')
  const close = normalized.indexOf('\n---', 3)
  if (close < 0) throw new Error('unterminated YAML frontmatter')
  const fields = new Map<string, string>()
  for (const line of normalized.slice(4, close).split('\n')) {
    const at = line.indexOf(':')
    if (at < 1) continue
    const key = line.slice(0, at).trim()
    let value = line.slice(at + 1).trim()
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1)
    else if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1)
    if (key !== '') fields.set(key, value)
  }
  let body = normalized.slice(close + 4)
  if (body.startsWith('\n')) body = body.slice(1)
  return { fields, body: body.trim() }
}

/**
 * List the skill directories that contain a SKILL.md.
 * @param root - absolute skills directory.
 * @returns the directory names, sorted for a stable catalog.
 */
async function skillDirectories(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true })
  return entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .toSorted()
}

/**
 * Build one catalog entry from a skill directory.
 * @param root - absolute skills directory.
 * @param skillName - directory name, which is also the skill name.
 * @returns the candidate, or undefined when the file is absent or unusable.
 */
async function readCandidate(root: string, skillName: string): Promise<SkillCandidate | undefined> {
  const directory = join(root, skillName)
  const locator = join(directory, 'SKILL.md')
  let raw: string
  try {
    raw = await readFile(locator, 'utf8')
  } catch {
    return undefined
  }
  let parsed: ReturnType<typeof parseSkillDocument>
  try {
    parsed = parseSkillDocument(raw)
  } catch {
    return undefined
  }
  const declared = parsed.fields.get('name')
  const description = parsed.fields.get('description')
  if (declared !== undefined && declared !== skillName) return undefined
  if (description === undefined || description === '') return undefined
  return {
    name: skillName,
    description,
    invocation: { modelInvocable: true, userInvocable: true },
    provider: SKILL_PROVIDER_NAME,
    source: 'bundled',
    rank: BUNDLED_SKILL_RANK,
    resourceBase: { kind: 'directory', path: directory.split(sep).join('/') },
    locator,
  }
}

/**
 * Register the skill provider for this bundle.
 * @param ctx - the plugin context; `skills` is injected.
 */
export function apply(ctx: PluginContext): void {
  const root = fileURLToPath(new URL('./skills/', import.meta.url))

  ctx.skills.registerProvider(() => ({
    name: SKILL_PROVIDER_NAME,
    async list(options) {
      const names = await skillDirectories(root)
      if (options?.signal?.aborted === true) throw options.signal.reason
      const read = await Promise.all(names.map((skillName) => readCandidate(root, skillName)))
      const candidates = read.filter((candidate) => candidate !== undefined)
      // A missing or malformed file may be a mid-edit state, so the catalog
      // reports itself incomplete and the registry keeps no cached snapshot.
      return { candidates, complete: candidates.length === read.length }
    },
    async get(candidate) {
      const { rank: _rank, locator: _locator, ...summary } = candidate
      let raw: string
      try {
        raw = await readFile(candidate.locator, 'utf8')
      } catch {
        return undefined
      }
      let parsed: ReturnType<typeof parseSkillDocument>
      try {
        parsed = parseSkillDocument(raw)
      } catch {
        return undefined
      }
      return { ...summary, content: parsed.body, metadata: Object.fromEntries(parsed.fields) }
    },
  }))
}
