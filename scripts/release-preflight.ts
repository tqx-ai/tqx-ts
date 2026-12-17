import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const rootPackageJson = readJson(resolve(root, 'package.json'))
const lernaJson = readJson(resolve(root, 'lerna.json'))
const sdkPackageJson = readJson(resolve(root, 'packages/sdk/package.json'))
const cliPackageJson = readJson(resolve(root, 'packages/cli/package.json'))
const agentPluginManifest = readJson(resolve(root, 'plugins/agent-plugin/plugin.json'))
const grokPluginManifest = readJson(resolve(root, 'plugins/grok-plugin/.grok-plugin/plugin.json'))
const dshPluginManifest = readJson(resolve(root, 'plugins/dsh-plugin/package.json'))
const expectedVersion = rootPackageJson.version

const versions = new Map([
  ['package.json', rootPackageJson.version],
  ['lerna.json', lernaJson.version],
  ['packages/sdk/package.json', sdkPackageJson.version],
  ['packages/cli/package.json', cliPackageJson.version],
  ['plugins/agent-plugin/plugin.json', agentPluginManifest.version],
  ['plugins/grok-plugin/.grok-plugin/plugin.json', grokPluginManifest.version],
  ['plugins/dsh-plugin/package.json', dshPluginManifest.version],
])

for (const [file, version] of versions) {
  if (version !== expectedVersion) {
    throw new Error(`${file} has version ${version}; expected ${expectedVersion}`)
  }
}
process.stdout.write(`ok - All workspace versions are ${expectedVersion}\n`)

for (const [name, packageJson] of [
  ['root', rootPackageJson],
  ['SDK', sdkPackageJson],
  ['CLI', cliPackageJson],
  ['DSH plugin', dshPluginManifest],
] as const) {
  if (packageJson.license !== 'GPL-3.0-only') {
    throw new Error(`${name} package license must be GPL-3.0-only`)
  }
}
if (agentPluginManifest.license !== 'MIT') throw new Error('Agent Plugin license must be MIT')
process.stdout.write('ok - Agent Plugin is MIT and workspace packages are GPL-3.0-only\n')

if (cliPackageJson.devDependencies?.['@tqx-ai/sdk'] !== 'workspace:*') {
  throw new Error('CLI must use workspace:* for its local SDK dev dependency')
}
for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies'] as const) {
  if (cliPackageJson[field] && '@tqx-ai/sdk' in cliPackageJson[field]) {
    throw new Error(`CLI must not publish the bundled SDK in ${field}`)
  }
}
process.stdout.write(
  'ok - CLI bundles the workspace SDK without publishing it as a runtime dependency\n',
)

for (const key of [
  'TQX_BUILD_BASE_URL',
  'TQX_BUILD_TRADING_BASE_URL',
  'TQX_BUILD_GET_API_KEY_URL',
]) {
  const value = process.env[key]?.trim()
  if (!value) throw new Error(`${key} is required for a production release`)

  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error(`${key} must be an absolute URL`)
  }
  if (url.protocol !== 'https:') throw new Error(`${key} must use HTTPS`)
  if (
    key === 'TQX_BUILD_BASE_URL' &&
    (!/^\/(tqxApi\/?)?$/.test(url.pathname) || url.search || url.hash)
  ) {
    throw new Error(`${key} must be an HTTPS origin or use the legacy /tqxApi path`)
  }
}
process.stdout.write('ok - Production URLs are configured with HTTPS\n')

const changelog = readFileSync(resolve(root, 'CHANGELOG.md'), 'utf8')
if (!changelog.includes(`## ${expectedVersion}`)) {
  throw new Error(`CHANGELOG.md is missing a ${expectedVersion} release section`)
}
process.stdout.write(`ok - CHANGELOG includes ${expectedVersion}\n`)

function readJson(path: string): PackageJson {
  return JSON.parse(readFileSync(path, 'utf8')) as PackageJson
}

interface PackageJson {
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  license?: string
  optionalDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  version: string
}
