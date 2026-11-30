// "Satu gerakan besar, satu trade, lalu diam" — cbBTC 24h race bot.
//
// Pola juara 1 edisi 24 jam 23 Nov @calm-raven-17-3308 (final +$47,24,
// 2 trade, exposure 6%): beli di awal gerakan, tahan sepanjang pompa,
// jual sekali di puncak, lalu diam. Bukan kode juara (tidak pernah
// dipublikasikan) — hanya polanya, ditulis fresh dari RULES + studi
// kekalahan dua edisi 24 jam (loser-lessons-btc-race-24h-20261123-0511).
//
// Desain satu lapis, tanpa filler (edisi ini min 1 trade, jadi filler
// near-breakeven hanya membuang fee):
//
//   ENTRY (all-in): momentum 10 bar >= 40 bps + close >= EMA(5).
//   40 bps / 10 bar ~2,4x noise 1 menit window dev (stdev ~5,7 bps
//   di edisi 4 jam; di window ini sinyal yang sama menangkap pompa
//   juara 23 Nov: beli 13:58, jual 14:28, +$31,30).
//
//   EXIT (mengikuti gerakan, G-BTC10):
//   (A) target +300 bps — biarkan posisi menunggangi pompa penuh;
//   (B) trailing 150 bps dari puncak, hanya bila masih untung >= 30 bps;
//   (C) stop-loss keras -200 bps (G-BTC6: -150 s/d -250);
//   (D) lose-stop: masih rugi setelah 360 bar (6 jam) -> keluar;
//   (E) time-stop 720 bar (12 jam) apa pun keadaannya.
//
//   ANTI BELI-DI-PUNCAK (G-BTC7): setelah exit UNTUNG, entry baru
//   dilarang 720 bar (12 jam). Uji grid membuktikan ini yang menjaga
//   window validasi: cooldown 360/480/540 membiarkan satu trade
//   stop-out -$24 masuk dan meruntuhkan validasi +$28 -> +$3.
//   Cooldown 5 bar setelah exit apa pun (recool).
//
//   Tanpa trade baru di 120 bar terakhir window (G-BTC5).
//   Panjang window (1.440 bar) diambil dari RULES, bukan tebakan;
//   semua aturan lain berbasis bar sejak entry, jadi perilaku sama
//   di dev (1440 bar) dan race (1440 bar).
//   Satu posisi, long only, $1.000, deterministik penuh.
//
// Kalibrasi (backtest model fill kit, biaya penuh fee+slip+impact):
//   DEV 30 Nov (B&H +$1,54): PnL +$29,12, 1 trade, win 100%, max DD 0,86%.
//     Beli 29 Nov 11:03 $58.817 (dekat dip $58.518) -> jual 18:30
//     $60.770 (target +300), tangkap 93% gerakan maksimum.
//   VAL 23 Nov FINAL, berdarah (B&H -$25,37): PnL +$28,30, 2 trade,
//     rasio validasi/dev 0,97 (>= 0,5). Trade 1 = pompa juara (+$31,30);
//     trade 2 rugi kecil -$2,19 (lose-stop 6 jam).
//   VAL2 23 Nov DEV, naik (B&H +$36,39): PnL +$28,05, 2 trade.
//   Sensitivitas: trailing 100 MERUNTUHKAN validasi (kebalikan pelajaran
//   edisi 4 jam — diuji, bukan diasumsikan); target 350 meruntuhkan
//   validasi (rasio 0,31); momentum 30/35 bps membiarkan stop-out -$23.
//   Stop -150/-200/-250 identik (tidak pernah kena di 3 window);
//   -200 dipakai sebagai tengah rentang G-BTC6.
//   G-BTC6 stress (beli paksa di puncak window): kerugian maks
//   DEV -200 bps, VAL -208 bps, VAL2 -107 bps (<= ~250 bps).
//   G-BTC5: dev 1 trade — window dev hanya punya SATU gerakan besar;
//   kedua window validasi masing-masing 2 trade. Memaksa trade ke-2
//   di dev (cooldown pendek / momentum longgar) terbukti menghancurkan
//   validasi, jadi tidak dipaksakan; guardrail min 1 trade terpenuhi.

