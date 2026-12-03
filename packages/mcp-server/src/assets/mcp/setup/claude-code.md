# TQX MCP in Claude Code

In a terminal where Claude Code already runs, add TQX for your user account:

```sh
claude mcp add --transport http --scope user tqx {{MCP_SHELL_URL}}
```

In Claude Code, open `/mcp`, select `tqx`, and follow the authentication prompt.
If `tqx` is already configured for this URL, use the existing connection.
If the active session has not loaded the new connection, restart the session and
open `/mcp` again.

[Verification and CLI migration](../setup.md#authorize-and-verify) · [Claude Code MCP docs](https://code.claude.com/docs/en/mcp)
