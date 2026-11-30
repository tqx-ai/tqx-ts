import { readFileSync } from 'node:fs'
import { posix } from 'node:path'

import {
  assertSeparateOutput,
  checkPluginDistribution,
  collectSkillFiles,
  collectStreamableHttpServers,
  jsonBytes,
  loadCanonicalPluginSource,
  objectValue,
  readSourceFile,
  stringValue,
  writePluginDistribution,
  type PluginDistributionOptions,
  type PluginFiles,
} from './plugin-distribution'

export function buildChatgptPlugin(options: PluginDistributionOptions): string {
  assertSeparateOutput(options, 'ChatGPT')
  return writePluginDistribution(options, createChatgptPluginFiles(options))
}

export function checkChatgptPlugin(options: PluginDistributionOptions): void {
  assertSeparateOutput(options, 'ChatGPT')
  checkPluginDistribution(
    options,
    createChatgptPluginFiles(options),
    'ChatGPT',
    'bun run plugin:chatgpt:build',
  )
}

function createChatgptPluginFiles(options: PluginDistributionOptions): PluginFiles {
  const { source, manifest, mcp } = loadCanonicalPluginSource(options.sourceDirectory, 'ChatGPT')
  const extensions = objectValue(manifest.extensions, 'extensions')
  const openai = objectValue(extensions['com.openai'], 'com.openai')
  const presentation = objectValue(openai.interface, 'com.openai.interface')
  collectStreamableHttpServers(mcp, 'ChatGPT', ({ url, headers }) => ({ url, headers }))

  const files: PluginFiles = {
    'plugin.json': jsonBytes(manifest),
    'mcp.json': jsonBytes(mcp),
    'README.md': readSourceFile(source, './README.md'),
    LICENSE: readFileSync(options.licenseFile),
  }
  collectSkillFiles(source, files, 'ChatGPT')

  if (openai.onboardingSkill !== undefined) {
    const skill = stringValue(openai.onboardingSkill, 'onboardingSkill')
    if (!/^\.\/skills\/[^/]+\/SKILL\.md$/.test(skill) || !Object.hasOwn(files, skill.slice(2))) {
      throw new Error(`ChatGPT onboardingSkill must reference a packaged skill: ${skill}`)
    }
  }

  for (const field of ['composerIcon', 'composerIconDark', 'logo', 'logoDark']) {
    if (presentation[field] === undefined) continue
    const path = stringValue(presentation[field], field)
    const archivePath = path.slice(2)
    const inAssets = path.startsWith('./com.openai/assets/') || path.startsWith('./assets/')
    if (!inAssets || path.includes('\\') || posix.normalize(path) !== archivePath) {
      throw new Error(`ChatGPT ${field} must use a normalized plugin-relative path: ${path}`)
    }
    files[archivePath] = readSourceFile(source, path)
  }

  return files
}
