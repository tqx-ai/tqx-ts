# Changelog

All notable changes to the TQX TypeScript SDK and CLI are documented in this file.

## Unreleased

## 0.12.0 - 2026-12-17

This stable release includes the changes previewed in 0.12.0-beta.1 and 0.12.0-beta.2.

### Added

- Add profile access through the SDK, MCP server, and `tqx whoami`.
- Add Grok plugin build and synchronization support for the shared TQX plugin bundle.

### Changed

- Expose optional broker identifiers in SDK and MCP trading account snapshots.
- Use host-only `TQX_BASE_URL` and add `/tqxApi` only for research, profile, and wallet gateway requests while keeping trading, authentication, and health paths root-relative.

## 0.12.0-beta.2 - 2026-12-16

### Fixed

- Use host-only `TQX_BASE_URL` and add `/tqxApi` only for research, profile, and wallet gateway requests while keeping trading, authentication, and health paths root-relative.

## 0.12.0-beta.1 - 2026-12-16

### Added

- Add `profile:read` support to the SDK, MCP server, and `tqx whoami` command so test engineers can verify authenticated user profile access.

## 0.11.2 - 2026-12-15

### Added

- Add the `/mcp/oauth` MCP transport endpoint and matching
  `/.well-known/oauth-protected-resource/mcp/oauth` metadata for clients that check for OAuth
  during setup, challenging anonymous handshakes with HTTP `401` and logging distribution metadata
  on `/mcp/oauth`.
- Add OpenAI plugin directory build and review-case packaging (`bun run plugin:openai:build`,
  `plugins/agent-plugin/com.openai/review.json`), Cursor marketplace metadata
  (`.cursor-plugin/marketplace.json`), hosted plugin build/check scripts (`plugin:hosted:build`,
  `plugin:hosted:check`), and targeted plugin dispatch in `.github/workflows/release.yml`.

### Changed

- Relicense the Agent Plugin (`plugins/agent-plugin`) to `MIT` (while keeping `GPL-3.0-only` for
  the workspace, `@tqx-ai/sdk`, `@tqx-ai/cli`, and `@tqx-ai/dsh-plugin`), bundle `LICENSE` in
  hosted plugin archives and Docker images, and refine Agent Plugin default prompts.

## 0.11.1 - 2026-12-14

### Fixed

- Improve Qube Factor Analysis report handling by falling back to saved grouping metadata
  (`groupNumber` and `factorDirection`) when run parameters omit them, and by clearing legacy
  `highestGroup.maxDrawdown` / `highestGroup.max_drawdown` drawdown sources so drawdown metrics are
  not borrowed from another group.

## 0.11.0 - 2026-12-11

### Added

- Add the interactive Qube Factor Analysis App (`tqx_open_factor_analysis_view`) to the MCP server
  with factor curve charts, metrics panel, historical card recovery, and updated `tqx-research`
  skill guidance.
- Add the `tqx_user_info` MCP tool to read the authenticated user's profile and session info
  (`uid`, `email`, `username`, `avatarUrl`, `scopes`) with no extra business scope required.

### Changed

- Remove the `tqx_ping` MCP tool and update setup guides, tests, and `@tqx-ai/dsh-plugin`
  diagnostics to verify MCP connectivity with `tqx_research_explore`.
- Clean up unused components and helpers in the Qube Backtest App UI.

## 0.10.0 - 2026-12-08

This stable release includes the changes previewed in 0.10.0-beta.1 and 0.10.0-beta.2.

### Added

- Publish `@tqx-ai/dsh-plugin` for DeepSeek Harness with the TQX MCP connection and bundled
  setup, data, research, and trading skills.
- Add inline Claude Code and Claude Desktop setup guides with OAuth and reconnect instructions.
- Detect the agent host in the CLI and let SDK callers specify `clientSource`. Order submissions
  can report the source through `X-TQX-Client-Source`.

### Changed

- Serve Claude, Antigravity, and ChatGPT plugin ZIPs from the MCP server. The archives point to
  the MCP environment that serves them, and the setup guides link to the hosted downloads.

## 0.10.0-beta.2 - 2026-12-04

### Changed

- Serve the ChatGPT Work plugin ZIP from `/mcp/plugins/chatgpt.zip`. GitHub Release notes
  link to the hosted download, and the archive points to the MCP environment that serves it.
