import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Award,
  BarChart2,
  Check,
  Copy,
  ExternalLink,
  RefreshCw,
  TrendingUp,
  UserPlus,
  Wallet,
} from 'lucide-react';
import type {
  FollowedWhaleProfile,
  PumpFunChainId,
  WhaleLeaderboardAssetInsight,
  WhaleLeaderboardEntry,
  WhaleLeaderboardResponse,
} from '../types/solana';
import {
  buildChainExplorerAccountUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainExplorerLabel,
  getPumpFunChainMeta,
  getSessionAuthHeaders,
  isValidEvmAddress,
  shortenAddress,
} from '../utils/solanaWallet';

interface WhaleLeaderboardProps {
  selectedChain?: PumpFunChainId;
  followedWhales: FollowedWhaleProfile[];
  smartMoneyOnly?: boolean;
  onToggleSmartMoneyOnly?: (next: boolean) => void;
  onFollowWhale: (payload: {
    walletAddress: string;
    label?: string;
    chainId?: string;
    autoTelegramNotify?: boolean;
  }) => Promise<void>;
  onInspectAssetChart: (asset: {
    mint: string;
    pairAddress: string;
    symbol: string;
    name: string;
    priceUsd: number;
    dexUrl: string;
    chainId?: string;
  }) => void;
  onAddWatchlist: (mint: string) => void;
  refreshRateSec?: number;
  isAutoRefreshPaused?: boolean;
}

type LeaderboardSortMode = 'volume' | 'winrate';

