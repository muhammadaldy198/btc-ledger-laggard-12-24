// BTC Ledger Laggard 12/24
//
// A slow mean-reversion bot over ETH, SOL and RAY, all quoted in BTC.
// Once a day it looks at how far each asset has fallen behind BTC over
// the trailing twelve 15-minute steps and favours the biggest laggard:
// the asset whose BTC price dropped the most (or rose the least) in
// that window. It sits in a single asset at a time, bought with 99% of
// total holdings, and only rotates when another asset's laggard score
// beats the held asset's by more than 1.5 percentage points.
//
// Timing model: a review of a completed step j happens when the first
// line of step j+1 arrives, using closes up to j only. Orders decided
// on a step fill at the next step's open, so a rotation sells on the
// held asset's line at j+1 and buys the replacement on its line at
// j+2, after the sale has filled. Everything is deterministic: no
// clock, no randomness, no network.

const ASSETS: string[] = ["ETH", "SOL", "RAY"];
const STEP_MS = 900000; // one candle is fifteen minutes
const LOOKBACK = 12; // trailing steps in the laggard score
const REVIEW_EVERY = 24; // steps between reviews (six hours)
const REVIEW_OFFSET = 3; // review step j satisfies (j - 3) % 24 === 0
const ROTATE_GAP = 0.015; // score lead needed to switch assets
const BUY_PCT = 99;
const SELL_PCT = 100;
// Buying at 99 rather than 100 leaves a sliver of BTC unspent, which
// keeps the order safely inside the balance the engine checks against
// while still putting essentially the whole ledger to work.

type Pending = { asset: string; fillStep: number; afterSell: boolean };
type Plan = { asset: string; atStep: number; afterSell: boolean; sellSent: boolean };

// Close price history per asset, keyed by step index.
const closes = new Map<string, Map<number, number>>();
for (const asset of ASSETS) closes.set(asset, new Map());

let firstT: number | null = null; // close time of the first valid candle
let lastStep: number | null = null; // newest step any valid line belonged to
let held: string | null = null; // asset we believe we own, if any
let pendingBuy: Pending | null = null; // buy decided, waiting for its fill candle
let pendingSell: Pending | null = null; // sell decided, waiting for its fill candle
let sellPlan: Plan | null = null; // sell to emit on a future line
let buyPlan: Plan | null = null; // buy to emit on a future line

function closeAt(asset: string, step: number): number | undefined {
  const byStep = closes.get(asset);
  return byStep === undefined ? undefined : byStep.get(step);
}

// Laggard score at completed step j: the negated trailing return, so a
// bigger number means the asset fell further behind BTC.
function laggardScore(asset: string, j: number): number | undefined {
  const now = closeAt(asset, j);
  const then = closeAt(asset, j - LOOKBACK);
  if (now === undefined || then === undefined || then <= 0) return undefined;
  return -(now / then - 1);
}

// Decide what to do about the review of completed step j. Called at the
// first line of step j+1, before that line's own close is recorded, so
// only closes up to j can influence the choice.
function planFromReview(j: number, nextStep: number): void {
  if (j < LOOKBACK) return;
  if ((j - REVIEW_OFFSET) % REVIEW_EVERY !== 0) return;
  if (pendingBuy !== null || pendingSell !== null) return;
  if (sellPlan !== null || buyPlan !== null) return;

  let best: string | null = null;
  let bestScore = -Infinity;
  const scores = new Map<string, number>();
  for (const asset of ASSETS) {
    const score = laggardScore(asset, j);
    if (score === undefined) continue;
    scores.set(asset, score);
    if (score > bestScore) {
      bestScore = score;
      best = asset;
    }
  }
  if (best === null) return;

  if (held === null) {
    buyPlan = { asset: best, atStep: nextStep, afterSell: false, sellSent: false };
    return;
  }
  if (best === held) return;
  const heldScore = scores.get(held);
  if (heldScore === undefined) return;
  if (bestScore - heldScore > ROTATE_GAP) {
    sellPlan = { asset: held, atStep: nextStep, afterSell: false, sellSent: false };
    buyPlan = { asset: best, atStep: nextStep + 1, afterSell: true, sellSent: false };
  }
}

