import type { EarlyWhaleEntryCoin } from '../types/solana';
import { playOutcomeAlertChime } from './sound';
import {
  emitBrainUpdatedEvent,
  isTokenStrictlySlBanned,
  lockTokenSlCooldown,
  recordBrainObservation,
  syncSignalsIntoSystemBrain,
} from './systemBrain';
import { scheduleDualBrainPush } from './dualBrainClientSync';
import { dispatchTelegramSignalAlert, pushAlertInboxItem } from './alertInbox';
import { assessChartContinuation } from './counterBrain';
import { evaluateDailyCircuitBreaker } from './circuitBreaker';

export type SignalMode = 'std' | 'ultra_strict';
export type SignalOutcome = 'active' | 'tp1_hit' | 'tp2_hit' | 'sl_hit';

export interface RecordedSignal {
  id: string;
  mode: SignalMode;
  chainId: string;
  mint: string;
  pairAddress: string;
  symbol: string;
  name: string;
  logoUri?: string;
  entryPriceUsd: number;
  currentPriceUsd: number;
  highPriceUsd: number;
  lowPriceUsd: number;
  tp1PriceUsd: number;
  tp2PriceUsd: number;
  slPriceUsd: number;
  roiPct: number;
  peakRoiPct: number;
  outcome: SignalOutcome;
  safetyScore: number;
  trustScore: number;
  liquidityUsd?: number;
  marketCap?: number;
  pairAgeHours?: number | null;
  priceChange5m?: number;
  priceChange1h?: number;
  buyRatio5m?: number;
  volume1h?: number;
  top10HoldersPct?: number | null;
  expectedPct?: number;
  profitFactor?: number;
  maxDrawdownPct?: number;
  closedAtTp1?: boolean;
  tp2HuntActive?: boolean;
  trailingFloorPriceUsd?: number;
  tp2PotentialScore?: number;
  closeReason?: 'tp1_locked' | 'tp1_trailing_exit' | 'tp2_hit' | 'sl_hit';
  recordedAt: number;
  lastUpdatedAt: number;
  closedAt?: number;
}

export interface SignalStatsSummary {
  total: number;
  active: number;
  tp1Hit: number;
  tp2Hit: number;
  slHit: number;
  winRatePct: number;
  avgRoiPct: number;
  avgPeakRoiPct: number;
  avgDrawdownPct: number;
  worstDrawdownPct: number | null;
  maxConsecutiveSl: number;
  currentSlStreak: number;
  bestRoiPct: number | null;
  worstRoiPct: number | null;
}

const STORAGE_KEY = 'quenvora_signal_history_v1';
const TPSL_ALERTS_KEY = 'quenvora_tpsl_alerts_v1';
const MAX_SIGNALS = 120;
const DEDUPE_WINDOW_MS = 12 * 3_600_000;
const notifiedOutcomeKeys = new Set<string>();

export function isTpSlAlertsEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(TPSL_ALERTS_KEY);
    if (raw === null) return true;
    return raw === '1';
  } catch {
    return true;
  }
}

export function setTpSlAlertsEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TPSL_ALERTS_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage quota errors
  }
}

function notifySignalOutcome(sig: {
  id: string;
  symbol: string;
  mint?: string;
  chainId: string;
  priceUsd?: number;
  roiPct: number;
  outcome: SignalOutcome;
}): void {
  if (typeof window === 'undefined') return;
  if (sig.outcome !== 'tp1_hit' && sig.outcome !== 'tp2_hit' && sig.outcome !== 'sl_hit') return;
  const dedupeKey = `${sig.id}:${sig.outcome}`;
  if (notifiedOutcomeKeys.has(dedupeKey)) return;
  notifiedOutcomeKeys.add(dedupeKey);

  const isTp = sig.outcome === 'tp1_hit' || sig.outcome === 'tp2_hit';
  const label =
    sig.outcome === 'tp2_hit'
      ? 'TP2 Hit (+50%)'
      : sig.outcome === 'tp1_hit'
      ? 'TP1 Hit (+25%)'
      : 'Stop-Loss Hit';
  const sign = sig.roiPct >= 0 ? '+' : '';
  const detail = `${sig.chainId.toUpperCase()} signal ROI ${sign}${sig.roiPct.toFixed(1)}%`;

  pushAlertInboxItem({
    id: dedupeKey,
    kind: isTp ? 'tp_hit' : 'sl_hit',
    symbol: sig.symbol,
    mint: sig.mint || '',
    chainId: sig.chainId,
    title: `${sig.symbol} · ${label}`,
    detail,
    priceUsd: sig.priceUsd,
    roiPct: sig.roiPct,
  });

  if (!isTpSlAlertsEnabled()) return;
  playOutcomeAlertChime(isTp ? 'tp' : 'sl');

  if (sig.mint) {
    dispatchTelegramSignalAlert({
      kind: 'tpsl_hit',
      mint: sig.mint,
      symbol: sig.symbol,
      chainId: sig.chainId,
      priceUsd: sig.priceUsd,
      note: `${label} · ROI ${sign}${sig.roiPct.toFixed(1)}%`,
    });
  }

  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(`${sig.symbol} · ${label}`, {
        body: detail,
        tag: dedupeKey,
      });
    }
  } catch {
    // Notification blocked or unsupported in sandboxed context
  }
}

