import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Eye,
  Globe,
  Infinity as InfinityIcon,
  Minus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  OhlcvCandle,
  OhlcvTimeframe,
  SentimentAnalysisResult,
  SentimentReasonPoint,
  SolanaTokenMarket,
} from '../types/solana';
import { formatCompactUsd, formatPrice, formatSignedPct, getPumpFunChainMeta } from '../utils/solanaWallet';
import { TokenChartPanel } from './TokenChartPanel';
import { DeepMarketInsight } from './DeepMarketInsight';
import { CoinAndLayer1NewsPanel } from './CoinAndLayer1NewsPanel';

interface SentimentPanelViewProps {
  tokens: SolanaTokenMarket[];
  selectedToken: SolanaTokenMarket | null;
  analysis: SentimentAnalysisResult | null;
  analyzing: boolean;
  error: string | null;
  onSelectToken: (token: SolanaTokenMarket) => void;
  onRunAnalysis: (token: SolanaTokenMarket) => void;
}

function normalizeBuyRatioPct(val?: number | null): number {
  const n = Number(val ?? 50);
  if (!Number.isFinite(n)) return 50;
  return n >= 0 && n <= 1 ? n * 100 : n;
}

function buildTokenOptionKey(token: Pick<SolanaTokenMarket, 'mint' | 'chainId'>): string {
  return `${(token.chainId || 'solana').trim().toLowerCase()}::${token.mint.trim().toLowerCase()}`;
}

function formatShortAddress(addr: string): string {
  const clean = addr.trim();
  if (clean.length <= 14) return clean;
  return `${clean.slice(0, 6)}...${clean.slice(-4)}`;
}

function isLikelyContractOrMint(q: string): boolean {
  const s = q.trim();
  return (
    s.length >= 26 ||
    /^0x[0-9a-fA-F]{20,}$/.test(s) ||
    /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s) ||
    /^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{32,}$/.test(s) ||
    s.includes('::')
  );
}

function getSentimentColorClass(label?: SentimentAnalysisResult['sentimentLabel']): string {
  switch (label) {
    case 'Strong Bullish':
    case 'Bullish':
      return 'text-emerald-400';
    case 'Bearish':
    case 'Sell Pressure':
      return 'text-red-400';
    default:
      return 'text-amber-400';
  }
}

function deriveClientSentimentReasons(
  analysis: SentimentAnalysisResult,
  token: SolanaTokenMarket | null
): SentimentReasonPoint[] {
  const m = analysis.metricsSnapshot;
  const volRatio = m?.volumeSpikeRatio ?? token?.volumeSpikeRatio ?? 1;
  const buyRatio = normalizeBuyRatioPct(m?.buyRatio1h ?? token?.buyRatio1h ?? 50);
  const chg1h = m?.priceChange1h ?? token?.priceChange1h ?? 0;
  const liq = m?.liquidityUsd ?? token?.liquidityUsd ?? 0;

  const reasons: SentimentReasonPoint[] = [];

  if (volRatio >= 1.8) {
    reasons.push({
      title:
        buyRatio >= 50
          ? `Bullish as volume surges ${volRatio.toFixed(1)}x`
          : `Caution on ${volRatio.toFixed(1)}x sell-volume spike`,
      detail: analysis.volumeDriver,
      impact: buyRatio >= 50 ? 'bullish' : 'bearish',
      metricTag: `Vol ${volRatio.toFixed(1)}x`,
    });
  } else {
    reasons.push({
      title: `5m volume remains muted (${volRatio.toFixed(1)}x)`,
      detail: analysis.volumeDriver,
      impact: 'neutral',
      metricTag: `Vol ${volRatio.toFixed(1)}x`,
    });
  }

  reasons.push({
    title:
      buyRatio >= 55
        ? `Bullish on ${buyRatio.toFixed(1)}% buy-order dominance`
        : buyRatio <= 45
        ? `Bearish on ${(100 - buyRatio).toFixed(1)}% sell pressure`
        : `Balanced order flow (${buyRatio.toFixed(1)}% buy)`,
    detail: analysis.orderFlowInsight,
    impact: buyRatio >= 55 ? 'bullish' : buyRatio <= 45 ? 'bearish' : 'neutral',
    metricTag: `Buy ${buyRatio.toFixed(0)}%`,
  });

  reasons.push({
    title:
      chg1h >= 2
        ? `Positive 1h price momentum (${formatSignedPct(chg1h)})`
        : chg1h <= -2
        ? `Bearish 1h price pullback (${formatSignedPct(chg1h)})`
        : `1h price consolidating (${formatSignedPct(chg1h)})`,
    detail:
      chg1h >= 2
        ? 'Price is moving consistently higher in line with active DEX demand.'
        : chg1h <= -2
        ? 'Short-term pullback is holding back bullish trend continuation.'
        : 'Price is holding in a consolidation range awaiting the next volume catalyst.',
    impact: chg1h >= 2 ? 'bullish' : chg1h <= -2 ? 'bearish' : 'neutral',
    metricTag: `1h ${formatSignedPct(chg1h)}`,
  });

  if (liq > 0) {
    reasons.push({
      title:
        liq >= 100_000
          ? `Adequate pool liquidity (${formatCompactUsd(liq)})`
          : `Slippage risk on limited liquidity (${formatCompactUsd(liq)})`,
      detail:
        analysis.riskFactors[0] ??
        'Liquidity depth governs entry and exit execution stability.',
      impact: liq >= 100_000 ? 'bullish' : 'bearish',
      metricTag: `Liq ${formatCompactUsd(liq)}`,
    });
  }

  return reasons;
}

const STORAGE_SENTIMENT_HISTORY_KEY = 'solscope_sentiment_history_v1';

