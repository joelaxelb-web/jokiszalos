import React, { useEffect } from 'react';
import {
  AlertTriangle,
  BarChart2,
  CheckCircle2,
  Copy,
  ExternalLink,
  ShieldAlert,
  ShieldCheck,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import type { EarlyWhaleEntryCoin } from '../types/solana';
import {
  buildChainDexTradeUrl,
  buildPumpFunTradeUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainDexLabel,
  getPumpFunChainMeta,
  isPumpFunToken,
} from '../utils/solanaWallet';
import { TpSlDistanceBar } from './TpSlDistanceBar';

interface TokenBreakdownModalProps {
  coin: EarlyWhaleEntryCoin | null;
  priorStats?: { count: number; wins: number; losses: number } | null;
  isStrictlyQualified: boolean;
  onClose: () => void;
  onOpenChart: (coin: EarlyWhaleEntryCoin) => void;
}

const StatusPill: React.FC<{ ok: boolean; label: string; detail?: string }> = ({
  ok,
  label,
  detail,
}) => (
  <div
    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[11px] ${
      ok
        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'
        : 'border-rose-500/40 bg-rose-500/10 text-rose-100'
    }`}
  >
    <div className="flex items-center gap-1.5 min-w-0">
      {ok ? (
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
      ) : (
        <XCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
      )}
      <span className="truncate font-medium">{label}</span>
    </div>
    {detail && (
      <span className="font-mono text-[10px] opacity-90 shrink-0 tabular-nums">{detail}</span>
    )}
  </div>
);

export const TokenBreakdownModal: React.FC<TokenBreakdownModalProps> = ({
  coin,
  priorStats,
  isStrictlyQualified,
  onClose,
  onOpenChart,
}) => {
  useEffect(() => {
    if (!coin) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [coin, onClose]);

  if (!coin) return null;

  const chainMeta = getPumpFunChainMeta(coin.chainId, coin.mint);
  const dexLabel = getChainDexLabel(coin.chainId, coin.mint);
  const isPump = isPumpFunToken({
    mint: coin.mint,
    dexId: coin.dexId,
    url: coin.url,
    chainId: coin.chainId,
  });

  const accumUsd =
    coin.accumulatedByWhale.totalAccumulatedUsd ?? coin.accumulatedByWhale.accumulatedUsd ?? 0;
  const whaleWr = coin.accumulatedByWhale.winRatePct ?? 0;
  const minWr = coin.minWinRateRequired ?? 70;
  const minAccum = Math.max(
    coin.source === 'newly_released_strict' ? 1_500 : 1_000,
    coin.minAccumulationUsdRequired ?? 1_000
  );
  const lpMcapRatio = coin.marketCap > 0 ? coin.liquidityUsd / coin.marketCap : null;
  const volLiqRatio = coin.liquidityUsd > 0 ? coin.volume1h / coin.liquidityUsd : 0;
  const tp1Price = coin.target25PriceUsd ?? coin.priceUsd * 1.25;
  const tp2Price = coin.target50PriceUsd ?? coin.priceUsd * 1.5;
  const slPrice = coin.stopLossPriceUsd ?? coin.priceUsd * 0.88;
  const trustScore = coin.whaleTrustScore ?? 0;
  const breakdown = coin.whaleTrustBreakdown;

  const handleCopyMint = () => {
    if (navigator?.clipboard?.writeText) {
      void navigator.clipboard.writeText(coin.mint).catch(() => {});
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${coin.symbol} token audit breakdown`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 sm:p-5 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-700/80 bg-[#0F1623] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-800 bg-[#0F1623]/95 px-4 sm:px-5 py-3.5 backdrop-blur">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base font-bold text-slate-50 truncate">
                {coin.symbol}
              </h2>
              <span className="text-xs text-slate-400 truncate max-w-[180px]">{coin.name}</span>
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${chainMeta.badgeClass}`}
              >
                {chainMeta.shortLabel}
              </span>
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                  isStrictlyQualified
                    ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                    : 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                }`}
              >
                {isStrictlyQualified ? 'Strict Qualified ✓' : 'Partial / Watch'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-400">
              <span className="truncate max-w-[260px]">{coin.mint}</span>
              <button
                type="button"
                onClick={handleCopyMint}
                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#090D16] px-1.5 py-0.5 text-slate-300 hover:border-cyan-500/45 hover:text-cyan-200"
              >
                <Copy className="h-2.5 w-2.5" />
                <span>Copy CA</span>
              </button>
              {priorStats && priorStats.count > 0 && (
                <span
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-semibold ${
                    priorStats.count >= 2
                      ? 'border-rose-500/45 bg-rose-500/15 text-rose-200'
                      : 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                  }`}
                >
                  <AlertTriangle className="h-2.5 w-2.5" />
                  Traded {priorStats.count}x · {priorStats.wins}W/{priorStats.losses}L
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close breakdown modal"
            className="rounded-lg border border-slate-700 bg-[#090D16] p-1.5 text-slate-400 hover:text-slate-100 hover:border-slate-500 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4">
          {/* 1. Exact Liquidity Depth */}
          <section className="space-y-2.5 rounded-xl border border-slate-800 bg-[#090D16] p-3.5">
            <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wide text-cyan-300">
              1. Liquidity Depth &amp; Pool Health
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono text-xs tabular-nums">
              <div className="rounded-lg border border-slate-800/80 bg-[#0F1623] p-2.5">
                <span className="block text-[10px] text-slate-400 font-sans">Pool Liquidity</span>
                <span className="text-cyan-300 font-bold">{formatCompactUsd(coin.liquidityUsd)}</span>
                <span className="block text-[10px] text-slate-500">
                  Min {coin.source === 'newly_released_strict' ? '$10K' : '$4K'}
                </span>
              </div>
              <div className="rounded-lg border border-slate-800/80 bg-[#0F1623] p-2.5">
                <span className="block text-[10px] text-slate-400 font-sans">Market Cap</span>
                <span className="text-slate-100 font-semibold">
                  {coin.marketCap > 0 ? formatCompactUsd(coin.marketCap) : 'N/A'}
                </span>
                <span className="block text-[10px] text-slate-500">
                  LP/MCap:{' '}
                  {lpMcapRatio !== null ? (
                    <span className={lpMcapRatio <= 1.5 ? 'text-emerald-300' : 'text-rose-300'}>
                      {lpMcapRatio.toFixed(2)}x
                    </span>
                  ) : (
                    'N/A'
                  )}
                </span>
              </div>
              <div className="rounded-lg border border-slate-800/80 bg-[#0F1623] p-2.5">
                <span className="block text-[10px] text-slate-400 font-sans">1h Volume</span>
                <span className="text-slate-100 font-semibold">{formatCompactUsd(coin.volume1h)}</span>
                <span className="block text-[10px] text-slate-500">
                  Vol/Liq: <span className="text-slate-300">{volLiqRatio.toFixed(2)}x</span>
                </span>
              </div>
              <div className="rounded-lg border border-slate-800/80 bg-[#0F1623] p-2.5">
                <span className="block text-[10px] text-slate-400 font-sans">Jupiter Impact</span>
                <span
                  className={`font-semibold ${
                    coin.jupiterVerified ? 'text-emerald-300' : 'text-slate-300'
                  }`}
                >
                  {coin.jupiterVerified && typeof coin.jupiterPriceImpactPct === 'number'
                    ? `${coin.jupiterPriceImpactPct.toFixed(2)}%`
                    : coin.dexId}
                </span>
                <span className="block text-[10px] text-slate-500">
                  {coin.jupiterVerified ? 'Routable ✓' : 'On-chain DEX'}
                </span>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <StatusPill
                ok={coin.liquidityUsd >= (coin.source === 'newly_released_strict' ? 10_000 : 4_000)}
                label="Liquidity Safety Floor"
                detail={`$${Math.round(coin.liquidityUsd).toLocaleString('en-US')}`}
              />
              <StatusPill
                ok={lpMcapRatio === null || lpMcapRatio <= 1.5}
                label="LP / Market Cap Ratio (≤1.5x)"
                detail={lpMcapRatio !== null ? `${lpMcapRatio.toFixed(2)}x` : 'N/A'}
              />
            </div>
          </section>

          {/* 2. Mint Authority & Contract Security */}
          <section className="space-y-2.5 rounded-xl border border-slate-800 bg-[#090D16] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wide text-emerald-300">
                2. Mint Authority &amp; Contract Security
              </h3>
              <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-slate-200 tabular-nums">
                {coin.riskLevel === 'Low' ? (
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                )}
                Anti-Rug {coin.rugSafetyScore}/100 · Risk {coin.riskLevel}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <StatusPill
                ok={coin.mintAuthorityRenounced}
                label="Mint Authority Status"
                detail={coin.mintAuthorityRenounced ? 'Renounced ✓' : 'ACTIVE RISK'}
              />
              <StatusPill
                ok={coin.freezeAuthorityDisabled}
                label="Freeze Authority Status"
                detail={coin.freezeAuthorityDisabled ? 'Disabled ✓' : 'ACTIVE RISK'}
              />
              <StatusPill
                ok={!coin.devDumpDetected}
                label="Dev / Whale Dump Check"
                detail={!coin.devDumpDetected ? 'Clean ✓' : 'DUMP DETECTED'}
              />
              <StatusPill
                ok={coin.top10HoldersPct === null || coin.top10HoldersPct === undefined || coin.top10HoldersPct <= 45}
                label="Top-10 Holder Concentration"
                detail={
                  coin.top10HoldersPct !== null && coin.top10HoldersPct !== undefined
                    ? `${coin.top10HoldersPct}% (≤45%)`
                    : 'Unreported'
                }
              />
              {coin.solSecurityVerified && (
                <StatusPill
                  ok={!coin.solHasDangerRisk && !coin.solDeployerRisk}
                  label="Solana RugCheck"
                  detail={
                    typeof coin.solLpLockedPct === 'number'
                      ? `LP Locked ${Math.round(coin.solLpLockedPct)}%`
                      : 'Verified'
                  }
                />
              )}
              {coin.evmSecurityVerified && (
                <StatusPill
                  ok={!coin.evmIsHoneypot}
                  label={`EVM Security (${coin.evmSecuritySource || 'GoPlus'})`}
                  detail={`B${Math.round(coin.evmBuyTaxPct ?? 0)}% / S${Math.round(coin.evmSellTaxPct ?? 0)}%`}
                />
              )}
            </div>
            {coin.safetyNotes?.length > 0 && (
              <p className="font-mono text-[10px] text-slate-400 leading-relaxed">
                Audit Notes: {coin.safetyNotes.join(' · ')}
              </p>
            )}
          </section>

          {/* 3. Whale Accumulation Scores */}
          <section className="space-y-2.5 rounded-xl border border-slate-800 bg-[#090D16] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wide text-amber-300">
                <Wallet className="h-3.5 w-3.5" />
                <span>3. Whale Accumulation &amp; Trust Score</span>
              </h3>
              <span className="font-mono text-xs font-bold text-emerald-300 tabular-nums">
                Trust {trustScore}/100 ({coin.whaleTrustTier || 'Verified'})
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 font-mono text-xs tabular-nums">
              <div className="rounded-lg border border-slate-800/80 bg-[#0F1623] p-2.5">
                <span className="block text-[10px] text-slate-400 font-sans">Total Accumulated</span>
                <span
                  className={`font-bold ${accumUsd >= minAccum ? 'text-emerald-300' : 'text-amber-300'}`}
                >
                  ${Math.round(accumUsd).toLocaleString('en-US')}
                </span>
                <span className="block text-[10px] text-slate-500">
                  Min ${minAccum.toLocaleString('en-US')}
                </span>
              </div>
              <div className="rounded-lg border border-slate-800/80 bg-[#0F1623] p-2.5">
                <span className="block text-[10px] text-slate-400 font-sans">Whale Win-Rate</span>
                <span className={`font-bold ${whaleWr >= minWr ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {whaleWr.toFixed(1)}%
                </span>
                <span className="block text-[10px] text-slate-500">Min {minWr}%</span>
              </div>
              <div className="rounded-lg border border-slate-800/80 bg-[#0F1623] p-2.5 col-span-2 sm:col-span-1">
                <span className="block text-[10px] text-slate-400 font-sans">Activity Label</span>
                <span className="text-slate-100 font-semibold text-[11px] truncate block">
                  {coin.accumulatedByWhale.actionLabel}
                </span>
                <span className="block text-[10px] text-slate-500 truncate">
                  {coin.accumulatedByWhale.walletLabel}
                </span>
              </div>
            </div>

            {breakdown && (
              <div className="space-y-2 rounded-lg border border-slate-800/80 bg-[#0F1623] p-3">
                <p className="font-mono text-[10px] text-slate-400">
                  Trust Score Breakdown (Win-Rate / PF &amp; EV / Safety &amp; Accumulation)
                </p>
                {[
                  { label: 'Win-Rate', val: breakdown.winRateContribution, max: 50, color: 'bg-emerald-400' },
                  { label: 'Profit Factor & EV', val: breakdown.profitFactorContribution, max: 35, color: 'bg-cyan-400' },
                  { label: 'Safety & Accumulation', val: breakdown.safetyAccumContribution, max: 15, color: 'bg-amber-400' },
                ].map((bar) => (
                  <div key={bar.label} className="space-y-1">
                    <div className="flex justify-between font-mono text-[10px] text-slate-300 tabular-nums">
                      <span>{bar.label}</span>
                      <span>
                        {bar.val.toFixed(1)} / {bar.max}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full ${bar.color}`}
                        style={{ width: `${Math.min(100, Math.max(0, (bar.val / bar.max) * 100))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* TP / SL Plan */}
            <div className="space-y-2 rounded-lg border border-slate-800/80 bg-[#0F1623] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                <span className="text-slate-300">
                  Entry {formatPrice(coin.priceUsd)} · 5m{' '}
                  <span className={coin.priceChange5m >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                    {formatSignedPct(coin.priceChange5m)}
                  </span>
                </span>
                <span className="text-cyan-300">
                  EV {formatSignedPct(coin.expectancy?.expectedPct ?? 0)} · PF{' '}
                  {(coin.expectancy?.profitFactor ?? 0).toFixed(2)}x
                </span>
              </div>
              <TpSlDistanceBar
                entryPriceUsd={coin.priceUsd}
                currentPriceUsd={coin.priceUsd}
                slPriceUsd={slPrice}
                tp1PriceUsd={tp1Price}
                tp2PriceUsd={tp2Price}
              />
            </div>
          </section>

          {/* 4. Strict Filter Verdicts */}
          {coin.strictFilterReasons && coin.strictFilterReasons.length > 0 && (
            <section className="space-y-1.5 rounded-xl border border-slate-800 bg-[#090D16] p-3.5">
              <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wide text-slate-300">
                4. System Gate Verdict Reasons
              </h3>
              <ul className="space-y-1 font-mono text-[11px] text-slate-300">
                {coin.strictFilterReasons.map((reason, i) => (
                  <li key={`${i}-${reason}`} className="leading-relaxed">
                    • {reason}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* Footer Actions */}
        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-[#0F1623]/95 px-4 sm:px-5 py-3 backdrop-blur">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onOpenChart(coin);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/45 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
            >
              <BarChart2 className="h-3.5 w-3.5" />
              <span>Open Chart</span>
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25"
            >
              <span>{dexLabel}</span>
              <ExternalLink className="h-3 w-3" />
            </a>
            {isPump && (
              <a
                href={buildPumpFunTradeUrl(coin.mint, coin.chainId)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                <span>Pump.fun</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 bg-[#090D16] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
