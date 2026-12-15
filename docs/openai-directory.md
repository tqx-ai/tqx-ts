# TQX directory preparation

Run `bun run plugin:openai:build` at the workspace root. The draft ZIP in `dist/` reuses the hosted ChatGPT files and all four Skills. Only the two manifests change. The public upload keeps the distribution marker, replaces fixed headers with CIMD OAuth configuration, and includes the cases from `plugins/agent-plugin/com.openai/review.json`. The title and prompts emphasize research. Order operations depend on the authorized account and scopes.

## Finance directory observations, 2026-12-14

The counts below reflect the app detail dialogs in [ChatGPT Finance](https://chatgpt.com/plugins?category=finance). They describe advertised tools. No third-party accounts were connected and no orders were submitted.

| Listing                                                                                              | Read | Write | Observed tools and boundaries                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------- | ---: | ----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [IBKR](https://chatgpt.com/plugins/plugin_asdk_app_69bc11db874881918718abaca20b68ce)                 |   36 |    12 | `get_flow_type`, `create_order_instruction`, `delete_order_instruction`. Descriptions mention `submit_order` for autonomous mode. That tool was absent from the displayed list. |
| [Alpaca Live](https://chatgpt.com/plugins/plugin_asdk_app_6a3cdfb4752881919706186aa2e413e1)          |   54 |     5 | `get_orders`, `get_all_positions`. All five writes manage watchlists.                                                                                                           |
| [Alpaca Paper Trading](https://chatgpt.com/plugins/plugin_asdk_app_6a3cdf9e34b881918505f1cd5e06dbd8) |   54 |    16 | `place_stock_order`, `place_option_order`, `place_crypto_order`, `replace_order_by_id`, `cancel_order_by_id` on simulated funds.                                                |
| [Binance](https://chatgpt.com/plugins/plugin_asdk_app_6965faefe2b081919a998e14aa25f738)              |   84 |     0 | `get_spot_order_book` and derivatives market data. Public data requires no Binance login.                                                                                       |
| [Rallies](https://chatgpt.com/plugins/plugin_asdk_app_69e33452f0bc819187a8482de040eee3)              |    6 |     0 | `get_twin`, `get_arena_funds`, `get_analyst_ratings` and other research.                                                                                                        |
| [StrategyTune](https://chatgpt.com/plugins/plugin_asdk_app_6a6fc95ba1f0819190aa1d20ae56d0ec)         |   17 |    20 | `run_code`, `run_backtest`, `save_script`, `get_run_result` for historical simulations.                                                                                         |

Unauthenticated `tools/list` returned 401 on all three endpoints disclosed in the directory. All three authorization servers advertised S256 and dynamic registration. The following scopes describe discovery metadata only. Actual client grants and consent screens remain unverified.

- [IBKR](https://api.ibkr.com/v1/api/mcp/.well-known/oauth-protected-resource) advertised `mcp.read`, `mcp.write`, `mcp.orders.stage` and `mcp.orders.submit`.
- [Rallies](https://rallies.ai/.well-known/oauth-protected-resource/mcp) advertised `arena`, `analysts`, `takes`, `retail_intelligence`, `twin` and `kpis`.
- [StrategyTune](https://strategytune.com/.well-known/oauth-protected-resource) omitted resource scopes. Its issuer advertised `openid`, `profile` and `email`.

## Review preparation

The production TQX endpoint returned 12 tools, including `tqx_trading_order`. The [issuer](https://oauth.tqx.ai/.well-known/oauth-authorization-server) advertises CIMD and S256. No dedicated audience or additional deployment is required by this build.

1. Confirm the verified publisher, countries and commerce declarations in the [submission portal](https://platform.openai.com/plugins). Check the [submission guide](https://developers.openai.com/plugins/deploy/submission) and [guidelines](https://developers.openai.com/plugins/plugin-guidelines) for execution and generic dispatch restrictions. Neither the live order tool nor the research dispatcher has been cleared by review.
2. Provide an isolated PAPER reviewer login with no linked live account, sufficient simulated funds, a US factor, a completed analysis and a completed strategy backtest. Store credentials only in the portal.
3. All eight cases remain unrun in ChatGPT. Record the OAuth consent flow, factors, report views, portfolio and paper order status. Show the difference between acceptance and execution. Record any rejected or unavailable operations. Supply a reviewer-accessible video.
4. After authorization to upload, verify the draft metadata, domain challenge, actual granted scopes, tools and review cases. Check Web and Dots separately before claiming compatibility.
