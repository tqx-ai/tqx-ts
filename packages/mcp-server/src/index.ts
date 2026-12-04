import { createApp } from './app'
import { readReportHtml } from './apps/qube/backtest/resource'
import { buildClaudePluginArchive } from './claude-plugin'
import { loadMcpConfig } from './config'
import { getDefaultPluginSkills } from './skills'
import { getLogger } from './utils/logger'

const config = loadMcpConfig()
const [skills, claudePlugin] = await Promise.all([
  getDefaultPluginSkills(),
  buildClaudePluginArchive({ resourceUrl: config.resourceUrl }),
])
const app = createApp({ config, skills, claudePlugin })
if (process.env.TQX_MCP_RESEARCH_BASE_URL !== undefined) await readReportHtml()

getLogger('server').info({
  event: 'mcp.config_loaded',
  resourceUrl: config.resourceUrl,
  issuer: config.issuer,
  allowedOriginCount: config.allowedOrigins.length,
  skillCount: skills.entries.length,
  claudePluginVersion: claudePlugin.version,
  claudePluginBytes: claudePlugin.bytes.byteLength,
})

export default {
  hostname: process.env.TQX_MCP_BIND_HOST ?? '127.0.0.1',
  port: 61102,
  fetch: app.fetch,
}
