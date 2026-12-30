import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart2,
  Bell,
  BellOff,
  Check,
  ExternalLink,
  EyeOff,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import type {
  DismissedEntryCoin,
  EarlyWhaleEntryCoin,
  EarlyWhaleEntryResponse,
  FollowedWhaleProfile,
  PumpFunChainId,
} from '../types/solana';
import {
  buildChainDexTradeUrl,
  buildChainExplorerTxUrl,
  buildPumpFunTradeUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainDexLabel,
  getChainExplorerLabel,
  getPumpFunChainMeta,
  getSessionAuthHeaders,
  isPumpFunToken,
  shortenAddress,
} from '../utils/solanaWallet';
import {
  calculateWhaleTrustScore,
  evaluateCoinExpectancyProfile,
} from '../utils/expectancy';
import { ContractSafetyScannerModal } from './ContractSafetyScannerModal';
import { DismissedCoinsManager } from './DismissedCoinsManager';
import { QuickPositionSizer } from './QuickPositionSizer';
import { ScanDiagnosticsBar } from './ScanDiagnosticsBar';
import { SignalPerformancePanel } from './SignalPerformancePanel';
import {
  loadSignalHistory,
  recordQualifiedSignals,
  refreshSignalPricesLive,
  syncExistingHistoryToBrain,
  updateOpenSignalsFromLiveCoins,
} from '../utils/signalHistory';
import {
  ADAPTIVE_UPDATE_EVENT,
  buildAdaptiveProfile,
  evaluateCoinWithAdaptiveLearning,
} from '../utils/adaptiveLearning';
import {
  getActiveSlCooldownEntries,
  isTokenStrictlySlBanned,
  runAndLogDualBrainValidation,
} from '../utils/systemBrain';
import {
  CIRCUIT_BREAKER_EVENT,
  evaluateDailyCircuitBreaker,
  loadCircuitBreakerConfig,
  resetCircuitBreakerToStrictDefaults,
  saveCircuitBreakerConfig,
  type CircuitBreakerConfig,
} from '../utils/circuitBreaker';
import { assessChartContinuation } from '../utils/counterBrain';
import { TpSlDistanceBar } from './TpSlDistanceBar';
import { SlBanTrackerPanel } from './SlBanTrackerPanel';
import { TokenBreakdownModal } from './TokenBreakdownModal';

interface EarlyWhaleEntryDashboardProps {
  selectedChain?: PumpFunChainId;
  followedWhales: FollowedWhaleProfile[];
  onFollowWhale: (payload: {
    walletAddress: string;
    label?: string;
    chainId?: string;
    autoTelegramNotify?: boolean;
  }) => Promise<void>;
  onOpenChart: (token: {
    mint: string;
    pairAddress: string;
    symbol: string;
    name: string;
    priceUsd: number;
    url: string;
    chainId?: string;
  }) => void;
  onAddWatchlist: (mint: string) => void;
  onOpenWhaleRadar: () => void;
  pushNotifyEnabled?: boolean;
  onTogglePushNotify?: () => void;
  browserPermission?: NotificationPermission | 'unsupported';
  onRequestBrowserPermission?: () => Promise<void> | void;
  recentPushCount?: number;
  onEarlyWhaleDetected?: (
    entries: EarlyWhaleEntryCoin[],
    options?: { isTest?: boolean }
  ) => void;
  dismissedCoins?: DismissedEntryCoin[];
  onDismissCoin?: (coin: {
    mint: string;
    symbol?: string;
    name?: string;
    reason?: string;
  }) => void;
  onRestoreCoin?: (mint: string) => void;
  onClearDismissedCoins?: () => void;
  refreshRateSec?: number;
  isAutoRefreshPaused?: boolean;
}


const DEFAULT_AUTO_REFRESH_INTERVAL_SEC = 5;
type EarlyFilterMode = 'strict_ev' | 'low_risk' | 'all';
type EarlySortMode = 'trust_score' | 'profit_factor' | 'expectancy' | 'newest';

