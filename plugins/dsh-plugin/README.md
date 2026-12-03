# TQX for DeepSeek Harness

This directory is the source of `@tqx-ai/dsh-plugin`, a DeepSeek Harness (DSH)
bundle published to npm. It connects the TQX MCP server to DSH and ships the TQX
skills inside the package, so a DSH agent can use TQX research, trading, and
local market data without a separate skills install.

The sibling [`plugins/agent-plugin`](../agent-plugin/README.md) directory stays
the canonical Agent Plugins 1.0.0 package for other clients. The two are
separate formats, and this bundle never duplicates the Agent Plugin's skills:
`tqx-data`, `tqx-research`, and `tqx-trading` are copied from it while building
the package. Only what DSH needs differently lives here.

## What it contains

| Path                                     | Role                                                                                                    |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `package.json`                           | Bundle manifest; `dsh.bundle.patch` names the patch, and `exports` publishes the locale files and icon. |
| `cordis.patch.yml`                       | One `@deepseek-ai/dsh-mcp-client` row and one row for this package's Host plugin.                       |
| `index.js`                               | Registers the published `skills/` on `ctx.skills`; no third-party dependency.                           |
| `skills/tqx-dsh-setup`                   | DSH-specific setup and diagnosis: the credential reference, no OAuth flow.                              |
| `locale/en.json`, `locale/zh-HK.json`    | Plugin Manager title, description, and detail path.                                                     |
| `docs/DETAIL.md`, `docs/DETAIL.zh-HK.md` | Detail documents, each one feature image.                                                               |
| `icon.svg`                               | Plugin row icon.                                                                                        |

`tqx-data`, `tqx-research`, and `tqx-trading` are added by
`bun run plugin:dsh:build`, which also rewrites their `tqx-setup` links to
`tqx-dsh-setup`. Do not copy them here by hand.

## Build and check

```bash
bun run plugin:dsh:build   # stage dist/dsh-plugin
bun run plugin:dsh:check   # verify name, patch, files, and skills
```

The published tarball is packed from `dist/dsh-plugin`, not from this directory.
The release workflow packs it after `bun run build` and publishes it as
`@tqx-ai/dsh-plugin`.

## Install

1. Open **Plugins** in DeepSeek Harness and choose **Add plugin**.
2. Enter the package name `@tqx-ai/dsh-plugin`, or the absolute path of a staged
   checkout, then enable the bundle.
3. Store the TQX bearer token under the reference the MCP row names, in
   `~/.dsh/.credentials.yaml`:

   ```yaml
   version: 1

   refs:
     TQX_MCP_ACCESS_TOKEN: eyJhbGciOi...
   ```

   Keep the file owner-readable only (`chmod 600`). Do not commit the token or
   paste it into a conversation.

4. Ask the agent to call `tqx_ping`. A successful response proves the token, the
   transport, and discovery together; the other tools appear as
   `mcp__tqx__<tool>`.

## Behavior and limitations

- The MCP row uses `expandTemplates: true`, so `TQX_MCP_ACCESS_TOKEN` is resolved
  at runtime and resolved values are redacted from diagnostics.
- `failOnStartupError: false` keeps a missing token from rejecting activation.
  The connection waits for credentials and rebuilds when the value is written or
  rotated.
- DSH's MCP client has no interactive OAuth flow. This bundle cannot start
  TQX's browser authorization; the token has to come from a client that performs
  that flow. `tqx-dsh-setup` explains the diagnosis order.
- Bundled skills rank below user and project skills of the same name. A user's
  own `~/.dsh/skills/tqx-trading`, for example, wins over the copy here.
- Disabling the bundle removes the MCP tools and the bundled skills; nothing is
  copied into the user's skill roots at install time.
- Skill frontmatter must keep the single-line `name` and `description` the
  bundle's provider parses; it does not read nested YAML.

## Verify

```bash
bun -e 'console.log(Bun.YAML.parse(await Bun.file("dist/dsh-plugin/cordis.patch.yml").text()))'
node --check dist/dsh-plugin/index.js
```

Then confirm in DSH that the bundle row is enabled, the skill catalog lists the
four names, and `tqx_ping` returns a result.

## License

GPL-3.0-only, matching the repository.
