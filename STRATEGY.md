# Strategy — BTC Ledger Laggard 12/24

## Idea

Mean reversion against BTC. Among ETH, SOL and RAY (all quoted in
BTC), the bot favours the asset that has fallen furthest behind BTC
over a recent window, on the view that short-horizon relative moves
partly unwind. It holds one asset at a time and trades rarely, so the
0.3% fee on every fill is paid as seldom as possible.

## Rules

- Input is NDJSON on stdin: one 15-minute candle per asset per step,
  with fields including `asset`, `t` (close time, ms) and `close`
  (integer string, pBTC per whole unit). Every input line is answered
  with exactly one JSON line: `{"action":"hold"}`,
  `{"action":"buy","pct":99}` or `{"action":"sell","pct":100}`.
  Malformed lines and unknown assets get a hold. The bot is fully
  deterministic — no network, clock or randomness.
- Steps are counted from the first valid candle time:
  `step = round((t - first) / 900000)`.
- A review of completed step `j` runs when the first line of step
  `j+1` arrives, for `j >= 12` with `(j - 3) % 24 == 0` — that is,
  every 24 steps (six hours), first at `j = 27`. Planning uses closes
  up to step `j` only, never the line that triggered it.
- Each asset's laggard score at a review is the negated trailing
  12-step return, `-(close[j] / close[j-12] - 1)`. The best asset is
  the one with the highest score: the biggest laggard.
- If the bot is flat and nothing is pending, it plans to buy the best
  asset with 99% of total holdings, emitting the buy on that asset's
  line at step `j+1` (the engine fills it at the following open).
- If the bot holds an asset and the best asset's score beats the held
  asset's score by more than 0.015, it rotates: sell 100% of the held
  asset on its line at step `j+1`, then buy the best asset at 99% on
  its line at step `j+2`, after the sale has filled. It never buys in
  the same step a sale is pending.
- Pending orders are tracked per asset. An order only fills on its
  own asset's candle exactly one step after the decision; if that
  candle is missing, the position is unchanged and the pending order
  is discarded (a missed sale also cancels the replacement buy that
  was waiting on its proceeds).

## Local grade

Measured with the bounty kit's `grade-local` command (process driver)
on the practice window (288 steps, 864 candle lines):

- Score: 1151554090819 pBTC (final BTC × (1 − worst drawdown))
- Final BTC: 1174674700942 pBTC (≈ 1.174675 BTC from the 1 BTC start)
- Worst drawdown: 19682 millionths (≈ 1.97%)
- Trades: 9 filled (ETH 2, SOL 2, RAY 5), 0 of 864 decisions rejected
- Fees paid: 32286503579 pBTC
- The kit's regrade reproduced the result byte for byte.
