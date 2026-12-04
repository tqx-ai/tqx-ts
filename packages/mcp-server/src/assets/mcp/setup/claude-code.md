# TQX MCP in Claude Code

Use the existing connection if Claude Code already has a server for this URL.
Otherwise, register TQX from a local terminal. If the session requires the user
to register it, give this command as the next step and wait for them to finish.

```sh
claude mcp add --transport http --scope user tqx {{MCP_SHELL_URL}}
```

Use the configured connection name for sign-in. Note that `claude mcp list` and
`claude mcp get` can report `Connected` before OAuth because tool discovery is
public; do not skip login. If you can run a local terminal, run the command below
without `--no-browser` so Claude Code opens the user's browser directly while
waiting for the localhost callback. Keep the process alive until the user approves,
and include any printed authorization URL only as a fallback if the browser did not
open. Use `--no-browser` only in a remote/SSH or headless environment without a
local browser.

```sh
claude mcp login tqx
```

If the user needs to start sign-in manually, prefer the MCP UI. In the Claude Code
terminal UI, open `/mcp`, select the TQX connection, and follow the authentication
prompt. If that UI is unavailable, give `claude mcp login tqx` for their terminal.
If the current session does not load the connection after sign-in, start a new
session to verify it.

## Fallback to DCR if CIMD fails

Try the default login flow (CIMD) first. Only if browser authorization fails with a
CIMD metadata error (such as `invalid_client_metadata`, `CIMD must return JSON`, or
`CIMD fetch failed` — for example when the OAuth server cannot reach Claude's
metadata host from its egress region), fall back to Dynamic Client Registration
(DCR):

1. Discover `registration_endpoint` from the OAuth authorization server metadata
   (read `authorization_servers[0]` from `/.well-known/oauth-protected-resource` on
   the MCP server origin, then fetch `<issuer>/.well-known/oauth-authorization-server`).
2. `POST` to `registration_endpoint` with JSON body:

```json
{
  "client_name": "Claude Code",
  "redirect_uris": ["http://localhost/callback", "http://127.0.0.1/callback"],
  "token_endpoint_auth_method": "none"
}
```

Take the returned `client_id` (a `dcr_...` value). No fixed `--callback-port` is
required because TQX OAuth matches any loopback port per RFC 8252. 3. Replace the existing server entry with `--client-id` and start login again
without `--no-browser` (adjust the server name and `-s`/`--scope` if it differs
from `tqx` / `user`):

```sh
claude mcp remove tqx -s user
claude mcp add --transport http --scope user --client-id '<dcr_client_id>' tqx {{MCP_SHELL_URL}}
claude mcp login tqx
```

## Optional: Local Claude plugin ZIP (MCP + bundled skills)

For normal Claude Code setup, prefer `claude mcp add` + `claude mcp login tqx` above:
it persists across sessions, opens OAuth immediately, and receives remote TQX skills
from this server automatically. If you specifically want a local copy of the Claude
plugin bundle pre-configured for `{{MCP_URL}}`, download it from this server:

```sh
curl -fsSL {{CLAUDE_PLUGIN_SHELL_URL}} -o tqx-claude.zip
unzip -q tqx-claude.zip -d tqx-claude-plugin
claude --plugin-dir ./tqx-claude-plugin
```

`--plugin-dir` loads the plugin for that session only; inside that session, run `/mcp`
to complete OAuth sign-in.

## Optional: GitHub marketplace for production

The GitHub marketplace connects to production at `https://www.tqx.ai/mcp`.
For UAT or a self-hosted server, use the ZIP above for `{{MCP_URL}}`. To connect
to production, run this inside Claude Code 2.1.275 or later:

```text
/plugin install tqx-agent-plugin --marketplace tqx-ai/tqx-ts#main
```

[Verification](../setup.md#authorize-and-verify) · [Claude Code MCP docs](https://code.claude.com/docs/en/mcp)
