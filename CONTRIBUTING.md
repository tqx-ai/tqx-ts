# Contributing

This repository is a Bun workspace for the Node.js-compatible `@tqx-ai/sdk` and the Citty-based
`@tqx-ai/cli`. End-user installation and CLI usage are documented in [README.md](./README.md).

## Requirements

- Bun 1.4.4 or newer
- Node.js 22.18 or newer for published-package smoke checks

Install dependencies and run the complete check suite:

```bash
bun install
bun run check-all
```

`bun run check-all` checks doc synchronization, Skill sizes, formatting, lint, and TypeScript types,
then runs Vitest tests, production builds, and Node/Bun smoke tests.

`bun run skills:size:check` checks the root and plugin Skill directories. It caps counted files at
100,000 bytes each and 400,000 bytes per Skill, with exemptions for documented media and font types
and common dependency lock files.

## Environment

Copy `.env.example` to `.env`, `.env.dev`, or `.env.prod` as needed. The build-time values are
public gateway URLs:

```dotenv
TQX_BUILD_BASE_URL=https://www.tqx.trade/tqxApi
TQX_BUILD_TRADING_BASE_URL=https://www.tqx.trade
TQX_BUILD_GET_API_KEY_URL=https://www.tqx.ai/user-center?tab=ai-accounts
```

`.env`, `.env.dev`, and `.env.prod` are ignored by Git. `bun run dev` loads `.env`, then
`.env.dev`; `bun run build` loads `.env`, then `.env.prod`. The build-time values are embedded in
the generated artifacts. The built CLI does not load dotenv files; set `TQX_BASE_URL` in the
process environment to override every gateway at runtime.

## Development

```bash
bun install
bun run dev
```

The development command watches both packages and writes development output to `output`.

## Build And Package

```bash
bun run build
bun run pack:check
```

`bun run build` creates production artifacts in each package's `dist` directory. The CLI build
bundles the SDK source, so `@tqx-ai/sdk` is only a CLI dev dependency and is never installed with
the CLI. Use Bun to pack and publish this workspace: it replaces local `workspace:*` specifiers with
the published package version.

Run the complete release gate with `bun run release:check`. See [RELEASING.md](./RELEASING.md) for
the versioning, publishing, verification, and Git tag procedure.
