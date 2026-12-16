# @tqx-ai/sdk

TypeScript SDK for the TQX Open API. It supports Node.js 22.18 or newer and exposes both ESM and
CommonJS entry points with TypeScript declarations.

## Installation

```bash
npm install @tqx-ai/sdk@0.12.0-beta.2
```

## Usage

```ts
import { TqxClient } from '@tqx-ai/sdk'

const client = new TqxClient({
  apiKey: process.env.TQX_API_KEY!,
})

const positions = await client.trading.listPositions({
  market: 'HK',
  limit: 20,
})
```

Pass `baseUrl` to `TqxClient` to configure the research and User API HTTP gateway. Authentication,
trading, and health requests use `tradingBaseUrl` or the build-time
`TQX_BUILD_TRADING_BASE_URL`. When set, `TQX_BASE_URL` remains the runtime global override for
every request group, taking precedence over both client URLs. Pass `environment: {}` to ignore
process overrides or `environment: { TQX_BASE_URL: origin }` to inject an isolated override.

Use an origin such as `https://www.tqx.trade` for `TQX_BASE_URL`, `TQX_BUILD_BASE_URL`, or
`baseUrl`. The SDK adds `/tqxApi` for research, profile, and wallet requests. Existing paths
such as `/tqxApi` and custom gateway prefixes are preserved. A bare `baseUrl` previously sent
these requests directly to the host root. `baseUrl` alone does not override the trading default.

The User API provides `client.user.verify()`, `client.user.getStatus()`, and
`client.user.getBalance()`. Balance uses `baseUrl` and the `TQX_BUILD_BASE_URL` default.

`client.getUserInfo()` and `client.user.getUserInfo()` use the same gateway and require `profile:read`. They return `uid`, `username`, `email` and `avatarUrl`. Older keys retain their original permissions.

The public request and response schemas are exported as Valibot schemas alongside their inferred
TypeScript types.

Factor analysis and tuning `stockPool`
currently accept only `all` (full market). Omitting it preserves saved configuration and
server defaults; explicitly update historical index pools to `all` before running.
Backtest `standardSymbol` supports HK (`HSI.HK`, `HSCE.HK`, `HSTECH.HK`) and US (`SPX`,
`IXIC`, `NDX`, `DJI`) indices; the backend checks market compatibility.
Backtest results preserve `partial`, `available_from` and
`available_total`; charts preserve the optional `benchmark` curve and `partial` state.
Queued/running reads can return empty or partial data. For `LIVE_RESULT_UNAVAILABLE`, retry
the same read with backoff and retain the run ID.

## License

GNU General Public License v3.0.
