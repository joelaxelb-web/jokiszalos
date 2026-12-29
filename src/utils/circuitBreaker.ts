import type { RecordedSignal } from './signalHistory';

export interface CircuitBreakerConfig {
  enabled: boolean;
  maxDailySlHits: number;
  maxDailyNetLossPct: number; // negative threshold, e.g. -25
  manualResumeDayKey?: string | null;
}

export interface CircuitBreakerStatus {
  tripped: boolean;
  manuallyResumed: boolean;
  reason: string | null;
  dayKey: string;
  slHitsToday: number;
  winsToday: number;
  netRoiTodayPct: number;
  config: CircuitBreakerConfig;
}

const STORAGE_KEY = 'quenvora_circuit_breaker_v1';
export const CIRCUIT_BREAKER_EVENT = 'qv:circuit-breaker-updated';

const DEFAULT_CONFIG: CircuitBreakerConfig = {
  enabled: true,
  maxDailySlHits: 3,
  maxDailyNetLossPct: -25,
  manualResumeDayKey: null,
};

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

export function evaluateDailyCircuitBreaker(
  signals: RecordedSignal[],
  now = Date.now(),
  configOverride?: CircuitBreakerConfig
): CircuitBreakerStatus {
  const config = configOverride ?? loadCircuitBreakerConfig();
  const dayKey = getLocalDayKey(now);

  let slHitsToday = 0;
  let winsToday = 0;
  let netRoiToday = 0;

  for (const s of signals) {
    const isClosedToday =
      (s.outcome === 'sl_hit' ||
        s.outcome === 'tp2_hit' ||
        (s.outcome === 'tp1_hit' && Boolean(s.closedAt || s.closedAtTp1))) &&
      getLocalDayKey(s.closedAt ?? s.lastUpdatedAt ?? s.recordedAt) === dayKey;
    if (!isClosedToday) continue;

    netRoiToday += Number.isFinite(s.roiPct) ? s.roiPct : 0;
    if (s.outcome === 'sl_hit') slHitsToday += 1;
    else winsToday += 1;
  }

  const netRoiTodayPct = Number(netRoiToday.toFixed(1));
  const manuallyResumed = config.manualResumeDayKey === dayKey;

  if (!config.enabled || manuallyResumed) {
    return {
      tripped: false,
      manuallyResumed,
      reason: null,
      dayKey,
      slHitsToday,
      winsToday,
      netRoiTodayPct,
      config,
    };
  }

  if (slHitsToday >= config.maxDailySlHits) {
    return {
      tripped: true,
      manuallyResumed: false,
      reason: `Daily SL cap reached (${slHitsToday}/${config.maxDailySlHits} stop-loss hits today)`,
      dayKey,
      slHitsToday,
      winsToday,
      netRoiTodayPct,
      config,
    };
  }

  if (netRoiTodayPct <= config.maxDailyNetLossPct) {
    return {
      tripped: true,
      manuallyResumed: false,
      reason: `Daily max-loss reached (${netRoiTodayPct.toFixed(1)}% vs ${config.maxDailyNetLossPct}% limit)`,
      dayKey,
      slHitsToday,
      winsToday,
      netRoiTodayPct,
      config,
    };
  }

  return {
    tripped: false,
    manuallyResumed: false,
    reason: null,
    dayKey,
    slHitsToday,
    winsToday,
    netRoiTodayPct,
    config,
  };
}