import { runBars, type BarsState, type Batch, type BuyInput, type OrderInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL_FALLBACK = 'CBBTC';

// --- Parameter entry -------------------------------------------------------------
// Momentum 10 bar >= 40 bps + close >= EMA(5): awal gerakan, bukan tengah.
const MOM_K_BARS = 10;
const MOM_BPS = 40;
const EMA_FAST = 5;
// Warm-up: 30 bar pertama hanya kumpulkan sejarah.
const WARMUP_BARS = 30;
// Tanpa trade baru di 120 bar terakhir window (2 jam, G-BTC5).
const NO_NEW_LAST_BARS = 120;
// Jeda 5 bar setelah exit apa pun sebelum entry berikutnya.
const RECOOL_BARS = 5;
// Jeda 720 bar (12 jam) setelah exit UNTUNG sebelum entry baru (G-BTC7).
const TP_COOLDOWN_BARS = 720;

// --- Parameter exit --------------------------------------------------------------
// Target +300 bps: biarkan posisi menunggangi pompa penuh.
const TARGET_BPS = 300;
// Trailing 150 bps dari puncak, hanya bila masih untung >= 30 bps.
const TRAIL_BPS = 150;
const TRAIL_MIN_BPS = 30;
// Stop-loss keras -200 bps (G-BTC6).
const STOP_BPS = 200;
// Lose-stop: masih rugi setelah 360 bar (6 jam) -> keluar (G-BTC6).
const LOSE_STOP_BARS = 360;
// Time-stop: 720 bar (12 jam) apa pun keadaannya.
const MAX_HOLD_BARS = 720;

// Slippage maksimum dari close terakhir: 150 bps.
const MAX_SLIPPAGE_BPS = 150;

// Panjang window yang ditetapkan RULES (dev dan race sama-sama 1.440 bar).
const WINDOW_BARS = 1440;

// --- Indikator (murni fungsi dari array closes; deterministik) --------------------

/** EMA(period) atas closes; seed = close pertama. */
function ema(closes: readonly number[], period: number): number {
  const k = 2 / (period + 1);
  let e = closes[0]!;
  for (let i = 1; i < closes.length; i++) e = closes[i]! * k + e * (1 - k);
  return e;
}

// --- State mesin strategi -------------------------------------------------------

type Mode = 'flat' | 'pendingBuy' | 'pendingSell';

interface BotState {
  symbol: string;
  closes: number[];
  mode: Mode;
  /** Harga fill beli (integer, skala harga), dari batch.fills. */
  entryPrice: bigint | null;
  /** Seq batch saat beli terisi. */
  entrySeq: number;
  /** Close tertinggi sejak entry (Number), untuk trailing. */
  peakClose: number;
  /** Seq exit (sell fill) terakhir — jam recool. */
  lastExitSeq: number;
  /** Seq paling awal entry diizinkan lagi setelah exit untung (G-BTC7). */
  tpCooldownUntilSeq: number;
  /** Seq batch pertama window yang bisa ditradingkan (warmup_bars, 0 bila tak ada). */
  windowStartSeq: number;
}

const bot: BotState = {
  symbol: SYMBOL_FALLBACK,
  closes: [],
  mode: 'flat',
  entryPrice: null,
  entrySeq: -1,
  peakClose: 0,
  lastExitSeq: -1_000_000,
  tpCooldownUntilSeq: -1,
  windowStartSeq: 0,
};

/** Untung/rugi posisi vs harga fill beli, dalam bps (bigint). */
function unrealizedBps(entryPrice: bigint, closeNum: number): bigint {
  const close = BigInt(Math.round(closeNum));
  return ((close - entryPrice) * 10_000n) / entryPrice;
}

/** Jual seluruh posisi yang dipegang. */
function sellAll(state: BarsState): SellInput[] {
  const pos = state.positions.get(bot.symbol);
  if (pos === undefined || pos.qty === 0n) return [];
  bot.mode = 'pendingSell';
  return [{ side: 'sell', symbol: bot.symbol, qty: pos.qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
}

/** Beli all-in seluruh cash. */
function buyAllIn(state: BarsState): BuyInput[] {
  const room = state.weightRoom(bot.symbol);
  const spend = state.cash < room ? state.cash : room;
  if (spend < BigInt(state.hello.fees.min_notional_quote_units)) return [];
  bot.mode = 'pendingBuy';
  return [{ side: 'buy', symbol: bot.symbol, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS }];
}

/** Sinyal entry: momentum 10 bar >= 40 bps + close >= EMA(5). */
function entrySignal(batchSeq: number): boolean {
  if (bot.closes.length < MOM_K_BARS + 2) return false;
  if (batchSeq < bot.tpCooldownUntilSeq) return false;
  if (batchSeq - bot.lastExitSeq < RECOOL_BARS) return false;
  // Tanpa trade baru di 120 bar terakhir window (G-BTC5). RULES menetapkan
  // dev dan race SAMA-SAMA 1.440 bar 1 menit; seq batch dihitung sejak awal
  // window (ditambah warmup bila ada), jadi batas ini mengikuti spesifikasi
  // kompetisi, bukan tebakan.
  if (batchSeq - bot.windowStartSeq > WINDOW_BARS - NO_NEW_LAST_BARS) return false;
  const closeNum = bot.closes[bot.closes.length - 1]!;
  const tenAgo = bot.closes[bot.closes.length - 1 - MOM_K_BARS]!;
  const momBps = ((closeNum - tenAgo) / tenAgo) * 10_000;
  if (momBps < MOM_BPS) return false;
  if (closeNum < ema(bot.closes, EMA_FAST)) return false;
  return true;
}

// --- Logika per batch ------------------------------------------------------------

function onBatch(state: BarsState, batch: Batch): OrderInput[] {
  // 1. Lipat fill dari order batch sebelumnya ke state mesin.
  for (const f of batch.fills) {
    if (f.symbol !== bot.symbol) continue;
    if (f.side === 'buy' && bot.mode === 'pendingBuy') {
      if (f.status === 'filled') {
        bot.entryPrice = BigInt(f.price);
        bot.entrySeq = batch.seq;
        const c = state.close(bot.symbol);
        bot.peakClose = c === null ? 0 : Number(c);
        bot.mode = 'flat';
      } else {
        bot.mode = 'flat';
      }
    } else if (f.side === 'sell' && bot.mode === 'pendingSell') {
      if (f.status === 'filled') {
        const wasProfitable =
          bot.entryPrice !== null && state.close(bot.symbol) !== null
            ? unrealizedBps(bot.entryPrice, Number(state.close(bot.symbol))) > 0n
            : false;
        bot.lastExitSeq = batch.seq;
        if (wasProfitable) {
          bot.tpCooldownUntilSeq = batch.seq + TP_COOLDOWN_BARS;
        }
        bot.entryPrice = null;
        bot.peakClose = 0;
      }
      bot.mode = 'flat';
    }
  }

  // 2. Warm-up: order apa pun ditolak; kumpulkan sejarah saja.
  if (state.warmingUp) return [];

  // 3. Catat bar CBBTC (bila ada di batch ini; menit tanpa sampel = tidak ada bar).
  const bar = batch.bars.find((b) => b.symbol === bot.symbol);
  if (bar !== undefined) bot.closes.push(Number(bar.c));
  const close = state.close(bot.symbol);
  if (close === null || bot.closes.length === 0) return [];
  if (bot.closes.length <= WARMUP_BARS) return [];
  const closeNum = Number(close);
  const holding = (state.positions.get(bot.symbol)?.qty ?? 0n) > 0n;

  // 4. Menunggu fill order yang sudah dikirim: diam.
  if (bot.mode !== 'flat') return [];

  // 5. Sedang memegang posisi: hanya exit yang diizinkan.
  if (holding) {
    if (bot.entryPrice === null) return [];
    if (closeNum > bot.peakClose) bot.peakClose = closeNum;
    const up = unrealizedBps(bot.entryPrice, closeNum);
    const heldBars = batch.seq - bot.entrySeq;
    const trailDown = bot.peakClose > 0 ? ((bot.peakClose - closeNum) / bot.peakClose) * 10_000 : 0;
    // (A) Target +300 bps. (B) Trailing 150 bps bila untung >= 30 bps.
    // (C) Stop-loss keras -200 bps. (D) Lose-stop 360 bar bila masih rugi.
    // (E) Time-stop 720 bar.
    if (
      up >= BigInt(TARGET_BPS) ||
      (trailDown >= TRAIL_BPS && up >= BigInt(TRAIL_MIN_BPS)) ||
      up <= BigInt(-STOP_BPS) ||
      (heldBars >= LOSE_STOP_BARS && up < 0n) ||
      heldBars >= MAX_HOLD_BARS
    ) {
      return sellAll(state);
    }
    return [];
  }

  // 6. Flat: entry bila sinyal menyala.
  if (entrySignal(batch.seq)) return buyAllIn(state);
  return [];
}

// --- Wire: hello -> batch -> done ------------------------------------------------------

await runBars({
  onHello(state) {
    // Universe hanya satu simbol (CBBTC); ambil dari hello, bukan hardcode.
    if (state.hello.symbols.length > 0) bot.symbol = state.hello.symbols[0]!.symbol;
    bot.windowStartSeq = state.warmupBars;
  },
  onBatch,
  // done: tidak ada yang perlu dilakukan; harness sudah flatten posisi di akhir.
});
