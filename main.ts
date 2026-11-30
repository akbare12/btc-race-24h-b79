// Vol-Scaled True-Anchor Washout Sniper V67 — BTC race 24h (btc-race-24h-20261130-0200)
// L1 vol-scaled dip | L2 true-anchor latch arming | L3 trough+8 rebound trigger | L4 one-chunk-per-bar staged entry/exit | L5 insurance micro-buy
// Params: k_vol 4.2, anchor offset -95, TP +280, SL -180 (positive, gain <= -SL), stages 3, chunk $296/bar, trough 8, rebound +20, trailing +130/80, cooldown 120, window 60-1350, max 2 shots.
import { runBars } from './vendor/makefun-bars.ts';
const KV = 4.2, OFF = 95, TP = 280, SL = 180, CHUNK = 296_000_000n, TRAIL_ARM = 130, TRAIL_GIVE = 80, COOL = 120, WIN_LO = 60, WIN_HI = 1350, TWAIT = 8, REB = 20, MICRO = 1_500_000n, USDC = 1_000_000n;
let SYM = 'CBBTC';
const closes: number[] = []; const rets: number[] = [];
let open0: number | null = null, maxC480 = 0, armed = false, trough = 0, troughBar = -1, entering = false, stage = 0, shot = 0, trades = 0, peakGain = -1e9, lastSellBar = -1e9, microDone = false;
let pend: { cid: string; st: number; until: number } | null = null; let target = 0, deadline = -1, curShot = 0;
const cid = (s: number, st: number, b: number) => `s${s}st${st}b${b}`;
const sma = (n: number) => { const a = closes.slice(-n); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; };
const rmsVol = () => { const a = rets.slice(-120); if (!a.length) return 0; return Math.sqrt(a.reduce((x, y) => x + y * y, 0) / a.length) * Math.sqrt(60); };
const rb = (n: number) => { const L = closes.length; if (L <= n) return 0; const c = closes[L - 1], p = closes[L - 1 - n]; return ((c - p) / p) * 10000; };
await runBars({
  onHello(state) { SYM = state.hello.symbols[0].symbol; },
  onBatch(state, batch) {
    const i = state.seq - state.warmupBars;
    for (const f of batch.fills) {
      if (f.side === 'buy' && f.status === 'filled' && /^s\d+st\d+b\d+$/.test(f.client_id)) { const m = f.client_id.match(/^s(\d+)st(\d+)b(\d+)$/)!; const st = +m[2]; if (pend && pend.cid === f.client_id) { if (st === 1) shot = curShot; stage = st; target = st + 1; pend = null; } }
      else if (f.side === 'buy' && f.status === 'rejected' && pend && pend.cid === f.client_id) { pend = null; /* target unchanged: same stage retried next bar */ }
      else if (f.side === 'sell' && f.status === 'filled') { trades++; lastSellBar = i; armed = false; trough = 0; troughBar = -1; entering = false; stage = 0; target = 0; peakGain = -1e9; }
    }
    const cBig = state.close(SYM); if (cBig === null) return [];
    const c = Number(cBig);
    if (open0 === null) open0 = c;
    const prev = closes.length ? closes[closes.length - 1] : c; closes.push(c);
    rets.push(Math.abs((c - prev) / prev) * 10000);
    maxC480 = Math.max(...closes.slice(-480));
    if (state.warmingUp || i < 0) return [];
    const held = state.positions.get(SYM);
    const holding = !!held && held.qty > 0n;
    const orders: any[] = [];
    // ---- L5 insurance micro-buy (bar 1436, no trades yet) ----
    if (i === 1436 && trades === 0 && !holding && !microDone && state.cash >= 2n * USDC) { microDone = true; return [{ side: 'buy', symbol: SYM, notional_quote_units: MICRO, max_slippage_bps: 30, client_id: 'm1436' }]; }
    // ---- L4 exit check first when holding (fall-through to staging below, never return [] early) ----
    if (holding && held) {
      const val = state.value(SYM, held.qty); const gain = held.cost > 0n ? Number(((val - held.cost) * 10000n) / held.cost) : 0;
      if (gain > peakGain) peakGain = gain;
      if (gain <= -SL || gain >= TP || (peakGain >= TRAIL_ARM && gain <= peakGain - TRAIL_GIVE)) {
        orders.push({ side: 'sell', symbol: SYM, qty: held.qty, max_slippage_bps: 100, client_id: `x${i}` });
        return orders;
      }
    }
    // ---- L1/L2 arming (LATCH: once armed stays alive, trough tracks new lows, reset only on sell fill) ----
    const vol = rmsVol(); const dynDip = Math.max(130, KV * vol); const dropHi = maxC480 > 0 ? (1 - c / maxC480) * 10000 : 0;
    const s360 = sma(360); const anchor = open0 !== null ? Math.min(open0, s360 ?? open0) : c;
    const armCond = dropHi >= dynDip && c <= anchor * (1 - OFF / 10000);
    if (!armed && !entering && armCond && i >= WIN_LO && i <= WIN_HI && shot < 2 && i - lastSellBar >= COOL) { armed = true; trough = c; troughBar = i; }
    if (armed) {
      if (c < trough) { trough = c; troughBar = i; }
      // ---- L3 trigger: trough+8, rebound >= +20, r5 > 0, r30 >= -40 ----
      if (!entering && i - troughBar >= TWAIT && ((c - trough) / trough) * 10000 >= REB && rb(5) > 0 && rb(30) >= -40) {
        entering = true; curShot = shot + 1; stage = 0; target = 1; deadline = i + 10;
        const id = cid(curShot, 1, i); pend = { cid: id, st: 1, until: i + 10 };
        orders.push({ side: 'buy', symbol: SYM, notional_quote_units: CHUNK, max_slippage_bps: 30, client_id: id });
        return orders;
      }
      // ---- L4 staged entry: ONE chunk per bar, counted from fill, retry within 10-bar window ----
      if (entering && target >= 1 && target <= 3 && !pend) {
        if (i > deadline) { entering = false; armed = false; stage = 0; target = 0; /* retry window expired: keep partial position, abandon this shot */ }
        else if (state.cash >= CHUNK) { const id = cid(curShot, target, i); pend = { cid: id, st: target, until: i + 10 }; deadline = i + 10; orders.push({ side: 'buy', symbol: SYM, notional_quote_units: CHUNK, max_slippage_bps: 30, client_id: id }); return orders; }
      }
    }
    return orders;
  },
});