// Drop anything whose moment has passed without its candle showing up.
// A pending order only fills on its own asset's candle exactly one step
// after the decision; if that candle never came, the position is
// unchanged and the order is forgotten. A missed sale also cancels the
// replacement buy that was waiting on its proceeds.
function expireStale(step: number): void {
  if (pendingSell !== null && pendingSell.fillStep < step) {
    pendingSell = null;
    if (pendingBuy !== null && pendingBuy.afterSell) pendingBuy = null;
    if (buyPlan !== null && buyPlan.afterSell) buyPlan = null;
  }
  if (pendingBuy !== null && pendingBuy.fillStep < step) {
    pendingBuy = null;
  }
  if (sellPlan !== null && sellPlan.atStep < step) {
    sellPlan = null;
    if (buyPlan !== null && buyPlan.afterSell) buyPlan = null;
  }
  if (buyPlan !== null && buyPlan.atStep < step) {
    buyPlan = null;
  }
}

// Answer one input line with exactly one decision line.
function answer(line: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return '{"action":"hold"}';
  }
  if (parsed === null || typeof parsed !== "object") return '{"action":"hold"}';
  const msg = parsed as Record<string, unknown>;
  const asset = msg.asset;
  const t = msg.t;
  const closeRaw = msg.close;
  if (typeof asset !== "string" || !ASSETS.includes(asset)) return '{"action":"hold"}';
  if (typeof t !== "number" || !Number.isFinite(t)) return '{"action":"hold"}';
  if (typeof closeRaw !== "string" || !/^[0-9]+$/.test(closeRaw)) return '{"action":"hold"}';
  const close = Number(closeRaw);
  if (!(close > 0)) return '{"action":"hold"}';

  if (firstT === null) firstT = t;
  const step = Math.round((t - firstT) / STEP_MS);
  if (step < 0) return '{"action":"hold"}';

  if (lastStep === null || step > lastStep) {
    // First line of a fresh step: clear stale plans, then review the
    // step that just completed before recording this line's close.
    expireStale(step);
    planFromReview(step - 1, step);
    lastStep = step;
  }

  // An order decided last step filled at this candle's open, which is
  // already in the past by the time this line is answered.
  if (pendingSell !== null && pendingSell.asset === asset && pendingSell.fillStep === step) {
    pendingSell = null;
    held = null;
  }
  if (pendingBuy !== null && pendingBuy.asset === asset && pendingBuy.fillStep === step) {
    pendingBuy = null;
    held = asset;
  }

  const byStep = closes.get(asset);
  if (byStep !== undefined) byStep.set(step, close);

  if (sellPlan !== null && sellPlan.asset === asset && sellPlan.atStep === step) {
    sellPlan = null;
    pendingSell = { asset, fillStep: step + 1, afterSell: false };
    if (buyPlan !== null && buyPlan.afterSell) buyPlan.sellSent = true;
    return `{"action":"sell","pct":${SELL_PCT}}`;
  }
  if (buyPlan !== null && buyPlan.asset === asset && buyPlan.atStep === step) {
    const plan = buyPlan;
    buyPlan = null;
    if (plan.afterSell && !plan.sellSent) return '{"action":"hold"}';
    pendingBuy = { asset, fillStep: step + 1, afterSell: plan.afterSell };
    return `{"action":"buy","pct":${BUY_PCT}}`;
  }
  return '{"action":"hold"}';
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk: string) => {
  buffer += chunk;
  let cut = buffer.indexOf("\n");
  while (cut >= 0) {
    const line = buffer.slice(0, cut);
    buffer = buffer.slice(cut + 1);
    process.stdout.write(answer(line) + "\n");
    cut = buffer.indexOf("\n");
  }
});
process.stdin.on("end", () => {
  if (buffer.length > 0) {
    process.stdout.write(answer(buffer) + "\n");
    buffer = "";
  }
});
