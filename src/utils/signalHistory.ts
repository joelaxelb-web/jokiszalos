import type { EarlyWhaleEntryCoin } from '../types/solana';
import { playOutcomeAlertChime } from './sound';
import {
  isTokenInSlCooldown,
  lockTokenSlCooldown,
  recordBrainObservation,
  syncSignalsIntoSystemBrain,
} from './systemBrain';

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
  buyRatio5m?: number;
  volume1h?: number;
  top10HoldersPct?: number | null;
  expectedPct?: number;
  profitFactor?: number;
  maxDrawdownPct?: number;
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
  chainId: string;
  roiPct: number;
  outcome: SignalOutcome;
}): void {
  if (typeof window === 'undefined' || !isTpSlAlertsEnabled()) return;
  if (sig.outcome !== 'tp1_hit' && sig.outcome !== 'tp2_hit' && sig.outcome !== 'sl_hit') return;
  const dedupeKey = `${sig.id}:${sig.outcome}`;
  if (notifiedOutcomeKeys.has(dedupeKey)) return;
  notifiedOutcomeKeys.add(dedupeKey);

  const isTp = sig.outcome === 'tp1_hit' || sig.outcome === 'tp2_hit';
  playOutcomeAlertChime(isTp ? 'tp' : 'sl');

  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      const label =
        sig.outcome === 'tp2_hit'
          ? 'TP2 Hit (+50%)'
          : sig.outcome === 'tp1_hit'
          ? 'TP1 Hit (+25%)'
          : 'Stop-Loss Hit';
      const sign = sig.roiPct >= 0 ? '+' : '';
      new Notification(`${sig.symbol} · ${label}`, {
        body: `${sig.chainId.toUpperCase()} signal ROI ${sign}${sig.roiPct.toFixed(1)}%`,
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
  } catch {
    // Ignore storage quota errors
  }
}

export function syncExistingHistoryToBrain(): boolean {
  const all = loadSignalHistory();
  if (all.length === 0) return false;
  return syncSignalsIntoSystemBrain(all);
}

function evaluateOutcome(sig: {
  entryPriceUsd: number;
  currentPriceUsd: number;
  highPriceUsd: number;
  lowPriceUsd: number;
  tp1PriceUsd: number;
  tp2PriceUsd: number;
  slPriceUsd: number;
  prevOutcome: SignalOutcome;
}): SignalOutcome {
  if (sig.prevOutcome === 'tp2_hit' || sig.prevOutcome === 'sl_hit') {
    return sig.prevOutcome;
  }
  if (sig.tp2PriceUsd > 0 && (sig.highPriceUsd >= sig.tp2PriceUsd || sig.currentPriceUsd >= sig.tp2PriceUsd)) {
    return 'tp2_hit';
  }
  if (sig.slPriceUsd > 0 && (sig.lowPriceUsd <= sig.slPriceUsd || sig.currentPriceUsd <= sig.slPriceUsd)) {
    return sig.prevOutcome === 'tp1_hit' ? 'tp1_hit' : 'sl_hit';
  }
  if (sig.tp1PriceUsd > 0 && (sig.highPriceUsd >= sig.tp1PriceUsd || sig.currentPriceUsd >= sig.tp1PriceUsd)) {
    return 'tp1_hit';
  }
  return sig.prevOutcome;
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
      const outcome = evaluateOutcome({
        entryPriceUsd: cur.entryPriceUsd,
        currentPriceUsd: nextPrice,
        highPriceUsd: high,
        lowPriceUsd: low,
        tp1PriceUsd: cur.tp1PriceUsd,
        tp2PriceUsd: cur.tp2PriceUsd,
        slPriceUsd: cur.slPriceUsd,
        prevOutcome: cur.outcome,
      });
      if (
        Math.abs(nextPrice - cur.currentPriceUsd) > cur.currentPriceUsd * 0.0005 ||
        outcome !== cur.outcome ||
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
          lastUpdatedAt: now,
          closedAt:
            outcome !== cur.outcome && (outcome === 'tp2_hit' || outcome === 'sl_hit')
              ? now
              : cur.closedAt,
        };
        if (outcome === 'sl_hit') {
          lockTokenSlCooldown({
            mint: cur.mint,
            chainId: cur.chainId,
            symbol: cur.symbol,
            roiPct,
            slAt: now,
          });
        }
        if (outcome !== cur.outcome) {
          recordBrainObservation(next[recentIdx]);
          notifySignalOutcome({
            id: cur.id,
            symbol: cur.symbol,
            chainId: cur.chainId,
            roiPct,
            outcome,
          });
        }
        changed = true;
      }
      continue;
    }

    if (isTokenInSlCooldown(coin.mint)) {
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
      buyRatio5m: typeof coin.buyRatio5m === 'number' && Number.isFinite(coin.buyRatio5m) ? coin.buyRatio5m : undefined,
      volume1h: Number.isFinite(coin.volume1h) ? coin.volume1h : undefined,
      top10HoldersPct: coin.top10HoldersPct ?? null,
      expectedPct: coin.expectancy?.expectedPct,
      profitFactor: coin.expectancy?.profitFactor,
      maxDrawdownPct: 0,
      recordedAt: now,
      lastUpdatedAt: now,
    });
    changed = true;
  }

  const trimmed = next.slice(0, MAX_SIGNALS);
  if (changed) {
    saveSignalHistory(trimmed);
  }
  return { signals: trimmed, changed };
}