- Include plugin downloads in the MCP setup guide and allow deployments to configure the
  hosted ChatGPT plugin's ID and display name.

## 0.10.0-beta.1 - 2026-12-04

### Added

- Publish `@tqx-ai/dsh-plugin` for DeepSeek Harness with the TQX MCP connection and bundled
  setup, data, research, and trading skills.
- Add inline MCP setup instructions for Claude Code and Claude Desktop, including OAuth,
  reconnect, and verification steps.

### Changed

- Serve the Claude and Antigravity plugin ZIPs directly from the MCP server. Each archive
  points to the MCP endpoint of the environment that serves it.
- Validate both hosted plugin archives with the native Claude Code and Antigravity CLIs in
  CI and release builds. The GitHub Release continues to carry the ChatGPT plugin ZIP.

## 0.9.0 - 2026-12-03

This stable release includes the changes previewed in 0.9.0-beta.1 through 0.9.0-beta.5, plus
multi-account trading access and MCP client setup guides.

### Added

- Support multi-account `agentId` selection across SDK trading methods, CLI trading subcommands,
  and MCP trading tools.
- Add the `tqx_trading_access` MCP tool, and enhance SDK `verify()` and CLI `status` to report
  verification messages and `trading_access` without activating pending agents.
- Add MCP server client connection setup guides (`setup.md`, Claude Code, Claude Desktop, Codex,
  and generic clients) covering direct browser OAuth launch, CIMD registration, and DCR fallback.
- Add the interactive Qube Backtest App (`tqx_open_backtest_view`) with equity charts, metrics,
  frozen parameters, paginated results, saved curve samples, historical card recovery, and
  **View details** / **Open in browser** links.
- Add strategy and factor source resources, paged research resource discovery, the
  `inspect_strategy` prompt, anonymous MCP discovery, and OAuth challenges for authenticated tools.
- Expose bundled skills through the MCP Skills extension for URL-only connections, and ship
  versioned Claude, Antigravity, and ChatGPT plugin ZIPs with strict CLI validation.
- Add automated skill size checks (`bun run skills:size:check`) and cross-sectional strategy
  guidance in the `tqx-research` skill.

### Changed

- Publish the SDK and CLI on npm's `latest` channel and announce v0.9.0 as a stable GitHub Release.
- Publish standalone CLI binaries and gzip assets with the `tqx-cli-v` prefix while keeping the
  original `tqx-v` filenames available for existing install guides and older CLIs.
- Synchronize plugin and marketplace versions with the MCP skill bundle version header.

### Fixed

- Add selection styling for axis labels in the Qube Backtest App report.
- Display an empty chart state when a backtest response has no equity values.
- Include `tsconfig.json` in the MCP server Docker build context.

## 0.9.0-beta.5 - 2026-12-01

### Changed

- Include up to 64 strategy curve samples in the Qube Backtest App's JSON summary when available.
  Historical cards can render these samples directly from the saved summary.

### Fixed

- Offer **Open in browser** when the host cannot reload a historical backtest chart. Strategy
  links use the web origin configured on the MCP server.
- Display an empty chart state when the response has no equity values.

## 0.9.0-beta.4 - 2026-11-30

### Added

- Support ChatGPT Work plugin ZIP uploads and include versioned Claude, Antigravity, and ChatGPT
  plugin ZIPs in GitHub Releases.
- Add an optional button sound and a new **Analyze** icon to the Qube Backtest App.

### Changed

- Publish standalone CLI binaries and gzip assets with the `tqx-cli-v` prefix. Keep the original
  `tqx-v` filenames available for existing install guides and older CLIs.

### Fixed

- Recover historical Qube Backtest App cards when the host provides the run identity without the
  original report data. Preserve saved metrics while loading and offer **Retry** after recoverable
  failures.

## 0.9.0-beta.3 - 2026-11-27

### Added

- Add a **View details** link to the Backtest App, configured by the MCP server's runtime
  `TQX_WEB_BASE_URL` frontend origin.

### Changed

- Compact the Qube Backtest App into a horizontal card showing the strategy name, curve,
  total return, annualized return, Sharpe ratio, maximum drawdown, and strategy ID.
- Move backtest analysis to the top-right corner and retain the TQX wordmark and
  **Painted by TQX** signature outside the card at the bottom left.

