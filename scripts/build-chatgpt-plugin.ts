import { relative, resolve } from 'node:path'

import { buildChatgptPlugin } from './lib/chatgpt-plugin'

const root = resolve(import.meta.dirname, '..')
const archive = buildChatgptPlugin({
  sourceDirectory: resolve(root, 'plugins/agent-plugin'),
  outputDirectory: resolve(root, 'dist/chatgpt-plugin'),
  licenseFile: resolve(root, 'LICENSE'),
})
process.stdout.write(`ok - Built ChatGPT plugin directory and ${relative(root, archive)}\n`)
