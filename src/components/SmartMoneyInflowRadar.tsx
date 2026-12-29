import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Radar, TrendingUp } from 'lucide-react';
import type { EarlyWhaleEntryCoin } from '../types/solana';
import { formatCompactUsd, formatSignedPct, getPumpFunChainMeta } from '../utils/solanaWallet';
import { isTokenStrictlySlBanned } from '../utils/systemBrain';

interface SmartMoneyInflowRadarProps {
  coins: EarlyWhaleEntryCoin[];
  onInspectCoin?: (coin: EarlyWhaleEntryCoin) => void;
}

interface ChainInflowRow {
  chainId: string;
  label: string;
  badgeClass: string;
  tokenCount: number;
  inflowUsd: number;
  volume1hUsd: number;
  avgBuyRatio: number;
  avgMove5m: number;
  pressureScore: number; // 0..100
  topCoin: EarlyWhaleEntryCoin | null;
}

export const SmartMoneyInflowRadar: React.FC<SmartMoneyInflowRadarProps> = React.memo(
  ({ coins, onInspectCoin }) => {
    const [expanded, setExpanded] = useState(true);

    const rows = useMemo<ChainInflowRow[]>(() => {
      const safeCoins = coins.filter(
        (c) =>
          c &&
          c.mint &&
          !isTokenStrictlySlBanned({
            mint: c.mint,
            pairAddress: c.pairAddress,
            symbol: c.symbol,
            chainId: c.chainId,
            marketCap: c.marketCap,
          })
      );
      const map = new Map<
        string,
        {
          label: string;
          badgeClass: string;
          items: EarlyWhaleEntryCoin[];
          inflowUsd: number;
          volume1hUsd: number;
          buySum: number;
          buyCount: number;
          moveSum: number;
          moveCount: number;
          topCoin: EarlyWhaleEntryCoin | null;
          topAccum: number;
        }
      >();

      for (const coin of safeCoins) {
        const meta = getPumpFunChainMeta(coin.chainId, coin.mint);
        const accum =
          coin.accumulatedByWhale?.totalAccumulatedUsd ??
          coin.accumulatedByWhale?.accumulatedUsd ??
          0;
        const vol1h = Number.isFinite(coin.volume1h) ? coin.volume1h : 0;
        let bucket = map.get(meta.id);
        if (!bucket) {
          bucket = {
            label: meta.shortLabel,
            badgeClass: meta.badgeClass,
            items: [],
            inflowUsd: 0,
            volume1hUsd: 0,
            buySum: 0,
            buyCount: 0,
            moveSum: 0,
            moveCount: 0,
            topCoin: null,
            topAccum: -1,
          };
          map.set(meta.id, bucket);
        }
        bucket.items.push(coin);
        bucket.inflowUsd += Math.max(0, accum);
        bucket.volume1hUsd += Math.max(0, vol1h);
        if (typeof coin.buyRatio5m === 'number' && Number.isFinite(coin.buyRatio5m)) {
          bucket.buySum += coin.buyRatio5m;
          bucket.buyCount += 1;
        }
        if (typeof coin.priceChange5m === 'number' && Number.isFinite(coin.priceChange5m)) {
          bucket.moveSum += coin.priceChange5m;
          bucket.moveCount += 1;
        }
        const coinScore = accum + (coin.whaleTrustScore ?? 0) * 50;
        if (coinScore > bucket.topAccum) {
          bucket.topAccum = coinScore;
          bucket.topCoin = coin;
        }
      }

      const list: ChainInflowRow[] = [];
      for (const [chainId, b] of map.entries()) {
        const avgBuyRatio = b.buyCount > 0 ? Math.round(b.buySum / b.buyCount) : 50;
        const avgMove5m = b.moveCount > 0 ? Number((b.moveSum / b.moveCount).toFixed(1)) : 0;
        const rawScore =
          avgBuyRatio * 0.65 +
          Math.max(-10, Math.min(20, avgMove5m * 1.5)) +
          Math.min(20, b.items.length * 4);
        list.push({
          chainId,
          label: b.label,
          badgeClass: b.badgeClass,
          tokenCount: b.items.length,
          inflowUsd: b.inflowUsd,
          volume1hUsd: b.volume1hUsd,
          avgBuyRatio,
          avgMove5m,
          pressureScore: Math.max(0, Math.min(100, Math.round(rawScore))),
          topCoin: b.topCoin,
        });
      }

      return list
        .sort(
          (a, b) =>
            b.inflowUsd - a.inflowUsd ||
            b.pressureScore - a.pressureScore ||
            b.tokenCount - a.tokenCount
        )
        .slice(0, 6);
    }, [coins]);

    if (rows.length === 0) return null;

    const maxInflow = Math.max(1, ...rows.map((r) => r.inflowUsd || r.volume1hUsd * 0.1));
    const totalInflow = rows.reduce((sum, r) => sum + r.inflowUsd, 0);
    const leader = rows[0];

    return (
      <div className="rounded-xl border border-slate-800 bg-[#090D16] overflow-hidden">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex w-full items-center justify-between gap-2 px-3.5 sm:px-4 py-2.5 text-left hover:bg-slate-900/40 transition-colors"
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-cyan-500/35 bg-cyan-500/10 text-cyan-300 shrink-0">
              <Radar className="h-3.5 w-3.5" />
            </span>
            <span className="font-display text-xs sm:text-sm font-semibold text-slate-100 whitespace-nowrap">
              Smart Money Inflow Radar
            </span>
            <span className="rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-300 tabular-nums whitespace-nowrap">
              {rows.length} chain{rows.length === 1 ? '' : 's'}
            </span>
            {leader && (
              <span className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300 tabular-nums whitespace-nowrap">
                <TrendingUp className="h-2.5 w-2.5 shrink-0" />
                <span>
                  Lead: {leader.label}
                  {totalInflow > 0 ? ` · ${formatCompactUsd(totalInflow)} tracked` : ''}
                </span>
              </span>
            )}
          </div>
          <span className="text-slate-400 shrink-0">
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </span>
        </button>

        {expanded && (
          <div className="border-t border-slate-800/80 p-3 sm:p-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((row) => {
              const barBase = row.inflowUsd > 0 ? row.inflowUsd : row.volume1hUsd * 0.1;
              const widthPct = Math.max(10, Math.min(100, Math.round((barBase / maxInflow) * 100)));
              const strongBuy = row.avgBuyRatio >= 60;
              return (
                <div
                  key={row.chainId}
                  className="rounded-lg border border-slate-800 bg-[#0F1623] p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${row.badgeClass}`}
                      >
                        {row.label}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                        {row.tokenCount} safe
                      </span>
                    </div>
                    <span
                      className={`font-mono text-[11px] font-semibold tabular-nums ${
                        strongBuy ? 'text-emerald-300' : 'text-cyan-300'
                      }`}
                    >
                      {row.inflowUsd > 0
                        ? formatCompactUsd(row.inflowUsd)
                        : formatCompactUsd(row.volume1hUsd)}
                    </span>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      style={{ width: `${widthPct}%` }}
                      className={`h-full rounded-full transition-all ${
                        strongBuy ? 'bg-emerald-400' : 'bg-cyan-400'
                      }`}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono text-[10px] tabular-nums">
                    <span className={strongBuy ? 'text-emerald-300' : 'text-slate-300'}>
                      Buy {row.avgBuyRatio}%
                    </span>
                    <span
                      className={
                        row.avgMove5m >= 0 ? 'text-emerald-300' : 'text-rose-300'
                      }
                    >
                      5m {formatSignedPct(row.avgMove5m)}
                    </span>
                    <span className="text-slate-400">Vol1h {formatCompactUsd(row.volume1hUsd)}</span>
                  </div>

                  {row.topCoin && (
                    <div className="flex items-center justify-between gap-2 border-t border-slate-800/80 pt-1.5 text-[10px]">
                      <span className="text-slate-400 truncate">
                        Top:{' '}
                        <strong className="font-mono text-slate-200">{row.topCoin.symbol}</strong>
                      </span>
                      {onInspectCoin && (
                        <button
                          type="button"
                          onClick={() => onInspectCoin(row.topCoin!)}
                          className="rounded border border-cyan-500/35 bg-cyan-500/10 px-1.5 py-0.5 font-medium text-cyan-200 hover:bg-cyan-500/20 shrink-0"
                        >
                          Chart
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }
);
