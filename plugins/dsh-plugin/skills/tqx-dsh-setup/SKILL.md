---
name: tqx-dsh-setup
description: Use when the user needs to connect, diagnose, or verify the TQX MCP server inside DeepSeek Harness, or when a request is ambiguous and needs routing to setup, trading, market data, research, or another TQX capability. Covers the tqx-mcp row, the TQX_MCP_ACCESS_TOKEN credential reference, the waiting-credentials state, Streamable HTTP transport, token expiry and revocation, and tqx_submit_bug_report. Do not use this Skill for CLI or SDK development, OAuth client registration in other products, or clearly scoped tqx-data, research or trading operations.
---

# TQX MCP Setup in DeepSeek Harness

## Scope

This Skill covers the TQX MCP connection as this bundle wires it. It does not
install or configure the TQX CLI, Python packages, API keys for other TQX
surfaces, or local development tooling.

Keep the flow layered:

1. Bundle installation and the `tqx-mcp` row
2. Credential reference resolution
3. Streamable HTTP transport to `https://www.tqx.ai/mcp`
4. MCP initialization and tool discovery
5. Authenticated tool execution
6. Domain routing to another Skill or MCP tool

Do not treat every failure as an authentication failure. Establish which step
completed last before proposing a fix.

## How this bundle authenticates

The patch row connects with the header
`Authorization: Bearer ${credential:TQX_MCP_ACCESS_TOKEN}` and
`expandTemplates: true`. The value is not in the patch, in this Skill, or in any
tracked file: it is a credential reference the harness resolves at runtime.

- The reference lives in `~/.dsh/.credentials.yaml` under `refs`, or in whatever
  credentials provider the profile mounts.
- While the reference is unresolved the connection reports
  `waiting-credentials`; it is not a crash and does not consume reconnect
  attempts. Writing the value retries resolution and rebuilds the connection.
- Rotating the value rebuilds the connection; diagnostics redact resolved
  values, so the token never appears in logs or tool results.

Never ask the user to paste a token into chat, into a patch file, or into a
Skill. Never ask the user to disable TLS verification or weaken a client policy.
A user who has no token needs the TQX authorization flow that issues one for
their client; this bundle cannot start it, because DSH's MCP client has no
interactive OAuth flow.

## Diagnose in this order

1. **Row mounted?** The bundle is installed and enabled, and the Plugin Manager
   shows `tqx-mcp` active rather than disabled.
2. **Credential resolved?** Ask the user to check that `TQX_MCP_ACCESS_TOKEN` is
   set in their credential store. A `waiting-credentials` status means it is not.
3. **Reachable?** A `401` means the token was supplied and rejected: expired,
   revoked, or issued for another resource. A network error, DNS failure, or
   proxy `5xx` is a transport problem, not an account problem.
4. **Authorized?** A `403` with an insufficient-scope challenge means the token
   is valid but lacks the scope that operation needs (`trade:read`,
   `order:write`, `research:read`, `research:write`, `research:run`).
5. **Tools discovered?** Tools appear as `mcp__tqx__<tool>`. Call
   `tqx_research_explore` with `{}` first: it needs no business scope and makes
   no upstream call, so it separates transport and token failures from scope
   failures.

For each diagnostic response, state the current state, the evidence, the issue
category, one next action, and the fallback path if that action fails.

## Verify

Only report the connection as working after an authenticated tool call returns a
result. Tool discovery alone is not proof: the TQX server allows anonymous
discovery, so a visible `mcp__tqx__*` list confirms only that the endpoint
answered. `tqx_research_explore` with `{}` is the cheapest authenticated check
(no business scope required); use `tqx_trading_access` with `{"request": {}}`
to confirm Trading access.

## Bug reports

Use `tqx_submit_bug_report` for a reproducible defect in the MCP surface.
Preserve the returned status, bug ID, creation time, request ID, title, and
Markdown body in the reply. Do not attach tokens, headers, or raw authentication
material.

## Routing

- Bundle installation, the credential reference, transport, or discovery:
  continue in this Skill.
- Account, positions, orders, fills, cash flows, or trading controls:
  [tqx-trading](../tqx-trading/SKILL.md).
- Historical and reference market data through the local Python package:
  [tqx-data](../tqx-data/SKILL.md). It is not an MCP capability.
- Investment research, factor analysis, strategy creation, backtesting, or
  parameter tuning: [tqx-research](../tqx-research/SKILL.md). Research scopes are
  independent of trading account binding.
- CLI, SDK, or local package development: outside this plugin Skill.

Use the user's language for prose while preserving protocol names, URLs, tool
names, identifiers, request fields, and response values exactly.
