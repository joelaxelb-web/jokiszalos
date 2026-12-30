import type { RecordedSignal } from './signalHistory';

export type CircuitBreakerStopKind =
  | 'tp2_once'
  | 'profit_target'
  | 'sl_limit'
  | 'net_loss'
  | 'open_cap';

export interface CircuitBreakerConfig {
  enabled: boolean;
  maxDailySlHits: number;
  maxDailyNetLossPct: number; // negative threshold, e.g. -25
  dailyProfitTargetPct: number; // positive threshold, e.g. 50; 0 = off/manual
  stopOnSingleTp2: boolean; // auto-pause recommendations after 1x TP2 (+50%) hit today
  maxConcurrentOpen: number; // 0 = unlimited
  manualResumeDayKey?: string | null;
}

export interface CircuitBreakerStatus {
  tripped: boolean;
  manuallyResumed: boolean;
  reason: string | null;
  stopReasonKind: CircuitBreakerStopKind | null;
  triggerSymbol: string | null;
  dayKey: string;
  slHitsToday: number;
  singleSlTriggered: boolean;
  tp2HitsToday: number;
  winsToday: number;
  netRoiTodayPct: number;
  profitTargetReached: boolean;
  openCount: number;
  openCapReached: boolean;
  config: CircuitBreakerConfig;
}

const STORAGE_KEY = 'quenvora_circuit_breaker_v1';
export const CIRCUIT_BREAKER_EVENT = 'qv:circuit-breaker-updated';

export const STRICT_DEFAULT_CIRCUIT_BREAKER: Readonly<CircuitBreakerConfig> = Object.freeze({
  enabled: true,
  maxDailySlHits: 1,
  maxDailyNetLossPct: -25,
  dailyProfitTargetPct: 50,
  stopOnSingleTp2: true,
  maxConcurrentOpen: 5,
  manualResumeDayKey: null,
});

const DEFAULT_CONFIG: CircuitBreakerConfig = { ...STRICT_DEFAULT_CIRCUIT_BREAKER };

export function getLocalDayKey(ts = Date.now()): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function loadCircuitBreakerConfig(): CircuitBreakerConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_CONFIG };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const p = JSON.parse(raw) as Partial<CircuitBreakerConfig>;
    return {
      enabled: typeof p.enabled === 'boolean' ? p.enabled : DEFAULT_CONFIG.enabled,
      maxDailySlHits:
        typeof p.maxDailySlHits === 'number' && Number.isFinite(p.maxDailySlHits)
          ? Math.max(1, Math.min(10, Math.round(p.maxDailySlHits)))
          : DEFAULT_CONFIG.maxDailySlHits,
      maxDailyNetLossPct:
        typeof p.maxDailyNetLossPct === 'number' && Number.isFinite(p.maxDailyNetLossPct)
          ? Math.min(-5, Math.max(-80, Math.round(p.maxDailyNetLossPct)))
          : DEFAULT_CONFIG.maxDailyNetLossPct,
      dailyProfitTargetPct:
        typeof p.dailyProfitTargetPct === 'number' && Number.isFinite(p.dailyProfitTargetPct)
          ? Math.max(0, Math.min(500, Math.round(p.dailyProfitTargetPct)))
          : DEFAULT_CONFIG.dailyProfitTargetPct,
      stopOnSingleTp2:
        typeof p.stopOnSingleTp2 === 'boolean'
          ? p.stopOnSingleTp2
          : DEFAULT_CONFIG.stopOnSingleTp2,
      maxConcurrentOpen:
        typeof p.maxConcurrentOpen === 'number' && Number.isFinite(p.maxConcurrentOpen)
          ? Math.max(0, Math.min(20, Math.round(p.maxConcurrentOpen)))
          : DEFAULT_CONFIG.maxConcurrentOpen,
      manualResumeDayKey: typeof p.manualResumeDayKey === 'string' ? p.manualResumeDayKey : null,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveCircuitBreakerConfig(next: CircuitBreakerConfig): CircuitBreakerConfig {
  const clean: CircuitBreakerConfig = {
    enabled: Boolean(next.enabled),
    maxDailySlHits: Math.max(1, Math.min(10, Math.round(next.maxDailySlHits))),
    maxDailyNetLossPct: Math.min(-5, Math.max(-80, Math.round(next.maxDailyNetLossPct))),
    dailyProfitTargetPct: Math.max(0, Math.min(500, Math.round(next.dailyProfitTargetPct))),
    stopOnSingleTp2: Boolean(next.stopOnSingleTp2),
    maxConcurrentOpen: Math.max(0, Math.min(20, Math.round(next.maxConcurrentOpen))),
    manualResumeDayKey: next.manualResumeDayKey ?? null,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
      window.dispatchEvent(new CustomEvent(CIRCUIT_BREAKER_EVENT));
    } catch {
      // Ignore storage quota errors
    }
  }
  return clean;
}