## 0.9.0-beta.2 - 2026-11-27

### Added

- Add anonymous MCP discovery support and OAuth challenges for authenticated tools.
- Add loading indicators and lifecycle states to the interactive Qube Backtest App.

### Fixed

- Include `tsconfig.json` in the MCP server Docker build context.

## 0.9.0-beta.1 - 2026-11-26

### Added

- Add an interactive Qube Backtest App with equity charts, metrics, frozen parameters, and
  paginated results, opened through the read-only `tqx_open_backtest_view` MCP tool.
- Add strategy and factor source resources, paged research resource discovery, and the
  `inspect_strategy` prompt.
- Expose bundled skills through the MCP Skills extension for URL-only connections, with
  connection-source detection to avoid duplicating skills already installed by the agent plugin.
- Add a Claude plugin marketplace and generate a native Antigravity plugin distribution from
  the shared agent plugin sources.
- Run strict plugin validation with the official Claude Code and Antigravity CLIs in CI and
  release workflows.

### Changed

- Add MCP tool and resource icons, cache hints, and connection-source logging.
- Synchronize plugin and marketplace versions with the MCP skill bundle version header.
- Publish this preview to the npm `beta` channel and as a GitHub prerelease, keeping the stable
  `latest` channel unchanged.

## 0.8.0 - 2026-11-20

This stable release includes the changes previewed in 0.8.0-beta.1 through 0.8.0-beta.3.
Qube research integrations must migrate from the 0.7.x contract before upgrading.
See [the Qube Next migration guide](QUBE_NEXT_MIGRATION.md) for the new workflow and commands.

### BREAKING CHANGES - Qube research

- Research endpoints move from `agent_quant/api/...` to `qube/api/...`, including
  `strategy-backtests` in place of `backtests`. Configure the research gateway base with
  `/tqxApi` instead of the legacy `/pandaApi` base.
- Resource, analysis, backtest, version, and tuning IDs are lowercase 24-character Mongo ObjectIds;
  integer IDs are no longer accepted. Resources use `title` and CLI `--title` instead of `name`
  and `--name`; named versions still use `name`.
- Source saves and configuration updates are separate operations. Use `updateFactorSource` or
  `updateStrategySource` with `requestId` and `baseSourceRevision`; configuration updates require
  `baseConfigRevision`. Runs and restores require `expectedSourceRevision` and
  `expectedConfigRevision`. Read current revisions before writing and reconcile conflicts before
  retrying. The CLI generates request IDs for individual mutations; SDK callers and tuning JSON
  must supply them explicitly.
- Replace the legacy save/revert, backtest-parameter, version-backtest, and factor-to-strategy
  convenience methods with source/config updates, named version creation and restore, and
  `createStrategy` with `factorBinding`. Public research schemas and method signatures now follow
  the Qube Next contracts.
- Resource libraries use `limit` and opaque `cursor` pagination instead of offsets. SDK library
  pages expose `items`, `hasMore`, `nextCursor`, and market counts. Summary lists allow at most
  10 entries; backtest result fields use separate pages of at most 500 rows. Update consumers of
  CLI JSON/plain output for the new fields and result shapes.
- Successful runs use `succeeded` instead of `done` or `completed`. Handle `preparing`, `queued`,
  `running`, `failed`, and `cancelled`, and preserve partial-result and availability metadata.
  Empty or partial result reads do not establish successful execution.
- Factor analysis and tuning `stockPool` accept only `all`. Explicitly update historical index
  pools to `all`; omitting the field preserves saved settings. Backtest benchmarks use
  `HSI.HK`, `HSCE.HK`, or `HSTECH.HK` for HK and `SPX`, `IXIC`, `NDX`, or `DJI` for US.
- Remove local `validateStrategyCode` and strategy-validation exports. Python source is submitted
  as opaque text and validated by the backend; use `validateFactor` or `validateStrategy` for an
  explicit server validation receipt. Current Qube strategies must use the market engine APIs
  instead of direct `tqx_data` imports.

### Added

- Ship the TQX Agent Plugin, shared setup/data/research/trading skills, and a native Claude plugin
  ZIP with MCP connection configuration and updated TQX artwork.
