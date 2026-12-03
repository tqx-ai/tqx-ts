# TQX MCP in Claude Desktop or Claude on the web

1. In Claude, open **Customize → Connectors → + Add → Add custom connector**.
2. Enter `tqx` as the name and `{{MCP_URL}}` as the remote MCP server URL.
3. Add the connector and use **Connect** to start OAuth. Sign in to TQX and approve
   access in the browser. If Claude prompts for sign-in on first use, follow that prompt.
4. Enable the TQX connector in the conversation and verify it.

For Team and Enterprise workspaces, the workspace owner must first add the
connector for the organization. In the regular Claude chat, provide these manual
steps if the current conversation cannot access connector settings.

[Verification and CLI migration](../setup.md#authorize-and-verify) · [Claude custom connector docs](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