interface PersistedAiSentimentSnapshot {
  analyzedAt: string;
  timestampMs: number;
  score: number;
  label: SentimentAnalysisResult['sentimentLabel'];
  buyRatio1h?: number;
  volumeSpikeRatio?: number;
}

interface SentimentTrendChartPoint {
  key: string;
  timestampMs: number;
  timeLabel: string;
  fullTimeLabel: string;
  onChainScore: number;
  aiScore: number | null;
  aiLabel?: SentimentAnalysisResult['sentimentLabel'];
  priceUsd: number;
  rsi14: number;
}

function readPersistedSentimentMap(): Record<string, PersistedAiSentimentSnapshot[]> {
  try {
    const raw = localStorage.getItem(STORAGE_SENTIMENT_HISTORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writePersistedSentimentSnapshot(
  historyKey: string,
  snap: PersistedAiSentimentSnapshot
): Record<string, PersistedAiSentimentSnapshot[]> {
  const map = readPersistedSentimentMap();
  const key = historyKey.trim();
  const existing = Array.isArray(map[key]) ? map[key] : [];
  const deduped = existing.filter((item) => item.analyzedAt !== snap.analyzedAt);
  const nextList = [...deduped, snap]
    .sort((a, b) => a.timestampMs - b.timestampMs)
    .slice(-30);
  const nextMap = { ...map, [key]: nextList };
  try {
    localStorage.setItem(STORAGE_SENTIMENT_HISTORY_KEY, JSON.stringify(nextMap));
  } catch {
    // Ignore quota limits cleanly
  }
  return nextMap;
}

function computeCandleRsiSeries(closes: number[], period = 14): number[] {
  if (closes.length === 0) return [];
  const rsiOut = new Array<number>(closes.length).fill(50);
  let avgGain = 0;
  let avgLoss = 0;

  for (let i = 1; i < closes.length; i++) {
    const delta = closes[i] - closes[i - 1];
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? Math.abs(delta) : 0;

    if (i <= period) {
      avgGain += gain / period;
      avgLoss += loss / period;
      if (i === period) {
        const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
        rsiOut[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + rs);
      } else {
        rsiOut[i] = Math.min(85, Math.max(15, 50 + delta * 100));
      }
    } else {
      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
      if (avgLoss === 0) {
        rsiOut[i] = 100;
      } else {
        const rs = avgGain / avgLoss;
        rsiOut[i] = 100 - 100 / (1 + rs);
      }
    }
  }
  return rsiOut;
}

function computeEmaSeries(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const ema = [values[0]];
  for (let i = 1; i < values.length; i++) {
    ema.push(values[i] * k + ema[i - 1] * (1 - k));
  }
  return ema;
}

function buildOnChainSentimentTrajectory(
  candles: OhlcvCandle[],
  snapshots: PersistedAiSentimentSnapshot[],
  timeframe: OhlcvTimeframe,
  liveBuyRatio?: number
): SentimentTrendChartPoint[] {
  const sortedCandles = [...candles]
    .filter((c) => Number.isFinite(c.timestamp) && Number.isFinite(c.close) && c.close > 0)
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-48);

  if (sortedCandles.length === 0) {
    return snapshots.map((s, idx) => {
      const dt = new Date(s.timestampMs);
      return {
        key: `ai-${s.analyzedAt}-${idx}`,
        timestampMs: s.timestampMs,
        timeLabel: dt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
        fullTimeLabel: dt.toLocaleString('en-US'),
        onChainScore: Math.round(s.score),
        aiScore: Math.round(s.score),
        aiLabel: s.label,
        priceUsd: 0,
        rsi14: 50,
      };
    });
  }

  const closes = sortedCandles.map((c) => c.close);
  const rsis = computeCandleRsiSeries(closes, 14);
  const ema9 = computeEmaSeries(closes, 9);
  const ema21 = computeEmaSeries(closes, 21);
  const avgVol =
    sortedCandles.reduce((sum, c) => sum + (Number.isFinite(c.volume) ? c.volume : 0), 0) /
    Math.max(1, sortedCandles.length);

  const normalizedBuyPct =
    typeof liveBuyRatio === 'number' ? normalizeBuyRatioPct(liveBuyRatio) : undefined;

  const points: SentimentTrendChartPoint[] = sortedCandles.map((c, idx) => {
    const tsMs = c.timestamp > 1e12 ? c.timestamp : c.timestamp * 1000;
    const dt = new Date(tsMs);
    const rsi = rsis[idx] ?? 50;
    const trendPct = ema21[idx] > 0 ? ((ema9[idx] - ema21[idx]) / ema21[idx]) * 100 : 0;
    const barChangePct = c.open > 0 ? ((c.close - c.open) / c.open) * 100 : 0;
    const volRatio = avgVol > 0 ? c.volume / avgVol : 1;
    const signedVolBias =
      Math.min(12, Math.max(-12, (volRatio - 1) * 4)) * (barChangePct >= 0 ? 1 : -1);
    const buyBias =
      idx === sortedCandles.length - 1 && typeof normalizedBuyPct === 'number'
        ? (normalizedBuyPct - 50) * 0.25
        : 0;

    const rawScore =
      50 +
      (rsi - 50) * 0.45 +
      Math.min(18, Math.max(-18, trendPct * 2.2)) +
      Math.min(14, Math.max(-14, barChangePct * 1.4)) +
      signedVolBias +
      buyBias;
    const clampedScore = Math.round(Math.min(98, Math.max(4, rawScore)));

    const timeLabel =
      timeframe === '4h'
        ? dt.toLocaleDateString('en-US', { day: '2-digit', month: 'short' })
        : dt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

    return {
      key: `${tsMs}-${idx}`,
      timestampMs: tsMs,
      timeLabel,
      fullTimeLabel: dt.toLocaleString('en-US'),
      onChainScore: clampedScore,
      aiScore: null,
      priceUsd: c.close,
      rsi14: Math.round(rsi),
    };
  });

  // Match real Gemini AI snapshots onto nearest candle points on the timeline
  for (const snap of snapshots) {
    let bestIdx = -1;
    let bestDiff = Infinity;
    for (let i = 0; i < points.length; i++) {
      const diff = Math.abs(points[i].timestampMs - snap.timestampMs);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      points[bestIdx] = {
        ...points[bestIdx],
        aiScore: Math.round(snap.score),
        aiLabel: snap.label,
      };
    }
  }

  return points;
}

const SENTIMENT_CHART_MARGIN = { top: 10, right: 14, left: 0, bottom: 4 };
const SENTIMENT_AXIS_TICK = { fill: '#94a3b8', fontSize: 11 };

const SentimentTrendTooltip: React.FC<{
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: SentimentTrendChartPoint }>;
}> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;
  const scoreColor =
    pt.onChainScore >= 65
      ? 'text-emerald-400'
      : pt.onChainScore <= 35
      ? 'text-red-400'
      : 'text-amber-300';
  return (
    <div className="rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 shadow-xl text-xs space-y-1">
      <p className="font-mono text-[11px] text-slate-400">{pt.fullTimeLabel}</p>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-300">On-Chain Sentiment Index:</span>
        <span className={`font-mono font-bold tabular-nums ${scoreColor}`}>
          {pt.onChainScore} / 100
        </span>
      </div>
      {pt.aiScore !== null && (
        <div className="flex items-center justify-between gap-4">
          <span className="text-sky-300">Gemini AI Score:</span>
          <span className="font-mono font-bold text-sky-300 tabular-nums">
            {pt.aiScore} / 100 {pt.aiLabel ? `(${pt.aiLabel})` : ''}
          </span>
        </div>
      )}
      {pt.priceUsd > 0 && (
        <div className="flex items-center justify-between gap-4 font-mono text-[11px] text-slate-400 tabular-nums">
          <span>Close: {formatPrice(pt.priceUsd)}</span>
          <span>RSI14: {pt.rsi14}</span>
        </div>
      )}
    </div>
  );
};