export function resetCircuitBreakerToStrictDefaults(): CircuitBreakerConfig {
  return saveCircuitBreakerConfig({ ...STRICT_DEFAULT_CIRCUIT_BREAKER });
}

export function evaluateDailyCircuitBreaker(
  signals: RecordedSignal[],
  now = Date.now(),
  configOverride?: CircuitBreakerConfig
): CircuitBreakerStatus {
  const config = configOverride ?? loadCircuitBreakerConfig();
  const dayKey = getLocalDayKey(now);

  let slHitsToday = 0;
  let tp2HitsToday = 0;
  let winsToday = 0;
  let netRoiToday = 0;
  let openCount = 0;
  let lastSlSymbol: string | null = null;
  let lastSlAt = 0;
  let lastTp2Symbol: string | null = null;
  let lastTp2At = 0;

  for (const s of signals) {
    const isClosed =
      s.outcome === 'sl_hit' ||
      s.outcome === 'tp2_hit' ||
      (s.outcome === 'tp1_hit' && Boolean(s.closedAt || s.closedAtTp1));
    const roi = Number.isFinite(s.roiPct) ? s.roiPct : 0;

    if (!isClosed) {
      openCount += 1;
      // Strict 50% lockout: also catch live open signals actively sitting at >= +50% today
      const activeTs = s.lastUpdatedAt ?? s.recordedAt;
      if (roi >= 50 && getLocalDayKey(activeTs) === dayKey) {
        tp2HitsToday += 1;
        if (activeTs >= lastTp2At) {
          lastTp2At = activeTs;
          lastTp2Symbol = s.symbol || null;
        }
      }
      continue;
    }

    const closedTs = s.closedAt ?? s.lastUpdatedAt ?? s.recordedAt;
    if (getLocalDayKey(closedTs) !== dayKey) continue;

    netRoiToday += roi;
    if (s.outcome === 'sl_hit') {
      slHitsToday += 1;
      if (closedTs >= lastSlAt) {
        lastSlAt = closedTs;
        lastSlSymbol = s.symbol || null;
      }
    } else {
      winsToday += 1;
      if (s.outcome === 'tp2_hit' || roi >= 50) {
        tp2HitsToday += 1;
        if (closedTs >= lastTp2At) {
          lastTp2At = closedTs;
          lastTp2Symbol = s.symbol || null;
        }
      }
    }
  }

  const netRoiTodayPct = Number(netRoiToday.toFixed(1));
  const manuallyResumed = config.manualResumeDayKey === dayKey;
  const singleSlTriggered = slHitsToday >= 1;
  const openCapReached =
    config.enabled &&
    !manuallyResumed &&
    config.maxConcurrentOpen > 0 &&
    openCount >= config.maxConcurrentOpen;
  const profitTargetReached =
    config.enabled &&
    !manuallyResumed &&
    ((config.stopOnSingleTp2 && tp2HitsToday >= 1) ||
      (config.dailyProfitTargetPct > 0 && netRoiTodayPct >= config.dailyProfitTargetPct));

  if (!config.enabled || manuallyResumed) {
    return {
      tripped: false,
      manuallyResumed,
      reason: null,
      stopReasonKind: null,
      triggerSymbol: null,
      dayKey,
      slHitsToday,
      singleSlTriggered,
      tp2HitsToday,
      winsToday,
      netRoiTodayPct,
      profitTargetReached: false,
      openCount,
      openCapReached: false,
      config,
    };
  }

  if (config.stopOnSingleTp2 && tp2HitsToday >= 1) {
    const symPart = lastTp2Symbol ? ` on $${lastTp2Symbol}` : '';
    return {
      tripped: true,
      manuallyResumed: false,
      reason: `TP2 (+50%) profit hit today${symPart} (${tp2HitsToday}x) — locked out to protect gains`,
      stopReasonKind: 'tp2_once',
      triggerSymbol: lastTp2Symbol,
      dayKey,
      slHitsToday,
      singleSlTriggered,
      tp2HitsToday,
      winsToday,
      netRoiTodayPct,
      profitTargetReached: true,
      openCount,
      openCapReached,
      config,
    };
  }

  if (config.dailyProfitTargetPct > 0 && netRoiTodayPct >= config.dailyProfitTargetPct) {
    return {
      tripped: true,
      manuallyResumed: false,
      reason: `Daily profit target reached (+${netRoiTodayPct.toFixed(1)}% / +${config.dailyProfitTargetPct}%) — locked out`,
      stopReasonKind: 'profit_target',
      triggerSymbol: lastTp2Symbol,
      dayKey,
      slHitsToday,
      singleSlTriggered,
      tp2HitsToday,
      winsToday,
      netRoiTodayPct,
      profitTargetReached: true,
      openCount,
      openCapReached,
      config,
    };
  }

  if (slHitsToday >= config.maxDailySlHits) {
    const symPart = lastSlSymbol ? ` on $${lastSlSymbol}` : '';
    return {
      tripped: true,
      manuallyResumed: false,
      reason: `Daily SL safety trigger${symPart} (${slHitsToday}/${config.maxDailySlHits} stop-loss today)`,
      stopReasonKind: 'sl_limit',
      triggerSymbol: lastSlSymbol,
      dayKey,
      slHitsToday,
      singleSlTriggered,
      tp2HitsToday,
      winsToday,
      netRoiTodayPct,
      profitTargetReached,
      openCount,
      openCapReached,
      config,
    };
  }

  if (netRoiTodayPct <= config.maxDailyNetLossPct) {
    return {
      tripped: true,
      manuallyResumed: false,
      reason: `Daily max-loss reached (${netRoiTodayPct.toFixed(1)}% vs ${config.maxDailyNetLossPct}% limit)`,
      stopReasonKind: 'net_loss',
      triggerSymbol: lastSlSymbol,
      dayKey,
      slHitsToday,
      singleSlTriggered,
      tp2HitsToday,
      winsToday,
      netRoiTodayPct,
      profitTargetReached,
      openCount,
      openCapReached,
      config,
    };
  }

  if (openCapReached) {
    return {
      tripped: true,
      manuallyResumed: false,
      reason: `Max open signals cap reached (${openCount}/${config.maxConcurrentOpen} active)`,
      stopReasonKind: 'open_cap',
      triggerSymbol: null,
      dayKey,
      slHitsToday,
      singleSlTriggered,
      tp2HitsToday,
      winsToday,
      netRoiTodayPct,
      profitTargetReached,
      openCount,
      openCapReached: true,
      config,
    };
  }

  return {
    tripped: false,
    manuallyResumed: false,
    reason: null,
    stopReasonKind: null,
    triggerSymbol: null,
    dayKey,
    slHitsToday,
    singleSlTriggered,
    tp2HitsToday,
    winsToday,
    netRoiTodayPct,
    profitTargetReached: false,
    openCount,
    openCapReached: false,
    config,
  };
}
