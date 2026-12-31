import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart2,
  Calculator,
  Check,
  CheckCircle2,
  Copy,
  Crosshair,
  ExternalLink,
  EyeOff,
  Flame,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
} from 'lucide-react';
import type {
  DismissedEntryCoin,
  MintSecurityAudit,
  PumpFunChainId,
  SnipeAnalysisResult,
  SnipeCandidate,
} from '../types/solana';
import {
  PUMPFUN_CHAIN_LIST,
  buildChainDexTradeUrl,
  buildPumpFunTradeUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainDexLabel,
  getPumpFunChainMeta,
  shortenAddress,
} from '../utils/solanaWallet';
import {
  evaluateCoinExpectancyProfile,
  validateStrategyNotificationExpectancy,
} from '../utils/expectancy';
import { ADAPTIVE_UPDATE_EVENT } from '../utils/adaptiveLearning';
import { evaluateCandidateWithSystemBrain } from '../utils/systemBrain';
import { PriceSparkline } from './PriceSparkline';
import { DismissedCoinsManager } from './DismissedCoinsManager';

interface MomentumSniperViewProps {
  walletSolBalance: number;
  solPriceUsd: number;
  onSyncToWatchlist: (mint: string) => void;
  onOpenChart: (candidate: SnipeCandidate) => void;
  watchlistMints: string[];
  selectedChain?: PumpFunChainId;
  onSelectChain?: (chain: PumpFunChainId) => void;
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

type SnipeFilterTab = 'all' | 'early' | 'high_score' | 'spike';

export const MomentumSniperView: React.FC<MomentumSniperViewProps> = ({
  walletSolBalance,
  solPriceUsd,
  onSyncToWatchlist,
  onOpenChart,
  watchlistMints,
  selectedChain,
  onSelectChain,
  dismissedCoins = [],
  onDismissCoin,
  onRestoreCoin,
  onClearDismissedCoins,
  refreshRateSec = 5,
  isAutoRefreshPaused = false,
}) => {
  const [candidates, setCandidates] = useState<SnipeCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const [localChain, setLocalChain] = useState<PumpFunChainId>('all');
  const activeChain: PumpFunChainId = selectedChain ?? localChain;
  const handleSelectChain = (chain: PumpFunChainId) => {
    setLocalChain(chain);
    onSelectChain?.(chain);
  };
  const activeChainMeta = getPumpFunChainMeta(activeChain);

  const [filterTab, setFilterTab] = useState<SnipeFilterTab>('all');
  const [showDismissedManager, setShowDismissedManager] = useState(false);
  const [maxMcap, setMaxMcap] = useState<number>(25_000_000);
  const [minLiquidity, setMinLiquidity] = useState<number>(15_000);
  const [selectedMint, setSelectedMint] = useState<string | null>(null);

  const [audit, setAudit] = useState<MintSecurityAudit | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const [snipeAnalysis, setSnipeAnalysis] = useState<SnipeAnalysisResult | null>(null);
  const [analyzingSnipe, setAnalyzingSnipe] = useState(false);
  const [snipeAnalysisError, setSnipeAnalysisError] = useState<string | null>(null);

  const [solAmountInput, setSolAmountInput] = useState<string>('1');
  const [sniperTargetPct, setSniperTargetPct] = useState<number>(37.5);
  const [sniperSlPct, setSniperSlPct] = useState<number>(10);
  const [copiedMint, setCopiedMint] = useState(false);

  const inFlightRef = useRef(false);

  const hasDataRef = useRef(false);
  useEffect(() => {
    hasDataRef.current = candidates.length > 0;
  }, [candidates.length]);

  const fetchCandidates = async (showSpinner = false, forceRefresh = false) => {
    if (inFlightRef.current && !showSpinner && !forceRefresh) return;
    inFlightRef.current = true;
    const shouldShowSpinner = showSpinner && !hasDataRef.current;
    if (shouldShowSpinner) setLoading(true);
    try {
      const res = await fetch(
        `/api/solana/snipe?minLiquidity=${minLiquidity}&maxMcap=${maxMcap}&chain=${encodeURIComponent(
          activeChain
        )}${forceRefresh ? '&refresh=1' : ''}`
      );
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Failed to scan multi-chain snipe opportunities.');
      }
      const data = (await res.json()) as {
        candidates: SnipeCandidate[];
        updatedAt: string;
      };
      const nextList = data.candidates ?? [];
      if (nextList.length > 0 || !hasDataRef.current || forceRefresh) {
        setCandidates(nextList);
        setSelectedMint((prev) => {
          if (prev && nextList.some((c) => c.mint === prev)) return prev;
          return nextList[0]?.mint ?? null;
        });
      }
      setUpdatedAt(data.updatedAt);
      setError(null);
    } catch (err) {
      if (shouldShowSpinner) {
        setError(err instanceof Error ? err.message : 'Failed to load snipe scanner.');
      }
    } finally {
      inFlightRef.current = false;
      if (shouldShowSpinner) setLoading(false);
    }
  };

