# TQX MCP in Claude Desktop or Claude on the web

## Recommended: Upload the TQX Claude plugin ZIP

This server hosts a version-matched Claude plugin ZIP pre-configured for `{{MCP_URL}}`
with bundled TQX skills (`tqx-setup`, `tqx-trading`, `tqx-research`, `tqx-data`):

- Download URL: [tqx-claude.zip]({{CLAUDE_PLUGIN_URL}})

1. Download [tqx-claude.zip]({{CLAUDE_PLUGIN_URL}}).
2. In Claude, open **Customize → Plugins → + → Upload plugin** (or Claude's plugin
   upload dialog) and upload the downloaded ZIP.
3. Enable the TQX plugin and click **Connect** to open the TQX OAuth consent page in
   your browser. Sign in to TQX and approve access. If Claude prompts for sign-in on
   first use, follow that prompt.
4. Enable TQX in the conversation and verify it.

## Fallback: Add as a custom connector

If plugin upload is unavailable in your Claude plan or workspace (or you only want the
remote MCP URL):

1. In Claude, open **Customize → Connectors → + Add → Add custom connector**.
2. Enter `tqx` as the name and `{{MCP_URL}}` as the remote MCP server URL.
3. Add the connector and click **Connect** to start OAuth in your browser and approve
   access.
4. Enable the TQX connector in the conversation and verify it.

## Notes for assistants

For Team and Enterprise workspaces, the workspace owner may need to enable plugins or
add the connector for the organization first. If the current conversation cannot access
plugin or connector settings directly, explain in one sentence where setup paused and
give **only the next step**—start with the clickable [tqx-claude.zip]({{CLAUDE_PLUGIN_URL}})
download link and where to upload it (mentioning **Customize → Connectors** briefly as
a fallback if Plugins upload is not shown), then wait for the user before continuing.
Never ask the user for an API key, callback URL, or token.

[Verification](../setup.md#authorize-and-verify) · [Claude custom connector docs](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
