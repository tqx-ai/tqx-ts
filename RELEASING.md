# Release Process

`@tqx-ai/cli` bundles the `@tqx-ai/sdk` source into its build output and declares the SDK only as a
dev dependency, so installing the CLI never installs the SDK.

The release being prepared is npm version `0.12.0-beta.2` with planned Git tag `v0.12.0-beta.2`.

Use Bun to pack packages. Bun rewrites `workspace:*` specifiers, including the CLI's SDK dev
dependency, to the workspace package version, so no published manifest contains the workspace
protocol. The release workflow publishes the resulting Bun tarballs through npm Trusted Publishing.
The repository is public, so both npm publishes use GitHub OIDC and include provenance attestations.

## Prerequisites

- Confirm the release version and update `CHANGELOG.md`.
- Confirm that the workspace, SDK, CLI and DSH package retain `GPL-3.0-only`.
  The Agent Plugin and its marketplace entries use `plugins/agent-plugin/LICENSE` (MIT).
- Configure `.env.prod` with valid HTTPS values for the research/non-trading
  `TQX_BUILD_BASE_URL` (use `https://www.tqx.trade` without `/tqxApi`), `TQX_BUILD_TRADING_BASE_URL`, and
  `TQX_BUILD_GET_API_KEY_URL`.
- Configure the GitHub repository variables `TQX_BUILD_BASE_URL`,
  `TQX_BUILD_TRADING_BASE_URL`, and `TQX_BUILD_GET_API_KEY_URL` with valid production HTTPS URLs.
- Configure npm Trusted Publishing for `@tqx-ai/sdk`, `@tqx-ai/cli`, and `@tqx-ai/dsh-plugin`:
  GitHub owner `tqx-ai`, repository `tqx-ts`, workflow filename `release.yml`, no environment, and
  the `npm publish` allowed action. Do not configure an `NPM_TOKEN` secret or bypass 2FA. For any
  brand-new npm package that does not exist on npmjs.org yet, publish an initial working package
  version once (or create it via `npm stage publish`) before configuring Trusted Publishing,
  explicitly allow direct `npm publish`, and complete the first OIDC publish within 48 hours so the
  new publisher binding does not expire.
- Work from an up-to-date `main` branch with no unrelated changes.

## Prepare

For releases after the initial release, update every workspace version together:

```bash
bun run bump-version
```

Review the version changes and ensure these values match:

- `package.json`
- `lerna.json`
- `packages/sdk/package.json`
- `packages/cli/package.json`
- `packages/mcp-server/package.json`
- `plugins/agent-plugin/plugin.json`
- `plugins/agent-plugin/.cursor-plugin/plugin.json`
- `plugins/dsh-plugin/package.json`
- `README.md`, `packages/sdk/README.md`, and `packages/cli/README.md`
- `skills/tqx-trading/SKILL.md`
- `skills/tqx-trading/references/commands.md`

Run the complete release gate:

```bash
bun install
bun run release:check
git status --short
```

`release:check` validates versions, licenses, changelog metadata, and production URLs, then runs
formatting, lint, type checks, unit tests, production builds, Node/Bun smoke tests, Bun package dry
runs, and separate isolated npm installs of `@tqx-ai/sdk`, `@tqx-ai/cli`, and `@tqx-ai/dsh-plugin`
that confirm licenses, exports, and that the CLI runs without the SDK installed. Review all package
file lists before continuing.

Commit the final version and changelog, then push the release commit to `main`. The release tag
must point at that exact commit.

## Dry Run

