import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart2,
  Bookmark,
  Clock,
  Download,
  ExternalLink,
  EyeOff,
  Flame,
  Plus,
  RefreshCw,
  Rows3,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import type {
  AntiRugAuditCandidate,
  CoinRecentActivityItem,
  DismissedEntryCoin,
  MarketTokenAiTrend,
  NewListingsResponse,
  NewListingTokenItem,
  PumpFunChainId,
  SolanaTokenMarket,
  TokenTopWhaleHolder,
  TokenTopWhalesResponse,
} from '../types/solana';
import {
  PUMPFUN_CHAIN_LIST,
  buildChainDexTradeUrl,
  buildChainExplorerAccountUrl,
  buildPumpFunTradeUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainDexLabel,
  getPumpFunChainMeta,
  scheduleIdleWork,
  shortenAddress,
} from '../utils/solanaWallet';
import { evaluateCoinExpectancyProfile } from '../utils/expectancy';
import { ADAPTIVE_UPDATE_EVENT } from '../utils/adaptiveLearning';
import { evaluateCandidateWithSystemBrain } from '../utils/systemBrain';
import { analyzeMarketTokenTrendBias } from '../utils/trendStructureAnalysis';
import { downloadCsvFile } from '../utils/csvExport';
import { MarketHeatmap } from './MarketHeatmap';
import { MarketHeatAndVolumePanel } from './MarketHeatAndVolumePanel';
import { WatchlistAiSentimentPanel } from './WatchlistAiSentimentPanel';
import { PriceSparkline } from './PriceSparkline';
import { DismissedCoinsManager } from './DismissedCoinsManager';
import { CoinAndLayer1NewsPanel } from './CoinAndLayer1NewsPanel';
import { TokenRiskAssessmentModal } from './TokenRiskAssessmentModal';

interface MarketScannerViewProps {
  tokens: SolanaTokenMarket[];
  loading: boolean;
  lastUpdated: string | null;
  selectedMint: string | null;
  selectedChain?: PumpFunChainId;
  onSelectChain?: (chain: PumpFunChainId) => void;
  watchlistMints: string[];
  spikeMultiplierThreshold: number;
  coinActivities: CoinRecentActivityItem[];
  activitiesLoading: boolean;
  antiRugRiskByMint?: Record<
    string,
    {
      score: number;
      riskLevel: AntiRugAuditCandidate['rugRiskLevel'];
      reasons: string[];
    }
  >;
  dismissedCoins?: DismissedEntryCoin[];
  onDismissCoin?: (coin: {
    mint: string;
    symbol?: string;
    name?: string;
    reason?: string;
  }) => void;
  onRestoreCoin?: (mint: string) => void;
  onClearDismissedCoins?: () => void;
  onRefreshActivities: () => void;
  onSelectToken: (token: SolanaTokenMarket) => void;
  onToggleWatchlist: (mint: string) => void;
  onAddCustomMint: (token: SolanaTokenMarket) => void;
  onAnalyzeSentiment: (token: SolanaTokenMarket) => void;
  onOpenChart: (token: SolanaTokenMarket) => void;
  onRefresh: () => void;
  refreshRateSec?: 3 | 5 | 10 | 20;
  onChangeRefreshRateSec?: (sec: 3 | 5 | 10 | 20) => void;
  isAutoRefreshPaused?: boolean;
  onToggleAutoRefreshPause?: () => void;
}

type FilterTab =
  | 'all'
  | 'new_listings'
  | 'smart_entry'
  | 'oversold'
  | 'support_demand'
  | 'trending'
  | 'overbought'
  | 'spikes'
  | 'bullish'
  | 'watchlist';

const STORAGE_COMPACT_VIEW_KEY = 'solscope_market_compact_v1';
const STORAGE_HIDE_HIGH_RISK_KEY = 'solscope_hide_high_risk_v1';
const STORAGE_NEW_LISTINGS_MAX_AGE_KEY = 'solscope_new_listings_max_age_min_v1';
const STORAGE_NEW_LISTINGS_MIN_WHALES_KEY = 'solscope_new_listings_min_whales_v1';
const STORAGE_NEW_LISTINGS_STRICT_KEY = 'solscope_new_listings_strict_only_v1';

const NEW_LISTING_AGE_PRESETS = [
  { minutes: 15, label: '15m' },
  { minutes: 30, label: '30m' },
  { minutes: 60, label: '1 Hour' },
  { minutes: 120, label: '2 Hours' },
  { minutes: 360, label: '6 Hours' },
  { minutes: 720, label: '12 Hours' },
  { minutes: 1440, label: '24 Hours' },
] as const;

function formatRadarAgeWindowLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  if (minutes % 60 === 0) {
    const h = minutes / 60;
    return `${h} ${h === 1 ? 'hour' : 'hours'}`;
  }
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${m}m`;
}

function computeWhaleUnrealizedPnlPct(
  avgBuyPriceUsd: number | null | undefined,
  currentPriceUsd: number
): number | null {
  if (
    typeof avgBuyPriceUsd !== 'number' ||
    !Number.isFinite(avgBuyPriceUsd) ||
    avgBuyPriceUsd <= 0 ||
    !Number.isFinite(currentPriceUsd) ||
    currentPriceUsd <= 0
  ) {
    return null;
  }
  const pct = ((currentPriceUsd - avgBuyPriceUsd) / avgBuyPriceUsd) * 100;
  return Number.isFinite(pct) ? pct : null;
}

function formatCompactSignedPct(val: number): string {
  if (!Number.isFinite(val)) return '0.0%';
  const prefix = val >= 0 ? '+' : '';
  const abs = Math.abs(val);
  if (abs >= 1000) return `${prefix}${Math.round(val)}%`;
  if (abs >= 100) return `${prefix}${val.toFixed(0)}%`;
  return `${prefix}${val.toFixed(1)}%`;
}

interface MarketTokenRowProps {
  token: SolanaTokenMarket;
  isSelected: boolean;
  isWatched: boolean;
  hasSpike: boolean;
  compactView: boolean;
  isNewListingsTab: boolean;
  trend: MarketTokenAiTrend | null;
  secScore: number;
  secIsHighRisk: boolean;
  secFirstReason?: string;
  nlMeta?: NewListingTokenItem;
  whaleList?: TokenTopWhaleHolder[];
  onSelectToken: (token: SolanaTokenMarket) => void;
  onToggleWatchlist: (mint: string) => void;
  onOpenChart: (token: SolanaTokenMarket) => void;
  onAnalyzeSentiment: (token: SolanaTokenMarket) => void;
  onDismissCoin?: (coin: {
    mint: string;
    symbol?: string;
    name?: string;
    reason?: string;
  }) => void;
}

const MarketTokenRow: React.FC<MarketTokenRowProps> = React.memo(
  ({
    token,
    isSelected,
    isWatched,
    hasSpike,
    compactView,
    isNewListingsTab,
    trend,
    secScore,
    secIsHighRisk,
    secFirstReason,
    nlMeta,
    whaleList,
    onSelectToken,
    onToggleWatchlist,
    onOpenChart,
    onAnalyzeSentiment,
    onDismissCoin,
  }) => {
    const smartSig = token.smartEntrySignal;
    const cm = getPumpFunChainMeta(token.chainId, token.mint);
    const list = whaleList ?? [];
    const primaryWhale =
      list.find((w) => typeof w.avgBuyPriceUsd === 'number' && w.avgBuyPriceUsd > 0) ?? list[0];

    return (
      <tr
        onClick={() => onSelectToken(token)}
        className={`${compactView ? 'h-8' : 'h-11'} cursor-pointer transition-colors ${
          isSelected ? 'bg-slate-800/70' : 'hover:bg-slate-800/40'
        }`}
      >
        <td
          className={compactView ? 'py-1 pl-3 pr-2' : 'py-2 pl-4 pr-2'}
          title={`${token.symbol} (${token.name}) · ${token.dexId} · ${token.mint}`}
        >
          <div className={`flex items-center ${compactView ? 'gap-1.5' : 'gap-2.5'}`}>
            {token.logoUri ? (
              <img
                src={token.logoUri}
                alt={token.symbol}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className={`${
                  compactView ? 'h-4 w-4' : 'h-6 w-6'
                } shrink-0 rounded-full bg-slate-800 object-cover`}
              />
            ) : (
              <div
                className={`flex ${
                  compactView ? 'h-4 w-4 text-[9px]' : 'h-6 w-6 text-[10px]'
                } shrink-0 items-center justify-center rounded-full bg-slate-800 font-mono font-semibold text-slate-300`}
              >
                {token.symbol.slice(0, 2)}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <span className="font-semibold text-slate-100 truncate max-w-[80px]">
                  {token.symbol}
                </span>
                <span
                  className={`rounded border px-1 py-0.5 font-mono text-[9px] font-semibold leading-none ${cm.badgeClass}`}
                >
                  {cm.shortLabel}
                </span>
                {hasSpike && (
                  <Flame
                    className={`${
                      compactView ? 'h-3 w-3' : 'h-3.5 w-3.5'
                    } shrink-0 text-amber-400`}
                    aria-label="Volume Spike"
                  />
                )}
                {secIsHighRisk && (
                  <span
                    title={`High-Risk · Safety Score ${secScore}/100${
                      secFirstReason ? ` · ${secFirstReason}` : ''
                    }`}
                    className="inline-flex items-center"
                  >
                    <ShieldAlert
                      className={`${
                        compactView ? 'h-3 w-3' : 'h-3.5 w-3.5'
                      } shrink-0 text-red-400`}
                      aria-label={`High-Risk (${secScore}/100)`}
                    />
                  </span>
                )}
                {nlMeta && (
                  <span
                    className={`rounded px-1 py-0.5 font-mono text-[9px] font-semibold tabular-nums ${
                      nlMeta.callQualified
                        ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border border-cyan-500/35 bg-cyan-500/10 text-cyan-200'
                    }`}
                  >
                    {nlMeta.ageLabel}
                  </span>
                )}
              </div>
              {!compactView && (
                <p className="text-[11px] text-slate-500 truncate max-w-[165px]">
                  {token.dexId} · {shortenAddress(token.mint, 3)}
                  {nlMeta ? ` · ${nlMeta.callQualified ? 'CALL ≥25%' : 'Radar'}` : ''}
                </p>
              )}
            </div>
          </div>
        </td>

        <td
          className={`px-2 ${
            compactView ? 'py-1' : 'py-2'
          } text-right font-mono font-medium text-slate-100 tabular-nums whitespace-nowrap`}
        >
          {formatPrice(token.priceUsd)}
        </td>

        <td
          className={`px-2 ${
            compactView ? 'py-1' : 'py-2'
          } text-right font-mono tabular-nums whitespace-nowrap`}
        >
          {compactView ? (
            <span className="inline-flex items-center gap-1">
              <span className={token.priceChange5m >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                {formatSignedPct(token.priceChange5m)}
              </span>
              <span className="text-slate-600">/</span>
              <span className={token.priceChange1h >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                {formatSignedPct(token.priceChange1h)}
              </span>
            </span>
          ) : (
            <>
              <div className={token.priceChange5m >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                {formatSignedPct(token.priceChange5m)}
              </div>
                <div
                  className={`text-[11px] ${
                    token.priceChange1h >= 0 ? 'text-emerald-400/90' : 'text-red-400/90'
                  }`}
                >
                  {formatSignedPct(token.priceChange1h)} 1h
                </div>
              </>
            )}
          </td>

          <td
            className={`px-2 ${
              compactView ? 'py-1' : 'py-2'
            } text-right font-mono tabular-nums whitespace-nowrap ${
              token.priceChange24h >= 0 ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            <span className="inline-flex items-center justify-end gap-0.5">
              {token.priceChange24h >= 0 ? (
                <ArrowUpRight className="h-3 w-3" />
              ) : (
                <ArrowDownRight className="h-3 w-3" />
              )}
              {formatSignedPct(token.priceChange24h)}
            </span>
          </td>

          <td
            className={`px-2 ${
              compactView ? 'py-1' : 'py-2'
            } text-right font-mono tabular-nums whitespace-nowrap`}
          >
            {compactView ? (
              <span className="text-slate-200">
                {formatCompactUsd(token.volume5m)}{' '}
                <span className={hasSpike ? 'font-semibold text-amber-400' : 'text-slate-500'}>
                  ({token.volumeSpikeRatio.toFixed(1)}x)
                </span>
              </span>
            ) : (
              <>
                <div className="text-slate-200">{formatCompactUsd(token.volume5m)}</div>
                <div
                  className={`text-[11px] ${
                    hasSpike ? 'font-semibold text-amber-400' : 'text-slate-500'
                  }`}
                >
                  {token.volumeSpikeRatio.toFixed(1)}x ratio
                </div>
              </>
            )}
          </td>

          <td
            className={`px-2 ${
              compactView ? 'py-1' : 'py-2'
            } text-right font-mono text-slate-300 tabular-nums whitespace-nowrap`}
          >
            {formatCompactUsd(token.liquidityUsd)}
          </td>

          <td className={`px-2 ${compactView ? 'py-1' : 'py-2'} whitespace-nowrap`}>
            {(() => {
              if (!primaryWhale) {
                if (nlMeta) {
                  return (
                    <div className="space-y-0.5 font-mono tabular-nums">
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                          nlMeta.whaleCount >= 2
                            ? 'text-emerald-300'
                            : nlMeta.whaleCount === 1
                            ? 'text-cyan-300'
                            : 'text-slate-400'
                        }`}
                      >
                        {nlMeta.whaleCount} Whale
                      </span>
                      {!compactView && (
                        <p className="text-[10px] text-slate-400">
                          Net {nlMeta.whaleNetBuyUsd >= 0 ? '+' : ''}
                          {formatCompactUsd(nlMeta.whaleNetBuyUsd)}
                        </p>
                      )}
                    </div>
                  );
                }
                return <span className="font-mono text-[10px] text-slate-500">Scanning...</span>;
              }

              const pnlPct = computeWhaleUnrealizedPnlPct(
                primaryWhale.avgBuyPriceUsd,
                token.priceUsd
              );
              const isProfit = pnlPct !== null && pnlPct >= 0;

              const topShare =
                typeof primaryWhale.sharePct === 'number' && primaryWhale.sharePct > 0
                  ? primaryWhale.sharePct
                  : null;
              const sumShare = list.reduce(
                (acc, w) => acc + (typeof w.sharePct === 'number' && w.sharePct > 0 ? w.sharePct : 0),
                0
              );

              return (
                <div
                  className={compactView ? 'flex items-center gap-1.5' : 'space-y-0.5'}
                  title={
                    primaryWhale.avgBuyPriceUsd
                      ? `Whale ${primaryWhale.walletAddress} · Avg Buy ${formatPrice(
                          primaryWhale.avgBuyPriceUsd
                        )} vs Spot ${formatPrice(token.priceUsd)}${
                          topShare !== null ? ` · ${topShare.toFixed(2)}% supply` : ''
                        }`
                      : `Top Holder ${primaryWhale.walletAddress}${
                          topShare !== null ? ` · ${topShare.toFixed(2)}% supply` : ''
                        }${sumShare > 0 ? ` · Top ${list.length}: ${sumShare.toFixed(1)}%` : ''}`
                  }
                >
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[11px] text-slate-300">
                    {shortenAddress(primaryWhale.walletAddress, 3)}
                  </span>
                  {pnlPct !== null ? (
                    <span
                      className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums border ${
                        isProfit
                          ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                          : 'border-red-500/35 bg-red-500/15 text-red-300'
                      }`}
                    >
                      {isProfit ? (
                        <TrendingUp className="h-2.5 w-2.5 shrink-0" />
                      ) : (
                        <TrendingDown className="h-2.5 w-2.5 shrink-0" />
                      )}
                      ({formatCompactSignedPct(pnlPct)})
                    </span>
                  ) : topShare !== null ? (
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                        topShare >= 15
                          ? 'border-red-500/40 bg-red-500/15 text-red-300'
                          : topShare >= 5
                          ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                          : 'border-cyan-500/35 bg-cyan-500/10 text-cyan-200'
                      }`}
                    >
                      {topShare.toFixed(topShare >= 10 ? 1 : 2)}%
                    </span>
                  ) : (
                    <span className="rounded border border-slate-700 bg-slate-800/70 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                      Hold
                    </span>
                  )}
                </div>
                {!compactView && (
                  <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                    {primaryWhale.avgBuyPriceUsd
                      ? `Avg ${formatPrice(primaryWhale.avgBuyPriceUsd)}${
                          topShare !== null ? ` · ${topShare.toFixed(1)}%` : ''
                        }`
                      : sumShare > 0
                      ? `Top ${list.length}: ${sumShare.toFixed(1)}%${
                          primaryWhale.holdingUsd > 0
                            ? ` · ${formatCompactUsd(primaryWhale.holdingUsd)}`
                            : ''
                        }`
                      : primaryWhale.holdingUsd > 0
                      ? `${formatCompactUsd(primaryWhale.holdingUsd)} hold`
                      : `${list.length} whale`}
                  </p>
                )}
              </div>
            );
          })()}
        </td>

        <td
          className={`px-2 ${compactView ? 'py-1' : 'py-2'} whitespace-nowrap`}
          title={
            smartSig?.entrySyaratAlasan ||
            trend?.volumeVsSocialReason ||
            'Comparing volume spike, social sentiment & technical entry conditions'
          }
        >
          {(() => {
            if (isNewListingsTab && nlMeta) {
              if (compactView) {
                return (
                  <span
                    className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums ${
                      nlMeta.callQualified ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    Prob {nlMeta.upsideProbabilityPct}% · +{nlMeta.minProfitOpportunityPct.toFixed(0)}%
                  </span>
                );
              }
              return (
                <div className="leading-tight space-y-0.5 font-mono tabular-nums">
                  <div
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                      nlMeta.callQualified ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    <Target className="h-3 w-3 shrink-0" />
                    <span>
                      Prob {nlMeta.upsideProbabilityPct}% · +25%–+
                      {nlMeta.minProfitOpportunityPct.toFixed(0)}%
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400">
                    EV {nlMeta.expectancy.expectedPct >= 0 ? '+' : ''}
                    {nlMeta.expectancy.expectedPct.toFixed(1)}% · PF{' '}
                    {nlMeta.expectancy.profitFactor.toFixed(2)}x
                  </p>
                </div>
              );
            }

            const isOversold = smartSig ? smartSig.rsi14 < 30 : trend?.label === 'Oversold';
            const isOverbought =
              !isOversold && (smartSig ? smartSig.rsi14 > 70 : trend?.label === 'Overbought');
            const isAtSupport = Boolean(
              !isOversold &&
                !isOverbought &&
                (smartSig?.atSupportDemand || smartSig?.touchedSupport)
            );

            const safeTrendLabel =
              trend?.label === 'Overbought' || trend?.label === 'Oversold'
                ? token.priceChange1h <= -3
                  ? 'Neutral'
                  : 'Trending'
                : trend?.label;
            let displayLabel: string = safeTrendLabel ?? smartSig?.confluenceLabel ?? 'Neutral';
            let labelClass = 'text-emerald-400';
            let iconEl = <TrendingUp className="h-3 w-3 shrink-0" />;

            if (isOversold && (smartSig?.atSupportDemand || smartSig?.touchedSupport)) {
              displayLabel = compactView ? 'Oversold + Support' : 'Oversold + At Support/Demand';
              labelClass = 'text-cyan-300';
              iconEl = <Target className="h-3 w-3 shrink-0" />;
            } else if (isOversold) {
              displayLabel = 'Oversold';
              labelClass = 'text-emerald-300';
              iconEl = <TrendingDown className="h-3 w-3 shrink-0" />;
            } else if (isAtSupport) {
              displayLabel = compactView ? 'At Support' : 'At Support/Demand';
              labelClass = 'text-cyan-300';
              iconEl = <Target className="h-3 w-3 shrink-0" />;
            } else if (isOverbought) {
              displayLabel = 'Overbought';
              labelClass = 'text-amber-400';
              iconEl = <AlertTriangle className="h-3 w-3 shrink-0" />;
            } else if (safeTrendLabel === 'Neutral') {
              displayLabel = 'Neutral';
              labelClass = 'text-slate-300';
              iconEl = <Activity className="h-3 w-3 shrink-0" />;
            }

            if (compactView) {
              return (
                <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${labelClass}`}>
                  {iconEl}
                  <span>{displayLabel}</span>
                  {smartSig && (
                    <span className="font-mono text-[10px] font-normal text-slate-400 tabular-nums">
                      · {smartSig.rsi14.toFixed(0)}
                    </span>
                  )}
                </span>
              );
            }

            return (
              <div className="leading-tight space-y-0.5">
                <div className={`inline-flex items-center gap-1 text-[11px] font-semibold ${labelClass}`}>
                  {iconEl}
                  <span>{displayLabel}</span>
                </div>
                {smartSig && smartSig.meetsSmartEntry ? (
                  <p className="font-mono text-[10px] text-slate-300 tabular-nums">
                    RSI {smartSig.rsi14.toFixed(0)} · Entry {formatPrice(smartSig.recommendedEntryPrice)}
                  </p>
                ) : (
                  <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                    {smartSig ? `RSI ${smartSig.rsi14.toFixed(0)}` : 'Scanning'}
                    {trend ? ` · Buzz ${trend.socialBuzzScore1h}` : ''}
                  </p>
                )}
              </div>
            );
          })()}
        </td>

        <td className={`px-2 ${compactView ? 'py-1' : 'py-2'}`}>
          <div className="flex justify-center">
            <PriceSparkline
              data={token.priceHistory}
              positive={token.priceChange1h >= 0}
              width={compactView ? 48 : 64}
              height={compactView ? 16 : 22}
            />
          </div>
        </td>

        <td
          className={`${compactView ? 'py-1 pl-2 pr-3' : 'py-2 pl-2 pr-4'} text-right`}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => onToggleWatchlist(token.mint)}
              title={isWatched ? 'Remove from Watchlist' : 'Add to Watchlist'}
              className={`rounded ${compactView ? 'p-1' : 'p-1.5'} transition-colors ${
                isWatched
                  ? 'text-amber-400 hover:bg-slate-800'
                  : 'text-slate-500 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              <Bookmark
                className={compactView ? 'h-3 w-3' : 'h-3.5 w-3.5'}
                fill={isWatched ? 'currentColor' : 'none'}
              />
            </button>
            <button
              type="button"
              onClick={() => onOpenChart(token)}
              title={`Open chart for ${token.symbol}`}
              className={`inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 ${
                compactView ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-[11px]'
              } font-medium text-slate-200 hover:border-sky-500/60 hover:text-sky-300 transition-colors whitespace-nowrap`}
            >
              <BarChart2 className="h-3 w-3" />
              Chart
            </button>
            <a
              href={buildChainDexTradeUrl({
                action: 'buy',
                mint: token.mint,
                pairAddress: token.pairAddress,
                chainId: token.chainId,
                dexUrl: token.url,
              })}
              target="_blank"
              rel="noopener noreferrer"
              title={`Buy ${token.symbol} on ${getChainDexLabel(token.chainId, token.mint)} (manual execution)`}
              className={`inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 ${
                compactView ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-[11px]'
              } font-medium text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap`}
            >
              <span>Buy</span>
              {!compactView && <ExternalLink className="h-2.5 w-2.5" />}
            </a>
            <a
              href={buildPumpFunTradeUrl(token.mint, token.chainId)}
              target="_blank"
              rel="noopener noreferrer"
              title={`Trade ${token.symbol} on Pump.fun`}
              className={`inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 ${
                compactView ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-[11px]'
              } font-medium text-emerald-300 hover:border-emerald-500/50 transition-colors whitespace-nowrap`}
            >
              <span>Pump</span>
              {!compactView && <ExternalLink className="h-2.5 w-2.5" />}
            </a>
            <button
              type="button"
              onClick={() => onAnalyzeSentiment(token)}
              className={`rounded border border-slate-700 bg-slate-800/80 ${
                compactView ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-[11px]'
              } font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300 transition-colors whitespace-nowrap`}
            >
              Sentiment
            </button>
            {onDismissCoin && (
              <button
                type="button"
                onClick={() =>
                  onDismissCoin({
                    mint: token.mint,
                    symbol: token.symbol,
                    name: token.name,
                    reason: 'Hidden from Market Scanner',
                  })
                }
                title={`Hide ${token.symbol}`}
                aria-label={`Hide ${token.symbol}`}
                className={`rounded ${
                  compactView ? 'p-1' : 'p-1.5'
                } text-slate-500 hover:bg-slate-800 hover:text-amber-300 transition-colors`}
              >
                <EyeOff className={compactView ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
              </button>
            )}
          </div>
        </td>
      </tr>
    );
  }
);

export const MarketScannerView: React.FC<MarketScannerViewProps> = React.memo(({
  tokens,
  loading,
  lastUpdated,
  selectedMint,
  selectedChain,
  onSelectChain,
  watchlistMints,
  spikeMultiplierThreshold,
  coinActivities,
  activitiesLoading,
  antiRugRiskByMint,
  dismissedCoins = [],
  onDismissCoin,
  onRestoreCoin,
  onClearDismissedCoins,
  onRefreshActivities,
  onSelectToken,
  onToggleWatchlist,
  onAddCustomMint,
  onAnalyzeSentiment,
  onOpenChart,
  onRefresh,
  refreshRateSec = 5,
  onChangeRefreshRateSec,
  isAutoRefreshPaused = false,
  onToggleAutoRefreshPause,
}) => {
  const [localChain, setLocalChain] = useState<PumpFunChainId>('all');
  const activeChain: PumpFunChainId = selectedChain ?? localChain;
  const handleSelectChain = useCallback(
    (chain: PumpFunChainId) => {
      setLocalChain(chain);
      onSelectChain?.(chain);
    },
    [onSelectChain]
  );
  const activeChainMeta = useMemo(() => getPumpFunChainMeta(activeChain), [activeChain]);

  const [filter, setFilter] = useState<FilterTab>('all');
  const [visibleRowLimit, setVisibleRowLimit] = useState<number>(15);
  const [showAllActivities, setShowAllActivities] = useState(false);
  const [showDismissedManager, setShowDismissedManager] = useState(false);
  const [riskModalToken, setRiskModalToken] = useState<SolanaTokenMarket | null>(null);
  const handleInspectAndSelectToken = useCallback(
    (token: SolanaTokenMarket) => {
      onSelectToken(token);
      setRiskModalToken(token);
    },
    [onSelectToken]
  );
  const [compactView, setCompactView] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_COMPACT_VIEW_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const toggleCompactView = useCallback(() => {
    setCompactView((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_COMPACT_VIEW_KEY, String(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);
  const [hideHighRisk, setHideHighRisk] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_HIDE_HIGH_RISK_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const toggleHideHighRisk = useCallback(() => {
    setHideHighRisk((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_HIDE_HIGH_RISK_KEY, String(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);
  const [searchQuery, setSearchQuery] = useState('');
  const [remoteResults, setRemoteResults] = useState<SolanaTokenMarket[]>([]);
  const [searchingRemote, setSearchingRemote] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [remoteSearchedQuery, setRemoteSearchedQuery] = useState('');
  const searchAbortRef = useRef<AbortController | null>(null);

  // Real-time 24h On-Chain New Listings Radar + Strict Call Filter State
  const [newListingsMaxAgeMin, setNewListingsMaxAgeMin] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(STORAGE_NEW_LISTINGS_MAX_AGE_KEY) ?? '60');
      if (Number.isFinite(saved) && saved >= 5 && saved <= 1440) return Math.round(saved);
    } catch {
      // Ignore storage error
    }
    return 60;
  });
  const [customAgeMinutesInput, setCustomAgeMinutesInput] = useState<string>(() =>
    String(newListingsMaxAgeMin)
  );
  const [newListingsMinWhales, setNewListingsMinWhales] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(STORAGE_NEW_LISTINGS_MIN_WHALES_KEY) ?? '1');
      if (Number.isFinite(saved) && saved >= 0 && saved <= 5) return Math.round(saved);
    } catch {
      // Ignore storage error
    }
    return 1;
  });
  const [newListingsStrictOnly, setNewListingsStrictOnly] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_NEW_LISTINGS_STRICT_KEY);
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });
  const newListingsIntervalSec = Math.max(4, refreshRateSec);
  const [newListingsData, setNewListingsData] = useState<NewListingsResponse | null>(null);
  const [newListingsLoading, setNewListingsLoading] = useState(false);
  const [newListingsError, setNewListingsError] = useState<string | null>(null);
  const [newListingsCountdown, setNewListingsCountdown] = useState(newListingsIntervalSec);
  const newListingsInFlightRef = useRef(false);

  const updateNewListingsMaxAge = useCallback((minutes: number) => {
    const clamped = Math.min(1440, Math.max(5, Math.round(minutes)));
    setNewListingsMaxAgeMin(clamped);
    setCustomAgeMinutesInput(String(clamped));
    try {
      localStorage.setItem(STORAGE_NEW_LISTINGS_MAX_AGE_KEY, String(clamped));
    } catch {
      // Ignore storage error
    }
  }, []);

  const updateNewListingsMinWhales = useCallback((minW: number) => {
    const clamped = Math.min(5, Math.max(0, Math.round(minW)));
    setNewListingsMinWhales(clamped);
    try {
      localStorage.setItem(STORAGE_NEW_LISTINGS_MIN_WHALES_KEY, String(clamped));
    } catch {
      // Ignore storage error
    }
  }, []);

  const toggleNewListingsStrictOnly = useCallback(() => {
    setNewListingsStrictOnly((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_NEW_LISTINGS_STRICT_KEY, String(next));
      } catch {
        // Ignore storage error
      }
      return next;
    });
  }, []);

  const fetchNewListings = useCallback(
    async (forceRefresh = false) => {
      if (newListingsInFlightRef.current) return;
      newListingsInFlightRef.current = true;
      setNewListingsLoading(true);
      setNewListingsError(null);
      try {
        const params = new URLSearchParams({
          maxAgeMinutes: String(newListingsMaxAgeMin),
          minWhales: String(newListingsMinWhales),
          chain: activeChain,
        });
        if (forceRefresh) params.set('refresh', '1');
        const res = await fetch(`/api/solana/new-listings?${params.toString()}`, {
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errBody.error || `Failed to load New Listings (HTTP ${res.status})`);
        }
        const data = (await res.json()) as NewListingsResponse;
        setNewListingsData(data);
        setNewListingsCountdown(newListingsIntervalSec);
      } catch (err) {
        setNewListingsError(
          err instanceof Error ? err.message : 'Failed to fetch on-chain new listings.'
        );
      } finally {
        newListingsInFlightRef.current = false;
        setNewListingsLoading(false);
      }
    },
    [newListingsMaxAgeMin, newListingsMinWhales, activeChain, newListingsIntervalSec]
  );

  useEffect(() => {
    if (filter === 'new_listings') {
      void fetchNewListings(false);
      return;
    }
    const cancelIdle = scheduleIdleWork(
      () => {
        void fetchNewListings(false);
      },
      { delayMs: 900, timeoutMs: 2500 }
    );
    return cancelIdle;
  }, [fetchNewListings, filter]);

  useEffect(() => {
    if (filter !== 'new_listings' || isAutoRefreshPaused) return;
    setNewListingsCountdown(newListingsIntervalSec);
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setNewListingsCountdown((prev) => {
        if (prev <= 1) {
          void fetchNewListings(true);
          return newListingsIntervalSec;
        }
        return prev - 1;
      });
    }, 1000);
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void fetchNewListings(true);
        setNewListingsCountdown(newListingsIntervalSec);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [filter, fetchNewListings, newListingsIntervalSec, isAutoRefreshPaused]);

  const [aiTrendMap, setAiTrendMap] = useState<Record<string, MarketTokenAiTrend>>({});
  const [aiTrendLoading, setAiTrendLoading] = useState(false);
  const aiTrendInFlightRef = useRef(false);
  const [topWhalesByMint, setTopWhalesByMint] = useState<Record<string, TokenTopWhaleHolder[]>>({});
  const [inspectorWhalesLoading, setInspectorWhalesLoading] = useState(false);
  const batchWhaleInFlightRef = useRef(false);
  const lastBatchPairsKeyRef = useRef<string>('');
  const tokensRef = useRef(tokens);
  tokensRef.current = tokens;

  const refreshBatchTopWhales = useCallback(async (force = false) => {
    const snapshot = tokensRef.current;
    if (snapshot.length === 0 || batchWhaleInFlightRef.current) return;
    const pairsList = snapshot
      .slice(0, 30)
      .map((t) => `${t.mint}:${t.pairAddress}:${t.chainId || 'solana'}`)
      .join(',');
    if (!pairsList) return;
    if (!force && pairsList === lastBatchPairsKeyRef.current) return;

    batchWhaleInFlightRef.current = true;
    try {
      const res = await fetch(
        `/api/solana/market/top-whales?pairs=${encodeURIComponent(pairsList)}${
          force ? '&refresh=1' : ''
        }`,
        { headers: { Accept: 'application/json' } }
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        byMint?: Record<string, TokenTopWhaleHolder[]>;
      };
      if (data.byMint) {
        lastBatchPairsKeyRef.current = pairsList;
        setTopWhalesByMint((prev) => ({ ...prev, ...data.byMint }));
      }
    } catch {
      // Non-blocking top whale batch lookup
    } finally {
      batchWhaleInFlightRef.current = false;
    }
  }, []);

  const refreshActiveTokenWhales = useCallback(
    async (mint: string, pairAddress?: string, priceUsd?: number, chainId?: string) => {
      if (!mint) return;
      setInspectorWhalesLoading(true);
      try {
        const params = new URLSearchParams();
        if (pairAddress) params.set('pairAddress', pairAddress);
        if (typeof priceUsd === 'number' && priceUsd > 0) {
          params.set('priceUsd', String(priceUsd));
        }
        if (chainId) params.set('chain', chainId);
        const res = await fetch(
          `/api/solana/token/${encodeURIComponent(mint)}/top-whales?${params.toString()}`,
          { headers: { Accept: 'application/json' } }
        );
        if (!res.ok) return;
        const data = (await res.json()) as TokenTopWhalesResponse;
        if (Array.isArray(data.whales)) {
          setTopWhalesByMint((prev) => ({ ...prev, [mint]: data.whales }));
        }
      } catch {
        // Non-blocking inspector whale lookup
      } finally {
        setInspectorWhalesLoading(false);
      }
    },
    []
  );

  const refreshAiTrends = useCallback(async (forceRefresh = false) => {
    const snapshot = tokensRef.current;
    if (snapshot.length === 0 || aiTrendInFlightRef.current) return;
    aiTrendInFlightRef.current = true;
    setAiTrendLoading(true);
    try {
      const res = await fetch(`/api/solana/market/ai-trends${forceRefresh ? '?refresh=1' : ''}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tokens: snapshot.slice(0, 18) }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        trends?: Record<string, MarketTokenAiTrend>;
      };
      if (data.trends) {
        setAiTrendMap((prev) => ({ ...prev, ...data.trends }));
      }
    } catch {
      // Non-blocking: baseline per-token aiTrend from /api/solana/market remains active
    } finally {
      aiTrendInFlightRef.current = false;
      setAiTrendLoading(false);
    }
  }, []);

  const aiTrendInitRef = useRef(false);
  useEffect(() => {
    if (tokens.length === 0) return;
    if (!aiTrendInitRef.current) {
      aiTrendInitRef.current = true;
      void refreshAiTrends(false);
    }
    void refreshBatchTopWhales(false);
  }, [tokens.length, refreshAiTrends, refreshBatchTopWhales]);

  useEffect(() => {
    if (isAutoRefreshPaused) return;
    const intervalMs = Math.max(12, refreshRateSec * 2) * 1000;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void refreshAiTrends(false);
      void refreshBatchTopWhales(true);
    }, intervalMs);
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void refreshAiTrends(false);
        void refreshBatchTopWhales(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [refreshAiTrends, refreshBatchTopWhales, refreshRateSec, isAutoRefreshPaused]);

  const getTokenTrend = useCallback(
    (token: SolanaTokenMarket): MarketTokenAiTrend | null => {
      return aiTrendMap[token.mint] ?? token.aiTrend ?? null;
    },
    [aiTrendMap]
  );

  const getTokenSecurity = useCallback(
    (
      token: SolanaTokenMarket
    ): {
      score: number;
      level: 'Low' | 'Medium' | 'High';
      reasons: string[];
      isHighRisk: boolean;
    } => {
      const antiRug = antiRugRiskByMint?.[token.mint];
      if (antiRug) {
        const level: 'Low' | 'Medium' | 'High' =
          antiRug.riskLevel === 'Safe / Low'
            ? 'Low'
            : antiRug.riskLevel === 'Caution'
            ? 'Medium'
            : 'High';
        const isHighRisk =
          antiRug.score < 55 || antiRug.riskLevel === 'High Risk / Dump';
        return {
          score: antiRug.score,
          level,
          reasons: antiRug.reasons,
          isHighRisk,
        };
      }
      const score = typeof token.safetyScore === 'number' ? token.safetyScore : 72;
      const level: 'Low' | 'Medium' | 'High' =
        token.riskLevel ?? (score >= 72 ? 'Low' : score >= 55 ? 'Medium' : 'High');
      const isHighRisk = score < 55 || level === 'High';
      return {
        score,
        level,
        reasons: token.riskReasons ?? [],
        isHighRisk,
      };
    },
    [antiRugRiskByMint]
  );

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

  const visibleMarketTokens = useMemo(() => {
    void brainTick;
    const base =
      dismissedMintSet.size === 0 ? tokens : tokens.filter((t) => !dismissedMintSet.has(t.mint));
    return base;
  }, [tokens, dismissedMintSet, brainTick]);

  const newListingsItems = useMemo(() => {
    void brainTick;
    const items = (newListingsData?.items ?? []).filter((item) => !dismissedMintSet.has(item.mint));
    const scored: Array<{ item: NewListingTokenItem; scoreDelta: number }> = [];
    for (const item of items) {
      const check = evaluateCandidateWithSystemBrain({
        mint: item.mint,
        pairAddress: item.pairAddress,
        symbol: item.symbol,
        chainId: item.chainId,
        liquidityUsd: item.liquidityUsd,
        marketCap: item.marketCap,
        pairAgeHours: item.ageMinutes / 60,
        priceChange5m: item.priceChange5m,
        buyRatio5m: item.buyRatio1h,
        safetyScore: item.rugSafetyScore,
        top10HoldersPct: item.top10HoldersPct,
        expectedPct: item.expectancy?.expectedPct,
        profitFactor: item.expectancy?.profitFactor,
      });
      if (check.blocked) continue;
      scored.push({ item, scoreDelta: check.scoreDelta });
    }
    return scored
      .sort((a, b) => b.scoreDelta - a.scoreDelta || a.item.ageMinutes - b.item.ageMinutes)
      .map((s) => s.item);
  }, [newListingsData, dismissedMintSet, brainTick]);

  const newListingByMint = useMemo(() => {
    const map = new Map<string, NewListingTokenItem>();
    for (const item of newListingsItems) {
      map.set(item.mint, item);
    }
    return map;
  }, [newListingsItems]);

  const newListingsCallCount = useMemo(
    () => newListingsItems.filter((item) => item.callQualified).length,
    [newListingsItems]
  );

  const baseMatchedTokens = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (filter === 'new_listings') {
      return newListingsItems.filter((item) => {
        if (newListingsStrictOnly && !item.callQualified) return false;
        if (!q) return true;
        return (
          item.symbol.toLowerCase().includes(q) ||
          item.name.toLowerCase().includes(q) ||
          item.mint.toLowerCase().includes(q)
        );
      });
    }

    return visibleMarketTokens.filter((t) => {
      const trend = getTokenTrend(t);
      const sig = t.smartEntrySignal;
      const effectiveIsOversold = sig ? sig.rsi14 < 30 : trend?.label === 'Oversold';
      const effectiveIsOverbought =
        !effectiveIsOversold && (sig ? sig.rsi14 > 70 : trend?.label === 'Overbought');
      const effectiveIsAtSupport = Boolean(
        !effectiveIsOverbought && (sig?.atSupportDemand || sig?.touchedSupport)
      );

      if (filter === 'smart_entry' && !sig?.meetsSmartEntry) return false;
      if (filter === 'oversold' && !effectiveIsOversold) return false;
      if (filter === 'support_demand' && !effectiveIsAtSupport) return false;
      if (filter === 'trending' && (effectiveIsOverbought || effectiveIsOversold || trend?.label !== 'Trending')) return false;
      if (filter === 'overbought' && !effectiveIsOverbought) return false;
      if (filter === 'spikes' && t.volumeSpikeRatio < spikeMultiplierThreshold) return false;
      if (filter === 'bullish' && !(t.priceChange1h > 0 && t.buyRatio1h >= 52)) return false;
      if (filter === 'watchlist' && !watchlistMints.includes(t.mint)) return false;
      if (!q) return true;
      return (
        t.symbol.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        t.mint.toLowerCase().includes(q)
      );
    });
  }, [
    visibleMarketTokens,
    newListingsItems,
    newListingsStrictOnly,
    filter,
    searchQuery,
    watchlistMints,
    spikeMultiplierThreshold,
    getTokenTrend,
  ]);

  const filteredTokens = useMemo(() => {
    void brainTick;
    if (filter === 'watchlist') return baseMatchedTokens;
    const isSearching = searchQuery.trim().length > 0;
    const allowed: Array<{ tok: SolanaTokenMarket; delta: number }> = [];
    for (const tok of baseMatchedTokens) {
      if (filter !== 'new_listings' && !isSearching) {
        const buy5m =
          tok.txns5mBuys + tok.txns5mSells > 0
            ? (tok.txns5mBuys / (tok.txns5mBuys + tok.txns5mSells)) * 100
            : tok.buyRatio1h;
        const ev = evaluateCandidateWithSystemBrain({
          mint: tok.mint,
          pairAddress: tok.pairAddress,
          symbol: tok.symbol,
          chainId: tok.chainId,
          liquidityUsd: tok.liquidityUsd,
          marketCap: tok.marketCap,
          priceChange5m: tok.priceChange5m,
          buyRatio5m: buy5m,
          safetyScore: typeof tok.safetyScore === 'number' ? tok.safetyScore : undefined,
        });
        if (ev.blocked) continue;
        allowed.push({ tok, delta: ev.scoreDelta });
      } else {
        allowed.push({ tok, delta: 0 });
      }
    }
    const baseList =
      filter === 'smart_entry' || filter === 'trending' || filter === 'spikes'
        ? allowed.sort((a, b) => b.delta - a.delta).map((x) => x.tok)
        : allowed.map((x) => x.tok);
    if (!hideHighRisk) return baseList;
    return baseList.filter((t) => !getTokenSecurity(t).isHighRisk);
  }, [baseMatchedTokens, hideHighRisk, getTokenSecurity, filter, searchQuery, brainTick]);

  const effectiveRowCap = useMemo(() => {
    if (searchQuery.trim().length > 0) return Math.max(visibleRowLimit, 30);
    return compactView ? Math.max(visibleRowLimit, 25) : visibleRowLimit;
  }, [searchQuery, visibleRowLimit, compactView]);

  const displayedTokens = useMemo(
    () => filteredTokens.slice(0, effectiveRowCap),
    [filteredTokens, effectiveRowCap]
  );

  const watchlistMintSet = useMemo(() => new Set(watchlistMints), [watchlistMints]);

  const hiddenByRiskCount = useMemo(() => {
    if (!hideHighRisk) return 0;
    return Math.max(0, baseMatchedTokens.length - filteredTokens.length);
  }, [hideHighRisk, baseMatchedTokens.length, filteredTokens.length]);

  const totalHighRiskCount = useMemo(
    () => visibleMarketTokens.filter((t) => getTokenSecurity(t).isHighRisk).length,
    [visibleMarketTokens, getTokenSecurity]
  );

  const smartEntryCandidates = useMemo(() => {
    void brainTick;
    const scored: Array<{ t: SolanaTokenMarket; delta: number }> = [];
    for (const t of visibleMarketTokens) {
      if (!t.smartEntrySignal?.meetsSmartEntry) continue;
      const buy5m =
        t.txns5mBuys + t.txns5mSells > 0
          ? (t.txns5mBuys / (t.txns5mBuys + t.txns5mSells)) * 100
          : t.buyRatio1h;
      const ev = evaluateCandidateWithSystemBrain({
        mint: t.mint,
        pairAddress: t.pairAddress,
        symbol: t.symbol,
        chainId: t.chainId,
        liquidityUsd: t.liquidityUsd,
        marketCap: t.marketCap,
        priceChange5m: t.priceChange5m,
        buyRatio5m: buy5m,
        safetyScore: typeof t.safetyScore === 'number' ? t.safetyScore : undefined,
      });
      if (ev.blocked) continue;
      scored.push({ t, delta: ev.scoreDelta });
    }
    return scored
      .sort(
        (a, b) =>
          (b.t.smartEntrySignal?.smartEntryScore ?? 0) +
          b.delta -
          ((a.t.smartEntrySignal?.smartEntryScore ?? 0) + a.delta)
      )
      .map((s) => s.t);
  }, [visibleMarketTokens, brainTick]);

  const activeToken = useMemo(() => {
    const fromVisible = filteredTokens.find((t) => t.mint === selectedMint);
    if (fromVisible) return fromVisible;
    if (filter === 'new_listings') {
      return (
        newListingsItems.find((t) => t.mint === selectedMint) ??
        filteredTokens[0] ??
        newListingsItems[0] ??
        null
      );
    }
    if (hideHighRisk || dismissedMintSet.size > 0) {
      return filteredTokens[0] ?? null;
    }
    return (
      visibleMarketTokens.find((t) => t.mint === selectedMint) ??
      filteredTokens[0] ??
      visibleMarketTokens[0] ??
      null
    );
  }, [
    visibleMarketTokens,
    newListingsItems,
    filter,
    filteredTokens,
    selectedMint,
    hideHighRisk,
    dismissedMintSet.size,
  ]);

  const activeNewListingMeta = activeToken ? newListingByMint.get(activeToken.mint) ?? null : null;

  const activeTokenTrend = activeToken ? getTokenTrend(activeToken) : null;
  const activeSmartSignal = activeToken?.smartEntrySignal ?? null;
  const activeTokenSecurity = activeToken ? getTokenSecurity(activeToken) : null;
  const activeTokenWhales = useMemo(
    () => (activeToken ? topWhalesByMint[activeToken.mint] ?? [] : []),
    [activeToken, topWhalesByMint]
  );

  const activeTokenMint = activeToken?.mint;
  const activeTokenPair = activeToken?.pairAddress;
  const activeTokenPriceHint = activeToken?.priceUsd;
  const activeTokenChain = activeToken?.chainId;
  useEffect(() => {
    if (!activeTokenMint) return;
    void refreshActiveTokenWhales(
      activeTokenMint,
      activeTokenPair,
      activeTokenPriceHint,
      activeTokenChain
    );
  }, [activeTokenMint, activeTokenPair, activeTokenChain, refreshActiveTokenWhales]);

  const summary = useMemo(() => {
    const spikeCount = tokens.filter(
      (t) => t.volumeSpikeRatio >= spikeMultiplierThreshold && t.liquidityUsd >= 25000
    ).length;
    const avgBuyRatio =
      tokens.length > 0
        ? tokens.reduce((sum, t) => sum + t.buyRatio1h, 0) / tokens.length
        : 50;
    const totalVolume24h = tokens.reduce((sum, t) => sum + t.volume24h, 0);
    return {
      totalTracked: tokens.length,
      spikeCount,
      avgBuyRatio,
      totalVolume24h,
    };
  }, [tokens, spikeMultiplierThreshold]);

  const runRemoteSearch = useCallback(
    async (rawQuery: string, signal?: AbortSignal) => {
      const q = rawQuery.trim();
      if (q.length < 2) {
        setRemoteResults([]);
        setRemoteError(null);
        setRemoteSearchedQuery('');
        return;
      }
      setSearchingRemote(true);
      setRemoteError(null);
      try {
        const res = await fetch(
          `/api/solana/search?q=${encodeURIComponent(q)}&chain=${encodeURIComponent(
            activeChain
          )}&scope=global`,
          { signal, headers: { Accept: 'application/json' } }
        );
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Failed to search tokens across multi-chain DEXs.');
        }
        const data = (await res.json()) as {
          results?: SolanaTokenMarket[];
          tokens?: SolanaTokenMarket[];
        };
        if (signal?.aborted) return;
        const list = Array.isArray(data.results)
          ? data.results
          : Array.isArray(data.tokens)
          ? data.tokens
          : [];
        setRemoteResults(list);
        setRemoteSearchedQuery(q);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setRemoteError(err instanceof Error ? err.message : 'Failed to search pairs.');
      } finally {
        if (!signal?.aborted) {
          setSearchingRemote(false);
        }
      }
    },
    [activeChain]
  );

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      searchAbortRef.current?.abort();
      setRemoteResults([]);
      setRemoteError(null);
      setRemoteSearchedQuery('');
      setSearchingRemote(false);
      return;
    }

    const timer = window.setTimeout(() => {
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;
      void runRemoteSearch(q, controller.signal);
    }, 360);

    return () => {
      window.clearTimeout(timer);
    };
  }, [searchQuery, runRemoteSearch]);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  const handleRemoteSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) return;
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    await runRemoteSearch(q, controller.signal);
  };

  const handleExportWatchlistCsv = useCallback(() => {
    const tokenByMint = new Map<string, SolanaTokenMarket>();
    for (const tok of tokens) {
      tokenByMint.set(tok.mint.toLowerCase(), tok);
    }
    for (const nl of newListingsData?.items ?? []) {
      if (!tokenByMint.has(nl.mint.toLowerCase())) {
        tokenByMint.set(nl.mint.toLowerCase(), nl);
      }
    }
    const activityByMint = new Map<string, CoinRecentActivityItem>();
    for (const act of coinActivities) {
      activityByMint.set(act.mint.toLowerCase(), act);
    }

    const exportedMints = new Set<string>();
    const rows: (string | number)[][] = [];

    for (const mint of watchlistMints) {
      const key = mint.toLowerCase();
      if (exportedMints.has(key)) continue;
      exportedMints.add(key);

      const tok = tokenByMint.get(key);
      const act = activityByMint.get(key);
      const chainId = tok?.chainId ?? act?.chainId;
      const chainLabel = getPumpFunChainMeta(chainId, mint).shortLabel;
      const riskInfo = antiRugRiskByMint?.[mint];

      rows.push([
        'WATCHLIST',
        chainLabel,
        tok?.symbol ?? act?.symbol ?? mint.slice(0, 6),
        tok?.name ?? act?.name ?? 'Watchlist Token',
        mint,
        tok?.dexId ?? 'pumpfun',
        tok?.priceUsd ?? act?.priceUsd ?? 0,
        (tok?.priceChange5m ?? act?.priceChange5m ?? 0).toFixed(2),
        (tok?.priceChange1h ?? act?.priceChange1h ?? 0).toFixed(2),
        (tok?.priceChange24h ?? 0).toFixed(2),
        (tok?.volume5m ?? act?.volume5m ?? 0).toFixed(2),
        (tok?.volume24h ?? 0).toFixed(2),
        (tok?.liquidityUsd ?? 0).toFixed(2),
        (tok?.marketCap ?? 0).toFixed(2),
        (tok?.buyRatio1h ?? act?.buyRatio1h ?? 50).toFixed(1),
        riskInfo?.score ?? tok?.safetyScore ?? '',
        act?.activitySummary ?? '',
        buildChainExplorerAccountUrl(mint, chainId),
        buildPumpFunTradeUrl(mint, chainId),
      ]);
    }

    if (rows.length === 0 && coinActivities.length > 0) {
      for (const act of coinActivities) {
        const key = act.mint.toLowerCase();
        if (exportedMints.has(key)) continue;
        exportedMints.add(key);
        const chainLabel = getPumpFunChainMeta(act.chainId, act.mint).shortLabel;
        rows.push([
          act.source.toUpperCase(),
          chainLabel,
          act.symbol,
          act.name,
          act.mint,
          'dex',
          act.priceUsd,
          act.priceChange5m.toFixed(2),
          act.priceChange1h.toFixed(2),
          '0.00',
          act.volume5m.toFixed(2),
          '0.00',
          '0.00',
          '0.00',
          act.buyRatio1h.toFixed(1),
          antiRugRiskByMint?.[act.mint]?.score ?? '',
          act.activitySummary,
          buildChainExplorerAccountUrl(act.mint, act.chainId),
          buildPumpFunTradeUrl(act.mint, act.chainId),
        ]);
      }
    }

    if (rows.length === 0) return;

    const header = [
      'Source',
      'Chain',
      'Symbol',
      'Name',
      'Mint_Address',
      'DEX',
      'Price_USD',
      'Change_5m_Pct',
      'Change_1h_Pct',
      'Change_24h_Pct',
      'Volume_5m_USD',
      'Volume_24h_USD',
      'Liquidity_USD',
      'Market_Cap_USD',
      'Buy_Ratio_1h_Pct',
      'Safety_Score',
      'Activity_Summary',
      'Explorer_URL',
      'PumpFun_URL',
    ];

    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadCsvFile(`quenvora-watchlist-${dateStamp}.csv`, header, rows);
  }, [watchlistMints, tokens, newListingsData, coinActivities, antiRugRiskByMint]);

  return (
    <div className="space-y-6">
      {/* Contextual Mode Strip: DEX Daily Trade (+25%–50%) */}
      <div className="flex flex-col items-start gap-1.5 lg:flex-row lg:items-center lg:justify-between lg:gap-3 rounded-lg border border-white/[0.10] bg-[#10192B]/90 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#2DE2B1] whitespace-nowrap">
            <TrendingUp className="h-3.5 w-3.5 shrink-0" />
            <span>DEX DAILY TRADE MODE</span>
          </span>
          <span className="hidden sm:inline text-slate-600" aria-hidden="true">/</span>
          <span className="text-[#F2F6FC]/90 font-medium">
            Target Profit +25% to +50% · Multi-Chain Pump.fun, Raydium &amp; Real-Time New Listings
          </span>
        </div>
        <span className="font-mono text-[11px] text-slate-400">
          Automation &amp; radar separate from Swing Trade mode (Fibonacci &amp; Stochastic)
        </span>
      </div>

      {/* AI Market Heat (1H Volume Sentiment) & Cross-Chain / DEX Volume Comparison */}
      <MarketHeatAndVolumePanel
        tokens={visibleMarketTokens}
        allTokens={tokens}
        activeChain={activeChain}
        loading={loading}
        onSelectToken={(token) => onSelectToken(token)}
      />

      {/* AI Sentiment Insights for User Watchlist (X & Crypto Media) */}
      <WatchlistAiSentimentPanel
        tokens={tokens}
        watchlistMints={watchlistMints}
        coinActivities={coinActivities}
        onToggleWatchlist={onToggleWatchlist}
        onSelectToken={onSelectToken}
        onOpenChart={onOpenChart}
      />

      {/* Visual Volume-Spike Heatmap (Green Bullish / Red Bearish Intensity) */}
      <MarketHeatmap
        tokens={visibleMarketTokens}
        loading={loading}
        selectedMint={activeToken?.mint ?? null}
        spikeMultiplierThreshold={spikeMultiplierThreshold}
        onSelectToken={onSelectToken}
        onOpenChart={onOpenChart}
      />

      {/* 4-Column Market KPI Summary Strip (Clean Hairline Metric Grid) */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 rounded-xl border border-white/[0.10] bg-[#10192B]/80 p-4 sm:p-5">
        <div className="border-t border-white/15 pt-3">
          <p className="text-xs text-slate-400">
            {activeChain === 'all'
              ? 'Multi-Chain Pump.fun Pairs'
              : `${activeChainMeta.label} Altcoins Tracked`}
          </p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-semibold text-[#F2F6FC] tabular-nums">
            {summary.totalTracked}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {activeChain === 'all'
              ? 'Solana, Elysium, HyperEVM, Base, ETH, BSC, Arbitrum, Sui & more'
              : `Top liquidity pairs · ${activeChainMeta.label}`}
          </p>
        </div>

        <div className="border-t border-white/15 pt-3">
          <p className="text-xs text-slate-400">Volume Spikes (&ge;{spikeMultiplierThreshold}x)</p>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`font-mono text-xl sm:text-2xl font-semibold tabular-nums ${
                summary.spikeCount > 0 ? 'text-[#2DE2B1]' : 'text-[#F2F6FC]'
              }`}
            >
              {summary.spikeCount}
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#2DE2B1]">
              <Flame className="h-3.5 w-3.5" />
              {summary.spikeCount > 0 ? 'Active' : 'Normal'}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            5m volume vs 1h average
          </p>
        </div>

        <div className="border-t border-white/15 pt-3">
          <p className="text-xs text-slate-400">Market Buy Ratio (1h)</p>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`font-mono text-xl sm:text-2xl font-semibold tabular-nums ${
                summary.avgBuyRatio >= 50 ? 'text-[#2DE2B1]' : 'text-rose-400'
              }`}
            >
              {summary.avgBuyRatio.toFixed(1)}%
            </span>
            <span className="text-xs text-slate-400">
              {summary.avgBuyRatio >= 52 ? 'Buy Dominant' : summary.avgBuyRatio <= 48 ? 'Sell Pressure' : 'Balanced'}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Aggregate on-chain DEX transactions
          </p>
        </div>

        <div className="border-t border-white/15 pt-3">
          <p className="text-xs text-slate-400">Total 24h Volume</p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-semibold text-[#F2F6FC] tabular-nums">
            {formatCompactUsd(summary.totalVolume24h)}
          </p>
          <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
            {lastUpdated
              ? `Sync · ${new Date(lastUpdated).toLocaleTimeString('en-US')}`
              : 'Waiting for sync...'}
          </p>
        </div>
      </div>

      {/* Smart Entry Technical Scanner Strip (Oversold / Support & Demand · Non-Whale) */}
      <section
        aria-label="Smart Entry Criteria Scanner Oversold and Support Demand"
        className="rounded-xl border border-white/[0.10] bg-[#10192B] p-4 space-y-3"
      >
        <div className="flex flex-col gap-3 border-b border-slate-800/80 pb-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="w-full min-w-0 space-y-1 xl:flex-1">
            <div className="flex items-start sm:items-center gap-2 text-xs font-semibold text-cyan-300">
              <Target className="h-4 w-4 shrink-0 mt-0.5 sm:mt-0" />
              <span className="min-w-0 leading-snug text-balance">
                Smart Entry Criteria · Oversold Coins (RSI &lt; 30) &amp; At Support/Demand (&le;2%)
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-400">
              Auto-scanner highlights <strong className="text-emerald-300">Oversold (RSI &lt; 30)</strong> or <strong className="text-cyan-300">At Support/Demand (&le;2% from support)</strong> tokens with ideal Entry price, Stop-Loss &amp; Take Profit.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] w-full xl:w-auto xl:shrink-0">
            <button
              type="button"
              onClick={() => setFilter(filter === 'smart_entry' ? 'all' : 'smart_entry')}
              className={`rounded-md border px-2.5 py-1 font-medium transition-colors text-center leading-tight ${
                filter === 'smart_entry'
                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                  : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-cyan-500/40'
              }`}
            >
              All Entry Ready ({smartEntryCandidates.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter(filter === 'oversold' ? 'all' : 'oversold')}
              className={`rounded-md border px-2.5 py-1 font-medium transition-colors text-center leading-tight ${
                filter === 'oversold'
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                  : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-emerald-500/40'
              }`}
            >
              Oversold &lt;30 ({tokens.filter((t) => t.smartEntrySignal?.isOversold).length})
            </button>
            <button
              type="button"
              onClick={() => setFilter(filter === 'support_demand' ? 'all' : 'support_demand')}
              className={`rounded-md border px-2.5 py-1 font-medium transition-colors text-center leading-tight ${
                filter === 'support_demand'
                  ? 'border-sky-500/50 bg-sky-500/15 text-sky-200'
                  : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-sky-500/40'
              }`}
            >
              At Support/Demand &le;2% (
              {
                visibleMarketTokens.filter(
                  (t) => t.smartEntrySignal?.atSupportDemand || t.smartEntrySignal?.touchedSupport
                ).length
              }
              )
            </button>
            {onDismissCoin && onRestoreCoin && onClearDismissedCoins && (
              <button
                type="button"
                aria-expanded={showDismissedManager}
                onClick={() => setShowDismissedManager((prev) => !prev)}
                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-sans font-medium transition-colors text-center leading-tight ${
                  showDismissedManager || dismissedCoins.length > 0
                    ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                    : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-amber-500/40'
                }`}
              >
                <EyeOff className="h-3 w-3 shrink-0" />
                <span>Hidden ({dismissedCoins.length})</span>
              </button>
            )}
          </div>
        </div>

        {showDismissedManager && onDismissCoin && onRestoreCoin && onClearDismissedCoins && (
          <DismissedCoinsManager
            dismissedCoins={dismissedCoins}
            onDismissCoin={onDismissCoin}
            onRestoreCoin={onRestoreCoin}
            onClearDismissedCoins={onClearDismissedCoins}
            onClose={() => setShowDismissedManager(false)}
            knownCoins={tokens.map((t) => ({
              mint: t.mint,
              symbol: t.symbol,
              name: t.name,
            }))}
          />
        )}

        {smartEntryCandidates.length === 0 ? (
          <p className="text-xs text-slate-400">
            No active coins currently qualify for RSI Oversold (&lt;30) or At Support/Demand (&le;2%). Use the <strong className="text-cyan-300">Re-test Alert</strong> button inside the Chart or reset your hidden coins list.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
            {smartEntryCandidates.slice(0, 6).map((tok, idx) => {
              const sig = tok.smartEntrySignal!;
              const sigEv =
                sig.expectancy ??
                evaluateCoinExpectancyProfile({
                  priceUsd: tok.priceUsd,
                  liquidityUsd: tok.liquidityUsd,
                  marketCap: tok.marketCap,
                  buyPressurePct: tok.buyRatio1h,
                  rugSafetyScore: tok.safetyScore,
                  priceChange1h: tok.priceChange1h,
                  priceChange24h: tok.priceChange24h,
                  tp1PctOverride: sig.recommendedTp1Pct,
                  tp2PctOverride: sig.recommendedTp2Pct,
                });
              return (
                <div
                  key={`${tok.chainId || 'chain'}-${tok.mint.toLowerCase()}-${tok.pairAddress || idx}`}
                  className="min-w-0 overflow-hidden rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span translate="no" className="notranslate font-display text-xs font-bold text-slate-100">
                          {tok.symbol}
                        </span>
                        {(() => {
                          const cm = getPumpFunChainMeta(tok.chainId, tok.mint);
                          return (
                            <span
                              translate="no"
                              className={`notranslate rounded border px-1 py-0.5 font-mono text-[9px] font-semibold leading-none ${cm.badgeClass}`}
                            >
                              {cm.shortLabel}
                            </span>
                          );
                        })()}
                        <span className="font-mono text-[10px] font-semibold text-cyan-300">
                          · {sig.confluenceLabel}
                        </span>
                      </div>
                      <p translate="no" className="notranslate font-mono text-[11px] text-slate-400 tabular-nums">
                        {formatPrice(tok.priceUsd)} · RSI {sig.rsi14.toFixed(1)} · Support{' '}
                        {formatPrice(sig.supportPrice)} ({sig.distanceToSupportPct >= 0 ? '+' : ''}
                        {sig.distanceToSupportPct.toFixed(1)}%)
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        translate="no"
                        className={`notranslate font-mono text-[11px] font-semibold tabular-nums ${
                          sigEv.expectedPct >= 10 ? 'text-emerald-300' : 'text-cyan-300'
                        }`}
                      >
                        E={sigEv.expectedPct >= 0 ? '+' : ''}
                        {sigEv.expectedPct.toFixed(1)}%
                      </span>
                      {onDismissCoin && (
                        <button
                          type="button"
                          onClick={() =>
                            onDismissCoin({
                              mint: tok.mint,
                              symbol: tok.symbol,
                              name: tok.name,
                              reason: 'Hidden from Smart Entry Criteria',
                            })
                          }
                          aria-label={`Dismiss ${tok.symbol}`}
                          title={`Dismiss ${tok.symbol}`}
                          className="inline-flex items-center justify-center rounded border border-slate-700/80 bg-slate-800/70 p-1 text-slate-400 hover:border-amber-500/45 hover:text-amber-200 transition-colors shrink-0"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p translate="no" className="notranslate font-mono text-[11px] text-slate-200 tabular-nums">
                    Entry <strong className="text-sky-300">{formatPrice(sig.recommendedEntryPrice)}</strong>
                    {' · '}
                    TP1 <strong className="text-emerald-300">{formatPrice(sig.recommendedTp1Price)}</strong> (+
                    {sig.recommendedTp1Pct.toFixed(0)}%)
                    {' · '}
                    TP2 <strong className="text-emerald-200">{formatPrice(sig.recommendedTp2Price)}</strong> (+
                    {sig.recommendedTp2Pct.toFixed(0)}%)
                  </p>

                  <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-2">
                    {sig.entrySyaratAlasan}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectToken(tok);
                        onOpenChart(tok);
                      }}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-cyan-500/50 hover:text-cyan-200 transition-colors leading-tight"
                    >
                      <BarChart2 className="h-3 w-3 shrink-0" />
                      <span>Chart &amp; Entry</span>
                    </button>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <a
                        href={buildPumpFunTradeUrl(tok.mint, tok.chainId)}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-mobile-direct-app="1"
                        translate="no"
                        className="notranslate inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-slate-800 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-slate-700 transition-colors leading-tight"
                      >
                        <span>Pump.fun</span>
                        <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                      </a>
                      <a
                        href={buildChainDexTradeUrl({
                          action: 'buy',
                          mint: tok.mint,
                          pairAddress: tok.pairAddress,
                          chainId: tok.chainId,
                          dexUrl: tok.url,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-mobile-direct-app="1"
                        className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/30 transition-colors leading-tight"
                      >
                        <span>
                          {!tok.chainId || tok.chainId === 'solana'
                            ? 'Buy 0.01 SOL'
                            : `Buy on ${getChainDexLabel(tok.chainId, tok.mint)}`}
                        </span>
                        <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                      </a>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Main Split Workspace: Left Data Grid (8 cols) + Right Token Inspector (4 cols) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left: Search, Filter Tabs, and High-Density Table */}
        <div className="lg:col-span-8 min-w-0 overflow-hidden rounded-xl border border-white/[0.10] bg-[#10192B]">
          <div className="space-y-3 border-b border-slate-800 p-4">
            {/* Row 1: Search + Safety & View Controls */}
            <form onSubmit={handleRemoteSearch} className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="flex w-full sm:w-auto sm:flex-1 sm:min-w-[260px] items-center gap-2">
                <div className="relative flex-1 sm:max-w-sm">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      if (!e.target.value.trim()) {
                        searchAbortRef.current?.abort();
                        setRemoteResults([]);
                        setRemoteError(null);
                        setRemoteSearchedQuery('');
                      }
                    }}
                    placeholder="Search tokens across all chains (symbol, name, Solana/0x/Sui/TON)..."
                    className="w-full min-h-[40px] sm:min-h-0 rounded-lg border border-slate-700/90 bg-[#090D16] py-2 sm:py-1.5 pl-8 pr-8 text-sm sm:text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => {
                        searchAbortRef.current?.abort();
                        setSearchQuery('');
                        setRemoteResults([]);
                        setRemoteError(null);
                        setRemoteSearchedQuery('');
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-200"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={searchingRemote || searchQuery.trim().length < 2}
                  className="inline-flex min-h-[40px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 sm:py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40 transition-colors shrink-0"
                >
                  <span className="sm:hidden">{searchingRemote ? '...' : 'Search'}</span>
                  <span className="hidden sm:inline">{searchingRemote ? 'Searching...' : 'Search All Chains'}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-pressed={hideHighRisk}
                  onClick={toggleHideHighRisk}
                  title={
                    hideHighRisk
                      ? 'Hiding tokens with low safety scores (<55). Click to show all.'
                      : 'Automatically hide tokens with low safety scores to focus on safer assets'
                  }
                  className={`inline-flex min-h-[36px] sm:min-h-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors leading-tight ${
                    hideHighRisk
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  <span>Hide High-Risk</span>
                  {totalHighRiskCount > 0 && (
                    <span className="font-mono text-[10px] opacity-80 tabular-nums">
                      ({totalHighRiskCount})
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  aria-pressed={compactView}
                  onClick={toggleCompactView}
                  title={
                    compactView
                      ? 'Switch back to standard row view'
                      : 'Enable Compact View to fit more tokens with less scrolling'
                  }
                  className={`inline-flex min-h-[36px] sm:min-h-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors leading-tight ${
                    compactView
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Rows3 className="h-3.5 w-3.5 shrink-0" />
                  <span>Compact View</span>
                </button>
                {watchlistMints.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportWatchlistCsv}
                    title="Export current Watchlist tokens to CSV"
                    className="inline-flex min-h-[36px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 transition-colors leading-tight"
                  >
                    <Download className="h-3.5 w-3.5 shrink-0" />
                    <span>Export Watchlist CSV ({watchlistMints.length})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onRefresh}
                  aria-label="Refresh market data"
                  className="inline-flex min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-800/60 p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors shrink-0"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </form>

            {/* Row 1.25: Adaptive Refresh Rate Presets + Pause/Live Control */}
            {onChangeRefreshRateSec && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#090D16] px-2.5 py-2 sm:py-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 mr-0.5">
                    <Clock className="h-3 w-3 text-emerald-400 shrink-0" />
                    <span>Refresh Rate:</span>
                  </span>
                  {(
                    [
                      { sec: 3, label: 'Turbo 3s' },
                      { sec: 5, label: 'Fast 5s' },
                      { sec: 10, label: 'Standard 10s' },
                      { sec: 20, label: 'Eco 20s' },
                    ] as const
                  ).map((preset) => {
                    const activePreset = refreshRateSec === preset.sec;
                    return (
                      <button
                        key={preset.sec}
                        type="button"
                        aria-pressed={activePreset}
                        onClick={() => onChangeRefreshRateSec(preset.sec)}
                        className={`inline-flex min-h-[34px] sm:min-h-0 items-center rounded-md border px-2.5 py-1 sm:px-2 sm:py-0.5 font-mono text-[11px] font-medium transition-colors tabular-nums leading-tight ${
                          activePreset
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                            : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                {onToggleAutoRefreshPause && (
                  <button
                    type="button"
                    aria-pressed={!isAutoRefreshPaused}
                    onClick={onToggleAutoRefreshPause}
                    className={`inline-flex min-h-[34px] sm:min-h-0 items-center gap-1.5 rounded-md border px-2.5 py-1 sm:px-2 sm:py-0.5 font-mono text-[11px] font-semibold transition-colors leading-tight ${
                      !isAutoRefreshPaused
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                        : 'border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                        !isAutoRefreshPaused ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                      }`}
                    />
                    <span>{!isAutoRefreshPaused ? 'Live Auto-Scan' : 'Paused (Resume)'}</span>
                  </button>
                )}
              </div>
            )}

            {/* Row 1.5: Multi-Chain Network Switcher */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <span className="text-[11px] font-medium text-slate-400 shrink-0 mr-0.5">
                Chain Network:
              </span>
              {PUMPFUN_CHAIN_LIST.map((chain) => {
                const isChainSelected = activeChain === chain.id;
                const nlCount =
                  filter === 'new_listings' ? newListingsData?.chainCounts?.[chain.id] : undefined;
                return (
                  <button
                    key={chain.id}
                    type="button"
                    onClick={() => handleSelectChain(chain.id)}
                    className={`inline-flex min-h-[36px] sm:min-h-0 items-center gap-1 rounded-md border px-2.5 py-1.5 sm:px-2 sm:py-1 font-mono text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      isChainSelected
                        ? chain.badgeClass
                        : 'border-slate-800 bg-[#090D16] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <span>
                      {chain.id === 'all' ? 'All Chains' : `${chain.shortLabel} · ${chain.label}`}
                    </span>
                    {typeof nlCount === 'number' && (
                      <span className="opacity-80 tabular-nums">({nlCount})</span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Row 2: Full-width Segmented Filter Tabs */}
            <div className="flex items-center gap-1 rounded-lg bg-[#090D16] p-1 border border-slate-800/80 overflow-x-auto">
              {(
                [
                  { id: 'all', label: 'All Pairs' },
                  {
                    id: 'new_listings',
                    label: `New Listings 24h (${newListingsCallCount})`,
                  },
                  { id: 'smart_entry', label: `Entry Ready (${smartEntryCandidates.length})` },
                  { id: 'oversold', label: 'Oversold <30' },
                  { id: 'support_demand', label: 'At Support/Demand' },
                  { id: 'trending', label: 'Trending AI' },
                  { id: 'overbought', label: 'Overbought' },
                  { id: 'spikes', label: 'Volume Spikes' },
                  { id: 'bullish', label: 'Buy Momentum' },
                  { id: 'watchlist', label: `Watchlist (${watchlistMints.length})` },
                ] as const
              ).map((tab) => {
                const isNewTab = tab.id === 'new_listings';
                const isActive = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`inline-flex min-h-[36px] sm:min-h-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? isNewTab
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-slate-800 text-slate-50'
                        : isNewTab
                        ? 'text-emerald-400/90 hover:bg-emerald-500/10 hover:text-emerald-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {isNewTab && (
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          newListingsCallCount > 0 ? 'bg-emerald-400 animate-pulse' : 'bg-emerald-500/60'
                        }`}
                      />
                    )}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Dedicated Real-Time 24h On-Chain New Listings Radar & Strict Call Filter Strip */}
          {filter === 'new_listings' && (
            <div className="border-b border-slate-800 bg-[#0A111D] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                    <Sparkles className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    On-Chain New Listings Radar (Last 24h)
                  </span>
                  <span
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                      isAutoRefreshPaused
                        ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                        : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    }`}
                  >
                    {isAutoRefreshPaused ? 'Paused' : `Live ${newListingsCountdown}s`}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
                  <span className="text-slate-400">
                    24h: <strong className="text-slate-200">{newListingsData?.radar24hCount ?? 0}</strong>
                  </span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="text-slate-400">
                    Radar (&le;{formatRadarAgeWindowLabel(newListingsMaxAgeMin)}):{' '}
                    <strong className="text-cyan-300">
                      {newListingsData?.radarAgeMatchedCount ?? 0}
                    </strong>
                  </span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="text-slate-400">
                    Passed Call (&ge;25%):{' '}
                    <strong className="text-emerald-400">{newListingsCallCount}</strong>
                  </span>
                  <button
                    type="button"
                    disabled={newListingsLoading}
                    onClick={() => void fetchNewListings(true)}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] font-sans font-medium text-slate-200 hover:text-white disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${newListingsLoading ? 'animate-spin' : ''}`} />
                    Scan Now
                  </button>
                </div>
              </div>

              {/* Controls: Adjustable Max Release Age + Whale & Strict >=25% Profit Filter */}
              <div className="grid grid-cols-1 gap-2.5 xl:grid-cols-12">
                {/* Max Listing Age for Radar */}
                <div className="xl:col-span-7 rounded-lg border border-slate-800/90 bg-[#090D16] p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                      <Clock className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                      Max Listing Age for Radar (Default 1 Hour)
                    </span>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const parsed = Number(customAgeMinutesInput);
                        if (Number.isFinite(parsed) && parsed >= 5) {
                          updateNewListingsMaxAge(parsed);
                        }
                      }}
                      className="inline-flex items-center gap-1"
                    >
                      <input
                        type="number"
                        min={5}
                        max={1440}
                        step={5}
                        value={customAgeMinutesInput}
                        onChange={(e) => setCustomAgeMinutesInput(e.target.value)}
                        aria-label="Custom max listing age in minutes"
                        className="w-16 rounded border border-slate-700 bg-[#0F1623] px-2 py-0.5 font-mono text-[11px] text-slate-100 tabular-nums focus:border-cyan-500 focus:outline-none"
                      />
                      <span className="text-[10px] text-slate-400">min</span>
                      <button
                        type="submit"
                        className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-500/25"
                      >
                        Apply
                      </button>
                    </form>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {NEW_LISTING_AGE_PRESETS.map((preset) => {
                      const active = newListingsMaxAgeMin === preset.minutes;
                      return (
                        <button
                          key={preset.minutes}
                          type="button"
                          onClick={() => updateNewListingsMaxAge(preset.minutes)}
                          className={`rounded px-2 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'border border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
                              : 'border border-slate-800 bg-[#0F1623] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          &le; {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Strict Call & Whale Entry Controls */}
                <div className="xl:col-span-5 rounded-lg border border-slate-800/90 bg-[#090D16] p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                      <SlidersHorizontal className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      High-Prob Call &amp; &ge;25% Opp Filter
                    </span>
                    <button
                      type="button"
                      aria-pressed={newListingsStrictOnly}
                      onClick={toggleNewListingsStrictOnly}
                      className={`rounded px-2 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        newListingsStrictOnly
                          ? 'border border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                          : 'border border-amber-500/40 bg-amber-500/15 text-amber-200'
                      }`}
                    >
                      {newListingsStrictOnly ? 'Strict Call Only' : 'All in Radar'}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <span className="inline-flex items-center gap-1 text-[10px] text-slate-400 mr-1">
                      <Users className="h-3 w-3 text-slate-400" />
                      Whales:
                    </span>
                    {[
                      { value: 0, label: 'Any (≥25% Opp)' },
                      { value: 1, label: '≥1 Whale' },
                      { value: 2, label: '≥2 Whales' },
                      { value: 3, label: '≥3 Whales' },
                    ].map((opt) => {
                      const active = newListingsMinWhales === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => updateNewListingsMinWhales(opt.value)}
                          className={`rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'border border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                              : 'border border-slate-800 bg-[#0F1623] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {newListingsError && (
                <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {newListingsError}
                </div>
              )}
            </div>
          )}

          {hideHighRisk && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-emerald-500/5 px-4 py-2 text-xs">
              <div className="flex items-center gap-2 text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Safety Filter Active:{' '}
                  <strong className="font-mono tabular-nums">{hiddenByRiskCount}</strong> High-Risk coins (safety score &lt; 55) hidden.
                </span>
              </div>
              {hiddenByRiskCount > 0 && (
                <button
                  type="button"
                  onClick={toggleHideHighRisk}
                  className="font-medium text-slate-300 hover:text-white underline underline-offset-4 whitespace-nowrap"
                >
                  Show All
                </button>
              )}
            </div>
          )}

          {/* Remote Search Results Drawer (Multi-Chain Global DEX Search) */}
          {remoteError && (
            <div className="border-b border-slate-800 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
              {remoteError}
            </div>
          )}

          {searchingRemote && remoteResults.length === 0 && searchQuery.trim().length >= 2 && (
            <div className="border-b border-slate-800 bg-[#0B111D] px-4 py-3 text-xs text-slate-300 flex items-center gap-2">
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#2DE2B1] shrink-0" />
              <span>Searching &ldquo;{searchQuery.trim()}&rdquo; across all blockchain networks...</span>
            </div>
          )}

          {!searchingRemote &&
            remoteResults.length === 0 &&
            remoteSearchedQuery.length >= 2 &&
            remoteSearchedQuery === searchQuery.trim() &&
            !remoteError && (
              <div className="border-b border-slate-800 bg-[#0B111D] px-4 py-3 text-xs text-slate-400">
                No active DEX pools found for &ldquo;{remoteSearchedQuery}&rdquo;. Try entering the full token contract or pair address.
              </div>
            )}

          {remoteResults.length > 0 && (
            <div className="border-b border-slate-800 bg-[#0B111D] p-3.5 sm:p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-200">
                  All-Chain Search Results ({remoteResults.length} found)
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setRemoteResults([]);
                    setRemoteSearchedQuery('');
                  }}
                  className="text-xs text-slate-400 hover:text-slate-200"
                >
                  Close results
                </button>
              </div>
              <div className="grid max-h-[420px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                {remoteResults.slice(0, 32).map((item, idx) => {
                  const cm = getPumpFunChainMeta(item.chainId, item.mint);
                  const ch1h = Number.isFinite(item.priceChange1h) ? item.priceChange1h : 0;
                  return (
                    <div
                      key={`${item.chainId || 'chain'}-${item.mint.toLowerCase()}-${item.pairAddress || idx}`}
                      className="flex flex-col justify-between gap-2 rounded-lg border border-slate-800 bg-[#0F1623] p-3 hover:border-slate-700 transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-xs font-semibold text-slate-100 flex items-center gap-1.5 min-w-0">
                            <span className="truncate">{item.symbol}</span>
                            <span className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold shrink-0 ${cm.badgeClass}`}>
                              {cm.shortLabel}
                            </span>
                            <span className="font-normal text-slate-400 truncate">· {item.name}</span>
                          </p>
                          <span
                            className={`font-mono text-[11px] font-semibold tabular-nums shrink-0 ${
                              ch1h >= 0 ? 'text-[#2DE2B1]' : 'text-rose-400'
                            }`}
                          >
                            {formatSignedPct(ch1h)} 1h
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-slate-400 tabular-nums truncate">
                          {formatPrice(item.priceUsd)} · Liq {formatCompactUsd(item.liquidityUsd)} · Vol {formatCompactUsd(item.volume24h)}
                        </p>
                        <p className="font-mono text-[10px] text-slate-500 truncate">
                          {cm.label} · {item.dexId} · {shortenAddress(item.mint, 5)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            onAddCustomMint(item);
                            onSelectToken(item);
                            onOpenChart(item);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-[#7C5CFF]/40 bg-[#7C5CFF]/15 px-2.5 py-1 text-[11px] font-medium text-[#C4B5FD] hover:bg-[#7C5CFF]/25 transition-colors whitespace-nowrap"
                        >
                          <BarChart2 className="h-3 w-3" />
                          Chart &amp; Analysis
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onAddCustomMint(item);
                            onAnalyzeSentiment(item);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:bg-cyan-500/20 transition-colors whitespace-nowrap"
                        >
                          <Sparkles className="h-3 w-3" />
                          Sentiment
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onAddCustomMint(item);
                            onSelectToken(item);
                          }}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-400 hover:bg-emerald-500/25 transition-colors whitespace-nowrap"
                        >
                          <Plus className="h-3 w-3" />
                          Track
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Mobile Card Feed (< 768px) — Dedicated Phone Layout */}
          <div className="md:hidden divide-y divide-slate-800/70">
            {(filter === 'new_listings' ? newListingsLoading && newListingsItems.length === 0 : loading && tokens.length === 0) ? (
              <div className="p-3.5 space-y-2.5">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <div key={idx} className="h-20 w-full rounded-lg bg-slate-800/45" />
                ))}
              </div>
            ) : filteredTokens.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-400 space-y-2">
                <p>
                  {filter === 'new_listings'
                    ? 'No new pairs match the current filter yet.'
                    : `No ${activeChainMeta.label} pairs match the current filter.`}
                </p>
                {hideHighRisk && hiddenByRiskCount > 0 && filter !== 'new_listings' && (
                  <button
                    type="button"
                    onClick={toggleHideHighRisk}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200"
                  >
                    Show High-Risk Coins
                  </button>
                )}
              </div>
            ) : (
              displayedTokens.map((token, idx) => {
                const chainMeta = getPumpFunChainMeta(token.chainId, token.mint);
                const isSelected =
                  activeToken?.mint === token.mint &&
                  (!activeToken?.chainId || !token.chainId || activeToken.chainId === token.chainId);
                const isWatched = watchlistMintSet.has(token.mint);
                const hasSpike =
                  token.volumeSpikeRatio >= spikeMultiplierThreshold &&
                  token.liquidityUsd >= 25000;
                const trend = getTokenTrend(token);
                const smartSig = token.smartEntrySignal;
                const mobileTrendLabel =
                  smartSig?.isOversold
                    ? 'Oversold'
                    : smartSig?.atSupportDemand
                    ? 'At Support'
                    : trend?.label ?? 'Neutral';
                const mobileTrendClass =
                  mobileTrendLabel === 'Oversold' || mobileTrendLabel === 'Trending'
                    ? 'text-[#2DE2B1]'
                    : mobileTrendLabel === 'At Support'
                    ? 'text-cyan-300'
                    : mobileTrendLabel === 'Overbought'
                    ? 'text-amber-400'
                    : 'text-slate-300';
                const pct1hPos = token.priceChange1h >= 0;
                const pct5mPos = token.priceChange5m >= 0;
                return (
                  <div
                    key={`${token.chainId || 'chain'}-${token.mint.toLowerCase()}-${token.pairAddress || idx}`}
                    onClick={() => handleInspectAndSelectToken(token)}
                    className={`p-3.5 space-y-2.5 transition-colors cursor-pointer ${
                      isSelected ? 'bg-[#15223B]' : 'hover:bg-[#131D33]/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {token.logoUri ? (
                          <img
                            src={token.logoUri}
                            alt={token.symbol}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="h-8 w-8 rounded-full bg-slate-800 object-cover shrink-0"
                          />
                        ) : (
                          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-800 font-mono text-[11px] font-bold text-slate-200 shrink-0">
                            {token.symbol.slice(0, 2)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-display text-sm font-bold text-[#F2F6FC] truncate">
                              {token.symbol}
                            </span>
                            <span
                              className={`rounded border px-1 py-0.5 font-mono text-[9px] font-semibold shrink-0 ${chainMeta.badgeClass}`}
                            >
                              {chainMeta.shortLabel}
                            </span>
                            {hasSpike && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-[#2DE2B1]/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#2DE2B1] shrink-0">
                                {token.volumeSpikeRatio.toFixed(1)}x
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-400 truncate">
                            {token.name} · {token.dexId}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="font-mono text-xs font-semibold text-[#F2F6FC] tabular-nums">
                          {formatPrice(token.priceUsd)}
                        </p>
                        <p
                          className={`font-mono text-[11px] font-semibold tabular-nums ${
                            pct1hPos ? 'text-[#2DE2B1]' : 'text-rose-400'
                          }`}
                        >
                          {formatSignedPct(token.priceChange1h)} (1h)
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg border border-white/[0.06] bg-[#0B1220] px-2.5 py-1.5 font-mono text-[10px] tabular-nums">
                      <div>
                        <span className="text-slate-500 block">5m</span>
                        <span className={pct5mPos ? 'text-[#2DE2B1]' : 'text-rose-400'}>
                          {formatSignedPct(token.priceChange5m)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Liquidity</span>
                        <span className="text-slate-200">{formatCompactUsd(token.liquidityUsd)}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">AI Trend</span>
                        <span className={mobileTrendClass}>{mobileTrendLabel}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenChart(token);
                        }}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#2DE2B1]/35 bg-[#2DE2B1]/10 px-3 py-1.5 text-xs font-semibold text-[#2DE2B1]"
                      >
                        <BarChart2 className="h-3.5 w-3.5" />
                        <span>Open Chart</span>
                      </button>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAnalyzeSentiment(token);
                          }}
                          className="inline-flex min-h-[38px] items-center rounded-md border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200"
                        >
                          Sentiment
                        </button>
                        <button
                          type="button"
                          aria-label={isWatched ? 'Remove from watchlist' : 'Add to watchlist'}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleWatchlist(token.mint);
                          }}
                          className={`inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md border p-2 ${
                            isWatched
                              ? 'border-amber-400/50 bg-amber-500/15 text-amber-300'
                              : 'border-slate-700 bg-slate-800/70 text-slate-400'
                          }`}
                        >
                          <Bookmark className={`h-4 w-4 ${isWatched ? 'fill-amber-300' : ''}`} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* High-Density Altcoin Market Table (Tablet & Laptop >= 768px) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-400">
                  <th className={`${compactView ? 'py-1.5 pl-3 pr-2' : 'py-2.5 pl-4 pr-2'}`}>
                    Token / DEX
                  </th>
                  <th className={`px-2 ${compactView ? 'py-1.5' : 'py-2.5'} text-right`}>Price USD</th>
                  <th className={`px-2 ${compactView ? 'py-1.5' : 'py-2.5'} text-right`}>5m / 1h</th>
                  <th className={`px-2 ${compactView ? 'py-1.5' : 'py-2.5'} text-right`}>24h</th>
                  <th className={`px-2 ${compactView ? 'py-1.5' : 'py-2.5'} text-right`}>
                    5m Vol / Spike
                  </th>
                  <th className={`px-2 ${compactView ? 'py-1.5' : 'py-2.5'} text-right`}>Liquidity</th>
                  <th className={`px-2 ${compactView ? 'py-1.5' : 'py-2.5'} text-left`}>
                    Top Whale (PnL)
                  </th>
                  <th className={`px-2 ${compactView ? 'py-1.5' : 'py-2.5'} text-left`}>AI Trend (1h)</th>
                  <th className={`px-2 ${compactView ? 'py-1.5' : 'py-2.5'} text-center`}>Chart</th>
                  <th className={`${compactView ? 'py-1.5 pl-2 pr-3' : 'py-2.5 pl-2 pr-4'} text-right`}>
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className={`divide-y divide-slate-800/70 ${compactView ? 'text-[11px]' : 'text-xs'}`}>
                {(filter === 'new_listings' ? newListingsLoading && newListingsItems.length === 0 : loading && tokens.length === 0) ? (
                  Array.from({ length: compactView ? 12 : 8 }).map((_, idx) => (
                    <tr key={idx} className={compactView ? 'h-8' : 'h-11'}>
                      <td colSpan={10} className={compactView ? 'px-3 py-1' : 'px-4 py-2'}>
                        <div className={`${compactView ? 'h-3.5' : 'h-5'} w-full rounded bg-slate-800/50`} />
                      </td>
                    </tr>
                  ))
                ) : filteredTokens.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-10 text-center text-sm text-slate-400 space-y-2.5">
                      {filter === 'new_listings' ? (
                        <>
                          <p>
                            {newListingsStrictOnly && newListingsItems.length > 0
                              ? `${newListingsItems.length} new coins detected in radar (≤ ${formatRadarAgeWindowLabel(
                                  newListingsMaxAgeMin
                                )}), but none have passed the strict call filter (Whale + High Prob + EV ≥25%) yet.`
                              : `No newly listed coins ≤ ${formatRadarAgeWindowLabel(
                                  newListingsMaxAgeMin
                                )} match the current criteria. Try expanding the listing age window (e.g. 2–6 hours) or showing all in radar.`}
                          </p>
                          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                            {newListingsStrictOnly && newListingsItems.length > 0 && (
                              <button
                                type="button"
                                onClick={toggleNewListingsStrictOnly}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25"
                              >
                                Show All in Radar ({newListingsItems.length})
                              </button>
                            )}
                            {newListingsMaxAgeMin < 360 && (
                              <button
                                type="button"
                                onClick={() => updateNewListingsMaxAge(360)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25"
                              >
                                Expand Radar to &le; 6 Hours
                              </button>
                            )}
                          </div>
                        </>
                      ) : (
                        <>
                          <p>
                            {hideHighRisk && hiddenByRiskCount > 0
                              ? `All ${hiddenByRiskCount} matching tokens are classified as High-Risk and hidden by the safety filter.`
                              : `No ${activeChainMeta.label} pairs match the current filter. Try searching in the DEX bar or switching networks.`}
                          </p>
                          {hideHighRisk && hiddenByRiskCount > 0 && (
                            <button
                              type="button"
                              onClick={toggleHideHighRisk}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white"
                            >
                              Show High-Risk Coins
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                ) : (
                  displayedTokens.map((token, idx) => {
                    const sec = getTokenSecurity(token);
                    const hasSpike =
                      token.volumeSpikeRatio >= spikeMultiplierThreshold &&
                      token.liquidityUsd >= 25000;
                    const isRowSelected =
                      activeToken?.mint === token.mint &&
                      (!activeToken?.chainId || !token.chainId || activeToken.chainId === token.chainId);
                    return (
                      <MarketTokenRow
                        key={`${token.chainId || 'chain'}-${token.mint.toLowerCase()}-${token.pairAddress || idx}`}
                        token={token}
                        isSelected={isRowSelected}
                        isWatched={watchlistMintSet.has(token.mint)}
                        hasSpike={hasSpike}
                        compactView={compactView}
                        isNewListingsTab={filter === 'new_listings'}
                        trend={getTokenTrend(token)}
                        secScore={sec.score}
                        secIsHighRisk={sec.isHighRisk}
                        secFirstReason={sec.reasons[0]}
                        nlMeta={newListingByMint.get(token.mint)}
                        whaleList={topWhalesByMint[token.mint]}
                        onSelectToken={handleInspectAndSelectToken}
                        onToggleWatchlist={onToggleWatchlist}
                        onOpenChart={onOpenChart}
                        onAnalyzeSentiment={onAnalyzeSentiment}
                        onDismissCoin={onDismissCoin}
                      />
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {filteredTokens.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 bg-[#0B111D] px-4 py-2.5 text-xs">
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                Showing <strong className="text-slate-100">{displayedTokens.length}</strong> of{' '}
                <strong className="text-slate-100">{filteredTokens.length}</strong> coins
              </span>
              {filteredTokens.length > 15 && (
                <div className="flex flex-wrap items-center gap-2">
                  {displayedTokens.length < filteredTokens.length && (
                    <>
                      <button
                        type="button"
                        onClick={() => setVisibleRowLimit((prev) => prev + 15)}
                        className="rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
                      >
                        Show 15 More
                      </button>
                      <button
                        type="button"
                        onClick={() => setVisibleRowLimit(filteredTokens.length)}
                        className="rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                      >
                        All ({filteredTokens.length})
                      </button>
                    </>
                  )}
                  {displayedTokens.length > 15 && (
                    <button
                      type="button"
                      onClick={() => setVisibleRowLimit(15)}
                      className="rounded-md border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-white"
                    >
                      Compact (15)
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Active Token Live Telemetry & Sentiment Trigger */}
        <div className="lg:col-span-4 min-w-0 overflow-hidden rounded-xl border border-slate-800 bg-[#0F1623] p-4 sm:p-5 space-y-5">
          {activeToken ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2.5 border-b border-slate-800 pb-4">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {activeToken.logoUri ? (
                    <img
                      src={activeToken.logoUri}
                      alt={activeToken.symbol}
                      referrerPolicy="no-referrer"
                      className="h-9 w-9 shrink-0 rounded-full bg-slate-800 object-cover"
                    />
                  ) : (
                    <div translate="no" className="notranslate flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800 font-mono text-xs font-bold text-slate-200">
                      {activeToken.symbol.slice(0, 3)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 translate="no" className="notranslate font-display text-base font-bold text-slate-50 truncate">
                        {activeToken.symbol} / USD
                      </h3>
                      {(() => {
                        const cm = getPumpFunChainMeta(activeToken.chainId, activeToken.mint);
                        return (
                          <span
                            translate="no"
                            className={`notranslate rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${cm.badgeClass}`}
                          >
                            {cm.shortLabel}
                          </span>
                        );
                      })()}
                    </div>
                    <p translate="no" className="notranslate text-xs text-slate-400 truncate">
                      {activeToken.name} · {activeToken.dexId}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {onDismissCoin && (
                    <button
                      type="button"
                        onClick={() =>
                          onDismissCoin({
                            mint: activeToken.mint,
                            symbol: activeToken.symbol,
                            name: activeToken.name,
                            reason: 'Hidden from Market Inspector',
                          })
                        }
                        title={`Hide ${activeToken.symbol} permanently`}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-amber-500/45 hover:text-amber-200 transition-colors leading-tight"
                      >
                        <EyeOff className="h-3 w-3 shrink-0" />
                        <span>Hide Token</span>
                      </button>
                  )}
                  <a
                    href={activeToken.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-slate-600 hover:text-white transition-colors leading-tight"
                  >
                    <span translate="no" className="notranslate">DEX</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                </div>
              </div>

              {/* Price + Live Change */}
              <div className="space-y-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span translate="no" className="notranslate font-mono text-xl sm:text-2xl font-bold text-slate-50 tabular-nums">
                    {formatPrice(activeToken.priceUsd)}
                  </span>
                  <span
                    translate="no"
                    className={`notranslate inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums ${
                      activeToken.priceChange1h >= 0 ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {activeToken.priceChange1h >= 0 ? (
                      <TrendingUp className="h-3.5 w-3.5" />
                    ) : (
                      <TrendingDown className="h-3.5 w-3.5" />
                    )}
                    {formatSignedPct(activeToken.priceChange1h)} (1h)
                  </span>
                </div>
                <p className="font-mono text-[11px] text-slate-500 truncate">
                  Mint: <span translate="no" className="notranslate">{activeToken.mint}</span>
                </p>
                {activeTokenSecurity && (
                  <div className="mt-2 rounded-lg border border-slate-800/90 bg-[#090D16] px-3 py-2 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1.5 font-semibold ${
                          activeTokenSecurity.level === 'Low'
                            ? 'text-emerald-400'
                            : activeTokenSecurity.level === 'Medium'
                            ? 'text-amber-400'
                            : 'text-red-400'
                        }`}
                      >
                        {activeTokenSecurity.level === 'Low' ? (
                          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                        ) : activeTokenSecurity.level === 'Medium' ? (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>Security: {activeTokenSecurity.level} Risk</span>
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <span translate="no" className="notranslate font-mono text-[11px] font-semibold text-slate-200 tabular-nums">
                          Score {activeTokenSecurity.score}/100
                        </span>
                        <button
                          type="button"
                          onClick={() => setRiskModalToken(activeToken)}
                          className="rounded border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[10px] font-medium text-slate-200 hover:border-[#2DE2B1]/50 hover:text-[#2DE2B1] transition-colors leading-tight"
                        >
                          Risk Details
                        </button>
                      </div>
                    </div>
                    {activeTokenSecurity.reasons.length > 0 && (
                      <p className="text-[11px] text-slate-400 leading-snug">
                        {activeTokenSecurity.reasons.slice(0, 2).join(' · ')}
                      </p>
                    )}
                  </div>
                )}

                {activeNewListingMeta && (
                  <div className="mt-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                        <span>New Listing ({activeNewListingMeta.ageLabel})</span>
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          activeNewListingMeta.callQualified
                            ? 'bg-emerald-500/20 text-emerald-200'
                            : 'bg-amber-500/20 text-amber-200'
                        }`}
                      >
                        {activeNewListingMeta.callQualified ? 'CALL ≥25% PASSED' : 'RADAR WATCH'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                      <div className="min-w-0">
                        <span className="block text-[10px] text-slate-400">Upside Prob.</span>
                        <strong translate="no" className="notranslate text-emerald-300">
                          {activeNewListingMeta.upsideProbabilityPct}%
                        </strong>
                      </div>
                      <div className="min-w-0">
                        <span className="block text-[10px] text-slate-400">Whale Inflow</span>
                        <strong translate="no" className="notranslate text-cyan-300">
                          {activeNewListingMeta.whaleCount} ({activeNewListingMeta.whaleNetBuyUsd >= 0 ? '+' : ''}
                          {formatCompactUsd(activeNewListingMeta.whaleNetBuyUsd)})
                        </strong>
                      </div>
                      <div className="min-w-0">
                        <span className="block text-[10px] text-slate-400">Profit Opp.</span>
                        <strong translate="no" className="notranslate text-emerald-200">
                          +25%–+{activeNewListingMeta.minProfitOpportunityPct.toFixed(0)}%
                        </strong>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 gap-1.5 rounded border border-slate-800/80 bg-[#090D16] p-2 font-mono text-[10px] tabular-nums">
                      <div className="min-w-0">
                        <span className="text-slate-500">TP1 (+25%): </span>
                        <strong translate="no" className="notranslate text-emerald-300">
                          {formatPrice(activeNewListingMeta.target25PriceUsd)}
                        </strong>
                      </div>
                      <div className="min-w-0">
                        <span className="text-slate-500">
                          TP2 (+{activeNewListingMeta.minProfitOpportunityPct.toFixed(0)}%):{' '}
                        </span>
                        <strong translate="no" className="notranslate text-emerald-200">
                          {formatPrice(activeNewListingMeta.target50PriceUsd)}
                        </strong>
                      </div>
                      <div className="min-w-0">
                        <span className="text-slate-500">SL: </span>
                        <strong translate="no" className="notranslate text-red-300">
                          {formatPrice(activeNewListingMeta.stopLossPriceUsd)}
                        </strong>
                      </div>
                    </div>

                    <p translate="no" className="notranslate font-mono text-[10px] text-slate-300 tabular-nums">
                      E = ({(activeNewListingMeta.expectancy.pw * 100).toFixed(0)}% × +
                      {activeNewListingMeta.expectancy.wPct}%) − (
                      {(activeNewListingMeta.expectancy.pl * 100).toFixed(0)}% ×{' '}
                      {activeNewListingMeta.expectancy.lPct}%) −{' '}
                      {activeNewListingMeta.expectancy.cPct}% ={' '}
                      <strong className="text-emerald-300">
                        {activeNewListingMeta.expectancy.expectedPct >= 0 ? '+' : ''}
                        {activeNewListingMeta.expectancy.expectedPct.toFixed(2)}%
                      </strong>{' '}
                      · PF {activeNewListingMeta.expectancy.profitFactor.toFixed(2)}x
                    </p>

                    <p className="text-[11px] text-slate-300 leading-snug">
                      {activeNewListingMeta.callQualified
                        ? activeNewListingMeta.callReasons.join(' · ')
                        : `Reason not Call: ${activeNewListingMeta.filterBlockReasons.join(' · ')}`}
                    </p>
                  </div>
                )}
              </div>

              {/* Decisive Bullish/Bearish & Reversal vs Correction Anti-Bias Verdict */}
              {(() => {
                const trendBias = analyzeMarketTokenTrendBias(activeToken);
                return (
                  <div
                    className={`rounded-lg border px-3 py-2.5 space-y-1.5 ${
                      trendBias.verdict === 'BULLISH'
                        ? 'border-emerald-500/40 bg-emerald-500/10'
                        : 'border-rose-500/40 bg-rose-500/10'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span
                          className={`inline-flex items-center gap-1 font-bold ${
                            trendBias.verdict === 'BULLISH' ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {trendBias.verdict === 'BULLISH' ? (
                            <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                          ) : (
                            <TrendingDown className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span>TREND: {trendBias.verdict}</span>
                        </span>
                        <span className="text-slate-500" aria-hidden="true">·</span>
                        <span
                          className={`font-semibold ${
                            trendBias.phase === 'PULLBACK_CORRECTION'
                              ? 'text-amber-300'
                              : trendBias.phase === 'REVERSAL_CONFIRMED'
                              ? 'text-cyan-300'
                              : 'text-slate-200'
                          }`}
                        >
                          {trendBias.phaseLabel}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] font-semibold text-slate-200 tabular-nums">
                        {trendBias.confidencePct}%
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-200 leading-snug">
                      {trendBias.summary}
                    </p>
                    {trendBias.keyCheckpoints.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[10px] text-slate-400 font-mono">
                        <span>{trendBias.keyCheckpoints.join(' · ')}</span>
                        <button
                          type="button"
                          onClick={() => onOpenChart(activeToken)}
                          className="font-sans font-semibold text-cyan-300 hover:text-cyan-200 transition-colors"
                        >
                          View BOS/CHoCH Evidence on Chart →
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Live Price Trajectory Curve */}
              <div className="rounded-lg border border-slate-800/90 bg-[#090D16] p-3">
                <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Activity className="h-3 w-3 text-emerald-400" />
                    Real-Time Price Action
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenChart(activeToken)}
                    className="inline-flex items-center gap-1 font-medium text-emerald-400 hover:text-emerald-300"
                  >
                    <BarChart2 className="h-3 w-3" />
                    Open Candlestick Chart
                  </button>
                </div>
                <PriceSparkline
                  data={activeToken.priceHistory}
                  positive={activeToken.priceChange1h >= 0}
                  width={320}
                  height={92}
                  detailed
                />
              </div>

              {/* Timeframe Delta Grid */}
              <div className="grid grid-cols-4 gap-2 text-center">
                {[
                  { label: '5m', value: activeToken.priceChange5m },
                  { label: '1h', value: activeToken.priceChange1h },
                  { label: '6h', value: activeToken.priceChange6h },
                  { label: '24h', value: activeToken.priceChange24h },
                ].map((tf) => (
                  <div
                    key={tf.label}
                    className="rounded-lg border border-slate-800/80 bg-[#090D16] py-2 px-1"
                  >
                    <p className="text-[11px] text-slate-500">{tf.label}</p>
                    <p
                      className={`mt-0.5 font-mono text-xs font-semibold tabular-nums ${
                        tf.value >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {formatSignedPct(tf.value)}
                    </p>
                  </div>
                ))}
              </div>

              {/* Order Flow Buy vs Sell Pressure */}
              <div className="space-y-2 border-t border-slate-800/80 pt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">Transaction Order Flow (1h)</span>
                  <span className="font-mono font-medium text-slate-200 tabular-nums">
                    {activeToken.buyRatio1h.toFixed(1)}% Buy
                  </span>
                </div>
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-red-500/30">
                  <div
                    className="bg-emerald-500 transition-all"
                    style={{ width: `${Math.min(100, Math.max(0, activeToken.buyRatio1h))}%` }}
                  />
                </div>
                <div className="flex items-center justify-between font-mono text-[11px] text-slate-400 tabular-nums">
                  <span className="text-emerald-400">
                    {activeToken.txns1hBuys.toLocaleString('en-US')} Buy
                  </span>
                  <span className="text-red-400">
                    {activeToken.txns1hSells.toLocaleString('en-US')} Sell
                  </span>
                </div>
              </div>

              {/* Key Volume & Liquidity Figures */}
              <div className="grid grid-cols-2 gap-3 border-t border-slate-800/80 pt-4 text-xs">
                <div>
                  <p className="text-slate-500">5m Volume</p>
                  <p className="mt-0.5 font-mono font-semibold text-slate-100 tabular-nums">
                    {formatCompactUsd(activeToken.volume5m)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Vol Spike Ratio</p>
                  <p
                    className={`mt-0.5 font-mono font-semibold tabular-nums ${
                      activeToken.volumeSpikeRatio >= spikeMultiplierThreshold
                        ? 'text-amber-400'
                        : 'text-slate-100'
                    }`}
                  >
                    {activeToken.volumeSpikeRatio.toFixed(2)}x
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">24h Volume</p>
                  <p className="mt-0.5 font-mono font-semibold text-slate-100 tabular-nums">
                    {formatCompactUsd(activeToken.volume24h)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Market Cap / FDV</p>
                  <p className="mt-0.5 font-mono font-semibold text-slate-100 tabular-nums">
                    {formatCompactUsd(activeToken.marketCap)}
                  </p>
                </div>
              </div>

              {/* AI 1h Trend: Volume Spike vs Social Sentiment */}
              {activeTokenTrend && (() => {
                const coherentLabel = activeSmartSignal
                  ? activeSmartSignal.rsi14 < 30
                    ? 'Oversold'
                    : activeSmartSignal.rsi14 > 70
                    ? 'Overbought'
                    : activeTokenTrend.label === 'Overbought' || activeTokenTrend.label === 'Oversold'
                    ? activeToken.priceChange1h <= -3
                      ? 'Neutral'
                      : 'Trending'
                    : activeTokenTrend.label
                  : activeTokenTrend.label;
                return (
                  <div className="rounded-lg border border-slate-800/90 bg-[#090D16] p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                        <Sparkles className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                        AI Trend (1h: Vol vs Social)
                      </span>
                      <button
                        type="button"
                        disabled={aiTrendLoading}
                        onClick={() => void refreshAiTrends(true)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-200 disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${aiTrendLoading ? 'animate-spin' : ''}`} />
                        Refresh AI
                      </button>
                    </div>

                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 text-sm font-bold ${
                          coherentLabel === 'Overbought'
                            ? 'text-amber-400'
                            : coherentLabel === 'Neutral'
                            ? 'text-slate-300'
                            : 'text-emerald-400'
                        }`}
                      >
                        {coherentLabel === 'Overbought' ? (
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                        ) : coherentLabel === 'Oversold' ? (
                          <TrendingDown className="h-4 w-4 shrink-0" />
                        ) : (
                          <TrendingUp className="h-4 w-4 shrink-0" />
                        )}
                        {coherentLabel}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        Confidence {activeTokenTrend.confidencePct}% · Buzz {activeTokenTrend.socialBuzzScore1h}/100
                      </span>
                    </div>

                    <p className="text-[11px] leading-relaxed text-slate-300">
                      {activeTokenTrend.volumeVsSocialReason}
                    </p>
                  </div>
                );
              })()}

              {/* Smart Entry Conditions (Oversold <30 / At Support/Demand <=2% + Entry & TP) */}
              {activeSmartSignal && (
                <div className="rounded-lg border border-cyan-500/25 bg-[#090D16] p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-cyan-300">
                      <Target className="h-3.5 w-3.5 shrink-0" />
                      Smart Entry Conditions (Technical + Demand)
                    </span>
                    <span translate="no" className="notranslate font-mono text-[11px] text-slate-300 tabular-nums">
                      RSI {activeSmartSignal.rsi14.toFixed(1)} · Score {activeSmartSignal.smartEntryScore}/100
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
                    <span
                      className={
                        activeSmartSignal.rsi14 < 30
                          ? 'text-emerald-400 font-semibold'
                          : activeSmartSignal.rsi14 > 70
                          ? 'text-amber-300 font-semibold'
                          : 'text-slate-400'
                      }
                    >
                      {activeSmartSignal.rsi14 < 30
                        ? '✓ Oversold (<30)'
                        : activeSmartSignal.rsi14 > 70
                        ? '• Overbought (>70)'
                        : '• Not Oversold'}
                    </span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span
                      className={
                        activeSmartSignal.atSupportDemand || activeSmartSignal.touchedSupport
                          ? 'text-cyan-300 font-semibold'
                          : 'text-slate-400'
                      }
                    >
                      {activeSmartSignal.atSupportDemand || activeSmartSignal.touchedSupport
                        ? '✓ At Support/Demand (<=2%)'
                        : `Support Dist +${activeSmartSignal.distanceToSupportPct.toFixed(1)}%`}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 rounded border border-slate-800/80 bg-[#0F1623] p-2 font-mono text-[11px] tabular-nums">
                    <div className="min-w-0">
                      <span className="text-slate-500">Entry: </span>
                      <strong translate="no" className="notranslate text-sky-300">{formatPrice(activeSmartSignal.recommendedEntryPrice)}</strong>
                    </div>
                    <div className="min-w-0">
                      <span className="text-slate-500">SL: </span>
                      <strong translate="no" className="notranslate text-red-300">{formatPrice(activeSmartSignal.recommendedSlPrice)}</strong>
                    </div>
                    <div className="min-w-0">
                      <span className="text-slate-500">TP1 (+{activeSmartSignal.recommendedTp1Pct.toFixed(0)}%): </span>
                      <strong translate="no" className="notranslate text-emerald-300">{formatPrice(activeSmartSignal.recommendedTp1Price)}</strong>
                    </div>
                    <div className="min-w-0">
                      <span className="text-slate-500">TP2 (+{activeSmartSignal.recommendedTp2Pct.toFixed(0)}%): </span>
                      <strong translate="no" className="notranslate text-emerald-200">{formatPrice(activeSmartSignal.recommendedTp2Price)}</strong>
                    </div>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-300">
                    {activeSmartSignal.entrySyaratAlasan}
                  </p>
                  <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                    Demand Zone: <span translate="no" className="notranslate">{formatPrice(activeSmartSignal.demandZoneLow)} – {formatPrice(activeSmartSignal.demandZoneHigh)}</span>
                  </p>
                  {(() => {
                    const inspEv =
                      activeSmartSignal.expectancy ??
                      evaluateCoinExpectancyProfile({
                        priceUsd: activeToken.priceUsd,
                        liquidityUsd: activeToken.liquidityUsd,
                        marketCap: activeToken.marketCap,
                        buyPressurePct: activeToken.buyRatio1h,
                        rugSafetyScore: activeToken.safetyScore,
                        priceChange1h: activeToken.priceChange1h,
                        priceChange24h: activeToken.priceChange24h,
                        tp1PctOverride: activeSmartSignal.recommendedTp1Pct,
                        tp2PctOverride: activeSmartSignal.recommendedTp2Pct,
                      });
                    return (
                      <div className="rounded border border-cyan-500/25 bg-[#0F1623] px-2.5 py-2 font-mono text-[10px] tabular-nums space-y-0.5">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span translate="no" className="notranslate text-slate-300">
                            E = ({(inspEv.pw * 100).toFixed(0)}% × +{inspEv.wPct}%) − ({(inspEv.pl * 100).toFixed(0)}% × {inspEv.lPct}%) − {inspEv.cPct}%
                          </span>
                          <strong translate="no" className={`notranslate ${inspEv.expectedPct >= 10 ? 'text-emerald-400' : 'text-amber-300'}`}>
                            E = {inspEv.expectedPct >= 0 ? '+' : ''}{inspEv.expectedPct.toFixed(2)}%
                          </strong>
                        </div>
                        <p className="text-cyan-300">
                          {inspEv.tradesForDaily25
                            ? `Daily Target ≥+25%: ~${inspEv.tradesForDaily25} EV+ setups (${inspEv.evGrade})`
                            : inspEv.evGrade}
                        </p>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Top Whales & Real-Time Unrealized PnL % (Avg Buy vs Live Market Price) */}
              <div className="rounded-lg border border-slate-800/90 bg-[#090D16] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                    <TrendingUp className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    Top Whales &amp; Real-Time Unrealized PnL
                  </span>
                  <button
                    type="button"
                    disabled={inspectorWhalesLoading}
                    onClick={() =>
                      void refreshActiveTokenWhales(
                        activeToken.mint,
                        activeToken.pairAddress,
                        activeToken.priceUsd,
                        activeToken.chainId
                      )
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-200 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${inspectorWhalesLoading ? 'animate-spin' : ''}`}
                    />
                    Refresh
                  </button>
                </div>

                {inspectorWhalesLoading && activeTokenWhales.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    Calculating on-chain top whale average buy price...
                  </p>
                ) : activeTokenWhales.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    No measurable whale accumulation history on this pair yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {activeTokenWhales.slice(0, 5).map((whale, idx) => {
                      const pnlPct = computeWhaleUnrealizedPnlPct(
                        whale.avgBuyPriceUsd,
                        activeToken.priceUsd
                      );
                      const isProfit = pnlPct !== null && pnlPct >= 0;

                      return (
                        <div
                          key={`${whale.walletAddress.toLowerCase()}-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-800/80 bg-[#0F1623] px-2.5 py-1.5"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <a
                                href={buildChainExplorerAccountUrl(
                                  whale.walletAddress,
                                  activeToken.chainId,
                                  activeToken.url
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                translate="no"
                                className="notranslate inline-flex items-center gap-1 font-mono text-[11px] font-medium text-slate-200 hover:text-sky-300"
                              >
                                <span>{shortenAddress(whale.walletAddress, 4)}</span>
                                <ExternalLink className="h-2.5 w-2.5 text-slate-500" />
                              </a>
                              {pnlPct !== null ? (
                                <span
                                  className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums border ${
                                    isProfit
                                      ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                                      : 'border-red-500/35 bg-red-500/15 text-red-300'
                                  }`}
                                >
                                  {isProfit ? (
                                    <TrendingUp className="h-2.5 w-2.5 shrink-0" />
                                  ) : (
                                    <TrendingDown className="h-2.5 w-2.5 shrink-0" />
                                  )}
                                  ({formatCompactSignedPct(pnlPct)})
                                </span>
                              ) : (
                                <span className="rounded border border-slate-700 bg-slate-800/70 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                                  No Cost Basis
                                </span>
                              )}
                            </div>
                            <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                              {whale.avgBuyPriceUsd
                                ? `Avg Buy ${formatPrice(whale.avgBuyPriceUsd)} -> Spot ${formatPrice(
                                    activeToken.priceUsd
                                  )}`
                                : 'Top on-chain holder'}
                            </p>
                          </div>

                          <div className="text-right shrink-0 font-mono tabular-nums">
                            <p className="text-[11px] font-semibold text-slate-200">
                              {whale.holdingUsd > 0
                                ? formatCompactUsd(whale.holdingUsd)
                                : whale.totalBoughtUsd > 0
                                ? formatCompactUsd(whale.totalBoughtUsd)
                                : '-'}
                            </p>
                            <p className="text-[10px] text-slate-500">
                              {whale.source === 'onchain_tx'
                                ? 'On-Chain'
                                : whale.source === 'pool_trades'
                                ? 'DEX Flow'
                                : 'Holder'}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Direct Multi-Chain DEX & Pump.fun Trade Redirect (Pre-selected Coin, Strictly Manual Execution) */}
              {(() => {
                const dexLabel = getChainDexLabel(activeToken.chainId, activeToken.mint);
                const chainMeta = getPumpFunChainMeta(activeToken.chainId, activeToken.mint);
                return (
                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        Trade <span translate="no" className="notranslate">{chainMeta.shortLabel}</span> via <span translate="no" className="notranslate">{dexLabel}</span> &amp; <span translate="no" className="notranslate">Pump.fun</span> (<span translate="no" className="notranslate">{activeToken.symbol}</span>)
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">Manual Execution</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={buildChainDexTradeUrl({
                          action: 'buy',
                          mint: activeToken.mint,
                          pairAddress: activeToken.pairAddress,
                          chainId: activeToken.chainId,
                          dexUrl: activeToken.url,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-mobile-direct-app="1"
                        className="inline-flex flex-1 min-w-[90px] items-center justify-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-2 text-center text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 transition-colors leading-tight"
                      >
                        <span>Buy <span translate="no" className="notranslate">{chainMeta.id === 'solana' ? 'Jupiter' : dexLabel.split(' ')[0]}</span></span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                      <a
                        href={buildChainDexTradeUrl({
                          action: 'sell',
                          mint: activeToken.mint,
                          pairAddress: activeToken.pairAddress,
                          chainId: activeToken.chainId,
                          dexUrl: activeToken.url,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-mobile-direct-app="1"
                        className="inline-flex flex-1 min-w-[90px] items-center justify-center gap-1 rounded-lg border border-red-500/40 bg-red-500/15 px-2.5 py-2 text-center text-xs font-semibold text-red-300 hover:bg-red-500/25 transition-colors leading-tight"
                      >
                        <span>Sell <span translate="no" className="notranslate">{chainMeta.id === 'solana' ? 'Jupiter' : dexLabel.split(' ')[0]}</span></span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                      <a
                        href={buildPumpFunTradeUrl(activeToken.mint, activeToken.chainId)}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-mobile-direct-app="1"
                        translate="no"
                        className="notranslate inline-flex flex-1 min-w-[90px] items-center justify-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-2 text-center text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 transition-colors leading-tight"
                      >
                        <span>Pump.fun</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-400">
                      Redirects directly to <span translate="no" className="notranslate font-mono text-slate-200">{activeToken.symbol}</span> (<span translate="no" className="notranslate">{chainMeta.label}</span>) on <span translate="no" className="notranslate">{dexLabel}</span> or <span translate="no" className="notranslate">Pump.fun</span>. Transaction confirmation &amp; signing always happen manually in your wallet.
                    </p>
                  </div>
                );
              })()}

              <CoinAndLayer1NewsPanel
                symbol={activeToken.symbol}
                name={activeToken.name}
                mint={activeToken.mint}
                chainId={activeToken.chainId}
                compact
              />

              <button
                type="button"
                onClick={() => onAnalyzeSentiment(activeToken)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-center text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors leading-tight"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>Analyze AI Market Sentiment</span>
              </button>
            </>
          ) : (
            <div className="py-12 text-center text-xs text-slate-400">
              Select a token from the table to inspect real-time market telemetry.
            </div>
          )}
        </div>
      </div>

      {/* Watchlist Favorites & Portfolio Coins Recent Activity (Even During Drops / Consolidation) */}
      <section className="rounded-xl border border-slate-800 bg-[#0F1623] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 border-b border-slate-800 pb-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="w-full min-w-0 lg:flex-1">
            <h3 className="font-display text-sm font-semibold leading-snug text-slate-100 text-balance">
              Latest Activity · Favorite Watchlist &amp; Portfolio ({coinActivities.length})
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
              Tracks recent movements (rallies, pullbacks/drops, and consolidation) for all your selected coins, not only during volume spikes
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
            <button
              type="button"
              onClick={handleExportWatchlistCsv}
              disabled={watchlistMints.length === 0 && coinActivities.length === 0}
              title="Export Watchlist & Portfolio coins to CSV"
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 disabled:opacity-40 transition-colors leading-tight"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>Export Watchlist CSV</span>
            </button>
            <button
              type="button"
              onClick={onRefreshActivities}
              disabled={activitiesLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition-colors leading-tight"
            >
              <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${activitiesLoading ? 'animate-spin' : ''}`} />
              <span>Refresh Activity</span>
            </button>
          </div>
        </div>

        {coinActivities.length === 0 ? (
          <p className="text-xs text-slate-400">
            Bookmark coins in the table above to add them to your Favorite Watchlist or connect your wallet. Latest coin activity will appear here and trigger dedicated Telegram alerts.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {(showAllActivities ? coinActivities : coinActivities.slice(0, 6)).map((act, idx) => {
                const sourceLabel =
                  act.source === 'both'
                    ? 'WATCHLIST + PORTFOLIO'
                    : act.source === 'portfolio'
                    ? 'PORTFOLIO'
                    : 'WATCHLIST FAVORITE';

                return (
                  <div
                    key={`${act.chainId || 'chain'}-${act.mint.toLowerCase()}-${act.pairAddress || idx}`}
                    className="min-w-0 overflow-hidden rounded-lg border border-slate-800 bg-[#090D16] p-3.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span translate="no" className="notranslate font-semibold text-slate-100">{act.symbol}</span>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span
                            className={`font-mono text-[10px] font-semibold ${
                              act.source === 'portfolio'
                                ? 'text-sky-400'
                                : act.source === 'both'
                                ? 'text-purple-300'
                                : 'text-amber-300'
                            }`}
                          >
                            {sourceLabel}
                          </span>
                        </div>
                        <p className="font-mono text-xs text-slate-200 tabular-nums mt-0.5">
                          {formatPrice(act.priceUsd)}{' '}
                          <span className={act.priceChange5m >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                            ({formatSignedPct(act.priceChange5m)} 5m)
                          </span>
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const existingTok = tokens.find((t) => t.mint === act.mint);
                          if (existingTok) {
                            onOpenChart(existingTok);
                          } else {
                            onOpenChart({
                              mint: act.mint,
                              pairAddress: act.pairAddress,
                              dexId: 'solana',
                              symbol: act.symbol,
                              name: act.name,
                              priceUsd: act.priceUsd,
                              priceChange5m: act.priceChange5m,
                              priceChange1h: act.priceChange1h,
                              priceChange6h: 0,
                              priceChange24h: 0,
                              volume5m: act.volume5m,
                              volume1h: act.volume5m * 6,
                              volume6h: 0,
                              volume24h: 0,
                              liquidityUsd: 0,
                              fdv: 0,
                              marketCap: 0,
                              txns5mBuys: 0,
                              txns5mSells: 0,
                              txns1hBuys: 0,
                              txns1hSells: 0,
                              buyRatio1h: act.buyRatio1h,
                              volumeSpikeRatio: 1,
                              isVolumeSpike: false,
                              url: act.dexUrl,
                              priceHistory: [act.priceUsd],
                            });
                          }
                        }}
                        className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-sky-500/50 hover:text-sky-300 shrink-0"
                      >
                        Chart
                      </button>
                    </div>

                    <p className="font-mono text-[11px] leading-relaxed text-slate-400 tabular-nums">
                      {act.activitySummary}
                    </p>
                  </div>
                );
              })}
            </div>
            {coinActivities.length > 6 && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setShowAllActivities((prev) => !prev)}
                  className="rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800"
                >
                  {showAllActivities
                    ? 'Compact Activity (6)'
                    : `View All Activity (${coinActivities.length})`}
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      <TokenRiskAssessmentModal
        token={riskModalToken}
        initialRiskHint={riskModalToken ? antiRugRiskByMint?.[riskModalToken.mint] : undefined}
        initialWhales={riskModalToken ? topWhalesByMint[riskModalToken.mint] : undefined}
        isWatched={riskModalToken ? watchlistMintSet.has(riskModalToken.mint) : false}
        onClose={() => setRiskModalToken(null)}
        onOpenChart={onOpenChart}
        onAnalyzeSentiment={onAnalyzeSentiment}
        onToggleWatchlist={onToggleWatchlist}
      />
    </div>
  );
});
