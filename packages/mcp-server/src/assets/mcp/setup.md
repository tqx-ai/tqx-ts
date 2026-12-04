# Connect to TQX MCP

- Name: `tqx`
- MCP server URL: `{{MCP_URL}}`
- Transport: Streamable HTTP
- Sign-in: TQX account via OAuth in the browser. No API key or CLI installation required.
- Claude plugin ZIP (same-origin, pre-configured for this server + bundled TQX skills): `{{CLAUDE_PLUGIN_URL}}`
- Antigravity plugin ZIP: `{{ANTIGRAVITY_PLUGIN_URL}}`
- ChatGPT plugin ZIP: `{{CHATGPT_PLUGIN_URL}}`

Pick the section for the current client below and act directly—do not guess commands,
do not ask for an API key, and do not skip OAuth.

## Quick setup by client

### Codex app or CLI

- Check for an existing server pointing to `{{MCP_URL}}` and reuse its configured name.
- **Codex CLI** (run directly when you have a local terminal):
  ```sh
  codex mcp add tqx --url {{MCP_SHELL_URL}}
  codex mcp login tqx
  ```
  Keep the local browser launch enabled (do not pass `--no-browser`), keep the process
  alive for the callback, and share any printed authorization URL only as a fallback.
  If authorization fails with a CIMD metadata error, retry with
  `codex mcp login tqx --oauth-client-registration dcr`.
- **Codex app UI**: **Settings → MCP Servers** → add Streamable HTTP server `tqx`
  with URL `{{MCP_URL}}` → sign in.
- Full guide: [Codex app or CLI](./setup/codex.md)

### Claude Code

- Check existing connections first (`claude mcp list`) and reuse any server already
  pointing to `{{MCP_URL}}` (even under another name).
- Otherwise register from a local terminal:
  ```sh
  claude mcp add --transport http --scope user tqx {{MCP_SHELL_URL}}
  ```
- **Always run OAuth login next**—`claude mcp list` / `claude mcp get` can show
  `Connected` before OAuth because tool discovery is public:
  ```sh
  claude mcp login tqx
  ```
  Use the reused server name if it differs from `tqx`. Do **not** pass `--no-browser`
  unless running in a headless/SSH environment with no local browser. Keep the process
  waiting for the callback and include any printed authorization URL only as a clickable
  fallback.
- Full guide (including CIMD → DCR fallback and optional plugin ZIP): [Claude Code](./setup/claude-code.md)

### Claude Desktop or Claude on the web

- **Recommended (one-step MCP + bundled TQX skills)**:
  1. Download [tqx-claude.zip]({{CLAUDE_PLUGIN_URL}}) (hosted by this server and
     pre-configured for `{{MCP_URL}}`).
  2. In Claude, open **Customize → Plugins → + → Upload plugin** and upload the ZIP.
  3. Enable TQX and click **Connect** to open the TQX OAuth consent page in the browser.
- **Fallback (if plugin upload is unavailable in the user's UI or workspace)**:
  Open **Customize → Connectors → + Add → Add custom connector**, enter name `tqx` and
  URL `{{MCP_URL}}`, click **Add**, then click **Connect** to open OAuth.
- If the current chat cannot configure Claude directly, explain in one sentence where
  setup paused and give **only the immediate next action** (start with the clickable
  `{{CLAUDE_PLUGIN_URL}}` link and **Customize → Plugins**, mentioning the custom
  connector fallback briefly if Plugins upload is unavailable).
- Full guide: [Claude Desktop or Claude on the web](./setup/claude-desktop.md)

### Antigravity

- Download [tqx-antigravity.zip]({{ANTIGRAVITY_PLUGIN_URL}}). It includes the TQX skills
  and the MCP configuration for `{{MCP_URL}}`.
- With the Antigravity CLI, extract the ZIP and install the local plugin:

  ```sh
  curl -fsSL {{ANTIGRAVITY_PLUGIN_SHELL_URL}} -o tqx-antigravity.zip
  unzip -q tqx-antigravity.zip -d tqx-antigravity-plugin
  agy plugin install ./tqx-antigravity-plugin
  ```

- In the Antigravity app, place the extracted plugin directory in `.agents/plugins/`
  at the workspace root. Connect to TQX and complete OAuth in the browser.
- [Antigravity plugin guide](https://antigravity.google/docs/plugins.md)

### ChatGPT Work

- Download [tqx-chatgpt.zip]({{CHATGPT_PLUGIN_URL}}). It includes the TQX skills
  and the MCP configuration for `{{MCP_URL}}`.
- Open **Customize → Plugins → Add plugin**, upload the ZIP, then connect TQX
  and complete OAuth in the browser.

### Other clients

- Open the client's remote MCP or connector settings, add a Streamable HTTP server named
  `tqx` with URL `{{MCP_URL}}` and OAuth sign-in, then start authorization in the browser.
- Full guide: [Other clients](./setup/generic.md)

## Authorize and verify

1. Reuse an existing TQX connection for `{{MCP_URL}}` when possible. Use the current
   client's setup controls or supported commands to configure it and start OAuth. If the
   user needs to act, briefly explain where setup paused and give only the next action.
   Prefer the client UI when no local terminal is available; if a step requires a
   terminal, give one command and wait for the user to finish before continuing.
2. Have the user approve access in their browser. Prefer letting the client open the
   local browser directly instead of disabling browser launch (use headless/no-browser
   flags only when no local browser is available). Use the client's default OAuth
   registration (CIMD when supported) first; only if authorization fails with a CIMD
   error such as `invalid_client_metadata`, `CIMD must return JSON`, or
   `CIMD fetch failed`, fall back to Dynamic Client Registration (DCR) per the client
   guide. If the client also outputs the authorization URL for this attempt, include it
   as a clickable fallback link in case the browser did not open. Keep that attempt
   waiting for the callback. Offer an **Authorized** button if the interface supports
   it, or ask the user to reply **Authorized**. Verify after the callback. Never ask
   the user to paste callback URLs or tokens into chat—they belong in the client.
3. Verify in the target client. For example, call the read-only `tqx_research_explore`
   with `{}`. Follow any sign-in prompt and verify again after consent. A successful
   authenticated `resources/list` in the target client also verifies authorization.
   Tool discovery is public, so a visible tool list or pre-auth "Connected" status
   alone only confirms discovery. If the current session has not loaded the newly added
   tools yet, report that explicitly and ask the user to start a new session to verify.
