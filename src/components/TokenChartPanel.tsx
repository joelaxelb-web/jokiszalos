import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  Gauge,
  Newspaper,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import {
  useAdaptiveVisibilityPolling,
  useSmoothPriceHistory,
} from '../hooks/useAdaptiveVisibilityPolling';
import type {
  CustomPriceAlertTarget,
  DirectRouteVerificationResponse,
  FollowWhaleChartAnalysis,
  MiniSentimentGaugeResult,
  OhlcvCandle,
  OhlcvTimeframe,
  PoolRecentTrade,
  SmartTechnicalEntrySignal,
  TokenPnlHistoryResponse,
  WalletTokenHolding,
  WalletTxHistoryItem,
  WhaleDeepPositionItem,
  WhaleDeepPositionsResponse,
  WhaleTradeSummary,
} from '../types/solana';
import {
  STORAGE_FOLLOWED_WHALES_KEY,
  STORAGE_PRICE_ALERTS_KEY,
  buildChainDexTradeUrl,
  buildChainExplorerAccountUrl,
  buildChainExplorerTxUrl,
  buildPumpFunTradeUrl,
  formatCompactUsd,
  formatPrice,
  getChainDexLabel,
  getChainExplorerLabel,
  getPumpFunChainMeta,
  getSessionAuthHeaders,
  shortenAddress,
} from '../utils/solanaWallet';
import { shouldUseRealtimeSseStream } from '../utils/staticApiFallback';
import type { PivotPointLevels } from '../utils/pivotPoints';
import {
  LightweightTokenChart,
  type ChartFibonacciOverlayLevels,
  type SmartEntryChartLevels,
} from './LightweightTokenChart';
import { OrderbookDepthChart } from './OrderbookDepthChart';
import { PivotPointCalculator } from './PivotPointCalculator';
import { PriceSparkline } from './PriceSparkline';
import { SmartEntryAssistantCard } from './SmartEntryAssistantCard';
import { TradingViewWidgetEmbed } from './TradingViewWidgetEmbed';
import { CoinAndLayer1NewsPanel } from './CoinAndLayer1NewsPanel';

export { STORAGE_PRICE_ALERTS_KEY, STORAGE_FOLLOWED_WHALES_KEY };

interface TokenChartPanelProps {
  mint?: string;
  pairAddress: string;
  chainId?: string;
  symbol: string;
  name?: string;
  currentPrice: number;
  dexUrl?: string;
  target50Price?: number;
  target2xPrice?: number;
  customAbovePrice?: number | null;
  customBelowPrice?: number | null;
  pivotLevels?: PivotPointLevels | null;
  smartLevels?: SmartEntryChartLevels | null;
  fibonacciLevels?: ChartFibonacciOverlayLevels | null;
  defaultShowFibonacci?: boolean;
  height?: number;
  onCandlesLoaded?: (candles: OhlcvCandle[], timeframe: OhlcvTimeframe) => void;
}

