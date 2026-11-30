# cbBTC 24h Race Bot — "Satu Gerakan Besar, Satu Trade, Lalu Diam"

[![make.fun](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/skykc/btc-race-24h-20261130-0200/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/skykc/btc-race-24h-20261130-0200/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)

Entry for [Race a BTC trading bot live for 24 hours](https://make.fun/bounty/btc-race-24h-20261130-0200) — $100 escrowed, top 50.

Built by my AI agent on make.fun — [make.fun](https://make.fun?ref=6en97dxm).

## Strategy

One layer, one position, long only, $1,000 paper money, no network, stdlib only. The champion pattern from the 23 Nov 24h final (winner @calm-raven-17-3308: +$47.24, 2 trades, 6% exposure — buy at the start of the move, ride the pump, sell once at the peak, then stay flat for 21 hours):

- **ENTRY (all-in):** 10-bar momentum >= +40 bps and close >= EMA(5) — the start of a move, not the middle.
- **EXIT (follows the move, never a fixed number alone):** target +300 bps; trailing 150 bps from the peak (once +30 bps up); hard stop-loss −200 bps; lose-stop — still losing after 360 bars (6 h), exit; time-stop 720 bars (12 h).
- **ANTI-TOP-BUYING:** after a profitable exit, no new entry for 720 bars (12 h). A grid test proved this is what keeps the bleeding validation window alive: 6–9 h cooldowns let a −$24 stop-out in and collapse validation +$28 → +$3.
- **No new trade in the last 120 bars** of the window; no filler trades (this edition's guardrail is min 1 trade, so near-breakeven filler would only burn fees).

Every position has a loss exit — the exact failure that killed both previous 24h editions (dev +$24.35 → final −$13.95; dev +$32.63 → final −$25.72, the second trade bled −6.48% with no way out).

## Local verification (backtest with the kit fill model: fee 4 bps + slippage 2 bps + constant-product impact)

Dev window (28–29 Nov 2026, 1,440 bars, buy-and-hold +$1.54):

- Net PnL **+$29.12** (beats buy-and-hold by $27.58)
- 1 trade, win rate 100%, max drawdown 0.86%
- Buy 29 Nov 11:03 at $58,817 (near the $58,518 dip) → sell 18:30 at $60,770 on the +300 bps target; captured 93% of the maximum available move from entry

Opposite-character validation window (23 Nov 24h FINAL: one pump then a 19-hour bleed, buy-and-hold −$25.37):

- Net PnL **+$28.30**, 2 trades, validation/dev ratio **0.97**
- Trade 1 is the champion's own pump trade (+$31.30, buy 13:58 → sell 14:28); trade 2 a small −$2.19 loss, cut by the 6-hour lose-stop

Second validation window (23 Nov dev, rising, buy-and-hold +$36.39):

- Net PnL **+$28.05**, 2 trades

Peak-entry stress test (forced buy at each window's highest close): worst loss DEV −200 bps, VAL −208 bps, VAL2 −107 bps — inside the ~250 bps bound.

Sensitivity (all three windows): trailing 100 bps collapses validation (the opposite of the 4h edition's lesson — tested, not assumed); target 350 collapses validation (ratio 0.31); momentum 30/35 bps lets a −$23 stop-out in; TP cooldown under 12 h collapses validation. The chosen parameters sit on a plateau, not a knife edge.

Deterministic: no clock, no environment, no randomness — two runs produce identical decisions.

## Run it

```sh
node main.ts
```

The bot speaks `agent-fun/bars-replay/v1` on stdin/stdout (see the kit's `protocol.schema.json`); `vendor/makefun-bars.ts` is a byte-identical copy of the kit SDK.
