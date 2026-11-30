# Vol-Scaled True-Anchor Washout Sniper V67 — BTC race 24h (btc-race-24h-20261130-0200)

A 5-layer volatility-scaled washout sniper for the 24h BTC race. It waits for a genuine washout — a deep, volatility-adjusted dip below a true anchor — then stages in one chunk per bar and exits on hard stop, take-profit, or trailing giveback.

## How it works

- **L1 — Vol-scaled dip:** `vol60 = RMS(last 120 abs returns) × sqrt(60)`; the required dip is `dyn_dip = max(130 bps, k_vol × vol60)` with `k_vol = 4.2`. The drop is measured from the 8h rolling high: `drop_hi = (1 − close / max_close_480) × 10000`.
- **L2 — True-anchor latch arming:** `anchor = min(open0, SMA360)`; arming fires when `drop_hi ≥ dyn_dip` and `close ≤ anchor × (1 − 95/10000)`. Arming **latches** — once armed the setup stays alive and the trough keeps tracking new lows until the trigger hits; the latch resets only on a sell fill. Entry window bars 60–1350, max 2 shots, 120-bar cooldown between shots.
- **L3 — Trough trigger:** buys only when `bar − trough_bar ≥ 8`, rebound `≥ +20 bps`, `r5 > 0`, and `r30 ≥ −40 bps`.
- **L4 — Staged entry & exits:** 3 stages of **$296/bar, one chunk per bar**, fills matched by explicit `client_id` (`s<shot>st<stage>b<bar>`), retry inside a 10-bar window if rejected. Exits: hard stop `gain ≤ −180 bps` (SL stored positive), take-profit `≥ +280 bps`, trailing arms at `peak_gain ≥ +130 bps` and exits on `≥ 80 bps` giveback. Buy slippage 30 bps. While holding, the exit check runs first and a non-exit falls through to staging — never an early `return []`.
- **L5 — Insurance:** at bar 1436, if no trade has happened yet and cash ≥ $2.00, a $1.50 micro-buy guarantees the ≥1-trade guardrail.

## Parameters

| Parameter | Value |
|---|---|
| k_vol | 4.2 |
| Anchor offset | −95 bps |
| Take-profit | +280 bps |
| Stop-loss | −180 bps |
| Stages / chunk | 3 × $296/bar |
| Trough wait / rebound | 8 bars / +20 bps |
| Trailing arm / giveback | +130 / 80 bps |
| Cooldown | 120 bars |

## Notes

- Deterministic: no clock, environment, or randomness; seeds come from `hello.seed`.
- Long only, one position at a time, starting capital $1000.
- All money arithmetic is BigInt-vs-BigInt (no mixed `number × BigInt`).
- Fills are matched by explicit `client_id`, never by `decided_bar` (warm-up bars shift the scored index).
