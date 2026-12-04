import { createApp } from './app'
import { readReportHtml } from './apps/qube/backtest/resource'
import { loadMcpConfig } from './config'
import { buildPluginArchives } from './plugin-archives'
import { getDefaultPluginSkills } from './skills'
import { getLogger } from './utils/logger'

const config = loadMcpConfig()
const [skills, plugins] = await Promise.all([getDefaultPluginSkills(), buildPluginArchives(config)])
const app = createApp({ config, skills, plugins })
if (process.env.TQX_MCP_RESEARCH_BASE_URL !== undefined) await readReportHtml()

getLogger('server').info({
  event: 'mcp.config_loaded',
  resourceUrl: config.resourceUrl,
  issuer: config.issuer,
  allowedOriginCount: config.allowedOrigins.length,
  skillCount: skills.entries.length,
  pluginName: config.pluginName,
  pluginVersion: plugins.claude.version,
  claudePluginBytes: plugins.claude.bytes.byteLength,
  antigravityPluginBytes: plugins.antigravity.bytes.byteLength,
  chatgptPluginBytes: plugins.chatgpt.bytes.byteLength,
})

export default {
  hostname: process.env.TQX_MCP_BIND_HOST ?? '127.0.0.1',
  port: 61102,
  fetch: app.fetch,
}
