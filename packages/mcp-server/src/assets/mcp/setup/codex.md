# TQX MCP in Codex

In the Codex app, open Settings → MCP Servers and add a Streamable HTTP server named
`tqx` with URL `{{MCP_URL}}`. Use the connection's sign-in control if prompted.

If you already have the Codex CLI, you can register the server from a terminal on
the machine where Codex runs:

```sh
codex mcp add tqx --url {{MCP_SHELL_URL}}
```

The add command may start OAuth. If the connection is already configured and needs
authorization, or adding it did not start sign-in, run:

```sh
codex mcp login tqx
```

Use the configured server name if it differs from `tqx`. Complete the client's
OAuth flow in your browser. If the current conversation does not pick up the new
connection, start a new Codex conversation to verify it.

[Verification and CLI migration](../setup.md#authorize-and-verify) · [Codex MCP docs](https://developers.openai.com/codex/mcp)