export async function refreshSignalPricesLive(mode?: SignalMode): Promise<RecordedSignal[]> {
  const all = loadSignalHistory();
  const targets = all.filter(
    (s) => (!mode || s.mode === mode) && (s.outcome === 'active' || s.outcome === 'tp1_hit')
  );
  if (targets.length === 0) return all;

  const uniqueMints = Array.from(new Set(targets.map((t) => t.mint))).slice(0, 60);
  const priceMap = new Map<string, number>();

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
          }>;
        };
        const bestLiq = new Map<string, { liq: number; price: number }>();
        for (const p of json.pairs ?? []) {
          const addr = p.baseToken?.address?.toLowerCase();
          const ch = (p.chainId || 'solana').toLowerCase();
          const price = Number(p.priceUsd ?? 0);
          const liq = Number(p.liquidity?.usd ?? 0);
          if (!addr || !Number.isFinite(price) || price <= 0) continue;
          const key = `${ch}:${addr}`;
          const prev = bestLiq.get(key);
          if (!prev || liq > prev.liq) {
            bestLiq.set(key, { liq, price });
            priceMap.set(key, price);
          }
          if (!priceMap.has(addr) || liq > (bestLiq.get(addr)?.liq ?? 0)) {
            bestLiq.set(addr, { liq, price });
            priceMap.set(addr, price);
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
    const key = `${sig.chainId}:${sig.mint.toLowerCase()}`;
    const livePrice = priceMap.get(key) ?? priceMap.get(sig.mint.toLowerCase());
    if (!livePrice || livePrice <= 0) return sig;
    const high = Math.max(sig.highPriceUsd, livePrice);
    const low = Math.min(sig.lowPriceUsd, livePrice);
    const roiPct = Number((((livePrice - sig.entryPriceUsd) / sig.entryPriceUsd) * 100).toFixed(2));
    const peakRoiPct = Number((((high - sig.entryPriceUsd) / sig.entryPriceUsd) * 100).toFixed(2));
    const maxDrawdownPct = Number(
      Math.min(0, ((low - sig.entryPriceUsd) / sig.entryPriceUsd) * 100).toFixed(2)
    );
    const outcome = evaluateOutcome({
      entryPriceUsd: sig.entryPriceUsd,
      currentPriceUsd: livePrice,
      highPriceUsd: high,
      lowPriceUsd: low,
      tp1PriceUsd: sig.tp1PriceUsd,
      tp2PriceUsd: sig.tp2PriceUsd,
      slPriceUsd: sig.slPriceUsd,
      prevOutcome: sig.outcome,
    });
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
      lastUpdatedAt: now,
      closedAt:
        outcome !== sig.outcome && (outcome === 'tp2_hit' || outcome === 'sl_hit')
          ? now
          : sig.closedAt,
    };
    if (outcome === 'sl_hit') {
      lockTokenSlCooldown({
        mint: sig.mint,
        chainId: sig.chainId,
        symbol: sig.symbol,
        roiPct,
        slAt: updatedSig.closedAt ?? now,
      });
    }
    if (outcome !== sig.outcome) {
      recordBrainObservation(updatedSig);
      notifySignalOutcome({
        id: sig.id,
        symbol: sig.symbol,
        chainId: sig.chainId,
        roiPct,
        outcome,
      });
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