- Add the hosted MCP server with client authentication and Qube research tools.
- Add Qube factor/strategy source and config updates, server validation, cursor libraries,
  analysis/backtest lifecycle operations, named versions/restores, factor snapshots, parameter
  tuning, paged backtest results, charts, symbol daily bars, and SDK SSE snapshot streams.
- Add research data contracts, examples, saved-parameter workflows, and migration guidance across
  the SDK, CLI, MCP server, and bundled skills.

### Changed

- Publish the SDK and CLI on npm's `latest` channel and announce v0.8.0 as a stable GitHub Release.
- Allow bug reports without a scope and refresh bundled reporting guidance.

## 0.8.0-beta.3 - 2026-11-18

### Added

- Add Qube Next research APIs and validation across the SDK, CLI, MCP server, and bundled agent
  skills, including factor, strategy, backtest, and tuning workflows.
- Add Qube Next research documentation, data contracts, examples, and migration guidance.

### Changed

- Align research request paths, gateway decoding, schemas, projections, and CLI output with the
  Qube Next service.
- Restrict factor analysis and tuning `stockPool` to `all` and update validation and guidance for
  supported standard symbols and data methods.

## 0.8.0-beta.2 - 2026-11-18

### Changed

- Refresh the TQX Agent Plugin skill interfaces and replace the skill icons with the new TQX
  branded artwork.
- Keep the preview release on the npm `beta` channel and publish it as a GitHub prerelease.

## 0.8.0-beta.1 - 2026-11-17

### Added

- Add a portable TQX Agent Plugin with shared setup, market data, and trading skills, an MCP
  connection, and documented client extensions.
- Generate a native Claude plugin ZIP from the portable source and publish it with download
  and setup instructions in GitHub Releases.
- Add the hosted MCP server with TQX tools and client authentication support.

### Changed

- Improve plugin onboarding, presentation metadata, and skill descriptions.
- Allow bug reports without a scope and update the bundled reporting guidance.
- Publish this preview to the npm `beta` channel and as a GitHub prerelease; stable update
  checks continue to select stable releases.

## 0.7.0 - 2026-11-05

### Changed

- Migrate the bundled local tqx-data helper from username/password authentication to API-key
  authentication, with persistent credential storage and explicit service URL configuration.
- Document the local tqx-data API, parameters, and market support separately from the Qube
  research runtime.
- Update API-key onboarding links to the AI accounts page and add checks that keep bundled
  installation references synchronized with `INSTALL.md`.
- Require Bun 1.4.4 for development, CI, and release builds; update workspace dependencies and
  migrate formatting to `bun fmt`.
- Expand the standalone binary size analysis and build guidance.

## 0.6.1 - 2026-10-28

### Added

- Add `tqx trading hold` and `client.trading.hold()` to mark the agent active for the current
  Asia/Shanghai calendar day without placing a trade, with a validated agent activity response.
- Document hold usage and retry guidance for `503 data_unavailable` activity-record failures.

### Fixed

- Render the hold response's `first_active_at` timestamp in the local timezone in human-readable
  CLI output while preserving the original value in JSON output.

## 0.6.0 - 2026-10-23

### Added

- Add `trading cash-flows` to the CLI and `listCashFlows` to the SDK for listing broker cash-ledger
  rows with date, currency, and pagination filters.
- Add validated cash-flow, per-currency balance, price-currency, and execution-fee schemas to the
  trading SDK, including the `cash_flows_unsupported` API error contract for channels without a
  complete ledger.
- Add the canonical CLI and TQX Skills installation, update, authentication, and troubleshooting
  protocol in `INSTALL.md` and the bundled Skill references.

### Changed

- Streamline the bundled Skill documentation and routing guidance around installation, research,
  trading, and operational requests.
- Update the tqx-data account contact address to `audrey@tqx.ai`.
- Document US stock order rules in the bundled tqx-trading skill: whole shares with no board lot,
  limit prices in $0.01 increments at $1.00 or more and $0.0001 increments below $1.00, and
  rounding toward the authorized limit, because neither the CLI nor the server rounds them.

## 0.5.4 - 2026-10-14

### Added

- Qube strategy validation accepts the event, company, and consensus methods that the Qube
  backtest runtime provides: the five `get_event_*` methods, the nine `get_company_*` methods, and
  `get_consensus_nonperiod` and `get_consensus_recommend`, with `market="hk"` or `"us"`.
  `calculate_indicators` stays rejected because the Qube server accepts only `tqx_data` methods
  whose names start with `get_`.