export function loadSignalHistory(): RecordedSignal[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RecordedSignal =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as RecordedSignal).mint === 'string' &&
        typeof (item as RecordedSignal).entryPriceUsd === 'number' &&
        (item as RecordedSignal).entryPriceUsd > 0
    );
  } catch {
    return [];
  }
}

export function saveSignalHistory(signals: RecordedSignal[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(signals.slice(0, MAX_SIGNALS)));
    scheduleDualBrainPush();
  } catch {
    // Ignore storage quota errors
  }
}

export function syncExistingHistoryToBrain(): boolean {
  const all = loadSignalHistory();
  if (all.length === 0) return false;
  return syncSignalsIntoSystemBrain(all);
}

export function getCoinTradeCountMap(mode?: SignalMode): Map<string, number> {
  const counts = new Map<string, number>();
  for (const s of loadSignalHistory()) {
    if (mode && s.mode !== mode) continue;
    const key = `${s.chainId}:${s.mint.toLowerCase()}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function getCoinTradeCount(mint: string, chainId?: string, mode?: SignalMode): number {
  const ch = (chainId || 'solana').toLowerCase();
  const mk = (mint || '').toLowerCase();
  return loadSignalHistory().filter(
    (s) => (!mode || s.mode === mode) && s.chainId === ch && s.mint.toLowerCase() === mk
  ).length;
}

interface ChartMetricsSnap {
  priceChange5m?: number | null;
  priceChange1h?: number | null;
  buyRatio5m?: number | null;
  liquidityUsd?: number | null;
  volume1h?: number | null;
  top10HoldersPct?: number | null;
  safetyScore?: number | null;
  trustScore?: number | null;
  devDumpDetected?: boolean | null;
}

/**
 * Profit-first TP1/TP2/SL state machine:
 * - On SL zone breach: execute exact SL immediately (triggers 48h ban + 1-strike correction).
 * - On TP1 hit (+25%): CLOSE IMMEDIATELY to lock profit by default!
 *   ONLY leave open hunting TP2 (+50%) when live chart/on-chain strongly confirms continuation,
 *   AND protect it with a trailing floor (+15%+) so a TP1 winner can NEVER flip into a loss.
 */
function evaluateSmartExecution(sig: {
  entryPriceUsd: number;
  currentPriceUsd: number;
  highPriceUsd: number;
  lowPriceUsd: number;
  tp1PriceUsd: number;
  tp2PriceUsd: number;
  slPriceUsd: number;
  prevOutcome: SignalOutcome;
  prevClosedAt?: number;
  prevTrailingFloor?: number;
  prevTp2Hunt?: boolean;
  chart: ChartMetricsSnap;
}): {
  outcome: SignalOutcome;
  shouldCloseNow: boolean;
  closedAtTp1: boolean;
  tp2HuntActive: boolean;
  trailingFloorPriceUsd?: number;
  tp2PotentialScore: number;
  closeReason?: RecordedSignal['closeReason'];
} {
  const cont = assessChartContinuation(sig.chart);

  // Already fully closed? Never reopen.
  if (sig.prevOutcome === 'tp2_hit' || sig.prevOutcome === 'sl_hit') {
    return {
      outcome: sig.prevOutcome,
      shouldCloseNow: false,
      closedAtTp1: false,
      tp2HuntActive: false,
      tp2PotentialScore: cont.tp2Score,
    };
  }
  if (sig.prevOutcome === 'tp1_hit' && sig.prevClosedAt) {
    return {
      outcome: 'tp1_hit',
      shouldCloseNow: false,
      closedAtTp1: true,
      tp2HuntActive: false,
      trailingFloorPriceUsd: sig.prevTrailingFloor,
      tp2PotentialScore: cont.tp2Score,
    };
  }

  // Case 1: Hunting TP2 after TP1 was hit with protected trailing profit floor
  if (sig.prevOutcome === 'tp1_hit' && sig.prevTp2Hunt) {
    const floor = Math.max(
      sig.prevTrailingFloor ?? 0,
      sig.entryPriceUsd * 1.15,
      sig.tp1PriceUsd * 0.92
    );
    if (sig.tp2PriceUsd > 0 && (sig.highPriceUsd >= sig.tp2PriceUsd || sig.currentPriceUsd >= sig.tp2PriceUsd)) {
      return {
        outcome: 'tp2_hit',
        shouldCloseNow: true,
        closedAtTp1: false,
        tp2HuntActive: false,
        trailingFloorPriceUsd: floor,
        tp2PotentialScore: cont.tp2Score,
        closeReason: 'tp2_hit',
      };
    }
    // Lock profit immediately if price retreats to trailing floor OR live chart loses momentum
    if (sig.currentPriceUsd <= floor || !cont.allowTp2Hunt) {
      return {
        outcome: 'tp1_hit',
        shouldCloseNow: true,
        closedAtTp1: true,
        tp2HuntActive: false,
        trailingFloorPriceUsd: floor,
        tp2PotentialScore: cont.tp2Score,
        closeReason: 'tp1_trailing_exit',
      };
    }
    return {
      outcome: 'tp1_hit',
      shouldCloseNow: false,
      closedAtTp1: false,
      tp2HuntActive: true,
      trailingFloorPriceUsd: floor,
      tp2PotentialScore: cont.tp2Score,
    };
  }

  // Case 2: Active position — check exact SL first to enforce zero hesitation on SL protection
  if (sig.slPriceUsd > 0 && (sig.lowPriceUsd <= sig.slPriceUsd || sig.currentPriceUsd <= sig.slPriceUsd)) {
    return {
      outcome: 'sl_hit',
      shouldCloseNow: true,
      closedAtTp1: false,
      tp2HuntActive: false,
      tp2PotentialScore: cont.tp2Score,
      closeReason: 'sl_hit',
    };
  }

  // Case 3: Active position hits TP2 directly in one surge
  if (sig.tp2PriceUsd > 0 && (sig.highPriceUsd >= sig.tp2PriceUsd || sig.currentPriceUsd >= sig.tp2PriceUsd)) {
    return {
      outcome: 'tp2_hit',
      shouldCloseNow: true,
      closedAtTp1: false,
      tp2HuntActive: false,
      tp2PotentialScore: cont.tp2Score,
      closeReason: 'tp2_hit',
    };
  }

  // Case 4: Active position hits TP1 (+25%) — close immediately UNLESS chart strongly confirms TP2
  if (sig.tp1PriceUsd > 0 && (sig.highPriceUsd >= sig.tp1PriceUsd || sig.currentPriceUsd >= sig.tp1PriceUsd)) {
    if (cont.allowTp2Hunt && sig.currentPriceUsd >= sig.tp1PriceUsd * 0.98) {
      const floor = Math.max(sig.entryPriceUsd * 1.15, sig.tp1PriceUsd * 0.92);
      return {
        outcome: 'tp1_hit',
        shouldCloseNow: false,
        closedAtTp1: false,
        tp2HuntActive: true,
        trailingFloorPriceUsd: floor,
        tp2PotentialScore: cont.tp2Score,
      };
    }
    return {
      outcome: 'tp1_hit',
      shouldCloseNow: true,
      closedAtTp1: true,
      tp2HuntActive: false,
      trailingFloorPriceUsd: sig.entryPriceUsd * 1.25,
      tp2PotentialScore: cont.tp2Score,
      closeReason: 'tp1_locked',
    };
  }

  return {
    outcome: sig.prevOutcome,
    shouldCloseNow: false,
    closedAtTp1: false,
    tp2HuntActive: false,
    tp2PotentialScore: cont.tp2Score,
  };
}

export function recordQualifiedSignals(
  coins: EarlyWhaleEntryCoin[],
  mode: SignalMode
): { signals: RecordedSignal[]; changed: boolean } {
  const existing = loadSignalHistory();
  if (!Array.isArray(coins) || coins.length === 0) {
    return { signals: existing, changed: false };
  }

  const now = Date.now();
  let changed = false;
  const next = [...existing];

  for (const coin of coins) {
    if (!coin?.mint || !Number.isFinite(coin.priceUsd) || coin.priceUsd <= 0) continue;
    const chainId = (coin.chainId || 'solana').toLowerCase();
    const recentIdx = next.findIndex(
      (s) =>
        s.mode === mode &&
        s.chainId === chainId &&
        s.mint.toLowerCase() === coin.mint.toLowerCase() &&
        now - s.recordedAt < DEDUPE_WINDOW_MS
    );

    if (recentIdx >= 0) {
      const cur = next[recentIdx];
      const nextPrice = coin.priceUsd;
      const high = Math.max(cur.highPriceUsd, nextPrice);
      const low = Math.min(cur.lowPriceUsd, nextPrice);
      const roiPct = Number((((nextPrice - cur.entryPriceUsd) / cur.entryPriceUsd) * 100).toFixed(2));
      const peakRoiPct = Number((((high - cur.entryPriceUsd) / cur.entryPriceUsd) * 100).toFixed(2));
      const maxDrawdownPct = Number(
        Math.min(0, ((low - cur.entryPriceUsd) / cur.entryPriceUsd) * 100).toFixed(2)
      );
      const exec = evaluateSmartExecution({
        entryPriceUsd: cur.entryPriceUsd,
        currentPriceUsd: nextPrice,
        highPriceUsd: high,
        lowPriceUsd: low,
        tp1PriceUsd: cur.tp1PriceUsd,
        tp2PriceUsd: cur.tp2PriceUsd,
        slPriceUsd: cur.slPriceUsd,
        prevOutcome: cur.outcome,
        prevClosedAt: cur.closedAt,
        prevTrailingFloor: cur.trailingFloorPriceUsd,
        prevTp2Hunt: cur.tp2HuntActive,
        chart: {
          priceChange5m: coin.priceChange5m,
          priceChange1h: coin.priceChange1h,
          buyRatio5m: coin.buyRatio5m,
          liquidityUsd: coin.liquidityUsd,
          volume1h: coin.volume1h,
          top10HoldersPct: coin.top10HoldersPct,
          safetyScore: coin.rugSafetyScore,
          trustScore: coin.whaleTrustScore,
          devDumpDetected: coin.devDumpDetected,
        },
      });
      const outcome = exec.outcome;
      if (
        Math.abs(nextPrice - cur.currentPriceUsd) > cur.currentPriceUsd * 0.0005 ||
        outcome !== cur.outcome ||
        exec.shouldCloseNow ||
        (!cur.logoUri && coin.logoUri) ||
        cur.maxDrawdownPct === undefined
      ) {
        next[recentIdx] = {
          ...cur,
          logoUri: cur.logoUri || coin.logoUri,
          currentPriceUsd: nextPrice,
          highPriceUsd: high,
          lowPriceUsd: low,
          roiPct,
          peakRoiPct,
          maxDrawdownPct,
          outcome,
          closedAtTp1: exec.closedAtTp1 || cur.closedAtTp1,
          tp2HuntActive: exec.tp2HuntActive,
          trailingFloorPriceUsd: exec.trailingFloorPriceUsd ?? cur.trailingFloorPriceUsd,
          tp2PotentialScore: exec.tp2PotentialScore,
          closeReason: exec.closeReason ?? cur.closeReason,
          lastUpdatedAt: now,
          closedAt: exec.shouldCloseNow ? now : cur.closedAt,
        };
        if (outcome === 'sl_hit') {
          lockTokenSlCooldown({
            mint: cur.mint,
            pairAddress: cur.pairAddress || coin.pairAddress,
            chainId: cur.chainId,
            symbol: cur.symbol,
            roiPct,
            slAt: now,
          });
        }
        if (outcome !== cur.outcome || exec.shouldCloseNow) {
          recordBrainObservation(next[recentIdx]);
          notifySignalOutcome({
            id: cur.id,
            symbol: cur.symbol,
            mint: cur.mint,
            chainId: cur.chainId,
            priceUsd: coin.priceUsd,
            roiPct,
            outcome,
          });
          emitBrainUpdatedEvent(mode);
        }
        changed = true;
      }
      continue;
    }

    if (
      isTokenStrictlySlBanned({
        mint: coin.mint,
        pairAddress: coin.pairAddress,
        symbol: coin.symbol,
        chainId,
        marketCap: coin.marketCap,
      })
    ) {
      continue;
    }

    // Daily max-loss circuit breaker: pause NEW entries when daily SL or net-loss limit is reached
    // (existing open positions above continue to be updated for TP1 profit locks and SL protection)
    if (evaluateDailyCircuitBreaker(next, now).tripped) {
      continue;
    }

    // Core rule: coins traded >= 2 times lose momentum unless live chart strongly confirms continuation
    const priorTrades = next.filter(
      (s) => s.mode === mode && s.chainId === chainId && s.mint.toLowerCase() === coin.mint.toLowerCase()
    ).length;
    const contCheck = assessChartContinuation({
      priceChange5m: coin.priceChange5m,
      priceChange1h: coin.priceChange1h,
      buyRatio5m: coin.buyRatio5m,
      liquidityUsd: coin.liquidityUsd,
      volume1h: coin.volume1h,
      top10HoldersPct: coin.top10HoldersPct,
      safetyScore: coin.rugSafetyScore,
      trustScore: coin.whaleTrustScore,
      devDumpDetected: coin.devDumpDetected,
      priorTradeCount: priorTrades,
    });
    if (priorTrades >= 2 && !contCheck.allowReentryAfterTwoTrades) {
      continue;
    }

    const tp1 =
      coin.target25PriceUsd && coin.target25PriceUsd > coin.priceUsd
        ? coin.target25PriceUsd
        : coin.priceUsd * 1.25;
    const tp2 =
      coin.target50PriceUsd && coin.target50PriceUsd > tp1
        ? coin.target50PriceUsd
        : coin.priceUsd * 1.5;
    const sl =
      coin.stopLossPriceUsd && coin.stopLossPriceUsd > 0 && coin.stopLossPriceUsd < coin.priceUsd
        ? coin.stopLossPriceUsd
        : coin.priceUsd * 0.88;

    next.unshift({
      id: `${mode}:${chainId}:${coin.mint.toLowerCase()}:${now}`,
      mode,
      chainId,
      mint: coin.mint,
      pairAddress: coin.pairAddress,
      symbol: coin.symbol,
      name: coin.name,
      logoUri: coin.logoUri,
      entryPriceUsd: coin.priceUsd,
      currentPriceUsd: coin.priceUsd,
      highPriceUsd: coin.priceUsd,
      lowPriceUsd: coin.priceUsd,
      tp1PriceUsd: tp1,
      tp2PriceUsd: tp2,
      slPriceUsd: sl,
      roiPct: 0,
      peakRoiPct: 0,
      outcome: 'active',
      safetyScore: coin.rugSafetyScore,
      trustScore: coin.whaleTrustScore ?? 0,
      liquidityUsd: Number.isFinite(coin.liquidityUsd) ? coin.liquidityUsd : undefined,
      marketCap: Number.isFinite(coin.marketCap) ? coin.marketCap : undefined,
      pairAgeHours:
        coin.pairAgeHours ??
        (coin.pairCreatedAt ? Number(((now - coin.pairCreatedAt) / 3_600_000).toFixed(2)) : null),
      priceChange5m: Number.isFinite(coin.priceChange5m) ? coin.priceChange5m : undefined,
      priceChange1h: Number.isFinite(coin.priceChange1h) ? coin.priceChange1h : undefined,
      buyRatio5m: typeof coin.buyRatio5m === 'number' && Number.isFinite(coin.buyRatio5m) ? coin.buyRatio5m : undefined,
      volume1h: Number.isFinite(coin.volume1h) ? coin.volume1h : undefined,
      top10HoldersPct: coin.top10HoldersPct ?? null,
      expectedPct: coin.expectancy?.expectedPct,
      profitFactor: coin.expectancy?.profitFactor,
      tp2PotentialScore: contCheck.tp2Score,
      maxDrawdownPct: 0,
      recordedAt: now,
      lastUpdatedAt: now,
    });
    const modeLabel = mode === 'ultra_strict' ? 'Ultra-Strict Swing' : 'Strict Selection';
    pushAlertInboxItem({
      id: `sig:${mode}:${chainId}:${coin.mint.toLowerCase()}:${Math.floor(now / (6 * 3_600_000))}`,
      kind: 'strict_signal',
      symbol: coin.symbol,
      mint: coin.mint,
      chainId,
      title: `${coin.symbol} · ${modeLabel}`,
      detail: `${chainId.toUpperCase()} · Safety ${coin.rugSafetyScore}/100 · Target +25% / +50%`,
      priceUsd: coin.priceUsd,
      url: coin.url,
    });
    if (isTpSlAlertsEnabled()) {
      dispatchTelegramSignalAlert({
        kind: 'strict_signal',
        mint: coin.mint,
        symbol: coin.symbol,
        name: coin.name,
        chainId,
        priceUsd: coin.priceUsd,
        note: `${modeLabel} · Safety ${coin.rugSafetyScore}/100 · TP1 +25% / TP2 +50% / SL -12%`,
        url: coin.url,
      });
    }
    changed = true;
  }

  const trimmed = next.slice(0, MAX_SIGNALS);
  if (changed) {
    saveSignalHistory(trimmed);
  }
  return { signals: trimmed, changed };
}

/**
 * Updates prices & outcomes ONLY for already-open signals using live scan quotes
 * so stop-loss breaches lock into the 48h ban within seconds without logging banned tokens.
 */
export function updateOpenSignalsFromLiveCoins(
  coins: Array<{
    mint: string;
    pairAddress?: string;
    chainId?: string;
    priceUsd: number;
    priceChange5m?: number;
    priceChange1h?: number;
    buyRatio5m?: number;
    liquidityUsd?: number;
    volume1h?: number;
    top10HoldersPct?: number | null;
    rugSafetyScore?: number;
    whaleTrustScore?: number;
    devDumpDetected?: boolean;
  }>,
  mode?: SignalMode
): boolean {
  if (!Array.isArray(coins) || coins.length === 0) return false;
  const all = loadSignalHistory();
  if (all.length === 0) return false;
  const quoteByMint = new Map<string, (typeof coins)[number]>();
  const quoteByPair = new Map<string, (typeof coins)[number]>();
  for (const c of coins) {
    if (!Number.isFinite(c.priceUsd) || c.priceUsd <= 0) continue;
    if (c.mint) quoteByMint.set(c.mint.toLowerCase(), c);
    if (c.pairAddress) quoteByPair.set(c.pairAddress.toLowerCase(), c);
  }
  if (quoteByMint.size === 0 && quoteByPair.size === 0) return false;

  const now = Date.now();
  let changed = false;
  let outcomeChanged = false;
  const next = all.map((sig) => {
    if (mode && sig.mode !== mode) return sig;
    if (sig.outcome === 'tp2_hit' || sig.outcome === 'sl_hit') return sig;
    if (sig.outcome === 'tp1_hit' && sig.closedAt) return sig;
    const quote =
      quoteByMint.get(sig.mint.toLowerCase()) ??
      (sig.pairAddress ? quoteByPair.get(sig.pairAddress.toLowerCase()) : undefined);
    const livePrice = quote?.priceUsd;
    if (!quote || !livePrice || livePrice <= 0) return sig;
    const high = Math.max(sig.highPriceUsd, livePrice);
    const low = Math.min(sig.lowPriceUsd, livePrice);
    const roiPct = Number((((livePrice - sig.entryPriceUsd) / sig.entryPriceUsd) * 100).toFixed(2));
    const peakRoiPct = Number((((high - sig.entryPriceUsd) / sig.entryPriceUsd) * 100).toFixed(2));
    const maxDrawdownPct = Number(
      Math.min(0, ((low - sig.entryPriceUsd) / sig.entryPriceUsd) * 100).toFixed(2)
    );
    const exec = evaluateSmartExecution({
      entryPriceUsd: sig.entryPriceUsd,
      currentPriceUsd: livePrice,
      highPriceUsd: high,
      lowPriceUsd: low,
      tp1PriceUsd: sig.tp1PriceUsd,
      tp2PriceUsd: sig.tp2PriceUsd,
      slPriceUsd: sig.slPriceUsd,
      prevOutcome: sig.outcome,
      prevClosedAt: sig.closedAt,
      prevTrailingFloor: sig.trailingFloorPriceUsd,
      prevTp2Hunt: sig.tp2HuntActive,
      chart: {
        priceChange5m: quote.priceChange5m ?? sig.priceChange5m,
        priceChange1h: quote.priceChange1h ?? sig.priceChange1h,
        buyRatio5m: quote.buyRatio5m ?? sig.buyRatio5m,
        liquidityUsd: quote.liquidityUsd ?? sig.liquidityUsd,
        volume1h: quote.volume1h ?? sig.volume1h,
        top10HoldersPct: quote.top10HoldersPct ?? sig.top10HoldersPct,
        safetyScore: quote.rugSafetyScore ?? sig.safetyScore,
        trustScore: quote.whaleTrustScore ?? sig.trustScore,
        devDumpDetected: quote.devDumpDetected,
      },
    });
    const outcome = exec.outcome;
    if (
      Math.abs(livePrice - sig.currentPriceUsd) <= sig.currentPriceUsd * 0.0005 &&
      outcome === sig.outcome &&
      !exec.shouldCloseNow
    ) {
      return sig;
    }
    changed = true;
    const updatedSig: RecordedSignal = {
      ...sig,
      currentPriceUsd: livePrice,
      highPriceUsd: high,
      lowPriceUsd: low,
      roiPct,
      peakRoiPct,
      maxDrawdownPct,
      outcome,
      closedAtTp1: exec.closedAtTp1 || sig.closedAtTp1,
      tp2HuntActive: exec.tp2HuntActive,
      trailingFloorPriceUsd: exec.trailingFloorPriceUsd ?? sig.trailingFloorPriceUsd,
      tp2PotentialScore: exec.tp2PotentialScore,
      closeReason: exec.closeReason ?? sig.closeReason,
      lastUpdatedAt: now,
      closedAt: exec.shouldCloseNow ? now : sig.closedAt,
    };
    if (outcome === 'sl_hit') {
      lockTokenSlCooldown({
        mint: sig.mint,
        pairAddress: sig.pairAddress,
        chainId: sig.chainId,
        symbol: sig.symbol,
        roiPct,
        slAt: updatedSig.closedAt ?? now,
      });
    }
    if (outcome !== sig.outcome || exec.shouldCloseNow) {
      outcomeChanged = true;
      recordBrainObservation(updatedSig);
      notifySignalOutcome({
        id: sig.id,
        symbol: sig.symbol,
        mint: sig.mint,
        chainId: sig.chainId,
        priceUsd: updatedSig.currentPriceUsd,
        roiPct,
        outcome,
      });
    }
    return updatedSig;
  });

  if (changed) {
    saveSignalHistory(next);
    if (outcomeChanged) {
      emitBrainUpdatedEvent(mode);
    }
  }
  return outcomeChanged || changed;
}

export async function refreshSignalPricesLive(mode?: SignalMode): Promise<RecordedSignal[]> {
  const all = loadSignalHistory();
  const targets = all.filter(
    (s) =>
      (!mode || s.mode === mode) &&
      (s.outcome === 'active' || (s.outcome === 'tp1_hit' && !s.closedAt && s.tp2HuntActive))
  );
  if (targets.length === 0) return all;

  const uniqueMints = Array.from(new Set(targets.map((t) => t.mint))).slice(0, 60);
  interface LiveDexSnap {
    price: number;
    liq: number;
    priceChange5m?: number;
    priceChange1h?: number;
    buyRatio5m?: number;
    volume1h?: number;
  }
  const snapMap = new Map<string, LiveDexSnap>();

  const chunks: string[][] = [];
  for (let i = 0; i < uniqueMints.length; i += 30) {
    chunks.push(uniqueMints.slice(i, i + 30));
  }

  await Promise.allSettled(
    chunks.map(async (chunk) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(
          `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(chunk.join(','))}`,
          { headers: { Accept: 'application/json' }, signal: controller.signal }
        );
        clearTimeout(timer);
        if (!res.ok) return;
        const json = (await res.json().catch(() => ({}))) as {
          pairs?: Array<{
            chainId?: string;
            baseToken?: { address?: string };
            priceUsd?: string;
            liquidity?: { usd?: number };
            volume?: { h1?: number };
            priceChange?: { m5?: number; h1?: number };
            txns?: { m5?: { buys?: number; sells?: number } };
          }>;
        };
        for (const p of json.pairs ?? []) {
          const addr = p.baseToken?.address?.toLowerCase();
          const ch = (p.chainId || 'solana').toLowerCase();
          const price = Number(p.priceUsd ?? 0);
          const liq = Number(p.liquidity?.usd ?? 0);
          if (!addr || !Number.isFinite(price) || price <= 0) continue;
          const buys5 = Number(p.txns?.m5?.buys ?? 0);
          const sells5 = Number(p.txns?.m5?.sells ?? 0);
          const total5 = buys5 + sells5;
          const snap: LiveDexSnap = {
            price,
            liq,
            priceChange5m: typeof p.priceChange?.m5 === 'number' ? p.priceChange.m5 : undefined,
            priceChange1h: typeof p.priceChange?.h1 === 'number' ? p.priceChange.h1 : undefined,
            buyRatio5m: total5 > 0 ? Math.round((buys5 / total5) * 100) : undefined,
            volume1h: typeof p.volume?.h1 === 'number' ? p.volume.h1 : undefined,
          };
          const key = `${ch}:${addr}`;
          const prev = snapMap.get(key);
          if (!prev || liq > prev.liq) {
            snapMap.set(key, snap);
          }
          const prevAddr = snapMap.get(addr);
          if (!prevAddr || liq > prevAddr.liq) {
            snapMap.set(addr, snap);
          }
        }
      } catch {
        clearTimeout(timer);
      }
    })
  );

  const now = Date.now();
  let changed = false;
  const updated = all.map((sig) => {
    if (mode && sig.mode !== mode) return sig;
    if (sig.outcome === 'tp2_hit' || sig.outcome === 'sl_hit') return sig;
    if (sig.outcome === 'tp1_hit' && sig.closedAt) return sig;
    const key = `${sig.chainId}:${sig.mint.toLowerCase()}`;
    const snap = snapMap.get(key) ?? snapMap.get(sig.mint.toLowerCase());
    if (!snap || snap.price <= 0) return sig;
    const livePrice = snap.price;
    const high = Math.max(sig.highPriceUsd, livePrice);
    const low = Math.min(sig.lowPriceUsd, livePrice);
    const roiPct = Number((((livePrice - sig.entryPriceUsd) / sig.entryPriceUsd) * 100).toFixed(2));
    const peakRoiPct = Number((((high - sig.entryPriceUsd) / sig.entryPriceUsd) * 100).toFixed(2));
    const maxDrawdownPct = Number(
      Math.min(0, ((low - sig.entryPriceUsd) / sig.entryPriceUsd) * 100).toFixed(2)
    );
    const exec = evaluateSmartExecution({
      entryPriceUsd: sig.entryPriceUsd,
      currentPriceUsd: livePrice,
      highPriceUsd: high,
      lowPriceUsd: low,
      tp1PriceUsd: sig.tp1PriceUsd,
      tp2PriceUsd: sig.tp2PriceUsd,
      slPriceUsd: sig.slPriceUsd,
      prevOutcome: sig.outcome,
      prevClosedAt: sig.closedAt,
      prevTrailingFloor: sig.trailingFloorPriceUsd,
      prevTp2Hunt: sig.tp2HuntActive,
      chart: {
        priceChange5m: snap.priceChange5m ?? sig.priceChange5m,
        priceChange1h: snap.priceChange1h ?? sig.priceChange1h,
        buyRatio5m: snap.buyRatio5m ?? sig.buyRatio5m,
        liquidityUsd: snap.liq > 0 ? snap.liq : sig.liquidityUsd,
        volume1h: snap.volume1h ?? sig.volume1h,
        top10HoldersPct: sig.top10HoldersPct,
        safetyScore: sig.safetyScore,
        trustScore: sig.trustScore,
      },
    });
    const outcome = exec.outcome;
    changed = true;
    const updatedSig: RecordedSignal = {
      ...sig,
      currentPriceUsd: livePrice,
      highPriceUsd: high,
      lowPriceUsd: low,
      roiPct,
      peakRoiPct,
      maxDrawdownPct,
      outcome,
      closedAtTp1: exec.closedAtTp1 || sig.closedAtTp1,
      tp2HuntActive: exec.tp2HuntActive,
      trailingFloorPriceUsd: exec.trailingFloorPriceUsd ?? sig.trailingFloorPriceUsd,
      tp2PotentialScore: exec.tp2PotentialScore,
      closeReason: exec.closeReason ?? sig.closeReason,
      lastUpdatedAt: now,
      closedAt: exec.shouldCloseNow ? now : sig.closedAt,
    };
    if (outcome === 'sl_hit') {
      lockTokenSlCooldown({
        mint: sig.mint,
        pairAddress: sig.pairAddress,
        chainId: sig.chainId,
        symbol: sig.symbol,
        roiPct,
        slAt: updatedSig.closedAt ?? now,
      });
    }
    if (outcome !== sig.outcome || exec.shouldCloseNow) {
      recordBrainObservation(updatedSig);
      notifySignalOutcome({
        id: sig.id,
        symbol: sig.symbol,
        mint: sig.mint,
        chainId: sig.chainId,
        priceUsd: updatedSig.currentPriceUsd,
        roiPct,
        outcome,
      });
      emitBrainUpdatedEvent(sig.mode);
    }
    return updatedSig;
  });

  if (changed) {
    saveSignalHistory(updated);
  }
  return updated;
}

export function deleteSignalById(id: string): RecordedSignal[] {
  const next = loadSignalHistory().filter((s) => s.id !== id);
  saveSignalHistory(next);
  return next;
}

export function clearSignalHistory(mode?: SignalMode): RecordedSignal[] {
  const next = mode ? loadSignalHistory().filter((s) => s.mode !== mode) : [];
  saveSignalHistory(next);
  return next;
}

export function computeSignalStats(signals: RecordedSignal[]): SignalStatsSummary {
  const total = signals.length;
  if (total === 0) {
    return {
      total: 0,
      active: 0,
      tp1Hit: 0,
      tp2Hit: 0,
      slHit: 0,
      winRatePct: 0,
      avgRoiPct: 0,
      avgPeakRoiPct: 0,
      avgDrawdownPct: 0,
      worstDrawdownPct: null,
      maxConsecutiveSl: 0,
      currentSlStreak: 0,
      bestRoiPct: null,
      worstRoiPct: null,
    };
  }
  let active = 0;
  let tp1Hit = 0;
  let tp2Hit = 0;
  let slHit = 0;
  let roiSum = 0;
  let peakSum = 0;
  let ddSum = 0;
  let best = -Infinity;
  let worst = Infinity;
  let worstDd = 0;

  for (const s of signals) {
    if (s.outcome === 'active') active += 1;
    else if (s.outcome === 'tp1_hit') tp1Hit += 1;
    else if (s.outcome === 'tp2_hit') tp2Hit += 1;
    else if (s.outcome === 'sl_hit') slHit += 1;
    roiSum += s.roiPct;
    peakSum += s.peakRoiPct;
    const dd =
      typeof s.maxDrawdownPct === 'number'
        ? Math.min(0, s.maxDrawdownPct)
        : s.entryPriceUsd > 0
        ? Math.min(0, ((s.lowPriceUsd - s.entryPriceUsd) / s.entryPriceUsd) * 100)
        : 0;
    ddSum += dd;
    if (dd < worstDd) worstDd = dd;
    if (s.roiPct > best) best = s.roiPct;
    if (s.roiPct < worst) worst = s.roiPct;
  }

  // Track consecutive SL streaks in chronological order (oldest -> newest)
  const decidedOrdered = signals
    .filter((s) => s.outcome === 'tp1_hit' || s.outcome === 'tp2_hit' || s.outcome === 'sl_hit')
    .sort((a, b) => (a.closedAt ?? a.recordedAt) - (b.closedAt ?? b.recordedAt));

  let maxConsecutiveSl = 0;
  let runningSl = 0;
  for (const s of decidedOrdered) {
    if (s.outcome === 'sl_hit') {
      runningSl += 1;
      if (runningSl > maxConsecutiveSl) maxConsecutiveSl = runningSl;
    } else {
      runningSl = 0;
    }
  }
  const currentSlStreak = runningSl;

  const decided = tp1Hit + tp2Hit + slHit;
  const winRatePct =
    decided > 0
      ? Number((((tp1Hit + tp2Hit) / decided) * 100).toFixed(1))
      : Number(((signals.filter((s) => s.roiPct > 0).length / total) * 100).toFixed(1));

  return {
    total,
    active,
    tp1Hit,
    tp2Hit,
    slHit,
    winRatePct,
    avgRoiPct: Number((roiSum / total).toFixed(2)),
    avgPeakRoiPct: Number((peakSum / total).toFixed(2)),
    avgDrawdownPct: Number((ddSum / total).toFixed(2)),
    worstDrawdownPct: Number(worstDd.toFixed(2)),
    maxConsecutiveSl,
    currentSlStreak,
    bestRoiPct: Number.isFinite(best) ? Number(best.toFixed(2)) : null,
    worstRoiPct: Number.isFinite(worst) ? Number(worst.toFixed(2)) : null,
  };
}