export const WhaleLeaderboard: React.FC<WhaleLeaderboardProps> = ({
  selectedChain = 'all',
  followedWhales,
  smartMoneyOnly: controlledSmartMoneyOnly,
  onToggleSmartMoneyOnly,
  onFollowWhale,
  onInspectAssetChart,
  onAddWatchlist,
  refreshRateSec = 5,
  isAutoRefreshPaused = false,
}) => {
  const [sortBy, setSortBy] = useState<LeaderboardSortMode>('volume');
  const [localSmartMoneyOnly, setLocalSmartMoneyOnly] = useState(false);
  const smartMoneyOnly = controlledSmartMoneyOnly ?? localSmartMoneyOnly;
  const setSmartMoneyOnly = (next: boolean) => {
    if (onToggleSmartMoneyOnly) onToggleSmartMoneyOnly(next);
    else setLocalSmartMoneyOnly(next);
  };
  const [leaderboard, setLeaderboard] = useState<WhaleLeaderboardEntry[]>([]);
  const [topAssets, setTopAssets] = useState<WhaleLeaderboardAssetInsight[]>([]);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [followingWallet, setFollowingWallet] = useState<string | null>(null);
  const [copiedWallet, setCopiedWallet] = useState<string | null>(null);

  const visibleLeaderboard = smartMoneyOnly
    ? leaderboard.filter((entry) => entry.winRatePct > 70 && (entry.pnl30dUsd ?? 0) > 0)
    : leaderboard;

  const inFlightRef = useRef(false);

  const fetchLeaderboard = useCallback(
    async (mode: LeaderboardSortMode, showSpin = false, forceRefresh = false) => {
      if (inFlightRef.current && !showSpin && !forceRefresh) return;
      inFlightRef.current = true;
      if (showSpin) setLoading(true);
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
          throw new Error(err.error || 'Failed to load WhaleLeaderboard.');
        }
        const data = (await res.json()) as WhaleLeaderboardResponse;
        setLeaderboard(data.leaderboard ?? []);
        setTopAssets(data.topAccumulatedAssets ?? []);
        setUpdatedAt(data.updatedAt ?? null);
        setError(null);
      } catch (err) {
        if (showSpin) {
          setError(err instanceof Error ? err.message : 'Failed to load whale rankings.');
        }
      } finally {
        inFlightRef.current = false;
        if (showSpin) setLoading(false);
      }
    },
    [selectedChain]
  );

  useEffect(() => {
    void fetchLeaderboard(sortBy, true, false);
    if (isAutoRefreshPaused) return;
    const intervalMs = Math.max(8, refreshRateSec * 2) * 1000;
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchLeaderboard(sortBy, false, false);
    }, intervalMs);
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void fetchLeaderboard(sortBy, false, true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [fetchLeaderboard, sortBy, refreshRateSec, isAutoRefreshPaused]);

  const handleFollow = async (entry: WhaleLeaderboardEntry) => {
    setFollowingWallet(entry.walletAddress);
    try {
      await onFollowWhale({
        walletAddress: entry.walletAddress,
        label: `Leaderboard #${entry.rank} (${entry.winRatePct}% WR)`,
        chainId: entry.chainId,
        autoTelegramNotify: true,
      });
    } finally {
      setFollowingWallet(null);
    }
  };

  const handleCopy = async (walletAddress: string) => {
    try {
      await navigator.clipboard.writeText(walletAddress);
      setCopiedWallet(walletAddress);
      window.setTimeout(() => setCopiedWallet(null), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <section
      aria-label="WhaleLeaderboard Volume and Win-Rate Rankings"
      className="rounded-xl border border-slate-800 bg-[#0F1623] overflow-hidden"
    >
      {/* Header & Sort Controls */}
      <div className="flex flex-col gap-3 border-b border-slate-800 p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <Award className="mt-0.5 h-4 w-4 text-amber-400 shrink-0" />
            <h2 className="font-display text-base font-semibold leading-snug text-slate-100 text-balance">
              WhaleLeaderboard · Smart Money Volume &amp; Win-Rate Rankings
            </h2>
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
            Top whale wallets ranked by on-chain trading volume and estimated win rate, plus assets currently being accumulated
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          <button
            type="button"
            onClick={() => setSmartMoneyOnly(!smartMoneyOnly)}
            aria-pressed={smartMoneyOnly}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              smartMoneyOnly
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-slate-600 hover:text-slate-100'
            }`}
          >
            {smartMoneyOnly && <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />}
            <span>Smart Money (&gt;70% WR &amp; 30D PNL +)</span>
          </button>

          <div className="inline-flex flex-wrap max-w-full items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1">
            <button
              type="button"
              onClick={() => setSortBy('volume')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                sortBy === 'volume'
                  ? 'bg-slate-800 text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Trading Volume
            </button>
            <button
              type="button"
              onClick={() => setSortBy('winrate')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                sortBy === 'winrate'
                  ? 'bg-slate-800 text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Win-Rate (%)
            </button>
          </div>

          <button
            type="button"
            onClick={() => void fetchLeaderboard(sortBy, true, true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition-colors shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="border-b border-slate-800 bg-red-500/10 px-5 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Top Whale Accumulation Asset Insights Strip */}
      <div className="border-b border-slate-800 bg-[#090D16] px-5 py-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            <h3 className="text-xs font-semibold text-slate-200">
              Top Whale Accumulation Asset Insights
            </h3>
          </div>
          {updatedAt && (
            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
              Synced {new Date(updatedAt).toLocaleTimeString('en-US')}
            </span>
          )}
        </div>

        {loading && topAssets.length === 0 ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="h-16 rounded-lg bg-slate-800/40 animate-pulse" />
            ))}
          </div>
        ) : topAssets.length === 0 ? (
          <p className="text-xs text-slate-500">
            No consensus asset accumulation across top whales in the latest window yet.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {topAssets.slice(0, 6).map((asset) => {
              const assetChainMeta = getPumpFunChainMeta(asset.chainId, asset.mint);
              return (
              <div
                key={`${asset.chainId || 'sol'}-${asset.mint}`}
                className="flex flex-col justify-between gap-2.5 rounded-lg border border-slate-800/90 bg-[#0F1623] px-3.5 py-3 text-xs min-w-0"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span translate="no" className="notranslate font-semibold text-sm text-slate-100 whitespace-nowrap shrink-0">
                      {asset.symbol}
                    </span>
                    <span
                      translate="no"
                      className={`notranslate rounded border px-1 py-0.5 font-mono text-[9px] font-semibold whitespace-nowrap shrink-0 ${assetChainMeta.badgeClass}`}
                    >
                      {assetChainMeta.shortLabel}
                    </span>
                    {asset.name && asset.name.trim().toLowerCase() !== asset.symbol.trim().toLowerCase() && (
                      <span translate="no" className="notranslate text-[11px] text-slate-400 truncate min-w-0">
                        {asset.name}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                    <span className="text-emerald-400 whitespace-nowrap">
                      {asset.accumulatingWhaleCount} whale
                    </span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="whitespace-nowrap">WR {asset.avgWinRatePct}%</span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="text-emerald-300 whitespace-nowrap">
                      Net +{formatCompactUsd(asset.totalNetBuyUsd)}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-slate-400 tabular-nums truncate">
                    {formatPrice(asset.priceUsd)} (
                    <span className={asset.priceChange1h >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                      {formatSignedPct(asset.priceChange1h)} 1h
                    </span>
                    )
                  </p>
                </div>

                <div className="flex items-center gap-1.5 pt-1 border-t border-slate-800/70">
                  <button
                    type="button"
                    onClick={() =>
                      onInspectAssetChart({
                        mint: asset.mint,
                        pairAddress: asset.pairAddress,
                        symbol: asset.symbol,
                        name: asset.name,
                        priceUsd: asset.priceUsd,
                        dexUrl: asset.dexUrl,
                        chainId: asset.chainId,
                      })
                    }
                    title={`Open ${asset.symbol} chart`}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors whitespace-nowrap"
                  >
                    <BarChart2 className="h-3 w-3 shrink-0" />
                    <span>Chart</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddWatchlist(asset.mint)}
                    title={`Add ${asset.symbol} to Watchlist`}
                    className="rounded border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap"
                  >
                    + Watch
                  </button>
                </div>
              </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Leaderboard Ranking Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-400">
              <th className="py-3 pl-5 pr-2">Rank</th>
              <th className="px-2 py-3">Whale Wallet</th>
              <th className="px-2 py-3 text-right">Trading Volume</th>
              <th className="px-2 py-3 text-right">Win-Rate &amp; 30D PNL</th>
              <th className="px-2 py-3 text-right">Portfolio Value</th>
              <th className="px-2 py-3">Accumulated Assets</th>
              <th className="py-3 pl-2 pr-5 text-right">Follow (Web &amp; TG)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70 text-xs">
            {loading && leaderboard.length === 0 ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  <td colSpan={7} className="px-5 py-3.5">
                    <div className="h-7 w-full rounded bg-slate-800/40 animate-pulse" />
                  </td>
                </tr>
              ))
            ) : visibleLeaderboard.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-5 py-10 text-center text-xs text-slate-400 space-y-2">
                  <p>
                    {smartMoneyOnly
                      ? 'No whales in the current ranking meet the >70% Win-Rate and positive 30-day PNL criteria.'
                      : 'No aggregated whale transaction data is available for ranking right now.'}
                  </p>
                  {smartMoneyOnly && (
                    <button
                      type="button"
                      onClick={() => setSmartMoneyOnly(false)}
                      className="inline-flex items-center rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white"
                    >
                      Show All Whales
                    </button>
                  )}
                </td>
              </tr>
            ) : (
              visibleLeaderboard.map((entry) => {
                const isFollowed = followedWhales.some(
                  (fw) => fw.walletAddress === entry.walletAddress
                );
                const isFollowingThis = followingWallet === entry.walletAddress;
                const entryChainMeta = getPumpFunChainMeta(
                  entry.chainId ?? entry.accumulatingAssets[0]?.chainId,
                  entry.walletAddress
                );
                const explorerLabel = getChainExplorerLabel(
                  entry.chainId ?? entry.accumulatingAssets[0]?.chainId,
                  entry.walletAddress
                );
                const isEvm = isValidEvmAddress(entry.walletAddress);

                return (
                  <tr
                    key={entry.walletAddress}
                    className="hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="py-3 pl-5 pr-2 font-mono font-bold tabular-nums">
                      <span
                        className={
                          entry.rank === 1
                            ? 'text-amber-400'
                            : entry.rank === 2
                            ? 'text-slate-200'
                            : entry.rank === 3
                            ? 'text-amber-600'
                            : 'text-slate-400'
                        }
                      >
                        #{entry.rank}
                      </span>
                    </td>

                    <td className="px-2 py-3">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <Wallet className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                          <span translate="no" className="notranslate font-mono font-semibold text-slate-100">
                            {shortenAddress(entry.walletAddress, 6)}
                          </span>
                          <span
                            translate="no"
                            className={`notranslate rounded border px-1 py-0.5 font-mono text-[9px] font-semibold ${entryChainMeta.badgeClass}`}
                          >
                            {entryChainMeta.shortLabel}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopy(entry.walletAddress)}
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
                            href={buildChainExplorerAccountUrl(
                              entry.walletAddress,
                              entry.chainId ?? entry.accumulatingAssets[0]?.chainId
                            )}
                            target="_blank"
                            rel="noreferrer"
                            title={`View on ${explorerLabel}`}
                            className="text-slate-500 hover:text-white"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          {entry.trackRecordLabel} · Score {entry.trackRecordScore}/100
                        </p>
                      </div>
                    </td>

                    <td className="px-2 py-3 text-right font-mono tabular-nums">
                      <p className="font-semibold text-slate-100">
                        {formatCompactUsd(entry.totalTradingVolumeUsd)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {entry.buyTradesCount}B / {entry.sellTradesCount}S · Net{' '}
                        <span className={entry.netBuyUsd >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                          {entry.netBuyUsd >= 0 ? '+' : '-'}
                          {formatCompactUsd(Math.abs(entry.netBuyUsd))}
                        </span>
                      </p>
                    </td>

                    <td className="px-2 py-3 text-right font-mono tabular-nums">
                      <p className="font-semibold text-emerald-400">{entry.winRatePct}% WR</p>
                      <p
                        className={`text-[11px] ${
                          (entry.pnl30dUsd ?? 0) >= 0 ? 'text-emerald-300' : 'text-red-400'
                        }`}
                      >
                        30D:{' '}
                        {(entry.pnl30dUsd ?? 0) >= 0 ? '+' : '-'}
                        {formatCompactUsd(Math.abs(entry.pnl30dUsd ?? 0))} (
                        {(entry.pnl30dPct ?? entry.estimatedRoiPct) >= 0 ? '+' : ''}
                        {entry.pnl30dPct ?? entry.estimatedRoiPct}%)
                      </p>
                    </td>

                    <td className="px-2 py-3 text-right font-mono tabular-nums">
                      <p className="font-medium text-slate-200">
                        {formatCompactUsd(entry.portfolioValueUsd)}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {isEvm
                          ? `EVM · ${entryChainMeta.label}`
                          : `${entry.solBalance.toFixed(2)} SOL`}
                      </p>
                    </td>

                    <td className="px-2 py-3">
                      {entry.accumulatingAssets.length === 0 ? (
                        <span className="text-[11px] text-slate-500">Fast rotation</span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px]">
                          {entry.accumulatingAssets.slice(0, 3).map((asset, aIdx) => (
                            <button
                              key={`${asset.chainId || 'chain'}-${asset.mint.toLowerCase()}-${aIdx}`}
                              type="button"
                              onClick={() =>
                                onInspectAssetChart({
                                  mint: asset.mint,
                                  pairAddress: asset.pairAddress,
                                  symbol: asset.symbol,
                                  name: asset.name,
                                  priceUsd: asset.priceUsd,
                                  dexUrl: asset.dexUrl,
                                  chainId: asset.chainId ?? entry.chainId,
                                })
                              }
                              className="inline-flex items-center gap-0.5 text-emerald-300 hover:text-emerald-200 hover:underline tabular-nums whitespace-nowrap"
                            >
                              <span translate="no" className="notranslate">
                                {asset.symbol} (+{formatCompactUsd(asset.netBuyUsd)})
                              </span>
                              <ArrowUpRight className="h-3 w-3 shrink-0" />
                            </button>
                          ))}
                        </div>
                      )}
                    </td>

                    <td className="py-3 pl-2 pr-5 text-right">
                      <button
                        type="button"
                        disabled={isFollowingThis}
                        onClick={() => void handleFollow(entry)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                          isFollowed
                            ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                            : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                        }`}
                      >
                        <UserPlus className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {isFollowingThis
                            ? 'Saving...'
                            : isFollowed
                            ? 'Following (TG) ✓'
                            : 'Follow Whale'}
                        </span>
                      </button>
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