### Fixed

- Qube strategy validation now matches the values the Qube runtime accepts. US
  `get_tick_data`, `get_filing_announcement`, and `get_min_data` calls accept `market="nb"`, and
  minute data accepts `frequency="10m"`. `market="us"` for `get_tick_data` and
  `get_filing_announcement`, and `frequency="15m"`, are now rejected because the runtime refuses
  them; `get_min_data` still accepts `market="us"` because the runtime ignores it when a symbol is
  given.

## 0.5.3 - 2026-10-13

### Changed

- `@tqx-ai/cli` no longer installs `@tqx-ai/sdk` as a runtime dependency. The CLI already bundles
  the SDK into its build output; projects that import the SDK must depend on `@tqx-ai/sdk`
  directly.

## 0.5.2 - 2026-09-27

### Changed

- Publish nothing until every standalone binary passes verification, then upload a draft GitHub
  Release, publish npm, and publish the release last. Dry runs now also upload and delete a
  temporary draft release and run `npm publish --dry-run`, and every publishing step is safe to
  rerun.

### Fixed

- Create the GitHub Release reliably: every `gh` command in the release workflow now names the
  repository explicitly and the release job checks out the repository again. The v0.5.1 workflow
  published npm but failed to create the GitHub Release, which was then created from the verified
  workflow assets.
- Publish npm tarballs by absolute path. A relative `dir/file.tgz` path is read by npm as a GitHub
  repository shorthand, which stopped the first v0.5.2 run before anything was published. Dry runs
  now run `npm publish --dry-run` with the same arguments.

## 0.5.1 - 2026-09-27

### Added

- Publish a gzip-compressed `.gz` asset beside each standalone binary. It is less than half the
  download size, and `tqx self-update` prefers it when `SHA256SUMS` covers it. The raw binaries are
  still published, so earlier CLIs can keep updating.
- Verify every standalone release binary on its own platform against the Node.js CLI with a
  differential end-to-end suite before creating the GitHub Release.
- Support manual dry runs of the release workflow that build and verify every binary without
  publishing to npm or creating a GitHub Release.

### Fixed

- Keep the Intel macOS standalone binary logged in after `tqx login`. Its Bun runtime kept an
  invalidated Developer ID signature, so macOS rejected keychain reads; macOS binaries are now
  compiled on macOS and ad-hoc signed. Intel macOS users should run `tqx login` again after
  upgrading.
- Verify that `tqx login` can read an API key back from the system keychain; otherwise store it in
  the credentials file and print a warning instead of reporting a login that later reads as logged
  out. Warn when the keychain refuses to return a stored key.

## 0.5.0 - 2026-09-22

### Added

- Add SDK and CLI support for submitting detailed bug reports with validated input and optional
  idempotency keys.
- Add optional client MAC address and version headers to SDK requests, populated automatically by
  the CLI.
- Add the `agent_cooldown` trading API error code.

### Changed

- Update bundled research, trading, and product guidance with the bug-report workflow.
- Require Bun 1.4.2 for development, CI, and release builds.

## 0.4.0 - 2026-08-27

### Added

- Add `tqx self-update`, 24-hour throttled automatic version checks, checksum-verified standalone
  upgrades, and pinned package-manager upgrades.
- Add factor creation guidance and refine Hong Kong strategy and factor templates.

### Changed

- Update API key retrieval guidance and improve self-update timeout handling.
- Expand research documentation for factor and strategy workflows.

## 0.3.1 - 2026-08-21

### Added

- Add limit-order examples and guidance for Hong Kong and US research strategies.

### Changed

- Clarify that backtest commission and slippage values are passed through as backend parameters.
- Clarify factor source-file usage and normalize technical-indicator examples to backend field names.

### Removed

- Remove the obsolete SkillHub installation fallback from the skill command reference.

## 0.3.0 - 2026-08-19

### Added

- Add the `timeInForce` order option, currently supporting `DAY`, to the SDK and CLI.
- Add factor creation guidance, factor operator references, and local Python factor code gates.

### Changed

