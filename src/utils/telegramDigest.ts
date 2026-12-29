import { getSessionAuthHeaders } from './solanaWallet';
import { getLocalDayKey, evaluateDailyCircuitBreaker } from './circuitBreaker';
import type { RecordedSignal } from './signalHistory';

const DIGEST_PREF_KEY = 'quenvora_daily_digest_pref_v1';

interface DigestPrefState {
  autoEnabled: boolean;
  lastSentDayKey: string | null;
}

export interface DailyDigestPayload {
  dayKey: string;
  totalSignals: number;
  wins: number;
  losses: number;
  tp1Locked: number;
  trailingExits: number;
  tp2Hits: number;
  activeCount: number;
  winRatePct: number;
  netRoiPct: number;
  avgRoiPct: number;
  bestTrade: { symbol: string; roiPct: number } | null;
  worstTrade: { symbol: string; roiPct: number } | null;
  circuitBreakerTripped: boolean;
  note: string;
}

export function loadDailyDigestPref(): DigestPrefState {
  if (typeof window === 'undefined') return { autoEnabled: false, lastSentDayKey: null };
  try {
    const raw = window.localStorage.getItem(DIGEST_PREF_KEY);
    if (!raw) return { autoEnabled: false, lastSentDayKey: null };
    const p = JSON.parse(raw) as Partial<DigestPrefState>;
    return {
      autoEnabled: Boolean(p.autoEnabled),
      lastSentDayKey: typeof p.lastSentDayKey === 'string' ? p.lastSentDayKey : null,
    };
  } catch {
    return { autoEnabled: false, lastSentDayKey: null };
  }
}

export function saveDailyDigestPref(next: DigestPrefState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DIGEST_PREF_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function buildDailyDigestSummary(
  signals: RecordedSignal[],
  now = Date.now()
): DailyDigestPayload {
  const cutoff = now - 24 * 3_600_000;
  const recent = signals.filter(
    (s) =>
      s.recordedAt >= cutoff ||
      (typeof s.closedAt === 'number' && s.closedAt >= cutoff)
  );
  const cb = evaluateDailyCircuitBreaker(signals, now);

  let wins = 0;
  let losses = 0;
  let tp1Locked = 0;
  let trailingExits = 0;
  let tp2Hits = 0;
  let activeCount = 0;
  let roiSum = 0;
  let bestTrade: { symbol: string; roiPct: number } | null = null;
  let worstTrade: { symbol: string; roiPct: number } | null = null;

  for (const s of recent) {
    const isClosed =
      s.outcome === 'sl_hit' ||
      s.outcome === 'tp2_hit' ||
      (s.outcome === 'tp1_hit' && Boolean(s.closedAt || s.closedAtTp1));
    if (!isClosed) {
      activeCount += 1;
      continue;
    }
    roiSum += s.roiPct;
    if (!bestTrade || s.roiPct > bestTrade.roiPct) {
      bestTrade = { symbol: s.symbol, roiPct: s.roiPct };
    }
    if (!worstTrade || s.roiPct < worstTrade.roiPct) {
      worstTrade = { symbol: s.symbol, roiPct: s.roiPct };
    }
    if (s.outcome === 'sl_hit') {
      losses += 1;
    } else {
      wins += 1;
      if (s.outcome === 'tp2_hit') tp2Hits += 1;
      else if (s.closeReason === 'tp1_trailing_exit') trailingExits += 1;
      else tp1Locked += 1;
    }
  }

  const decided = wins + losses;
  const winRatePct = decided > 0 ? Number(((wins / decided) * 100).toFixed(1)) : 0;
  const netRoiPct = Number(roiSum.toFixed(1));
  const avgRoiPct = decided > 0 ? Number((roiSum / decided).toFixed(1)) : 0;
  const sign = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;

  const lines = [
    `24h Signals: ${recent.length} (${decided} closed · ${activeCount} open)`,
    `Win Rate: ${winRatePct}% (${wins}W / ${losses}L)`,
    `Exits: ${tp1Locked} TP1 Locked · ${trailingExits} Trailing · ${tp2Hits} TP2`,
    `Net ROI: ${sign(netRoiPct)} · Avg: ${sign(avgRoiPct)}`,
  ];
  if (bestTrade) lines.push(`Best: ${bestTrade.symbol} ${sign(bestTrade.roiPct)}`);
  if (worstTrade) lines.push(`Worst: ${worstTrade.symbol} ${sign(worstTrade.roiPct)}`);
  lines.push(`Circuit Breaker: ${cb.tripped ? 'PAUSED (Loss Limit)' : 'ACTIVE'}`);

  return {
    dayKey: getLocalDayKey(now),
    totalSignals: recent.length,
    wins,
    losses,
    tp1Locked,
    trailingExits,
    tp2Hits,
    activeCount,
    winRatePct,
    netRoiPct,
    avgRoiPct,
    bestTrade,
    worstTrade,
    circuitBreakerTripped: cb.tripped,
    note: lines.join('\n'),
  };
}

export async function sendDailyTelegramDigest(
  signals: RecordedSignal[]
): Promise<{ sent: boolean; message: string; summary: DailyDigestPayload }> {
  const summary = buildDailyDigestSummary(signals);
  if (typeof window === 'undefined') {
    return { sent: false, message: 'Unavailable outside browser.', summary };
  }
  try {
    const res = await fetch('/api/telegram/notify', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...getSessionAuthHeaders(),
      },
      body: JSON.stringify({
        kind: 'daily_digest',
        mint: `DIGEST-${summary.dayKey}`,
        symbol: 'DAILY DIGEST',
        name: 'Quenvora 24h ROI & Win-Rate Digest',
        chainId: 'MULTI-CHAIN',
        note: summary.note,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      skipped?: boolean;
      reason?: string;
      error?: string;
    };
    if (!res.ok) {
      return {
        sent: false,
        message: json.error || 'Could not send Telegram digest.',
        summary,
      };
    }
    if (json.skipped) {
      return {
        sent: false,
        message: json.reason || 'Telegram not connected yet.',
        summary,
      };
    }
    const pref = loadDailyDigestPref();
    saveDailyDigestPref({ ...pref, lastSentDayKey: summary.dayKey });
    return {
      sent: true,
      message: `Daily digest sent (${summary.winRatePct}% WR · ${summary.netRoiPct >= 0 ? '+' : ''}${summary.netRoiPct.toFixed(1)}%).`,
      summary,
    };
  } catch {
    return { sent: false, message: 'Network error sending digest.', summary };
  }
}