const TokenLogo: React.FC<{
  logoUri?: string;
  symbol: string;
  mint: string;
  chainId?: string;
}> = React.memo(({ logoUri, symbol, mint, chainId }) => {
  const candidates = useMemo(() => {
    const chainSlug = (chainId || 'solana').toLowerCase();
    const dexCdn = `https://dd.dexscreener.com/ds-data/tokens/${encodeURIComponent(
      chainSlug
    )}/${encodeURIComponent(mint)}.png`;
    const list: string[] = [];
    if (logoUri && /^https?:\/\//i.test(logoUri)) list.push(logoUri);
    if (!list.includes(dexCdn)) list.push(dexCdn);
    return list;
  }, [logoUri, mint, chainId]);

  const [idx, setIdx] = useState(0);

  useEffect(() => {
    setIdx(0);
  }, [logoUri, mint, chainId]);

  const src = candidates[idx];
  if (!src) {
    return (
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-700/80 bg-gradient-to-br from-emerald-500/20 to-cyan-500/20 font-mono text-xs font-bold text-slate-100">
        {symbol.slice(0, 2).toUpperCase()}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={symbol}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setIdx((prev) => prev + 1)}
      className="h-10 w-10 shrink-0 rounded-full border border-slate-700/70 bg-slate-800 object-cover"
    />
  );
});

const AutoRefreshChip: React.FC<{
  autoRefreshEnabled: boolean;
  isAutoRefreshPaused: boolean;
  isRefreshing: boolean;
  intervalSec: number;
  resetNonce: number;
  onToggle: () => void;
  onTickDue: () => void;
}> = React.memo(({ autoRefreshEnabled, isAutoRefreshPaused, isRefreshing, intervalSec, resetNonce, onToggle, onTickDue }) => {
  const [countdownSec, setCountdownSec] = useState(intervalSec);
  const remainingRef = useRef(intervalSec);
  const onTickDueRef = useRef(onTickDue);
  onTickDueRef.current = onTickDue;

  useEffect(() => {
    remainingRef.current = intervalSec;
    setCountdownSec(intervalSec);
  }, [intervalSec, resetNonce]);

  useEffect(() => {
    if (!autoRefreshEnabled || isAutoRefreshPaused) return;
    remainingRef.current = intervalSec;
    setCountdownSec(intervalSec);
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (remainingRef.current <= 1) {
        remainingRef.current = intervalSec;
        setCountdownSec(intervalSec);
        onTickDueRef.current();
      } else {
        remainingRef.current -= 1;
        setCountdownSec(remainingRef.current);
      }
    }, 1000);
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        onTickDueRef.current();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [autoRefreshEnabled, isAutoRefreshPaused, intervalSec]);

  return (
    <button
      type="button"
      data-auto-refresh-toggle="true"
      onClick={onToggle}
      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
        autoRefreshEnabled && !isAutoRefreshPaused
          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
          : 'border-slate-700 bg-slate-800/80 text-slate-400 hover:text-slate-200'
      }`}
    >
      <RefreshCw className={`h-3 w-3 ${isRefreshing ? 'animate-spin' : ''}`} />
      <span>
        Auto-Refresh:{' '}
        {isAutoRefreshPaused
          ? 'PAUSED'
          : !autoRefreshEnabled
          ? 'OFF'
          : isRefreshing
          ? 'LIVE...'
          : `${countdownSec}s`}
      </span>
    </button>
  );
});

export const EarlyWhaleEntryDashboard: React.FC<EarlyWhaleEntryDashboardProps> = React.memo(({
  selectedChain = 'all',
  followedWhales,
  onFollowWhale,
  onOpenChart,
  onAddWatchlist,
  onOpenWhaleRadar,
  pushNotifyEnabled = true,
  onTogglePushNotify,
  browserPermission = 'default',
  onRequestBrowserPermission,
  recentPushCount = 0,
  onEarlyWhaleDetected,
  dismissedCoins = [],
  onDismissCoin,
  onRestoreCoin,
  onClearDismissedCoins,
  refreshRateSec = 5,
  isAutoRefreshPaused = false,
}) => {
  const effectiveRefreshIntervalSec = useMemo(
    () =>
      Number.isFinite(refreshRateSec)
        ? Math.max(3, Math.min(15, Math.round(refreshRateSec)))
        : DEFAULT_AUTO_REFRESH_INTERVAL_SEC,
    [refreshRateSec]
  );
  const [data, setData] = useState<EarlyWhaleEntryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<EarlyFilterMode>('strict_ev');
  const [sortBy, setSortBy] = useState<EarlySortMode>('trust_score');
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true);
  const [timerResetNonce, setTimerResetNonce] = useState(0);
  const [showAllFollowedCards, setShowAllFollowedCards] = useState(false);
  const [showDismissedManager, setShowDismissedManager] = useState(false);
  const [breakdownCoin, setBreakdownCoin] = useState<EarlyWhaleEntryCoin | null>(null);
  const [followingAddr, setFollowingAddr] = useState<string | null>(null);
  const [addedWatchlist, setAddedWatchlist] = useState<Set<string>>(new Set());
  const [signalNonce, setSignalNonce] = useState(0);
  const [adaptiveNonce, setAdaptiveNonce] = useState(0);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [cbConfig, setCbConfig] = useState<CircuitBreakerConfig>(() => loadCircuitBreakerConfig());

  useEffect(() => {
    syncExistingHistoryToBrain();
    setAdaptiveNonce((n) => n + 1);
    const onAdaptiveUpdate = () => setAdaptiveNonce((n) => n + 1);
    const onCbUpdate = () => setCbConfig(loadCircuitBreakerConfig());
    window.addEventListener(ADAPTIVE_UPDATE_EVENT, onAdaptiveUpdate);
    window.addEventListener(CIRCUIT_BREAKER_EVENT, onCbUpdate);

    // Silent background price check so SL dumps lock into 48h cooldown quickly even when history log is collapsed
    const slPollId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const hasOpen = loadSignalHistory().some(
        (s) => s.outcome === 'active' || s.outcome === 'tp1_hit'
      );
      if (!hasOpen) return;
      void refreshSignalPricesLive()
        .then(() => {
          setAdaptiveNonce((n) => n + 1);
          setSignalNonce((n) => n + 1);
        })
        .catch(() => {});
    }, 45_000);

    return () => {
      window.removeEventListener(ADAPTIVE_UPDATE_EVENT, onAdaptiveUpdate);
      window.removeEventListener(CIRCUIT_BREAKER_EVENT, onCbUpdate);
      window.clearInterval(slPollId);
    };
  }, []);

  const dismissedMintSet = useMemo(
    () => new Set(dismissedCoins.map((c) => c.mint)),
    [dismissedCoins]
  );
  const dismissedMintSetRef = useRef(dismissedMintSet);
  dismissedMintSetRef.current = dismissedMintSet;

  const [isSilentRefreshing, setIsSilentRefreshing] = useState(false);
  const inFlightRef = useRef(false);
  const pendingRefreshRef = useRef(false);
  const lastPayloadSigRef = useRef<string>('');
  const lastChainRef = useRef<PumpFunChainId>(selectedChain);
  const seenFollowedKeysRef = useRef<Set<string>>(new Set());
  const hasInitializedSeenRef = useRef(false);
  const onEarlyWhaleDetectedRef = useRef(onEarlyWhaleDetected);
  const pushNotifyEnabledRef = useRef(pushNotifyEnabled);

  useEffect(() => {
    onEarlyWhaleDetectedRef.current = onEarlyWhaleDetected;
  }, [onEarlyWhaleDetected]);

  useEffect(() => {
    pushNotifyEnabledRef.current = pushNotifyEnabled;
  }, [pushNotifyEnabled]);

  const fetchEntries = useCallback(
    async (forceRefresh = false, options?: { silent?: boolean }) => {
      if (inFlightRef.current) {
        if (forceRefresh) pendingRefreshRef.current = true;
        return;
      }
      inFlightRef.current = true;
      const showSpinner = forceRefresh && !options?.silent;
      if (showSpinner) {
        setLoading(true);
        setError(null);
      } else {
        setIsSilentRefreshing(true);
      }
      try {
        const params = new URLSearchParams();
        params.set('chain', selectedChain);
        if (forceRefresh) params.set('refresh', '1');
        const url = `/api/whales/followed-early-entries?${params.toString()}`;
        const res = await fetch(url, { headers: getSessionAuthHeaders() });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Failed to load Early Whale Entry list.');
        }
        const json = (await res.json()) as EarlyWhaleEntryResponse;
        lastChainRef.current = selectedChain;
        // 1) Immediately check live quotes against open signals so SL breaches lock into the 48h ban within seconds
        const openCheckChanged = updateOpenSignalsFromLiveCoins(
          [
            ...(json.newlyReleasedEntries ?? []),
            ...(json.followedEntries ?? []),
            ...(json.suggestedEntries ?? []),
          ],
          'std'
        );
        const liveProfile = buildAdaptiveProfile('std');
        const liveGuard = evaluateDailyCircuitBreaker(
          loadSignalHistory(),
          Date.now(),
          loadCircuitBreakerConfig()
        );
        const toRecord = liveGuard.tripped
          ? []
          : (json.newlyReleasedEntries ?? []).filter((c) => {
              const wr = c.accumulatedByWhale?.winRatePct ?? 0;
              const accumUsd =
                c.accumulatedByWhale?.totalAccumulatedUsd ??
                c.accumulatedByWhale?.accumulatedUsd ??
                0;
              return (
                c.strictFilterPassed !== false &&
                c.riskLevel === 'Low' &&
                c.mintAuthorityRenounced &&
                c.freezeAuthorityDisabled &&
                !c.devDumpDetected &&
                !c.evmIsHoneypot &&
                !c.solHasDangerRisk &&
                c.liquidityUsd >= 10_000 &&
                (c.marketCap <= 0 ||
                  (c.marketCap <= 2_500_000 && c.liquidityUsd <= c.marketCap * 1.5)) &&
                c.volume1h >= 5_000 &&
                c.rugSafetyScore >= 72 &&
                wr >= (c.minWinRateRequired ?? 70) &&
                accumUsd >= Math.max(1_500, c.minAccumulationUsdRequired ?? 1_500) &&
                !isTokenStrictlySlBanned({
                  mint: c.mint,
                  pairAddress: c.pairAddress,
                  symbol: c.symbol,
                  chainId: c.chainId,
                  marketCap: c.marketCap,
                }) &&
                evaluateCoinWithAdaptiveLearning(c, liveProfile).allowed
              );
            });
        const rec = recordQualifiedSignals(toRecord, 'std');
        if (rec.changed || openCheckChanged) {
          setSignalNonce((n) => n + 1);
          setAdaptiveNonce((n) => n + 1);
        }

        setData((prev) => {
          const sig = `${json.updatedAt}|${(json.followedEntries ?? [])
            .map((e) => `${e.mint}:${e.priceUsd}:${e.expectancy?.expectedPct ?? 0}`)
            .join(',')}|${(json.suggestedEntries ?? [])
            .map((e) => `${e.mint}:${e.priceUsd}:${e.expectancy?.expectedPct ?? 0}`)
            .join(',')}|${(json.newlyReleasedEntries ?? [])
            .map((e) => `${e.mint}:${e.priceUsd}:${e.expectancy?.expectedPct ?? 0}`)
            .join(',')}`;

          if (sig === lastPayloadSigRef.current && prev) {
            return prev;
          }
          lastPayloadSigRef.current = sig;
          return json;
        });
        setError(null);
        setTimerResetNonce((n) => n + 1);

        // Detect newly accumulated low-liquidity (< $50K USD) tokens by followed whales
        const sub50kFollowed = (json.followedEntries ?? []).filter(
          (item) =>
            item.liquidityUsd > 0 &&
            item.liquidityUsd < 50_000 &&
            !dismissedMintSetRef.current.has(item.mint) &&
            evaluateCoinWithAdaptiveLearning(item, liveProfile).allowed
        );
        const nowMs = Date.now();
        const freshEntries: EarlyWhaleEntryCoin[] = [];

        for (const item of sub50kFollowed) {
          const key = `${item.mint}:${item.accumulatedByWhale.walletAddress}:${
            item.accumulatedByWhale.txSignature || item.accumulatedByWhale.accumulatedAt
          }`;
          const alreadySeen = seenFollowedKeysRef.current.has(key);
          if (!alreadySeen) {
            seenFollowedKeysRef.current.add(key);
            const accTs = new Date(item.accumulatedByWhale.accumulatedAt).getTime();
            const isRecentFirstLoad =
              Number.isFinite(accTs) && nowMs - accTs <= 5 * 60 * 1000;

            if (hasInitializedSeenRef.current || isRecentFirstLoad) {
              freshEntries.push(item);
            }
          }
        }

        hasInitializedSeenRef.current = true;
        if (
          freshEntries.length > 0 &&
          pushNotifyEnabledRef.current &&
          onEarlyWhaleDetectedRef.current
        ) {
          onEarlyWhaleDetectedRef.current(freshEntries, { isTest: false });
        }
      } catch (err) {
        if (showSpinner) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to fetch < $50K liquidity tokens for followed whales.'
          );
        }
      } finally {
        inFlightRef.current = false;
        setIsSilentRefreshing(false);
        setLoading(false);
        if (pendingRefreshRef.current) {
          pendingRefreshRef.current = false;
          window.setTimeout(() => {
            void fetchEntries(true, { silent: true });
          }, 150);
        }
      }
    },
    [selectedChain, effectiveRefreshIntervalSec]
  );

  useEffect(() => {
    void fetchEntries(true);
  }, [fetchEntries, followedWhales.length, selectedChain]);

  useEffect(() => {
    const onReconnect = () => {
      void fetchEntries(true, { silent: true });
    };
    window.addEventListener('qv:self-heal-reconnect', onReconnect);
    return () => window.removeEventListener('qv:self-heal-reconnect', onReconnect);
  }, [fetchEntries]);

  const handleToggleAutoRefresh = useCallback(() => {
    setAutoRefreshEnabled((prev) => !prev);
    setTimerResetNonce((n) => n + 1);
  }, []);

  const handleAutoRefreshTickDue = useCallback(() => {
    void fetchEntries(true, { silent: true });
  }, [fetchEntries]);

  const getCoinMetrics = useCallback((item: EarlyWhaleEntryCoin) => {
    const whaleWinRate = item.accumulatedByWhale.winRatePct ?? 0;
    const whaleTotalAccumUsd =
      item.accumulatedByWhale.totalAccumulatedUsd ?? item.accumulatedByWhale.accumulatedUsd ?? 0;
    const ev =
      item.expectancy ??
      evaluateCoinExpectancyProfile({
        priceUsd: item.priceUsd,
        liquidityUsd: item.liquidityUsd,
        marketCap: item.marketCap,
        rugSafetyScore: item.rugSafetyScore,
        mintAuthorityRenounced: item.mintAuthorityRenounced,
        freezeAuthorityDisabled: item.freezeAuthorityDisabled,
        devDumpDetected: item.devDumpDetected,
        top10HoldersPct: item.top10HoldersPct,
        priceChange5m: item.priceChange5m,
        priceChange1h: item.priceChange1h,
        priceChange24h: item.priceChange24h,
        pairAgeHours: item.pairAgeHours,
        buyRatio5m: item.buyRatio5m,
        whaleWinRatePct: whaleWinRate,
      });
    const computedTrust = calculateWhaleTrustScore({
      winRatePct: whaleWinRate,
      profitFactor: ev.profitFactor,
      expectedPct: ev.expectedPct,
      rugSafetyScore: item.rugSafetyScore,
      totalAccumulatedUsd: whaleTotalAccumUsd,
    });
    const trustScore =
      typeof item.whaleTrustScore === 'number' ? item.whaleTrustScore : computedTrust.score;
    const trustTier = item.whaleTrustTier ?? computedTrust.tier;
    const trustBreakdown = item.whaleTrustBreakdown ?? {
      winRateContribution: computedTrust.winRateContribution,
      profitFactorContribution: computedTrust.profitFactorContribution,
      safetyAccumContribution: computedTrust.safetyAccumContribution,
    };
    return {
      whaleWinRate,
      whaleTotalAccumUsd,
      ev,
      trustScore,
      trustTier,
      trustBreakdown,
    };
  }, []);

  const passesStrictFilter = useCallback(
    (item: EarlyWhaleEntryCoin) => {
      if (item.strictFilterPassed === false) return false;
      const { whaleWinRate, whaleTotalAccumUsd, ev, trustScore } = getCoinMetrics(item);
      const isNewStrict = item.source === 'newly_released_strict';
      const minWr = item.minWinRateRequired ?? 70;
      const minAccum = Math.max(
        isNewStrict ? 1_500 : 1_000,
        item.minAccumulationUsdRequired ?? 1_000
      );
      const minLiq = isNewStrict ? 10_000 : 4_000;
      const lpMcapOk =
        !isNewStrict ||
        item.marketCap <= 0 ||
        (item.marketCap <= 2_500_000 && item.liquidityUsd <= item.marketCap * 1.5);
      const volOk = !isNewStrict || item.volume1h >= 5_000;
      const buyRatioOk =
        typeof item.buyRatio5m !== 'number' || !isNewStrict || item.buyRatio5m >= 52;
      const top10Ok =
        item.top10HoldersPct === null ||
        item.top10HoldersPct === undefined ||
        item.top10HoldersPct <= 45;
      const tpRangeOk =
        !isNewStrict ||
        !item.expectancy ||
        (item.expectancy.tpOptimalPct >= 25 && item.expectancy.tpOptimalPct <= 50);

      return (
        whaleWinRate >= minWr &&
        whaleTotalAccumUsd >= minAccum &&
        item.riskLevel === 'Low' &&
        item.mintAuthorityRenounced &&
        item.freezeAuthorityDisabled &&
        !item.devDumpDetected &&
        !item.evmIsHoneypot &&
        !item.solHasDangerRisk &&
        item.liquidityUsd >= minLiq &&
        lpMcapOk &&
        volOk &&
        buyRatioOk &&
        top10Ok &&
        tpRangeOk &&
        item.rugSafetyScore >= 72 &&
        ev.expectedPct >= 10 &&
        ev.profitFactor >= 1.5 &&
        trustScore >= 70
      );
    },
    [getCoinMetrics]
  );

  const sortCoins = useCallback(
    (list: EarlyWhaleEntryCoin[]) => {
      return [...list].sort((a, b) => {
        const aStrict = passesStrictFilter(a) ? 1 : 0;
        const bStrict = passesStrictFilter(b) ? 1 : 0;
        if (aStrict !== bStrict) return bStrict - aStrict;

        const ma = getCoinMetrics(a);
        const mb = getCoinMetrics(b);

        if (sortBy === 'profit_factor') {
          if (mb.ev.profitFactor !== ma.ev.profitFactor) {
            return mb.ev.profitFactor - ma.ev.profitFactor;
          }
          return mb.trustScore - ma.trustScore;
        }
        if (sortBy === 'expectancy') {
          if (mb.ev.expectedPct !== ma.ev.expectedPct) {
            return mb.ev.expectedPct - ma.ev.expectedPct;
          }
          return mb.trustScore - ma.trustScore;
        }
        if (sortBy === 'newest') {
          const ta = new Date(a.accumulatedByWhale.accumulatedAt).getTime() || 0;
          const tb = new Date(b.accumulatedByWhale.accumulatedAt).getTime() || 0;
          if (tb !== ta) return tb - ta;
          return mb.trustScore - ma.trustScore;
        }
        // Default: Whale Trust Score (Win-Rate >=70% + Profit Factor)
        if (mb.trustScore !== ma.trustScore) return mb.trustScore - ma.trustScore;
        if (mb.ev.profitFactor !== ma.ev.profitFactor) return mb.ev.profitFactor - ma.ev.profitFactor;
        return mb.ev.expectedPct - ma.ev.expectedPct;
      });
    },
    [getCoinMetrics, passesStrictFilter, sortBy]
  );

  const adaptiveProfile = useMemo(
    () => buildAdaptiveProfile('std'),
    [signalNonce, adaptiveNonce, data?.updatedAt]
  );

  const signalHistorySnap = useMemo(
    () => loadSignalHistory(),
    [signalNonce, adaptiveNonce, data?.updatedAt]
  );

  const dailyGuard = useMemo(
    () => evaluateDailyCircuitBreaker(signalHistorySnap, Date.now(), cbConfig),
    [signalHistorySnap, cbConfig]
  );

  const priorTradeStatsMap = useMemo(() => {
    const map = new Map<string, { count: number; wins: number; losses: number }>();
    for (const s of signalHistorySnap) {
      const key = `${(s.chainId || 'solana').toLowerCase()}:${s.mint.toLowerCase()}`;
      const prev = map.get(key) ?? { count: 0, wins: 0, losses: 0 };
      prev.count += 1;
      if (s.outcome === 'tp1_hit' || s.outcome === 'tp2_hit') prev.wins += 1;
      else if (s.outcome === 'sl_hit') prev.losses += 1;
      map.set(key, prev);
    }
    return map;
  }, [signalHistorySnap]);

  const passesSystemGates = useCallback(
    (item: EarlyWhaleEntryCoin, requireStrict: boolean) => {
      if (dismissedMintSet.has(item.mint)) return { allowed: false, scoreDelta: 0 };
      if (requireStrict && !passesStrictFilter(item)) return { allowed: false, scoreDelta: 0 };
      if (
        isTokenStrictlySlBanned({
          mint: item.mint,
          pairAddress: item.pairAddress,
          symbol: item.symbol,
          chainId: item.chainId,
          marketCap: item.marketCap,
        })
      ) {
        return { allowed: false, scoreDelta: 0 };
      }
      const key = `${(item.chainId || 'solana').toLowerCase()}:${item.mint.toLowerCase()}`;
      const priorTrades = priorTradeStatsMap.get(key)?.count ?? 0;
      if (priorTrades >= 2) {
        const contCheck = assessChartContinuation({
          priceChange5m: item.priceChange5m,
          priceChange1h: item.priceChange1h,
          buyRatio5m: item.buyRatio5m,
          liquidityUsd: item.liquidityUsd,
          volume1h: item.volume1h,
          top10HoldersPct: item.top10HoldersPct,
          safetyScore: item.rugSafetyScore,
          trustScore: item.whaleTrustScore,
          devDumpDetected: item.devDumpDetected,
          priorTradeCount: priorTrades,
        });
        if (!contCheck.allowReentryAfterTwoTrades) {
          return { allowed: false, scoreDelta: 0 };
        }
      }
      const evalRes = evaluateCoinWithAdaptiveLearning(item, adaptiveProfile);
      return { allowed: evalRes.allowed, scoreDelta: evalRes.scoreDelta };
    },
    [dismissedMintSet, passesStrictFilter, priorTradeStatsMap, adaptiveProfile]
  );

  const visibleFollowedEntries = useMemo(() => {
    const scored: Array<{ coin: EarlyWhaleEntryCoin; scoreDelta: number }> = [];
    for (const item of data?.followedEntries ?? []) {
      const gate = passesSystemGates(item, filterMode === 'strict_ev');
      if (!gate.allowed) continue;
      if (filterMode === 'low_risk' && item.riskLevel !== 'Low') continue;
      scored.push({ coin: item, scoreDelta: gate.scoreDelta });
    }
    const deltaMap = new Map(scored.map((s) => [s.coin.mint, s.scoreDelta]));
    return sortCoins(scored.map((s) => s.coin)).sort(
      (a, b) => (deltaMap.get(b.mint) ?? 0) - (deltaMap.get(a.mint) ?? 0)
    );
  }, [data?.followedEntries, filterMode, passesSystemGates, sortCoins]);

  const suggestedEntries = useMemo(() => {
    const scored: Array<{ coin: EarlyWhaleEntryCoin; scoreDelta: number }> = [];
    for (const item of data?.suggestedEntries ?? []) {
      const gate = passesSystemGates(item, filterMode === 'strict_ev');
      if (!gate.allowed) continue;
      if (filterMode === 'low_risk' && item.riskLevel !== 'Low') continue;
      scored.push({ coin: item, scoreDelta: gate.scoreDelta });
    }
    const deltaMap = new Map(scored.map((s) => [s.coin.mint, s.scoreDelta]));
    return sortCoins(scored.map((s) => s.coin)).sort(
      (a, b) => (deltaMap.get(b.mint) ?? 0) - (deltaMap.get(a.mint) ?? 0)
    );
  }, [data?.suggestedEntries, filterMode, passesSystemGates, sortCoins]);

  const visibleNewlyReleasedEntries = useMemo(() => {
    // Keep strictly filtered recommendations visible continuously for AI audit & backtesting
    // even when the daily stop-trade lockout is active (live trade recording stays paused).
    const surviving: Array<{ coin: EarlyWhaleEntryCoin; scoreDelta: number }> = [];
    for (const coin of data?.newlyReleasedEntries ?? []) {
      // Newly Released Tokens (Strict Selection) ALWAYS enforces every foundational rule + system gate
      const gate = passesSystemGates(coin, true);
      if (gate.allowed) {
        surviving.push({ coin, scoreDelta: gate.scoreDelta });
      }
    }

    const deltaMap = new Map(surviving.map((s) => [s.coin.mint, s.scoreDelta]));
    const nowMs = Date.now();
    const getReleaseTier = (item: EarlyWhaleEntryCoin) => {
      const ageH =
        item.pairAgeHours ?? (item.pairCreatedAt ? (nowMs - item.pairCreatedAt) / 3_600_000 : null);
      if (ageH !== null && ageH <= 1) return 4;
      if (ageH !== null && ageH <= 6) return 3;
      if (ageH !== null && ageH <= 24) return 2;
      if (ageH !== null && ageH <= 72) return 1;
      return 0;
    };
    const getWrComposite = (item: EarlyWhaleEntryCoin) => {
      const d = deltaMap.get(item.mint) ?? 0;
      const accumUsd =
        item.accumulatedByWhale?.totalAccumulatedUsd ??
        item.accumulatedByWhale?.accumulatedUsd ??
        0;
      const accumScore = Math.min(20, Math.log10(Math.max(100, accumUsd) / 100) * 8);
      const liqScore = Math.min(14, Math.log10(Math.max(1_000, item.liquidityUsd) / 1_000) * 7);
      const volLiq = item.volume1h / Math.max(1, item.liquidityUsd);
      const turnoverBonus =
        volLiq >= 0.3 && volLiq <= 4.0
          ? Math.min(8, volLiq * 3.5)
          : volLiq > 8
          ? -4
          : volLiq < 0.15
          ? -3
          : 2;
      const evBoost = Math.max(0, Math.min(10, (item.expectancy?.expectedPct ?? 0) * 0.4));
      const pfBoost = Math.max(0, Math.min(12, (item.expectancy?.profitFactor ?? 0) * 4));
      const safetyBoost = Math.max(0, (item.rugSafetyScore - 72) * 0.25);
      const tierWeight = getReleaseTier(item) * 6;
      return d * 1.75 + accumScore + liqScore + turnoverBonus + evBoost + pfBoost + safetyBoost + tierWeight;
    };
    return sortCoins(surviving.map((s) => s.coin)).sort(
      (a, b) =>
        getWrComposite(b) - getWrComposite(a) ||
        getReleaseTier(b) - getReleaseTier(a) ||
        (b.pairCreatedAt ?? 0) - (a.pairCreatedAt ?? 0)
    );
  }, [data?.newlyReleasedEntries, passesSystemGates, sortCoins]);

  const additionalSuggestedEntries = useMemo(() => {
    const newMintSet = new Set(visibleNewlyReleasedEntries.map((c) => c.mint));
    return suggestedEntries.filter((c) => !newMintSet.has(c.mint));
  }, [suggestedEntries, visibleNewlyReleasedEntries]);

  const allRawCandidates = useMemo(() => {
    const map = new Map<string, EarlyWhaleEntryCoin>();
    for (const c of [
      ...(data?.newlyReleasedEntries ?? []),
      ...(data?.followedEntries ?? []),
      ...(data?.suggestedEntries ?? []),
    ]) {
      if (c?.mint && !map.has(c.mint)) {
        map.set(c.mint, c);
      }
    }
    return Array.from(map.values());
  }, [data?.newlyReleasedEntries, data?.followedEntries, data?.suggestedEntries]);

  const lastValidationAtRef = useRef<number>(0);
  useEffect(() => {
    if (allRawCandidates.length === 0) return;
    const now = Date.now();
    if (now - lastValidationAtRef.current < 5 * 60_000) return;
    lastValidationAtRef.current = now;
    runAndLogDualBrainValidation(allRawCandidates, 'std', true);
  }, [allRawCandidates, data?.updatedAt]);

  const handleFollowAndRefresh = async (coin: EarlyWhaleEntryCoin) => {
    setFollowingAddr(coin.accumulatedByWhale.walletAddress);
    try {
      await onFollowWhale({
        walletAddress: coin.accumulatedByWhale.walletAddress,
        label: `Early ${coin.symbol}`,
        chainId: coin.chainId,
        autoTelegramNotify: true,
      });
      await fetchEntries(true);
    } finally {
      setFollowingAddr(null);
    }
  };

  const renderEntryCard = (coin: EarlyWhaleEntryCoin, isSuggestion: boolean) => {
    const isFollowed = followedWhales.some(
      (fw) => fw.walletAddress === coin.accumulatedByWhale.walletAddress
    );
    const isWatchAdded = addedWatchlist.has(coin.mint);

    const { ev, trustScore, trustTier, trustBreakdown } = getCoinMetrics(coin);
    const isStrictQualified = passesStrictFilter(coin);
    const isPumpCoin = isPumpFunToken({
      mint: coin.mint,
      dexId: coin.dexId,
      url: coin.url,
      chainId: coin.chainId,
    });
    const chainMeta = getPumpFunChainMeta(coin.chainId, coin.mint);
    const dexLabel = getChainDexLabel(coin.chainId, coin.mint);
    const explorerLabel = getChainExplorerLabel(coin.chainId, coin.mint);
    const tp25Price = coin.target25PriceUsd ?? ev.target25PriceUsd;
    const tp50Price = coin.target50PriceUsd ?? ev.target50PriceUsd;
    const slPrice = coin.stopLossPriceUsd ?? ev.stopLossPriceUsd;

    const trustColorClass =
      trustScore >= 85
        ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
        : trustScore >= 75
        ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300'
        : trustScore >= 65
        ? 'border-amber-500/45 bg-amber-500/10 text-amber-300'
        : 'border-red-500/45 bg-red-500/10 text-red-300';

    const riskTextColor =
      coin.riskLevel === 'Low'
        ? 'text-emerald-400'
        : coin.riskLevel === 'Medium'
        ? 'text-amber-400'
        : 'text-red-400';

    return (
      <article
        key={`${coin.source}-${coin.mint}-${coin.accumulatedByWhale.walletAddress}`}
        className="rounded-xl border border-slate-800 bg-[#090D16] p-4 space-y-3"
      >
        {/* Token Identity + Risk Level Indicator */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <TokenLogo
              logoUri={coin.logoUri}
              symbol={coin.symbol}
              mint={coin.mint}
              chainId={coin.chainId}
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-sm font-bold text-slate-50 truncate">
                  {coin.symbol}
                </h3>
                <span
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${chainMeta.badgeClass}`}
                >
                  {chainMeta.shortLabel}
                </span>
                {dailyGuard.tripped && (
                  <span
                    title="Daily stop-trade lockout is active. Shown continuously with all strict filters, Whale & Snipe tools active for AI audit & backtesting."
                    className="rounded border border-cyan-500/45 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-200 whitespace-nowrap"
                  >
                    Audit / Backtest
                  </span>
                )}
                {(() => {
                  const prior = priorTradeStatsMap.get(
                    `${(coin.chainId || 'solana').toLowerCase()}:${coin.mint.toLowerCase()}`
                  );
                  if (!prior || prior.count <= 0) return null;
                  const wlText =
                    prior.wins > 0 || prior.losses > 0
                      ? ` · ${prior.wins}W/${prior.losses}L`
                      : '';
                  return (
                    <span
                      title={
                        prior.count >= 2
                          ? 'This coin has already been traded 2+ times — momentum may be fading unless chart strongly confirms continuation.'
                          : 'Warning: this coin was already traded previously.'
                      }
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                        prior.count >= 2
                          ? 'border-rose-500/45 bg-rose-500/15 text-rose-200'
                          : 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                      }`}
                    >
                      <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                      {prior.count >= 2
                        ? `Traded ${prior.count}x${wlText}`
                        : `Traded 1x${wlText}`}
                    </span>
                  );
                })()}
                {coin.source === 'newly_released_strict' &&
                  (() => {
                    const ageH =
                      coin.pairAgeHours ??
                      (coin.pairCreatedAt ? (Date.now() - coin.pairCreatedAt) / 3_600_000 : null);
                    if (ageH !== null && ageH <= 1) {
                      return (
                        <span className="rounded border border-emerald-400/50 bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-200">
                          Just Launched · &lt;60m
                        </span>
                      );
                    }
                    if (ageH !== null && ageH <= 6) {
                      return (
                        <span className="rounded border border-emerald-500/45 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                          Early Launch · &le;6h
                        </span>
                      );
                    }
                    if (ageH !== null && ageH <= 24) {
                      return (
                        <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                          Fresh Launch · &le;24h
                        </span>
                      );
                    }
                    if (ageH !== null && ageH <= 72) {
                      return (
                        <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                          Newly Listed · +25%–50% Upside
                        </span>
                      );
                    }
                    return (
                      <span className="rounded border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-300">
                        On-Chain Strict Match · +25%–50%
                      </span>
                    );
                  })()}
                {coin.evmSecurityVerified && (
                  <span
                    title="Verified live EVM honeypot, tax & holder check"
                    className="rounded border border-cyan-500/40 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-200 whitespace-nowrap"
                  >
                    {coin.evmSecuritySource === 'honeypot_is' ? 'Honeypot.is' : 'GoPlus'} ✓
                    {typeof coin.evmBuyTaxPct === 'number' || typeof coin.evmSellTaxPct === 'number'
                      ? ` · B${Math.round(coin.evmBuyTaxPct ?? 0)}/S${Math.round(coin.evmSellTaxPct ?? 0)}%`
                      : ''}
                  </span>
                )}
                {coin.solSecurityVerified && (
                  <span
                    title="Verified live Solana LP lock & deployer safety check"
                    className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold whitespace-nowrap ${
                      coin.solHasDangerRisk || coin.solDeployerRisk
                        ? 'border-amber-500/45 bg-amber-500/10 text-amber-200'
                        : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
                    }`}
                  >
                    RugCheck {coin.solHasDangerRisk || coin.solDeployerRisk ? '!' : '✓'}
                    {typeof coin.solLpLockedPct === 'number'
                      ? ` · LP ${Math.round(coin.solLpLockedPct)}%`
                      : ''}
                  </span>
                )}
                <span className="text-xs text-slate-400 truncate">{coin.name}</span>
                {(() => {
                  const matchedFollowed = new Set<string>();
                  const mintKey = coin.mint.toLowerCase();
                  for (const fe of data?.followedEntries ?? []) {
                    if (fe.mint.toLowerCase() === mintKey) {
                      matchedFollowed.add(fe.accumulatedByWhale.walletAddress.toLowerCase());
                    }
                  }
                  if (isFollowed || coin.accumulatedByWhale.isFollowed) {
                    matchedFollowed.add(coin.accumulatedByWhale.walletAddress.toLowerCase());
                  }
                  const buyMatch = coin.accumulatedByWhale.actionLabel?.match(/(\d+)\s*x/i);
                  const buyCount = buyMatch ? Number(buyMatch[1]) : 0;
                  const whaleCount = matchedFollowed.size;
                  if (whaleCount === 0 && buyCount < 2) return null;
                  const label =
                    whaleCount > 0 && buyCount >= 2
                      ? `${whaleCount} Followed · ${buyCount}x Buys`
                      : whaleCount > 0
                      ? `${whaleCount} Followed`
                      : `${buyCount}x Whale Buys`;
                  return (
                    <span
                      title="Followed whale wallet buy count on this token"
                      className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/12 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-200 whitespace-nowrap"
                    >
                      <Wallet className="h-2.5 w-2.5 shrink-0" />
                      <span>{label}</span>
                    </span>
                  );
                })()}
              </div>
              <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                Age {coin.pairAgeLabel} · Liq{' '}
                <strong className="text-cyan-300">{formatCompactUsd(coin.liquidityUsd)}</strong> (
                {coin.liquidityUsd < 50_000 ? '<$50K' : 'New Listing'}) · Cap{' '}
                {coin.marketCap > 0 ? formatCompactUsd(coin.marketCap) : 'N/A'}
              </p>
            </div>
          </div>

          <div className="flex items-start justify-between sm:justify-end gap-2 shrink-0">
            <div className="text-left sm:text-right space-y-1">
              <div className="flex items-center justify-end gap-1.5">
                <span
                  title={`Whale Trust Score Breakdown: Win-Rate ${trustBreakdown.winRateContribution}/50 · Profit Factor & EV ${trustBreakdown.profitFactorContribution}/35 · Safety & Accumulation ${trustBreakdown.safetyAccumContribution}/15`}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${trustColorClass}`}
                >
                  Trust {trustScore}/100
                </span>
              </div>
              <div className={`inline-flex items-center gap-1 text-xs font-semibold ${riskTextColor}`}>
                {coin.riskLevel === 'Low' ? (
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                ) : coin.riskLevel === 'Medium' ? (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>Risk: {coin.riskLevel}</span>
              </div>
              <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                {trustTier} · Anti-Rug {coin.rugSafetyScore}/100
              </p>
            </div>
            {onDismissCoin && (
              <button
                type="button"
                onClick={() =>
                  onDismissCoin({
                    mint: coin.mint,
                    symbol: coin.symbol,
                    name: coin.name,
                    reason: 'Dismissed from Early Whale Entry',
                  })
                }
                aria-label={`Dismiss ${coin.symbol}`}
                title={`Dismiss ${coin.symbol}`}
                className="inline-flex items-center justify-center rounded-md border border-slate-700/80 bg-slate-800/70 p-1 text-slate-400 hover:border-amber-500/45 hover:text-amber-200 transition-colors shrink-0"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Price + Live Rising Momentum + Jupiter Execution Metadata */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 border-t border-slate-800/80 pt-2.5 font-mono text-xs tabular-nums">
          <div>
            <p className="font-sans text-[11px] text-slate-400">Price / 5m Vol</p>
            <p className="font-semibold text-slate-100">
              {formatPrice(coin.priceUsd)}{' '}
              <span className="text-[11px] font-normal text-slate-400">
                · {formatCompactUsd(coin.volume5m)}
              </span>
            </p>
          </div>
          <div>
            <p className="font-sans text-[11px] text-slate-400">5m / 1h Momentum</p>
            <p className="font-semibold">
              <span className={coin.priceChange5m >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                {formatSignedPct(coin.priceChange5m)}
              </span>{' '}
              <span className="text-slate-500">/</span>{' '}
              <span className={coin.priceChange1h >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                {formatSignedPct(coin.priceChange1h)}
              </span>
            </p>
          </div>
          <div>
            <p className="font-sans text-[11px] text-slate-400">
              {coin.jupiterVerified ? '1h Vol · Jup Impact' : '1h Vol / DEX'}
            </p>
            <p className="font-semibold text-slate-200 truncate">
              {formatCompactUsd(coin.volume1h)} ·{' '}
              {coin.jupiterVerified && typeof coin.jupiterPriceImpactPct === 'number' ? (
                <span className="text-cyan-300">
                  {coin.jupiterPriceImpactPct.toFixed(2)}%
                </span>
              ) : (
                coin.dexId
              )}
            </p>
          </div>
        </div>

        <p className="font-mono text-[11px] text-slate-300 tabular-nums">
          Safety Audit: {coin.safetyNotes.join(' · ')}
        </p>

        {/* Strict Expectancy E = (Pw × W) − (Pl × L) − C & Target 25%-50% */}
        <div className="border-t border-slate-800/80 pt-2.5 space-y-1.5 font-mono text-[11px] tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-300">
              E = ({(ev.pw * 100).toFixed(0)}% × +{ev.wPct}%) − ({(ev.pl * 100).toFixed(0)}% × {ev.lPct}%) − {ev.cPct}%
            </span>
            <span
              className={`font-semibold ${
                ev.expectedPct >= 10
                  ? 'text-emerald-400'
                  : ev.expectedPct > 0
                  ? 'text-amber-300'
                  : 'text-red-400'
              }`}
            >
              E = {ev.expectedPct >= 0 ? '+' : ''}
              {ev.expectedPct.toFixed(2)}% / tx · {isStrictQualified ? 'PASSED STRICT SELECTION ✓' : 'NOT PASSED'}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
            <div>
              <span className="text-[10px] text-slate-400 block">TP1 Min (+25%)</span>
              <strong className="text-emerald-400">{formatPrice(tp25Price)}</strong>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">TP2 Max (+50%)</span>
              <strong className="text-emerald-300">{formatPrice(tp50Price)}</strong>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">Stop-Loss (-{ev.lPct}%)</span>
              <strong className="text-red-400">{formatPrice(slPrice)}</strong>
            </div>
          </div>
          <TpSlDistanceBar
            currentPriceUsd={coin.priceUsd}
            entryPriceUsd={coin.priceUsd}
            tp1PriceUsd={tp25Price}
            tp2PriceUsd={tp50Price}
            slPriceUsd={slPrice}
          />
          <p className="font-sans text-[10px] text-cyan-300">
            {ev.tradesForDaily25
              ? `Daily Target ≥+25%: needs ~${ev.tradesForDaily25} EV+ setups · PF ${ev.profitFactor.toFixed(2)}x · Whale Trust ${trustScore}/100 (WR ${trustBreakdown.winRateContribution} + PF/EV ${trustBreakdown.profitFactorContribution})`
              : 'Negative expectancy — entry not recommended'}
            {coin.strictFilterReasons && coin.strictFilterReasons.length > 0 && !isStrictQualified
              ? ` · Failed: ${coin.strictFilterReasons.slice(0, 2).join(', ')}`
              : ''}
          </p>
        </div>

        {/* Whale Accumulation Attribution + Win-Rate >=70% & Volume Verification */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5 text-xs">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <Wallet className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
              <span className="font-semibold text-slate-100">
                {coin.accumulatedByWhale.walletLabel}
              </span>
              <span className="text-slate-500 font-mono text-[11px]">
                ({shortenAddress(coin.accumulatedByWhale.walletAddress, 4)})
              </span>
              {typeof coin.accumulatedByWhale.winRatePct === 'number' && (
                <>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span
                    className={`font-mono text-[11px] font-semibold tabular-nums ${
                      coin.accumulatedByWhale.winRatePct >= 70
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                    }`}
                  >
                    WR {coin.accumulatedByWhale.winRatePct}%{' '}
                    {coin.accumulatedByWhale.winRatePct >= 70 ? '(≥70% ✓)' : '(<70%)'}
                  </span>
                </>
              )}
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-emerald-400 font-medium">
                {coin.accumulatedByWhale.actionLabel}
              </span>
            </div>
            <p className="font-mono text-[11px] text-slate-400 tabular-nums">
              Total Accumulated:{' '}
              <strong
                className={
                  (coin.accumulatedByWhale.totalAccumulatedUsd ??
                    coin.accumulatedByWhale.accumulatedUsd) >= 1000
                    ? 'text-emerald-300'
                    : 'text-amber-300'
                }
              >
                {formatCompactUsd(
                  coin.accumulatedByWhale.totalAccumulatedUsd ??
                    coin.accumulatedByWhale.accumulatedUsd
                )}
              </strong>{' '}
              ({(coin.accumulatedByWhale.totalAccumulatedUsd ?? coin.accumulatedByWhale.accumulatedUsd) >= 1000 ? '≥$1K ✓' : '<$1K'}) · Detected{' '}
              {new Date(coin.accumulatedByWhale.accumulatedAt).toLocaleTimeString('en-US')}
            </p>
          </div>

          {isSuggestion && !isFollowed ? (
            <button
              type="button"
              disabled={followingAddr === coin.accumulatedByWhale.walletAddress}
              onClick={() => void handleFollowAndRefresh(coin)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors shrink-0"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>
                {followingAddr === coin.accumulatedByWhale.walletAddress
                  ? 'Activating...'
                  : 'Follow Whale'}
              </span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 shrink-0">
              <Check className="h-3.5 w-3.5" />
              <span>Whale Followed</span>
            </span>
          )}
        </div>

        <QuickPositionSizer
          entryPriceUsd={coin.priceUsd}
          stopLossPriceUsd={slPrice}
          tp1PriceUsd={tp25Price}
          tp2PriceUsd={tp50Price}
          liquidityUsd={coin.liquidityUsd}
        />

        {/* Actions */}
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between border-t border-slate-800/80 pt-2.5 w-full min-w-0">
          <div className="flex flex-wrap items-center gap-2 max-w-full min-w-0">
            <button
              type="button"
              onClick={() =>
                onOpenChart({
                  mint: coin.mint,
                  pairAddress: coin.pairAddress,
                  symbol: coin.symbol,
                  name: coin.name,
                  priceUsd: coin.priceUsd,
                  url: coin.url,
                  chainId: coin.chainId,
                })
              }
              className="inline-flex min-h-[38px] flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors max-w-full min-w-0"
            >
              <BarChart2 className="h-3.5 w-3.5 shrink-0" />
              <span>Open Chart</span>
            </button>

            <button
              type="button"
              onClick={() => setBreakdownCoin(coin)}
              className="inline-flex min-h-[38px] flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/12 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 transition-colors whitespace-nowrap max-w-full min-w-0"
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>Breakdown</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onAddWatchlist(coin.mint);
                setAddedWatchlist((prev) => new Set(prev).add(coin.mint));
              }}
              className="inline-flex min-h-[38px] flex-1 sm:flex-none items-center justify-center rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors whitespace-nowrap max-w-full min-w-0"
            >
              {isWatchAdded ? 'In Watchlist ✓' : '+ Watchlist'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-x-3 sm:gap-y-2 text-xs text-slate-400 max-w-full min-w-0">
            {coin.accumulatedByWhale.explorerUrl && (
              <a
                href={
                  chainMeta.id === 'solana'
                    ? coin.accumulatedByWhale.explorerUrl
                    : buildChainExplorerTxUrl(
                        coin.accumulatedByWhale.txSignature || coin.mint,
                        coin.chainId,
                        coin.url
                      )
                }
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[36px] items-center gap-1 hover:text-slate-100 whitespace-nowrap"
              >
                <span>Tx {explorerLabel}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            )}
            <a
              href={buildPumpFunTradeUrl(coin.mint, coin.chainId)}
              target="_blank"
              rel="noopener noreferrer"
              data-mobile-direct-app="1"
              className={`inline-flex min-h-[38px] flex-1 sm:flex-none items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 font-medium transition-colors max-w-full min-w-0 whitespace-nowrap ${
                isPumpCoin
                  ? 'border border-emerald-400/50 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                  : 'border border-slate-700 bg-slate-800/80 text-slate-200 hover:border-emerald-500/40 hover:text-emerald-300'
              }`}
            >
              <span>Pump.fun</span>
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
            <a
              href={buildChainDexTradeUrl({
                action: 'buy',
                mint: coin.mint,
                pairAddress: coin.pairAddress,
                chainId: coin.chainId,
                dexUrl: coin.url,
              })}
              target="_blank"
              rel="noopener noreferrer"
              data-mobile-direct-app="1"
              className="inline-flex min-h-[38px] flex-1 sm:flex-none items-center justify-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 font-medium text-emerald-300 hover:bg-emerald-500/20 max-w-full min-w-0 whitespace-nowrap"
            >
              <span>{dexLabel}</span>
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
          </div>
        </div>
      </article>
    );
  };

  return (
    <section
      aria-label="Safe Low-Liquidity New Token Early Whale Entries"
      className="rounded-xl border border-slate-800 bg-[#0F1623] overflow-hidden"
    >
      {/* Header (2-tier flexible layout so laptop & narrow viewports never squish the title block) */}
      <div className="flex flex-col gap-3.5 border-b border-slate-800 px-4 sm:px-5 py-4">
        {/* Tier 1: Title, Live Status & Primary Scan Controls */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-emerald-400">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>Anti-Rugpull Protection · Liq &lt; $50K</span>
              </span>
              <span className="text-slate-400 font-mono tabular-nums whitespace-nowrap">
                {followedWhales.filter((w) => w.active).length} active followed whales
              </span>
              <span
                className={`font-mono tabular-nums whitespace-nowrap ${
                  pushNotifyEnabled ? 'text-cyan-300' : 'text-slate-500'
                }`}
              >
                Push Real-Time: {pushNotifyEnabled ? 'ACTIVE' : 'OFF'}
                {recentPushCount > 0 ? ` (${recentPushCount})` : ''}
              </span>
            </div>
            <h2 className="mt-1.5 font-display text-base font-semibold text-slate-100 leading-snug text-balance">
              Early Whale Entry · Whale Trust Score Ranking (WR ≥70% + EV+ Profit Factor)
            </h2>
            <p className="mt-1 text-xs text-slate-400 leading-relaxed max-w-4xl">
              Auto-refresh {effectiveRefreshIntervalSec}s · Automatically ranked by{' '}
              <strong className="text-emerald-300">Whale Trust Score</strong> (combining{' '}
              <strong className="text-emerald-300">Win-Rate ≥ 70%</strong> &amp;{' '}
              <strong className="text-cyan-300">Profit Factor ≥ 1.5x</strong> from{' '}
              <span className="font-mono text-cyan-300 whitespace-nowrap">E = (Pw × W) − (Pl × L) − C</span>) · Target profit{' '}
              <strong className="text-emerald-300 whitespace-nowrap">+25% min / +50% max</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
            <AutoRefreshChip
              autoRefreshEnabled={autoRefreshEnabled}
              isAutoRefreshPaused={isAutoRefreshPaused}
              isRefreshing={isSilentRefreshing || loading}
              intervalSec={effectiveRefreshIntervalSec}
              resetNonce={timerResetNonce}
              onToggle={handleToggleAutoRefresh}
              onTickDue={handleAutoRefreshTickDue}
            />

            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-cyan-500/45 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 transition-colors shrink-0"
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span>Scan CA</span>
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchEntries(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition-colors shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
              <span>Scan</span>
            </button>
          </div>
        </div>

        {/* Tier 2: Flexible Filter, Sort & Push Alert Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-800/70 pt-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1 max-w-full">
              <button
                type="button"
                onClick={() => setFilterMode('strict_ev')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors shrink-0 ${
                  filterMode === 'strict_ev'
                    ? 'bg-slate-800 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Strict EV+ Filter (
                {visibleFollowedEntries.filter(passesStrictFilter).length +
                  visibleNewlyReleasedEntries.filter(passesStrictFilter).length}
                )
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('low_risk')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors shrink-0 ${
                  filterMode === 'low_risk'
                    ? 'bg-slate-800 text-emerald-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Low Risk
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors shrink-0 ${
                  filterMode === 'all'
                    ? 'bg-slate-800 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                All ({data?.followedEntries.length ?? 0})
              </button>
            </div>

            <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#090D16] px-2.5 py-1.5 text-xs text-slate-300 max-w-full min-w-0">
              <span className="text-[11px] text-slate-400">Sort:</span>
              <select
                aria-label="Sort Early Whale Entry signals"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as EarlySortMode)}
                className="bg-transparent font-medium text-emerald-300 focus:outline-none max-w-full min-w-0 truncate"
              >
                <option value="trust_score" className="bg-[#0F1623] text-slate-100">
                  Whale Trust Score
                </option>
                <option value="profit_factor" className="bg-[#0F1623] text-slate-100">
                  Highest Profit Factor
                </option>
                <option value="expectancy" className="bg-[#0F1623] text-slate-100">
                  Expectancy (E%)
                </option>
                <option value="newest" className="bg-[#0F1623] text-slate-100">
                  Newest On-Chain
                </option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {onTogglePushNotify && (
              <button
                type="button"
                onClick={onTogglePushNotify}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors shrink-0 ${
                  pushNotifyEnabled
                    ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/20'
                    : 'border-slate-700 bg-slate-800/80 text-slate-400 hover:text-slate-200'
                }`}
              >
                {pushNotifyEnabled ? (
                  <Bell className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <BellOff className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>Push &lt;$50K: {pushNotifyEnabled ? 'ON' : 'OFF'}</span>
              </button>
            )}

            {onRequestBrowserPermission &&
              browserPermission !== 'granted' &&
              browserPermission !== 'unsupported' && (
                <button
                  type="button"
                  onClick={() => void onRequestBrowserPermission()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25 transition-colors shrink-0"
                >
                  <Bell className="h-3.5 w-3.5 shrink-0" />
                  <span>Enable Browser Push</span>
                </button>
              )}

            {onEarlyWhaleDetected &&
              (visibleFollowedEntries[0] || visibleNewlyReleasedEntries[0] || suggestedEntries[0]) && (
                <button
                  type="button"
                  onClick={() => {
                    const candidate =
                      visibleFollowedEntries[0] ||
                      visibleNewlyReleasedEntries[0] ||
                      suggestedEntries[0];
                    if (candidate) {
                      onEarlyWhaleDetected([candidate], { isTest: true });
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors shrink-0"
                >
                  <Bell className="h-3.5 w-3.5 text-cyan-300 shrink-0" />
                  <span>Test Push</span>
                </button>
              )}

            {onDismissCoin && onRestoreCoin && onClearDismissedCoins && (
              <button
                type="button"
                onClick={() => setShowDismissedManager((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  showDismissedManager || dismissedCoins.length > 0
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                    : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:text-white'
                }`}
              >
                <EyeOff className="h-3.5 w-3.5 shrink-0" />
                <span>Hidden ({dismissedCoins.length})</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="p-3.5 sm:p-5 space-y-4 sm:space-y-5">
        {dailyGuard.tripped && (
          <div
            role="status"
            className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs ${
              dailyGuard.profitTargetReached
                ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-100'
                : 'border-rose-500/45 bg-rose-500/12 text-rose-100'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {dailyGuard.profitTargetReached ? (
                <ShieldCheck className="h-4 w-4 text-emerald-300 shrink-0" />
              ) : (
                <ShieldAlert className="h-4 w-4 text-rose-300 shrink-0" />
              )}
              <span className="font-medium leading-snug">
                {dailyGuard.profitTargetReached
                  ? 'Daily 50% Profit Lockout Active'
                  : 'Single SL / Risk Lockout Active'}{' '}
                — {dailyGuard.reason}. Live signal recording paused; Whale, Snipe &amp; strict recommendations continue in Audit / Backtest mode.
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
              <button
                type="button"
                onClick={() =>
                  setCbConfig(
                    saveCircuitBreakerConfig({
                      ...cbConfig,
                      manualResumeDayKey: dailyGuard.dayKey,
                    })
                  )
                }
                className="rounded border border-amber-400/50 bg-amber-500/20 px-2 py-1 text-amber-100 hover:bg-amber-500/30"
              >
                Resume Today
              </button>
              <button
                type="button"
                onClick={() => setCbConfig(resetCircuitBreakerToStrictDefaults())}
                className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 text-emerald-100 hover:bg-emerald-500/25"
              >
                Strict Defaults
              </button>
            </div>
          </div>
        )}
        {showDismissedManager && onDismissCoin && onRestoreCoin && onClearDismissedCoins && (
          <DismissedCoinsManager
            dismissedCoins={dismissedCoins}
            onDismissCoin={onDismissCoin}
            onRestoreCoin={onRestoreCoin}
            onClearDismissedCoins={onClearDismissedCoins}
            onClose={() => setShowDismissedManager(false)}
            knownCoins={[
              ...(data?.followedEntries ?? []),
              ...(data?.newlyReleasedEntries ?? []),
              ...(data?.suggestedEntries ?? []),
            ].map((c) => ({ mint: c.mint, symbol: c.symbol, name: c.name }))}
          />
        )}
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200"
          >
            {error}
          </div>
        )}

        {loading && !data ? (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {Array.from({ length: 2 }).map((_, i) => (
              <div
                key={i}
                className="h-44 rounded-xl border border-slate-800 bg-[#090D16] animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="space-y-5">
            {visibleFollowedEntries.length > 0 ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                  {(showAllFollowedCards
                    ? visibleFollowedEntries
                    : visibleFollowedEntries.slice(0, 4)
                  ).map((coin) => renderEntryCard(coin, false))}
                </div>
                {visibleFollowedEntries.length > 4 && (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => setShowAllFollowedCards((prev) => !prev)}
                      className="rounded-lg border border-slate-700 bg-slate-800/70 px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                    >
                      {showAllFollowedCards
                        ? 'Show 4 Coins'
                        : `Show All (${visibleFollowedEntries.length} Coins)`}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-800 bg-[#090D16] px-5 py-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-200">
                      {followedWhales.length === 0
                        ? 'You are not following any whale wallets yet'
                        : 'No new tokens (< $50K liquidity, Low Risk Level) from your followed whales right now'}
                    </p>
                    <p className="text-xs text-slate-400 leading-relaxed max-w-2xl">
                      {followedWhales.length === 0
                        ? 'Follow any whale below or from Whale Radar so every early < $50K liquidity token bought by that whale appears here automatically.'
                        : 'The system continuously monitors transactions and holdings of your followed wallets. You can also inspect newly released strict-selection tokens (+25%–50% upside) below.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenWhaleRadar}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:text-white whitespace-nowrap shrink-0"
                  >
                    Manage Followed Whales
                  </button>
                </div>

                {additionalSuggestedEntries.length > 0 && (
                  <div className="space-y-3">
                    <p className="text-xs font-semibold text-slate-300">
                      Live New Token Discoveries &lt; $50K (Low Risk) by On-Chain Whales · Click Follow to Monitor:
                    </p>
                    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                      {additionalSuggestedEntries.slice(0, 4).map((coin) => renderEntryCard(coin, true))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Dedicated Newly Released Coins Section (Strict Selection + 25%–50% Upside) */}
            <div className="space-y-3 border-t border-slate-800/80 pt-4">
              <div className="flex flex-col gap-1.5 lg:flex-row lg:items-center lg:justify-between">
                <div className="w-full min-w-0 lg:flex-1">
                  <h3 className="font-display text-sm font-semibold leading-snug text-slate-100 text-balance">
                    Newly Released Tokens · +25%–50% Upside Potential (Strict Selection)
                  </h3>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    Real-time per-minute on-chain scan prioritizing high whale accumulation &amp; deep liquidity across newest launches (&lt;60m &rarr; &le;6h &rarr; &le;24h &rarr; &le;72h). Requires Liq &ge;$10K, LP/MCap &le;1.5x, Cap &le;$2.5M, 1h Vol &ge;$5K, rising 5m momentum (+0.8%..+32%, Buy &ge;52%), Jupiter routable (&le;3% impact), Whale Accum &ge;$1.5K (WR &ge;70%), Anti-Rug &ge;72, PF &ge;1.5x, &amp; EV &ge;+10% (+25%–50% target)
                  </p>
                </div>
                <span className="font-mono text-xs text-emerald-300 tabular-nums lg:shrink-0 whitespace-nowrap">
                  {visibleNewlyReleasedEntries.length} passed strict filter
                </span>
              </div>

              {dailyGuard.tripped && (
                <div
                  className={`rounded-xl border px-4 py-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between ${
                    dailyGuard.profitTargetReached
                      ? 'border-emerald-500/45 bg-emerald-500/10 text-emerald-100'
                      : 'border-rose-500/45 bg-rose-500/10 text-rose-100'
                  }`}
                >
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold">
                      {dailyGuard.profitTargetReached
                        ? 'Daily 50% Target Locked — Showing Coins in Audit / Backtest Mode'
                        : 'Single SL / Risk Guard Active — Showing Coins in Audit / Backtest Mode'}
                    </p>
                    <p className="text-[11px] opacity-85 leading-relaxed">
                      {dailyGuard.reason}. All strict filters, Whale alerts, and Snipe tools remain active below for AI evaluation &amp; backtesting. Live signal recording stays paused.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setCbConfig(
                          saveCircuitBreakerConfig({
                            ...cbConfig,
                            manualResumeDayKey: dailyGuard.dayKey,
                          })
                        )
                      }
                      className="rounded-lg border border-amber-400/50 bg-amber-500/20 px-3 py-1.5 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/30"
                    >
                      Resume Today
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCbConfig(
                          saveCircuitBreakerConfig({
                            ...cbConfig,
                            enabled: false,
                            manualResumeDayKey: null,
                          })
                        )
                      }
                      className="rounded-lg border border-slate-700 bg-[#090D16] px-3 py-1.5 text-[11px] font-medium text-slate-200 hover:border-slate-500"
                    >
                      Set Manual
                    </button>
                    <button
                      type="button"
                      onClick={() => setCbConfig(resetCircuitBreakerToStrictDefaults())}
                      className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20"
                    >
                      Strict Defaults
                    </button>
                  </div>
                </div>
              )}

              {visibleNewlyReleasedEntries.length > 0 ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3.5 sm:gap-4 xl:grid-cols-2">
                    {visibleNewlyReleasedEntries.slice(0, 6).map((coin) => renderEntryCard(coin, true))}
                  </div>
                  <ScanDiagnosticsBar diagnostics={data?.scanDiagnostics} compact />
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-lg border border-slate-800 bg-[#090D16] px-4 py-3 text-xs leading-relaxed text-slate-400">
                    No on-chain or multi-wallet tokens currently meet all strict filters (Liq &ge;$10K, LP/MCap &le;1.5x, 1h Vol &ge;$5K, rising 5m momentum, Jupiter routable &le;3% impact, Whale Accum &ge;$1.5K, WR &ge;70%, PF &ge;1.5x, EV &ge;+10%, not SL-banned, and not momentum-exhausted). High-potential newly released tokens (&le;72h) are prioritized first whenever qualified. Real-time scan runs every {effectiveRefreshIntervalSec} seconds.
                  </div>
                  <ScanDiagnosticsBar diagnostics={data?.scanDiagnostics} />
                </div>
              )}

              <SignalPerformancePanel
                mode="std"
                refreshNonce={signalNonce}
                title="Newly Released Signal ROI & History"
                onInspectSymbol={(symbolOrMint) => {
                  const key = symbolOrMint.toLowerCase();
                  const liveMatch = [
                    ...(data?.newlyReleasedEntries ?? []),
                    ...(data?.followedEntries ?? []),
                    ...(data?.suggestedEntries ?? []),
                  ].find(
                    (c) =>
                      c.mint.toLowerCase() === key || c.symbol.toLowerCase() === key
                  );
                  if (liveMatch) {
                    onOpenChart({
                      mint: liveMatch.mint,
                      pairAddress: liveMatch.pairAddress,
                      symbol: liveMatch.symbol,
                      name: liveMatch.name,
                      priceUsd: liveMatch.priceUsd,
                      url: liveMatch.url,
                      chainId: liveMatch.chainId,
                    });
                    return;
                  }
                  const sigMatch = loadSignalHistory().find(
                    (s) =>
                      s.mint.toLowerCase() === key || s.symbol.toLowerCase() === key
                  );
                  if (sigMatch) {
                    onOpenChart({
                      mint: sigMatch.mint,
                      pairAddress: sigMatch.pairAddress || sigMatch.mint,
                      symbol: sigMatch.symbol,
                      name: sigMatch.name || sigMatch.symbol,
                      priceUsd: sigMatch.currentPriceUsd || sigMatch.entryPriceUsd,
                      url: buildChainDexTradeUrl({
                        action: 'buy',
                        mint: sigMatch.mint,
                        pairAddress: sigMatch.pairAddress,
                        chainId: sigMatch.chainId,
                      }),
                      chainId: sigMatch.chainId,
                    });
                  }
                }}
              />

              <SlBanTrackerPanel
                refreshNonce={signalNonce}
                onInspectSymbol={(symbolOrMint) => {
                  const key = symbolOrMint.toLowerCase();
                  const sigMatch = loadSignalHistory().find(
                    (s) =>
                      s.mint.toLowerCase() === key || s.symbol.toLowerCase() === key
                  );
                  if (sigMatch) {
                    onOpenChart({
                      mint: sigMatch.mint,
                      pairAddress: sigMatch.pairAddress || sigMatch.mint,
                      symbol: sigMatch.symbol,
                      name: sigMatch.name || sigMatch.symbol,
                      priceUsd: sigMatch.currentPriceUsd || sigMatch.entryPriceUsd,
                      url: buildChainDexTradeUrl({
                        action: 'buy',
                        mint: sigMatch.mint,
                        pairAddress: sigMatch.pairAddress,
                        chainId: sigMatch.chainId,
                      }),
                      chainId: sigMatch.chainId,
                    });
                    return;
                  }
                  const banMatch = getActiveSlCooldownEntries().find(
                    (b) =>
                      b.mint.toLowerCase() === key || b.symbol.toLowerCase() === key
                  );
                  const resolvedChain = banMatch?.chainId || 'solana';
                  onOpenChart({
                    mint: banMatch?.mint || symbolOrMint,
                    pairAddress: banMatch?.pairAddress || banMatch?.mint || symbolOrMint,
                    symbol: banMatch?.symbol || symbolOrMint.slice(0, 8),
                    name: banMatch?.symbol || symbolOrMint,
                    priceUsd: 0,
                    url: buildChainDexTradeUrl({
                      action: 'buy',
                      mint: banMatch?.mint || symbolOrMint,
                      pairAddress: banMatch?.pairAddress,
                      chainId: resolvedChain,
                    }),
                    chainId: resolvedChain,
                  });
                }}
              />
            </div>
          </div>
        )}

        {data?.updatedAt && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>
              Safety Criteria: Verified Authority/Pool · No Dev Dump · Bounded Top-10 Holders
            </span>
            <span className="font-mono tabular-nums">
              Updated: {new Date(data.updatedAt).toLocaleTimeString('en-US')}
            </span>
          </div>
        )}
      </div>

      <ContractSafetyScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onOpenChart={onOpenChart}
      />

      <TokenBreakdownModal
        coin={breakdownCoin}
        priorStats={
          breakdownCoin
            ? priorTradeStatsMap.get(
                `${(breakdownCoin.chainId || 'solana').toLowerCase()}:${breakdownCoin.mint.toLowerCase()}`
              ) ?? null
            : null
        }
        isStrictlyQualified={breakdownCoin ? passesStrictFilter(breakdownCoin) : false}
        onClose={() => setBreakdownCoin(null)}
        onOpenChart={(c) =>
          onOpenChart({
            mint: c.mint,
            pairAddress: c.pairAddress,
            symbol: c.symbol,
            name: c.name,
            priceUsd: c.priceUsd,
            url: c.url,
            chainId: c.chainId,
          })
        }
      />
    </section>
  );
});