Run the release workflow manually to rehearse a CLI + SDK release without publishing anything.
Manual runs default to `target=cli` and `dry_run=true`, which runs every job and step of a real
CLI + SDK release except the tag check and publishing the GitHub Release: it builds and compresses
every standalone binary, verifies each one on its own platform, uploads all assets to a temporary
draft GitHub Release named `dry-run-<run-id>-<attempt>`, checks the draft, deletes it, and runs the
`@tqx-ai/sdk` and `@tqx-ai/cli` npm publishes with `--dry-run`. Note that `npm publish --dry-run`
does not fail when an OIDC Trusted Publisher binding is missing on npmjs.org, so verify new package
bindings separately before tagging. Drafts are visible only to repository collaborators and do not
create tags. The `release-assets` workflow artifact contains the binaries, gzip assets, CLI tarball,
and `SHA256SUMS`. The SDK tarball is available separately as the `release-npm-sdk` workflow
artifact. Push the branch first so the workflow runs the version of `release.yml` on that branch:

```bash
gh workflow run release.yml --ref <branch>
gh run list --workflow release.yml --branch <branch> --limit 1
gh run watch <run-id>
gh run download <run-id> --name release-assets --dir release-assets
```

## Tag And Publish

The tag workflow at `.github/workflows/release.yml` is the only publishing path for the CLI and SDK.
Pushing `v<version>` always runs the default `cli` target (CLI + SDK only; `@tqx-ai/dsh-plugin` and
hosted plugin ZIP artifacts are dispatched separately below). Nothing is published until every
standalone binary has passed verification. The `publish` job then:

1. uploads every asset to a draft GitHub Release and confirms the draft is complete;
2. publishes `@tqx-ai/sdk` and `@tqx-ai/cli` to npm through OIDC;
3. publishes the draft GitHub Release last, because it is what announces the update to users and
   npm-installed CLIs update from npm.

The workflow embeds the matching `CHANGELOG.md` release section in the GitHub Release notes,
including any breaking changes and a migration guide link.

Every `publish` step is safe to rerun: an already published npm version is skipped and an
unpublished draft from an earlier attempt is replaced. If the job fails, fix the cause and rerun the
failed job for the same tag. Do not run the local `publish:sdk` or `publish:cli` scripts for a normal
release.

For the first release that relies on the hosted plugin downloads,
deploy the updated MCP server to UAT and production before pushing the release tag.
Download `/mcp/plugins/claude.zip`, `/mcp/plugins/antigravity.zip`, and
`/mcp/plugins/chatgpt.zip` from each public MCP host. Confirm that each returns
HTTP 200 with a ZIP attachment and that its MCP configuration points to that environment. Check
`tqx-docs` and published installation guides for links to the old GitHub Release
assets and update any remaining links to the hosted downloads.

```bash
git add package.json lerna.json packages/sdk/package.json packages/cli/package.json \
  packages/mcp-server/package.json plugins/agent-plugin/plugin.json \
  plugins/agent-plugin/.cursor-plugin/plugin.json plugins/agent-plugin/mcp.json \
  plugins/grok-plugin plugins/dsh-plugin/package.json .claude-plugin/marketplace.json bun.lock \
  CHANGELOG.md README.md packages/sdk/README.md packages/cli/README.md RELEASING.md \
  packages/cli/test/runtime/command-runtime.test.ts packages/cli/test/update.test.ts \
  .github/workflows/release.yml
git commit -m "Release v<version>"
git push origin main
git tag -a v<version> -m "Release v<version>"
git push origin v<version>
```

Pushing `v<version>` triggers GitHub Actions. Monitor the workflow to completion before proceeding.
The GitHub Release includes `tqx-cli-<version>.tgz`.
The deployed [MCP server](packages/mcp-server/README.md) serves the Claude, Antigravity,
and ChatGPT ZIPs for its own version. Standalone binaries and their gzip copies use the
`tqx-cli-v` prefix. For published install guides and older CLIs, the workflow also publishes
both files under their original `tqx-v` names. It covers every binary filename in `SHA256SUMS` and
runs `scripts/verify-release-assets.ts` plus the Node.js differential suite
`scripts/standalone-e2e.ts` on each binary's own platform before it creates the GitHub Release.
Unit tests cover only the TypeScript source, so these checks are what confirm that each compiled
binary behaves exactly like the npm CLI on Node.js and that the `.gz` assets `tqx self-update`
prefers match their checksums. To check a locally compiled binary, run
`bun scripts/standalone-e2e.ts <binary>` after `bun run build`.
For a repository configuration failure, correct the configuration and rerun the workflow for the
same tag. For a release-content failure, create a new patch version and tag its commit. If a package
was published, never reuse or overwrite that version.

