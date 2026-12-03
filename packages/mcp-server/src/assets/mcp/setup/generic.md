# TQX MCP in other clients

Open the client's remote MCP or connector settings. Add a server named `tqx` with
URL `{{MCP_URL}}`, Streamable HTTP transport, and OAuth authentication.
Use a client that supports MCP OAuth discovery and client registration.

When the client starts authorization, sign in to TQX and approve the requested access.
If the client only supports local stdio or requires a manually supplied API key for
remote connections, use a client with native Streamable HTTP and OAuth support.

[Verification and CLI migration](../setup.md#authorize-and-verify)
