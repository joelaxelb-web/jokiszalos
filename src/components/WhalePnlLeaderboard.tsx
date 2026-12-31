import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BarChart2,
  Check,
  Copy,
  ExternalLink,
  RefreshCw,
  TrendingUp,
  Trophy,
  Wallet,
} from 'lucide-react';
import type {
  CopyTradeStrategy,
  CopyTradeWhaleToken,
  PumpFunChainId,
  SmartOrderRoutingConfig,
  WhaleLeaderboardEntry,
  WhaleLeaderboardResponse,
} from '../types/solana';
import {
  buildChainDexTradeUrl,
  buildChainExplorerAccountUrl,
  buildPumpFunTradeUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainDexLabel,
  getChainExplorerLabel,
  getPumpFunChainMeta,
  getSessionAuthHeaders,
  shortenAddress,
} from '../utils/solanaWallet';

interface WhalePnlLeaderboardProps {
  selectedChain?: PumpFunChainId;
  strategies: CopyTradeStrategy[];
  defaultAllocationSol?: number;
  smartOrderRouting?: SmartOrderRoutingConfig;
  onSaveStrategy: (payload: {
    walletAddress: string;
    whaleLabel: string;
    trackRecordScore: number;
    winRatePct: number;
    allocationSol: number;
    takeProfitPct: number;
    stopLossPct: number;
    maxSlippageBps: number;
    aggressiveSlippageGuard?: boolean;
    autoTelegramNotify: boolean;
    active?: boolean;
    smartOrderRouting?: SmartOrderRoutingConfig;
    focusTokens: CopyTradeWhaleToken[];
  }) => Promise<void>;
  onPatchStrategy: (
    id: string,
    patch: Partial<{
      active: boolean;
      autoTelegramNotify: boolean;
      allocationSol: number;
      takeProfitPct: number;
      stopLossPct: number;
      maxSlippageBps: number;
      aggressiveSlippageGuard: boolean;
      smartOrderRouting: SmartOrderRoutingConfig;
    }>
  ) => Promise<void>;
  onOpenChart: (token: {
    mint: string;
    pairAddress: string;
    symbol: string;
    name?: string;
    priceUsd: number;
    url?: string;
    chainId?: string;
    target50Price?: number;
    target2xPrice?: number;
  }) => void;
  onAddWatchlist?: (mint: string) => void;
  refreshRateSec?: number;
  isAutoRefreshPaused?: boolean;
}

type PnlSortMetric = 'pnl30d' | 'pnl30d_pct';
type PnlFilterMode = 'all' | 'positive' | 'auto_copied';

