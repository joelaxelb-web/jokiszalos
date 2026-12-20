import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Clock,
  ExternalLink,
  RefreshCw,
  Users,
  Zap,
} from 'lucide-react';
import type {
  FollowedWhaleLiveActivityItem,
  FollowedWhaleProfile,
} from '../types/solana';
import {
  buildChainDexTradeUrl,
  buildChainExplorerTxUrl,
  buildPumpFunTradeUrl,
  formatCompactUsd,
  getChainDexLabel,
  getPumpFunChainMeta,
  getSessionAuthHeaders,
  isValidEvmAddress,
  shortenAddress,
} from '../utils/solanaWallet';

interface WhaleActivityLogCardProps {
  followedWhales: FollowedWhaleProfile[];
  onOpenWhaleRadar: () => void;
  onInspectMint?: (mint: string) => void;
}

type ActivitySideFilter = 'all' | 'early' | 'buy' | 'sell';

function normalizeActionSide(
  item: Pick<FollowedWhaleLiveActivityItem, 'tradeSide' | 'actionLabel'>
): 'buy' | 'sell' | 'transfer' {
  if (item.tradeSide === 'buy' || item.tradeSide === 'sell') {
    return item.tradeSide;
  }
  const lower = (item.actionLabel || '').toLowerCase();
  if (lower.includes('beli') || lower.includes('buy') || lower.includes('akumulasi')) {
    return 'buy';
  }
  if (lower.includes('jual') || lower.includes('sell') || lower.includes('distribusi')) {
    return 'sell';
  }
  return 'transfer';
}

function getBuyEntryInfo(item: FollowedWhaleLiveActivityItem): {
  buyCount: number | null;
  isEarly: boolean;
  isPastEarly: boolean;
} {
  if (normalizeActionSide(item) !== 'buy') {
    return { buyCount: null, isEarly: false, isPastEarly: false };
  }
  const count =
    typeof item.coinBuyCount === 'number' && item.coinBuyCount >= 1
      ? item.coinBuyCount
      : null;
  if (
    item.entryStage === 'past_early' ||
    item.isEarlyBuy === false ||
    (count !== null && count > 3)
  ) {
    return { buyCount: count, isEarly: false, isPastEarly: true };
  }
  if (
    item.entryStage === 'early' ||
    item.isEarlyBuy === true ||
    (count !== null && count <= 3)
  ) {
    return { buyCount: count ?? 1, isEarly: true, isPastEarly: false };
  }
  return { buyCount: null, isEarly: false, isPastEarly: false };
}

function formatSupplyPct(pct?: number): string {
  if (typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0) return '--';
  if (pct === 0) return '0%';
  if (pct < 0.0001) return '<0.0001%';
  if (pct < 0.01) return `${pct.toFixed(4)}%`;
  if (pct < 1) return `${pct.toFixed(3)}%`;
  return `${pct.toFixed(2)}%`;
}

function formatExactTokenAmount(amount?: number): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return '--';
  if (amount === 0) return '0';
  if (amount >= 1000) {
    return amount.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  if (amount >= 1) {
    return amount.toLocaleString('en-US', { maximumFractionDigits: 4 });
  }
  return amount.toLocaleString('en-US', { maximumFractionDigits: 6 });
}

function getDisplayCoinName(tx: FollowedWhaleLiveActivityItem): string | null {
  const name = tx.coinName?.trim();
  if (!name || name === 'SPL Token' || name === 'ERC20' || name === 'TOKEN') return null;
  if (name.includes('...') || name.endsWith('..')) return null;
  return name;
}

function getDisplayCoinSymbol(tx: FollowedWhaleLiveActivityItem, fallbackSymbol: string): string {
  const sym = tx.coinSymbol?.trim();
  if (!sym || sym === 'ERC20' || sym === 'TOKEN' || sym.includes('...') || sym.endsWith('..')) {
    return fallbackSymbol;
  }
  return sym;
}