## Grok Build marketplace

Run `bun run plugin:grok:build` after editing shared plugin content. Both `bun run docs:sync`
and `bun run bump-version` do this automatically. Review the changes under `plugins/grok-plugin`
with the source changes. The Grok README is maintained there. The manifest, MCP config, license,
logo and skills come from the Agent Plugin. Run `bun run plugin:grok:check` and
`grok plugin validate plugins/grok-plugin` before submission.

Use the public release commit's full SHA and `source.path` of `plugins/grok-plugin` in the
[xAI marketplace](https://github.com/xai-org/plugin-marketplace). Regenerate the marketplace
index and verify the four skills and the `tqx` MCP server before opening the catalog PR.

## Release A Specific Plugin

Run `.github/workflows/release.yml` manually with `target` set to a specific plugin to build,
validate, or publish only that plugin without rebuilding the CLI binaries or touching the GitHub
Release. All plugins share the workspace version managed by `bun run bump-version`.

- **DeepSeek Harness (`dsh`)**: builds, smoke-tests, uploads the `release-npm-dsh` tarball artifact,
  and publishes `@tqx-ai/dsh-plugin` to npm through OIDC Trusted Publishing (`dry_run` defaults to
  `true`; pass `-f dry_run=false` to publish):

  ```bash
  # Dry run
  gh workflow run release.yml --ref main -f target=dsh

  # Publish @tqx-ai/dsh-plugin to npm
  gh workflow run release.yml --ref main -f target=dsh -f dry_run=false
  ```

- **Antigravity / Claude / ChatGPT (`antigravity`, `claude`, `chatgpt`)**: runs plugin unit tests,
  runs the native validator (`agy plugin validate --strict` for `antigravity`,
  `claude plugin validate --strict` and `grok plugin validate` for `claude`), builds the production ZIP archive(s) plus
  `SHA256SUMS`, and uploads them as the `plugin-<target>` workflow artifact for manual marketplace
  submission. No GitHub Release, Git tag, or release branch is created.

  ```bash
  gh workflow run release.yml --ref main -f target=antigravity
  gh run list --workflow release.yml --limit 1
  gh run watch <run-id>
  gh run download <run-id> --name plugin-antigravity --dir plugin-antigravity
  ```

  Replace `antigravity` with `claude` (produces `tqx-claude-v<version>.zip`) or `chatgpt` (produces
  `tqx-chatgpt-v<version>.zip` and `tqx-openai-directory-v<version>.zip`).

## Verify From npm

Test from a clean directory so workspace links and local build artifacts cannot hide packaging
problems:

```bash
npm view @tqx-ai/sdk@<version> version
npm view @tqx-ai/cli@<version> version
# Include when target=dsh was also published:
npm view @tqx-ai/dsh-plugin@<version> version
npm install --global @tqx-ai/cli@<version>
tqx --version
tqx --help
tqx status
```

Also install `@tqx-ai/sdk@<version>` in a temporary Node.js project and verify both ESM import and
CommonJS require if either package layout changed.

## Confirm

The workflow publishes stable versions with the `latest` dist-tag. Versions with a prerelease
suffix, such as `0.8.0-beta.1`, use the `beta` dist-tag and a GitHub prerelease, leaving the stable
`latest` channel unchanged. After verification, confirm the registry metadata:

```bash
npm view @tqx-ai/sdk dist-tags --json
npm view @tqx-ai/cli dist-tags --json
npm view @tqx-ai/dsh-plugin dist-tags --json
```

If verification fails, remove the broken `latest` dist-tag or deprecate the broken packages as
appropriate. Fix the issue, publish a new patch version, and repeat the checks; never reuse or
overwrite a published version.