- Retry GET and idempotent write requests after 5xx responses with exponential backoff.
- Improve CLI diagnostics and retry guidance for optimistic-concurrency version conflicts.
- Preserve network retry metadata and expand rejected-order diagnostics in SDK responses.

## 0.2.3 - 2026-08-17

### Changed

- Add enhanced trading API error handling and validation.
- Add the new Qube strategy workflow, including create, save, and update support across stock,
  futures, Hong Kong, and US markets.
- Add Qube Python strategy validation for syntax, lifecycle rules, market-specific APIs, data API
  arguments, and context state before requests are submitted.
- Add Strategy Code Gateway support.
- Add explicit trading API error codes for invalid price and price-range inputs.
- Normalize cancelled backtests consistently across list, result, and wait output, including
  cancellation reasons and partial-result markers.
- Enforce direct `data[symbol]` access for US strategy BarMaps and strengthen US symbol, lifecycle,
  market API, and rolling-window validation.
- Refine the official US strategy templates and research references for the updated market and
  cancellation contracts.

## 0.2.1 - 2026-08-07

### Changed

- Enhance tool and credential handling across the TQX skills: default to non-browser tools for API
  requests and documentation, and manage API keys securely without pushing users back to a terminal.

## 0.2.0 - 2026-08-06

### Changed

- Recommend standalone CLI binaries for agent and server installations, with npm as a fallback.
- Resolve the current CLI release dynamically in the bundled research and trading skills.
- Move contributor setup, build, packaging, and release guidance into `CONTRIBUTING.md`.
- Simplify the generated GitHub Release notes heading.

## 0.1.15 - 2026-08-05

### Changed

- Clarify signal and order lifecycle distinctions in CLI output, documentation, and public types.

## 0.1.14 - 2026-08-05

### Changed

- Use the checkout v7 action in all release jobs.

## 0.1.13 - 2026-08-05

### Fixed

- Remove nested artifact files after flattening so GitHub Release receives files instead of directories.

## 0.1.12 - 2026-08-05

### Fixed

- Check out the repository in the release job before invoking GitHub CLI release creation.

## 0.1.11 - 2026-08-05

### Fixed

- Compile the Windows standalone CLI on a Windows runner so the application icon is embedded successfully.
- Collect release artifacts from platform jobs before generating checksums and creating the GitHub Release.

## 0.1.10 - 2026-08-05

### Added

- Embed the TQX icon in the Windows standalone CLI executable.

### Changed

- Resolve the latest CLI release before skill-driven tasks and recommend upgrading outdated installations.
- Prefer standalone GitHub Release binaries so CLI installation does not require Node.js or npm.

## 0.1.9 - 2026-08-04

### Changed

- Use concise GitHub Release notes with platform-specific standalone binary mappings.
- Prefer global GitHub Release CLI installation in the agent skills, with package and temporary-runner fallbacks.

## 0.1.8 - 2026-08-04

### Fixed

- Generate GitHub release notes without shell-expanding Markdown examples.

## 0.1.7 - 2026-08-04

### Fixed

- Preserve Markdown code samples while generating GitHub release notes.

## 0.1.6 - 2026-08-04

### Fixed

- Support Trusted Publishing from the private GitHub repository without provenance attestation.

## 0.1.5 - 2026-08-04

### Changed

- Publish Bun-generated package tarballs through npm Trusted Publishing with GitHub Actions OIDC.

## 0.1.4 - 2026-08-04

### Changed

- Point published package homepage and repository metadata at the GitHub repository.

## 0.1.3 - 2026-07-24

### Fixed

- Accept additive response fields from the TQX API and expose account IDs on trading accounts.

## 0.1.2 - 2026-07-24

### Added

- Expose optional broker diagnostics on signal responses.

## 0.1.1 - 2026-07-24

### Fixed

- Preserve and expose business-specific data in `TqxApiError` responses.

## 0.1.0 - 2026-07-22

### Added

- Node.js-compatible SDK with ESM, CommonJS, and TypeScript declaration outputs.
- TQX trading API clients and public Valibot request and response schemas.
- CLI authentication backed by environment variables, Bun's system keychain, or a local
  credentials file.
- Account, position, order, trade, signal, and service-status commands.
- Human-readable, plain-text, and JSON output modes.
- Input validation, structured API errors, unit tests, and Node/Bun smoke tests.