export const WhaleActivityLogCard: React.FC<WhaleActivityLogCardProps> = React.memo(({
  followedWhales,
  onOpenWhaleRadar,
  onInspectMint,
}) => {
  const [liveActivities, setLiveActivities] = useState<FollowedWhaleLiveActivityItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [sideFilter, setSideFilter] = useState<ActivitySideFilter>('all');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const fetchActivities = useCallback(async (forceRefresh = false) => {
    if (inFlightRef.current && !forceRefresh) return;
    inFlightRef.current = true;
    if (forceRefresh) setLoading(true);
    try {
      const url = `/api/whales/follow/activity${forceRefresh ? '?refresh=1' : ''}`;
      const res = await fetch(url, {
        credentials: 'same-origin',
        headers: getSessionAuthHeaders(),
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        activities?: FollowedWhaleLiveActivityItem[];
        updatedAt?: string;
      };
      if (Array.isArray(json.activities)) {
        setLiveActivities(json.activities);
      }
      if (json.updatedAt) {
        setLastSyncedAt(json.updatedAt);
      }
    } catch {
      // Keep derived state from followedWhales if polling hiccups
    } finally {
      inFlightRef.current = false;
      if (forceRefresh) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (followedWhales.length === 0) {
      setLiveActivities([]);
      return;
    }
    void fetchActivities(false);
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchActivities(false);
    }, 5_000);
    return () => window.clearInterval(interval);
  }, [fetchActivities, followedWhales.length]);

  // Combine inline followedWhales.recentActivities with live RPC activities, annotate Early (<=3 buys) vs Past Early (>3), newest first
  const mergedActivities = useMemo<FollowedWhaleLiveActivityItem[]>(() => {
    const map = new Map<string, FollowedWhaleLiveActivityItem>();

    for (const whale of followedWhales) {
      for (const tx of whale.recentActivities ?? []) {
        const key = `${whale.walletAddress.toLowerCase()}:${tx.signature}`;
        map.set(key, {
          ...tx,
          id: key,
          walletId: whale.id,
          walletAddress: whale.walletAddress,
          walletLabel: whale.label,
          chainId: tx.chainId ?? whale.chainId,
        });
      }
    }

    for (const item of liveActivities) {
      const key = `${item.walletAddress.toLowerCase()}:${item.signature}`;
      const existing = map.get(key);
      map.set(key, {
        ...existing,
        ...item,
        coinName: item.coinName ?? existing?.coinName,
        coinSymbol: item.coinSymbol ?? existing?.coinSymbol,
        totalSupply: item.totalSupply ?? existing?.totalSupply,
        supplySharePct: item.supplySharePct ?? existing?.supplySharePct,
        remainingTokenAmount: item.remainingTokenAmount ?? existing?.remainingTokenAmount,
        remainingSupplyPct: item.remainingSupplyPct ?? existing?.remainingSupplyPct,
        preTradeTokenAmount: item.preTradeTokenAmount ?? existing?.preTradeTokenAmount,
        postTradeTokenAmount: item.postTradeTokenAmount ?? existing?.postTradeTokenAmount,
        soldPortionPct: item.soldPortionPct ?? existing?.soldPortionPct,
        isSignificantDump: item.isSignificantDump ?? existing?.isSignificantDump,
        coinBuyCount: item.coinBuyCount ?? existing?.coinBuyCount,
        isEarlyBuy: item.isEarlyBuy ?? existing?.isEarlyBuy,
        entryStage: item.entryStage ?? existing?.entryStage,
      });
    }

    const chronological = Array.from(map.values()).sort(
      (a, b) => (Date.parse(a.timestamp) || 0) - (Date.parse(b.timestamp) || 0)
    );
    const buyCounter = new Map<string, number>();

    const annotated = chronological.map((item) => {
      if (normalizeActionSide(item) !== 'buy') return item;
      const tokenKey = (item.coinMint || item.coinSymbol || '').trim().toLowerCase();
      if (!tokenKey) return item;
      const counterKey = `${item.walletAddress.toLowerCase()}::${tokenKey}`;
      const nextSeq = (buyCounter.get(counterKey) ?? 0) + 1;
      buyCounter.set(counterKey, nextSeq);

      const buyCount =
        typeof item.coinBuyCount === 'number' && item.coinBuyCount >= 1
          ? Math.max(item.coinBuyCount, nextSeq)
          : nextSeq;
      const isEarlyBuy = buyCount <= 3;
      return {
        ...item,
        coinBuyCount: buyCount,
        isEarlyBuy,
        entryStage: (isEarlyBuy ? 'early' : 'past_early') as 'early' | 'past_early',
      };
    });

    return annotated.sort(
      (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0)
    );
  }, [followedWhales, liveActivities]);

  // Last 10 transactions (optionally filtered by Early / Buy / Sell)
  const visibleTransactions = useMemo(() => {
    const filtered = mergedActivities.filter((item) => {
      if (sideFilter === 'all') return true;
      if (sideFilter === 'early') return getBuyEntryInfo(item).isEarly;
      return normalizeActionSide(item) === sideFilter;
    });
    return filtered.slice(0, 10);
  }, [mergedActivities, sideFilter]);

  const counts = useMemo(() => {
    let early = 0;
    let buy = 0;
    let sell = 0;
    for (const item of mergedActivities) {
      const side = normalizeActionSide(item);
      if (side === 'buy') {
        buy += 1;
        if (getBuyEntryInfo(item).isEarly) early += 1;
      } else if (side === 'sell') {
        sell += 1;
      }
    }
    return { total: mergedActivities.length, early, buy, sell };
  }, [mergedActivities]);

  return (
    <section
      aria-label="Whale Activity Log"
      className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-400 shrink-0" />
            <h2 className="font-display text-base font-bold text-slate-50">
              Whale Activity Log
            </h2>
            <span className="rounded border border-slate-700 bg-[#090D16] px-2 py-0.5 font-mono text-[11px] text-slate-300 tabular-nums">
              {followedWhales.length} Followed Whales
            </span>
            <span className="inline-flex items-center gap-1.5 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>LIVE · 5s Auto-RPC</span>
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Live multi-chain RPC activity from your <code className="font-mono text-slate-300">followedWhales</code> list ·{' '}
            <span className="text-emerald-300 font-medium">Early ≤3 buys</span> vs <span className="text-amber-300 font-medium">Past Early (4th+ buy)</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Side Filter Tabs */}
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-0.5">
            <button
              type="button"
              onClick={() => setSideFilter('all')}
              className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                sideFilter === 'all'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              All ({counts.total})
            </button>
            <button
              type="button"
              onClick={() => setSideFilter('early')}
              className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                sideFilter === 'early'
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/50'
                  : 'text-slate-400 hover:text-emerald-300'
              }`}
            >
              Early ≤3 ({counts.early})
            </button>
            <button
              type="button"
              onClick={() => setSideFilter('buy')}
              className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                sideFilter === 'buy'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400 hover:text-emerald-300'
              }`}
            >
              Buy ({counts.buy})
            </button>
            <button
              type="button"
              onClick={() => setSideFilter('sell')}
              className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                sideFilter === 'sell'
                  ? 'bg-red-500/20 text-red-300'
                  : 'text-slate-400 hover:text-red-300'
              }`}
            >
              Sell ({counts.sell})
            </button>
          </div>

          <button
            type="button"
            onClick={() => void fetchActivities(true)}
            disabled={loading || followedWhales.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#090D16] px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={onOpenWhaleRadar}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white"
          >
            <Users className="h-3.5 w-3.5 text-cyan-400" />
            <span>Manage Whales</span>
          </button>
        </div>
      </div>

      {/* Body */}
      {followedWhales.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-800 bg-[#090D16] px-6 py-8 text-center">
          <Users className="h-6 w-6 text-slate-500" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-200">
              No followed whales yet
            </p>
            <p className="text-xs text-slate-400 max-w-md">
              Click Follow on any whale wallet in Whale Radar to track their latest 10 Buy/Sell transactions live on your dashboard.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenWhaleRadar}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors"
          >
            Open Whale Radar
          </button>
        </div>
      ) : visibleTransactions.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#090D16] px-5 py-6 text-center text-xs text-slate-400">
          {sideFilter === 'all'
            ? 'Waiting for the latest on-chain transactions from followed whales...'
            : sideFilter === 'early'
            ? 'No early-stage whale buys (1st–3rd buy on a coin) found in the latest log yet.'
            : `No ${sideFilter.toUpperCase()} transactions found in the latest log yet.`}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#090D16]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Entry Stage</th>
                <th className="px-4 py-2.5">Whale</th>
                <th className="px-4 py-2.5">Token / Coin</th>
                <th className="px-4 py-2.5 text-right">Supply % &amp; Holdings</th>
                <th className="px-4 py-2.5 text-right">Est. Value</th>
                <th className="px-4 py-2.5 text-right">Native Delta</th>
                <th className="px-4 py-2.5 text-right">Time</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {visibleTransactions.map((tx) => {
                const side = normalizeActionSide(tx);
                const isBuy = side === 'buy';
                const isSell = side === 'sell';
                const entryInfo = getBuyEntryInfo(tx);
                const txChain = getPumpFunChainMeta(tx.chainId, tx.coinMint || tx.walletAddress);
                const dexLabel = tx.coinMint ? getChainDexLabel(tx.chainId, tx.coinMint) : 'DEX';
                const timeStr = tx.timestamp
                  ? new Date(tx.timestamp).toLocaleTimeString('en-US', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })
                  : '--:--';

                return (
                  <tr
                    key={`${tx.walletAddress}-${tx.signature}`}
                    className={`transition-colors ${
                      entryInfo.isEarly
                        ? 'bg-emerald-500/[0.07] hover:bg-emerald-500/[0.11]'
                        : isSell && tx.isSignificantDump
                        ? 'bg-red-500/[0.07] hover:bg-red-500/[0.11]'
                        : isSell
                        ? 'bg-red-500/[0.03] hover:bg-red-500/[0.06]'
                        : 'hover:bg-slate-800/30'
                    }`}
                  >
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {isBuy ? (
                        <span className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
                          <ArrowUpRight className="h-3 w-3" />
                          <span>Buy</span>
                        </span>
                      ) : isSell ? (
                        <span className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-red-300">
                          <ArrowDownRight className="h-3 w-3" />
                          <span>Sell</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/70 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-300">
                          <span>Transfer</span>
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {entryInfo.isEarly ? (
                        <span className="inline-flex items-center gap-1 rounded border border-emerald-400/70 bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-200 shadow-[0_0_10px_rgba(16,185,129,0.2)]">
                          <Zap className="h-3 w-3 text-emerald-300" />
                          <span>EARLY · #{entryInfo.buyCount ?? 1}/3</span>
                        </span>
                      ) : entryInfo.isPastEarly ? (
                        <span className="inline-flex items-center gap-1 rounded border border-amber-500/45 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                          <Clock className="h-3 w-3" />
                          <span>PAST EARLY · #{entryInfo.buyCount ?? 4} (Late)</span>
                        </span>
                      ) : isSell ? (
                        <span className="font-mono text-[10px] text-red-300/85">
                          Exit / Sell
                        </span>
                      ) : (
                        <span className="font-mono text-[10px] text-slate-500">--</span>
                      )}
                    </td>

                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <div className="font-medium text-slate-100">
                        {tx.walletLabel || 'Tracked Whale'}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {shortenAddress(tx.walletAddress)}
                      </div>
                    </td>

                    <td className="px-4 py-2.5 min-w-[210px] max-w-[260px]">
                      {(() => {
                        const displayName = getDisplayCoinName(tx);
                        const displaySym = getDisplayCoinSymbol(tx, txChain.nativeSymbol);
                        const headline = displayName || displaySym;
                        const showTickerSeparate =
                          Boolean(displayName) &&
                          displayName!.toLowerCase() !== displaySym.toLowerCase();
                        return (
                          <div className="space-y-0.5">
                            <div
                              className="text-xs font-semibold text-slate-50 truncate max-w-[235px]"
                              title={displayName || displaySym}
                            >
                              {headline}
                            </div>
                            <div className="flex items-center gap-1.5 flex-nowrap">
                              {showTickerSeparate && (
                                <span className="font-mono text-[10px] font-semibold text-slate-300 whitespace-nowrap">
                                  ${displaySym}
                                </span>
                              )}
                              <span
                                className={`rounded border px-1 py-0.5 font-mono text-[9px] font-semibold whitespace-nowrap shrink-0 ${txChain.badgeClass}`}
                              >
                                {txChain.shortLabel}
                              </span>
                              {tx.coinMint && onInspectMint && (
                                <button
                                  type="button"
                                  onClick={() => onInspectMint(tx.coinMint as string)}
                                  className="rounded border border-slate-700 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300 hover:border-cyan-500/50 whitespace-nowrap shrink-0"
                                >
                                  Scan
                                </button>
                              )}
                            </div>
                            {tx.coinMint && (
                              <div className="font-mono text-[10px] text-slate-500">
                                {shortenAddress(tx.coinMint)}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </td>

                    <td className="px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      {(() => {
                        const displaySym = getDisplayCoinSymbol(tx, txChain.nativeSymbol);
                        const remBal = tx.remainingTokenAmount ?? tx.postTradeTokenAmount;
                        const hasRemBal = typeof remBal === 'number' && Number.isFinite(remBal) && remBal >= 0;
                        const isFullExit =
                          isSell &&
                          ((hasRemBal && remBal <= 0.000001) ||
                            (typeof tx.soldPortionPct === 'number' && tx.soldPortionPct >= 99.5));
                        if (isBuy) {
                          return (
                            <div className="space-y-0.5">
                              <div className="font-semibold text-emerald-300">
                                {typeof tx.supplySharePct === 'number'
                                  ? `+${formatSupplyPct(tx.supplySharePct)} supply`
                                  : tx.tokenAmount && tx.tokenAmount > 0
                                  ? `+${formatExactTokenAmount(tx.tokenAmount)} ${displaySym}`
                                  : '--'}
                              </div>
                              {tx.tokenAmount && tx.tokenAmount > 0 && (
                                <div className="text-[10px] text-slate-300">
                                  +{formatExactTokenAmount(tx.tokenAmount)} {displaySym}
                                </div>
                              )}
                              {hasRemBal && (
                                <div className="text-[10px] text-slate-400">
                                  Hold:{' '}
                                  <span className="text-slate-200 font-medium">
                                    {typeof tx.remainingSupplyPct === 'number'
                                      ? `${formatSupplyPct(tx.remainingSupplyPct)} supply`
                                      : `${formatExactTokenAmount(remBal)} ${displaySym}`}
                                  </span>
                                  {typeof tx.remainingSupplyPct === 'number' && (
                                    <span> · {formatExactTokenAmount(remBal)}</span>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        }
                        if (isSell) {
                          return (
                            <div className="space-y-0.5">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {isFullExit ? (
                                  <span className="rounded border border-red-500/60 bg-red-500/20 px-1.5 py-0.5 text-[9px] font-bold text-red-200">
                                    100% EXIT
                                  </span>
                                ) : typeof tx.soldPortionPct === 'number' && tx.soldPortionPct > 0 ? (
                                  <span
                                    className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold ${
                                      tx.isSignificantDump
                                        ? 'border-red-500/50 bg-red-500/15 text-red-200'
                                        : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                                    }`}
                                  >
                                    -{tx.soldPortionPct.toFixed(tx.soldPortionPct >= 10 ? 0 : 1)}% pos
                                  </span>
                                ) : null}
                                <span className="font-semibold text-red-300">
                                  {typeof tx.supplySharePct === 'number'
                                    ? `-${formatSupplyPct(tx.supplySharePct)} supply`
                                    : tx.tokenAmount && tx.tokenAmount > 0
                                    ? `-${formatExactTokenAmount(tx.tokenAmount)} ${displaySym}`
                                    : '--'}
                                </span>
                              </div>
                              {tx.tokenAmount && tx.tokenAmount > 0 && (
                                <div className="text-[10px] text-slate-300">
                                  -{formatExactTokenAmount(tx.tokenAmount)} {displaySym}
                                </div>
                              )}
                              {hasRemBal ? (
                                <div className={`text-[10px] ${isFullExit ? 'text-red-300 font-semibold' : 'text-amber-200/95'}`}>
                                  Sisa:{' '}
                                  <span className="font-semibold">
                                    {typeof tx.remainingSupplyPct === 'number'
                                      ? `${formatSupplyPct(tx.remainingSupplyPct)} supply`
                                      : isFullExit
                                      ? '0% supply'
                                      : typeof tx.soldPortionPct === 'number'
                                      ? `${Math.max(0, 100 - tx.soldPortionPct).toFixed(1)}% pos`
                                      : 'Held'}
                                  </span>{' '}
                                  ·{' '}
                                  <span className="text-slate-100">
                                    {formatExactTokenAmount(remBal)} {displaySym}
                                  </span>
                                </div>
                              ) : (
                                <div className="text-[10px] text-slate-500">Sisa: --</div>
                              )}
                            </div>
                          );
                        }
                        return (
                          <div className="space-y-0.5 text-slate-400">
                            <div>
                              {typeof tx.supplySharePct === 'number'
                                ? `${formatSupplyPct(tx.supplySharePct)} supply`
                                : '--'}
                            </div>
                            {tx.tokenAmount && tx.tokenAmount > 0 && (
                              <div className="text-[10px] text-slate-500">
                                {formatExactTokenAmount(tx.tokenAmount)} {displaySym}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </td>

                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                      {tx.estimatedUsd && tx.estimatedUsd > 0
                        ? formatCompactUsd(tx.estimatedUsd)
                        : tx.tokenAmount
                        ? `${formatExactTokenAmount(tx.tokenAmount)} ${tx.coinSymbol || ''}`
                        : '--'}
                    </td>

                    <td
                      className={`px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                        tx.solDelta >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {isValidEvmAddress(tx.walletAddress) && tx.solDelta === 0
                        ? '--'
                        : `${tx.solDelta >= 0 ? '+' : ''}${tx.solDelta.toFixed(3)} ${txChain.nativeSymbol}`}
                    </td>

                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {timeStr}
                    </td>

                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {tx.coinMint && (
                          <>
                            <a
                              href={buildChainDexTradeUrl({
                                action: 'buy',
                                mint: tx.coinMint,
                                chainId: tx.chainId,
                              })}
                              target="_blank"
                              rel="noreferrer"
                              title={`Trade ${tx.coinSymbol || 'token'} on ${dexLabel}`}
                              className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 font-mono text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                            >
                              <span>Buy ({dexLabel})</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                            <a
                              href={buildPumpFunTradeUrl(tx.coinMint, tx.chainId)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 font-mono text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20"
                            >
                              <span>Pump</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </>
                        )}
                        <a
                          href={
                            tx.explorerUrl ||
                            buildChainExplorerTxUrl(tx.signature, tx.chainId)
                          }
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 font-mono text-[11px] text-slate-300 hover:text-white"
                        >
                          <span>Tx</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {lastSyncedAt && followedWhales.length > 0 && (
        <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
          <span>Showing {visibleTransactions.length} of up to 10 recent transactions</span>
          <span>
            Synced: {new Date(lastSyncedAt).toLocaleTimeString('en-US')}
          </span>
        </div>
      )}
    </section>
  );
});
