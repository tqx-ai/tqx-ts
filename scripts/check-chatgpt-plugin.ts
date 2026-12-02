import { resolve } from 'node:path'

import { checkChatgptPlugin } from './lib/chatgpt-plugin'

const root = resolve(import.meta.dirname, '..')
checkChatgptPlugin({
  sourceDirectory: resolve(root, 'plugins/agent-plugin'),
  outputDirectory: resolve(root, 'dist/chatgpt-plugin'),
  licenseFile: resolve(root, 'LICENSE'),
})
process.stdout.write('ok - ChatGPT plugin directory and ZIP match the canonical sources\n')
