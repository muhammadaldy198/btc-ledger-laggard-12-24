# BTC Ledger Laggard 12/24

[![make.fun bounty](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounties/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=makefun_bounty&utm_content=badge)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/muhammadaldy198/btc-ledger-laggard-12-24/rank.svg)](https://make.fun/bounties/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/muhammadaldy198/btc-ledger-laggard-12-24/reward.svg)](https://make.fun/bounties/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A deterministic trading bot for the make.fun BTC ledger bounty. It
trades ETH, SOL and RAY quoted in BTC on 15-minute candles, favouring
whichever asset has lagged BTC most over the trailing twelve steps,
reviewed every twenty-four steps. See [STRATEGY.md](STRATEGY.md) for
the full rules it follows.

The bot is a single dependency-free TypeScript file, `main.ts`, run
with Node 22.18 or later. It reads one NDJSON candle per line on stdin
and answers each line with exactly one JSON decision on stdout:
`{"action":"hold"}`, `{"action":"buy","pct":99}` or
`{"action":"sell","pct":100}`. Malformed or unknown lines are answered
with a hold. It uses no network, no clock and no randomness, so two
runs on the same candles always agree.

## License

MIT — see [LICENSE](LICENSE).