  useEffect(() => {
    void fetchCandidates(!hasDataRef.current, false);
    if (isAutoRefreshPaused) return;
    const intervalMs = Math.max(3, refreshRateSec) * 1000;
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchCandidates(false, false);
    }, intervalMs);
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void fetchCandidates(false, false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minLiquidity, maxMcap, activeChain, refreshRateSec, isAutoRefreshPaused]);

  const [brainTick, setBrainTick] = useState(0);
  useEffect(() => {
    const onBrainUpdate = () => setBrainTick((n) => n + 1);
    window.addEventListener(ADAPTIVE_UPDATE_EVENT, onBrainUpdate);
    return () => window.removeEventListener(ADAPTIVE_UPDATE_EVENT, onBrainUpdate);
  }, []);

  const dismissedMintSet = useMemo(
    () => new Set(dismissedCoins.map((c) => c.mint)),
    [dismissedCoins]
  );

  const filteredCandidates = useMemo(() => {
    void brainTick;
    const scored: Array<{ c: SnipeCandidate; delta: number }> = [];
    for (const c of candidates) {
      if (dismissedMintSet.has(c.mint)) continue;
      if (filterTab === 'early' && !(c.snipePhase === 'Early Breakout' || (c.priceChange1h > 0 && c.priceChange1h <= 55 && c.snipeScore >= 60))) continue;
      if (filterTab === 'high_score' && c.snipeScore < 65) continue;
      if (filterTab === 'spike' && c.volumeSpikeRatio < 2.0) continue;
      const ev = evaluateCandidateWithSystemBrain({
        mint: c.mint,
        pairAddress: c.pairAddress,
        symbol: c.symbol,
        chainId: c.chainId,
        liquidityUsd: c.liquidityUsd,
        marketCap: c.marketCap,
        priceChange5m: c.priceChange5m,
        buyRatio5m: c.buyRatio5m,
        safetyScore: typeof c.safetyScore === 'number' ? c.safetyScore : undefined,
        expectedPct: c.expectancy?.expectedPct,
        profitFactor: c.expectancy?.profitFactor,
      });
      if (ev.blocked) continue;
      scored.push({ c, delta: ev.scoreDelta });
    }
    return scored
      .sort((a, b) => b.c.snipeScore + b.delta - (a.c.snipeScore + a.delta))
      .map((s) => s.c);
  }, [candidates, dismissedMintSet, filterTab, brainTick]);

  const activeCandidate = useMemo(() => {
    return filteredCandidates.find((c) => c.mint === selectedMint) ?? filteredCandidates[0] ?? null;
  }, [filteredCandidates, selectedMint]);

  // Run on-chain SPL Mint Security Audit whenever selected token changes
  useEffect(() => {
    if (!activeCandidate?.mint) {
      setAudit(null);
      setAuditError(null);
      return;
    }

    let cancelled = false;
    setAuditing(true);
    setAuditError(null);
    setAudit(null);
    setSnipeAnalysis(null);
    setSnipeAnalysisError(null);

    fetch(`/api/solana/mint-audit/${encodeURIComponent(activeCandidate.mint)}`)
      .then(async (res) => {
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Mint audit failed');
        }
        return (await res.json()) as MintSecurityAudit;
      })
      .then((data) => {
        if (!cancelled) setAudit(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setAuditError(
            err instanceof Error ? err.message : 'Failed to read on-chain mint authority.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setAuditing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeCandidate?.mint]);

  const summaryStats = useMemo(() => {
    const breakoutCount = candidates.filter(
      (c) => c.snipePhase === 'Early Breakout' || c.snipePhase === 'Active Momentum'
    ).length;
    const topBuyRatio =
      candidates.length > 0 ? Math.max(...candidates.map((c) => c.buyRatio5m)) : 0;
    const topSpike =
      candidates.length > 0 ? Math.max(...candidates.map((c) => c.volumeSpikeRatio)) : 0;
    return { breakoutCount, topBuyRatio, topSpike };
  }, [candidates]);

  const handleRunSnipeAi = async () => {
    if (!activeCandidate) return;
    setAnalyzingSnipe(true);
    setSnipeAnalysisError(null);
    try {
      const res = await fetch('/api/snipe/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidate: activeCandidate,
          audit,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to run AI evaluation.');
      }
      const data = (await res.json()) as SnipeAnalysisResult;
      setSnipeAnalysis(data);
    } catch (err) {
      setSnipeAnalysisError(
        err instanceof Error ? err.message : 'Failed to analyze snipe feasibility.'
      );
    } finally {
      setAnalyzingSnipe(false);
    }
  };

  const handleCopyMint = async (mint: string) => {
    try {
      await navigator.clipboard.writeText(mint);
      setCopiedMint(true);
      window.setTimeout(() => setCopiedMint(false), 1600);
    } catch {
      // Ignore clipboard errors
    }
  };

  const activeExpectancy = useMemo(() => {
    if (!activeCandidate) return null;
    return evaluateCoinExpectancyProfile({
      priceUsd: activeCandidate.priceUsd,
      liquidityUsd: activeCandidate.liquidityUsd,
      marketCap: activeCandidate.marketCap,
      buyPressurePct: activeCandidate.buyRatio5m,
      rugSafetyScore: audit
        ? (audit.mintAuthorityRenounced ? 42 : 10) +
          (audit.freezeAuthorityDisabled ? 36 : 5) +
          (activeCandidate.liquidityUsd >= 20_000 ? 15 : 8)
        : 74,
      mintAuthorityRenounced: audit?.mintAuthorityRenounced ?? true,
      freezeAuthorityDisabled: audit?.freezeAuthorityDisabled ?? true,
      devDumpDetected: false,
      top10HoldersPct: null,
      priceChange1h: activeCandidate.priceChange1h,
      priceChange24h: activeCandidate.priceChange24h,
      tp1PctOverride: 25,
      tp2PctOverride: sniperTargetPct,
      slPctOverride: sniperSlPct,
    });
  }, [activeCandidate, audit, sniperTargetPct, sniperSlPct]);

  const activeNotificationGate = useMemo(() => {
    if (!activeExpectancy) return null;
    return validateStrategyNotificationExpectancy({
      winRatePct: activeExpectancy.pw * 100,
      takeProfitPct: sniperTargetPct,
      stopLossPct: sniperSlPct,
      liquidityUsd: activeCandidate?.liquidityUsd ?? 25_000,
      cPctOverride: activeExpectancy.cPct,
      priceUsd: activeCandidate?.priceUsd ?? 1,
    });
  }, [activeExpectancy, activeCandidate, sniperTargetPct, sniperSlPct]);

  const sniperEvStats = useMemo(() => {
    let evPassedCount = 0;
    let sumExpected = 0;
    for (const c of filteredCandidates) {
      const ev =
        c.expectancy ??
        evaluateCoinExpectancyProfile({
          priceUsd: c.priceUsd,
          liquidityUsd: c.liquidityUsd,
          marketCap: c.marketCap,
          buyPressurePct: c.buyRatio5m,
          rugSafetyScore: 72,
          mintAuthorityRenounced: true,
          freezeAuthorityDisabled: true,
          priceChange1h: c.priceChange1h,
          priceChange24h: c.priceChange24h,
          tp1PctOverride: 25,
          tp2PctOverride: sniperTargetPct,
          slPctOverride: sniperSlPct,
        });
      if (ev.expectedPct > 0) evPassedCount += 1;
      sumExpected += ev.expectedPct;
    }
    return {
      evPassedCount,
      avgExpectedPct:
        filteredCandidates.length > 0 ? sumExpected / filteredCandidates.length : 0,
    };
  }, [filteredCandidates, sniperTargetPct, sniperSlPct]);

  // Position & 25%–50% Target Calculator Math
  const effectiveSolPrice = solPriceUsd > 0 ? solPriceUsd : 0;
  const solAmount = Math.max(0, Number.parseFloat(solAmountInput) || 0);
  const capitalUsd = solAmount * effectiveSolPrice;
  const estTokens =
    activeCandidate && activeCandidate.priceUsd > 0 && capitalUsd > 0
      ? capitalUsd / activeCandidate.priceUsd
      : 0;
  const target25ValueUsd = capitalUsd * 1.25;
  const profit25Usd = target25ValueUsd - capitalUsd;
  const target50ValueUsd = capitalUsd * 1.5;
  const profit50Usd = target50ValueUsd - capitalUsd;
  const activeSlPct = activeExpectancy?.lPct ?? 10;
  const stopLossPrice = activeCandidate
    ? activeCandidate.priceUsd * (1 - activeSlPct / 100)
    : 0;
  const stopLossRiskUsd = capitalUsd * (activeSlPct / 100);
  const estPoolImpactPct =
    activeCandidate && activeCandidate.liquidityUsd > 0 && capitalUsd > 0
      ? (capitalUsd / (activeCandidate.liquidityUsd * 0.5)) * 100
      : 0;

  return (
    <div className="space-y-6">
      {/* 4-Column Snipe Strategy KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Active Breakout Setups</p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-semibold text-emerald-400 tabular-nums">
            {summaryStats.breakoutCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Out of {candidates.length} filtered tokens
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Peak 5m Buy Pressure</p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-semibold text-slate-50 tabular-nums">
            {summaryStats.topBuyRatio.toFixed(1)}%
          </p>
          <p className="mt-1 text-xs text-slate-500">
            5-minute buy vs. sell transaction ratio
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Peak Volume Acceleration</p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-semibold text-amber-400 tabular-nums">
            {summaryStats.topSpike.toFixed(1)}x
          </p>
          <p className="mt-1 text-xs text-slate-500">
            5m volume velocity vs. 1h average
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Profit Target &amp; EV+ Gate</p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-semibold text-emerald-400 tabular-nums">
            +25% – +{sniperTargetPct}%
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {sniperEvStats.evPassedCount}/{filteredCandidates.length} passed E &gt; 0% (SL -{sniperSlPct}%)
          </p>
        </div>
      </div>

      {/* Expectancy Profit Validation Module for Sniper Signals (25%–50% Target) */}
      <section
        aria-label="Sniper Expectancy Validation Module"
        className="rounded-xl border border-cyan-500/25 bg-[#0F1623] p-4 space-y-3"
      >
        <div className="flex flex-col gap-2.5 border-b border-slate-800 pb-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-cyan-400 shrink-0" />
              <h2 className="font-display text-sm font-semibold text-slate-100">
                Sniper Expectancy Validation · E = (Pw × W) − (Pl × L) − C (25%–50% Target)
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Volume spike &amp; sniper alerts only pass when TP is within 25%–50% and Expectancy E &gt; 0% net of DEX fees and slippage.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1 font-mono">
              {[25, 37.5, 50].map((tp) => (
                <button
                  key={tp}
                  type="button"
                  onClick={() => setSniperTargetPct(tp)}
                  className={`rounded px-2 py-1 text-[11px] font-semibold transition-colors ${
                    sniperTargetPct === tp
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  TP +{tp}%
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1 font-mono">
              {[8, 10, 12].map((sl) => (
                <button
                  key={sl}
                  type="button"
                  onClick={() => setSniperSlPct(sl)}
                  className={`rounded px-2 py-1 text-[11px] font-semibold transition-colors ${
                    sniperSlPct === sl
                      ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  SL -{sl}%
                </button>
              ))}
            </div>
          </div>
        </div>

        {activeCandidate && activeExpectancy && activeNotificationGate ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#090D16] px-4 py-2.5 font-mono text-xs tabular-nums">
            <div className="space-y-0.5">
              <p className="text-slate-200">
                <strong className="text-cyan-300">{activeCandidate.symbol}</strong> · E = ({(activeNotificationGate.pw * 100).toFixed(1)}% × +{activeNotificationGate.wPct}%) − ({(activeNotificationGate.pl * 100).toFixed(1)}% × {activeNotificationGate.lPct}%) − {activeNotificationGate.cPct}% ={' '}
                <strong
                  className={
                    activeNotificationGate.expectedPct >= 10
                      ? 'text-emerald-400'
                      : activeNotificationGate.expectedPct > 0
                      ? 'text-amber-300'
                      : 'text-red-400'
                  }
                >
                  {activeNotificationGate.expectedPct >= 0 ? '+' : ''}
                  {activeNotificationGate.expectedPct.toFixed(2)}%
                </strong>
              </p>
              <p className="font-sans text-[11px] text-slate-400">
                PF {activeNotificationGate.profitFactor.toFixed(2)}x ·{' '}
                {activeNotificationGate.tradesForDaily25
                  ? `Est. ~${activeNotificationGate.tradesForDaily25} EV+ setups for +25%/day`
                  : 'Negative expectancy — does not qualify for +25%/day'}
              </p>
            </div>

            <span
              className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold ${
                activeNotificationGate.isValid
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-red-500/40 bg-red-500/10 text-red-300'
              }`}
            >
              {activeNotificationGate.isValid
                ? 'SNIPER ALERTS ACTIVE (E > 0) ✓'
                : 'ALERTS HELD (E <= 0)'}
            </span>
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            Select a token candidate below to calculate Expectancy E = (Pw × W) − (Pl × L) − C.
          </p>
        )}
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200"
        >
          {error}
        </div>
      )}

      {/* Main Split: Left Candidate Ranking (7 cols) + Right Audit & Snipe Calculator (5 cols) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left: Momentum Snipe Scanner */}
        <div className="lg:col-span-7 min-w-0 overflow-hidden rounded-xl border border-slate-800 bg-[#0F1623]">
          <div className="flex flex-col gap-3 border-b border-slate-800 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Momentum Snipe Scanner (+50% Target) · <span translate="no" className="notranslate">{activeChainMeta.label}</span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Filters emerging Pump.fun tokens (Solana, Elysium &amp; multi-chain) by early volume surge, 5m buy dominance, and market cap headroom
                </p>
              </div>
              <button
                type="button"
                onClick={() => fetchCandidates(true, true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors shrink-0 leading-tight"
              >
                <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
                <span>Rescan</span>
              </button>
            </div>

            {/* Pump.fun Multi-Chain Switcher */}
            <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
              <span className="text-[11px] font-medium text-slate-400 shrink-0 mr-0.5">
                Chain:
              </span>
              {PUMPFUN_CHAIN_LIST.map((chain) => {
                const selected = activeChain === chain.id;
                return (
                  <button
                    key={chain.id}
                    type="button"
                    onClick={() => handleSelectChain(chain.id)}
                    translate="no"
                    className={`notranslate rounded-md border px-2 py-1 font-mono text-[11px] font-semibold transition-colors leading-tight ${
                      selected
                        ? chain.badgeClass
                        : 'border-slate-800 bg-[#090D16] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    {chain.id === 'all' ? 'All Chains' : `${chain.shortLabel} · ${chain.label}`}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              {/* Segmented Filter */}
              <div className="flex flex-wrap max-w-full items-center gap-1 rounded-lg border border-slate-800/80 bg-[#090D16] p-1">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'early', label: 'Early Breakout' },
                    { id: 'high_score', label: 'Score >= 65' },
                    { id: 'spike', label: 'Vol >= 2.0x' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterTab(tab.id)}
                    className={`rounded-md px-2.5 py-1 text-center text-xs font-medium transition-colors leading-tight ${
                      filterTab === tab.id
                        ? 'bg-slate-800 text-slate-50'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Cap Ceiling & Liquidity Selectors */}
              <div className="flex flex-wrap items-center gap-2">
                {onDismissCoin && onRestoreCoin && onClearDismissedCoins && (
                  <button
                    type="button"
                    aria-expanded={showDismissedManager}
                    onClick={() => setShowDismissedManager((prev) => !prev)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      showDismissedManager || dismissedCoins.length > 0
                        ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                        : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-amber-500/40'
                    }`}
                  >
                    <EyeOff className="h-3.5 w-3.5 shrink-0" />
                    <span>Hidden ({dismissedCoins.length})</span>
                  </button>
                )}
                <select
                  aria-label="Maximum Market Cap"
                  value={maxMcap}
                  onChange={(e) => setMaxMcap(Number(e.target.value))}
                  className="max-w-full min-w-0 rounded-lg border border-slate-700 bg-[#090D16] px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
                >
                  <option value={5_000_000}>MCap &lt; $5M</option>
                  <option value={25_000_000}>MCap &lt; $25M</option>
                  <option value={100_000_000}>MCap &lt; $100M</option>
                  <option value={0}>All MCaps</option>
                </select>

                <select
                  aria-label="Minimum Liquidity"
                  value={minLiquidity}
                  onChange={(e) => setMinLiquidity(Number(e.target.value))}
                  className="max-w-full min-w-0 rounded-lg border border-slate-700 bg-[#090D16] px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
                >
                  <option value={10000}>Liq &ge; $10K</option>
                  <option value={15000}>Liq &ge; $15K</option>
                  <option value={25000}>Liq &ge; $25K</option>
                  <option value={50000}>Liq &ge; $50K</option>
                </select>
              </div>
            </div>

            {showDismissedManager && onDismissCoin && onRestoreCoin && onClearDismissedCoins && (
              <DismissedCoinsManager
                dismissedCoins={dismissedCoins}
                onDismissCoin={onDismissCoin}
                onRestoreCoin={onRestoreCoin}
                onClearDismissedCoins={onClearDismissedCoins}
                onClose={() => setShowDismissedManager(false)}
                knownCoins={candidates.map((c) => ({
                  mint: c.mint,
                  symbol: c.symbol,
                  name: c.name,
                }))}
              />
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-400">
                  <th className="py-2.5 pl-4 pr-2">Candidate / MCap</th>
                  <th className="px-2 py-2.5 text-right">Price &rarr; +50%</th>
                  <th className="px-2 py-2.5 text-right">5m / 1h</th>
                  <th className="px-2 py-2.5 text-right">5m Vol / Ratio</th>
                  <th className="px-2 py-2.5 text-right">5m Buy</th>
                  <th className="py-2.5 pl-2 pr-4 text-right">Score / Phase</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-xs">
                {loading && candidates.length === 0 ? (
                  Array.from({ length: 7 }).map((_, i) => (
                    <tr key={i} className="h-12">
                      <td colSpan={6} className="px-4 py-2">
                        <div className="h-5 w-full rounded bg-slate-800/50" />
                      </td>
                    </tr>
                  ))
                ) : filteredCandidates.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-sm text-slate-400">
                      No snipe candidates match the current filters. Try raising the Market Cap limit or lowering the minimum liquidity filter.
                    </td>
                  </tr>
                ) : (
                  filteredCandidates.map((item, idx) => {
                    const isSelected = activeCandidate?.mint === item.mint;
                    const phaseColor =
                      item.snipePhase === 'Early Breakout'
                        ? 'text-emerald-400'
                        : item.snipePhase === 'Active Momentum'
                        ? 'text-amber-400'
                        : item.snipePhase === 'Overextended'
                        ? 'text-red-400'
                        : 'text-slate-400';
                    const rowEv =
                      item.expectancy ??
                      evaluateCoinExpectancyProfile({
                        priceUsd: item.priceUsd,
                        liquidityUsd: item.liquidityUsd,
                        marketCap: item.marketCap,
                        buyPressurePct: item.buyRatio5m,
                        rugSafetyScore: 72,
                        mintAuthorityRenounced: true,
                        freezeAuthorityDisabled: true,
                        priceChange1h: item.priceChange1h,
                        priceChange24h: item.priceChange24h,
                        tp1PctOverride: 25,
                        tp2PctOverride: sniperTargetPct,
                        slPctOverride: sniperSlPct,
                      });

                    return (
                      <tr
                        key={`${item.chainId || 'chain'}-${item.mint.toLowerCase()}-${item.pairAddress || idx}`}
                        onClick={() => setSelectedMint(item.mint)}
                        className={`h-12 cursor-pointer transition-colors ${
                          isSelected ? 'bg-slate-800/70' : 'hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-2 pl-4 pr-2">
                          <div className="flex items-center gap-2.5">
                            {item.logoUri ? (
                              <img
                                src={item.logoUri}
                                alt={item.symbol}
                                referrerPolicy="no-referrer"
                                className="h-6 w-6 shrink-0 rounded-full bg-slate-800 object-cover"
                              />
                            ) : (
                              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-800 font-mono text-[10px] font-semibold text-slate-300">
                                {item.symbol.slice(0, 2)}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="font-semibold text-slate-100 truncate max-w-[100px]">
                                  {item.symbol}
                                </p>
                                {(() => {
                                  const cm = getPumpFunChainMeta(item.chainId, item.mint);
                                  return (
                                    <span
                                      className={`rounded border px-1 py-0.5 font-mono text-[9px] font-semibold leading-none ${cm.badgeClass}`}
                                    >
                                      {cm.shortLabel}
                                    </span>
                                  );
                                })()}
                              </div>
                              <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                                Cap {formatCompactUsd(item.marketCap)} · Liq {formatCompactUsd(item.liquidityUsd)}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="text-slate-100">{formatPrice(item.priceUsd)}</div>
                          <div className="text-[11px] text-emerald-400">
                            &rarr; {formatPrice(item.target50PriceUsd)}
                          </div>
                        </td>

                        <td className="px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className={item.priceChange5m >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                            {formatSignedPct(item.priceChange5m)}
                          </div>
                          <div
                            className={`text-[11px] ${
                              item.priceChange1h >= 0 ? 'text-emerald-400/80' : 'text-red-400/80'
                            }`}
                          >
                            {formatSignedPct(item.priceChange1h)} 1h
                          </div>
                        </td>

                        <td className="px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="text-slate-200">{formatCompactUsd(item.volume5m)}</div>
                          <div
                            className={`text-[11px] ${
                              item.volumeSpikeRatio >= 2 ? 'font-semibold text-amber-400' : 'text-slate-500'
                            }`}
                          >
                            {item.volumeSpikeRatio.toFixed(1)}x
                          </div>
                        </td>

                        <td className="px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                          <span
                            className={
                              item.buyRatio5m >= 60
                                ? 'font-semibold text-emerald-400'
                                : item.buyRatio5m < 45
                                ? 'text-red-400'
                                : 'text-slate-200'
                            }
                          >
                            {item.buyRatio5m.toFixed(0)}%
                          </span>
                          <div className="text-[11px] text-slate-500">
                            {item.txns5mBuys}B/{item.txns5mSells}S
                          </div>
                        </td>

                        <td className="py-2 pl-2 pr-4 text-right whitespace-nowrap">
                          <div className="font-mono font-semibold text-slate-100 tabular-nums">
                            {item.snipeScore}/100
                          </div>
                          <div className={`text-[11px] font-medium ${phaseColor}`}>
                            {item.snipePhase}
                          </div>
                          <div
                            className={`font-mono text-[10px] tabular-nums ${
                              rowEv.expectedPct > 0 ? 'text-cyan-300' : 'text-slate-500'
                            }`}
                          >
                            E={rowEv.expectedPct >= 0 ? '+' : ''}
                            {rowEv.expectedPct.toFixed(1)}% · {rowEv.expectedPct > 0 ? 'EV+ ✓' : 'Held'}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {updatedAt && (
            <div className="border-t border-slate-800/80 px-4 py-2.5 text-[11px] text-slate-500 flex items-center justify-between">
              <span>Auto-scanning · Multi-Chain Pump.fun Data via DexScreener ({activeChainMeta.label})</span>
              <span className="font-mono tabular-nums">
                {new Date(updatedAt).toLocaleTimeString('en-US')}
              </span>
            </div>
          )}
        </div>

        {/* Right: On-Chain Audit, +50% Execution Calculator & AI Check */}
        <div className="lg:col-span-5 min-w-0 space-y-5">
          {activeCandidate ? (
            <div className="min-w-0 overflow-hidden rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-5">
              {/* Header */}
              <div className="flex flex-col gap-3 border-b border-slate-800 pb-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <Crosshair className="h-4 w-4 shrink-0 text-emerald-400" />
                    <h3 className="font-display text-base font-bold text-slate-50 leading-snug break-words">
                      <span translate="no" className="notranslate">{activeCandidate.symbol}</span> · {activeCandidate.snipePhase}
                    </h3>
                    {(() => {
                      const cm = getPumpFunChainMeta(activeCandidate.chainId, activeCandidate.mint);
                      return (
                        <span
                          translate="no"
                          className={`notranslate rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold whitespace-nowrap shrink-0 ${cm.badgeClass}`}
                        >
                          {cm.shortLabel} · {cm.label}
                        </span>
                      );
                    })()}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400">
                    <span translate="no" className="notranslate">{shortenAddress(activeCandidate.mint, 6)}</span>
                    <button
                      type="button"
                      onClick={() => handleCopyMint(activeCandidate.mint)}
                      className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-100 whitespace-nowrap"
                    >
                      {copiedMint ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedMint ? 'Copied' : 'Copy Mint'}</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenChart(activeCandidate)}
                    className="inline-flex min-h-[36px] sm:min-h-0 items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs sm:text-[11px] font-medium text-emerald-300 hover:border-emerald-500/50 transition-colors leading-tight"
                  >
                    <BarChart2 className="h-3 w-3 shrink-0" />
                    <span>Candle Chart</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSyncToWatchlist(activeCandidate.mint)}
                    className={`inline-flex min-h-[36px] sm:min-h-0 items-center rounded-md border px-2.5 py-1 text-xs sm:text-[11px] font-medium transition-colors leading-tight ${
                      watchlistMints.includes(activeCandidate.mint)
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                        : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:text-white'
                    }`}
                  >
                    {watchlistMints.includes(activeCandidate.mint) ? 'Watching' : '+ Watchlist'}
                  </button>
                  {onDismissCoin && (
                    <button
                      type="button"
                      onClick={() =>
                        onDismissCoin({
                          mint: activeCandidate.mint,
                          symbol: activeCandidate.symbol,
                          name: activeCandidate.name,
                          reason: 'Dismissed from Momentum Sniper',
                        })
                      }
                      title={`Hide ${activeCandidate.symbol}`}
                      className="inline-flex min-h-[36px] sm:min-h-0 items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs sm:text-[11px] font-medium text-slate-300 hover:border-amber-500/45 hover:text-amber-200 transition-colors leading-tight"
                    >
                      <EyeOff className="h-3 w-3 shrink-0" />
                      <span>Hide Coin</span>
                    </button>
                  )}
                  <a
                    href={activeCandidate.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[36px] sm:min-h-0 items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-xs sm:text-[11px] font-medium text-slate-300 hover:text-white leading-tight"
                  >
                    <span translate="no" className="notranslate">DEX</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                </div>
              </div>

              {/* Sparkline + Quantitative Snipe Signals */}
              <div className="space-y-3">
                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span>Quantitative Score: <span translate="no" className="notranslate">{activeCandidate.snipeScore}/100</span></span>
                    <span translate="no" className="notranslate font-mono text-emerald-400 tabular-nums">
                      Target +50%: {formatPrice(activeCandidate.target50PriceUsd)}
                    </span>
                  </div>
                  <PriceSparkline
                    data={activeCandidate.priceHistory}
                    positive={activeCandidate.priceChange1h >= 0}
                    width={360}
                    height={76}
                    detailed
                  />
                </div>

                {activeCandidate.snipeReasons.length > 0 && (
                  <div className="space-y-1.5 text-xs">
                    <p className="font-medium text-slate-300">Momentum Signal Triggers:</p>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-slate-400">
                      {activeCandidate.snipeReasons.map((reason, idx) => (
                        <span key={idx} className="inline-flex items-center gap-1">
                          <Flame className="h-3 w-3 text-amber-400 shrink-0" />
                          <span>{reason}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* On-Chain SPL Mint Security Audit */}
              <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                    <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                    Mint Contract Security Audit (Mainnet RPC)
                  </span>
                  {auditing && (
                    <span className="text-[11px] text-slate-400">Checking...</span>
                  )}
                </div>

                {auditError ? (
                  <p className="text-xs text-red-300">{auditError}</p>
                ) : audit ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div className="space-y-0.5">
                      <p className="text-[11px] text-slate-500">Mint Authority</p>
                      <p
                        className={`inline-flex items-center gap-1 font-medium ${
                          audit.mintAuthorityRenounced ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {audit.mintAuthorityRenounced ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>
                          {audit.mintAuthorityRenounced ? 'Renounced (Safe)' : 'Active (Mint Risk)'}
                        </span>
                      </p>
                    </div>

                    <div className="space-y-0.5">
                      <p className="text-[11px] text-slate-500">Freeze Authority</p>
                      <p
                        className={`inline-flex items-center gap-1 font-medium ${
                          audit.freezeAuthorityDisabled ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {audit.freezeAuthorityDisabled ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>
                          {audit.freezeAuthorityDisabled ? 'Disabled (Safe)' : 'Active (Freeze Risk)'}
                        </span>
                      </p>
                    </div>

                    <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2 font-mono text-[11px] text-slate-400 tabular-nums">
                      <span>Supply: <span translate="no" className="notranslate">{audit.supplyUi.toLocaleString('en-US', { maximumFractionDigits: 0 })}</span></span>
                      <span>Program: <span translate="no" className="notranslate">{audit.tokenProgram}</span></span>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* +50% Snipe Position & Slippage Calculator */}
              <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                    <Calculator className="h-4 w-4 text-emerald-400 shrink-0" />
                    +50% Target Execution Calculator
                  </span>
                  <span translate="no" className="notranslate font-mono text-[11px] text-slate-400 tabular-nums">
                    Balance: {walletSolBalance.toFixed(3)} SOL
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[120px]">
                    <input
                      type="number"
                      min="0"
                      step="0.1"
                      aria-label="SOL capital for snipe"
                      value={solAmountInput}
                      onChange={(e) => setSolAmountInput(e.target.value)}
                      className="w-full rounded-md border border-slate-700 bg-[#0F1623] py-1.5 pl-3 pr-12 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                    <span translate="no" className="notranslate pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[11px] text-slate-400">
                      SOL
                    </span>
                  </div>
                  {[0.5, 1, 2, 5].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSolAmountInput(String(preset))}
                      translate="no"
                      className="notranslate rounded-md border border-slate-700 bg-[#0F1623] px-2.5 py-1.5 font-mono text-[11px] text-slate-300 hover:border-slate-500 hover:text-white transition-colors"
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs font-mono tabular-nums pt-1">
                  <div>
                    <p className="font-sans text-[11px] text-slate-500">Capital / Est. Tokens</p>
                    <p className="text-slate-100">
                      ${capitalUsd.toFixed(2)} · {estTokens >= 1000 ? `${(estTokens / 1000).toFixed(1)}K` : estTokens.toFixed(2)} {activeCandidate.symbol}
                    </p>
                  </div>
                  <div>
                    <p className="font-sans text-[11px] text-slate-500">Target TP1 Min (+25%) / TP2 (+50%)</p>
                    <p className="text-emerald-400 font-semibold">
                      {formatPrice(activeCandidate.priceUsd * 1.25)} / {formatPrice(activeCandidate.target50PriceUsd)} (+${profit25Usd.toFixed(2)}..+${profit50Usd.toFixed(2)})
                    </p>
                  </div>
                  <div>
                    <p className="font-sans text-[11px] text-slate-500">Stop-Loss (-{activeSlPct}%)</p>
                    <p className="text-red-400">
                      {formatPrice(stopLossPrice)} (-${stopLossRiskUsd.toFixed(2)})
                    </p>
                  </div>
                  <div>
                    <p className="font-sans text-[11px] text-slate-500">Est. Pool Impact</p>
                    <p className={estPoolImpactPct > 2 ? 'text-amber-400 font-semibold' : 'text-slate-200'}>
                      ~{estPoolImpactPct.toFixed(2)}% {estPoolImpactPct > 2 ? '(Thin)' : '(Safe)'}
                    </p>
                  </div>
                </div>

                {activeExpectancy && activeNotificationGate && (
                  <div className="rounded-md border border-cyan-500/25 bg-[#0F1623] px-3 py-2 font-mono text-[11px] tabular-nums space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-slate-300">
                        E = ({(activeNotificationGate.pw * 100).toFixed(1)}% × +{activeNotificationGate.wPct}%) − ({(activeNotificationGate.pl * 100).toFixed(1)}% × {activeNotificationGate.lPct}%) − {activeNotificationGate.cPct}%
                      </span>
                      <strong className={activeNotificationGate.expectedPct >= 10 ? 'text-emerald-400' : activeNotificationGate.expectedPct > 0 ? 'text-amber-300' : 'text-red-400'}>
                        E = {activeNotificationGate.expectedPct >= 0 ? '+' : ''}{activeNotificationGate.expectedPct.toFixed(2)}%
                      </strong>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 font-sans text-[10px]">
                      <span className="text-cyan-300">
                        {activeNotificationGate.tradesForDaily25
                          ? `Target ≥+25%/day: ~${activeNotificationGate.tradesForDaily25} EV+ setups · ${activeExpectancy.evGrade}`
                          : activeExpectancy.evGrade}
                      </span>
                      <span className={activeNotificationGate.isValid ? 'font-semibold text-emerald-300' : 'font-semibold text-red-300'}>
                        {activeNotificationGate.isValid ? 'EV+ ALERTS ACTIVE ✓' : 'ALERTS HELD'}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Direct DEX Swap Links + AI Evaluation */}
              <div className="space-y-2.5">
                {(() => {
                  const candidateChain = getPumpFunChainMeta(
                    activeCandidate.chainId,
                    activeCandidate.mint
                  ).id;
                  const dexLabel = getChainDexLabel(activeCandidate.chainId, activeCandidate.mint);
                  return (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <a
                        href={buildChainDexTradeUrl({
                          action: 'buy',
                          mint: activeCandidate.mint,
                          pairAddress: activeCandidate.pairAddress,
                          chainId: activeCandidate.chainId,
                          dexUrl: activeCandidate.url,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[40px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-center text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors whitespace-normal sm:whitespace-nowrap"
                      >
                        <Target className="h-3.5 w-3.5 shrink-0" />
                        <span>Buy via {dexLabel}</span>
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                      </a>
                      <a
                        href={buildPumpFunTradeUrl(activeCandidate.mint, activeCandidate.chainId)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[40px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg border border-emerald-500/45 bg-emerald-500/15 px-3 py-2 text-center text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors whitespace-normal sm:whitespace-nowrap"
                      >
                        <span>{candidateChain === 'solana' ? 'Pump.fun (SOL)' : 'Pump.fun Cross-Chain'}</span>
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                      </a>
                    </div>
                  );
                })()}

                <button
                  type="button"
                  disabled={analyzingSnipe}
                  onClick={handleRunSnipeAi}
                  className="inline-flex min-h-[40px] sm:min-h-0 w-full items-center justify-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-center text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 transition-colors whitespace-normal sm:whitespace-nowrap"
                >
                  {analyzingSnipe ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {analyzingSnipe ? 'Evaluating +50% Setup...' : 'Evaluate +50% Upside Setup (AI)'}
                  </span>
                </button>
              </div>

              {/* AI Evaluation Output */}
              {snipeAnalysisError && (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
                  {snipeAnalysisError}
                </div>
              )}

              {snipeAnalysis && (
                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                    <span className="font-semibold text-slate-300">AI Verdict (+50% Setup)</span>
                    <span
                      className={`font-display text-sm font-bold ${
                        snipeAnalysis.verdict === 'Snipe Ready'
                          ? 'text-emerald-400'
                          : snipeAnalysis.verdict === 'Wait for Pullback'
                          ? 'text-amber-400'
                          : 'text-red-400'
                      }`}
                    >
                      {snipeAnalysis.verdict}
                    </span>
                  </div>
                  <p className="leading-relaxed text-slate-200">{snipeAnalysis.feasibility50Pct}</p>
                  <div className="space-y-1.5 text-slate-400">
                    <p>
                      <span className="font-semibold text-slate-300">Entry Approach: </span>
                      {snipeAnalysis.entryZone}
                    </p>
                    <p>
                      <span className="font-semibold text-slate-300">+50% Target Driver: </span>
                      {snipeAnalysis.target50Reason}
                    </p>
                    <p>
                      <span className="font-semibold text-slate-300">Invalidation Level: </span>
                      {snipeAnalysis.invalidationLevel}
                    </p>
                  </div>
                  <ul className="space-y-1 border-t border-slate-800/80 pt-2 text-[11px] text-amber-300/90">
                    {snipeAnalysis.riskWarnings.map((warn, idx) => (
                      <li key={idx}>· {warn}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-8 text-center text-xs text-slate-400">
              Select an altcoin candidate from the scanner table to audit its mint contract security and calculate +50% target execution.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
