import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart2,
  ExternalLink,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import type { EarlyWhaleEntryCoin, EarlyWhaleEntryResponse } from '../types/solana';
import {
  buildChainDexTradeUrl,
  buildPumpFunTradeUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainDexLabel,
  getPumpFunChainMeta,
  getSessionAuthHeaders,
  isPumpFunToken,
} from '../utils/solanaWallet';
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
import { isTokenStrictlySlBanned } from '../utils/systemBrain';
import {
  CIRCUIT_BREAKER_EVENT,
  evaluateDailyCircuitBreaker,
  loadCircuitBreakerConfig,
  resetCircuitBreakerToStrictDefaults,
  saveCircuitBreakerConfig,
  type CircuitBreakerConfig,
} from '../utils/circuitBreaker';
import { assessChartContinuation } from '../utils/counterBrain';
import { ContractSafetyScannerModal } from './ContractSafetyScannerModal';
import { QuickPositionSizer } from './QuickPositionSizer';
import { ScanDiagnosticsBar } from './ScanDiagnosticsBar';
import { SignalPerformancePanel } from './SignalPerformancePanel';

interface SwingUltraStrictPanelProps {
  refreshRateSec?: number;
  isAutoRefreshPaused?: boolean;
  onInspectFibSymbol: (symbolOrMint: string) => void;
}