export const SentimentPanelView: React.FC<SentimentPanelViewProps> = ({
  tokens,
  selectedToken,
  analysis,
  analyzing,
  error,
  onSelectToken,
  onRunAnalysis,
}) => {
  const active = selectedToken ?? tokens[0] ?? null;
  const [trendTf, setTrendTf] = useState<OhlcvTimeframe>('15m');
  const [trendCandles, setTrendCandles] = useState<OhlcvCandle[]>([]);
  const [trendLoading, setTrendLoading] = useState(false);
  const [trendError, setTrendError] = useState<string | null>(null);
  const [historyByMint, setHistoryByMint] = useState<
    Record<string, PersistedAiSentimentSnapshot[]>
  >(() => readPersistedSentimentMap());

  // Direct Multi-Chain Search (unlimited mint / contract / name / symbol lookup across ALL blockchains)
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<SolanaTokenMarket[]>([]);
  const [searchedQuery, setSearchedQuery] = useState('');
  const [searchPanelOpen, setSearchPanelOpen] = useState(false);
  const [searchChainFilter, setSearchChainFilter] = useState<string>('all');
  const [recentSearchedTokens, setRecentSearchedTokens] = useState<SolanaTokenMarket[]>([]);
  const searchAbortRef = useRef<AbortController | null>(null);

  const rememberSearchedToken = useCallback((tok: SolanaTokenMarket) => {
    const targetKey = buildTokenOptionKey(tok);
    setRecentSearchedTokens((prev) => [
      tok,
      ...prev.filter((item) => buildTokenOptionKey(item) !== targetKey),
    ].slice(0, 16));
  }, []);

  const selectableTokens = useMemo(() => {
    const map = new Map<string, SolanaTokenMarket>();
    if (selectedToken) {
      map.set(buildTokenOptionKey(selectedToken), selectedToken);
    }
    for (const tok of recentSearchedTokens) {
      const k = buildTokenOptionKey(tok);
      if (!map.has(k)) map.set(k, tok);
    }
    for (const tok of tokens) {
      const k = buildTokenOptionKey(tok);
      if (!map.has(k)) map.set(k, tok);
    }
    return Array.from(map.values());
  }, [selectedToken, recentSearchedTokens, tokens]);

  const executeMultiChainSearch = useCallback(
    async (rawInput: string) => {
      const q = rawInput.trim();
      if (!q) {
        setSearchError('Enter a coin name, ticker symbol, or mint/contract address to search.');
        setSearchResults([]);
        setSearchedQuery('');
        setSearchPanelOpen(true);
        return;
      }

      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;

      setSearchLoading(true);
      setSearchError(null);
      setSearchPanelOpen(true);
      setSearchChainFilter('all');

      try {
        const res = await fetch(
          `/api/solana/search?q=${encodeURIComponent(q)}&chain=all&scope=global`,
          { signal: controller.signal, headers: { Accept: 'application/json' } }
        );
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errBody.error || 'Failed to search coins across multi-chain DEXs.');
        }
        const data = (await res.json()) as {
          results?: SolanaTokenMarket[];
          tokens?: SolanaTokenMarket[];
        };
        if (controller.signal.aborted) return;

        const list = Array.isArray(data.results)
          ? data.results
          : Array.isArray(data.tokens)
          ? data.tokens
          : [];

        setSearchResults(list);
        setSearchedQuery(q);

        // If user pasted a direct mint/contract that resolves cleanly to 1 exact coin, select & run immediately
        if (list.length === 1 && isLikelyContractOrMint(q)) {
          rememberSearchedToken(list[0]);
          onRunAnalysis(list[0]);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setSearchError(err instanceof Error ? err.message : 'Multi-chain search failed.');
      } finally {
        if (!controller.signal.aborted) {
          setSearchLoading(false);
        }
      }
    },
    [onRunAnalysis, rememberSearchedToken]
  );

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeMultiChainSearch(searchQuery);
  };

  const handleClearSearch = () => {
    searchAbortRef.current?.abort();
    setSearchQuery('');
    setSearchResults([]);
    setSearchedQuery('');
    setSearchError(null);
    setSearchChainFilter('all');
    setSearchPanelOpen(false);
  };

  const searchChainTabs = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tok of searchResults) {
      const cid = (tok.chainId || 'solana').toLowerCase();
      counts.set(cid, (counts.get(cid) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [searchResults]);

  const filteredSearchResults = useMemo(() => {
    if (searchChainFilter === 'all') return searchResults;
    return searchResults.filter(
      (tok) => (tok.chainId || 'solana').toLowerCase() === searchChainFilter
    );
  }, [searchResults, searchChainFilter]);

  useEffect(() => {
    if (!analysis || !analysis.mint) return;
    const tsMs = Date.parse(analysis.analyzedAt) || Date.now();
    const resolvedKey = buildTokenOptionKey({
      mint: analysis.mint,
      chainId: analysis.chainId || active?.chainId || 'solana',
    });
    const updated = writePersistedSentimentSnapshot(resolvedKey, {
      analyzedAt: analysis.analyzedAt,
      timestampMs: tsMs,
      score: Math.round(analysis.score),
      label: analysis.sentimentLabel,
      buyRatio1h: normalizeBuyRatioPct(analysis.metricsSnapshot?.buyRatio1h),
      volumeSpikeRatio: analysis.metricsSnapshot?.volumeSpikeRatio,
    });
    setHistoryByMint(updated);
  }, [analysis, active?.chainId]);

  const fetchSentimentOhlcv = useCallback(async () => {
    if (!active?.pairAddress) {
      setTrendCandles([]);
      return;
    }
    setTrendLoading(true);
    setTrendError(null);
    try {
      const chainParam = encodeURIComponent(active.chainId || 'solana');
      const res = await fetch(
        `/api/solana/ohlcv/${encodeURIComponent(active.pairAddress)}?tf=${trendTf}&chain=${chainParam}`
      );
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Failed to load historical sentiment data.');
      }
      const data = (await res.json()) as { candles?: OhlcvCandle[] };
      setTrendCandles(Array.isArray(data.candles) ? data.candles : []);
    } catch (err) {
      setTrendError(err instanceof Error ? err.message : 'Failed to load sentiment trend chart.');
    } finally {
      setTrendLoading(false);
    }
  }, [active?.pairAddress, active?.chainId, trendTf]);

  useEffect(() => {
    void fetchSentimentOhlcv();
  }, [fetchSentimentOhlcv]);

  const activeSnapshots = useMemo(() => {
    if (!active?.mint) return [];
    const compositeKey = buildTokenOptionKey(active);
    return historyByMint[compositeKey] ?? historyByMint[active.mint] ?? [];
  }, [active, historyByMint]);

  const sentimentTrendSeries = useMemo(
    () =>
      buildOnChainSentimentTrajectory(
        trendCandles,
        activeSnapshots,
        trendTf,
        active?.buyRatio1h
      ),
    [trendCandles, activeSnapshots, trendTf, active?.buyRatio1h]
  );

  const trendStats = useMemo(() => {
    if (sentimentTrendSeries.length === 0) {
      return { latest: 50, delta: 0, min: 50, max: 50 };
    }
    const latest = sentimentTrendSeries[sentimentTrendSeries.length - 1].onChainScore;
    const first = sentimentTrendSeries[0].onChainScore;
    const scores = sentimentTrendSeries.map((p) => p.onChainScore);
    return {
      latest,
      delta: latest - first,
      min: Math.min(...scores),
      max: Math.max(...scores),
    };
  }, [sentimentTrendSeries]);

  const renderSentimentTooltip = useCallback(
    (props: { active?: boolean; payload?: ReadonlyArray<{ payload?: SentimentTrendChartPoint }> }) => (
      <SentimentTrendTooltip active={props.active} payload={props.payload} />
    ),
    []
  );

  const activeChainMeta = active ? getPumpFunChainMeta(active.chainId, active.mint) : null;
  const activeBuyRatioPct = normalizeBuyRatioPct(active?.buyRatio1h);

  return (
    <div className="space-y-6">
      {/* Selector, Direct Multi-Chain Mint/Name Search & Trigger Header */}
      <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4 sm:p-5 space-y-4 overflow-hidden">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between min-w-0">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg font-semibold text-slate-100">
                On-Chain &amp; AI Market Sentiment Analysis
              </h2>
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                <Globe className="h-3 w-3" />
                ALL CHAINS
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-sky-500/35 bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                <InfinityIcon className="h-3 w-3" />
                UNLIMITED
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Works for every coin across all blockchains — paste any mint/contract address or search a coin name directly with unlimited sentiment runs
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto min-w-0">
            <select
              aria-label="Select token for sentiment analysis"
              value={active ? buildTokenOptionKey(active) : ''}
              onChange={(e) => {
                const found = selectableTokens.find(
                  (t) => buildTokenOptionKey(t) === e.target.value
                );
                if (found) onSelectToken(found);
              }}
              className="w-full sm:w-auto sm:max-w-[310px] max-w-full min-w-0 truncate rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 text-xs font-medium text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              {selectableTokens.map((t, idx) => {
                const cm = getPumpFunChainMeta(t.chainId, t.mint);
                return (
                  <option
                    key={`${buildTokenOptionKey(t)}-${idx}`}
                    value={buildTokenOptionKey(t)}
                  >
                    [{cm.shortLabel}] {t.symbol} — {t.name} ({formatPrice(t.priceUsd)})
                  </option>
                );
              })}
            </select>

            <button
              type="button"
              disabled={!active || analyzing}
              onClick={() => active && onRunAnalysis(active)}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {analyzing ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>{analyzing ? 'Analyzing...' : 'Run Sentiment Analysis'}</span>
            </button>
          </div>
        </div>

        {/* Direct Multi-Chain Coin & Mint Search Bar + Search Button */}
        <form
          onSubmit={handleSearchSubmit}
          className="flex flex-col gap-2.5 border-t border-slate-800/80 pt-3.5 sm:flex-row sm:items-center"
        >
          <div className="relative flex-1 min-w-0">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              aria-label="Search any multi-chain coin by name, symbol, or mint address"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Paste mint / contract (Solana, 0x..., Sui, TON, Tron) or search coin name / symbol (e.g. PEPE, BTC, SUI)..."
              className="w-full rounded-lg border border-slate-700/90 bg-[#090D16] py-2.5 pl-9 pr-9 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                aria-label="Clear search query"
                onClick={handleClearSearch}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200 transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={searchLoading}
            className="btn-primary inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {searchLoading ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Search className="h-3.5 w-3.5" />
            )}
            <span>{searchLoading ? 'Searching Chains...' : 'Search Multi-Chain'}</span>
          </button>
        </form>

        {/* Active Selected Coin Multi-Chain Strip */}
        {active && activeChainMeta && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#090D16] px-3 py-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="text-slate-400">Active Target:</span>
              <span className="font-display font-semibold text-slate-100">
                {active.symbol}
              </span>
              <span className="text-slate-400 truncate max-w-[180px]">{active.name}</span>
              <span className="rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                {activeChainMeta.label}
              </span>
              <span className="rounded border border-slate-700 bg-slate-800/70 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-300">
                {active.dexId}
              </span>
            </div>
            <span className="font-mono text-[11px] text-slate-400" title={active.mint}>
              Mint: {formatShortAddress(active.mint)}
            </span>
          </div>
        )}

        {/* Multi-Chain Search Results Drawer */}
        {searchPanelOpen && (
          <div className="rounded-xl border border-slate-700/80 bg-[#090D16] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <Globe className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                <span className="text-xs font-semibold text-slate-100">
                  {searchLoading
                    ? `Searching all blockchains for "${searchQuery.trim()}"...`
                    : searchedQuery
                    ? `Multi-Chain Matches for "${searchedQuery}"`
                    : 'Multi-Chain Search'}
                </span>
                {!searchLoading && searchResults.length > 0 && (
                  <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                    {filteredSearchResults.length} / {searchResults.length} pairs ·{' '}
                    {searchChainTabs.length} chain{searchChainTabs.length === 1 ? '' : 's'}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSearchPanelOpen(false)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800 transition-colors"
              >
                <X className="h-3 w-3" />
                <span>Hide</span>
              </button>
            </div>

            {searchError && (
              <div
                role="alert"
                className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200"
              >
                {searchError}
              </div>
            )}

            {/* Chain Filter Bar across matched multi-chain pairs */}
            {!searchLoading && searchChainTabs.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSearchChainFilter('all')}
                  className={`rounded-md border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                    searchChainFilter === 'all'
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 font-semibold'
                      : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  All Chains ({searchResults.length})
                </button>
                {searchChainTabs.map(([cid, count]) => {
                  const meta = getPumpFunChainMeta(cid);
                  const isActive = searchChainFilter === cid;
                  return (
                    <button
                      key={cid}
                      type="button"
                      onClick={() => setSearchChainFilter(cid)}
                      className={`rounded-md border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                        isActive
                          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 font-semibold'
                          : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {meta.shortLabel} ({count})
                    </button>
                  );
                })}
              </div>
            )}

            {searchLoading ? (
              <div className="space-y-2 py-1">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-12 w-full rounded-lg bg-slate-800/60 animate-pulse"
                  />
                ))}
              </div>
            ) : filteredSearchResults.length === 0 ? (
              <div className="rounded-lg border border-slate-800/80 bg-[#0F1623] px-4 py-6 text-center text-xs text-slate-400">
                {searchError
                  ? 'Please refine your search query and try again.'
                  : 'No multi-chain DEX pairs found for that query. Try a coin ticker (e.g. BTC, ETH, SOL, PEPE) or full contract/mint address.'}
              </div>
            ) : (
              <div className="max-h-[320px] space-y-2 overflow-y-auto pr-1">
                {filteredSearchResults.map((tok, idx) => {
                  const cm = getPumpFunChainMeta(tok.chainId, tok.mint);
                  const buyPct = normalizeBuyRatioPct(tok.buyRatio1h);
                  const isSelected =
                    active &&
                    buildTokenOptionKey(active) === buildTokenOptionKey(tok);
                  return (
                    <div
                      key={`${buildTokenOptionKey(tok)}-${tok.pairAddress}-${idx}`}
                      className={`flex flex-col gap-2.5 rounded-lg border p-3 transition-colors sm:flex-row sm:items-center sm:justify-between ${
                        isSelected
                          ? 'border-emerald-500/50 bg-emerald-500/10'
                          : 'border-slate-800 bg-[#0F1623] hover:border-slate-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          rememberSearchedToken(tok);
                          onSelectToken(tok);
                        }}
                        className="min-w-0 flex-1 text-left space-y-1"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-sm font-semibold text-slate-100">
                            {tok.symbol}
                          </span>
                          <span className="text-xs text-slate-400 truncate max-w-[180px]">
                            {tok.name}
                          </span>
                          <span className="rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                            {cm.shortLabel}
                          </span>
                          <span className="rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-300">
                            {tok.dexId}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-slate-400 tabular-nums">
                          <span className="text-slate-200 font-semibold">
                            {formatPrice(tok.priceUsd)}
                          </span>
                          <span
                            className={
                              tok.priceChange1h >= 0 ? 'text-emerald-400' : 'text-red-400'
                            }
                          >
                            1h {formatSignedPct(tok.priceChange1h)}
                          </span>
                          <span>Liq {formatCompactUsd(tok.liquidityUsd)}</span>
                          <span>Vol 24h {formatCompactUsd(tok.volume24h)}</span>
                          <span
                            className={
                              buyPct >= 50 ? 'text-emerald-300' : 'text-rose-300'
                            }
                          >
                            Buy {buyPct.toFixed(0)}%
                          </span>
                          <span className="text-slate-500" title={tok.mint}>
                            {formatShortAddress(tok.mint)}
                          </span>
                        </div>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            rememberSearchedToken(tok);
                            onSelectToken(tok);
                          }}
                          className="rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-800 transition-colors"
                        >
                          Select
                        </button>
                        <button
                          type="button"
                          disabled={analyzing}
                          onClick={() => {
                            rememberSearchedToken(tok);
                            onRunAnalysis(tok);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-[11px] font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors whitespace-nowrap"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>Analyze Sentiment</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Live Quantitative Telemetry for Selected Token */}
      {active && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
            <p className="text-xs text-slate-400">{active.symbol} Price</p>
            <p className="mt-1 font-mono text-xl font-bold text-slate-50 tabular-nums">
              {formatPrice(active.priceUsd)}
            </p>
            <p
              className={`mt-1 inline-flex items-center gap-1 font-mono text-xs tabular-nums ${
                active.priceChange1h >= 0 ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {active.priceChange1h >= 0 ? (
                <ArrowUpRight className="h-3.5 w-3.5" />
              ) : (
                <ArrowDownRight className="h-3.5 w-3.5" />
              )}
              {formatSignedPct(active.priceChange1h)} (1h)
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
            <p className="text-xs text-slate-400">Order Flow Dominance (1h)</p>
            <p
              className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                activeBuyRatioPct >= 50 ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {activeBuyRatioPct.toFixed(1)}% Buy
            </p>
            <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
              {active.txns1hBuys} buys · {active.txns1hSells} sells
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
            <p className="text-xs text-slate-400">5m Volume Velocity</p>
            <p
              className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                active.volumeSpikeRatio >= 2 ? 'text-amber-400' : 'text-slate-50'
              }`}
            >
              {active.volumeSpikeRatio.toFixed(2)}x
            </p>
            <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
              5m Vol: {formatCompactUsd(active.volume5m)}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
            <p className="text-xs text-slate-400">24h Vol / Liquidity Ratio</p>
            <p className="mt-1 font-mono text-xl font-bold text-slate-50 tabular-nums">
              {active.liquidityUsd > 0
                ? `${(active.volume24h / active.liquidityUsd).toFixed(2)}x`
                : '—'}
            </p>
            <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
              Liquidity: {formatCompactUsd(active.liquidityUsd)}
            </p>
          </div>
        </div>
      )}

      {active && (
        <TokenChartPanel
          mint={active.mint}
          pairAddress={active.pairAddress}
          chainId={active.chainId}
          symbol={active.symbol}
          name={active.name}
          currentPrice={active.priceUsd}
          dexUrl={active.url}
          target50Price={active.priceUsd * 1.5}
          target2xPrice={active.priceUsd * 2}
          height={250}
        />
      )}

      {/* Historical Sentiment Score Fluctuation Chart */}
      {active && (
        <section className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4">
          <div className="flex flex-col gap-3 border-b border-slate-800 pb-3.5 lg:flex-row lg:items-start lg:justify-between">
            <div className="w-full min-w-0 lg:flex-1">
              <div className="flex items-start gap-2">
                <Activity className="mt-0.5 h-4 w-4 text-emerald-400 shrink-0" />
                <h3 className="font-display text-sm font-semibold leading-snug text-slate-100 text-balance">
                  {active.symbol} Sentiment Score Trend ({getPumpFunChainMeta(active.chainId, active.mint).shortLabel})
                </h3>
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                Fluctuation of on-chain sentiment index (RSI, EMA-9/21 &amp; volume pressure) alongside Gemini AI snapshot markers over time
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1">
                {(
                  [
                    { id: '15m', label: '15m' },
                    { id: '1h', label: '1h' },
                    { id: '4h', label: '4h' },
                  ] as const
                ).map((tfOpt) => (
                  <button
                    key={tfOpt.id}
                    type="button"
                    onClick={() => setTrendTf(tfOpt.id)}
                    className={`rounded-md px-2.5 py-1 font-mono text-xs font-medium transition-colors whitespace-nowrap ${
                      trendTf === tfOpt.id
                        ? 'bg-slate-800 text-slate-50'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tfOpt.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void fetchSentimentOhlcv()}
                disabled={trendLoading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${trendLoading ? 'animate-spin' : ''}`} />
                <span>Refresh Trend</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-800/90 bg-[#090D16] px-3.5 py-2.5">
              <p className="text-[11px] text-slate-400">Latest Sentiment Score</p>
              <p
                className={`mt-0.5 font-mono text-base font-bold tabular-nums ${
                  trendStats.latest >= 65
                    ? 'text-emerald-400'
                    : trendStats.latest <= 35
                    ? 'text-red-400'
                    : 'text-amber-300'
                }`}
              >
                {trendStats.latest} / 100
              </p>
            </div>
            <div className="rounded-lg border border-slate-800/90 bg-[#090D16] px-3.5 py-2.5">
              <p className="text-[11px] text-slate-400">Period Delta</p>
              <p
                className={`mt-0.5 font-mono text-base font-bold tabular-nums ${
                  trendStats.delta >= 0 ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {trendStats.delta >= 0 ? '+' : ''}
                {trendStats.delta} pts
              </p>
            </div>
            <div className="rounded-lg border border-slate-800/90 bg-[#090D16] px-3.5 py-2.5">
              <p className="text-[11px] text-slate-400">Min – Max Range</p>
              <p className="mt-0.5 font-mono text-base font-bold text-slate-100 tabular-nums">
                {trendStats.min} – {trendStats.max}
              </p>
            </div>
            <div className="rounded-lg border border-slate-800/90 bg-[#090D16] px-3.5 py-2.5">
              <p className="text-[11px] text-slate-400">Saved AI Snapshots</p>
              <p className="mt-0.5 font-mono text-base font-bold text-sky-300 tabular-nums">
                {activeSnapshots.length} runs
              </p>
            </div>
          </div>

          {trendError && (
            <div
              role="alert"
              className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200"
            >
              {trendError}
            </div>
          )}

          {trendLoading && sentimentTrendSeries.length === 0 ? (
            <div className="h-[220px] w-full rounded-lg border border-slate-800/80 bg-[#090D16] animate-pulse" />
          ) : sentimentTrendSeries.length === 0 ? (
            <div className="rounded-lg border border-slate-800/80 bg-[#090D16] px-5 py-10 text-center text-xs text-slate-400">
              Not enough historical candle data or AI snapshots yet to display {active.symbol} sentiment trend.
            </div>
          ) : (
            <div className="h-[240px] w-full rounded-lg border border-slate-800/80 bg-[#090D16] pt-3 pr-3 pb-2 pl-1">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
                <ComposedChart data={sentimentTrendSeries} margin={SENTIMENT_CHART_MARGIN}>
                  <defs>
                    <linearGradient id="sentimentScoreFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis
                    dataKey="timeLabel"
                    stroke="#94a3b8"
                    tick={SENTIMENT_AXIS_TICK}
                    axisLine={{ stroke: '#1e293b' }}
                    tickLine={false}
                    minTickGap={22}
                  />
                  <YAxis
                    domain={[0, 100]}
                    ticks={[20, 35, 50, 65, 80]}
                    stroke="#94a3b8"
                    tick={SENTIMENT_AXIS_TICK}
                    axisLine={false}
                    tickLine={false}
                    width={36}
                  />
                  <ReferenceLine y={65} stroke="#10b981" strokeDasharray="3 3" strokeOpacity={0.45} />
                  <ReferenceLine y={50} stroke="#64748b" strokeDasharray="2 2" strokeOpacity={0.5} />
                  <ReferenceLine y={35} stroke="#ef4444" strokeDasharray="3 3" strokeOpacity={0.45} />
                  <Tooltip content={renderSentimentTooltip} />
                  <Area
                    type="monotone"
                    dataKey="onChainScore"
                    stroke="#10b981"
                    strokeWidth={2}
                    fill="url(#sentimentScoreFill)"
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="aiScore"
                    stroke="#38bdf8"
                    strokeWidth={2}
                    dot={{ r: 4, fill: '#38bdf8', stroke: '#090D16', strokeWidth: 1.5 }}
                    connectNulls
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <div className="flex flex-wrap items-center gap-3 font-mono">
              <span className="inline-flex items-center gap-1.5 text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                On-Chain Score (0–100)
              </span>
              <span className="inline-flex items-center gap-1.5 text-sky-300">
                <span className="h-2 w-2 rounded-full bg-sky-400" />
                Gemini AI Snapshots ({activeSnapshots.length})
              </span>
            </div>
            <span className="font-mono text-[11px] text-slate-500">
              Zones: &ge;65 Bullish · 35–65 Neutral · &le;35 Bearish
            </span>
          </div>
        </section>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <div>
            <p className="font-semibold text-red-300">Sentiment Analysis Failed</p>
            <p className="mt-0.5 leading-relaxed">{error}</p>
          </div>
        </div>
      )}

      {/* AI Sentiment Output */}
      {analyzing ? (
        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-8 space-y-4">
          <div className="flex items-center gap-3 text-sm font-medium text-emerald-400">
            <RefreshCw className="h-4 w-4 animate-spin" />
            <span>Computing order flow metrics &amp; synthesizing market sentiment for {active?.symbol}...</span>
          </div>
          <div className="space-y-2.5">
            <div className="h-4 w-3/4 rounded bg-slate-800/70" />
            <div className="h-4 w-full rounded bg-slate-800/50" />
            <div className="h-4 w-5/6 rounded bg-slate-800/50" />
          </div>
        </div>
      ) : analysis ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Verdict & Summary */}
          <div className="lg:col-span-7 min-w-0 overflow-hidden rounded-xl border border-slate-800 bg-[#0F1623] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
              <div className="min-w-0">
                <p className="text-xs text-slate-400">
                  Sentiment Verdict ·{' '}
                  <span translate="no" className="notranslate">
                    {analysis.symbol}
                  </span>{' '}
                  ·{' '}
                  <span translate="no" className="notranslate font-mono text-emerald-300">
                    {getPumpFunChainMeta(analysis.chainId || active?.chainId, analysis.mint).shortLabel}
                  </span>
                </p>
                <h3
                  className={`mt-1 font-display text-xl sm:text-2xl font-bold ${getSentimentColorClass(
                    analysis.sentimentLabel
                  )}`}
                >
                  {analysis.sentimentLabel}
                </h3>
              </div>

              <div className="text-right">
                <p className="text-xs text-slate-400">Sentiment Index</p>
                <p className="mt-0.5 font-mono text-xl sm:text-2xl font-bold text-slate-50 tabular-nums">
                  {Math.round(analysis.score)}
                  <span className="text-sm font-normal text-slate-500"> / 100</span>
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-300">Market Summary</h4>
              <p className="text-sm leading-relaxed text-slate-200">{analysis.summary}</p>
            </div>

            {/* Visual Key Reasons Breakdown Behind AI Sentiment */}
            {(() => {
              const reasons =
                analysis.keyReasons && analysis.keyReasons.length > 0
                  ? analysis.keyReasons
                  : deriveClientSentimentReasons(analysis, active);
              const bullishCount = reasons.filter((r) => r.impact === 'bullish').length;
              const bearishCount = reasons.filter((r) => r.impact === 'bearish').length;
              const neutralCount = reasons.filter((r) => r.impact === 'neutral').length;
              const total = Math.max(reasons.length, 1);
              const bullPct = (bullishCount / total) * 100;
              const neutralPct = (neutralCount / total) * 100;
              const bearPct = (bearishCount / total) * 100;

              return (
                <div className="space-y-3 border-t border-slate-800/80 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-slate-200">
                      Key Drivers Behind AI Sentiment
                    </h4>
                    <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                      <span className="text-emerald-400 font-semibold">
                        {bullishCount} Bullish
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="text-red-400 font-semibold">
                        {bearishCount} Bearish
                      </span>
                      {neutralCount > 0 && (
                        <>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="text-slate-400">{neutralCount} Neutral</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Driver Proportion Bar */}
                  <div
                    className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800"
                    aria-label={`Sentiment driver ratio: ${bullishCount} bullish, ${neutralCount} neutral, ${bearishCount} bearish`}
                  >
                    {bullPct > 0 && (
                      <div className="bg-emerald-500 transition-all" style={{ width: `${bullPct}%` }} />
                    )}
                    {neutralPct > 0 && (
                      <div className="bg-slate-500 transition-all" style={{ width: `${neutralPct}%` }} />
                    )}
                    {bearPct > 0 && (
                      <div className="bg-red-500 transition-all" style={{ width: `${bearPct}%` }} />
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {reasons.map((reason, idx) => {
                      const isBull = reason.impact === 'bullish';
                      const isBear = reason.impact === 'bearish';
                      return (
                        <div
                          key={`${reason.title}-${idx}`}
                          className={`rounded-lg border bg-[#090D16] p-3 space-y-1.5 ${
                            isBull
                              ? 'border-emerald-500/25'
                              : isBear
                              ? 'border-red-500/25'
                              : 'border-slate-800'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${
                                isBull
                                  ? 'text-emerald-400'
                                  : isBear
                                  ? 'text-red-400'
                                  : 'text-amber-300'
                              }`}
                            >
                              {isBull ? (
                                <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                              ) : isBear ? (
                                <TrendingDown className="h-3.5 w-3.5 shrink-0" />
                              ) : (
                                <Minus className="h-3.5 w-3.5 shrink-0" />
                              )}
                              <span>
                                {isBull ? 'Bullish Factor' : isBear ? 'Bearish Factor' : 'Neutral Factor'}
                              </span>
                            </span>
                            {reason.metricTag && (
                              <span
                                translate="no"
                                className="notranslate font-mono text-[10px] text-slate-300 tabular-nums shrink-0"
                              >
                                {reason.metricTag}
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-slate-100 leading-snug">
                            {reason.title}
                          </p>
                          <p className="text-[11px] leading-relaxed text-slate-400">
                            {reason.detail}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <div className="grid grid-cols-1 gap-4 border-t border-slate-800/80 pt-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                  <BarChart3 className="h-3.5 w-3.5 text-amber-400" />
                  Volume Driver
                </p>
                <p className="text-xs leading-relaxed text-slate-400">
                  {analysis.volumeDriver}
                </p>
              </div>

              <div className="space-y-1.5">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  Order Flow Dynamics
                </p>
                <p className="text-xs leading-relaxed text-slate-400">
                  {analysis.orderFlowInsight}
                </p>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 border-t border-slate-800/70 pt-3">
              Analyzed on {new Date(analysis.analyzedAt).toLocaleString('en-US')} · Sentiment index is informational only and not financial advice.
            </p>
          </div>

          {/* Right Risk & Tactical Watch */}
          <div className="lg:col-span-5 min-w-0 overflow-hidden rounded-xl border border-slate-800 bg-[#0F1623] p-6 space-y-5">
            <div className="space-y-3">
              <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <ShieldAlert className="h-4 w-4 text-red-400" />
                Identified Risk Factors
              </h4>
              <ul className="space-y-2.5 text-xs text-slate-300">
                {analysis.riskFactors.map((risk, idx) => (
                  <li
                    key={idx}
                    className="rounded-lg border border-slate-800/90 bg-[#090D16] px-3.5 py-2.5 leading-relaxed"
                  >
                    {risk}
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2 border-t border-slate-800/80 pt-4">
              <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <Eye className="h-4 w-4 text-emerald-400" />
                Next Tactical Watch
              </h4>
              <p className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3.5 py-3 text-xs leading-relaxed text-slate-200">
                {analysis.tacticalWatch}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-10 text-center space-y-3">
          <Sparkles className="mx-auto h-6 w-6 text-emerald-400" />
          <h3 className="font-display text-base font-semibold text-slate-100">
            Ready to Analyze {active?.symbol ?? 'Token'} Sentiment
          </h3>
          <p className="mx-auto max-w-md text-xs leading-relaxed text-slate-400">
            Click &ldquo;Run Sentiment Analysis&rdquo; above to evaluate buy/sell order imbalances, volume spike velocity, and liquidity risk in real time.
          </p>
        </div>
      )}

      {/* Live Per-Coin & Layer-1 X/Google News & Interest Gauge (1-Hour Auto-Update) */}
      <CoinAndLayer1NewsPanel
        symbol={active?.symbol ?? 'SOL'}
        name={active?.name ?? 'Solana'}
        mint={active?.mint}
        chainId={active?.chainId}
      />

      {/* DeepMarketInsight: AI Correlation Between Twitter/Reddit & Volume Spikes */}
      <DeepMarketInsight selectedToken={active} />
    </div>
  );
};
