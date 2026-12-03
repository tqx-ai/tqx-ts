# Connect to TQX MCP

- Name: `tqx`
- MCP server URL: `{{MCP_URL}}`
- Transport: Streamable HTTP
- Sign-in: TQX account via OAuth in the browser. No API key required.

Use the MCP settings or built-in commands of the client you want to connect.
Setup requires only that client and a browser for sign-in.

- [Codex app or CLI](./setup/codex.md)
- [Claude Code](./setup/claude-code.md)
- [Claude Desktop or Claude on the web](./setup/claude-desktop.md)
- [Other clients](./setup/generic.md)

## Authorize and verify

1. Reuse an existing TQX connection for this URL when possible. Use the current client's
   setup controls or supported commands to configure it and start OAuth. If the user
   needs to act, briefly explain where setup paused and give only the next action.
   Prefer the client UI. If this step requires a terminal, give one command and wait
   for the user to finish before continuing.
2. Have the user approve access in their browser. Prefer letting the client open the
   local browser directly instead of disabling browser launch (use headless/no-browser
   flags only when no local browser is available). Use the client's default OAuth
   registration (CIMD when supported) first; only if authorization fails with a CIMD
   error such as `invalid_client_metadata`, `CIMD must return JSON`, or
   `CIMD fetch failed`, fall back to Dynamic Client Registration (DCR) per the client
   guide. If the client also outputs the authorization URL for this attempt, include it
   as a clickable fallback link in case the browser did not open. Keep that attempt
   waiting for the callback. Offer an **Authorized** button if the interface supports
   it, or ask the user to reply **Authorized**. Verify after the callback. Callback
   URLs and tokens belong in the client.
3. Verify in the target client. For example, call the read-only `tqx_research_explore`
   with `{}`. Follow any sign-in prompt and verify again after consent. A successful
   authenticated `resources/list` in the target client also verifies authorization.
   Tool discovery is public, so a visible tool list or pre-auth "Connected" status
   alone only confirms discovery. Use the client's authenticated status if tool
   execution is unavailable, and report separately whether you verified a tool call.