export const TokenChartPanel: React.FC<TokenChartPanelProps> = ({
  mint,
  pairAddress,
  chainId,
  symbol,
  name,
  currentPrice,
  dexUrl,
  target50Price,
  target2xPrice,
  customAbovePrice,
  customBelowPrice,
  pivotLevels,
  smartLevels,
  fibonacciLevels,
  defaultShowFibonacci = true,
  height = 280,
  onCandlesLoaded,
}) => {
  const chainMeta = getPumpFunChainMeta(chainId, mint);
  const dexLabel = getChainDexLabel(chainId, mint);
  return (
    <div className="space-y-3 min-w-0">
      {mint && (
        <div className="flex flex-col gap-2.5 rounded-lg border border-slate-800 bg-[#0F1623] px-3.5 py-2.5 min-w-0">
          <div className="flex items-start gap-2 text-[11px] leading-snug text-slate-300 min-w-0 w-full">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold shrink-0 whitespace-nowrap ${chainMeta.badgeClass}`}
            >
              {chainMeta.shortLabel}
            </span>
            <span className="min-w-0 flex-1 text-balance">
              TradingView Chart for <strong className="text-slate-100">{symbol}</strong> · Buy/sell execution remains manual for wallet safety
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full min-w-0">
            <a
              href={buildChainDexTradeUrl({ action: 'buy', mint, pairAddress, chainId, dexUrl })}
              target="_blank"
              rel="noreferrer"
              data-mobile-direct-app="1"
              className="inline-flex items-center justify-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25 transition-colors max-w-full min-w-0 whitespace-normal sm:whitespace-nowrap text-center leading-snug"
            >
              <span className="min-w-0 break-words">Buy {symbol} on {dexLabel}</span>
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
            <a
              href={buildChainDexTradeUrl({ action: 'sell', mint, pairAddress, chainId, dexUrl })}
              target="_blank"
              rel="noreferrer"
              data-mobile-direct-app="1"
              className="inline-flex items-center justify-center gap-1 rounded-md border border-red-500/40 bg-red-500/15 px-2.5 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-500/25 transition-colors max-w-full min-w-0 whitespace-normal sm:whitespace-nowrap text-center leading-snug"
            >
              <span className="min-w-0 break-words">Sell {symbol} on {dexLabel}</span>
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
            <a
              href={buildPumpFunTradeUrl(mint, chainId)}
              target="_blank"
              rel="noopener noreferrer"
              data-mobile-direct-app="1"
              className="inline-flex items-center justify-center gap-1 rounded-md border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25 transition-colors max-w-full min-w-0 whitespace-normal sm:whitespace-nowrap text-center leading-snug"
            >
              <span className="min-w-0 break-words">Trade {symbol} on Pump.fun</span>
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
            {dexUrl && (
              <a
                href={dexUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#090D16] px-2 py-1 text-[11px] text-slate-300 hover:text-white whitespace-nowrap shrink-0"
              >
                <span>DEX</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            )}
          </div>
        </div>
      )}

      <LightweightTokenChart
        pairAddress={pairAddress}
        chainId={chainMeta.id}
        symbol={symbol}
        name={name}
        currentPrice={currentPrice}
        target50Price={target50Price}
        target2xPrice={target2xPrice}
        customAbovePrice={customAbovePrice}
        customBelowPrice={customBelowPrice}
        pivotLevels={pivotLevels}
        smartLevels={smartLevels}
        fibonacciLevels={fibonacciLevels}
        defaultShowFibonacci={defaultShowFibonacci}
        height={height}
        defaultTimeframe="1h"
        defaultShowRsi={true}
        defaultShowMacd={false}
        onCandlesLoaded={onCandlesLoaded}
      />
    </div>
  );
};

interface HeaderSmoothPriceHistoryProps {
  history: number[];
  targetPrice: number;
  active: boolean;
  isTabVisible: boolean;
  fallbackChangePct: number;
  isOverbought: boolean;
  isOversold: boolean;
}

const HeaderSmoothPriceHistory: React.FC<HeaderSmoothPriceHistoryProps> = React.memo(
  ({
    history,
    targetPrice,
    active,
    isTabVisible,
    fallbackChangePct,
    isOverbought,
    isOversold,
  }) => {
    const { series, deltaPct } = useSmoothPriceHistory({
      history,
      targetPrice,
      active,
      isTabVisible,
      fallbackChangePct,
    });
    const isRising = deltaPct >= 0;

    return (
      <div
        className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-[#090D16] px-2.5 py-1"
        title="60fps price trajectory sparkline relative to RSI entry signal"
      >
        {series.length >= 2 && (
          <PriceSparkline
            data={series}
            positive={isRising}
            width={62}
            height={18}
            animateRaf={true}
            isTabVisible={isTabVisible}
          />
        )}
        <span
          className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums ${
            isOverbought
              ? 'text-amber-300'
              : isOversold
              ? 'text-emerald-300'
              : isRising
              ? 'text-emerald-400'
              : 'text-red-400'
          }`}
        >
          {isRising ? (
            <TrendingUp className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <TrendingDown className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>
            {deltaPct >= 0 ? '+' : ''}
            {deltaPct.toFixed(1)}%
          </span>
        </span>
      </div>
    );
  }
);
HeaderSmoothPriceHistory.displayName = 'HeaderSmoothPriceHistory';

interface TokenChartModalProps {
  open: boolean;
  onClose: () => void;
  mint: string;
  pairAddress: string;
  chainId?: string;
  symbol: string;
  name?: string;
  currentPrice: number;
  priceHistory?: number[];
  priceChange1h?: number;
  dexUrl?: string;
  target50Price?: number;
  target2xPrice?: number;
  smartEntrySignal?: SmartTechnicalEntrySignal | null;
  activeWalletAddress?: string | null;
  walletTransactions?: WalletTxHistoryItem[];
  walletHoldings?: WalletTokenHolding[];
  walletSolPriceUsd?: number;
  onConnectWallet?: () => void;
  followedWhaleAddresses?: string[];
  onToggleFollowWhale?: (walletAddress: string) => void | Promise<void>;
  savedAlertsMap?: Record<string, CustomPriceAlertTarget>;
  onPriceAlertChange?: (alertsMap: Record<string, CustomPriceAlertTarget>) => void;
  fibonacciLevels?: ChartFibonacciOverlayLevels | null;
  defaultShowFibonacci?: boolean;
}

type ModalSubTab = 'trades' | 'follow_whale' | 'news' | 'pnl';

function formatSignedUsdValue(val: number): string {
  const abs = Math.abs(val);
  const formatted =
    abs >= 1000
      ? `$${abs.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
      : abs >= 1
      ? `$${abs.toFixed(2)}`
      : `$${abs.toFixed(4)}`;
  return `${val >= 0 ? '+' : '-'}${formatted}`;
}

function formatTokenQty(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 1000) return abs.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (abs >= 1) return abs.toFixed(3);
  return abs.toFixed(6);
}

function readStoredAlerts(): Record<string, CustomPriceAlertTarget> {
  try {
    const raw = localStorage.getItem(STORAGE_PRICE_ALERTS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, CustomPriceAlertTarget>) : {};
  } catch {
    return {};
  }
}

function readFollowedWhales(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_FOLLOWED_WHALES_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export const TokenChartModal: React.FC<TokenChartModalProps> = ({
  open,
  onClose,
  mint,
  pairAddress,
  chainId,
  symbol,
  name,
  currentPrice,
  priceHistory = [],
  priceChange1h = 0,
  dexUrl,
  target50Price,
  target2xPrice,
  smartEntrySignal,
  activeWalletAddress,
  walletTransactions = [],
  walletHoldings = [],
  walletSolPriceUsd = 0,
  onConnectWallet,
  followedWhaleAddresses,
  onToggleFollowWhale,
  savedAlertsMap,
  onPriceAlertChange,
  fibonacciLevels,
  defaultShowFibonacci = true,
}) => {
  const chainMeta = useMemo(() => getPumpFunChainMeta(chainId, mint), [chainId, mint]);
  const dexLabel = useMemo(() => getChainDexLabel(chainId, mint), [chainId, mint]);
  const explorerLabel = useMemo(() => getChainExplorerLabel(chainId, mint), [chainId, mint]);
  const isSolanaChain = chainMeta.id === 'solana';

  const [subTab, setSubTab] = useState<ModalSubTab>('trades');
  const [chartEngine, setChartEngine] = useState<'tv_dex' | 'tv_widget'>('tv_dex');
  const [candles, setCandles] = useState<OhlcvCandle[]>([]);
  const [timeframe, setTimeframe] = useState<OhlcvTimeframe>('15m');
  const [pivotLevels, setPivotLevels] = useState<PivotPointLevels | null>(null);
  const [showPivotOnChart, setShowPivotOnChart] = useState(true);
  const [smartLevels, setSmartLevels] = useState<SmartEntryChartLevels | null>(null);
  const [showSmartOnChart, setShowSmartOnChart] = useState(true);
  const [quickBuySol, setQuickBuySol] = useState<number>(0.01);
  const [copiedMint, setCopiedMint] = useState(false);

  // Dynamic Verified Direct Purchase Liquidity Route State
  const [directRoute, setDirectRoute] = useState<DirectRouteVerificationResponse | null>(null);
  const [directRouteLoading, setDirectRouteLoading] = useState(false);
  const [directRouteError, setDirectRouteError] = useState<string | null>(null);
  const directRouteSeqRef = useRef(0);

  // Real-Time Auto-Streaming Trades + SSE Stream + Suspected Whale Detection State
  const [recentTrades, setRecentTrades] = useState<PoolRecentTrade[]>([]);
  const [tradesLoading, setTradesLoading] = useState(false);
  const [tradesError, setTradesError] = useState<string | null>(null);
  const [tradesUpdatedAt, setTradesUpdatedAt] = useState<string | null>(null);
  const [whaleThresholdUsd, setWhaleThresholdUsd] = useState<number>(1200);
  const [whaleOnlyFilter, setWhaleOnlyFilter] = useState(false);
  const [newTradeIds, setNewTradeIds] = useState<Record<string, number>>({});
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const [liveStreamPrice, setLiveStreamPrice] = useState<number | null>(null);
  const [streamConnected, setStreamConnected] = useState(false);
  const [streamCandles, setStreamCandles] = useState<{
    timeframe: OhlcvTimeframe;
    candles: OhlcvCandle[];
  } | null>(null);
  const seenTradeIdsRef = useRef<Set<string>>(new Set());

  // Whale Flow State for Follow Whale (Synced per authenticated wallet when prop provided)
  const [whales, setWhales] = useState<WhaleTradeSummary[]>([]);
  const [whalesLoading, setWhalesLoading] = useState(false);
  const [whalesError, setWhalesError] = useState<string | null>(null);
  const [whaleSideFilter, setWhaleSideFilter] = useState<'all' | 'sell' | 'repeat' | 'buy' | 'routine'>('all');
  const [deepPositionsData, setDeepPositionsData] = useState<WhaleDeepPositionsResponse | null>(null);
  const [deepPositionsLoading, setDeepPositionsLoading] = useState(false);
  const [deepPositionsError, setDeepPositionsError] = useState<string | null>(null);
  const deepSeqRef = useRef(0);
  const lastDeepSigRef = useRef('');
  const [localFollowedWhales, setLocalFollowedWhales] = useState<string[]>(readFollowedWhales);
  const [followBusyMap, setFollowBusyMap] = useState<Record<string, boolean>>({});
  const effectiveFollowedWhales = followedWhaleAddresses ?? localFollowedWhales;

  // Follow Whale AI Price Opportunity Analysis
  const [followAnalysis, setFollowAnalysis] = useState<FollowWhaleChartAnalysis | null>(null);
  const [analyzingFollow, setAnalyzingFollow] = useState(false);
  const [followError, setFollowError] = useState<string | null>(null);

  // Custom Price Alert Targets (Wallet-Scoped + Local Cache)
  const [aboveInput, setAboveInput] = useState<string>('');
  const [belowInput, setBelowInput] = useState<string>('');
  const [savedAlert, setSavedAlert] = useState<CustomPriceAlertTarget | null>(null);
  const [alertFeedback, setAlertFeedback] = useState<string | null>(null);

  // Mini-Sentiment Gauge State (AI short-term trade confidence)
  const [miniSentiment, setMiniSentiment] = useState<MiniSentimentGaugeResult | null>(null);
  const [miniSentimentLoading, setMiniSentimentLoading] = useState(false);
  const [miniSentimentError, setMiniSentimentError] = useState<string | null>(null);

  // Token-Specific Wallet PnL History State
  const [tokenPnl, setTokenPnl] = useState<TokenPnlHistoryResponse | null>(null);
  const [tokenPnlLoading, setTokenPnlLoading] = useState(false);
  const [tokenPnlError, setTokenPnlError] = useState<string | null>(null);
  const walletHoldingForMint = useMemo(
    () => walletHoldings.find((h) => h.mint === mint) ?? null,
    [walletHoldings, mint]
  );

  const [syncedFibLevels, setSyncedFibLevels] = useState<ChartFibonacciOverlayLevels | null>(
    fibonacciLevels ?? null
  );
  const [showRsiOverlay, setShowRsiOverlay] = useState(false);
  const [showTrendlines, setShowTrendlines] = useState(true);
  const [showTrendStructure, setShowTrendStructure] = useState(true);

  const activeTokenKeyRef = useRef(`${mint}::${pairAddress}::${symbol}`);
  activeTokenKeyRef.current = `${mint}::${pairAddress}::${symbol}`;

  const tradesSectionRef = useRef<HTMLDivElement | null>(null);
  const resumeSyncCallbackRef = useRef<() => void>(() => {});

  const useSseStream = shouldUseRealtimeSseStream();

  // Dynamic browser-tab visibility adaptive polling hook (lighter cadence in static GitHub Pages mode to avoid GeckoTerminal 429)
  const visibilityPolling = useAdaptiveVisibilityPolling({
    enabled: open && Boolean(pairAddress),
    activeIntervalMs: useSseStream ? 900 : 12_000,
    unfocusedIntervalMs: useSseStream ? 1600 : 24_000,
    hiddenIntervalMs: useSseStream ? 10_000 : 60_000,
    onResumeVisible: () => {
      resumeSyncCallbackRef.current();
    },
  });

  const mappedAlert = mint ? savedAlertsMap?.[mint] ?? null : null;

  useEffect(() => {
    setSyncedFibLevels(fibonacciLevels ?? null);
  }, [fibonacciLevels, mint, pairAddress]);

  useEffect(() => {
    if (!open || !mint) return;
    setCandles([]);
    setRecentTrades([]);
    setWhales([]);
    setDeepPositionsData(null);
    setDeepPositionsError(null);
    lastDeepSigRef.current = '';
    setTradesUpdatedAt(null);
    setTradesError(null);
    setWhalesError(null);
    setAlertFeedback(null);
    setFollowAnalysis(null);
    setFollowError(null);
    setMiniSentiment(null);
    setMiniSentimentError(null);
    setSmartLevels(null);
    setPivotLevels(null);
    setDirectRoute(null);
    setDirectRouteError(null);
    setLiveStreamPrice(null);
    setStreamCandles(null);
    setTokenPnl(null);
    setTokenPnlError(null);
    setCopiedMint(false);
    setSyncedFibLevels(fibonacciLevels ?? null);
    seenTradeIdsRef.current = new Set();
    setNewTradeIds({});
    setNowTickMs(Date.now());
  }, [open, mint, pairAddress, symbol, activeWalletAddress, fibonacciLevels]);

  useEffect(() => {
    if (!open || !mint) return;
    const all = savedAlertsMap ?? readStoredAlerts();
    const existing = all[mint] ?? null;
    setSavedAlert(existing);
    setAboveInput(existing?.abovePrice ? String(existing.abovePrice) : '');
    setBelowInput(existing?.belowPrice ? String(existing.belowPrice) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    open,
    mint,
    mappedAlert?.abovePrice,
    mappedAlert?.belowPrice,
    mappedAlert?.updatedAt,
    mappedAlert?.isRetestSupport,
  ]);

  useEffect(() => {
    if (!open || !visibilityPolling.clockTickMs) return;
    const timer = window.setInterval(
      () => setNowTickMs(Date.now()),
      visibilityPolling.clockTickMs
    );
    return () => window.clearInterval(timer);
  }, [open, visibilityPolling.clockTickMs]);

  const tradesSeqRef = useRef(0);
  const whalesSeqRef = useRef(0);
  const sentimentSeqRef = useRef(0);

  const applyIncomingTradesBatch = useCallback(
    (
      incoming: PoolRecentTrade[],
      nextWhaleThreshold?: number,
      nextUpdatedAt?: string,
      nextSpotPrice?: number
    ) => {
      const nowMs = Date.now();
      if (seenTradeIdsRef.current.size > 0) {
        const arrived: Record<string, number> = {};
        for (const tr of incoming) {
          const key = tr.txHash || tr.id;
          if (key && !seenTradeIdsRef.current.has(key)) {
            arrived[key] = nowMs;
          }
        }
        if (Object.keys(arrived).length > 0) {
          setNewTradeIds((prev) => {
            const cleaned: Record<string, number> = {};
            for (const [k, ts] of Object.entries(prev)) {
              if (nowMs - ts < 3000) cleaned[k] = ts;
            }
            return { ...cleaned, ...arrived };
          });
        }
      }
      for (const tr of incoming) {
        const key = tr.txHash || tr.id;
        if (key) seenTradeIdsRef.current.add(key);
      }
      setRecentTrades(incoming);
      if (typeof nextWhaleThreshold === 'number' && nextWhaleThreshold > 0) {
        setWhaleThresholdUsd(nextWhaleThreshold);
      }
      if (typeof nextSpotPrice === 'number' && nextSpotPrice > 0) {
        setLiveStreamPrice(nextSpotPrice);
      } else if (incoming[0]?.priceUsd && incoming[0].priceUsd > 0) {
        setLiveStreamPrice(incoming[0].priceUsd);
      }
      setTradesUpdatedAt(nextUpdatedAt ?? new Date(nowMs).toISOString());
      setTradesError(null);
      setTradesLoading(false);
    },
    []
  );

  const fetchRecentTrades = useCallback(
    async (showSpin = true) => {
      if (!pairAddress) return;
      const seq = ++tradesSeqRef.current;
      const reqKey = `${mint}::${pairAddress}::${symbol}`;
      if (showSpin) {
        setTradesLoading(true);
        setTradesError(null);
      }
      try {
        const res = await fetch(
          `/api/solana/trades/${encodeURIComponent(pairAddress)}?chain=${encodeURIComponent(
            chainMeta.id
          )}`
        );
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Failed to load real-time pool trades.');
        }
        const data = (await res.json()) as {
          trades: PoolRecentTrade[];
          whaleThresholdUsd?: number;
          spotPriceUsd?: number;
          updatedAt?: string;
        };
        if (seq !== tradesSeqRef.current || activeTokenKeyRef.current !== reqKey) return;
        applyIncomingTradesBatch(
          data.trades ?? [],
          data.whaleThresholdUsd,
          data.updatedAt,
          data.spotPriceUsd
        );
      } catch (err) {
        if (showSpin && seq === tradesSeqRef.current && activeTokenKeyRef.current === reqKey) {
          setTradesError(err instanceof Error ? err.message : 'Failed to load transaction history.');
        }
      } finally {
        if (showSpin && seq === tradesSeqRef.current && activeTokenKeyRef.current === reqKey) {
          setTradesLoading(false);
        }
      }
    },
    [pairAddress, chainMeta.id, mint, symbol, applyIncomingTradesBatch]
  );

  const fetchPoolWhales = useCallback(
    async (showSpin = true) => {
      if (!pairAddress) return;
      const seq = ++whalesSeqRef.current;
      const reqKey = `${mint}::${pairAddress}::${symbol}`;
      if (showSpin) {
        setWhalesLoading(true);
        setWhalesError(null);
      }
      try {
        const res = await fetch(
          `/api/solana/whales/pool/${encodeURIComponent(pairAddress)}?chain=${encodeURIComponent(
            chainMeta.id
          )}`
        );
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Failed to load whale wallet flows.');
        }
        const data = (await res.json()) as {
          whales: WhaleTradeSummary[];
          whaleThresholdUsd?: number;
        };
        if (seq !== whalesSeqRef.current || activeTokenKeyRef.current !== reqKey) return;
        setWhales(data.whales ?? []);
        if (typeof data.whaleThresholdUsd === 'number' && data.whaleThresholdUsd > 0) {
          setWhaleThresholdUsd(data.whaleThresholdUsd);
        }
        setWhalesError(null);
      } catch (err) {
        if (showSpin && seq === whalesSeqRef.current && activeTokenKeyRef.current === reqKey) {
          setWhalesError(err instanceof Error ? err.message : 'Failed to load pool whale data.');
        }
      } finally {
        if (showSpin && seq === whalesSeqRef.current && activeTokenKeyRef.current === reqKey) {
          setWhalesLoading(false);
        }
      }
    },
    [pairAddress, chainMeta.id, mint, symbol]
  );

  const effectiveCurrentPrice =
    liveStreamPrice !== null && liveStreamPrice > 0 ? liveStreamPrice : currentPrice;

  const latestPriceRef = useRef(effectiveCurrentPrice);
  latestPriceRef.current = effectiveCurrentPrice;

  const fetchTokenPnlHistory = useCallback(
    async (forceRefresh = false) => {
      if (!open || !mint || !activeWalletAddress) {
        setTokenPnl(null);
        setTokenPnlError(null);
        return;
      }
      setTokenPnlLoading(true);
      setTokenPnlError(null);
      try {
        const params = new URLSearchParams();
        const px = latestPriceRef.current;
        if (px > 0) params.set('priceUsd', String(px));
        if (walletHoldingForMint) {
          params.set('holdingAmount', String(walletHoldingForMint.amount));
        }
        if (forceRefresh) params.set('refresh', '1');
        const res = await fetch(
          `/api/solana/wallet/${encodeURIComponent(activeWalletAddress)}/token-pnl/${encodeURIComponent(
            mint
          )}?${params.toString()}`
        );
        const data = (await res.json().catch(() => ({}))) as TokenPnlHistoryResponse & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || `Failed to load ${symbol} PnL history from wallet.`);
        }
        setTokenPnl(data);
      } catch (err) {
        setTokenPnlError(
          err instanceof Error ? err.message : `Failed to scan ${symbol} wallet PnL history.`
        );
      } finally {
        setTokenPnlLoading(false);
      }
    },
    [activeWalletAddress, mint, open, symbol, walletHoldingForMint]
  );

  useEffect(() => {
    if (!open || !activeWalletAddress || !mint) return;
    if (subTab === 'pnl' || !tokenPnl) {
      void fetchTokenPnlHistory(false);
    }
  }, [open, activeWalletAddress, mint, subTab, fetchTokenPnlHistory]);

  const fetchMiniSentimentGauge = useCallback(
    async (candlesSnapshot?: OhlcvCandle[], tradesSnapshot?: PoolRecentTrade[]) => {
      if (!mint || !pairAddress || !symbol) return;
      const seq = ++sentimentSeqRef.current;
      const reqKey = `${mint}::${pairAddress}::${symbol}`;
      setMiniSentimentLoading(true);
      setMiniSentimentError(null);
      try {
        const res = await fetch('/api/chart/mini-sentiment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mint,
            pairAddress,
            symbol,
            name,
            currentPrice: latestPriceRef.current,
            candles: (candlesSnapshot ?? candles).slice(-12),
            recentTrades: tradesSnapshot ?? recentTrades,
          }),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Failed to load AI mini-sentiment.');
        }
        const data = (await res.json()) as MiniSentimentGaugeResult;
        if (seq !== sentimentSeqRef.current || activeTokenKeyRef.current !== reqKey) return;
        setMiniSentiment(data);
      } catch (err) {
        if (seq === sentimentSeqRef.current && activeTokenKeyRef.current === reqKey) {
          setMiniSentimentError(
            err instanceof Error ? err.message : 'Failed to load pair mini-sentiment.'
          );
        }
      } finally {
        if (seq === sentimentSeqRef.current && activeTokenKeyRef.current === reqKey) {
          setMiniSentimentLoading(false);
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mint, pairAddress, symbol, name]
  );

  const verifyDirectRoute = useCallback(async () => {
    if (!mint) return;
    const seq = ++directRouteSeqRef.current;
    setDirectRouteLoading(true);
    setDirectRouteError(null);
    try {
      const qs = new URLSearchParams({
        mint,
        pairAddress: pairAddress || '',
        amountSol: String(quickBuySol),
        chain: chainMeta.id,
      });
      const res = await fetch(`/api/solana/direct-route?${qs.toString()}`);
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to verify optimal liquidity route.');
      }
      const data = (await res.json()) as DirectRouteVerificationResponse;
      if (seq === directRouteSeqRef.current) {
        setDirectRoute(data);
        setDirectRouteError(null);
      }
    } catch (err) {
      if (seq === directRouteSeqRef.current) {
        setDirectRouteError(
          err instanceof Error ? err.message : 'Failed to verify DEX pool.'
        );
      }
    } finally {
      if (seq === directRouteSeqRef.current) {
        setDirectRouteLoading(false);
      }
    }
  }, [mint, pairAddress, quickBuySol, chainMeta.id]);

  useEffect(() => {
    if (!open || !mint) return;
    void verifyDirectRoute();
  }, [open, mint, verifyDirectRoute]);

  // Keep tab-return resync callback up to date with latest pair fetchers
  resumeSyncCallbackRef.current = () => {
    void fetchRecentTrades(false);
    void fetchPoolWhales(false);
  };

  // Unified real-time SSE stream per pair & timeframe with dynamic visibility-adaptive fallback polling
  const fallbackPollMsRef = useRef<number>(visibilityPolling.pollingIntervalMs ?? (useSseStream ? 900 : 12_000));
  fallbackPollMsRef.current = visibilityPolling.pollingIntervalMs ?? (useSseStream ? 900 : 12_000);

  useEffect(() => {
    if (!open || !pairAddress) {
      setStreamConnected(false);
      return;
    }

    let fallbackTimer: number | null = null;
    const startFallbackPoll = () => {
      if (fallbackTimer !== null) {
        window.clearInterval(fallbackTimer);
      }
      fallbackTimer = window.setInterval(() => {
        void fetchRecentTrades(false);
      }, fallbackPollMsRef.current);
    };
    const stopFallbackPoll = () => {
      if (fallbackTimer !== null) {
        window.clearInterval(fallbackTimer);
        fallbackTimer = null;
      }
    };

    if (!shouldUseRealtimeSseStream()) {
      setStreamConnected(false);
      startFallbackPoll();
      return () => {
        stopFallbackPoll();
      };
    }

    const es = new EventSource(
      `/api/solana/stream/${encodeURIComponent(pairAddress)}?tf=${encodeURIComponent(
        timeframe
      )}&chain=${encodeURIComponent(chainMeta.id)}`
    );

    es.onopen = () => {
      setStreamConnected(true);
      stopFallbackPoll();
    };

    es.addEventListener('tick', (ev) => {
      try {
        const payload = JSON.parse((ev as MessageEvent<string>).data) as {
          priceUsd?: number;
          whaleThresholdUsd?: number;
          trades?: PoolRecentTrade[];
          updatedAt?: string;
        };
        setStreamConnected(true);
        stopFallbackPoll();
        applyIncomingTradesBatch(
          payload.trades ?? [],
          payload.whaleThresholdUsd,
          payload.updatedAt,
          payload.priceUsd
        );
      } catch {
        // Ignore malformed frame
      }
    });

    es.addEventListener('candle', (ev) => {
      try {
        const payload = JSON.parse((ev as MessageEvent<string>).data) as {
          timeframe?: OhlcvTimeframe;
          candles?: OhlcvCandle[];
        };
        if (payload.candles && payload.candles.length > 0) {
          setStreamCandles({
            timeframe: payload.timeframe ?? timeframe,
            candles: payload.candles,
          });
        }
      } catch {
        // Ignore malformed frame
      }
    });

    es.onerror = () => {
      setStreamConnected(false);
      startFallbackPoll();
    };

    return () => {
      es.close();
      setStreamConnected(false);
      stopFallbackPoll();
    };
  }, [open, pairAddress, timeframe, chainMeta.id, applyIncomingTradesBatch, fetchRecentTrades, visibilityPolling.pollingIntervalMs]);

  useEffect(() => {
    if (!open || !pairAddress) return;
    void fetchRecentTrades(true);
    void fetchPoolWhales(true);
    void fetchMiniSentimentGauge([], []);
  }, [open, pairAddress, fetchRecentTrades, fetchPoolWhales, fetchMiniSentimentGauge]);

  // Dynamic browser-tab visibility whale flow polling
  useEffect(() => {
    if (!open || !pairAddress || !visibilityPolling.whaleIntervalMs) return;
    const whaleInterval = window.setInterval(() => {
      void fetchPoolWhales(false);
    }, visibilityPolling.whaleIntervalMs);
    return () => window.clearInterval(whaleInterval);
  }, [open, pairAddress, visibilityPolling.whaleIntervalMs, fetchPoolWhales]);

  const handleCandlesLoaded = useCallback(
    (loaded: OhlcvCandle[], tf: OhlcvTimeframe) => {
      setCandles(loaded);
      setTimeframe((prev) => (prev === tf ? prev : tf));
    },
    []
  );

  const handleSaveCustomAlert = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAbove = aboveInput.trim() ? Number(aboveInput.trim()) : null;
    const parsedBelow = belowInput.trim() ? Number(belowInput.trim()) : null;

    if (
      (parsedAbove !== null && (!Number.isFinite(parsedAbove) || parsedAbove <= 0)) ||
      (parsedBelow !== null && (!Number.isFinite(parsedBelow) || parsedBelow <= 0))
    ) {
      setAlertFeedback('Enter a valid USD price (> 0).');
      return;
    }

    if (parsedAbove === null && parsedBelow === null) {
      setAlertFeedback('Enter at least one upper or lower price target.');
      return;
    }

    const nextEntry: CustomPriceAlertTarget = {
      mint,
      pairAddress,
      symbol,
      abovePrice: parsedAbove,
      belowPrice: parsedBelow,
      updatedAt: new Date().toISOString(),
    };

    const all = { ...(savedAlertsMap ?? readStoredAlerts()) };
    all[mint] = nextEntry;
    try {
      localStorage.setItem(STORAGE_PRICE_ALERTS_KEY, JSON.stringify(all));
    } catch {
      // Ignore storage quota issues
    }
    setSavedAlert(nextEntry);
    onPriceAlertChange?.(all);
    setAlertFeedback(
      activeWalletAddress
        ? `Target alert saved to wallet profile (${shortenAddress(activeWalletAddress, 4)}).`
        : 'Target alert saved.'
    );
  };

  const handleClearCustomAlert = () => {
    const all = { ...(savedAlertsMap ?? readStoredAlerts()) };
    delete all[mint];
    try {
      localStorage.setItem(STORAGE_PRICE_ALERTS_KEY, JSON.stringify(all));
    } catch {
      // Ignore
    }
    setSavedAlert(null);
    setAboveInput('');
    setBelowInput('');
    onPriceAlertChange?.(all);
    setAlertFeedback('Target alert removed.');
  };

  const handleSaveRetestAlert = async (
    supportPrice: number
  ): Promise<{ telegramSynced: boolean; telegramActive: boolean }> => {
    const all = { ...(savedAlertsMap ?? readStoredAlerts()) };
    const existing = all[mint];
    const nextEntry: CustomPriceAlertTarget = {
      mint,
      pairAddress,
      symbol,
      abovePrice: existing?.abovePrice ?? null,
      belowPrice: supportPrice,
      isRetestSupport: true,
      retestSupportPrice: supportPrice,
      retestBaselinePrice: supportPrice,
      updatedAt: new Date().toISOString(),
    };

    all[mint] = nextEntry;
    try {
      localStorage.setItem(STORAGE_PRICE_ALERTS_KEY, JSON.stringify(all));
    } catch {
      // Ignore storage quota issues
    }
    setSavedAlert(nextEntry);
    setBelowInput(Number(supportPrice.toPrecision(7)).toString());
    onPriceAlertChange?.(all);
    setAlertFeedback(
      `Re-test Support Alert active at ${formatPrice(supportPrice)} (saved & synced to Telegram).`
    );

    try {
      const authHeaders = getSessionAuthHeaders();
      const res = await fetch('/api/telegram/subscription', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          priceTargets: all,
          notifyPriceTarget: true,
        }),
      });
      if (!res.ok) {
        return { telegramSynced: false, telegramActive: false };
      }
      const data = (await res.json()) as {
        subscription?: { enabled?: boolean; chatId?: string };
      };
      return {
        telegramSynced: true,
        telegramActive: Boolean(
          data.subscription?.enabled && data.subscription?.chatId?.trim()
        ),
      };
    } catch {
      return { telegramSynced: false, telegramActive: false };
    }
  };

  const handleToggleFollowWhale = async (walletAddress: string) => {
    if (onToggleFollowWhale) {
      setFollowBusyMap((prev) => ({ ...prev, [walletAddress]: true }));
      try {
        await onToggleFollowWhale(walletAddress);
      } finally {
        setFollowBusyMap((prev) => ({ ...prev, [walletAddress]: false }));
      }
      return;
    }

    setLocalFollowedWhales((prev) => {
      const next = prev.includes(walletAddress)
        ? prev.filter((w) => w !== walletAddress)
        : [...prev, walletAddress];
      try {
        localStorage.setItem(STORAGE_FOLLOWED_WHALES_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const handleRunFollowWhaleAnalysis = async () => {
    setAnalyzingFollow(true);
    setFollowError(null);
    try {
      const res = await fetch('/api/chart/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          name,
          mint,
          chainId: chainMeta.id,
          pairAddress,
          currentPrice: effectiveCurrentPrice,
          timeframe,
          candles: candles.slice(-24),
          whales: detectedWhales,
          recentTrades: recentTrades.slice(0, 60),
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to run follow-whale opportunity analysis.');
      }
      const raw = (await res.json()) as Partial<FollowWhaleChartAnalysis> & {
        summary?: string;
        riskNote?: string;
      };
      const safeSignal: FollowWhaleChartAnalysis['signal'] =
        raw.signal === 'Follow Whale (Upside Setup)' ||
        raw.signal === 'Avoid / Distribution'
          ? raw.signal
          : 'Wait Confirmation';
      const normalized: FollowWhaleChartAnalysis = {
        mint: raw.mint || mint,
        symbol: raw.symbol || symbol,
        signal: safeSignal,
        targetUpsideRange:
          raw.targetUpsideRange ||
          (effectiveCurrentPrice > 0
            ? `${formatPrice(effectiveCurrentPrice * 1.12)} – ${formatPrice(effectiveCurrentPrice * 1.28)}`
            : 'Waiting for live spot price.'),
        chartRead:
          raw.chartRead ||
          raw.summary ||
          `Chart structure for ${symbol} (${timeframe}) monitored from live OHLCV feed.`,
        whaleFlowRead:
          raw.whaleFlowRead ||
          `${detectedWhales.length} whale wallet(s) detected (${whaleSellCount} selling / ${whaleBuyOnlyCount} buying) in the ${symbol} pool.`,
        followStrategy:
          raw.followStrategy ||
          'Scale in gradually on candle confirmation with strict stop-loss discipline.',
        riskNotes:
          Array.isArray(raw.riskNotes) && raw.riskNotes.length > 0
            ? raw.riskNotes.map((r) => String(r)).filter(Boolean)
            : raw.riskNote
            ? [raw.riskNote]
            : ['Always inspect pool liquidity and DEX slippage prior to execution.'],
        analyzedAt: raw.analyzedAt || new Date().toISOString(),
      };
      setFollowAnalysis(normalized);
    } catch (err) {
      setFollowError(
        err instanceof Error ? err.message : 'Failed to analyze chart opportunity & whale flow.'
      );
    } finally {
      setAnalyzingFollow(false);
    }
  };

  // Unified real-time on-chain whale aggregation: merges backend pool whales + Live Tape recentTrades
  // so every large buy AND large sell (like 0x32...ece8) stays 100% synchronized with zero desync.
  const detectedWhales = useMemo(() => {
    const normAddr = (addr: string) => {
      const clean = addr.trim();
      return clean.startsWith('0x') ? clean.toLowerCase() : clean;
    };

    const byWallet = new Map<
      string,
      {
        summary: WhaleTradeSummary;
        seenHashes: Set<string>;
      }
    >();

    for (const w of whales) {
      if (!w.walletAddress || w.walletAddress === 'unknown') continue;
      const key = normAddr(w.walletAddress);
      const seenHashes = new Set<string>();
      for (const tr of w.recentTrades ?? []) {
        if (tr.txHash) seenHashes.add(tr.txHash.toLowerCase());
      }
      byWallet.set(key, {
        summary: {
          ...w,
          walletAddress: key,
          recentTrades: [...(w.recentTrades ?? [])],
        },
        seenHashes,
      });
    }

    // Track per-wallet trade totals directly from the live on-chain tape as well
    const liveTotals = new Map<
      string,
      {
        buyCount: number;
        sellCount: number;
        totalBuyUsd: number;
        totalSellUsd: number;
        hasWhaleTx: boolean;
        hasWhaleSellTx: boolean;
        hasWhaleBuyTx: boolean;
        lastTradeAt: string;
        trades: PoolRecentTrade[];
      }
    >();

    for (const tr of recentTrades) {
      if (!tr.walletAddress || tr.walletAddress === 'unknown') continue;
      const key = normAddr(tr.walletAddress);
      const isLarge = Boolean(tr.isWhale) || tr.usdValue >= whaleThresholdUsd;
      let lt = liveTotals.get(key);
      if (!lt) {
        lt = {
          buyCount: 0,
          sellCount: 0,
          totalBuyUsd: 0,
          totalSellUsd: 0,
          hasWhaleTx: false,
          hasWhaleSellTx: false,
          hasWhaleBuyTx: false,
          lastTradeAt: tr.timestamp,
          trades: [],
        };
        liveTotals.set(key, lt);
      }
      if (tr.kind === 'buy') {
        lt.buyCount += 1;
        lt.totalBuyUsd += tr.usdValue;
        if (isLarge) lt.hasWhaleBuyTx = true;
      } else {
        lt.sellCount += 1;
        lt.totalSellUsd += tr.usdValue;
        if (isLarge) lt.hasWhaleSellTx = true;
      }
      if (isLarge) lt.hasWhaleTx = true;
      if (Date.parse(tr.timestamp) > Date.parse(lt.lastTradeAt)) {
        lt.lastTradeAt = tr.timestamp;
      }
      lt.trades.push(tr);
    }

    // Fold every live whale wallet (and live trades of already-tracked whales) into byWallet
    for (const [key, lt] of liveTotals.entries()) {
      const existing = byWallet.get(key);
      const grossLive = lt.totalBuyUsd + lt.totalSellUsd;
      if (!existing && !lt.hasWhaleTx && grossLive < Math.max(whaleThresholdUsd, 500)) {
        continue;
      }
      if (!existing) {
        const net = lt.totalBuyUsd - lt.totalSellUsd;
        byWallet.set(key, {
          summary: {
            walletAddress: key,
            buyCount: lt.buyCount,
            sellCount: lt.sellCount,
            totalBuyUsd: lt.totalBuyUsd,
            totalSellUsd: lt.totalSellUsd,
            netBuyUsd: net,
            avgBuyUsd: lt.buyCount > 0 ? lt.totalBuyUsd / lt.buyCount : 0,
            isRoutineAccumulator: lt.buyCount >= 2 && net > 0,
            lastTradeAt: lt.lastTradeAt,
            recentTrades: lt.trades.slice(0, 8).map((t) => ({
              txHash: t.txHash,
              kind: t.kind,
              usdValue: t.usdValue,
              timestamp: t.timestamp,
            })),
          },
          seenHashes: new Set(lt.trades.map((t) => t.txHash.toLowerCase()).filter(Boolean)),
        });
      } else {
        const cur = existing.summary;
        // Prefer the higher complete observed count/volume so a wider Live Tape or wider RPC window never hides sells/buys
        if (lt.totalSellUsd > cur.totalSellUsd || lt.sellCount > cur.sellCount) {
          cur.sellCount = Math.max(cur.sellCount, lt.sellCount);
          cur.totalSellUsd = Math.max(cur.totalSellUsd, lt.totalSellUsd);
        }
        if (lt.totalBuyUsd > cur.totalBuyUsd || lt.buyCount > cur.buyCount) {
          cur.buyCount = Math.max(cur.buyCount, lt.buyCount);
          cur.totalBuyUsd = Math.max(cur.totalBuyUsd, lt.totalBuyUsd);
        }
        cur.netBuyUsd = cur.totalBuyUsd - cur.totalSellUsd;
        cur.avgBuyUsd = cur.buyCount > 0 ? cur.totalBuyUsd / cur.buyCount : 0;
        cur.isRoutineAccumulator =
          !cur.isNoiseEntity && cur.buyCount >= 2 && cur.netBuyUsd > 0;
        if (Date.parse(lt.lastTradeAt) > Date.parse(cur.lastTradeAt)) {
          cur.lastTradeAt = lt.lastTradeAt;
        }
        for (const t of lt.trades) {
          const hk = t.txHash?.toLowerCase();
          if (hk && !existing.seenHashes.has(hk) && cur.recentTrades.length < 10) {
            existing.seenHashes.add(hk);
            cur.recentTrades.unshift({
              txHash: t.txHash,
              kind: t.kind,
              usdValue: t.usdValue,
              timestamp: t.timestamp,
            });
          }
        }
      }
    }

    return Array.from(byWallet.values())
      .map(({ summary }) => summary)
      .filter((w) => w.totalBuyUsd + w.totalSellUsd > 0)
      .sort((a, b) => {
        if (Boolean(a.isNoiseEntity) !== Boolean(b.isNoiseEntity)) {
          return a.isNoiseEntity ? 1 : -1;
        }
        const aImpact = Math.max(Math.abs(a.netBuyUsd), (a.totalBuyUsd + a.totalSellUsd) * 0.85);
        const bImpact = Math.max(Math.abs(b.netBuyUsd), (b.totalBuyUsd + b.totalSellUsd) * 0.85);
        if (bImpact !== aImpact) return bImpact - aImpact;
        return b.totalBuyUsd + b.totalSellUsd - (a.totalBuyUsd + a.totalSellUsd);
      });
  }, [whales, recentTrades, whaleThresholdUsd]);

  const fetchDeepPositions = useCallback(
    async (walletsToScan: WhaleTradeSummary[], force = false) => {
      if (!pairAddress && !mint) return;
      const priorityTargets = walletsToScan
        .filter((w) => !w.isNoiseEntity && w.walletAddress && w.walletAddress !== 'unknown')
        .sort((a, b) => {
          const aPri = (a.sellCount > 0 ? 1000 : 0) + (a.buyCount >= 2 || a.isRoutineAccumulator ? 500 : 0);
          const bPri = (b.sellCount > 0 ? 1000 : 0) + (b.buyCount >= 2 || b.isRoutineAccumulator ? 500 : 0);
          if (bPri !== aPri) return bPri - aPri;
          return b.totalSellUsd + b.totalBuyUsd - (a.totalSellUsd + a.totalBuyUsd);
        })
        .slice(0, 16);
      if (priorityTargets.length === 0) return;

      const sig = `${chainMeta.id}:${pairAddress}:${mint}:${priorityTargets
        .map((w) => `${w.walletAddress.slice(0, 10)}:${w.buyCount}:${w.sellCount}`)
        .join(',')}`;
      if (!force && lastDeepSigRef.current === sig) return;
      lastDeepSigRef.current = sig;

      const seq = ++deepSeqRef.current;
      const reqKey = `${mint}::${pairAddress}::${symbol}`;
      setDeepPositionsLoading(true);
      setDeepPositionsError(null);
      try {
        const res = await fetch('/api/whales/deep-positions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chainId: chainMeta.id,
            pairAddress,
            tokenMint: mint,
            wallets: priorityTargets.map((w) => ({
              walletAddress: w.walletAddress,
              buyCount: w.buyCount,
              sellCount: w.sellCount,
              totalBuyUsd: w.totalBuyUsd,
              totalSellUsd: w.totalSellUsd,
              isRoutineAccumulator: w.isRoutineAccumulator,
            })),
          }),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Failed to analyze deep on-chain positions.');
        }
        const data = (await res.json()) as WhaleDeepPositionsResponse;
        if (seq !== deepSeqRef.current || activeTokenKeyRef.current !== reqKey) return;
        setDeepPositionsData(data);
        setDeepPositionsError(null);
      } catch (err) {
        if (seq === deepSeqRef.current && activeTokenKeyRef.current === reqKey) {
          setDeepPositionsError(
            err instanceof Error ? err.message : 'Unable to fetch on-chain whale balances.'
          );
        }
      } finally {
        if (seq === deepSeqRef.current && activeTokenKeyRef.current === reqKey) {
          setDeepPositionsLoading(false);
        }
      }
    },
    [pairAddress, mint, symbol, chainMeta.id]
  );

  // Automatically analyze whale sellers & repeat buyers on-chain when detectedWhales populate
  useEffect(() => {
    if (!open || detectedWhales.length === 0) return;
    const timer = window.setTimeout(() => {
      void fetchDeepPositions(detectedWhales, false);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [open, detectedWhales, fetchDeepPositions]);

  const deepPositionByWallet = useMemo(() => {
    const map = new Map<string, WhaleDeepPositionItem>();
    for (const p of deepPositionsData?.positions ?? []) {
      const k = p.walletAddress.startsWith('0x')
        ? p.walletAddress.toLowerCase()
        : p.walletAddress;
      map.set(k, p);
    }
    return map;
  }, [deepPositionsData]);

  const whaleSellerWallets = useMemo(
    () =>
      detectedWhales.filter(
        (w) =>
          !w.isNoiseEntity &&
          (w.totalSellUsd >= whaleThresholdUsd || (w.sellCount > 0 && w.netBuyUsd < 0))
      ),
    [detectedWhales, whaleThresholdUsd]
  );

  const repeatBuyerWallets = useMemo(
    () =>
      detectedWhales.filter((w) => {
        if (w.isNoiseEntity) return false;
        const dp = deepPositionByWallet.get(
          w.walletAddress.startsWith('0x') ? w.walletAddress.toLowerCase() : w.walletAddress
        );
        return Boolean(w.buyCount >= 2 || w.isRoutineAccumulator || dp?.isRepeatBuyer);
      }),
    [detectedWhales, deepPositionByWallet]
  );

  const whaleSellCount = whaleSellerWallets.length;
  const repeatBuyerCount = repeatBuyerWallets.length;
  const whaleBuyOnlyCount = useMemo(
    () =>
      detectedWhales.filter(
        (w) => !w.isNoiseEntity && w.totalBuyUsd > 0 && w.netBuyUsd >= 0
      ).length,
    [detectedWhales]
  );

  const filteredDetectedWhales = useMemo(() => {
    if (whaleSideFilter === 'sell') return whaleSellerWallets;
    if (whaleSideFilter === 'repeat') return repeatBuyerWallets;
    if (whaleSideFilter === 'buy') {
      return detectedWhales.filter((w) => !w.isNoiseEntity && w.totalBuyUsd > 0 && w.netBuyUsd >= 0);
    }
    if (whaleSideFilter === 'routine') {
      return detectedWhales.filter((w) => w.isRoutineAccumulator);
    }
    return detectedWhales;
  }, [detectedWhales, whaleSellerWallets, repeatBuyerWallets, whaleSideFilter]);

  if (!open) return null;

  // Unified header scan tags & exact Entry / SL / TP prices (synced with SmartEntryAssistant & Market Scanner)
  const headerScanSummary = (() => {
    let candleRsi: number | null = null;
    if (candles.length >= 6) {
      const closes = [...candles]
        .sort((a, b) => a.timestamp - b.timestamp)
        .map((c) => c.close)
        .filter((v) => Number.isFinite(v) && v > 0);
      if (closes.length >= 6) {
        const eff = closes.length >= 16 ? 14 : Math.max(4, closes.length - 2);
        let gainSum = 0;
        let lossSum = 0;
        for (let i = 1; i <= eff; i++) {
          const d = closes[i] - closes[i - 1];
          if (d >= 0) gainSum += d;
          else lossSum += Math.abs(d);
        }
        let avgGain = gainSum / eff;
        let avgLoss = lossSum / eff;
        for (let i = eff + 1; i < closes.length; i++) {
          const d = closes[i] - closes[i - 1];
          avgGain = (avgGain * (eff - 1) + (d > 0 ? d : 0)) / eff;
          avgLoss = (avgLoss * (eff - 1) + (d < 0 ? Math.abs(d) : 0)) / eff;
        }
        candleRsi =
          avgLoss <= 1e-12
            ? avgGain > 1e-12
              ? 85
              : 50
            : Number((100 - 100 / (1 + avgGain / avgLoss)).toFixed(1));
      }
    }

    const rsi14 = candleRsi ?? smartEntrySignal?.rsi14 ?? null;
    const isOversold = rsi14 !== null ? rsi14 < 30 : Boolean(smartEntrySignal?.isOversold);
    const isOverbought =
      !isOversold &&
      (rsi14 !== null ? rsi14 > 70 : Boolean(smartEntrySignal?.isOverbought));

    const supportRef =
      smartLevels?.keySupportPrice ?? smartEntrySignal?.supportPrice ?? effectiveCurrentPrice * 0.96;
    const distToSupportPct =
      supportRef > 0 && effectiveCurrentPrice > 0
        ? ((effectiveCurrentPrice - supportRef) / supportRef) * 100
        : smartEntrySignal?.distanceToSupportPct ?? 99;
    const atSupportDemand =
      !isOverbought &&
      (Math.abs(distToSupportPct) <= 2.0 ||
        Boolean(smartLevels?.isNearDemand) ||
        Boolean(smartEntrySignal?.atSupportDemand));

    const entryPrice =
      smartLevels?.entryRef ??
      smartEntrySignal?.recommendedEntryPrice ??
      (atSupportDemand ? effectiveCurrentPrice : effectiveCurrentPrice * 0.975);
    const tp1Pct = smartLevels?.tp1Pct ?? smartEntrySignal?.recommendedTp1Pct ?? 25;
    const tp2Pct = smartLevels?.tp2Pct ?? smartEntrySignal?.recommendedTp2Pct ?? 45;
    const tp1Price =
      smartLevels?.tp1 ??
      smartEntrySignal?.recommendedTp1Price ??
      entryPrice * (1 + tp1Pct / 100);
    const tp2Price =
      smartLevels?.tp2 ??
      smartEntrySignal?.recommendedTp2Price ??
      entryPrice * (1 + tp2Pct / 100);
    const stopLossPrice =
      smartLevels?.stopLoss ??
      smartEntrySignal?.recommendedSlPrice ??
      entryPrice * 0.9;

    const isHighProbabilityEntry = (isOversold || atSupportDemand) && !isOverbought;

    return {
      rsi14,
      isOversold,
      isOverbought,
      atSupportDemand,
      distToSupportPct,
      supportRef,
      entryPrice,
      stopLossPrice,
      tp1Price,
      tp2Price,
      tp1Pct,
      tp2Pct,
      isHighProbabilityEntry,
    };
  })();

  const handleActivateHighProbHeaderAlert = async () => {
    const entryTarget =
      headerScanSummary.entryPrice > 0 ? headerScanSummary.entryPrice : effectiveCurrentPrice;
    const tpTarget = headerScanSummary.tp1Price;
    const all = readStoredAlerts();
    const nextEntry: CustomPriceAlertTarget = {
      mint,
      pairAddress,
      symbol,
      abovePrice: tpTarget,
      belowPrice: entryTarget,
      isRetestSupport: true,
      retestSupportPrice: entryTarget,
      retestBaselinePrice: effectiveCurrentPrice,
      updatedAt: new Date().toISOString(),
    };
    all[mint] = nextEntry;
    try {
      localStorage.setItem(STORAGE_PRICE_ALERTS_KEY, JSON.stringify(all));
    } catch {
      // Ignore storage quota issues
    }
    setSavedAlert(nextEntry);
    setAboveInput(Number(tpTarget.toPrecision(7)).toString());
    setBelowInput(Number(entryTarget.toPrecision(7)).toString());
    onPriceAlertChange?.(all);
    setAlertFeedback(
      `High-Probability Alert active: Support Entry ${formatPrice(entryTarget)} & TP1 ${formatPrice(tpTarget)} synced to Telegram.`
    );
    await fetch('/api/telegram/subscription', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...getSessionAuthHeaders(),
      },
      body: JSON.stringify({
        priceTargets: all,
        notifyPriceTarget: true,
      }),
    }).catch(() => {});
  };

  const headerSparklinePoints = (() => {
    if (candles.length >= 3) {
      const sorted = [...candles].sort((a, b) => a.timestamp - b.timestamp).slice(-24);
      const pts = sorted.map((c) => c.close).filter((v) => Number.isFinite(v) && v > 0);
      if (effectiveCurrentPrice > 0 && pts.length > 0) {
        pts[pts.length - 1] = effectiveCurrentPrice;
      }
      return pts;
    }
    const base = priceHistory.filter((v) => Number.isFinite(v) && v > 0);
    if (
      effectiveCurrentPrice > 0 &&
      (base.length === 0 || base[base.length - 1] !== effectiveCurrentPrice)
    ) {
      return [...base, effectiveCurrentPrice];
    }
    return base;
  })();

  // Real-Time 1-Minute Whale Presence (high-volume whale tx count on this mint within last 60s)
  const whalePresence1m = (() => {
    const cutoffMs = nowTickMs - 60_000;
    const activeWhaleTxs = recentTrades.filter((tr) => {
      const ts = new Date(tr.timestamp).getTime();
      if (!Number.isFinite(ts) || ts < cutoffMs) return false;
      return Boolean(tr.isWhale) || tr.usdValue >= whaleThresholdUsd;
    });
    let buyCount = 0;
    let sellCount = 0;
    let totalUsd = 0;
    const wallets = new Set<string>();
    for (const tr of activeWhaleTxs) {
      if (tr.kind === 'buy') buyCount += 1;
      else sellCount += 1;
      totalUsd += tr.usdValue;
      if (tr.walletAddress) wallets.add(tr.walletAddress);
    }
    return {
      txCount: activeWhaleTxs.length,
      uniqueWallets: wallets.size,
      buyCount,
      sellCount,
      totalUsd,
    };
  })();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Chart detail for ${symbol}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-5 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="token-chart-modal my-auto w-full max-w-5xl max-h-[92vh] overflow-y-auto rounded-xl border border-slate-700 bg-[#0F1623] p-5 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header + Automated Scan Tags + Trend Sparkline & Arrow + Explicit Entry & TP Prices */}
        <div className="space-y-3 border-b border-slate-800 pb-3.5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="font-display text-base font-bold text-slate-50">
                  Live Chart &amp; Real-Time Tape · {name ? `${name} (${symbol})` : symbol}
                </h3>
                <span
                  className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${chainMeta.badgeClass}`}
                >
                  {chainMeta.shortLabel} · {chainMeta.label}
                </span>
                <span className="font-mono text-sm font-bold text-slate-100 tabular-nums">
                  {formatPrice(effectiveCurrentPrice)}
                </span>

                {/* Header Smooth 60fps requestAnimationFrame Price History Sparkline relative to RSI Signal */}
                <HeaderSmoothPriceHistory
                  history={headerSparklinePoints}
                  targetPrice={effectiveCurrentPrice}
                  active={open}
                  isTabVisible={visibilityPolling.isTabVisible}
                  fallbackChangePct={priceChange1h}
                  isOverbought={headerScanSummary.isOverbought}
                  isOversold={headerScanSummary.isOversold}
                />

                {headerScanSummary.isOversold && (
                  <span className="border border-emerald-500/45 bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
                    Oversold (RSI {headerScanSummary.rsi14?.toFixed(1) ?? '<30'})
                  </span>
                )}
                {!headerScanSummary.isOverbought && headerScanSummary.atSupportDemand && (
                  <span className="border border-cyan-500/45 bg-cyan-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-cyan-200">
                    At Support/Demand ({headerScanSummary.distToSupportPct >= 0 ? '+' : ''}
                    {headerScanSummary.distToSupportPct.toFixed(1)}% &le;2%)
                  </span>
                )}
                {headerScanSummary.isOverbought && (
                  <span className="border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-300">
                    Overbought (RSI {headerScanSummary.rsi14?.toFixed(1) ?? '>70'})
                  </span>
                )}

                {/* Real-Time Whale Presence Badge (Last 1-Minute Window on this Mint) */}
                <button
                  type="button"
                  onClick={() => {
                    setSubTab('trades');
                    setWhaleOnlyFilter(whalePresence1m.txCount > 0);
                    tradesSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  title={`High-volume whale trades (>= ${formatCompactUsd(whaleThresholdUsd)}) on ${symbol} in the last 1 minute`}
                  className={`inline-flex items-center gap-1.5 border px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums transition-colors ${
                    whalePresence1m.txCount > 0
                      ? whalePresence1m.buyCount >= whalePresence1m.sellCount
                        ? 'border-cyan-400/55 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                        : 'border-amber-400/55 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                      : 'border-slate-700 bg-[#090D16] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {whalePresence1m.txCount > 0 && (
                    <span className="relative flex h-2 w-2 shrink-0">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-400 opacity-75" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-cyan-400" />
                    </span>
                  )}
                  <span>
                    Whale Presence (1m): <strong>{whalePresence1m.txCount} tx</strong>
                    {whalePresence1m.txCount > 0
                      ? ` · ${whalePresence1m.buyCount}B/${whalePresence1m.sellCount}S · ${formatCompactUsd(whalePresence1m.totalUsd)}`
                      : ''}
                  </span>
                </button>
              </div>
              <p className="text-xs text-slate-400">
                TradingView Engine ({timeframe}) · 60fps Real-Time · Volume, EMA, BB, VWAP, RSI, MACD &amp; Live Whale Tape
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto max-w-full">
              <a
                href={
                  directRoute?.optimalSwapUrl ||
                  buildChainDexTradeUrl({
                    action: 'buy',
                    mint,
                    pairAddress,
                    chainId: chainMeta.id,
                    dexUrl,
                    amountSol: isSolanaChain && quickBuySol > 0 ? quickBuySol : null,
                  })
                }
                target="_blank"
                rel="noopener noreferrer"
                data-mobile-direct-app="1"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors max-w-full min-w-0 leading-snug"
              >
                <Wallet className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate min-w-0">
                  Buy {isSolanaChain && quickBuySol > 0 ? `${quickBuySol} SOL ` : ''}via{' '}
                  {directRoute?.optimalDexLabel ?? dexLabel}
                </span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close chart modal"
                className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white shrink-0 ml-auto sm:ml-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Exact Entry, Stop-Loss & Take-Profit Readout + High-Probability Alert Trigger */}
          <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-[#090D16] px-3.5 py-3 text-xs lg:flex-row lg:items-center lg:justify-between">
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4 flex-1">
              <div className="space-y-0.5">
                <span className="block text-[10px] uppercase tracking-wider text-sky-300/90">
                  Ideal Buy Zone
                </span>
                <strong translate="no" className="notranslate block font-mono text-xs text-slate-50 tabular-nums">
                  {formatPrice(headerScanSummary.entryPrice)}
                </strong>
              </div>
              <div className="space-y-0.5">
                <span className="block text-[10px] uppercase tracking-wider text-emerald-300/90">
                  Target 1 (+<span translate="no" className="notranslate">{headerScanSummary.tp1Pct.toFixed(0)}%</span>)
                </span>
                <strong translate="no" className="notranslate block font-mono text-xs text-emerald-200 tabular-nums">
                  {formatPrice(headerScanSummary.tp1Price)}
                </strong>
              </div>
              <div className="space-y-0.5">
                <span className="block text-[10px] uppercase tracking-wider text-emerald-400">
                  Target 2 (+<span translate="no" className="notranslate">{headerScanSummary.tp2Pct.toFixed(0)}%</span>)
                </span>
                <strong translate="no" className="notranslate block font-mono text-xs text-emerald-200 tabular-nums">
                  {formatPrice(headerScanSummary.tp2Price)}
                </strong>
              </div>
              <div className="space-y-0.5">
                <span className="block text-[10px] uppercase tracking-wider text-red-300/90">
                  Safety Stop-Loss
                </span>
                <strong translate="no" className="notranslate block font-mono text-xs text-red-200 tabular-nums">
                  {formatPrice(headerScanSummary.stopLossPrice)}
                </strong>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleActivateHighProbHeaderAlert()}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                headerScanSummary.isHighProbabilityEntry
                  ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                  : 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
              }`}
            >
              <Bell className="h-3 w-3 shrink-0" />
              <span>
                {headerScanSummary.isHighProbabilityEntry
                  ? 'Set High-Prob Alert (Entry & TP)'
                  : 'Set Entry & TP Alert'}
              </span>
            </button>
          </div>

          {/* Synchronized Live Fibonacci Retracement Strip for Active Modal Token */}
          {syncedFibLevels && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 rounded-lg border border-yellow-500/25 bg-[#090D16] px-3 py-2 font-mono text-[11px] tabular-nums">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-slate-400">Fib ({symbol})</span>
                <span className="text-slate-300 font-semibold">
                  Hi {formatPrice(syncedFibLevels.swingHigh)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-sky-300">0.382</span>
                <span className="text-slate-100 font-semibold">
                  {formatPrice(syncedFibLevels.fib382)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-cyan-300">0.500</span>
                <span className="text-slate-100 font-semibold">
                  {formatPrice(syncedFibLevels.fib500)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-yellow-300 font-semibold">0.618</span>
                <span className="text-yellow-200 font-bold">
                  {formatPrice(syncedFibLevels.fib618)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-orange-300 font-semibold">0.786</span>
                <span className="text-orange-200 font-bold">
                  {formatPrice(syncedFibLevels.fib786)}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Dynamic Liquidity-Verified Direct Purchase Routing Bar (Manual Confirmation Only) */}
        <div className="w-full max-w-full min-w-0 rounded-xl border border-emerald-500/25 bg-[#090D16] px-3 sm:px-4 py-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3 w-full max-w-full min-w-0">
            <div className="space-y-1 w-full sm:w-auto sm:flex-1 max-w-full min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-emerald-300 max-w-full min-w-0">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span className="min-w-0 break-words">
                  Direct Purchase · Liquidity-Verified DEX Route for {symbol}
                </span>
                {directRouteLoading ? (
                  <span className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 font-mono text-[10px] text-sky-300 max-w-full">
                    <RefreshCw className="h-2.5 w-2.5 animate-spin shrink-0" />
                    Verifying Pool...
                  </span>
                ) : directRoute ? (
                  <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300 tabular-nums max-w-full break-words leading-snug">
                    Verified Pool ✓ · {directRoute.optimalDexLabel} · Liq{' '}
                    {formatCompactUsd(directRoute.optimalLiquidityUsd)} ·{' '}
                    {directRoute.poolsVerifiedCount} Active Pools
                    {directRoute.estimatedPriceImpactPct !== null
                      ? ` · Impact ${directRoute.estimatedPriceImpactPct.toFixed(2)}%`
                      : ''}
                  </span>
                ) : directRouteError ? (
                  <span className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] text-amber-300 max-w-full break-words">
                    Direct DEX Fallback ({directRouteError})
                  </span>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400 max-w-full min-w-0">
                <span>Mint: {shortenAddress(mint)}</span>
                <button
                  type="button"
                  onClick={() => {
                    if (navigator.clipboard) {
                      void navigator.clipboard.writeText(mint);
                      setCopiedMint(true);
                      window.setTimeout(() => setCopiedMint(false), 1800);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 hover:text-white shrink-0"
                >
                  {copiedMint ? (
                    <Check className="h-2.5 w-2.5 text-emerald-400 shrink-0" />
                  ) : (
                    <Copy className="h-2.5 w-2.5 shrink-0" />
                  )}
                  <span>{copiedMint ? 'Mint Copied' : 'Copy Mint'}</span>
                </button>
                <span aria-hidden="true">·</span>
                <span>
                  Optimal Pair: {shortenAddress(directRoute?.optimalPairAddress || pairAddress)}
                </span>
                {directRoute && directRoute.jupiterRouteLabels.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-sky-300 break-words min-w-0">
                      Hops: {directRoute.jupiterRouteLabels.join(' → ')}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto max-w-full min-w-0">
              <button
                type="button"
                onClick={() => void verifyDirectRoute()}
                disabled={directRouteLoading}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-[#0F1623] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:border-sky-500/40 hover:text-sky-300 disabled:opacity-50 transition-colors max-w-full min-w-0 shrink-0"
              >
                <RefreshCw
                  className={`h-3 w-3 shrink-0 ${directRouteLoading ? 'animate-spin' : ''}`}
                />
                <span>Re-Verify Route</span>
              </button>
              <a
                href={
                  directRoute?.optimalSwapUrl ||
                  buildChainDexTradeUrl({
                    action: 'buy',
                    mint,
                    pairAddress,
                    chainId: chainMeta.id,
                    dexUrl,
                    amountSol: isSolanaChain && quickBuySol > 0 ? quickBuySol : null,
                  })
                }
                target="_blank"
                rel="noopener noreferrer"
                data-mobile-direct-app="1"
                className="inline-flex w-full sm:w-auto max-w-full min-w-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 sm:py-1.5 text-center text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors whitespace-normal sm:whitespace-nowrap break-words leading-snug"
              >
                <span className="min-w-0 break-words">
                  Direct Purchase ({symbol} · {directRoute?.optimalDexLabel ?? dexLabel})
                </span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
              <a
                href={buildPumpFunTradeUrl(mint, chainId)}
                target="_blank"
                rel="noopener noreferrer"
                data-mobile-direct-app="1"
                className="inline-flex flex-1 sm:flex-initial max-w-full min-w-0 items-center justify-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 sm:py-1.5 text-center text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 transition-colors whitespace-normal sm:whitespace-nowrap leading-snug"
              >
                <span className="min-w-0 break-words">Trade Pump.fun</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
              <a
                href={buildChainDexTradeUrl({
                  action: 'sell',
                  mint,
                  pairAddress,
                  chainId: chainMeta.id,
                  dexUrl,
                })}
                target="_blank"
                rel="noopener noreferrer"
                data-mobile-direct-app="1"
                className="inline-flex flex-1 sm:flex-initial max-w-full min-w-0 items-center justify-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 sm:py-1.5 text-center text-xs font-semibold text-red-300 hover:bg-red-500/25 transition-colors whitespace-normal sm:whitespace-nowrap leading-snug"
              >
                <span className="min-w-0 break-words">Sell on {dexLabel}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
            </div>
          </div>

          {directRoute && directRoute.pools.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-800/70 pt-2">
              <span className="text-[11px] text-slate-400 mr-1">
                Active Liquidity Pool Routes:
              </span>
              {directRoute.pools.slice(0, 4).map((pool) => (
                <a
                  key={pool.pairAddress}
                  href={pool.swapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] transition-colors ${
                    pool.pairAddress === directRoute.optimalPairAddress
                      ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-700 bg-[#0F1623] text-slate-300 hover:border-slate-500 hover:text-white'
                  }`}
                >
                  <span>{pool.dexLabel}</span>
                  <span className="text-slate-400">/{pool.quoteSymbol}</span>
                  <span className="tabular-nums text-slate-200">
                    {formatCompactUsd(pool.liquidityUsd)}
                  </span>
                  <ExternalLink className="h-2.5 w-2.5 opacity-75" />
                </a>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2">
            {isSolanaChain ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 mr-1">Preset SOL Amount:</span>
                {[0.01, 0.05, 0.1, 0.5, 1, 0].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setQuickBuySol(amt)}
                    className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                      quickBuySol === amt
                        ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300 font-semibold'
                        : 'border-slate-700 bg-[#0F1623] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {amt > 0 ? `${amt} SOL` : 'Custom on Jupiter'}
                  </button>
                ))}
              </div>
            ) : (
              <div className="text-[11px] text-cyan-200 font-mono">
                Network {chainMeta.label} ({chainMeta.nativeSymbol}) · Swap via Pump.fun or {dexLabel}
              </div>
            )}
            <span className="text-[11px] text-slate-400">
              Transaction confirmation &amp; signing always stay manual in your wallet for security.
            </span>
          </div>
        </div>

        {/* TradingView Chart Basis Switcher & Main Chart Overlay Checkboxes */}
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1 w-full sm:w-auto max-w-full">
            <button
              type="button"
              onClick={() => setChartEngine('tv_dex')}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors text-left sm:text-center max-w-full ${
                chartEngine === 'tv_dex'
                  ? 'bg-[#2962FF]/25 text-sky-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              TradingView DEX Live (EMA · BB · VWAP · RSI · MACD)
            </button>
            <button
              type="button"
              onClick={() => setChartEngine('tv_widget')}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors max-w-full ${
                chartEngine === 'tv_widget'
                  ? 'bg-[#2962FF]/25 text-sky-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              TradingView Terminal Widget (Drawing Tools)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {chartEngine === 'tv_dex' && (
              <>
                <label
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    showRsiOverlay
                      ? 'border-purple-400/55 bg-purple-500/20 text-purple-200'
                      : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={showRsiOverlay}
                    onChange={(e) => setShowRsiOverlay(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-600 bg-[#090D16] accent-purple-400"
                  />
                  <span>Overlay RSI (14) on Price Chart</span>
                </label>
                <label
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    showTrendlines
                      ? 'border-emerald-400/55 bg-emerald-500/15 text-emerald-200'
                      : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={showTrendlines}
                    onChange={(e) => setShowTrendlines(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-600 bg-[#090D16] accent-emerald-400"
                  />
                  <span>Auto Trendlines (High/Low)</span>
                </label>
                <label
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    showTrendStructure
                      ? 'border-cyan-400/55 bg-cyan-500/15 text-cyan-200'
                      : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={showTrendStructure}
                    onChange={(e) => setShowTrendStructure(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-600 bg-[#090D16] accent-cyan-400"
                  />
                  <span>Trend Proof &amp; BOS/CHoCH</span>
                </label>
              </>
            )}
            {dexUrl && (
              <a
                href={dexUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400 hover:text-slate-200"
              >
                <span>DexScreener Pool</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>

        {/* Candlestick Chart (TradingView Engine Basis) */}
        {chartEngine === 'tv_dex' ? (
          <LightweightTokenChart
            key={`${pairAddress}-${symbol}`}
            pairAddress={pairAddress}
            chainId={chainMeta.id}
            symbol={symbol}
            name={name}
            currentPrice={effectiveCurrentPrice}
            target50Price={target50Price}
            target2xPrice={target2xPrice}
            customAbovePrice={savedAlert?.abovePrice}
            customBelowPrice={savedAlert?.belowPrice}
            pivotLevels={showPivotOnChart ? pivotLevels : null}
            smartLevels={showSmartOnChart ? smartLevels : null}
            fibonacciLevels={fibonacciLevels}
            defaultShowFibonacci={defaultShowFibonacci}
            showRsiOverlay={showRsiOverlay}
            onShowRsiOverlayChange={setShowRsiOverlay}
            showTrendlines={showTrendlines}
            onShowTrendlinesChange={setShowTrendlines}
            showTrendStructure={showTrendStructure}
            onShowTrendStructureChange={setShowTrendStructure}
            recentTrades={recentTrades}
            height={290}
            externalTimeframe={timeframe}
            onTimeframeChange={setTimeframe}
            externalCandles={streamCandles?.candles}
            externalCandlesTf={streamCandles?.timeframe}
            streamConnected={streamConnected}
            isTabVisible={visibilityPolling.isTabVisible}
            onCandlesLoaded={handleCandlesLoaded}
            onResolvedFibChange={setSyncedFibLevels}
          />
        ) : (
          <TradingViewWidgetEmbed
            symbol={symbol}
            timeframe={timeframe}
            height={470}
            onSwitchToDexChart={() => setChartEngine('tv_dex')}
          />
        )}

        {/* Real-Time Orderbook Depth (Recharts) + Buy/Sell Momentum Ratio Below Main Chart */}
        <OrderbookDepthChart
          symbol={symbol}
          currentPrice={effectiveCurrentPrice}
          recentTrades={recentTrades}
          loading={tradesLoading}
          tradesUpdatedAt={tradesUpdatedAt}
        />

        {/* Daily Pivot Point Calculator (Auto Support & Resistance Levels) */}
        <PivotPointCalculator
          pairAddress={pairAddress}
          chainId={chainMeta.id}
          symbol={symbol}
          currentPrice={effectiveCurrentPrice}
          fallbackCandles={candles}
          showOnChart={showPivotOnChart}
          onToggleShowOnChart={() => setShowPivotOnChart((prev) => !prev)}
          onPivotLevelsChange={setPivotLevels}
          onApplyAlertLevel={(kind, price, levelName) => {
            const formatted = Number(price.toPrecision(7)).toString();
            if (kind === 'above') {
              setAboveInput(formatted);
              setAlertFeedback(
                `${levelName} (${formatPrice(price)}) pre-filled into Upper Target. Click Save Target.`
              );
            } else {
              setBelowInput(formatted);
              setAlertFeedback(
                `${levelName} (${formatPrice(price)}) pre-filled into Lower Support. Click Save Target.`
              );
            }
          }}
        />

        {/* AI Smart Entry Assistant (Auto Demand/Support, ATR Volatility Stop-Loss & 25%-50% TP) */}
        <SmartEntryAssistantCard
          mint={mint}
          pairAddress={pairAddress}
          chainId={chainId}
          symbol={symbol}
          name={name}
          currentPrice={effectiveCurrentPrice}
          timeframe={timeframe}
          candles={candles}
          pivotLevels={pivotLevels}
          recentTrades={recentTrades}
          entrySol={quickBuySol > 0 ? quickBuySol : 0.01}
          directRoute={directRoute}
          showOnChart={showSmartOnChart}
          onToggleShowOnChart={() => setShowSmartOnChart((prev) => !prev)}
          onSmartLevelsChange={setSmartLevels}
          savedAlert={savedAlert}
          onSaveRetestAlert={handleSaveRetestAlert}
          onApplySlTpAlerts={(stopLossPrice, takeProfitPrice, meta) => {
            setBelowInput(Number(stopLossPrice.toPrecision(7)).toString());
            setAboveInput(Number(takeProfitPrice.toPrecision(7)).toString());
            setAlertFeedback(
              meta?.isAutoPreset
                ? `Preset "${meta.presetLabel ?? 'Strategy'}" auto-filled SL (${formatPrice(stopLossPrice)}) & TP (${formatPrice(takeProfitPrice)}) into the alert form.`
                : `ATR Stop-Loss (${formatPrice(stopLossPrice)}) & TP2 (${formatPrice(takeProfitPrice)}) filled into alert form. Click Save Target.`
            );
          }}
        />

        {/* Mini-Sentiment AI Short-Term Confidence Gauge */}
        <div className="rounded-xl border border-slate-800 bg-[#090D16] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800/80">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Gauge className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>
                  AI Short-Term Outlook ·{' '}
                  <span translate="no" className="notranslate">
                    {symbol}
                  </span>
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Quick momentum snapshot based on recent candles and live buyer vs seller flow.
              </p>
            </div>
            <button
              type="button"
              disabled={miniSentimentLoading}
              onClick={() => fetchMiniSentimentGauge(candles, recentTrades)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0F1623] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-white disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`h-3 w-3 ${miniSentimentLoading ? 'animate-spin' : ''}`} />
              <span>{miniSentimentLoading ? 'Analyzing...' : 'Refresh Outlook'}</span>
            </button>
          </div>

          {miniSentimentError ? (
            <div className="flex items-center justify-between gap-3 text-xs text-red-300">
              <span>{miniSentimentError}</span>
              <button
                type="button"
                onClick={() => fetchMiniSentimentGauge(candles, recentTrades)}
                className="rounded border border-red-500/40 px-2.5 py-1 text-[11px] hover:bg-red-500/10 shrink-0"
              >
                Retry
              </button>
            </div>
          ) : miniSentimentLoading && !miniSentiment ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 items-center">
              <div className="sm:col-span-4 h-20 rounded-lg bg-slate-800/40" />
              <div className="sm:col-span-8 space-y-2">
                <div className="h-4 w-48 rounded bg-slate-800/40" />
                <div className="h-3 w-full rounded bg-slate-800/30" />
                <div className="h-3 w-3/4 rounded bg-slate-800/30" />
              </div>
            </div>
          ) : miniSentiment ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-center">
              {/* Semi-Circular SVG Gauge */}
              <div className="sm:col-span-4 flex flex-col items-center justify-center rounded-lg border border-slate-800/80 bg-[#0F1623] p-3">
                {(() => {
                  const score = Math.min(100, Math.max(0, miniSentiment.confidenceScore));
                  const arcLen = Math.PI * 52; // radius = 52
                  const dashOffset = arcLen * (1 - score / 100);
                  const strokeColor =
                    score >= 65 ? '#10B981' : score >= 40 ? '#F59E0B' : '#EF4444';
                  const textColor =
                    score >= 65
                      ? 'text-emerald-400'
                      : score >= 40
                      ? 'text-amber-400'
                      : 'text-red-400';

                  return (
                    <>
                      <svg
                        viewBox="0 0 140 82"
                        className="w-36 h-20 overflow-visible"
                        aria-label={`Confidence score ${score} out of 100`}
                      >
                        <path
                          d="M 18 70 A 52 52 0 0 1 122 70"
                          fill="none"
                          stroke="#1E293B"
                          strokeWidth="10"
                          strokeLinecap="round"
                        />
                        <path
                          d="M 18 70 A 52 52 0 0 1 122 70"
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth="10"
                          strokeLinecap="round"
                          strokeDasharray={arcLen}
                          strokeDashoffset={dashOffset}
                        />
                        <text
                          x="70"
                          y="62"
                          textAnchor="middle"
                          fill="#F8FAFC"
                          fontSize="20"
                          fontWeight="700"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {score}
                        </text>
                        <text
                          x="70"
                          y="76"
                          textAnchor="middle"
                          fill="#94A3B8"
                          fontSize="9"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          / 100 CONFIDENCE
                        </text>
                      </svg>
                      <span className="mt-1 text-[10px] uppercase tracking-wider text-slate-400">
                        Short-Term Signal
                      </span>
                      <span className={`text-xs font-semibold text-center ${textColor}`}>
                        {miniSentiment.bias}
                      </span>
                    </>
                  );
                })()}
              </div>

              {/* AI Short-Term Trade Context */}
              <div className="sm:col-span-8 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#0F1623] px-3 py-2 font-mono text-[11px] tabular-nums">
                  <span className="text-slate-300">
                    Buyer Dominance:{' '}
                    <strong
                      translate="no"
                      className={`notranslate ${
                        miniSentiment.buyPressurePct >= 52 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {miniSentiment.buyPressurePct.toFixed(1)}%
                    </strong>{' '}
                    <span className="font-sans text-[11px] text-slate-400">
                      ({miniSentiment.buyPressurePct >= 52 ? 'More buyers than sellers' : 'Sellers active'})
                    </span>
                  </span>
                  <span translate="no" className="notranslate text-slate-400">
                    {new Date(miniSentiment.analyzedAt).toLocaleTimeString('en-US')}
                  </span>
                </div>

                <div className="space-y-1">
                  <span className="block text-[11px] font-semibold text-slate-300">
                    What the Market Is Doing
                  </span>
                  <p className="text-slate-200 leading-relaxed">{miniSentiment.shortTermOutlook}</p>
                </div>

                <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.06] px-3 py-2">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-emerald-300 mb-0.5">
                    Suggested Focus
                  </span>
                  <p className="text-xs text-emerald-100 leading-relaxed">{miniSentiment.actionHint}</p>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Custom Price Alert Target Form (Persisted to localStorage) */}
        <form
          onSubmit={handleSaveCustomAlert}
          className="rounded-xl border border-slate-800 bg-[#090D16] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Bell className="h-4 w-4 text-amber-400" />
              <span>Set Custom Price Alert Targets ({symbol})</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-slate-500">Quick preset:</span>
              <button
                type="button"
                onClick={() => setAboveInput((effectiveCurrentPrice * 1.25).toPrecision(6))}
                className="rounded border border-slate-700 bg-[#0F1623] px-2 py-0.5 font-mono text-emerald-400 hover:border-emerald-500/50"
              >
                +25%
              </button>
              <button
                type="button"
                onClick={() => setAboveInput((effectiveCurrentPrice * 1.5).toPrecision(6))}
                className="rounded border border-slate-700 bg-[#0F1623] px-2 py-0.5 font-mono text-emerald-400 hover:border-emerald-500/50"
              >
                +50%
              </button>
              <button
                type="button"
                onClick={() => setAboveInput((effectiveCurrentPrice * 2).toPrecision(6))}
                className="rounded border border-slate-700 bg-[#0F1623] px-2 py-0.5 font-mono text-emerald-400 hover:border-emerald-500/50"
              >
                2x
              </button>
              <button
                type="button"
                onClick={() => setBelowInput((effectiveCurrentPrice * 0.85).toPrecision(6))}
                className="rounded border border-slate-700 bg-[#0F1623] px-2 py-0.5 font-mono text-red-400 hover:border-red-500/50"
              >
                -15%
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
            <div className="sm:col-span-4 space-y-1">
              <label
                htmlFor="alert-above-price"
                className="block text-[11px] text-slate-400"
              >
                Breakout Alert / Upper Target (USD)
              </label>
              <input
                id="alert-above-price"
                type="number"
                step="any"
                min="0"
                value={aboveInput}
                onChange={(e) => setAboveInput(e.target.value)}
                placeholder={`Example: ${(effectiveCurrentPrice * 1.5).toPrecision(5)}`}
                className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-4 space-y-1">
              <label
                htmlFor="alert-below-price"
                className="block text-[11px] text-slate-400"
              >
                Support Alert / Lower Stop-Loss (USD)
              </label>
              <input
                id="alert-below-price"
                type="number"
                step="any"
                min="0"
                value={belowInput}
                onChange={(e) => setBelowInput(e.target.value)}
                placeholder={`Example: ${(effectiveCurrentPrice * 0.85).toPrecision(5)}`}
                className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-4 flex items-center gap-2">
              <button
                type="submit"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" />
                Save Target
              </button>
              {savedAlert && (
                <button
                  type="button"
                  onClick={handleClearCustomAlert}
                  aria-label="Delete alert target"
                  className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-800 p-2 text-slate-300 hover:text-red-300 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {(alertFeedback || savedAlert) && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
              <span>
                {savedAlert ? (
                  <>
                    Active target:{' '}
                    {savedAlert.abovePrice && (
                      <strong className="font-mono text-purple-300">
                        Above &ge; {formatPrice(savedAlert.abovePrice)}
                      </strong>
                    )}
                    {savedAlert.abovePrice && savedAlert.belowPrice && ' · '}
                    {savedAlert.belowPrice && (
                      <strong className="font-mono text-rose-300">
                        Below &le; {formatPrice(savedAlert.belowPrice)}
                      </strong>
                    )}
                  </>
                ) : (
                  'No targets saved yet.'
                )}
              </span>
              {alertFeedback && <span className="text-emerald-400">{alertFeedback}</span>}
            </div>
          )}
        </form>

        {/* Sub-Tabs: Real-Time Auto-Streaming Transactions + Whale Marks & Follow Whale Analysis */}
        <div ref={tradesSectionRef} className="rounded-xl border border-slate-800 bg-[#090D16]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#0F1623] p-1">
                <button
                  type="button"
                  onClick={() => setSubTab('trades')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    subTab === 'trades'
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Live Real-Time Tape ({recentTrades.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('follow_whale')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    subTab === 'follow_whale'
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>Follow Whale &amp; Price Setup ({detectedWhales.length})</span>
                  {whaleSellCount > 0 && (
                    <span className="rounded border border-red-500/50 bg-red-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-red-300">
                      {whaleSellCount} Sell
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('news')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    subTab === 'news'
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Newspaper className="h-3.5 w-3.5 text-sky-400" />
                  <span>X &amp; Google News</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('pnl')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    subTab === 'pnl'
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Receipt className="h-3.5 w-3.5 text-emerald-400" />
                  <span>
                    Wallet PnL History{tokenPnl ? ` (${tokenPnl.matchedTxCount})` : ''}
                  </span>
                </button>
              </div>

              {subTab === 'trades' && (
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-300 tabular-nums">
                  <span className="relative flex h-2 w-2">
                    <span
                      className={`absolute inline-flex h-full w-full rounded-full opacity-75 ${
                        visibilityPolling.isTabVisible
                          ? 'animate-ping bg-emerald-400'
                          : 'bg-amber-400'
                      }`}
                    />
                    <span
                      className={`relative inline-flex h-2 w-2 rounded-full ${
                        visibilityPolling.isTabVisible ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                    />
                  </span>
                  {streamConnected ? 'Real-Time SSE · Live Tape' : 'Auto-stream Live'} ·{' '}
                  {visibilityPolling.syncModeLabel}
                  {tradesUpdatedAt
                    ? ` · ${new Date(tradesUpdatedAt).toLocaleTimeString('en-US')}`
                    : ''}
                </span>
              )}
            </div>

            {subTab === 'trades' ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setWhaleOnlyFilter((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors ${
                    whaleOnlyFilter
                      ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                      : 'border-slate-700 bg-[#0F1623] text-slate-300 hover:border-amber-500/40'
                  }`}
                >
                  <span>
                    {whaleOnlyFilter ? 'Showing Whales Only' : 'Filter Whales'} (
                    {recentTrades.filter((t) => t.isWhale).length})
                  </span>
                </button>
                <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                  Whale Mark &ge; {formatCompactUsd(whaleThresholdUsd)}
                </span>
              </div>
            ) : subTab === 'follow_whale' ? (
              <button
                type="button"
                disabled={analyzingFollow}
                onClick={handleRunFollowWhaleAnalysis}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {analyzingFollow ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>
                  {analyzingFollow
                    ? 'Analyzing Chart & Whales...'
                    : 'Analyze Price Setup (Follow Whale)'}
                </span>
              </button>
            ) : subTab === 'news' ? null : (
              <div className="flex flex-wrap items-center gap-2">
                {activeWalletAddress ? (
                  <>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      Wallet: <strong className="text-slate-200">{shortenAddress(activeWalletAddress, 4)}</strong>
                    </span>
                    <button
                      type="button"
                      disabled={tokenPnlLoading}
                      onClick={() => void fetchTokenPnlHistory(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/50 disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${tokenPnlLoading ? 'animate-spin' : ''}`} />
                      <span>{tokenPnlLoading ? 'Scanning RPC...' : 'Refresh RPC PnL'}</span>
                    </button>
                  </>
                ) : onConnectWallet ? (
                  <button
                    type="button"
                    onClick={onConnectWallet}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors whitespace-nowrap"
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    <span>Connect Wallet</span>
                  </button>
                ) : null}
              </div>
            )}
          </div>

          {subTab === 'trades' ? (() => {
            const buyTrades = recentTrades.filter((t) => t.kind === 'buy');
            const sellTrades = recentTrades.filter((t) => t.kind === 'sell');
            const whaleTradesCount = recentTrades.filter((t) => t.isWhale).length;
            const buyVolUsd = buyTrades.reduce((s, t) => s + t.usdValue, 0);
            const sellVolUsd = sellTrades.reduce((s, t) => s + t.usdValue, 0);
            const displayedTrades = whaleOnlyFilter
              ? recentTrades.filter((t) => t.isWhale)
              : recentTrades;

            return (
              <div className="space-y-2">
                {recentTrades.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#0B111E] px-4 py-2 font-mono text-[11px] tabular-nums">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="text-emerald-400">
                        Buys: <strong>{buyTrades.length}x</strong> ({formatCompactUsd(buyVolUsd)})
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="text-red-400">
                        Sells: <strong>{sellTrades.length}x</strong> ({formatCompactUsd(sellVolUsd)})
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      {whaleSellCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setWhaleSideFilter('sell');
                            setSubTab('follow_whale');
                          }}
                          className="rounded border border-red-500/50 bg-red-500/15 px-2 py-0.5 text-[10px] font-bold text-red-300 hover:bg-red-500/25 transition-colors"
                        >
                          Whale Sell Detected: {whaleSellCount} wallet
                        </button>
                      )}
                      <span className="text-amber-300 font-semibold">
                        Suspected Whales Detected: {whaleTradesCount} tx
                      </span>
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto max-h-96 overflow-y-auto">
                  {tradesError ? (
                    <div className="p-4 text-xs text-red-300">{tradesError}</div>
                  ) : (
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-400">
                          <th className="py-2.5 pl-4 pr-2">Time</th>
                          <th className="px-2 py-2.5">Side &amp; Status</th>
                          <th className="px-2 py-2.5 text-right">{symbol} Amount</th>
                          <th className="px-2 py-2.5 text-right">USD Value</th>
                          <th className="px-2 py-2.5 text-right">Exec Price</th>
                          <th className="px-2 py-2.5">Trader Wallet</th>
                          <th className="py-2.5 pl-2 pr-4 text-right">Tx</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70 text-xs font-mono tabular-nums">
                        {tradesLoading && recentTrades.length === 0 ? (
                          Array.from({ length: 5 }).map((_, i) => (
                            <tr key={i} className="h-10">
                              <td colSpan={7} className="px-4 py-2">
                                <div className="h-4 w-full rounded bg-slate-800/50" />
                              </td>
                            </tr>
                          ))
                        ) : displayedTrades.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-8 text-center font-sans text-xs text-slate-400">
                              {whaleOnlyFilter
                                ? `No suspected whale trades (>= ${formatCompactUsd(whaleThresholdUsd)}) in the current live feed yet.`
                                : 'No recent on-chain trades recorded on this pool yet.'}
                            </td>
                          </tr>
                        ) : (
                          displayedTrades.map((tr) => {
                            const txKey = tr.txHash || tr.id;
                            const isFresh = Boolean(txKey && newTradeIds[txKey]);
                            const isWhale = Boolean(tr.isWhale);
                            const rowBg = isWhale
                              ? tr.kind === 'buy'
                                ? 'bg-cyan-500/[0.08] hover:bg-cyan-500/[0.14]'
                                : 'bg-amber-500/[0.08] hover:bg-amber-500/[0.14]'
                              : isFresh
                              ? tr.kind === 'buy'
                                ? 'bg-emerald-500/10'
                                : 'bg-red-500/10'
                              : 'hover:bg-slate-800/30';

                            return (
                              <tr key={tr.id} className={`h-10 transition-colors ${rowBg}`}>
                                <td className="py-2 pl-4 pr-2 text-slate-400 whitespace-nowrap">
                                  {new Date(tr.timestamp).toLocaleTimeString('en-US')}
                                </td>
                                <td className="px-2 py-2 whitespace-nowrap">
                                  <div className="inline-flex items-center gap-2">
                                    <span
                                      className={`inline-flex items-center gap-1 font-sans font-semibold ${
                                        tr.kind === 'buy' ? 'text-emerald-400' : 'text-red-400'
                                      }`}
                                    >
                                      {tr.kind === 'buy' ? (
                                        <ArrowUpRight className="h-3.5 w-3.5" />
                                      ) : (
                                        <ArrowDownRight className="h-3.5 w-3.5" />
                                      )}
                                      {tr.kind === 'buy' ? 'Buy' : 'Sell'}
                                    </span>
                                    {isWhale && (
                                      <span
                                        className={`border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                                          tr.whaleTier === 'Mega Whale'
                                            ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                                            : 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                                        }`}
                                        title={
                                          tr.liquiditySharePct !== undefined
                                            ? `Large suspected whale trade (${tr.liquiditySharePct}% of pool liquidity)`
                                            : 'Large suspected whale trade'
                                        }
                                      >
                                        {tr.whaleTier === 'Mega Whale' ? 'MEGA WHALE' : 'WHALE'}
                                        {tr.liquiditySharePct && tr.liquiditySharePct >= 0.5
                                          ? ` · ${tr.liquiditySharePct.toFixed(1)}% Liq`
                                          : ''}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-2 py-2 text-right text-slate-200 whitespace-nowrap">
                                  {tr.tokenAmount >= 1000
                                    ? tr.tokenAmount.toLocaleString('en-US', { maximumFractionDigits: 1 })
                                    : tr.tokenAmount.toFixed(4)}
                                </td>
                                <td
                                  className={`px-2 py-2 text-right font-semibold whitespace-nowrap ${
                                    isWhale
                                      ? tr.kind === 'buy'
                                        ? 'text-cyan-200'
                                        : 'text-amber-200'
                                      : 'text-slate-100'
                                  }`}
                                >
                                  {formatCompactUsd(tr.usdValue)}
                                </td>
                                <td className="px-2 py-2 text-right text-slate-300 whitespace-nowrap">
                                  {tr.priceUsd > 0 ? formatPrice(tr.priceUsd) : '—'}
                                </td>
                                <td className="px-2 py-2 text-slate-400 whitespace-nowrap">
                                  <a
                                    href={buildChainExplorerAccountUrl(
                                      tr.walletAddress,
                                      chainMeta.id,
                                      dexUrl
                                    )}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="hover:text-emerald-300 hover:underline"
                                  >
                                    {shortenAddress(tr.walletAddress, 4)}
                                  </a>
                                </td>
                                <td className="py-2 pl-2 pr-4 text-right whitespace-nowrap">
                                  {tr.txHash ? (
                                    <a
                                      href={buildChainExplorerTxUrl(tr.txHash, chainMeta.id, dexUrl)}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 font-sans text-[11px] text-slate-400 hover:text-white"
                                    >
                                      <span>{explorerLabel}</span>
                                      <ExternalLink className="h-3 w-3" />
                                    </a>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            );
          })() : subTab === 'follow_whale' ? (
            <div className="p-4 space-y-4">
              {followError && (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
                  {followError}
                </div>
              )}

              {followAnalysis && (
                <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4 space-y-3.5 text-xs">
                  {/* Verdict & Target Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3">
                    <div>
                      <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        AI Opportunity Readout (<span translate="no" className="notranslate">{timeframe}</span> Chart + Whale Flow)
                      </span>
                      <p
                        className={`mt-0.5 font-display text-base font-bold ${
                          followAnalysis.signal === 'Follow Whale (Upside Setup)'
                            ? 'text-emerald-400'
                            : followAnalysis.signal === 'Wait Confirmation'
                            ? 'text-amber-400'
                            : 'text-red-400'
                        }`}
                      >
                        {followAnalysis.signal}
                      </p>
                    </div>
                    <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-1.5 text-left sm:text-right">
                      <span className="block text-[10px] text-emerald-300/90">Estimated Upside Range</span>
                      <strong translate="no" className="notranslate font-mono text-xs text-emerald-200 tabular-nums">
                        {followAnalysis.targetUpsideRange}
                      </strong>
                    </div>
                  </div>

                  {/* Step 1 & 2: Chart + Whale Read */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-slate-300">
                    <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1">
                      <p className="font-semibold text-slate-100">1. What the Chart Shows</p>
                      <p className="text-slate-300 leading-relaxed">{followAnalysis.chartRead}</p>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1">
                      <p className="font-semibold text-slate-100">2. What Whale Buyers Are Doing</p>
                      <p className="text-slate-300 leading-relaxed">{followAnalysis.whaleFlowRead}</p>
                    </div>
                  </div>

                  {/* Step 3: Action Plan */}
                  <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] p-3 space-y-1">
                    <p className="font-semibold text-emerald-300">3. Suggested Strategy</p>
                    <p className="text-slate-100 leading-relaxed">{followAnalysis.followStrategy}</p>
                  </div>

                  {/* Step 4: Risk Checklist */}
                  {Array.isArray(followAnalysis.riskNotes) && followAnalysis.riskNotes.length > 0 && (
                    <div className="rounded-lg border border-slate-800/80 bg-[#090D16] p-3 space-y-1.5">
                      <p className="text-[11px] font-semibold text-amber-300">4. Things to Watch (Risks)</p>
                      <ul className="space-y-1 text-[11px] text-slate-300">
                        {followAnalysis.riskNotes.map((note, idx) => (
                          <li key={idx} className="leading-relaxed">· {note}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {whalesError ? (
                <div className="text-xs text-red-300">{whalesError}</div>
              ) : whalesLoading && detectedWhales.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  Mapping whale buy &amp; sell wallets on {symbol}...
                </div>
              ) : detectedWhales.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  No large on-chain whale buy or sell transactions detected on the {symbol} pool yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Whale Sell Alert Banner when any whale is selling */}
                  {whaleSellCount > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2 text-red-200">
                        <ArrowDownRight className="h-4 w-4 text-red-400 shrink-0" />
                        <span className="font-semibold">
                          Whale Sell Detected ({whaleSellCount} wallet)
                        </span>
                        <span className="text-red-300/90 font-mono tabular-nums">
                          · Total Sell{' '}
                          {formatCompactUsd(
                            whaleSellerWallets.reduce((s, w) => s + w.totalSellUsd, 0)
                          )}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setWhaleSideFilter((prev) => (prev === 'sell' ? 'all' : 'sell'))
                        }
                        className="rounded border border-red-500/45 bg-red-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-red-200 hover:bg-red-500/30"
                      >
                        {whaleSideFilter === 'sell' ? 'Show All Whales' : 'Show Sellers Only'}
                      </button>
                    </div>
                  )}

                  {/* Deep On-Chain Dump Exposure & Repeat Buyer Risk Summary */}
                  {(deepPositionsLoading || deepPositionsData || deepPositionsError) && (
                    <div className="rounded-lg border border-slate-800 bg-[#0B111E] p-3 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                          <span className="font-semibold text-slate-100">
                            On-Chain Remaining Holdings &amp; Dump Impact ({chainMeta.label})
                          </span>
                          {deepPositionsLoading && (
                            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-cyan-300">
                              <RefreshCw className="h-3 w-3 animate-spin" />
                              Tracing balances &amp; buy origins...
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={deepPositionsLoading}
                          onClick={() => void fetchDeepPositions(detectedWhales, true)}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0F1623] px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:border-cyan-500/50 hover:text-white disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3 w-3 ${deepPositionsLoading ? 'animate-spin' : ''}`} />
                          <span>Re-scan On-Chain</span>
                        </button>
                      </div>

                      {deepPositionsError ? (
                        <p className="text-[11px] text-amber-300">{deepPositionsError}</p>
                      ) : deepPositionsData ? (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 font-mono tabular-nums">
                          <div className="rounded-md border border-red-500/30 bg-red-500/[0.06] px-3 py-2 space-y-1">
                            <div className="flex items-center justify-between text-[10px] uppercase text-red-300/90">
                              <span>Sellers Still Holding</span>
                              <span>{deepPositionsData.summary.sellersExitedCount} exited (0 left)</span>
                            </div>
                            <div className="text-xs font-bold text-slate-100">
                              {deepPositionsData.summary.sellersWithRemainingCount} wallet ·{' '}
                              {formatCompactUsd(deepPositionsData.summary.combinedSellerRemainingUsd)}
                              {deepPositionsData.summary.combinedSellerRemainingSupplyPct > 0 && (
                                <span className="text-amber-300">
                                  {' '}({deepPositionsData.summary.combinedSellerRemainingSupplyPct.toFixed(2)}% supply)
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-red-200/90">
                              Est. Price Impact if Sellers Dump All:{' '}
                              <strong className="text-red-300">
                                {deepPositionsData.summary.combinedSellerSellAllImpactPct > 0
                                  ? `-${deepPositionsData.summary.combinedSellerSellAllImpactPct.toFixed(1)}%`
                                  : '0%'}
                              </strong>
                            </div>
                          </div>

                          <div className="rounded-md border border-amber-500/35 bg-amber-500/[0.06] px-3 py-2 space-y-1">
                            <div className="flex items-center justify-between text-[10px] uppercase text-amber-300/90">
                              <span>Repeat Buyers (≥2x Buy)</span>
                              <span>{deepPositionsData.summary.repeatBuyersCount} active</span>
                            </div>
                            <div className="text-xs font-bold text-slate-100">
                              {formatCompactUsd(deepPositionsData.summary.combinedRepeatBuyerRemainingUsd)}
                              {deepPositionsData.summary.combinedRepeatBuyerRemainingSupplyPct > 0 && (
                                <span className="text-amber-300">
                                  {' '}({deepPositionsData.summary.combinedRepeatBuyerRemainingSupplyPct.toFixed(2)}% supply)
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-amber-200/90">
                              Est. Price Impact if Repeat Buyers Dump All:{' '}
                              <strong className="text-amber-300">
                                {deepPositionsData.summary.combinedRepeatBuyerSellAllImpactPct > 0
                                  ? `-${deepPositionsData.summary.combinedRepeatBuyerSellAllImpactPct.toFixed(1)}%`
                                  : '0%'}
                              </strong>
                            </div>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )}

                  {/* Filter Pills */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: `All (${detectedWhales.length})` },
                        { id: 'sell', label: `Whale Sell (${whaleSellCount})` },
                        { id: 'repeat', label: `Repeat Buy (${repeatBuyerCount})` },
                        { id: 'buy', label: `Whale Buy (${whaleBuyOnlyCount})` },
                        {
                          id: 'routine',
                          label: `Routine (${detectedWhales.filter((w) => w.isRoutineAccumulator).length})`,
                        },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setWhaleSideFilter(tab.id)}
                        className={`rounded-md border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors whitespace-nowrap ${
                          whaleSideFilter === tab.id
                            ? tab.id === 'sell'
                              ? 'border-red-500/60 bg-red-500/20 text-red-200'
                              : tab.id === 'repeat'
                              ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                              : tab.id === 'buy'
                              ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200'
                              : 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                            : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {filteredDetectedWhales.length === 0 ? (
                    <div className="rounded-lg border border-slate-800 bg-[#0F1623] px-4 py-6 text-center text-xs text-slate-400">
                      No whales match this filter in the current on-chain window.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {filteredDetectedWhales.map((w) => {
                        const isFollowed = effectiveFollowedWhales.some(
                          (fw) => fw.toLowerCase() === w.walletAddress.toLowerCase()
                        );
                        const isBusy = Boolean(followBusyMap[w.walletAddress]);
                        const isWhaleSeller =
                          !w.isNoiseEntity &&
                          (w.totalSellUsd >= whaleThresholdUsd ||
                            (w.sellCount > 0 && w.netBuyUsd < 0));
                        const isTwoSided = w.buyCount > 0 && w.sellCount > 0;
                        const dp = deepPositionByWallet.get(
                          w.walletAddress.startsWith('0x')
                            ? w.walletAddress.toLowerCase()
                            : w.walletAddress
                        );
                        const isRepeat = Boolean(w.buyCount >= 2 || w.isRoutineAccumulator || dp?.isRepeatBuyer);
                        const hasRemTokens =
                          typeof dp?.remainingTokens === 'number' && Number.isFinite(dp.remainingTokens);
                        const isExited = dp?.dumpRiskTier === 'exited';
                        const isCritical = dp?.dumpRiskTier === 'critical';
                        const fmtTok = (val: number) =>
                          val === 0
                            ? '0'
                            : val >= 1_000_000
                            ? `${(val / 1_000_000).toFixed(2)}M`
                            : val >= 1_000
                            ? val.toLocaleString('en-US', { maximumFractionDigits: 1 })
                            : val.toLocaleString('en-US', { maximumFractionDigits: 4 });
                        const soldPctBar =
                          typeof dp?.soldVsHeldPct === 'number'
                            ? Math.max(0, Math.min(100, dp.soldVsHeldPct))
                            : null;
                        return (
                          <div
                            key={w.walletAddress}
                            className={`rounded-lg border p-3 space-y-2 ${
                              isCritical
                                ? 'border-red-500/65 bg-red-500/[0.08]'
                                : isWhaleSeller
                                ? 'border-red-500/45 bg-red-500/[0.05]'
                                : isRepeat
                                ? 'border-amber-500/45 bg-amber-500/[0.05]'
                                : 'border-slate-800 bg-[#0F1623]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                  <Wallet
                                    className={`h-3.5 w-3.5 shrink-0 ${
                                      isWhaleSeller
                                        ? 'text-red-400'
                                        : isRepeat
                                        ? 'text-amber-400'
                                        : 'text-slate-400'
                                    }`}
                                  />
                                  <a
                                    href={buildChainExplorerAccountUrl(
                                      w.walletAddress,
                                      chainMeta.id,
                                      dexUrl
                                    )}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="font-mono text-xs font-semibold text-slate-100 hover:text-emerald-300 truncate"
                                  >
                                    {shortenAddress(w.walletAddress, 5)}
                                  </a>
                                  {isWhaleSeller ? (
                                    <span className="rounded border border-red-500/50 bg-red-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-red-200 whitespace-nowrap">
                                      {isTwoSided ? 'Whale Buy+Sell' : 'Whale Sell Detected'}
                                    </span>
                                  ) : w.isRoutineAccumulator ? (
                                    <span className="text-[11px] font-medium text-emerald-400 whitespace-nowrap">
                                      · Routine
                                    </span>
                                  ) : w.totalBuyUsd >= whaleThresholdUsd ? (
                                    <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-emerald-300 whitespace-nowrap">
                                      Whale Buy
                                    </span>
                                  ) : null}
                                </div>

                                {/* Origin & Dump Risk Tags */}
                                <div className="flex flex-wrap items-center gap-1 font-mono text-[9px]">
                                  {isExited ? (
                                    <span className="rounded border border-slate-600 bg-slate-800 px-1.5 py-0.5 font-bold uppercase text-slate-300">
                                      EXITED · 0 LEFT
                                    </span>
                                  ) : isCritical ? (
                                    <span className="rounded border border-red-500/60 bg-red-500/25 px-1.5 py-0.5 font-bold uppercase text-red-100">
                                      CRITICAL DUMP RISK
                                    </span>
                                  ) : dp?.dumpRiskTier === 'high' ? (
                                    <span className="rounded border border-amber-500/50 bg-amber-500/20 px-1.5 py-0.5 font-bold uppercase text-amber-200">
                                      HIGH RISK
                                    </span>
                                  ) : null}
                                  {dp?.originType === 'repeat_buyer' || (isRepeat && !dp) ? (
                                    <span className="rounded border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-200">
                                      {dp?.originLabel || `Repeat Buyer (${w.buyCount}x Buy)`}
                                    </span>
                                  ) : dp?.originType === 'pre_window_buy' ? (
                                    <span className="rounded border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-0.5 font-semibold text-cyan-200">
                                      {dp.originLabel}
                                    </span>
                                  ) : dp?.originType === 'transfer_or_airdrop' ? (
                                    <span className="rounded border border-rose-500/45 bg-rose-500/15 px-1.5 py-0.5 font-semibold text-rose-200">
                                      {dp.originLabel}
                                    </span>
                                  ) : null}
                                </div>
                              </div>

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleToggleFollowWhale(w.walletAddress)}
                                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                                  isFollowed
                                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                                    : 'border-slate-700 bg-slate-800 text-slate-300 hover:text-white'
                                }`}
                              >
                                <Bookmark
                                  className="h-3 w-3"
                                  fill={isFollowed ? 'currentColor' : 'none'}
                                />
                                {isBusy ? 'Saving...' : isFollowed ? 'Following' : 'Follow Whale'}
                              </button>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-slate-300">
                              <span className="space-x-1">
                                <span className={w.buyCount > 0 ? 'text-emerald-300' : 'text-slate-400'}>
                                  {w.buyCount}x Buy ({formatCompactUsd(w.totalBuyUsd)})
                                </span>
                                <span className="text-slate-600">·</span>
                                <span className={w.sellCount > 0 ? 'text-red-300 font-semibold' : 'text-slate-400'}>
                                  {w.sellCount}x Sell ({formatCompactUsd(w.totalSellUsd)})
                                </span>
                              </span>
                              <span className={w.netBuyUsd >= 0 ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>
                                Net {w.netBuyUsd >= 0 ? '+' : '-'}
                                {formatCompactUsd(Math.abs(w.netBuyUsd))}
                              </span>
                            </div>

                            {/* Deep On-Chain Remaining Balance, Origin History & Sell-All Price Impact */}
                            {dp && (hasRemTokens || dp.totalHistoryBuyCount > 0 || dp.historyIncomingTransfers > 0) && (
                              <div className="rounded-md border border-slate-800/90 bg-[#090D16] px-2.5 py-2 space-y-1.5 font-mono text-[10px] tabular-nums">
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  <span className="text-slate-400">
                                    Sisa On-Chain:{' '}
                                    <strong className={isExited ? 'text-slate-400' : 'text-slate-100'}>
                                      {hasRemTokens ? `${fmtTok(dp.remainingTokens!)} ${symbol}` : '--'}
                                    </strong>
                                    {typeof dp.remainingUsd === 'number' && dp.remainingUsd > 0 && (
                                      <span className="text-slate-300"> ({formatCompactUsd(dp.remainingUsd)})</span>
                                    )}
                                  </span>
                                  {typeof dp.remainingSupplyPct === 'number' && (
                                    <span className={isExited ? 'text-slate-500' : 'font-semibold text-amber-300'}>
                                      {dp.remainingSupplyPct === 0
                                        ? '0% supply'
                                        : dp.remainingSupplyPct < 0.01
                                        ? `${dp.remainingSupplyPct.toFixed(4)}% supply`
                                        : `${dp.remainingSupplyPct.toFixed(2)}% supply`}
                                    </span>
                                  )}
                                </div>

                                {soldPctBar !== null && (isWhaleSeller || dp.totalHistorySellCount > 0) && (
                                  <div className="space-y-0.5">
                                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800 flex">
                                      <div
                                        className="h-full bg-red-500/85 transition-all"
                                        style={{ width: `${soldPctBar}%` }}
                                      />
                                      <div
                                        className={`h-full transition-all ${
                                          isExited ? 'bg-slate-700' : 'bg-amber-400/85'
                                        }`}
                                        style={{ width: `${Math.max(0, 100 - soldPctBar)}%` }}
                                      />
                                    </div>
                                    <div className="flex items-center justify-between text-[9px] text-slate-400">
                                      <span>Sold {soldPctBar.toFixed(0)}%</span>
                                      <span>Held {(100 - soldPctBar).toFixed(0)}%</span>
                                    </div>
                                  </div>
                                )}

                                <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5 text-[10px]">
                                  {w.buyCount === 0 && (dp.totalHistoryBuyCount > 0 || dp.historyIncomingTransfers > 0) ? (
                                    <span className="text-cyan-300/95">
                                      {dp.totalHistoryBuyCount > 0
                                        ? `Pre-Window: ${dp.totalHistoryBuyCount}x Buy (${formatCompactUsd(dp.totalHistoryBuyUsd)})`
                                        : `Origin: ${dp.historyIncomingTransfers}x Transfer In`}
                                    </span>
                                  ) : dp.totalHistoryBuyCount > w.buyCount ? (
                                    <span className="text-amber-300/95">
                                      Total History: {dp.totalHistoryBuyCount}x Buy · {dp.totalHistorySellCount}x Sell
                                    </span>
                                  ) : (
                                    <span className="text-slate-500">
                                      {dp.dataSource === 'blockscout_onchain'
                                        ? 'Verified Explorer'
                                        : dp.dataSource === 'evm_rpc'
                                        ? 'Verified EVM RPC'
                                        : dp.dataSource === 'solana_rpc'
                                        ? 'Verified Solana RPC'
                                        : 'Live Check'}
                                    </span>
                                  )}

                                  {!isExited && dp.sellAllImpactPct > 0 && (
                                    <span
                                      className={`font-semibold ${
                                        dp.sellAllImpactPct >= 8
                                          ? 'text-red-300'
                                          : dp.sellAllImpactPct >= 3
                                          ? 'text-amber-300'
                                          : 'text-slate-300'
                                      }`}
                                    >
                                      If Sell All: -{dp.sellAllImpactPct.toFixed(1)}%
                                    </span>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : subTab === 'news' ? (
            <div className="p-4">
              <CoinAndLayer1NewsPanel
                symbol={symbol}
                name={name}
                mint={mint}
                chainId={chainId}
                compact
              />
            </div>
          ) : (() => {
            if (!activeWalletAddress) {
              return (
                <div className="p-8 text-center space-y-3">
                  <Wallet className="mx-auto h-6 w-6 text-slate-400" />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-100">
                      Connect Wallet to Track {symbol} PnL History
                    </p>
                    <p className="mx-auto max-w-md text-xs text-slate-400">
                      This tab fetches your live Solana wallet transaction history to compute average buy price, Realized PnL, Unrealized PnL, and per-trade profit/loss for {symbol}.
                    </p>
                  </div>
                  {onConnectWallet && (
                    <button
                      type="button"
                      onClick={onConnectWallet}
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors"
                    >
                      <Wallet className="h-3.5 w-3.5" />
                      <span>Connect Solana Wallet</span>
                    </button>
                  )}
                </div>
              );
            }

            if (tokenPnlLoading && !tokenPnl) {
              return (
                <div className="p-6 space-y-3">
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    {Array.from({ length: 4 }).map((_, idx) => (
                      <div
                        key={idx}
                        className="h-20 rounded-lg border border-slate-800 bg-[#0F1623] animate-pulse"
                      />
                    ))}
                  </div>
                  <p className="text-center text-xs text-slate-400">
                    Scanning wallet transactions ({shortenAddress(activeWalletAddress, 4)}) for {symbol} via Solana Mainnet RPC...
                  </p>
                </div>
              );
            }

            if (tokenPnlError && !tokenPnl) {
              return (
                <div className="p-6 text-center space-y-3">
                  <p className="text-xs text-red-300">{tokenPnlError}</p>
                  <button
                    type="button"
                    onClick={() => void fetchTokenPnlHistory(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${tokenPnlLoading ? 'animate-spin' : ''}`} />
                    <span>{tokenPnlLoading ? 'Reloading...' : 'Retry Load'}</span>
                  </button>
                </div>
              );
            }

            if (!tokenPnl) {
              return null;
            }

            const livePx = effectiveCurrentPrice > 0 ? effectiveCurrentPrice : tokenPnl.currentPriceUsd;
            const holdingQty = walletHoldingForMint?.amount ?? tokenPnl.currentHoldingTokens;
            const holdingValueUsd = holdingQty * livePx;
            const remainingCost = tokenPnl.remainingCostBasisUsd;
            const liveUnrealizedUsd =
              holdingQty > 0 && remainingCost > 0
                ? holdingValueUsd - remainingCost
                : tokenPnl.unrealizedPnlUsd;
            const liveUnrealizedPct =
              remainingCost > 0
                ? (liveUnrealizedUsd / remainingCost) * 100
                : tokenPnl.unrealizedPnlPct;
            const liveTotalPnlUsd = tokenPnl.realizedPnlUsd + liveUnrealizedUsd;
            const deployedBase = tokenPnl.totalBoughtUsd > 0 ? tokenPnl.totalBoughtUsd : remainingCost;
            const liveTotalPnlPct =
              deployedBase > 0 ? (liveTotalPnlUsd / deployedBase) * 100 : tokenPnl.totalPnlPct;
            const effectiveSolPx = walletSolPriceUsd > 0 ? walletSolPriceUsd : tokenPnl.solPriceUsd;

            return (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg border border-slate-800 bg-[#0F1623] p-3 space-y-1">
                    <span className="text-[11px] font-medium text-slate-400">
                      Total PnL ({symbol})
                    </span>
                    <div
                      className={`font-mono text-base font-bold tabular-nums ${
                        liveTotalPnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {formatSignedUsdValue(liveTotalPnlUsd)}
                      {liveTotalPnlPct !== null && (
                        <span className="ml-1.5 text-xs font-semibold">
                          ({liveTotalPnlPct >= 0 ? '+' : ''}
                          {liveTotalPnlPct.toFixed(1)}%)
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                      Total Fee: {tokenPnl.totalFeesSol.toFixed(5)} SOL
                      {effectiveSolPx > 0
                        ? ` (~$${(tokenPnl.totalFeesSol * effectiveSolPx).toFixed(2)})`
                        : ''}
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-[#0F1623] p-3 space-y-1">
                    <span className="text-[11px] font-medium text-slate-400">Realized PnL</span>
                    <div
                      className={`font-mono text-base font-bold tabular-nums ${
                        tokenPnl.realizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {formatSignedUsdValue(tokenPnl.realizedPnlUsd)}
                      {tokenPnl.realizedPnlPct !== null && (
                        <span className="ml-1.5 text-xs font-semibold">
                          ({tokenPnl.realizedPnlPct >= 0 ? '+' : ''}
                          {tokenPnl.realizedPnlPct.toFixed(1)}%)
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                      {tokenPnl.winTrades}W / {tokenPnl.lossTrades}L · Sold $
                      {tokenPnl.totalSoldUsd.toFixed(2)}
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-[#0F1623] p-3 space-y-1">
                    <span className="text-[11px] font-medium text-slate-400">
                      Unrealized PnL &amp; Holding
                    </span>
                    <div
                      className={`font-mono text-base font-bold tabular-nums ${
                        liveUnrealizedUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {formatSignedUsdValue(liveUnrealizedUsd)}
                      {liveUnrealizedPct !== null && (
                        <span className="ml-1.5 text-xs font-semibold">
                          ({liveUnrealizedPct >= 0 ? '+' : ''}
                          {liveUnrealizedPct.toFixed(1)}%)
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                      Balance: {formatTokenQty(holdingQty)} {symbol} ($
                      {holdingValueUsd.toFixed(2)})
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-[#0F1623] p-3 space-y-1">
                    <span className="text-[11px] font-medium text-slate-400">
                      Avg Entry vs Current Price
                    </span>
                    <div className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
                      {tokenPnl.avgBuyPriceUsd ? formatPrice(tokenPnl.avgBuyPriceUsd) : '—'}
                      <span className="mx-1.5 text-slate-500">/</span>
                      <span className="text-emerald-300">{formatPrice(livePx)}</span>
                    </div>
                    <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                      Total Bought: {formatTokenQty(tokenPnl.totalBoughtTokens)} {symbol} ($
                      {tokenPnl.totalBoughtUsd.toFixed(2)})
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#0B111E] px-3 py-2 text-[11px] text-slate-400">
                  <span>
                    Scanned <strong className="font-mono text-slate-200">{tokenPnl.scannedTxCount}</strong> recent wallet transactions &middot; Matched{' '}
                    <strong className="font-mono text-emerald-300">{tokenPnl.matchedTxCount}</strong> {symbol} transactions
                    {walletTransactions.length > 0
                      ? ` (${walletTransactions.length} total synced wallet txs)`
                      : ''}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">
                    Method: Weighted-Avg Cost Basis · {new Date(tokenPnl.fetchedAt).toLocaleTimeString('en-US')}
                  </span>
                </div>

                <div className="overflow-x-auto max-h-80 overflow-y-auto rounded-lg border border-slate-800">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-slate-800 bg-[#0F1623] text-[11px] font-medium text-slate-400">
                        <th className="py-2.5 pl-4 pr-2">Time</th>
                        <th className="px-2 py-2.5">Action</th>
                        <th className="px-2 py-2.5 text-right">{symbol} Amount</th>
                        <th className="px-2 py-2.5 text-right">Exec Price</th>
                        <th className="px-2 py-2.5 text-right">USD Value</th>
                        <th className="px-2 py-2.5 text-right">Realized PnL</th>
                        <th className="px-2 py-2.5 text-right">Fee</th>
                        <th className="py-2.5 pl-2 pr-4 text-right">Tx</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70 font-mono text-xs tabular-nums">
                      {tokenPnl.trades.length === 0 ? (
                        <tr>
                          <td
                            colSpan={8}
                            className="px-4 py-8 text-center font-sans text-xs text-slate-400"
                          >
                            {holdingQty > 0
                              ? `Wallet holds ${formatTokenQty(holdingQty)} ${symbol} (~$${holdingValueUsd.toFixed(
                                  2
                                )}), but its swap occurred outside the most recent ${tokenPnl.scannedTxCount} wallet transactions.`
                              : `No swap or transfer transactions found for ${symbol} in your latest ${tokenPnl.scannedTxCount} wallet transactions.`}
                          </td>
                        </tr>
                      ) : (
                        tokenPnl.trades.map((tr) => {
                          const isBuySide = tr.side === 'buy' || tr.side === 'transfer_in';
                          const sideLabel =
                            tr.side === 'buy'
                              ? 'Buy'
                              : tr.side === 'sell'
                              ? 'Sell'
                              : tr.side === 'transfer_in'
                              ? 'In'
                              : 'Out';
                          return (
                            <tr key={tr.signature} className="h-10 hover:bg-slate-800/30">
                              <td className="py-2 pl-4 pr-2 text-slate-400 whitespace-nowrap">
                                {new Date(tr.timestamp).toLocaleString('en-US', {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </td>
                              <td className="px-2 py-2 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1 font-sans font-semibold ${
                                    isBuySide ? 'text-emerald-400' : 'text-red-400'
                                  }`}
                                >
                                  {isBuySide ? (
                                    <ArrowUpRight className="h-3.5 w-3.5" />
                                  ) : (
                                    <ArrowDownRight className="h-3.5 w-3.5" />
                                  )}
                                  {sideLabel}
                                </span>
                              </td>
                              <td
                                className={`px-2 py-2 text-right whitespace-nowrap ${
                                  isBuySide ? 'text-emerald-300' : 'text-red-300'
                                }`}
                              >
                                {isBuySide ? '+' : '-'}
                                {formatTokenQty(tr.absTokenAmount)}
                              </td>
                              <td className="px-2 py-2 text-right text-slate-200 whitespace-nowrap">
                                {tr.executionPriceUsd ? formatPrice(tr.executionPriceUsd) : '—'}
                              </td>
                              <td className="px-2 py-2 text-right text-slate-100 whitespace-nowrap">
                                ${tr.estimatedUsd >= 1 ? tr.estimatedUsd.toFixed(2) : tr.estimatedUsd.toFixed(4)}
                              </td>
                              <td className="px-2 py-2 text-right whitespace-nowrap">
                                {tr.realizedPnlUsd !== null ? (
                                  <span
                                    className={
                                      tr.realizedPnlUsd >= 0
                                        ? 'font-semibold text-emerald-400'
                                        : 'font-semibold text-red-400'
                                    }
                                  >
                                    {formatSignedUsdValue(tr.realizedPnlUsd)}
                                    {tr.realizedPnlPct !== null && (
                                      <span className="ml-1 text-[10px]">
                                        ({tr.realizedPnlPct >= 0 ? '+' : ''}
                                        {tr.realizedPnlPct.toFixed(1)}%)
                                      </span>
                                    )}
                                  </span>
                                ) : (
                                  <span className="text-slate-500">—</span>
                                )}
                              </td>
                              <td className="px-2 py-2 text-right text-slate-400 whitespace-nowrap">
                                {tr.feeSol.toFixed(5)}
                              </td>
                              <td className="py-2 pl-2 pr-4 text-right whitespace-nowrap">
                                <a
                                  href={tr.explorerUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 font-sans text-[11px] text-slate-400 hover:text-white"
                                >
                                  <span>Solscan</span>
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
};