const UltraStrictTokenLogo: React.FC<{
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

export const SwingUltraStrictPanel: React.FC<SwingUltraStrictPanelProps> = React.memo(
  ({ refreshRateSec = 5, isAutoRefreshPaused = false, onInspectFibSymbol }) => {
    const intervalSec = Math.max(5, Math.min(20, Math.round(refreshRateSec)));
    const [data, setData] = useState<EarlyWhaleEntryResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [countdownSec, setCountdownSec] = useState(intervalSec);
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

    const inFlightRef = useRef(false);
    const pendingRef = useRef(false);
    const remainingRef = useRef(intervalSec);

    const fetchUltraStrict = useCallback(async (forceRefresh = true, silent = false) => {
      if (inFlightRef.current) {
        if (forceRefresh) pendingRef.current = true;
        return;
      }
      inFlightRef.current = true;
      if (!silent) {
        setLoading(true);
        setError(null);
      } else {
        setRefreshing(true);
      }
      try {
        const params = new URLSearchParams({ chain: 'all', mode: 'ultra_strict' });
        if (forceRefresh) params.set('refresh', '1');
        const res = await fetch(`/api/whales/followed-early-entries?${params.toString()}`, {
          headers: getSessionAuthHeaders(),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Failed to run Ultra-Strict real-time scan.');
        }
        const json = (await res.json()) as EarlyWhaleEntryResponse;
        setData(json);
        const openCheckChanged = updateOpenSignalsFromLiveCoins(
          json.newlyReleasedEntries ?? [],
          'ultra_strict'
        );
        const liveProfile = buildAdaptiveProfile('ultra_strict');
        const liveGuard = evaluateDailyCircuitBreaker(loadSignalHistory(), Date.now(), loadCircuitBreakerConfig());
        const toRecord = liveGuard.tripped
          ? []
          : (json.newlyReleasedEntries ?? []).filter(
              (c) =>
                c.strictFilterPassed !== false &&
                c.riskLevel === 'Low' &&
                c.liquidityUsd >= 20_000 &&
                (c.accumulatedByWhale?.totalAccumulatedUsd ??
                  c.accumulatedByWhale?.accumulatedUsd ??
                  0) >= 2_000 &&
                !isTokenStrictlySlBanned({
                  mint: c.mint,
                  pairAddress: c.pairAddress,
                  symbol: c.symbol,
                  chainId: c.chainId,
                  marketCap: c.marketCap,
                }) &&
                evaluateCoinWithAdaptiveLearning(c, liveProfile).allowed
            );
        const rec = recordQualifiedSignals(toRecord, 'ultra_strict');
        if (rec.changed || openCheckChanged) {
          setSignalNonce((n) => n + 1);
          setAdaptiveNonce((n) => n + 1);
        }
        setError(null);
        remainingRef.current = intervalSec;
        setCountdownSec(intervalSec);
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : 'Failed to load Ultra-Strict scan.');
        }
      } finally {
        inFlightRef.current = false;
        setLoading(false);
        setRefreshing(false);
        if (pendingRef.current) {
          pendingRef.current = false;
          window.setTimeout(() => {
            void fetchUltraStrict(true, true);
          }, 150);
        }
      }
    }, [intervalSec]);

    useEffect(() => {
      void fetchUltraStrict(true, false);
    }, [fetchUltraStrict]);

    useEffect(() => {
      if (isAutoRefreshPaused) return;
      remainingRef.current = intervalSec;
      setCountdownSec(intervalSec);
      const id = window.setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        if (remainingRef.current <= 1) {
          remainingRef.current = intervalSec;
          setCountdownSec(intervalSec);
          void fetchUltraStrict(true, true);
        } else {
          remainingRef.current -= 1;
          setCountdownSec(remainingRef.current);
        }
      }, 1000);
      return () => window.clearInterval(id);
    }, [fetchUltraStrict, intervalSec, isAutoRefreshPaused]);

    const adaptiveProfile = useMemo(
      () => buildAdaptiveProfile('ultra_strict'),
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

    const entries = useMemo(() => {
      // Keep strictly filtered recommendations visible continuously for AI audit & backtesting
      // even when the daily stop-trade lockout is active.
      const list = data?.newlyReleasedEntries ?? [];
      const surviving: Array<{ coin: EarlyWhaleEntryCoin; scoreDelta: number }> = [];
      for (const coin of list) {
        const accumUsd =
          coin.accumulatedByWhale?.totalAccumulatedUsd ??
          coin.accumulatedByWhale?.accumulatedUsd ??
          0;
        const wr = coin.accumulatedByWhale?.winRatePct ?? 0;
        if (
          coin.strictFilterPassed === false ||
          coin.riskLevel !== 'Low' ||
          !coin.mintAuthorityRenounced ||
          !coin.freezeAuthorityDisabled ||
          coin.devDumpDetected ||
          coin.evmIsHoneypot ||
          coin.solHasDangerRisk ||
          coin.liquidityUsd < 20_000 ||
          coin.rugSafetyScore < 80 ||
          (coin.whaleTrustScore ?? 0) < 76 ||
          wr < 72 ||
          accumUsd < 2_000 ||
          (coin.marketCap > 0 && coin.liquidityUsd > coin.marketCap * 1.4) ||
          (coin.expectancy &&
            (coin.expectancy.expectedPct < 12 || coin.expectancy.profitFactor < 1.8))
        ) {
          continue;
        }
        if (
          isTokenStrictlySlBanned({
            mint: coin.mint,
            pairAddress: coin.pairAddress,
            symbol: coin.symbol,
            chainId: coin.chainId,
            marketCap: coin.marketCap,
          })
        ) {
          continue;
        }
        const key = `${(coin.chainId || 'solana').toLowerCase()}:${coin.mint.toLowerCase()}`;
        const priorTrades = priorTradeStatsMap.get(key)?.count ?? 0;
        if (priorTrades >= 2) {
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
          if (!contCheck.allowReentryAfterTwoTrades) continue;
        }
        const evalRes = evaluateCoinWithAdaptiveLearning(coin, adaptiveProfile);
        if (evalRes.allowed) {
          surviving.push({ coin, scoreDelta: evalRes.scoreDelta });
        }
      }
      const deltaMap = new Map(surviving.map((s) => [s.coin.mint, s.scoreDelta]));
      const nowMs = Date.now();
      const getTier = (item: EarlyWhaleEntryCoin) => {
        const ageH =
          item.pairAgeHours ??
          (item.pairCreatedAt ? (nowMs - item.pairCreatedAt) / 3_600_000 : null);
        if (ageH !== null && ageH <= 1) return 4;
        if (ageH !== null && ageH <= 6) return 3;
        if (ageH !== null && ageH <= 24) return 2;
        if (ageH !== null && ageH <= 72) return 1;
        return 0;
      };
      const getPotentialScore = (item: EarlyWhaleEntryCoin) => {
        const accumUsd =
          item.accumulatedByWhale?.totalAccumulatedUsd ??
          item.accumulatedByWhale?.accumulatedUsd ??
          0;
        const accumBoost = Math.min(18, Math.log10(Math.max(100, accumUsd) / 100) * 7.5);
        const liqBoost = Math.min(12, Math.log10(Math.max(1_000, item.liquidityUsd) / 1_000) * 6);
        const pfBoost = Math.min(10, Math.max(0, (item.expectancy?.profitFactor ?? 0) * 3.5));
        return (
          (deltaMap.get(item.mint) ?? 0) * 1.5 +
          getTier(item) * 4 +
          accumBoost +
          liqBoost +
          pfBoost
        );
      };
      return surviving
        .map((s) => s.coin)
        .sort(
          (a, b) =>
            getPotentialScore(b) - getPotentialScore(a) ||
            getTier(b) - getTier(a) ||
            (b.pairCreatedAt ?? 0) - (a.pairCreatedAt ?? 0)
        );
    }, [data?.newlyReleasedEntries, priorTradeStatsMap, adaptiveProfile]);

    return (
      <section className="rounded-xl border border-slate-800 bg-[#0F1623] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 border-b border-slate-800/80 pb-3.5 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-100">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
              <span className="text-balance">Ultra-Strict Real-Time Scan (Swing Fib Safety Gate)</span>
              <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300 whitespace-nowrap">
                {entries.length} Safe Match
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-400 max-w-4xl">
              Ultra-strict real-time scan (newest launches 15m–60m &rarr; &le;6h &rarr; &le;24h &rarr; &le;72h prioritized first). Requires Liq &ge;$20K, MCap $25K–$2.5M, LP/MCap &le;1.4x, 1h Vol &ge;$10K (&ge;30B/&ge;5S anti-honeypot), 5m +1%..+24% (Buy 54%–86%), Jupiter &le;2% impact, Anti-Rug &ge;80, Top-10 &le;38% verified, WR &ge;72%, Accum &ge;$2K, PF &ge;1.8x, EV &ge;+12%, &amp; Trust &ge;76.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 font-mono text-xs text-emerald-300 whitespace-nowrap tabular-nums">
              <RefreshCw className={`h-3 w-3 ${refreshing || loading ? 'animate-spin' : ''}`} />
              <span>
                {isAutoRefreshPaused
                  ? 'PAUSED'
                  : refreshing || loading
                  ? 'LIVE...'
                  : `Auto: ${countdownSec}s`}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-cyan-500/45 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20"
            >
              <Search className="h-3.5 w-3.5" />
              <span>Scan CA</span>
            </button>
            <button
              type="button"
              onClick={() => void fetchUltraStrict(true, false)}
              disabled={loading}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Scan Now</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
            {error}
          </div>
        )}

        {dailyGuard.tripped && (
          <div
            className={`rounded-xl border px-4 py-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between ${
              dailyGuard.profitTargetReached
                ? 'border-emerald-500/45 bg-emerald-500/10 text-emerald-100'
                : 'border-rose-500/45 bg-rose-500/10 text-rose-100'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {dailyGuard.profitTargetReached ? (
                <ShieldCheck className="h-4 w-4 text-emerald-300 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="h-4 w-4 text-rose-300 shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5">
                <p className="text-xs font-semibold">
                  {dailyGuard.profitTargetReached
                    ? 'Daily 50% Profit Lockout — Showing Ultra-Strict in Audit / Backtest Mode'
                    : 'Stop-Loss / Risk Trigger — Showing Ultra-Strict in Audit / Backtest Mode'}
                </p>
                <p className="text-[11px] opacity-85 leading-relaxed">
                  {dailyGuard.reason}. All strict filters, Whale &amp; Snipe features stay active below for AI evaluation &amp; backtesting. Live signal recording stays paused.
                </p>
              </div>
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

        {loading && !data ? (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {[1, 2].map((n) => (
              <div
                key={n}
                className="h-36 animate-pulse rounded-xl border border-slate-800 bg-[#090D16]"
              />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <div className="space-y-3">
            <div className="rounded-lg border border-slate-800 bg-[#090D16] px-4 py-4 text-xs leading-relaxed text-slate-400">
              No tokens currently pass all Swing Fib ultra-strict safety &amp; momentum checks (Anti-Rug &ge;80, Top-10 &le;38% verified, Liq &ge;$20K, MCap $25K–$2.5M, LP/MCap &le;1.4x, anti-honeypot sell check, Jupiter &le;2% impact, WR &ge;72%, Accum &ge;$2K, PF &ge;1.8x, EV &ge;+12%, Trust &ge;76, not SL-banned, and not momentum-exhausted). Scanning every {intervalSec}s so only genuinely safe setups appear.
            </div>
            <ScanDiagnosticsBar diagnostics={data?.scanDiagnostics} />
          </div>
        ) : (
          <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3.5 sm:gap-4 xl:grid-cols-2">
            {entries.slice(0, 6).map((coin) => {
              const chainMeta = getPumpFunChainMeta(coin.chainId, coin.mint);
              const dexLabel = getChainDexLabel(coin.chainId, coin.mint);
              const isPumpCoin = isPumpFunToken({
                mint: coin.mint,
                dexId: coin.dexId,
                url: coin.url,
                chainId: coin.chainId,
              });
              const ageH =
                coin.pairAgeHours ??
                (coin.pairCreatedAt ? (Date.now() - coin.pairCreatedAt) / 3_600_000 : null);
              const tierLabel =
                ageH !== null && ageH <= 1
                  ? '15m–60m Launch'
                  : ageH !== null && ageH <= 6
                  ? 'Early Launch ≤6h'
                  : ageH !== null && ageH <= 24
                  ? 'Fresh Launch ≤24h'
                  : ageH !== null && ageH <= 72
                  ? 'Newly Listed ≤72h'
                  : 'Ultra-Strict Verified';

              return (
                <article
                  key={`${coin.chainId}-${coin.mint}`}
                  className="rounded-xl border border-slate-800 bg-[#090D16] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <UltraStrictTokenLogo
                        logoUri={coin.logoUri}
                        symbol={coin.symbol}
                        mint={coin.mint}
                        chainId={coin.chainId}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="font-display text-sm font-bold text-slate-50 truncate">
                            {coin.symbol}
                          </h3>
                          <span
                            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${chainMeta.badgeClass}`}
                          >
                            {chainMeta.shortLabel}
                          </span>
                          <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                            {tierLabel}
                          </span>
                          {dailyGuard.tripped && (
                            <span
                              title="Daily stop-trade lockout is active. Shown continuously for AI audit & backtesting."
                              className="rounded border border-cyan-500/45 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-200 whitespace-nowrap"
                            >
                              Audit / Backtest
                            </span>
                          )}
                          {coin.evmSecurityVerified && (
                            <span
                              className="rounded border border-cyan-500/40 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-200 whitespace-nowrap"
                              title="Verified live EVM honeypot, tax & holder check"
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
                          {(() => {
                            const whale = coin.accumulatedByWhale;
                            const isFollowedWhale = Boolean(whale?.isFollowed);
                            const buyMatch = whale?.actionLabel?.match(/(\d+)\s*x/i);
                            const buyCount = buyMatch ? Number(buyMatch[1]) : 0;
                            if (!isFollowedWhale && buyCount < 2) return null;
                            const label =
                              isFollowedWhale && buyCount >= 2
                                ? `Followed · ${buyCount}x Buys`
                                : isFollowedWhale
                                ? 'Followed Whale'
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
                          {(() => {
                            const key = `${(coin.chainId || 'solana').toLowerCase()}:${coin.mint.toLowerCase()}`;
                            const stats = priorTradeStatsMap.get(key);
                            if (!stats || stats.count === 0) return null;
                            const isWarnHigh = stats.count >= 2;
                            return (
                              <span
                                title="This coin was previously traded in your signal history"
                                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold whitespace-nowrap ${
                                  isWarnHigh
                                    ? 'border-rose-500/45 bg-rose-500/15 text-rose-200'
                                    : 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                                }`}
                              >
                                <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                                <span>
                                  Traded {stats.count}x · {stats.wins}W/{stats.losses}L
                                </span>
                              </span>
                            );
                          })()}
                        </div>
                        <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                          Age {coin.pairAgeLabel} · Liq{' '}
                          <strong className="text-cyan-300">{formatCompactUsd(coin.liquidityUsd)}</strong> · Cap{' '}
                          {formatCompactUsd(coin.marketCap)}
                        </p>
                      </div>
                    </div>

                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className="text-xs font-semibold text-emerald-300">
                        Safety {coin.rugSafetyScore}/100
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Trust {coin.whaleTrustScore ?? 0}/100
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-lg border border-slate-800/80 bg-[#0F1623] p-2.5 font-mono text-[11px] tabular-nums">
                    <div>
                      <span className="text-slate-500 block">Price</span>
                      <span className="text-slate-100">{formatPrice(coin.priceUsd)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">5m Move</span>
                      <span className="text-emerald-300">{formatSignedPct(coin.priceChange5m)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">EV / PF</span>
                      <span className="text-cyan-300">
                        {formatSignedPct(coin.expectancy?.expectedPct ?? 0)} /{' '}
                        {(coin.expectancy?.profitFactor ?? 0).toFixed(2)}x
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Top-10 / Buy5m</span>
                      <span className="text-slate-200">
                        {coin.top10HoldersPct !== null && coin.top10HoldersPct !== undefined
                          ? `${coin.top10HoldersPct}%`
                          : 'N/A'}{' '}
                        · {(coin.buyRatio5m ?? 0).toFixed(0)}%
                      </span>
                    </div>
                  </div>

                  <QuickPositionSizer
                    entryPriceUsd={coin.priceUsd}
                    stopLossPriceUsd={coin.stopLossPriceUsd ?? coin.priceUsd * 0.88}
                    tp1PriceUsd={coin.target25PriceUsd ?? coin.priceUsd * 1.25}
                    tp2PriceUsd={coin.target50PriceUsd ?? coin.priceUsd * 1.5}
                    liquidityUsd={coin.liquidityUsd}
                  />

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onInspectFibSymbol(coin.mint || coin.symbol)}
                      className="inline-flex min-h-[38px] flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-lg border border-cyan-500/45 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 max-w-full min-w-0"
                    >
                      <BarChart2 className="h-3.5 w-3.5 shrink-0" />
                      <span>Open Fib Chart</span>
                    </button>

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
                      className="inline-flex min-h-[38px] flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25 max-w-full min-w-0"
                    >
                      <span className="truncate">{dexLabel}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>

                    {isPumpCoin && (
                      <a
                        href={buildPumpFunTradeUrl(coin.mint, coin.chainId)}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-mobile-direct-app="1"
                        className="inline-flex min-h-[38px] flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 max-w-full min-w-0"
                      >
                        <span>Pump.fun</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          <ScanDiagnosticsBar diagnostics={data?.scanDiagnostics} compact />
          </div>
        )}

        <SignalPerformancePanel
          mode="ultra_strict"
          refreshNonce={signalNonce}
          title="Swing Fib Signal ROI & History"
          onInspectSymbol={onInspectFibSymbol}
        />

        {data?.updatedAt && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 font-mono tabular-nums">
            <span>Verified anti-honeypot &amp; multi-chain ultra-strict safety gate</span>
            <span>Updated: {new Date(data.updatedAt).toLocaleTimeString('en-US')}</span>
          </div>
        )}

        <ContractSafetyScannerModal
          isOpen={scannerOpen}
          onClose={() => setScannerOpen(false)}
          onOpenChart={(t) => onInspectFibSymbol(t.mint || t.symbol)}
        />
      </section>
    );
  }
);