export const WhalePnlLeaderboard: React.FC<WhalePnlLeaderboardProps> = ({
  selectedChain = 'all',
  strategies,
  defaultAllocationSol = 1.0,
  smartOrderRouting = {
    enabled: true,
    splitThresholdSol: 1.0,
    preferredDexes: ['Raydium', 'Jupiter', 'Orca'],
    maxPools: 3,
  },
  onSaveStrategy,
  onPatchStrategy,
  onOpenChart,
  onAddWatchlist,
  refreshRateSec = 5,
  isAutoRefreshPaused = false,
}) => {
  const [sortMetric, setSortMetric] = useState<PnlSortMetric>('pnl30d');
  const [filterMode, setFilterMode] = useState<PnlFilterMode>('all');
  const [quickSolSize, setQuickSolSize] = useState<number>(defaultAllocationSol);

  const [entries, setEntries] = useState<WhaleLeaderboardEntry[]>([]);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [togglingWallet, setTogglingWallet] = useState<string | null>(null);
  const [copiedWallet, setCopiedWallet] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const inFlightRef = useRef(false);

  const hasDataRef = useRef(false);
  useEffect(() => {
    hasDataRef.current = entries.length > 0;
  }, [entries.length]);

  const fetchPnlLeaderboard = useCallback(
    async (mode: PnlSortMetric, showSpinner = false, forceRefresh = false) => {
      if (inFlightRef.current && !showSpinner && !forceRefresh) return;
      inFlightRef.current = true;
      const shouldShowSpinner = showSpinner && !hasDataRef.current;
      if (shouldShowSpinner) setLoading(true);
      try {
        const res = await fetch(
          `/api/solana/whales/leaderboard?sort=${mode}&chain=${encodeURIComponent(
            selectedChain
          )}${forceRefresh ? '&refresh=1' : ''}`,
          {
            headers: getSessionAuthHeaders(),
          }
        );
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Failed to load Whale PNL Leaderboard.');
        }
        const data = (await res.json()) as WhaleLeaderboardResponse;
        const nextList = data.leaderboard ?? [];
        if (nextList.length > 0 || !hasDataRef.current || forceRefresh) {
          setEntries(nextList);
        }
        setUpdatedAt(data.updatedAt ?? null);
        setError(null);
      } catch (err) {
        if (shouldShowSpinner) {
          setError(err instanceof Error ? err.message : 'Failed to load 30-day PNL rankings.');
        }
      } finally {
        inFlightRef.current = false;
        if (shouldShowSpinner) setLoading(false);
      }
    },
    [selectedChain]
  );

  useEffect(() => {
    void fetchPnlLeaderboard(sortMetric, !hasDataRef.current, false);
    if (isAutoRefreshPaused) return;
    const intervalMs = Math.max(8, refreshRateSec * 2) * 1000;
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchPnlLeaderboard(sortMetric, false, false);
    }, intervalMs);
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void fetchPnlLeaderboard(sortMetric, false, false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [fetchPnlLeaderboard, sortMetric, refreshRateSec, isAutoRefreshPaused]);

  const strategyByWallet = useMemo(() => {
    const map = new Map<string, CopyTradeStrategy>();
    for (const s of strategies) {
      map.set(s.walletAddress, s);
    }
    return map;
  }, [strategies]);

  const visibleEntries = useMemo(() => {
    return entries.filter((item) => {
      if (filterMode === 'positive') return (item.pnl30dUsd ?? 0) > 0;
      if (filterMode === 'auto_copied') {
        const st = strategyByWallet.get(item.walletAddress);
        return Boolean(st?.active);
      }
      return true;
    });
  }, [entries, filterMode, strategyByWallet]);

  const aggregateStats = useMemo(() => {
    const profitableCount = entries.filter((e) => (e.pnl30dUsd ?? 0) > 0).length;
    const total30dProfit = entries.reduce((sum, e) => sum + (e.pnl30dUsd ?? 0), 0);
    const activeAutoCopyCount = entries.filter((e) => strategyByWallet.get(e.walletAddress)?.active).length;
    return {
      totalTracked: entries.length,
      profitableCount,
      total30dProfit,
      activeAutoCopyCount,
    };
  }, [entries, strategyByWallet]);

  const handleQuickToggleAutoCopy = async (entry: WhaleLeaderboardEntry) => {
    setTogglingWallet(entry.walletAddress);
    setFeedback(null);
    const existing = strategyByWallet.get(entry.walletAddress);

    try {
      if (existing) {
        const nextActive = !existing.active;
        await onPatchStrategy(existing.id, {
          active: nextActive,
          smartOrderRouting,
        });
        setFeedback({
          type: 'ok',
          text: nextActive
            ? `Auto-Copy re-enabled for whale ${shortenAddress(entry.walletAddress, 4)} (Top Trades · ${existing.allocationSol} SOL).`
            : `Auto-Copy paused for whale ${shortenAddress(entry.walletAddress, 4)}.`,
        });
      } else {
        const focusTokens: CopyTradeWhaleToken[] = entry.accumulatingAssets.map((a) => ({
          mint: a.mint,
          pairAddress: a.pairAddress,
          symbol: a.symbol,
          name: a.name,
          priceUsd: a.priceUsd,
          buyCount: a.buyCount,
          netBuyUsd: a.netBuyUsd,
          priceChange1h: a.priceChange1h,
          priceChange24h: a.priceChange1h * 2.2,
          rugSafe: a.rugSafe,
          dexUrl: a.dexUrl,
        }));

        for (const t of focusTokens.slice(0, 2)) {
          onAddWatchlist?.(t.mint);
        }

        const isConservative = entry.winRatePct >= 72 && (entry.pnl30dUsd ?? 0) > 0;
        await onSaveStrategy({
          walletAddress: entry.walletAddress,
          whaleLabel: `${entry.trackRecordLabel} · PNL #${entry.rank}`,
          trackRecordScore: entry.trackRecordScore,
          winRatePct: entry.winRatePct,
          allocationSol: quickSolSize,
          takeProfitPct: isConservative ? 25 : 38,
          stopLossPct: isConservative ? 6 : 10,
          maxSlippageBps: 200,
          aggressiveSlippageGuard: true,
          autoTelegramNotify: true,
          active: true,
          smartOrderRouting,
          focusTokens,
        });

        setFeedback({
          type: 'ok',
          text: `Auto-Copy Top Trades enabled for ${shortenAddress(entry.walletAddress, 4)} (${quickSolSize} SOL · Max 2.0% Slippage Guard · SOR Raydium + Jupiter ${smartOrderRouting.enabled ? 'ON' : 'OFF'}).`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update Auto-Copy status.',
      });
    } finally {
      setTogglingWallet(null);
    }
  };

  const handleCopyAddress = async (addr: string) => {
    try {
      await navigator.clipboard.writeText(addr);
      setCopiedWallet(addr);
      window.setTimeout(() => setCopiedWallet(null), 1500);
    } catch {
      // Ignore clipboard error
    }
  };

  return (
    <section
      aria-label="Whale PNL Leaderboard Real-Time 30-Day Profit Rankings"
      className="rounded-xl border border-slate-800 bg-[#0F1623] overflow-hidden"
    >
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 border-b border-slate-800 p-4 sm:p-5 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-emerald-400 shrink-0" />
            <h2 className="font-display text-base font-semibold text-slate-100">
              Whale PNL Leaderboard · Real-Time 30-Day Profit Performance
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Rankings of tracked whales (market &amp; followed list) by real-time 30-day profit, complete with quick-toggle Auto-Copy Top Trades.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Metric Sort Toggle */}
          <div className="inline-flex flex-wrap max-w-full items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1">
            <button
              type="button"
              onClick={() => setSortMetric('pnl30d')}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                sortMetric === 'pnl30d'
                  ? 'bg-slate-800 text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              30D Profit ($)
            </button>
            <button
              type="button"
              onClick={() => setSortMetric('pnl30d_pct')}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                sortMetric === 'pnl30d_pct'
                  ? 'bg-slate-800 text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              30D ROI (%)
            </button>
          </div>

          {/* Filter Mode */}
          <div className="inline-flex flex-wrap max-w-full items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'positive', label: 'Profit (+)' },
                { id: 'auto_copied', label: 'Auto-Copy On' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  filterMode === tab.id
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Quick-Toggle Default SOL Allocation */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs min-w-0 max-w-full">
            <label htmlFor="pnl-lb-sol" className="text-slate-400">
              Quick-Copy Size:
            </label>
            <select
              id="pnl-lb-sol"
              value={quickSolSize}
              onChange={(e) => setQuickSolSize(Number(e.target.value))}
              className="max-w-full min-w-0 rounded-lg border border-slate-700 bg-[#090D16] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value={0.5}>0.50 SOL</option>
              <option value={1}>1.00 SOL</option>
              <option value={2}>2.00 SOL</option>
              <option value={5}>5.00 SOL</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => void fetchPnlLeaderboard(sortMetric, true, true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition-colors shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 bg-[#090D16] px-5 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 font-mono tabular-nums text-slate-300">
          <span>
            Tracked Whales:{' '}
            <strong className="text-slate-100">{aggregateStats.totalTracked}</strong>
          </span>
          <span>
            30D Profitable:{' '}
            <strong className="text-emerald-400">{aggregateStats.profitableCount}</strong>
          </span>
          <span>
            Total 30D PNL:{' '}
            <strong
              className={
                aggregateStats.total30dProfit >= 0 ? 'text-emerald-400' : 'text-red-400'
              }
            >
              {aggregateStats.total30dProfit >= 0 ? '+' : '-'}
              {formatCompactUsd(Math.abs(aggregateStats.total30dProfit))}
            </strong>
          </span>
          <span>
            Auto-Copy Active:{' '}
            <strong className="text-cyan-300">{aggregateStats.activeAutoCopyCount}</strong>
          </span>
        </div>
        {updatedAt && (
          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
            Live {new Date(updatedAt).toLocaleTimeString('en-US')}
          </span>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="border-b border-slate-800 bg-red-500/10 px-5 py-3 text-xs text-red-200"
        >
          {error}
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={`border-b border-slate-800 px-5 py-2.5 text-xs ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 text-emerald-200'
              : 'bg-red-500/10 text-red-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Ranked PNL Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-400">
              <th className="py-3 pl-5 pr-2">Rank</th>
              <th className="px-2 py-3">Whale Wallet</th>
              <th className="px-2 py-3 text-right">30-Day Profit (PNL)</th>
              <th className="px-2 py-3 text-right">Win-Rate &amp; Volume</th>
              <th className="px-2 py-3">Top Trades / Focus Assets</th>
              <th className="py-3 pl-2 pr-5 text-right">Auto-Copy Top Trades</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/75 text-xs">
            {loading && entries.length === 0 ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  <td colSpan={6} className="px-5 py-3.5">
                    <div className="h-8 w-full rounded bg-slate-800/40" />
                  </td>
                </tr>
              ))
            ) : visibleEntries.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-10 text-center text-xs text-slate-400">
                  No whales match the current PNL filter.
                </td>
              </tr>
            ) : (
              visibleEntries.map((entry, idx) => {
                const strat = strategyByWallet.get(entry.walletAddress);
                const isAutoCopyActive = Boolean(strat?.active);
                const isBusy = togglingWallet === entry.walletAddress;
                const pnlUsd = entry.pnl30dUsd ?? 0;
                const pnlPct = entry.pnl30dPct ?? entry.estimatedRoiPct ?? 0;
                const topTrade = entry.accumulatingAssets[0];
                const entryChainId = entry.chainId ?? topTrade?.chainId;
                const entryChainMeta = getPumpFunChainMeta(entryChainId, entry.walletAddress);
                const explorerLabel = getChainExplorerLabel(entryChainId, entry.walletAddress);
                const topTradeChainId = topTrade?.chainId ?? entryChainId;
                const topDexLabel = topTrade
                  ? getChainDexLabel(topTradeChainId, topTrade.mint)
                  : 'DEX';

                return (
                  <tr
                    key={entry.walletAddress}
                    className="hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="py-3.5 pl-5 pr-2 font-mono font-bold tabular-nums">
                      <span
                        className={
                          idx === 0
                            ? 'text-amber-400'
                            : idx === 1
                            ? 'text-slate-200'
                            : idx === 2
                            ? 'text-amber-600'
                            : 'text-slate-400'
                        }
                      >
                        #{idx + 1}
                      </span>
                    </td>

                    <td className="px-2 py-3.5">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <Wallet className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                          <span className="font-mono font-semibold text-slate-100">
                            {shortenAddress(entry.walletAddress, 6)}
                          </span>
                          <span
                            className={`rounded border px-1 py-0.5 font-mono text-[9px] font-semibold ${entryChainMeta.badgeClass}`}
                          >
                            {entryChainMeta.shortLabel}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyAddress(entry.walletAddress)}
                            title="Copy wallet address"
                            className="text-slate-500 hover:text-slate-200"
                          >
                            {copiedWallet === entry.walletAddress ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                          <a
                            href={buildChainExplorerAccountUrl(entry.walletAddress, entryChainId)}
                            target="_blank"
                            rel="noreferrer"
                            title={`View on ${explorerLabel}`}
                            className="text-slate-500 hover:text-white"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          {entry.trackRecordLabel}
                          {entry.isFollowed ? ' · Following' : ''}
                          {' · '}Portfolio {formatCompactUsd(entry.portfolioValueUsd)}
                        </p>
                      </div>
                    </td>

                    <td className="px-2 py-3.5 text-right font-mono tabular-nums">
                      <p
                        className={`text-sm font-bold ${
                          pnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {pnlUsd >= 0 ? '+' : '-'}
                        {formatCompactUsd(Math.abs(pnlUsd))}
                      </p>
                      <p
                        className={`text-[11px] ${
                          pnlPct >= 0 ? 'text-emerald-300' : 'text-red-400'
                        }`}
                      >
                        {pnlPct >= 0 ? '+' : ''}
                        {pnlPct.toFixed(1)}% (30D)
                      </p>
                    </td>

                    <td className="px-2 py-3.5 text-right font-mono tabular-nums">
                      <p className="font-semibold text-slate-100">{entry.winRatePct}% WR</p>
                      <p className="text-[11px] text-slate-400">
                        Vol {formatCompactUsd(entry.totalTradingVolumeUsd)}
                      </p>
                    </td>

                    <td className="px-2 py-3.5">
                      {entry.accumulatingAssets.length === 0 ? (
                        <span className="text-[11px] text-slate-500">
                          Portfolio rotation activity
                        </span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                          {entry.accumulatingAssets.slice(0, 3).map((asset, aIdx) => (
                            <button
                              key={`${asset.chainId || 'chain'}-${asset.mint.toLowerCase()}-${aIdx}`}
                              type="button"
                              onClick={() =>
                                onOpenChart({
                                  mint: asset.mint,
                                  pairAddress: asset.pairAddress,
                                  symbol: asset.symbol,
                                  name: asset.name,
                                  priceUsd: asset.priceUsd,
                                  url: asset.dexUrl,
                                  chainId: asset.chainId ?? entryChainId,
                                  target50Price: asset.priceUsd * 1.5,
                                  target2xPrice: asset.priceUsd * 2,
                                })
                              }
                              title={`Open ${asset.symbol} chart (${formatPrice(asset.priceUsd)})`}
                              className="inline-flex items-center gap-1 rounded border border-slate-800 bg-[#090D16] px-2 py-1 text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors tabular-nums whitespace-nowrap"
                            >
                              <BarChart2 className="h-3 w-3 text-slate-400" />
                              <span>{asset.symbol}</span>
                              <span
                                className={
                                  asset.priceChange1h >= 0
                                    ? 'text-emerald-400'
                                    : 'text-red-400'
                                }
                              >
                                {formatSignedPct(asset.priceChange1h)}
                              </span>
                            </button>
                          ))}
                          {topTrade && (
                            <>
                              <a
                                href={buildChainDexTradeUrl({
                                  action: 'buy',
                                  mint: topTrade.mint,
                                  pairAddress: topTrade.pairAddress,
                                  chainId: topTradeChainId,
                                  dexUrl: topTrade.dexUrl,
                                })}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={`Mirror ${topTrade.symbol} on ${topDexLabel}`}
                                className="inline-flex items-center gap-0.5 text-emerald-400 hover:text-emerald-300 hover:underline"
                              >
                                <span>{topDexLabel}</span>
                                <ArrowUpRight className="h-3 w-3" />
                              </a>
                              <a
                                href={buildPumpFunTradeUrl(topTrade.mint, topTradeChainId)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={`Trade ${topTrade.symbol} on Pump.fun`}
                                className="inline-flex items-center gap-0.5 text-cyan-300 hover:text-cyan-200 hover:underline"
                              >
                                <span>Pump.fun</span>
                                <ArrowUpRight className="h-3 w-3" />
                              </a>
                            </>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 pl-2 pr-5 text-right">
                      <div className="inline-flex items-center justify-end gap-2.5">
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums hidden sm:inline">
                          {isAutoCopyActive
                            ? `Active (${strat?.allocationSol ?? quickSolSize} SOL)`
                            : strat
                            ? 'Paused'
                            : `${quickSolSize} SOL`}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isAutoCopyActive}
                          aria-label={`Auto-Copy top trades for ${shortenAddress(entry.walletAddress, 4)}`}
                          disabled={isBusy}
                          onClick={() => void handleQuickToggleAutoCopy(entry)}
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50 ${
                            isAutoCopyActive
                              ? 'border-emerald-400 bg-emerald-500'
                              : 'border-slate-700 bg-slate-800'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                              isAutoCopyActive ? 'translate-x-5' : 'translate-x-1'
                            }`}
                          />
                        </button>
                        <TrendingUp
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isAutoCopyActive ? 'text-emerald-400' : 'text-slate-600'
                          }`}
                          aria-hidden="true"
                        />
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};
