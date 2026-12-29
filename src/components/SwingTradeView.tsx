import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  BellOff,
  CheckCircle2,
  Cpu,
  ExternalLink,
  FlaskConical,
  History,
  Layers,
  Maximize2,
  Newspaper,
  Play,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  SwingBacktestParams,
  SwingBacktestResponse,
  SwingBacktestSlMode,
  SwingBacktestTpMode,
  SwingCoinSentimentResponse,
  SwingDirectionFilter,
  SwingFibonacciLevels,
  SwingGoldenPocketAiResponse,
  SwingMtfFibResponse,
  SwingSupportNewsFeedResponse,
  SwingTradeCandidate,
  SwingTradeScannerResponse,
  SwingTradeTimeframe,
  TelegramDetectedChat,
  TelegramStatusResponse,
} from '../types/solana';
import { computeShortTermTrendlines } from '../utils/chartTrendlines';
import { formatCompactUsd, formatPrice, formatSignedPct, getSessionAuthHeaders } from '../utils/solanaWallet';
import { ADAPTIVE_UPDATE_EVENT } from '../utils/adaptiveLearning';
import { evaluateCandidateWithSystemBrain } from '../utils/systemBrain';
import { SwingUltraStrictPanel } from './SwingUltraStrictPanel';

interface SwingTradeViewProps {
  refreshRateSec?: 3 | 5 | 10 | 20;
  isAutoRefreshPaused?: boolean;
  telegramStatus?: TelegramStatusResponse | null;
  onSaveSwingTelegramSettings?: (payload: {
    chatId: string;
    enabled: boolean;
    notifyVolumeSpike: boolean;
    notifyPriceTarget: boolean;
    notifyWhaleRepeat: boolean;
    notifyFollowedWhales: boolean;
    notifyWatchlistPortfolio: boolean;
    notifySwingFibOversold: boolean;
    swingTimeframe: SwingTradeTimeframe;
    swingStochOversoldThreshold: number;
    swingRsiOversoldThreshold: number;
    swingWatchSymbols: string[];
  }) => Promise<void>;
  onDetectTelegramChats?: () => Promise<TelegramDetectedChat[]>;
  onRefreshTelegramStatus?: () => Promise<void>;
  requestedSubTab?: 'screener' | 'backtest' | 'telegram';
  requestedSymbol?: string;
  onOpenTokenChartModal?: (candidate: SwingTradeCandidate) => void;
}

type SwingSubTab = 'screener' | 'ultra_strict' | 'backtest' | 'telegram';
type SwingFilterMode = 'all' | 'fib_618_786_oversold' | 'oversold' | 'pullback_intact';
type SwingPlatformFilter = 'all' | 'cex_hl' | 'coingecko' | 'dex_verified';
type SwingSortMode = 'score' | 'oversold' | 'volume' | 'platforms';

const PRIORITY_COINS = ['HYPE', 'SUI', 'SOL', 'BTC', 'ONDO'] as const;
const VERIFIED_GEM_CHIPS = ['MONTRA', 'FLOAT', 'STONK'] as const;
const BACKTEST_QUICK_SYMBOLS = ['HYPE', 'SUI', 'SOL', 'BTC', 'ONDO', 'ETH', 'AVAX', 'TAO'] as const;
const SWING_WATCH_UNIVERSE = [
  'HYPE',
  'SUI',
  'SOL',
  'BTC',
  'ONDO',
  'ETH',
  'AVAX',
  'LINK',
  'TAO',
  'ARB',
  'NEAR',
  'INJ',
  'APT',
  'RENDER',
  'MONTRA',
  'FLOAT',
  'STONK',
] as const;

function computeEmaValues(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [];
  let ema = values[0];
  for (let i = 0; i < values.length; i++) {
    ema = i === 0 ? values[0] : values[i] * k + ema * (1 - k);
    out.push(ema);
  }
  return out;
}

function computeRsiValues(closes: number[], period = 14): Array<number | null> {
  const n = closes.length;
  const out: Array<number | null> = new Array(n).fill(null);
  if (n < 4) return out;
  const effPeriod = n >= period + 2 ? period : Math.max(3, Math.floor((n - 1) * 0.6));

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= effPeriod; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) avgGain += diff;
    else avgLoss += Math.abs(diff);
  }
  avgGain /= effPeriod;
  avgLoss /= effPeriod;
  out[effPeriod] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = effPeriod + 1; i < n; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (effPeriod - 1) + gain) / effPeriod;
    avgLoss = (avgLoss * (effPeriod - 1) + loss) / effPeriod;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

function formatSwingPrice(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return '$0.00';
  if (price >= 1000) return `$${price.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  if (price >= 1) return `$${price.toFixed(3)}`;
  return formatPrice(price);
}

export interface SwingFibVisibility {
  f382: boolean;
  f500: boolean;
  f618: boolean;
  f786: boolean;
}

const DEFAULT_FIB_VISIBILITY: SwingFibVisibility = {
  f382: true,
  f500: true,
  f618: true,
  f786: true,
};

export interface MtfFibOverlaySpec {
  tfKey: 'h4' | 'd1' | 'w1';
  label: '4H' | '1D' | '1W';
  color: string;
  fib: SwingFibonacciLevels;
}

interface OverlayZoneBox {
  topPx: number;
  heightPx: number;
}

function normalizeCoinIdentifier(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length >= 24 && /^[A-Za-z0-9]+$/.test(trimmed)) {
    return trimmed;
  }
  return trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function getSwingEntryPrice(candidate: SwingTradeCandidate): number {
  if (
    typeof candidate.recommendedEntryPrice === 'number' &&
    Number.isFinite(candidate.recommendedEntryPrice) &&
    candidate.recommendedEntryPrice > 0
  ) {
    return candidate.recommendedEntryPrice;
  }
  return candidate.fib.inFib618To786 ? candidate.priceUsd : candidate.fib.fib618;
}

function computeAbcWavePoints(
  normalizedCandles: Array<{ time: Time; open: number; high: number; low: number; close: number }>,
  candidate: SwingTradeCandidate
): {
  wavePoints: Array<{ time: Time; value: number }>;
  candleMarkers: SeriesMarker<Time>[];
  waveMarkers: SeriesMarker<Time>[];
  entryPrice: number;
} {
  const entryPrice = getSwingEntryPrice(candidate);
  const isShort = candidate.direction === 'SHORT';
  if (normalizedCandles.length < 6) {
    return { wavePoints: [], candleMarkers: [], waveMarkers: [], entryPrice };
  }

  const lastIdx = normalizedCandles.length - 1;
  const lastCandle = normalizedCandles[lastIdx];
  const lastTime = Number(lastCandle.time);
  const prevTime = Number(normalizedCandles[Math.max(0, lastIdx - 1)].time);
  const stepSec = Math.max(60, lastTime - prevTime || 14400);
  const spotPrice = candidate.priceUsd > 0 ? candidate.priceUsd : lastCandle.close;

  // Anchor High and Low to candles matching candidate's swing High & Low
  let highIdx = 0;
  let maxHigh = -Infinity;
  let lowIdx = 0;
  let minLow = Infinity;
  for (let i = 0; i < normalizedCandles.length; i++) {
    if (normalizedCandles[i].high > maxHigh) {
      maxHigh = normalizedCandles[i].high;
      highIdx = i;
    }
    if (normalizedCandles[i].low < minLow) {
      minLow = normalizedCandles[i].low;
      lowIdx = i;
    }
  }
  const highPrice = normalizedCandles[highIdx].high;
  const lowPrice = normalizedCandles[lowIdx].low;
  const swingSpan = Math.max(1e-12, highPrice - lowPrice);

  const nearEntry = Math.abs(spotPrice - entryPrice) / Math.max(1e-12, entryPrice) <= 0.015;
  const isEntryAtSpot =
    candidate.entryActionStatus === 'ENTRY_NOW' || candidate.fib.inFib618To786 || nearEntry;

  const rawPoints: Array<{ time: Time; value: number }> = [];
  const candleMarkers: SeriesMarker<Time>[] = [];
  const waveMarkers: SeriesMarker<Time>[] = [];

  if (isShort) {
    // Check if there was a meaningful drop AFTER global highIdx when lowIdx came earlier in the window
    let postHighLowIdx = -1;
    let postHighMinLow = Infinity;
    if (lowIdx < highIdx && highIdx < lastIdx - 2) {
      for (let i = highIdx + 1; i < lastIdx; i++) {
        if (normalizedCandles[i].low < postHighMinLow) {
          postHighMinLow = normalizedCandles[i].low;
          postHighLowIdx = i;
        }
      }
    }
    const hasPostHighImpulse =
      postHighLowIdx > highIdx && highPrice - postHighMinLow >= swingSpan * 0.35;

    if (highIdx <= lowIdx) {
      // Standard High -> Low bearish impulse
      if (highIdx < lowIdx) {
        rawPoints.push({ time: normalizedCandles[highIdx].time, value: highPrice });
        candleMarkers.push({
          time: normalizedCandles[highIdx].time,
          position: 'aboveBar',
          color: '#94a3b8',
          shape: 'circle',
          text: `High ${formatSwingPrice(highPrice)}`,
        });
      }
      rawPoints.push({ time: normalizedCandles[lowIdx].time, value: lowPrice });
      candleMarkers.push({
        time: normalizedCandles[lowIdx].time,
        position: 'belowBar',
        color: '#e2e8f0',
        shape: 'arrowUp',
        text: `A · Low ${formatSwingPrice(lowPrice)}`,
      });
    } else if (hasPostHighImpulse) {
      // Low came early in window, followed by peak at highIdx, then sell-off to postHighLowIdx
      rawPoints.push({ time: normalizedCandles[highIdx].time, value: highPrice });
      candleMarkers.push({
        time: normalizedCandles[highIdx].time,
        position: 'aboveBar',
        color: '#94a3b8',
        shape: 'circle',
        text: `High ${formatSwingPrice(highPrice)}`,
      });
      rawPoints.push({ time: normalizedCandles[postHighLowIdx].time, value: postHighMinLow });
      candleMarkers.push({
        time: normalizedCandles[postHighLowIdx].time,
        position: 'belowBar',
        color: '#e2e8f0',
        shape: 'arrowUp',
        text: `A · Low ${formatSwingPrice(postHighMinLow)}`,
      });
    } else {
      // Manual Short during ascending leg: Low -> High first
      rawPoints.push({ time: normalizedCandles[lowIdx].time, value: lowPrice });
      candleMarkers.push({
        time: normalizedCandles[lowIdx].time,
        position: 'belowBar',
        color: '#94a3b8',
        shape: 'circle',
        text: `Low ${formatSwingPrice(lowPrice)}`,
      });
      rawPoints.push({ time: normalizedCandles[highIdx].time, value: highPrice });
      candleMarkers.push({
        time: normalizedCandles[highIdx].time,
        position: 'aboveBar',
        color: '#e2e8f0',
        shape: 'arrowDown',
        text: `A · High ${formatSwingPrice(highPrice)}`,
      });
    }

    const lastPivotIdx = hasPostHighImpulse ? postHighLowIdx : Math.max(highIdx, lowIdx);
    if (isEntryAtSpot) {
      rawPoints.push({ time: lastCandle.time, value: entryPrice });
      if (lastPivotIdx !== lastIdx) {
        candleMarkers.push({
          time: lastCandle.time,
          position: 'aboveBar',
          color: '#fb7185',
          shape: 'arrowDown',
          text: `B · SHORT ${formatSwingPrice(entryPrice)}`,
        });
      }
    } else {
      if (lastPivotIdx < lastIdx) {
        rawPoints.push({ time: lastCandle.time, value: spotPrice });
      }
      const bTimeProj = (lastTime + stepSec * 4) as Time;
      rawPoints.push({ time: bTimeProj, value: entryPrice });
      candleMarkers.push({
        time: lastCandle.time,
        position: 'aboveBar',
        color: '#facc15',
        shape: 'circle',
        text: `Queue Short ${formatSwingPrice(entryPrice)}`,
      });
      waveMarkers.push({
        time: bTimeProj,
        position: 'aboveBar',
        color: '#fb7185',
        shape: 'arrowDown',
        text: `B · LIMIT SHORT ${formatSwingPrice(entryPrice)}`,
      });
    }
  } else {
    // LONG (Low -> High retracement): check if a recovery impulse happened AFTER lowIdx when highIdx came early
    let postLowHighIdx = -1;
    let postLowMaxHigh = -Infinity;
    if (highIdx < lowIdx && lowIdx < lastIdx - 2) {
      for (let i = lowIdx + 1; i < lastIdx; i++) {
        if (normalizedCandles[i].high > postLowMaxHigh) {
          postLowMaxHigh = normalizedCandles[i].high;
          postLowHighIdx = i;
        }
      }
    }
    const hasPostLowImpulse =
      postLowHighIdx > lowIdx && postLowMaxHigh - lowPrice >= swingSpan * 0.35;

    if (lowIdx <= highIdx) {
      // Standard Low -> High bullish impulse
      if (lowIdx < highIdx) {
        rawPoints.push({ time: normalizedCandles[lowIdx].time, value: lowPrice });
        candleMarkers.push({
          time: normalizedCandles[lowIdx].time,
          position: 'belowBar',
          color: '#94a3b8',
          shape: 'circle',
          text: `Low ${formatSwingPrice(lowPrice)}`,
        });
      }
      rawPoints.push({ time: normalizedCandles[highIdx].time, value: highPrice });
      candleMarkers.push({
        time: normalizedCandles[highIdx].time,
        position: 'aboveBar',
        color: '#e2e8f0',
        shape: 'arrowDown',
        text: `A · High ${formatSwingPrice(highPrice)}`,
      });
    } else if (hasPostLowImpulse) {
      // High came early in window (e.g. HYPE 4h), bottomed at lowIdx, rallied to postLowHighIdx, now pulling back
      rawPoints.push({ time: normalizedCandles[lowIdx].time, value: lowPrice });
      candleMarkers.push({
        time: normalizedCandles[lowIdx].time,
        position: 'belowBar',
        color: '#94a3b8',
        shape: 'circle',
        text: `Low ${formatSwingPrice(lowPrice)}`,
      });
      rawPoints.push({ time: normalizedCandles[postLowHighIdx].time, value: postLowMaxHigh });
      candleMarkers.push({
        time: normalizedCandles[postLowHighIdx].time,
        position: 'aboveBar',
        color: '#e2e8f0',
        shape: 'arrowDown',
        text: `A · Peak ${formatSwingPrice(postLowMaxHigh)}`,
      });
    } else {
      // Descending leg (still near swingLow): trace High -> Low cleanly
      rawPoints.push({ time: normalizedCandles[highIdx].time, value: highPrice });
      candleMarkers.push({
        time: normalizedCandles[highIdx].time,
        position: 'aboveBar',
        color: '#94a3b8',
        shape: 'circle',
        text: `High ${formatSwingPrice(highPrice)}`,
      });
      rawPoints.push({ time: normalizedCandles[lowIdx].time, value: lowPrice });
      candleMarkers.push({
        time: normalizedCandles[lowIdx].time,
        position: 'belowBar',
        color: '#e2e8f0',
        shape: 'arrowUp',
        text: `A · Low ${formatSwingPrice(lowPrice)}`,
      });
    }

    const lastPivotIdx = hasPostLowImpulse ? postLowHighIdx : Math.max(highIdx, lowIdx);
    if (isEntryAtSpot) {
      rawPoints.push({ time: lastCandle.time, value: entryPrice });
      if (lastPivotIdx !== lastIdx) {
        candleMarkers.push({
          time: lastCandle.time,
          position: 'belowBar',
          color: '#10b981',
          shape: 'arrowUp',
          text: `B · ENTRY ${formatSwingPrice(entryPrice)}`,
        });
      }
    } else {
      if (lastPivotIdx < lastIdx) {
        rawPoints.push({ time: lastCandle.time, value: spotPrice });
      }
      const bTimeProj = (lastTime + stepSec * 4) as Time;
      rawPoints.push({ time: bTimeProj, value: entryPrice });
      candleMarkers.push({
        time: lastCandle.time,
        position: 'belowBar',
        color: '#facc15',
        shape: 'circle',
        text: `Queue Entry ${formatSwingPrice(entryPrice)}`,
      });
      waveMarkers.push({
        time: bTimeProj,
        position: 'belowBar',
        color: '#10b981',
        shape: 'arrowUp',
        text: `B · LIMIT BUY ${formatSwingPrice(entryPrice)}`,
      });
    }
  }

  // Project C target smoothly ahead of B
  const lastRawTime = Number(rawPoints[rawPoints.length - 1]?.time ?? lastTime);
  const cTime = (Math.max(lastTime + stepSec * 8, lastRawTime + stepSec * 6)) as Time;
  rawPoints.push({ time: cTime, value: candidate.target1Price });

  // Deduplicate / enforce strictly increasing timestamps for Lightweight Charts LineSeries
  const wavePoints: Array<{ time: Time; value: number }> = [];
  let prevTs = -1;
  for (const pt of rawPoints) {
    const ts = Number(pt.time);
    const safeTs = ts <= prevTs ? prevTs + stepSec : ts;
    prevTs = safeTs;
    wavePoints.push({ time: safeTs as Time, value: pt.value });
  }

  const finalWavePt = wavePoints[wavePoints.length - 1];
  if (finalWavePt) {
    waveMarkers.push({
      time: finalWavePt.time,
      position: isShort ? 'belowBar' : 'aboveBar',
      color: '#c084fc',
      shape: 'circle',
      text: `C · TP ${formatSwingPrice(candidate.target1Price)}`,
    });
  }

  // Optional Reversal Pivot Marker (strictly sorted & non-colliding with A/B candle markers)
  const rev = candidate.reversalAnalysis;
  if (rev?.reversalPivotTimestamp) {
    const revSec = Math.floor(rev.reversalPivotTimestamp / 1000);
    const matchingCandle = normalizedCandles.reduce((best, cur) =>
      Math.abs(Number(cur.time) - revSec) < Math.abs(Number(best.time) - revSec) ? cur : best
    );
    const revTime = matchingCandle.time;
    const collides = candleMarkers.some((m) => Number(m.time) === Number(revTime));
    if (
      !collides &&
      rev.isReversalConfirmed &&
      (rev.phase === 'BEARISH_TO_BULLISH_CONFIRMED' || rev.phase === 'BULLISH_TO_BEARISH_CONFIRMED')
    ) {
      candleMarkers.push({
        time: revTime,
        position: rev.phase === 'BEARISH_TO_BULLISH_CONFIRMED' ? 'belowBar' : 'aboveBar',
        color: rev.phase === 'BEARISH_TO_BULLISH_CONFIRMED' ? '#38bdf8' : '#f472b6',
        shape: rev.phase === 'BEARISH_TO_BULLISH_CONFIRMED' ? 'arrowUp' : 'arrowDown',
        text:
          rev.phase === 'BEARISH_TO_BULLISH_CONFIRMED'
            ? `REV↑ HL ${formatSwingPrice(rev.reversalPivotPrice)}`
            : `REV↓ LH ${formatSwingPrice(rev.reversalPivotPrice)}`,
      });
    }
  }
  candleMarkers.sort((a, b) => Number(a.time) - Number(b.time));

  return { wavePoints, candleMarkers, waveMarkers, entryPrice };
}

const SwingFibStochChart: React.FC<{
  candidate: SwingTradeCandidate;
  height?: number;
  fibVisibility?: SwingFibVisibility;
  mtfOverlays?: MtfFibOverlaySpec[];
  showSideFibGrid?: boolean;
  showRsiOverlay?: boolean;
  showAutoTrendlines?: boolean;
}> = ({
  candidate,
  height = 430,
  fibVisibility = DEFAULT_FIB_VISIBILITY,
  mtfOverlays = [],
  showSideFibGrid = true,
  showRsiOverlay = false,
  showAutoTrendlines = true,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const ema50SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema200SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const waveSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const rsiOverlaySeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const trendHighSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const trendLowSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const stochKSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const stochDSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const candleMarkersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const waveMarkersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);

  const [zoneBoxes, setZoneBoxes] = useState<{
    targetBox: OverlayZoneBox | null;
    entryBox: OverlayZoneBox | null;
    entryLineTopPx: number | null;
    fib618TopPx: number | null;
    fib786TopPx: number | null;
  }>({
    targetBox: null,
    entryBox: null,
    entryLineTopPx: null,
    fib618TopPx: null,
    fib786TopPx: null,
  });

  const latestCandidateRef = useRef<SwingTradeCandidate>(candidate);
  latestCandidateRef.current = candidate;

  const syncZoneBoxes = useCallback(() => {
    const cs = candleSeriesRef.current;
    const c = latestCandidateRef.current;
    if (!cs || !c) return;

    const isShort = c.direction === 'SHORT';
    const entryPrice = getSwingEntryPrice(c);
    const rangeSpan = Math.max(1e-12, c.fib.swingHigh - c.fib.swingLow);
    const tpHalfBand = Math.max(c.target1Price * 0.012, rangeSpan * 0.055);
    const entryBandHigh = Math.max(c.fib.fib618, c.fib.fib786);
    const entryBandLow = Math.min(c.fib.fib618, c.fib.fib786);
    let tpTopPrice = c.target1Price + tpHalfBand;
    let tpBottomPrice = Math.max(1e-12, c.target1Price - tpHalfBand);
    if (isShort && c.target1Price < entryBandLow) {
      tpTopPrice = Math.min(tpTopPrice, entryBandLow * 0.994);
      tpBottomPrice = Math.min(tpBottomPrice, tpTopPrice * 0.99);
    } else if (!isShort && c.target1Price > entryBandHigh) {
      tpBottomPrice = Math.max(tpBottomPrice, entryBandHigh * 1.006);
      tpTopPrice = Math.max(tpTopPrice, tpBottomPrice * 1.01);
    }

    const tpTopY = cs.priceToCoordinate(tpTopPrice);
    const tpBotY = cs.priceToCoordinate(tpBottomPrice);
    const entryTopY = cs.priceToCoordinate(entryBandHigh);
    const entryBotY = cs.priceToCoordinate(entryBandLow);
    const entryExactY = cs.priceToCoordinate(entryPrice);
    const fib618Y = cs.priceToCoordinate(c.fib.fib618);
    const fib786Y = cs.priceToCoordinate(c.fib.fib786);

    const targetBox =
      tpTopY !== null && tpBotY !== null
        ? {
            topPx: Math.min(tpTopY, tpBotY),
            heightPx: Math.max(14, Math.abs(tpBotY - tpTopY)),
          }
        : null;

    const entryBox =
      entryTopY !== null && entryBotY !== null
        ? {
            topPx: Math.min(entryTopY, entryBotY),
            heightPx: Math.max(14, Math.abs(entryBotY - entryTopY)),
          }
        : null;

    setZoneBoxes({
      targetBox,
      entryBox,
      entryLineTopPx: entryExactY !== null ? Number(entryExactY) : null,
      fib618TopPx: fib618Y !== null ? Number(fib618Y) : null,
      fib786TopPx: fib786Y !== null ? Number(fib786Y) : null,
    });
  }, []);

  // Re-create chart ONLY when symbol, timeframe, or explicit height changes (real-time ticks update in-place)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      width: el.clientWidth || 720,
      height,
      layout: {
        background: { type: ColorType.Solid, color: '#090D16' },
        textColor: '#94a3b8',
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: '#111927' },
        horzLines: { color: '#111927' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
      },
      rightPriceScale: {
        borderColor: '#1e293b',
        minimumWidth: 92,
        scaleMargins: { top: 0.12, bottom: 0.25 },
      },
      timeScale: {
        borderColor: '#1e293b',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 10,
      },
    });
    chartRef.current = chart;

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10b981',
      downColor: '#ef4444',
      borderVisible: false,
      wickUpColor: '#10b981',
      wickDownColor: '#ef4444',
    });
    candleSeriesRef.current = candleSeries;

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: 'vol',
      lastValueVisible: false,
      priceLineVisible: false,
    });
    chart.priceScale('vol').applyOptions({
      scaleMargins: { top: 0.85, bottom: 0.01 },
    });
    volumeSeriesRef.current = volumeSeries;

    const ema50Series = chart.addSeries(LineSeries, {
      color: '#38bdf8',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    ema50SeriesRef.current = ema50Series;

    const ema200Series = chart.addSeries(LineSeries, {
      color: '#a855f7',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    ema200SeriesRef.current = ema200Series;

    // A -> B -> C Elliott/Fib Wave Projection Line (matching crisp white line in reference screenshot)
    const waveSeries = chart.addSeries(LineSeries, {
      color: '#f8fafc',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    waveSeriesRef.current = waveSeries;

    // Optional RSI(14) Indicator Overlay on Main Price Chart (non-distorting isolated scale)
    const rsiOverlaySeries = chart.addSeries(LineSeries, {
      color: '#c084fc',
      lineWidth: 2,
      priceScaleId: 'rsi-overlay',
      priceLineVisible: false,
      lastValueVisible: false,
      visible: false,
      title: 'RSI(14)',
      priceFormat: { type: 'price', precision: 1, minMove: 0.1 },
      autoscaleInfoProvider: () => ({
        priceRange: { minValue: 0, maxValue: 100 },
      }),
    });
    chart.priceScale('rsi-overlay').applyOptions({
      visible: false,
      scaleMargins: { top: 0.72, bottom: 0.04 },
    });
    rsiOverlaySeries.createPriceLine({
      price: 70,
      color: 'rgba(239, 68, 68, 0.45)',
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      axisLabelVisible: false,
      title: 'OB 70',
    });
    rsiOverlaySeries.createPriceLine({
      price: 30,
      color: 'rgba(16, 185, 129, 0.45)',
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      axisLabelVisible: false,
      title: 'OS 30',
    });
    rsiOverlaySeriesRef.current = rsiOverlaySeries;

    // Automatic Short-Term Swing High (Resistance) & Swing Low (Support) Trendlines
    const trendHighSeries = chart.addSeries(LineSeries, {
      color: '#fb7185',
      lineWidth: 2,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
      visible: false,
      title: 'TL High',
    });
    trendHighSeriesRef.current = trendHighSeries;

    const trendLowSeries = chart.addSeries(LineSeries, {
      color: '#34d399',
      lineWidth: 2,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
      visible: false,
      title: 'TL Low',
    });
    trendLowSeriesRef.current = trendLowSeries;

    candleMarkersPluginRef.current = createSeriesMarkers(candleSeries, []);
    waveMarkersPluginRef.current = createSeriesMarkers(waveSeries, []);

    // Pane 1: Stochastic Oscillator (14, 3, 3) with Oversold 20 & Overbought 80 thresholds
    const stochPane = chart.addPane();
    stochPane.setHeight(112);

    const stochKSeries = stochPane.addSeries(LineSeries, {
      color: '#22d3ee',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: true,
      title: '%K',
    });
    const stochDSeries = stochPane.addSeries(LineSeries, {
      color: '#f59e0b',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: true,
      title: '%D',
    });
    stochKSeriesRef.current = stochKSeries;
    stochDSeriesRef.current = stochDSeries;

    stochKSeries.createPriceLine({
      price: 20,
      color: '#10b981',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: 'OS 20',
    });
    stochKSeries.createPriceLine({
      price: 80,
      color: '#ef4444',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: 'OB 80',
    });

    const handleRangeSync = () => {
      window.requestAnimationFrame(() => syncZoneBoxes());
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(handleRangeSync);

    const ro = new ResizeObserver(() => {
      if (!el || !chartRef.current) return;
      chartRef.current.applyOptions({ width: el.clientWidth });
      syncZoneBoxes();
    });
    ro.observe(el);

    return () => {
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleRangeSync);
      ro.disconnect();
      priceLinesRef.current = [];
      candleMarkersPluginRef.current = null;
      waveMarkersPluginRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      ema50SeriesRef.current = null;
      ema200SeriesRef.current = null;
      waveSeriesRef.current = null;
      rsiOverlaySeriesRef.current = null;
      trendHighSeriesRef.current = null;
      trendLowSeriesRef.current = null;
      stochKSeriesRef.current = null;
      stochDSeriesRef.current = null;
      chart.remove();
      chartRef.current = null;
    };
  }, [candidate.symbol, candidate.timeframe, height, syncZoneBoxes]);

  const didInitialFitRef = useRef<string>('');

  // Populate/update real-time data, Fib levels, A->B->C wave, markers & shaded boxes smoothly in-place
  useEffect(() => {
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    const ema50Series = ema50SeriesRef.current;
    const ema200Series = ema200SeriesRef.current;
    const waveSeries = waveSeriesRef.current;
    const stochKSeries = stochKSeriesRef.current;
    const stochDSeries = stochDSeriesRef.current;
    if (
      !chart ||
      !candleSeries ||
      !volumeSeries ||
      !ema50Series ||
      !ema200Series ||
      !waveSeries ||
      !stochKSeries ||
      !stochDSeries ||
      candidate.candles.length === 0
    ) {
      return;
    }

    const precision = candidate.priceUsd >= 100 ? 2 : candidate.priceUsd >= 1 ? 3 : 5;
    const minMove = candidate.priceUsd >= 100 ? 0.01 : candidate.priceUsd >= 1 ? 0.001 : 0.00001;
    candleSeries.applyOptions({
      priceFormat: { type: 'price', precision, minMove },
    });

    const normalizedCandles = candidate.candles
      .map((c) => ({
        time: Math.floor(c.timestamp / 1000) as Time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      }))
      .sort((a, b) => Number(a.time) - Number(b.time));

    const dedupedCandles: typeof normalizedCandles = [];
    let lastCandleSec = -1;
    for (const c of normalizedCandles) {
      const sec = Number(c.time);
      if (sec <= lastCandleSec && dedupedCandles.length > 0) {
        dedupedCandles[dedupedCandles.length - 1] = c;
      } else {
        dedupedCandles.push(c);
        lastCandleSec = sec;
      }
    }

    candleSeries.setData(
      dedupedCandles.map((c) => ({
        time: c.time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    volumeSeries.setData(
      dedupedCandles.map((c) => ({
        time: c.time,
        value: Math.max(0, c.volume || 0),
        color: c.close >= c.open ? 'rgba(16, 185, 129, 0.52)' : 'rgba(239, 68, 68, 0.52)',
      }))
    );

    const closes = dedupedCandles.map((c) => c.close);
    const dedupeSeriesPts = (pts: Array<{ time: Time; value: number }>) => {
      const sorted = [...pts].sort((a, b) => Number(a.time) - Number(b.time));
      const out: Array<{ time: Time; value: number }> = [];
      let prev = -1;
      for (const pt of sorted) {
        const t = Number(pt.time);
        if (!Number.isFinite(pt.value)) continue;
        if (t <= prev && out.length > 0) {
          out[out.length - 1] = pt;
        } else {
          out.push(pt);
          prev = t;
        }
      }
      return out;
    };

    const hasServerEma50 =
      Array.isArray(candidate.ema50Series) && candidate.ema50Series.length >= 2;
    const hasServerEma200 =
      Array.isArray(candidate.ema200Series) && candidate.ema200Series.length >= 2;

    const ema50Pts = hasServerEma50
      ? dedupeSeriesPts(
          candidate.ema50Series!.map((pt) => ({
            time: Math.floor(pt.timestamp / 1000) as Time,
            value: pt.value,
          }))
        )
      : computeEmaValues(closes, Math.min(50, Math.max(8, closes.length - 1))).map((v, idx) => ({
          time: dedupedCandles[idx].time,
          value: v,
        }));

    const ema200Pts = hasServerEma200
      ? dedupeSeriesPts(
          candidate.ema200Series!.map((pt) => ({
            time: Math.floor(pt.timestamp / 1000) as Time,
            value: pt.value,
          }))
        )
      : computeEmaValues(closes, Math.min(200, Math.max(16, closes.length - 1))).map((v, idx) => ({
          time: dedupedCandles[idx].time,
          value: v,
        }));

    ema50Series.setData(ema50Pts);
    ema200Series.setData(ema200Pts);

    // RSI(14) Overlay on Main Price Chart (synced with backend RSI series when present)
    const rsiOverlaySeries = rsiOverlaySeriesRef.current;
    if (rsiOverlaySeries) {
      rsiOverlaySeries.applyOptions({
        visible: showRsiOverlay,
        lastValueVisible: showRsiOverlay,
      });
      if (showRsiOverlay) {
        if (Array.isArray(candidate.rsiSeries) && candidate.rsiSeries.length >= 2) {
          rsiOverlaySeries.setData(
            dedupeSeriesPts(
              candidate.rsiSeries.map((pt) => ({
                time: Math.floor(pt.timestamp / 1000) as Time,
                value: pt.value,
              }))
            )
          );
        } else {
          const rsiVals = computeRsiValues(closes, Math.min(14, Math.max(6, closes.length - 2)));
          rsiOverlaySeries.setData(
            dedupedCandles
              .map((c, idx) =>
                rsiVals[idx] !== null ? { time: c.time, value: rsiVals[idx] as number } : null
              )
              .filter((pt): pt is { time: Time; value: number } => pt !== null)
          );
        }
      } else {
        rsiOverlaySeries.setData([]);
      }
    }

    // Automatic Short-Term High/Low Trendlines (no right-axis label clutter)
    const trendHighSeries = trendHighSeriesRef.current;
    const trendLowSeries = trendLowSeriesRef.current;
    if (trendHighSeries && trendLowSeries) {
      trendHighSeries.applyOptions({
        visible: showAutoTrendlines,
        lastValueVisible: false,
        priceFormat: { type: 'price', precision, minMove },
      });
      trendLowSeries.applyOptions({
        visible: showAutoTrendlines,
        lastValueVisible: false,
        priceFormat: { type: 'price', precision, minMove },
      });
      if (showAutoTrendlines) {
        const computedTrends = computeShortTermTrendlines(
          dedupedCandles.map((c) => ({
            timeSec: Number(c.time),
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          })),
          42
        );
        trendHighSeries.setData(
          (computedTrends.resistance?.points ?? []).map((pt) => ({
            time: pt.time as Time,
            value: pt.value,
          }))
        );
        trendLowSeries.setData(
          (computedTrends.support?.points ?? []).map((pt) => ({
            time: pt.time as Time,
            value: pt.value,
          }))
        );
      } else {
        trendHighSeries.setData([]);
        trendLowSeries.setData([]);
      }
    }

    const { wavePoints, candleMarkers, waveMarkers, entryPrice } = computeAbcWavePoints(
      dedupedCandles,
      candidate
    );
    waveSeries.setData(wavePoints);
    candleMarkersPluginRef.current?.setMarkers(candleMarkers);
    waveMarkersPluginRef.current?.setMarkers(waveMarkers);

    // Clear prior priceLines before setting updated levels
    for (const pl of priceLinesRef.current) {
      try {
        candleSeries.removePriceLine(pl);
      } catch {
        // ignore already removed line
      }
    }
    priceLinesRef.current = [];

    const isShortChart = candidate.direction === 'SHORT';
    const candidateLines: Array<{
      price: number;
      title: string;
      color: string;
      style: LineStyle;
      lineWidth: 1 | 2;
      priority: number;
    }> = [
      {
        price: entryPrice,
        title: isShortChart ? 'SHORT' : 'ENTRY',
        color: isShortChart ? '#fb7185' : '#10b981',
        style: LineStyle.Solid,
        lineWidth: 2,
        priority: 100,
      },
      {
        price: candidate.stopLossPrice,
        title: 'SL',
        color: '#ef4444',
        style: LineStyle.Solid,
        lineWidth: 2,
        priority: 95,
      },
      {
        price: candidate.target1Price,
        title: 'TP C',
        color: '#c084fc',
        style: LineStyle.Dashed,
        lineWidth: 1,
        priority: 90,
      },
      ...(fibVisibility.f618
        ? [
            {
              price: candidate.fib.fib618,
              title: '0.618',
              color: '#eab308',
              style: LineStyle.Solid,
              lineWidth: 2 as const,
              priority: 85,
            },
          ]
        : []),
      ...(fibVisibility.f786
        ? [
            {
              price: candidate.fib.fib786,
              title: '0.786',
              color: '#f97316',
              style: LineStyle.Dashed,
              lineWidth: 1 as const,
              priority: 80,
            },
          ]
        : []),
      ...(fibVisibility.f500
        ? [
            {
              price: candidate.fib.fib500,
              title: '0.500',
              color: '#22d3ee',
              style: LineStyle.Dashed,
              lineWidth: 1 as const,
              priority: 70,
            },
          ]
        : []),
      ...(fibVisibility.f382
        ? [
            {
              price: candidate.fib.fib382,
              title: '0.382',
              color: '#38bdf8',
              style: LineStyle.Dashed,
              lineWidth: 1 as const,
              priority: 65,
            },
          ]
        : []),
      {
        price: candidate.fib.swingHigh,
        title: 'High',
        color: '#94a3b8',
        style: LineStyle.Dotted,
        lineWidth: 1,
        priority: 40,
      },
      {
        price: candidate.fib.swingLow,
        title: 'Low',
        color: '#94a3b8',
        style: LineStyle.Dotted,
        lineWidth: 1,
        priority: 38,
      },
      ...(candidate.reversalAnalysis && Number.isFinite(candidate.reversalAnalysis.chochLevelPrice) && candidate.reversalAnalysis.chochLevelPrice > 0
        ? [
            {
              price: candidate.reversalAnalysis.chochLevelPrice,
              title: 'CHoCH',
              color: isShortChart ? '#f472b6' : '#38bdf8',
              style: LineStyle.SparseDotted,
              lineWidth: 1 as const,
              priority: 74,
            },
          ]
        : []),
    ];

    for (const overlay of mtfOverlays) {
      const mtfLevels: Array<{ enabled: boolean; ratio: string; price: number; width: 1 | 2; prio: number }> = [
        { enabled: fibVisibility.f618, ratio: '0.618', price: overlay.fib.fib618, width: 2, prio: 55 },
        { enabled: fibVisibility.f786, ratio: '0.786', price: overlay.fib.fib786, width: 1, prio: 50 },
        { enabled: fibVisibility.f500, ratio: '0.500', price: overlay.fib.fib500, width: 1, prio: 45 },
        { enabled: fibVisibility.f382, ratio: '0.382', price: overlay.fib.fib382, width: 1, prio: 42 },
      ];
      for (const lv of mtfLevels) {
        if (!lv.enabled || !Number.isFinite(lv.price) || lv.price <= 0) continue;
        candidateLines.push({
          price: lv.price,
          title: `${overlay.label} ${lv.ratio}`,
          color: overlay.color,
          style: overlay.tfKey === 'w1' ? LineStyle.SparseDotted : LineStyle.LargeDashed,
          lineWidth: lv.width,
          priority: lv.prio,
        });
      }
    }

    // Deduplicate colliding axis labels (levels within <1.8% keep line but hide overlapping Y-axis tag)
    const placedAxisPrices: number[] = [];
    const prioritized = [...candidateLines].sort((a, b) => b.priority - a.priority);
    for (const ln of prioritized) {
      if (!Number.isFinite(ln.price) || ln.price <= 0) continue;
      const collides = placedAxisPrices.some(
        (existing) => Math.abs(existing - ln.price) / Math.max(existing, ln.price) < 0.018
      );
      if (!collides) placedAxisPrices.push(ln.price);
      priceLinesRef.current.push(
        candleSeries.createPriceLine({
          price: ln.price,
          color: ln.color,
          lineWidth: ln.lineWidth,
          lineStyle: ln.style,
          axisLabelVisible: !collides,
          title: ln.title,
        })
      );
    }

    const stochPoints = candidate.stochasticSeries
      .map((s) => ({
        time: Math.floor(s.timestamp / 1000) as Time,
        k: s.k,
        d: s.d,
      }))
      .sort((a, b) => Number(a.time) - Number(b.time));

    stochKSeries.setData(stochPoints.map((p) => ({ time: p.time, value: p.k })));
    stochDSeries.setData(stochPoints.map((p) => ({ time: p.time, value: p.d })));

    const fitKey = `${candidate.symbol}:${candidate.timeframe}`;
    if (didInitialFitRef.current !== fitKey) {
      didInitialFitRef.current = fitKey;
      chart.timeScale().fitContent();
    }

    window.requestAnimationFrame(() => syncZoneBoxes());
  }, [candidate, fibVisibility, mtfOverlays, showRsiOverlay, showAutoTrendlines, syncZoneBoxes]);

  const swingTrendSummary = useMemo(
    () =>
      computeShortTermTrendlines(
        candidate.candles.map((c) => ({
          timeSec: Math.floor(c.timestamp / 1000),
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        })),
        42
      ),
    [candidate.candles]
  );

  const isShort = candidate.direction === 'SHORT';
  const entryPrice = getSwingEntryPrice(candidate);
  const latestCandle = candidate.candles[candidate.candles.length - 1] ?? null;

  const fibPanelRows = useMemo(() => {
    const spot = candidate.priceUsd > 0 ? candidate.priceUsd : 1;
    const rows: Array<{
      id: string;
      label: string;
      ratio: string;
      price: number;
      dotColor: string;
      textClass: string;
      badgeBg?: string;
    }> = [
      {
        id: 'tp',
        label: 'Target C',
        ratio: 'TP1',
        price: candidate.target1Price,
        dotColor: '#c084fc',
        textClass: 'text-purple-300',
        badgeBg: 'border-purple-500/35 bg-purple-500/10',
      },
      {
        id: 'high',
        label: isShort ? 'Swing High (0→1)' : 'Swing High',
        ratio: isShort ? '1.000' : '0.000',
        price: candidate.fib.swingHigh,
        dotColor: '#94a3b8',
        textClass: 'text-slate-300',
      },
      {
        id: 'low',
        label: isShort ? 'Swing Low (Anchor)' : 'Swing Low',
        ratio: isShort ? '0.000' : '1.000',
        price: candidate.fib.swingLow,
        dotColor: '#94a3b8',
        textClass: 'text-slate-300',
      },
      ...(fibVisibility.f382
        ? [
            {
              id: 'f382',
              label: isShort ? 'Initial Bounce' : 'Initial Pullback',
              ratio: '0.382',
              price: candidate.fib.fib382,
              dotColor: '#38bdf8',
              textClass: 'text-sky-300',
            },
          ]
        : []),
      ...(fibVisibility.f500
        ? [
            {
              id: 'f500',
              label: isShort ? 'Mid Bounce' : 'Mid Retrace',
              ratio: '0.500',
              price: candidate.fib.fib500,
              dotColor: '#22d3ee',
              textClass: 'text-cyan-300',
            },
          ]
        : []),
      ...(fibVisibility.f618
        ? [
            {
              id: 'f618',
              label: isShort ? 'Golden Short' : 'Golden Pocket',
              ratio: '0.618',
              price: candidate.fib.fib618,
              dotColor: '#eab308',
              textClass: 'text-yellow-300',
              badgeBg: 'border-yellow-500/30 bg-yellow-500/5',
            },
          ]
        : []),
      {
        id: 'entry',
        label: isShort ? 'Short Entry' : 'Entry Point',
        ratio: isShort ? 'SHORT' : 'BUY',
        price: entryPrice,
        dotColor: isShort ? '#fb7185' : '#10b981',
        textClass: isShort ? 'text-rose-300' : 'text-emerald-300',
        badgeBg: isShort ? 'border-rose-500/40 bg-rose-500/10' : 'border-emerald-500/40 bg-emerald-500/10',
      },
      ...(fibVisibility.f786
        ? [
            {
              id: 'f786',
              label: isShort ? 'Safe Ceiling' : 'Safe Floor',
              ratio: '0.786',
              price: candidate.fib.fib786,
              dotColor: '#f97316',
              textClass: 'text-orange-300',
            },
          ]
        : []),
      {
        id: 'sl',
        label: 'Stop Loss',
        ratio: 'SL',
        price: candidate.stopLossPrice,
        dotColor: '#ef4444',
        textClass: 'text-red-300',
        badgeBg: 'border-red-500/35 bg-red-500/10',
      },
    ];
    return rows
      .filter((r) => Number.isFinite(r.price) && r.price > 0)
      .sort((a, b) => b.price - a.price)
      .map((r) => ({
        ...r,
        diffPct: ((r.price - spot) / spot) * 100,
      }));
  }, [candidate, entryPrice, fibVisibility, isShort]);

  return (
    <div className="swing-chart-container flex flex-col gap-3 rounded-xl border border-slate-800/90 bg-[#090D16] p-3">
      {/* Row 1: Dedicated Non-Overlapping Live Candle OHLC & Stochastic Flex Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#0F1623] px-3 py-2 font-mono text-[11px] tabular-nums">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-300">
          <span className="font-bold text-slate-100">
            {candidate.symbol} · {candidate.timeframe.toUpperCase()}
          </span>
          {latestCandle && (
            <>
              <span>
                O <strong className="text-slate-100">{formatSwingPrice(latestCandle.open)}</strong>
              </span>
              <span>
                H <strong className="text-emerald-300">{formatSwingPrice(latestCandle.high)}</strong>
              </span>
              <span>
                L <strong className="text-red-300">{formatSwingPrice(latestCandle.low)}</strong>
              </span>
              <span>
                C <strong className="text-cyan-200">{formatSwingPrice(latestCandle.close)}</strong>
              </span>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={
              candidate.rsi14 <= 38
                ? 'text-emerald-300 font-semibold'
                : candidate.rsi14 >= 62
                ? 'text-rose-300 font-semibold'
                : showRsiOverlay
                ? 'text-purple-300'
                : 'text-slate-300'
            }
          >
            RSI(14) ({candidate.rsi14.toFixed(1)})
          </span>
          <span className="text-cyan-300">Stoch %K ({candidate.stochasticK.toFixed(1)})</span>
          <span className="text-amber-300">%D ({candidate.stochasticD.toFixed(1)})</span>
        </div>
      </div>

      {/* Row 2: CSS Grid Separating Candlestick Canvas from Fibonacci & Price Labels */}
      <div
        className={`grid grid-cols-1 gap-3 items-stretch ${
          showSideFibGrid ? 'lg:grid-cols-12' : ''
        }`}
      >
        <div
          className={`relative min-w-0 overflow-hidden rounded-lg border border-slate-800 bg-[#090D16] ${
            showSideFibGrid ? 'lg:col-span-9' : 'w-full'
          }`}
        >
          <div ref={containerRef} className="w-full" />

          {/* Clean Translucent Background Zone Bands (zero text stamped over candles) */}
          {zoneBoxes.targetBox && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-0 right-[92px] border-y border-purple-400/35 bg-purple-500/10"
              style={{
                top: `${Math.max(4, zoneBoxes.targetBox.topPx)}px`,
                height: `${zoneBoxes.targetBox.heightPx}px`,
              }}
            />
          )}

          {zoneBoxes.entryBox && (
            <div
              aria-hidden="true"
              className={`qv-fib-zone-pulse pointer-events-none absolute left-0 right-[92px] border-y ${
                isShort
                  ? 'border-rose-400/35 bg-rose-500/10'
                  : 'border-emerald-400/35 bg-emerald-500/10'
              } ${
                fibVisibility.f618 || fibVisibility.f786 ? 'opacity-100' : 'opacity-0'
              }`}
              style={{
                top: `${Math.max(4, zoneBoxes.entryBox.topPx)}px`,
                height: `${zoneBoxes.entryBox.heightPx}px`,
              }}
            />
          )}

          {/* Animated Glowing Pulse & Smooth Entry/Exit Overlay for Fib 0.618 */}
          {zoneBoxes.fib618TopPx !== null &&
            zoneBoxes.fib618TopPx >= 4 &&
            zoneBoxes.fib618TopPx <= height - 118 && (
              <div
                aria-hidden="true"
                className={`qv-fib-line-618 pointer-events-none absolute left-0 right-[92px] z-[2] ${
                  fibVisibility.f618 ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-90'
                }`}
                style={{ top: `${Math.round(zoneBoxes.fib618TopPx) - 1}px` }}
              />
            )}

          {/* Animated Glowing Pulse & Smooth Entry/Exit Overlay for Fib 0.786 */}
          {zoneBoxes.fib786TopPx !== null &&
            zoneBoxes.fib786TopPx >= 4 &&
            zoneBoxes.fib786TopPx <= height - 118 && (
              <div
                aria-hidden="true"
                className={`qv-fib-line-786 pointer-events-none absolute left-0 right-[92px] z-[2] ${
                  fibVisibility.f786 ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-90'
                }`}
                style={{ top: `${Math.round(zoneBoxes.fib786TopPx) - 1}px` }}
              />
            )}
        </div>

        {/* Dedicated Non-Overlapping Fibonacci & Price Retracement Grid */}
        {showSideFibGrid ? (
          <div className="lg:col-span-3 min-w-0 flex flex-col justify-between gap-2 rounded-lg border border-slate-800 bg-[#0F1623] p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 pb-1.5">
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-200">
                Fib ({isShort ? 'High→Low' : 'Low→High'})
              </span>
              <span className="font-mono text-[10px] text-cyan-300 tabular-nums">
                {formatSwingPrice(candidate.priceUsd)}
              </span>
            </div>
            <div className="flex flex-col gap-1.5 flex-1 justify-center">
              {fibPanelRows.map((row) => (
                <div
                  key={row.id}
                  className={`flex items-center justify-between gap-2 rounded border px-2 py-1.5 font-mono text-[11px] tabular-nums ${
                    row.badgeBg ?? 'border-slate-800/80 bg-[#090D16]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: row.dotColor }}
                    />
                    <div className="min-w-0 leading-tight">
                      <div className={`font-semibold truncate ${row.textClass}`}>{row.ratio}</div>
                      <div className="text-[9px] text-slate-400 truncate">{row.label}</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 leading-tight">
                    <div className="font-semibold text-slate-100">
                      {formatSwingPrice(row.price)}
                    </div>
                    <div className="text-[9px] text-slate-400">
                      {row.diffPct >= 0 ? '+' : ''}
                      {row.diffPct.toFixed(1)}%
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px] tabular-nums">
            {fibPanelRows.slice(0, 8).map((row) => (
              <div
                key={row.id}
                className={`flex items-center justify-between gap-1.5 rounded border px-2 py-1.5 ${
                  row.badgeBg ?? 'border-slate-800/80 bg-[#0F1623]'
                }`}
              >
                <span className={`font-semibold truncate ${row.textClass}`}>
                  {row.ratio}
                </span>
                <span className="text-slate-100 font-semibold shrink-0">
                  {formatSwingPrice(row.price)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Row 3: Clean Legend Flex Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/70 bg-[#0F1623] px-3 py-1.5 text-[11px] font-mono text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <span className={isShort ? 'text-rose-300 font-semibold' : 'text-emerald-300 font-semibold'}>
            {isShort ? 'AUTO SHORT (High→Low)' : 'AUTO LONG (Low→High)'}
          </span>
          <span className="text-slate-100">─ A→B→C Wave</span>
          <span className={`font-semibold ${isShort ? 'text-rose-400' : 'text-emerald-400'}`}>
            ─ {isShort ? 'Short Entry' : 'Entry'} ({formatSwingPrice(entryPrice)})
          </span>
          {fibVisibility.f618 && <span className="text-yellow-400">─ Fib 0.618</span>}
          {fibVisibility.f786 && <span className="text-orange-400">- - Fib 0.786</span>}
          <span className="text-purple-300">■ Target C Zone</span>
          <span className="text-red-400">─ Red SL</span>
          <span className="text-sky-400">─ EMA50</span>
          <span className="text-purple-400">─ EMA200</span>
          {showRsiOverlay && <span className="text-purple-300">─ Overlay RSI(14)</span>}
          {showAutoTrendlines && swingTrendSummary.resistance && (
            <span className="text-rose-300">
              - - TL High ({swingTrendSummary.resistance.bias})
            </span>
          )}
          {showAutoTrendlines && swingTrendSummary.support && (
            <span className="text-emerald-300">
              - - TL Low ({swingTrendSummary.support.bias})
            </span>
          )}
          {candidate.reversalAnalysis && (
            <span className={isShort ? 'text-pink-300' : 'text-sky-300'}>
              ┈ CHoCH ({formatSwingPrice(candidate.reversalAnalysis.chochLevelPrice)})
            </span>
          )}
          {mtfOverlays.map((ov) => (
            <span key={ov.tfKey} style={{ color: ov.color }}>
              ┈ [{ov.label}]
            </span>
          ))}
        </div>
        <span className="text-[10px] text-slate-500">
          {candidate.fib.currentFibZone}
        </span>
      </div>

      {/* Row 4: Clean Trend Reversal Validation & Structure Analysis Card */}
      {candidate.reversalAnalysis && (() => {
        const rev = candidate.reversalAnalysis;
        const isBullConfirm = rev.phase === 'BEARISH_TO_BULLISH_CONFIRMED';
        const isBearConfirm = rev.phase === 'BULLISH_TO_BEARISH_CONFIRMED';
        const isEarlyShift =
          rev.phase === 'EARLY_BEARISH_SHIFT' || rev.phase === 'EARLY_BULLISH_SHIFT';
        const containerTone = isBullConfirm
          ? 'border-emerald-500/35 bg-[#0C1520]'
          : isBearConfirm
          ? 'border-rose-500/35 bg-[#160F1A]'
          : isEarlyShift
          ? 'border-amber-500/35 bg-[#15130E]'
          : 'border-slate-800/90 bg-[#0F1623]';
        const badgeTone = isBullConfirm
          ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
          : isBearConfirm
          ? 'border-rose-500/45 bg-rose-500/15 text-rose-300'
          : isEarlyShift
          ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
          : isShort
          ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
          : 'border-cyan-500/30 bg-cyan-500/10 text-cyan-200';

        return (
          <div className={`rounded-lg border p-3 space-y-2.5 ${containerTone}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span
                  className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${badgeTone}`}
                >
                  {rev.toTrend === 'BEARISH' ? (
                    <TrendingDown className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{rev.reversalStatusLabel}</span>
                </span>
                {rev.trendAuthenticityLabel && (
                  <span
                    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      rev.trendAuthenticity === 'REAL_BULLISH'
                        ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                        : rev.trendAuthenticity === 'REAL_BEARISH'
                        ? 'border-rose-500/45 bg-rose-500/15 text-rose-300'
                        : 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                    }`}
                  >
                    {rev.trendAuthenticityLabel}
                  </span>
                )}
                <span className="font-mono text-[11px] text-slate-400">
                  {rev.fromTrend} → {rev.toTrend}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
                <span className="rounded border border-slate-700/80 bg-[#090D16] px-2 py-0.5 text-slate-200">
                  Validasi: <strong>{rev.passedCriteriaCount}/{rev.totalCriteriaCount}</strong> ({rev.reversalStrengthPct}%)
                </span>
                <span className="rounded border border-slate-700/80 bg-[#090D16] px-2 py-0.5 text-sky-300">
                  CHoCH: {formatSwingPrice(rev.chochLevelPrice)}
                </span>
              </div>
            </div>

            {rev.mathMetrics && (
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] tabular-nums text-slate-300">
                <span className="rounded border border-slate-800 bg-[#090D16] px-2 py-0.5">
                  Eff. Ratio: <strong className={rev.mathMetrics.efficiencyRatio >= 0.15 ? 'text-cyan-300' : 'text-amber-300'}>{rev.mathMetrics.efficiencyRatio.toFixed(2)}</strong>
                </span>
                <span className="rounded border border-slate-800 bg-[#090D16] px-2 py-0.5">
                  OLS Slope: <strong className={rev.mathMetrics.regressionSlopePct >= 0 ? 'text-emerald-300' : 'text-rose-300'}>{rev.mathMetrics.regressionSlopePct >= 0 ? '+' : ''}{rev.mathMetrics.regressionSlopePct.toFixed(2)}%/bar</strong>
                </span>
                <span className="rounded border border-slate-800 bg-[#090D16] px-2 py-0.5">
                  EMA20 Slope: <strong className={rev.mathMetrics.emaSlopePct >= 0 ? 'text-emerald-300' : 'text-rose-300'}>{rev.mathMetrics.emaSlopePct >= 0 ? '+' : ''}{rev.mathMetrics.emaSlopePct.toFixed(2)}%</strong>
                </span>
                <span className="rounded border border-slate-800 bg-[#090D16] px-2 py-0.5">
                  Dir Vol: <strong className={rev.mathMetrics.directionalVolumePct >= 48 ? 'text-cyan-300' : 'text-amber-300'}>{rev.mathMetrics.directionalVolumePct}%</strong>
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {rev.criteria.map((cr) => (
                <div
                  key={cr.key}
                  className={`rounded-md border px-2.5 py-1.5 min-w-0 ${
                    cr.passed
                      ? isShort
                        ? 'border-rose-500/35 bg-rose-500/10'
                        : 'border-emerald-500/35 bg-emerald-500/10'
                      : 'border-slate-800 bg-[#090D16]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-[11px] font-semibold truncate ${
                        cr.passed
                          ? isShort
                            ? 'text-rose-200'
                            : 'text-emerald-200'
                          : 'text-slate-400'
                      }`}
                    >
                      {cr.label}
                    </span>
                    <span
                      className={`font-mono text-[10px] font-bold shrink-0 ${
                        cr.passed
                          ? isShort
                            ? 'text-rose-300'
                            : 'text-emerald-300'
                          : 'text-slate-500'
                      }`}
                    >
                      {cr.passed ? 'OK' : 'WAIT'}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-[10px] text-slate-400 truncate tabular-nums">
                    {cr.detail}
                  </p>
                </div>
              ))}
            </div>

            <p className="text-xs leading-relaxed text-slate-300">
              {rev.summary}{' '}
              <span className="font-mono text-[11px] text-slate-400">
                (Invalidation: {formatSwingPrice(rev.invalidationPrice)})
              </span>
            </p>
          </div>
        );
      })()}
    </div>
  );
};

interface SwingChartModalProps {
  open: boolean;
  onClose: () => void;
  candidate: SwingTradeCandidate | null;
  timeframe: SwingTradeTimeframe;
  onTimeframeChange: (tf: SwingTradeTimeframe) => void;
  directionMode: SwingDirectionFilter;
  onDirectionModeChange?: (dir: SwingDirectionFilter) => void;
  liveSyncing?: boolean;
  onOpenTokenChartModal?: (candidate: SwingTradeCandidate) => void;
}

const MTF_OVERLAY_META = [
  { tfKey: 'h4' as const, label: '4H' as const, desc: '4 Hours', color: '#38bdf8' },
  { tfKey: 'd1' as const, label: '1D' as const, desc: '1 Day', color: '#facc15' },
  { tfKey: 'w1' as const, label: '1W' as const, desc: '1 Week', color: '#c084fc' },
];

const SwingChartModal: React.FC<SwingChartModalProps> = ({
  open,
  onClose,
  candidate,
  timeframe,
  onTimeframeChange,
  directionMode,
  onDirectionModeChange,
  liveSyncing = false,
  onOpenTokenChartModal,
}) => {
  const [fibVisibility, setFibVisibility] = useState<SwingFibVisibility>(DEFAULT_FIB_VISIBILITY);
  const [showRsiOverlay, setShowRsiOverlay] = useState(false);
  const [showAutoTrendlines, setShowAutoTrendlines] = useState(true);
  const [mtfToggles, setMtfToggles] = useState<{ h4: boolean; d1: boolean; w1: boolean }>({
    h4: true,
    d1: true,
    w1: false,
  });
  const [mtfData, setMtfData] = useState<SwingMtfFibResponse | null>(null);
  const [mtfLoading, setMtfLoading] = useState(false);
  const [mtfError, setMtfError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !candidate?.symbol) {
      return;
    }
    let cancelled = false;
    setMtfData((prev) => (prev?.symbol === candidate.symbol ? prev : null));
    setMtfError(null);
    const loadMtf = async () => {
      setMtfLoading(true);
      try {
        const res = await fetch(
          `/api/swing-trade/mtf-fib?symbol=${encodeURIComponent(candidate.symbol)}&direction=${encodeURIComponent(directionMode)}`
        );
        const json = (await res.json().catch(() => ({}))) as SwingMtfFibResponse & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(json.error || 'Failed to load multi-timeframe Fibonacci overlay.');
        }
        if (!cancelled) setMtfData(json);
      } catch (err) {
        if (!cancelled) {
          setMtfError(
            err instanceof Error ? err.message : 'Failed to load 4H/1D/1W Fibonacci data.'
          );
        }
      } finally {
        if (!cancelled) setMtfLoading(false);
      }
    };
    void loadMtf();
    return () => {
      cancelled = true;
    };
  }, [open, candidate?.symbol, directionMode]);

  const activeMtfOverlays = useMemo<MtfFibOverlaySpec[]>(() => {
    if (!mtfData || !candidate || mtfData.symbol !== candidate.symbol) return [];
    const list: MtfFibOverlaySpec[] = [];
    for (const meta of MTF_OVERLAY_META) {
      const fib = mtfData.fibs[meta.tfKey];
      if (mtfToggles[meta.tfKey] && fib) {
        list.push({
          tfKey: meta.tfKey,
          label: meta.label,
          color: meta.color,
          fib,
        });
      }
    }
    return list;
  }, [mtfData, mtfToggles, candidate]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !candidate) return null;

  const allFibEnabled =
    fibVisibility.f382 && fibVisibility.f500 && fibVisibility.f618 && fibVisibility.f786;

  const toggleAllFib = () => {
    const next = !allFibEnabled;
    setFibVisibility({ f382: next, f500: next, f618: next, f786: next });
  };

  const isShort = candidate.direction === 'SHORT';
  const swingRange = Math.max(1e-9, candidate.fib.swingHigh - candidate.fib.swingLow);
  const currentRetracementRatio = Math.min(
    1.15,
    Math.max(
      -0.05,
      isShort
        ? (candidate.priceUsd - candidate.fib.swingLow) / swingRange
        : (candidate.fib.swingHigh - candidate.priceUsd) / swingRange
    )
  );
  const currentRetracementPct = Math.min(100, Math.max(0, currentRetracementRatio * 100));

  const fibLadderRows: Array<{
    key: keyof SwingFibVisibility | 'high' | 'low';
    ratioLabel: string;
    name: string;
    price: number;
    colorClass: string;
    dotClass: string;
    isEntryBand?: boolean;
  }> = isShort
    ? [
        {
          key: 'high',
          ratioLabel: '1.000',
          name: 'Swing High (Anchor)',
          price: candidate.fib.swingHigh,
          colorClass: 'text-red-300',
          dotClass: 'bg-red-400',
        },
        {
          key: 'f786',
          ratioLabel: '0.786',
          name: 'Safe Short Ceiling',
          price: candidate.fib.fib786,
          colorClass: 'text-orange-300',
          dotClass: 'bg-orange-400',
          isEntryBand: true,
        },
        {
          key: 'f618',
          ratioLabel: '0.618',
          name: 'Golden Short Zone',
          price: candidate.fib.fib618,
          colorClass: 'text-yellow-300',
          dotClass: 'bg-yellow-400',
          isEntryBand: true,
        },
        {
          key: 'f500',
          ratioLabel: '0.500',
          name: 'Mid Bounce',
          price: candidate.fib.fib500,
          colorClass: 'text-cyan-300',
          dotClass: 'bg-cyan-400',
        },
        {
          key: 'f382',
          ratioLabel: '0.382',
          name: 'Initial Bounce',
          price: candidate.fib.fib382,
          colorClass: 'text-sky-300',
          dotClass: 'bg-sky-400',
        },
        {
          key: 'low',
          ratioLabel: '0.000',
          name: 'Swing Low (Origin)',
          price: candidate.fib.swingLow,
          colorClass: 'text-slate-300',
          dotClass: 'bg-slate-400',
        },
      ]
    : [
        {
          key: 'high',
          ratioLabel: '0.000',
          name: 'Swing High',
          price: candidate.fib.swingHigh,
          colorClass: 'text-slate-300',
          dotClass: 'bg-slate-400',
        },
        {
          key: 'f382',
          ratioLabel: '0.382',
          name: 'Initial Pullback',
          price: candidate.fib.fib382,
          colorClass: 'text-sky-300',
          dotClass: 'bg-sky-400',
        },
        {
          key: 'f500',
          ratioLabel: '0.500',
          name: 'Mid Retrace',
          price: candidate.fib.fib500,
          colorClass: 'text-cyan-300',
          dotClass: 'bg-cyan-400',
        },
        {
          key: 'f618',
          ratioLabel: '0.618',
          name: 'Golden Pocket (Top)',
          price: candidate.fib.fib618,
          colorClass: 'text-yellow-300',
          dotClass: 'bg-yellow-400',
          isEntryBand: true,
        },
        {
          key: 'f786',
          ratioLabel: '0.786',
          name: 'Safe Entry Floor',
          price: candidate.fib.fib786,
          colorClass: 'text-orange-300',
          dotClass: 'bg-orange-400',
          isEntryBand: true,
        },
        {
          key: 'low',
          ratioLabel: '1.000',
          name: 'Swing Low',
          price: candidate.fib.swingLow,
          colorClass: 'text-red-300',
          dotClass: 'bg-red-400',
        },
      ];

  const isOscReady = Boolean(candidate.isOscillatorConfirmed ?? candidate.isOversoldAny);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-5 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`Fibonacci Chart Modal ${candidate.symbol}`}
    >
      <div className="token-chart-modal swing-chart-modal w-full max-w-6xl rounded-xl border border-slate-700/90 bg-[#0F1623] shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-[#090D16] px-4 py-3 sm:px-5">
          <div className="space-y-0.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-base sm:text-lg font-bold text-slate-50">
                {candidate.name} ({candidate.symbol})
              </h3>
              <span
                className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold ${
                  isShort
                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                    : 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                }`}
              >
                {isShort ? 'SHORT · High→Low' : 'LONG · Low→High'}
              </span>
              <span className="font-mono text-xs text-slate-400">
                · {candidate.sourceExchange} · TF {candidate.timeframe.toUpperCase()}
              </span>
              {liveSyncing && (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-cyan-300">
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  Syncing...
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${
                  candidate.fib.inFib618To786 && isOscReady
                    ? isShort
                      ? 'border-rose-500/45 bg-rose-500/15 text-rose-300'
                      : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                    : candidate.fib.inFib618To786
                    ? 'border-yellow-500/45 bg-yellow-500/15 text-yellow-200'
                    : 'border-slate-700 bg-slate-800/70 text-slate-300'
                }`}
              >
                <ShieldCheck className="h-3 w-3 shrink-0" />
                <span>{candidate.entryReadiness}</span>
              </span>
            </div>
            <p className="font-mono text-xs text-slate-400 tabular-nums">
              Spot: <strong className="text-slate-100">{formatSwingPrice(candidate.priceUsd)}</strong>
              {' · '}24h:{' '}
              <span className={candidate.priceChange24h >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                {formatSignedPct(candidate.priceChange24h)}
              </span>
              {' · '}Retracement: <strong className="text-cyan-300">{currentRetracementRatio.toFixed(3)}</strong>
              {' · '}RSI(14): <strong className="text-slate-200">{candidate.rsi14.toFixed(1)}</strong>
              {' · '}Stoch %K: <strong className="text-cyan-300">{candidate.stochasticK.toFixed(1)}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onDirectionModeChange && (
              <div className="inline-flex items-center rounded-lg border border-slate-800 bg-[#0F1623] p-0.5">
                {(
                  [
                    { id: 'auto', label: 'Auto' },
                    { id: 'long', label: 'Long' },
                    { id: 'short', label: 'Short' },
                  ] as const
                ).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => onDirectionModeChange(d.id)}
                    className={`rounded-md px-2 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      directionMode === d.id
                        ? d.id === 'short'
                          ? 'bg-rose-500/20 text-rose-300'
                          : d.id === 'long'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-cyan-500/20 text-cyan-200'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            )}
            {candidate.mintAddress && candidate.pairAddress && onOpenTokenChartModal && (
              <button
                type="button"
                onClick={() => onOpenTokenChartModal(candidate)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/45 bg-sky-500/15 px-2.5 py-1 text-xs font-medium text-sky-200 hover:bg-sky-500/25 whitespace-nowrap shrink-0"
              >
                <Activity className="h-3.5 w-3.5" />
                <span>Live DEX &amp; Fib Modal</span>
              </button>
            )}
            <div className="inline-flex items-center rounded-lg border border-slate-800 bg-[#0F1623] p-0.5">
              {(['1h', '4h', '1d'] as SwingTradeTimeframe[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => onTimeframeChange(tf)}
                  className={`rounded-md px-2.5 py-1 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    timeframe === tf
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tf.toUpperCase()}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Chart Modal"
              className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-[#0F1623] p-1.5 text-slate-300 hover:border-red-500/40 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Interactive Fibonacci Overlay Level Toggles */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-400 mr-1">
                Fibonacci Line Overlays:
              </span>
              <button
                type="button"
                onClick={toggleAllFib}
                className={`rounded border px-2 py-1 font-mono text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  allFibEnabled
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-[#0F1623] text-slate-400 hover:text-slate-200'
                }`}
              >
                All (0.382–0.786)
              </button>
              {(
                [
                  {
                    key: 'f382',
                    label: '0.382',
                    price: candidate.fib.fib382,
                    activeClass: 'border-sky-500/50 bg-sky-500/15 text-sky-300',
                  },
                  {
                    key: 'f500',
                    label: '0.5',
                    price: candidate.fib.fib500,
                    activeClass: 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300',
                  },
                  {
                    key: 'f618',
                    label: '0.618',
                    price: candidate.fib.fib618,
                    activeClass: 'border-yellow-500/55 bg-yellow-500/15 text-yellow-300',
                  },
                  {
                    key: 'f786',
                    label: '0.786',
                    price: candidate.fib.fib786,
                    activeClass: 'border-orange-500/55 bg-orange-500/15 text-orange-300',
                  },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() =>
                    setFibVisibility((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                  }
                  className={`rounded border px-2 py-1 font-mono text-[11px] tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                    fibVisibility[item.key]
                      ? item.activeClass
                      : 'border-slate-800 bg-[#0F1623] text-slate-500 hover:text-slate-300'
                  }`}
                >
                  Fib {item.label}: {formatSwingPrice(item.price)}
                </button>
              ))}
            </div>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              Ideal Entry Zone: <strong className="text-yellow-300">0.618–0.786</strong>
            </span>
          </div>

          {/* Multi-Timeframe Higher-TF Fibonacci Switch Toggles (4H / 1D / 1W) */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-200 mr-1">
                <Layers className="h-3.5 w-3.5 text-cyan-400" />
                <span>Multi-Timeframe Fibonacci Overlay:</span>
              </span>
              {MTF_OVERLAY_META.map((meta) => {
                const enabled = mtfToggles[meta.tfKey];
                const tfFib = mtfData?.symbol === candidate.symbol ? mtfData.fibs[meta.tfKey] : null;
                return (
                  <button
                    key={meta.tfKey}
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    onClick={() =>
                      setMtfToggles((prev) => ({ ...prev, [meta.tfKey]: !prev[meta.tfKey] }))
                    }
                    className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 ${
                      enabled
                        ? 'border-cyan-500/50 bg-cyan-500/10 text-slate-100'
                        : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: enabled ? meta.color : '#475569' }}
                    />
                    <span>
                      {meta.label} ({meta.desc})
                    </span>
                    {tfFib && (
                      <span className="text-[10px] text-slate-400 tabular-nums">
                        · 0.618: {formatSwingPrice(tfFib.fib618)}
                      </span>
                    )}
                    <span
                      className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                        enabled ? 'bg-emerald-500/80 justify-end' : 'bg-slate-700 justify-start'
                      }`}
                    >
                      <span className="h-3 w-3 rounded-full bg-white" />
                    </span>
                  </button>
                );
              })}
            </div>
            <span className="font-mono text-[11px] text-slate-400">
              {mtfLoading
                ? 'Loading 4H/1D/1W levels...'
                : mtfError
                ? mtfError
                : mtfData?.confluenceZones.length
                ? `${mtfData.confluenceZones.length} support confluence zones detected`
                : 'Enable toggles to compare higher-TF support levels'}
            </span>
          </div>

          {/* RSI Overlay Checkbox & Automatic Short-Term High/Low Trendlines Control Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <label
                className={`inline-flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  showRsiOverlay
                    ? 'border-purple-400/55 bg-purple-500/20 text-purple-200'
                    : 'border-slate-700 bg-[#0F1623] text-slate-300 hover:border-slate-500'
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
                className={`inline-flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  showAutoTrendlines
                    ? 'border-emerald-400/55 bg-emerald-500/15 text-emerald-200'
                    : 'border-slate-700 bg-[#0F1623] text-slate-300 hover:border-slate-500'
                }`}
              >
                <input
                  type="checkbox"
                  checked={showAutoTrendlines}
                  onChange={(e) => setShowAutoTrendlines(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-600 bg-[#090D16] accent-emerald-400"
                />
                <span>Auto Trendline (Short-Term High/Low)</span>
              </label>
            </div>
            <span className="font-mono text-[11px] text-slate-400">
              Red Line: Resistance High · Green Line: Support Low
            </span>
          </div>

          {/* Chart + Fibonacci Ladder Side-by-Side */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="lg:col-span-8 min-w-0">
              <SwingFibStochChart
                key={`${candidate.symbol}-${candidate.timeframe}`}
                candidate={candidate}
                height={470}
                fibVisibility={fibVisibility}
                mtfOverlays={activeMtfOverlays}
                showSideFibGrid={false}
                showRsiOverlay={showRsiOverlay}
                showAutoTrendlines={showAutoTrendlines}
              />
            </div>

            {/* Visual Fibonacci Retracement Validation Ladder */}
            <div className="lg:col-span-4 min-w-0 rounded-xl border border-slate-800 bg-[#090D16] p-3.5 flex flex-col justify-between space-y-3">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 pb-2">
                  <span className="text-xs font-semibold text-slate-100">
                    Fibonacci Zone Validation
                  </span>
                  <span
                    className={`font-mono text-[11px] font-semibold ${
                      candidate.fib.inFib618To786 ? 'text-emerald-400' : 'text-amber-300'
                    }`}
                  >
                    {candidate.fib.inFib618To786
                      ? 'VALID: 0.618–0.786'
                      : candidate.fib.currentFibZone}
                  </span>
                </div>

                {/* Vertical Progress Bar inside Swing High <-> Low */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between font-mono text-[10px] text-slate-400 tabular-nums">
                    <span>
                      {isShort ? 'Bounce Position (Low → High)' : 'Pullback Position (High → Low)'}
                    </span>
                    <span className="text-slate-200 font-semibold">
                      {(currentRetracementRatio * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="relative h-3 w-full overflow-hidden rounded-full bg-slate-800">
                    {/* Highlighted 0.618 - 0.786 Safe Entry Band */}
                    <div
                      className={`absolute top-0 bottom-0 border-x ${
                        isShort
                          ? 'bg-rose-500/35 border-rose-400/70'
                          : 'bg-emerald-500/35 border-emerald-400/70'
                      }`}
                      style={{ left: '61.8%', width: '16.8%' }}
                      title={isShort ? 'Safe Short Zone 0.618 - 0.786' : 'Safe Entry Zone 0.618 - 0.786'}
                    />
                    <div
                      className="absolute top-0 bottom-0 w-1 bg-white shadow"
                      style={{ left: `calc(${currentRetracementPct}% - 2px)` }}
                    />
                  </div>
                  <div className="flex justify-between font-mono text-[9px] text-slate-500">
                    <span>{isShort ? '0.0 Low' : '0.0 High'}</span>
                    <span>0.382</span>
                    <span>0.5</span>
                    <span className={isShort ? 'text-rose-400' : 'text-emerald-400'}>0.618–0.786</span>
                    <span>{isShort ? '1.0 High' : '1.0 Low'}</span>
                  </div>
                </div>

                {/* Fib Price Ladder */}
                <div className="space-y-1.5 pt-1">
                  {fibLadderRows.map((row) => {
                    const diffPct =
                      candidate.priceUsd > 0
                        ? ((row.price - candidate.priceUsd) / candidate.priceUsd) * 100
                        : 0;
                    const isActiveToggle =
                      row.key === 'high' || row.key === 'low' ? true : fibVisibility[row.key];
                    return (
                      <div
                        key={row.ratioLabel}
                        className={`flex items-center justify-between rounded-md border px-2.5 py-1.5 font-mono text-xs tabular-nums ${
                          row.isEntryBand
                            ? 'border-yellow-500/30 bg-yellow-500/5'
                            : 'border-slate-800/80 bg-[#0F1623]'
                        } ${!isActiveToggle ? 'opacity-45' : ''}`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`h-2 w-2 rounded-full shrink-0 ${row.dotClass}`} />
                          <div className="min-w-0">
                            <span className={`font-semibold ${row.colorClass}`}>
                              Fib {row.ratioLabel}
                            </span>
                            <span className="ml-1.5 text-[10px] text-slate-400 truncate">
                              {row.name}
                            </span>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-semibold text-slate-100">
                            {formatSwingPrice(row.price)}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {diffPct >= 0 ? '+' : ''}
                            {diffPct.toFixed(1)}%
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Execution Plan Summary inside Modal */}
              <div className="rounded-lg border border-slate-800 bg-[#0F1623] p-2.5 space-y-1.5 font-mono text-[11px] tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">
                    {isShort ? 'Safe Short Zone' : 'Safe Swing Entry'}
                  </span>
                  <span className={`font-semibold ${isShort ? 'text-rose-300' : 'text-emerald-300'}`}>
                    {formatSwingPrice(candidate.safeEntryZoneLow)} –{' '}
                    {formatSwingPrice(candidate.safeEntryZoneHigh)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Stop Loss</span>
                  <span className="text-red-300 font-semibold">
                    {formatSwingPrice(candidate.stopLossPrice)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">TP1 / TP2</span>
                  <span className="text-cyan-300 font-semibold">
                    {formatSwingPrice(candidate.target1Price)} /{' '}
                    {formatSwingPrice(candidate.target2Price)} ({candidate.riskRewardRatio}x)
                  </span>
                </div>
              </div>

              {/* Multi-Timeframe Confluence Summary */}
              {mtfData && mtfData.symbol === candidate.symbol && (
                <div className="rounded-lg border border-cyan-500/25 bg-[#0F1623] p-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-cyan-200">
                      {isShort ? 'Resistance' : 'Support'} Confluence 4H · 1D · 1W
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {mtfData.confluenceZones.length} zones
                    </span>
                  </div>
                  {mtfData.confluenceZones.length === 0 ? (
                    <p className="text-[11px] text-slate-400">
                      4H, 1D, and 1W Fibonacci levels are widely spread; use each timeframe&apos;s 0.618 as staged support targets.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-32 overflow-y-auto pr-0.5">
                      {mtfData.confluenceZones.slice(0, 4).map((zone, idx) => (
                        <div
                          key={`${zone.priceLevel}-${idx}`}
                          className="rounded border border-slate-800 bg-[#090D16] px-2 py-1.5 font-mono text-[10px] tabular-nums space-y-0.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-emerald-300">
                              {formatSwingPrice(zone.priceLevel)}
                            </span>
                            <span
                              className={
                                zone.strength.includes('3 TF') ? 'text-yellow-300' : 'text-cyan-300'
                              }
                            >
                              {zone.strength} (±{zone.spreadPct.toFixed(2)}%)
                            </span>
                          </div>
                          <p className="text-slate-400 truncate">{zone.labels.join(' + ')}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const SwingTradeView: React.FC<SwingTradeViewProps> = ({
  refreshRateSec = 5,
  isAutoRefreshPaused = false,
  telegramStatus,
  onSaveSwingTelegramSettings,
  onDetectTelegramChats,
  onRefreshTelegramStatus,
  requestedSubTab,
  requestedSymbol,
  onOpenTokenChartModal,
}) => {
  const [subTab, setSubTab] = useState<SwingSubTab>('screener');
  const [timeframe, setTimeframe] = useState<SwingTradeTimeframe>('4h');
  const [directionMode, setDirectionMode] = useState<SwingDirectionFilter>('auto');
  const [filterMode, setFilterMode] = useState<SwingFilterMode>('all');
  const [platformFilter, setPlatformFilter] = useState<SwingPlatformFilter>('all');
  const [sortMode, setSortMode] = useState<SwingSortMode>('score');
  const [minVolumeFilter, setMinVolumeFilter] = useState<'all' | '100k' | '500k' | '1m' | '10m'>('all');
  const [rsiFilterMode, setRsiFilterMode] = useState<'all' | 'oversold' | 'overbought' | 'extreme'>('all');
  const [searchInput, setSearchInput] = useState('');
  const [activeCustomSymbol, setActiveCustomSymbol] = useState('');

  const [scannerData, setScannerData] = useState<SwingTradeScannerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedSymbol, setSelectedSymbol] = useState<string>('HYPE');
  const [liveCandidate, setLiveCandidate] = useState<SwingTradeCandidate | null>(null);
  const [liveCoinLoading, setLiveCoinLoading] = useState<boolean>(false);
  const selectedSymbolRef = useRef<string>(selectedSymbol);
  selectedSymbolRef.current = selectedSymbol;
  const userSelectedSymbolRef = useRef<boolean>(false);
  const scannerDataRef = useRef<SwingTradeScannerResponse | null>(scannerData);
  scannerDataRef.current = scannerData;
  const liveReqIdRef = useRef<number>(0);

  const [chartModalOpen, setChartModalOpen] = useState(false);

  const [sentimentData, setSentimentData] = useState<SwingCoinSentimentResponse | null>(null);
  const [sentimentLoading, setSentimentLoading] = useState(false);
  const [sentimentError, setSentimentError] = useState<string | null>(null);
  const lastSentimentSymbolRef = useRef<string>('');

  const [supportNewsData, setSupportNewsData] = useState<SwingSupportNewsFeedResponse | null>(null);
  const [supportNewsLoading, setSupportNewsLoading] = useState(false);
  const [supportNewsError, setSupportNewsError] = useState<string | null>(null);
  const [supportNewsCoinFilter, setSupportNewsCoinFilter] = useState<string>('ALL');
  const lastSupportNewsKeyRef = useRef<string>('');

  // Golden Pocket (0.618 + Volume Surge) & AI Top-Down (1D -> 4H -> 30m -> 15m -> 5m -> 1m) State
  const [gpAiData, setGpAiData] = useState<SwingGoldenPocketAiResponse | null>(null);
  const [gpAiLoading, setGpAiLoading] = useState(false);
  const [gpAiError, setGpAiError] = useState<string | null>(null);

  // 30-Day Backtest Simulator State
  const [btParams, setBtParams] = useState<SwingBacktestParams>({
    symbol: 'HYPE',
    timeframe: '4h',
    directionMode: 'auto',
    fibEntryLow: 0.618,
    fibEntryHigh: 0.786,
    stochOversoldMax: 25,
    rsiOversoldMax: 35,
    useRsiFilter: false,
    tpMode: 'fib_0382',
    fixedTpPct: 12,
    slMode: 'below_fib_786',
    fixedSlPct: 6,
    lookbackBars: 48,
  });
  const [btCustomSymbolInput, setBtCustomSymbolInput] = useState('HYPE');
  const [btResult, setBtResult] = useState<SwingBacktestResponse | null>(null);
  const [btLoading, setBtLoading] = useState(false);
  const [btError, setBtError] = useState<string | null>(null);
  const btAutoRanRef = useRef(false);

  // Dedicated Swing Telegram Notification State
  const [swingTgChatId, setSwingTgChatId] = useState<string>(
    telegramStatus?.subscription.chatId ?? ''
  );
  const [swingTgMasterEnabled, setSwingTgMasterEnabled] = useState<boolean>(
    telegramStatus?.subscription.enabled ?? false
  );
  const [swingTgNotifyEnabled, setSwingTgNotifyEnabled] = useState<boolean>(
    telegramStatus?.subscription.notifySwingFibOversold ?? false
  );
  const [swingTgTimeframe, setSwingTgTimeframe] = useState<SwingTradeTimeframe>(
    telegramStatus?.subscription.swingTimeframe ?? '4h'
  );
  const [swingTgStochMax, setSwingTgStochMax] = useState<number>(
    telegramStatus?.subscription.swingStochOversoldThreshold ?? 25
  );
  const [swingTgRsiMax, setSwingTgRsiMax] = useState<number>(
    telegramStatus?.subscription.swingRsiOversoldThreshold ?? 35
  );
  const [swingTgWatchSymbols, setSwingTgWatchSymbols] = useState<string[]>(
    telegramStatus?.subscription.swingWatchSymbols ?? []
  );
  const [swingTgSaving, setSwingTgSaving] = useState(false);
  const [swingTgTesting, setSwingTgTesting] = useState(false);
  const [swingTgDetecting, setSwingTgDetecting] = useState(false);
  const [swingTgDetectedChats, setSwingTgDetectedChats] = useState<TelegramDetectedChat[]>([]);
  const [swingTgFeedback, setSwingTgFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (requestedSubTab) setSubTab(requestedSubTab);
  }, [requestedSubTab]);

  useEffect(() => {
    if (requestedSymbol) {
      const cleaned = normalizeCoinIdentifier(requestedSymbol);
      if (cleaned) {
        userSelectedSymbolRef.current = true;
        selectedSymbolRef.current = cleaned;
        setSelectedSymbol(cleaned);
        setLiveCandidate(null);
        setBtParams((prev) => ({ ...prev, symbol: cleaned }));
        setBtCustomSymbolInput(cleaned);
      }
    }
  }, [requestedSymbol]);

  useEffect(() => {
    const sub = telegramStatus?.subscription;
    if (!sub) return;
    setSwingTgChatId((prev) => (prev === '' ? sub.chatId : prev));
    setSwingTgMasterEnabled(sub.enabled);
    setSwingTgNotifyEnabled(Boolean(sub.notifySwingFibOversold));
    if (sub.swingTimeframe) setSwingTgTimeframe(sub.swingTimeframe);
    if (typeof sub.swingStochOversoldThreshold === 'number') {
      setSwingTgStochMax(sub.swingStochOversoldThreshold);
    }
    if (typeof sub.swingRsiOversoldThreshold === 'number') {
      setSwingTgRsiMax(sub.swingRsiOversoldThreshold);
    }
    if (Array.isArray(sub.swingWatchSymbols)) {
      setSwingTgWatchSymbols(sub.swingWatchSymbols);
    }
  }, [telegramStatus]);

  // Real-Time Single-Coin OHLCV Fetcher (ensures selected symbol chart + price + name are ALWAYS locked & live)
  const fetchLiveCoin = useCallback(
    async (
      symbol: string,
      tf: SwingTradeTimeframe,
      forceRefresh = false,
      dir: SwingDirectionFilter = directionMode
    ) => {
      const cleaned = normalizeCoinIdentifier(symbol);
      if (!cleaned) return;
      const reqId = ++liveReqIdRef.current;
      setLiveCoinLoading(true);
      try {
        const params = new URLSearchParams({
          symbol: cleaned,
          timeframe: tf,
          direction: dir,
        });
        if (forceRefresh) params.set('refresh', '1');
        const res = await fetch(`/api/swing-trade/live-coin?${params.toString()}`);
        if (!res.ok) return;
        const freshCoin = (await res.json()) as SwingTradeCandidate;
        if (reqId !== liveReqIdRef.current) return;
        const curSel = selectedSymbolRef.current;
        if (
          freshCoin.symbol !== curSel &&
          freshCoin.mintAddress?.toLowerCase() !== curSel.toLowerCase() &&
          curSel.length < 24
        ) {
          return;
        }
        setLiveCandidate(freshCoin);
        setScannerData((prev) => {
          if (!prev) return prev;
          const idx = prev.candidates.findIndex((c) => c.symbol === freshCoin.symbol);
          if (idx === -1) {
            return { ...prev, candidates: [freshCoin, ...prev.candidates] };
          }
          const next = [...prev.candidates];
          next[idx] = freshCoin;
          return { ...prev, candidates: next };
        });
      } catch {
        // Keep last valid snapshot if transient network glitch occurs
      } finally {
        if (reqId === liveReqIdRef.current) {
          setLiveCoinLoading(false);
        }
      }
    },
    [directionMode]
  );

  // Unified selector handler: locks selectedSymbol to clicked coin & keeps it synchronized everywhere
  const handleSelectCoin = useCallback(
    (rawSym: string, clearHidingFilters = true) => {
      const cleaned = normalizeCoinIdentifier(rawSym);
      if (!cleaned) return;
      userSelectedSymbolRef.current = true;
      selectedSymbolRef.current = cleaned;
      setSelectedSymbol(cleaned);
      setLiveCandidate(null);
      setBtParams((prev) => ({ ...prev, symbol: cleaned }));
      setBtCustomSymbolInput(cleaned);
      setError(null);

      if (clearHidingFilters) {
        const currentList = scannerDataRef.current?.candidates ?? [];
        const exists = currentList.find(
          (c) =>
            c.symbol === cleaned ||
            c.mintAddress?.toLowerCase() === cleaned.toLowerCase()
        );
        if (exists) {
          const isOscOk = Boolean(
            exists.isOscillatorConfirmed ??
              (exists.direction === 'SHORT'
                ? exists.isStochOverbought || exists.isRsiOverbought
                : exists.isStochOversold || exists.isRsiOversold)
          );
          const isRetraceMoving =
            exists.direction === 'SHORT'
              ? (exists.bounceFromLowPct ?? 0) >= 2
              : exists.pullbackFromHighPct <= -2;
          if (filterMode === 'fib_618_786_oversold' && !(exists.fib.inFib618To786 && isOscOk)) {
            setFilterMode('all');
          } else if (filterMode === 'oversold' && !isOscOk) {
            setFilterMode('all');
          } else if (filterMode === 'pullback_intact' && !(exists.trendIntact && isRetraceMoving)) {
            setFilterMode('all');
          }
        }
      }

      void fetchLiveCoin(cleaned, timeframe, false, directionMode);
    },
    [fetchLiveCoin, filterMode, timeframe, directionMode]
  );

  const fetchScanner = useCallback(
    async (
      forceRefresh = false,
      customSym = activeCustomSymbol,
      dir: SwingDirectionFilter = directionMode
    ) => {
      try {
        if (!scannerDataRef.current) setLoading(true);
        setError(null);
        const params = new URLSearchParams({ timeframe, direction: dir });
        if (customSym) params.set('symbol', customSym);
        if (forceRefresh) params.set('refresh', '1');
        const res = await fetch(`/api/swing-trade/scanner?${params.toString()}`);
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || 'Failed to load Swing Trade screener.');
        }
        const data = (await res.json()) as SwingTradeScannerResponse;
        setScannerData(data);

        const currentSelected = selectedSymbolRef.current;
        const qualifying = data.candidates.filter((c) => c.qualifiesSafeFibOversoldEntry);
        if (customSym) {
          const matchedCustom = data.candidates.find(
            (c) =>
              c.symbol === customSym.toUpperCase() ||
              c.mintAddress?.toLowerCase() === customSym.toLowerCase()
          );
          if (matchedCustom) {
            userSelectedSymbolRef.current = true;
            selectedSymbolRef.current = matchedCustom.symbol;
            setSelectedSymbol(matchedCustom.symbol);
          }
        } else if (!userSelectedSymbolRef.current) {
          if (!data.candidates.some((c) => c.symbol === currentSelected)) {
            if (qualifying.length > 0) {
              setSelectedSymbol(qualifying[0].symbol);
            } else if (data.candidates.length > 0) {
              setSelectedSymbol(data.candidates[0].symbol);
            }
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load Swing Trade screener.');
      } finally {
        setLoading(false);
      }
    },
    [timeframe, activeCustomSymbol, directionMode]
  );

  useEffect(() => {
    void fetchScanner(false);
    if (isAutoRefreshPaused) return;
    const pollMs = Math.max(15_000, refreshRateSec * 3000);
    const id = window.setInterval(() => {
      void fetchScanner(false);
    }, pollMs);
    return () => window.clearInterval(id);
  }, [fetchScanner, refreshRateSec, isAutoRefreshPaused]);

  // Dedicated Real-Time Selected Coin Chart Poller (shares 20s closed-candle cache unless user clicks Refresh)
  useEffect(() => {
    if (!selectedSymbol) return;
    setLiveCandidate((prev) =>
      prev &&
      (prev.symbol === selectedSymbol ||
        prev.mintAddress?.toLowerCase() === selectedSymbol.toLowerCase()) &&
      prev.timeframe === timeframe &&
      (directionMode === 'auto' ||
        prev.direction === (directionMode === 'short' ? 'SHORT' : 'LONG'))
        ? prev
        : null
    );
    void fetchLiveCoin(selectedSymbol, timeframe, false, directionMode);
    if (isAutoRefreshPaused) return;
    const livePollMs = Math.max(4_000, refreshRateSec * 1000);
    const id = window.setInterval(() => {
      void fetchLiveCoin(selectedSymbol, timeframe, false, directionMode);
    }, livePollMs);
    return () => window.clearInterval(id);
  }, [selectedSymbol, timeframe, directionMode, refreshRateSec, isAutoRefreshPaused, fetchLiveCoin]);

  const [brainTick, setBrainTick] = useState(0);
  useEffect(() => {
    const onBrainUpdate = () => setBrainTick((n) => n + 1);
    window.addEventListener(ADAPTIVE_UPDATE_EVENT, onBrainUpdate);
    return () => window.removeEventListener(ADAPTIVE_UPDATE_EVENT, onBrainUpdate);
  }, []);

  const candidates = scannerData?.candidates ?? [];

  const filteredCandidates = useMemo(() => {
    void brainTick;
    const q = searchInput.trim().toUpperCase();
    const list = candidates.filter((c) => {
      if (q) {
        const symHit = c.symbol.toUpperCase().includes(q);
        const nameHit = c.name.toUpperCase().includes(q);
        const mintHit = (c.mintAddress ?? '').toUpperCase().includes(q);
        const chainHit = (c.chainId ?? '').toUpperCase().includes(q);
        const platHit = (c.verifiedPlatforms ?? []).some((p) => p.toUpperCase().includes(q));
        if (!symHit && !nameHit && !mintHit && !chainHit && !platHit) {
          return false;
        }
      }

      if (platformFilter !== 'all') {
        const plats = (c.verifiedPlatforms ?? [c.sourceExchange]).map((p) => p.toLowerCase());
        if (platformFilter === 'cex_hl') {
          const hasCex = plats.some(
            (p) =>
              p.includes('hyperliquid') ||
              p.includes('binance') ||
              p.includes('okx') ||
              p.includes('gate') ||
              p.includes('mexc')
          );
          if (!hasCex) return false;
        } else if (platformFilter === 'coingecko') {
          if (!plats.some((p) => p.includes('coingecko'))) return false;
        } else if (platformFilter === 'dex_verified') {
          const hasDex =
            plats.some(
              (p) =>
                p.includes('dexscreener') ||
                p.includes('dexpaprika') ||
                p.includes('geckoterminal')
            ) || Boolean(c.pairAddress);
          if (!hasDex) return false;
        }
      }

      if (minVolumeFilter !== 'all') {
        const minUsd =
          minVolumeFilter === '100k'
            ? 100_000
            : minVolumeFilter === '500k'
            ? 500_000
            : minVolumeFilter === '1m'
            ? 1_000_000
            : 10_000_000;
        if (!Number.isFinite(c.volume24hUsd) || c.volume24hUsd < minUsd) {
          return false;
        }
      }

      if (rsiFilterMode !== 'all') {
        const isRsiOs = Boolean(c.isRsiOversold || c.rsi14 <= 38);
        const isRsiOb = Boolean(c.isRsiOverbought || c.rsi14 >= 62);
        if (rsiFilterMode === 'oversold' && !isRsiOs) return false;
        if (rsiFilterMode === 'overbought' && !isRsiOb) return false;
        if (rsiFilterMode === 'extreme' && !isRsiOs && !isRsiOb) return false;
      }

      const isOscOk = Boolean(
        c.isOscillatorConfirmed ??
          (c.direction === 'SHORT'
            ? c.isStochOverbought || c.isRsiOverbought
            : c.isStochOversold || c.isRsiOversold)
      );
      const isRetraceMoving =
        c.direction === 'SHORT' ? (c.bounceFromLowPct ?? 0) >= 2 : c.pullbackFromHighPct <= -2;

      if (filterMode === 'fib_618_786_oversold') {
        return c.fib.inFib618To786 && isOscOk;
      }
      if (filterMode === 'oversold') {
        return isOscOk;
      }
      if (filterMode === 'pullback_intact') {
        return c.trendIntact && isRetraceMoving;
      }
      return true;
    });

    const isSearching = q.length > 0;
    const scored = list.flatMap((c) => {
      if (!isSearching) {
        const ev = evaluateCandidateWithSystemBrain({
          mint: c.mintAddress || c.pairAddress || c.symbol,
          symbol: c.symbol,
          chainId: c.chainId,
          liquidityUsd: c.liquidityUsd,
          safetyScore: c.swingScore,
        });
        if (ev.blocked) return [];
        return [{ c, delta: ev.scoreDelta }];
      }
      return [{ c, delta: 0 }];
    });

    return scored
      .sort((a, b) => {
        if (sortMode === 'oversold') {
          const aExt = a.c.direction === 'SHORT' ? 100 - a.c.stochasticK : a.c.stochasticK;
          const bExt = b.c.direction === 'SHORT' ? 100 - b.c.stochasticK : b.c.stochasticK;
          const aRsiExt = a.c.direction === 'SHORT' ? 100 - a.c.rsi14 : a.c.rsi14;
          const bRsiExt = b.c.direction === 'SHORT' ? 100 - b.c.rsi14 : b.c.rsi14;
          return aExt - bExt || aRsiExt - bRsiExt;
        }
        if (sortMode === 'volume') {
          return b.c.volume24hUsd - a.c.volume24hUsd;
        }
        if (sortMode === 'platforms') {
          const countDiff =
            (b.c.verifiedPlatformCount ?? b.c.verifiedPlatforms?.length ?? 1) -
            (a.c.verifiedPlatformCount ?? a.c.verifiedPlatforms?.length ?? 1);
          if (countDiff !== 0) return countDiff;
          return b.c.swingScore + b.delta - (a.c.swingScore + a.delta);
        }
        return b.c.swingScore + b.delta - (a.c.swingScore + a.delta);
      })
      .map((x) => x.c);
  }, [candidates, filterMode, minVolumeFilter, platformFilter, rsiFilterMode, searchInput, sortMode, brainTick]);

  const rsiFilterCounts = useMemo(() => {
    let oversold = 0;
    let overbought = 0;
    for (const c of candidates) {
      if (c.isRsiOversold || c.rsi14 <= 38) oversold += 1;
      if (c.isRsiOverbought || c.rsi14 >= 62) overbought += 1;
    }
    return { oversold, overbought, extreme: oversold + overbought };
  }, [candidates]);

  const selectedCandidate = useMemo(() => {
    const dirMatches = (c: SwingTradeCandidate) =>
      directionMode === 'auto' ||
      c.direction === (directionMode === 'short' ? 'SHORT' : 'LONG');
    const symMatches = (c: SwingTradeCandidate) =>
      c.symbol === selectedSymbol ||
      c.mintAddress?.toLowerCase() === selectedSymbol.toLowerCase();

    if (
      liveCandidate &&
      symMatches(liveCandidate) &&
      liveCandidate.timeframe === timeframe &&
      dirMatches(liveCandidate)
    ) {
      return liveCandidate;
    }
    const exactMatch = candidates.find((c) => symMatches(c) && dirMatches(c));
    if (exactMatch) return exactMatch;
    if (userSelectedSymbolRef.current && liveCoinLoading) {
      return null;
    }
    const anyDirMatch = candidates.find((c) => symMatches(c));
    if (anyDirMatch) return anyDirMatch;
    return filteredCandidates[0] ?? candidates[0] ?? null;
  }, [liveCandidate, candidates, filteredCandidates, selectedSymbol, timeframe, directionMode, liveCoinLoading]);

  const supportAndOversoldCoins = useMemo(
    () =>
      candidates.filter(
        (c) =>
          c.fib.inFib618To786 ||
          c.fib.fibSafe ||
          Boolean(c.isOscillatorConfirmed ?? c.isOversoldAny)
      ),
    [candidates]
  );

  const fetchSupportNews = useCallback(
    async (coins: SwingTradeCandidate[], forceRefresh = false) => {
      const targetList = coins.slice(0, 6);
      if (targetList.length === 0) return;
      setSupportNewsLoading(true);
      setSupportNewsError(null);
      try {
        const res = await fetch('/api/swing-trade/support-news', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            coins: targetList.map((c) => ({
              symbol: c.symbol,
              name: c.name,
              fibZone: c.fib.currentFibZone,
              inFib618To786: c.fib.inFib618To786,
              rsi14: c.rsi14,
              stochasticK: c.stochasticK,
              isOversoldAny: c.isOversoldAny,
            })),
            forceRefresh,
          }),
        });
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || 'Failed to load support/oversold news headlines.');
        }
        const data = (await res.json()) as SwingSupportNewsFeedResponse;
        setSupportNewsData(data);
      } catch (err) {
        setSupportNewsError(
          err instanceof Error ? err.message : 'Failed to load X & crypto news.'
        );
      } finally {
        setSupportNewsLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (supportAndOversoldCoins.length === 0) return;
    const key = supportAndOversoldCoins
      .slice(0, 6)
      .map((c) => c.symbol)
      .join(',');
    if (lastSupportNewsKeyRef.current !== key) {
      lastSupportNewsKeyRef.current = key;
      void fetchSupportNews(supportAndOversoldCoins, false);
    }
    const timerId = window.setInterval(() => {
      void fetchSupportNews(supportAndOversoldCoins, true);
    }, 3_600_000);
    return () => {
      window.clearInterval(timerId);
    };
  }, [supportAndOversoldCoins, fetchSupportNews]);

  const fetchCoinSentiment = useCallback(
    async (coin: SwingTradeCandidate, forceRefresh = false) => {
      setSentimentLoading(true);
      setSentimentError(null);
      try {
        const res = await fetch('/api/swing-trade/sentiment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol: coin.symbol,
            name: coin.name,
            priceUsd: coin.priceUsd,
            pullbackFromHighPct: coin.pullbackFromHighPct,
            stochasticK: coin.stochasticK,
            fibZone: coin.fib.currentFibZone,
            forceRefresh,
          }),
        });
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || 'Failed to load X news & sentiment.');
        }
        const data = (await res.json()) as SwingCoinSentimentResponse;
        setSentimentData(data);
      } catch (err) {
        setSentimentError(err instanceof Error ? err.message : 'Failed to load X news & sentiment.');
      } finally {
        setSentimentLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!selectedCandidate) return;
    if (lastSentimentSymbolRef.current !== selectedCandidate.symbol) {
      lastSentimentSymbolRef.current = selectedCandidate.symbol;
      void fetchCoinSentiment(selectedCandidate, false);
    }
    const timerId = window.setInterval(() => {
      void fetchCoinSentiment(selectedCandidate, true);
    }, 3_600_000);
    return () => {
      window.clearInterval(timerId);
    };
  }, [selectedCandidate, fetchCoinSentiment]);

  const goldenPocketAlerts = useMemo(
    () => candidates.filter((c) => c.goldenPocketSignal?.detected),
    [candidates]
  );

  const runGoldenPocketAiAnalysis = useCallback(
    async (symbol: string) => {
      const cleaned = normalizeCoinIdentifier(symbol);
      if (!cleaned) return;
      setGpAiLoading(true);
      setGpAiError(null);
      try {
        const res = await fetch('/api/swing-trade/golden-pocket-ai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ symbol: cleaned, direction: directionMode }),
        });
        const json = (await res.json().catch(() => ({}))) as SwingGoldenPocketAiResponse & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(json.error || 'Failed to run Top-Down AI analysis (1D → 1m).');
        }
        setGpAiData(json);
      } catch (err) {
        setGpAiError(
          err instanceof Error ? err.message : 'Failed to run Top-Down AI analysis (1D → 1m).'
        );
      } finally {
        setGpAiLoading(false);
      }
    },
    [directionMode]
  );

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const rawTrimmed = searchInput.trim();
    if (!rawTrimmed) return;
    const isAddressLike = rawTrimmed.length >= 24 && /^[A-Za-z0-9]+$/.test(rawTrimmed);
    const cleaned = normalizeCoinIdentifier(rawTrimmed);
    if (!cleaned) return;
    userSelectedSymbolRef.current = true;
    setActiveCustomSymbol(cleaned);
    setLiveCandidate(null);
    if (!isAddressLike) {
      selectedSymbolRef.current = cleaned;
      setSelectedSymbol(cleaned);
    }
    void fetchScanner(true, cleaned);
  };

  const runBacktestSimulation = useCallback(
    async (overrideParams?: Partial<SwingBacktestParams>) => {
      const merged: SwingBacktestParams = {
        ...btParams,
        ...overrideParams,
      };
      const cleanedSym = normalizeCoinIdentifier(merged.symbol);
      if (!cleanedSym) {
        setBtError('Enter a valid coin symbol (e.g. HYPE, SUI, SOL, BTC, ONDO).');
        return;
      }
      merged.symbol = cleanedSym;
      setBtLoading(true);
      setBtError(null);
      try {
        const res = await fetch('/api/swing-trade/backtest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(merged),
        });
        const json = (await res.json().catch(() => ({}))) as SwingBacktestResponse & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(json.error || 'Failed to run 30-day backtest simulation.');
        }
        setBtResult(json);
      } catch (err) {
        setBtError(
          err instanceof Error ? err.message : 'Failed to run 30-day backtest simulation.'
        );
      } finally {
        setBtLoading(false);
      }
    },
    [btParams]
  );

  useEffect(() => {
    if (subTab === 'backtest' && !btAutoRanRef.current) {
      btAutoRanRef.current = true;
      void runBacktestSimulation({
        symbol: selectedSymbol || btParams.symbol,
      });
      setBtParams((prev) => ({ ...prev, symbol: selectedSymbol || prev.symbol }));
      setBtCustomSymbolInput(selectedSymbol || btParams.symbol);
    }
  }, [subTab, selectedSymbol, btParams.symbol, runBacktestSimulation]);

  const handleSaveSwingTelegram = async (
    overrideNotify?: boolean,
    overrideMasterEnabled?: boolean
  ) => {
    if (!onSaveSwingTelegramSettings) return;
    const nextNotify =
      typeof overrideNotify === 'boolean' ? overrideNotify : swingTgNotifyEnabled;
    const nextMaster =
      typeof overrideMasterEnabled === 'boolean'
        ? overrideMasterEnabled
        : nextNotify
        ? true
        : swingTgMasterEnabled;
    setSwingTgSaving(true);
    setSwingTgFeedback(null);
    try {
      const sub = telegramStatus?.subscription;
      await onSaveSwingTelegramSettings({
        chatId: swingTgChatId.trim(),
        enabled: nextMaster,
        notifyVolumeSpike: sub?.notifyVolumeSpike ?? true,
        notifyPriceTarget: sub?.notifyPriceTarget ?? true,
        notifyWhaleRepeat: sub?.notifyWhaleRepeat ?? true,
        notifyFollowedWhales: sub?.notifyFollowedWhales ?? true,
        notifyWatchlistPortfolio: sub?.notifyWatchlistPortfolio ?? true,
        notifySwingFibOversold: nextNotify,
        swingTimeframe: swingTgTimeframe,
        swingStochOversoldThreshold: swingTgStochMax,
        swingRsiOversoldThreshold: swingTgRsiMax,
        swingWatchSymbols: swingTgWatchSymbols,
      });
      setSwingTgNotifyEnabled(nextNotify);
      setSwingTgMasterEnabled(nextMaster);
      setSwingTgFeedback({
        type: 'ok',
        text:
          nextMaster && nextNotify
            ? `Swing Telegram alert active (${swingTgTimeframe.toUpperCase()} · Fib 0.618–0.786 + Stoch <= ${swingTgStochMax} / RSI <= ${swingTgRsiMax}). Server monitors automatically 24/7.`
            : 'Swing Telegram configuration saved (Swing alert status paused).',
      });
    } catch (err) {
      setSwingTgFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save Swing Telegram settings.',
      });
    } finally {
      setSwingTgSaving(false);
    }
  };

  const handleDetectSwingChats = async () => {
    if (!onDetectTelegramChats) return;
    setSwingTgDetecting(true);
    setSwingTgFeedback(null);
    try {
      const chats = await onDetectTelegramChats();
      setSwingTgDetectedChats(chats);
      if (chats.length > 0 && !swingTgChatId.trim()) {
        setSwingTgChatId(chats[0].chatId);
      }
      setSwingTgFeedback({
        type: 'ok',
        text: `${chats.length} chats found. Select a chat to fill the Chat ID.`,
      });
    } catch (err) {
      setSwingTgFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to detect Telegram Chat IDs.',
      });
    } finally {
      setSwingTgDetecting(false);
    }
  };

  const handleTestSwingTelegram = async () => {
    const targetChat = swingTgChatId.trim();
    if (!targetChat) {
      setSwingTgFeedback({
        type: 'err',
        text: 'Enter a Telegram Chat ID or click Detect Chat ID first.',
      });
      return;
    }
    setSwingTgTesting(true);
    setSwingTgFeedback(null);
    try {
      if (onSaveSwingTelegramSettings) {
        const sub = telegramStatus?.subscription;
        await onSaveSwingTelegramSettings({
          chatId: targetChat,
          enabled: true,
          notifyVolumeSpike: sub?.notifyVolumeSpike ?? true,
          notifyPriceTarget: sub?.notifyPriceTarget ?? true,
          notifyWhaleRepeat: sub?.notifyWhaleRepeat ?? true,
          notifyFollowedWhales: sub?.notifyFollowedWhales ?? true,
          notifyWatchlistPortfolio: sub?.notifyWatchlistPortfolio ?? true,
          notifySwingFibOversold: true,
          swingTimeframe: swingTgTimeframe,
          swingStochOversoldThreshold: swingTgStochMax,
          swingRsiOversoldThreshold: swingTgRsiMax,
          swingWatchSymbols: swingTgWatchSymbols,
        });
        setSwingTgMasterEnabled(true);
        setSwingTgNotifyEnabled(true);
      }

      const res = await fetch('/api/swing-trade/telegram/test', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...getSessionAuthHeaders(),
        },
        body: JSON.stringify({
          chatId: targetChat,
          symbol: selectedSymbol || 'HYPE',
          timeframe: swingTgTimeframe,
          stochThreshold: swingTgStochMax,
          rsiThreshold: swingTgRsiMax,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Failed to send Swing Telegram test message.');
      }
      await onRefreshTelegramStatus?.();
      setSwingTgFeedback({
        type: 'ok',
        text: `Test alert for Swing Fib 0.618–0.786 + Oversold sent to Chat ID ${targetChat}.`,
      });
    } catch (err) {
      setSwingTgFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to send Swing Telegram test message.',
      });
    } finally {
      setSwingTgTesting(false);
    }
  };

  const swingTelegramLogs = useMemo(
    () =>
      (telegramStatus?.subscription.deliveryLogs ?? []).filter(
        (l) => l.kind === 'swing_fib_oversold'
      ),
    [telegramStatus?.subscription.deliveryLogs]
  );

  return (
    <div className="space-y-6">
      {/* Top Swing Trade Header + Dedicated Workspace Sub-Tabs */}
      <section className="rounded-xl border border-slate-800 bg-[#0F1623] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3.5 border-b border-slate-800/80 pb-3.5 xl:flex-row xl:items-start xl:justify-between">
          <div className="space-y-1 w-full min-w-0 xl:flex-1">
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold leading-snug text-slate-100">
              <Target className="h-4 w-4 text-emerald-400 shrink-0" />
              <span className="text-balance">Two-Way Swing Fib (Long &amp; Short) · Auto Trend Detection</span>
              <span className="rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-cyan-300 whitespace-nowrap">
                Bullish Low→High · Bearish High→Low
              </span>
            </div>
            <p className="text-xs text-slate-400 max-w-3xl">
              Scans all coins verified on at least 1 platform (<strong className="text-slate-200">Hyperliquid, CoinGecko, CEX, DexScreener Verified</strong>) and automatically detects trend direction: <strong className="text-emerald-300">Long (Low → High + Oversold)</strong> during uptrends and <strong className="text-rose-300">Short (High → Low + Overbought)</strong> during downtrends inside <strong className="text-cyan-300">Fib 0.618–0.786</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {subTab === 'screener' && (
              <>
                <div className="inline-flex items-center rounded-lg border border-slate-800 bg-[#090D16] p-0.5">
                  {(
                    [
                      { id: 'auto', label: 'Auto (L+S)' },
                      { id: 'long', label: 'Long (L→H)' },
                      { id: 'short', label: 'Short (H→L)' },
                    ] as const
                  ).map((dir) => (
                    <button
                      key={dir.id}
                      type="button"
                      onClick={() => setDirectionMode(dir.id)}
                      className={`rounded-md px-2.5 py-1 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        directionMode === dir.id
                          ? dir.id === 'short'
                            ? 'bg-rose-500/20 text-rose-300'
                            : dir.id === 'long'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-cyan-500/20 text-cyan-200'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {dir.label}
                    </button>
                  ))}
                </div>
                <div className="inline-flex items-center rounded-lg border border-slate-800 bg-[#090D16] p-0.5">
                  {(['1h', '4h', '1d'] as SwingTradeTimeframe[]).map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setTimeframe(tf)}
                      className={`rounded-md px-2.5 py-1 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        timeframe === tf
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {tf.toUpperCase()}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void fetchScanner(true);
                    if (selectedSymbol) {
                      void fetchLiveCoin(selectedSymbol, timeframe, true, directionMode);
                    }
                  }}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#090D16] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500/40 hover:text-cyan-200 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                  <span>Refresh Chart</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Swing Sub-Tabs: Screener & Chart | 30-Day Backtest Simulator | Swing Telegram Alerts */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-800 bg-[#090D16] p-1">
            <button
              type="button"
              onClick={() => setSubTab('screener')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'screener'
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Target className="h-3.5 w-3.5" />
              <span>Screener &amp; Fib Chart ({scannerData?.fib618To786OversoldCount ?? 0} Ready)</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('ultra_strict')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'ultra_strict'
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/45'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Ultra-Strict Scan</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('backtest')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'backtest'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <FlaskConical className="h-3.5 w-3.5" />
              <span>Backtest Simulator (30 Days)</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('telegram')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'telegram'
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Send className="h-3.5 w-3.5" />
              <span>
                Swing Telegram Alerts{' '}
                {telegramStatus?.subscription.enabled &&
                telegramStatus?.subscription.notifySwingFibOversold
                  ? '(Active)'
                  : '(Setup)'}
              </span>
            </button>
          </div>

          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
            {subTab === 'screener' && scannerData?.updatedAt
              ? `Live Exchange OHLCV · ${new Date(scannerData.updatedAt).toLocaleTimeString('en-US')}`
              : subTab === 'backtest' && btResult
              ? `${btResult.sourceExchange} · ${btResult.candlesTested} candles (${btResult.daysTested} days)`
              : subTab === 'telegram'
              ? telegramStatus?.botConfigured
                ? `Bot ${telegramStatus.botUsername ? `@${telegramStatus.botUsername}` : 'Ready'} · 24/7 Push`
                : 'Server Telegram bot not configured'
              : 'Connecting to OHLCV feed...'}
          </span>
        </div>

        {subTab === 'screener' && (
          <>
            {/* Summary Metrics & Quick Priority + Verified Gem Chips */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-slate-400 mr-1">Focus &amp; Verified Coins:</span>
                {[...PRIORITY_COINS, ...VERIFIED_GEM_CHIPS].map((sym) => {
                  const matched = candidates.find((c) => c.symbol === sym);
                  const isSelected = selectedCandidate?.symbol === sym;
                  const isSafeEntry = Boolean(matched?.qualifiesSafeFibOversoldEntry);
                  const isGem = (VERIFIED_GEM_CHIPS as readonly string[]).includes(sym);
                  return (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => {
                        handleSelectCoin(sym, true);
                        if (!matched) {
                          setActiveCustomSymbol(sym);
                          setFilterMode('all');
                          setPlatformFilter('all');
                          void fetchScanner(true, sym);
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-xs transition-colors whitespace-nowrap shrink-0 ${
                        isSelected
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200 font-semibold'
                          : isSafeEntry
                          ? 'border-cyan-500/35 bg-[#090D16] text-slate-200 hover:border-cyan-400/60'
                          : isGem
                          ? 'border-purple-500/35 bg-[#090D16] text-purple-200 hover:border-purple-400/60'
                          : 'border-slate-800 bg-[#090D16] text-slate-400 hover:border-slate-600'
                      }`}
                    >
                      <span>{sym}</span>
                      {matched && (
                        <span
                          className={`text-[10px] tabular-nums ${
                            isSafeEntry ? 'text-emerald-400' : 'text-slate-500'
                          }`}
                        >
                          {matched.fib.inFib618To786 ? '0.618-786' : 'Fib'} · K:
                          {matched.stochasticK.toFixed(0)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <div className="relative flex-1 sm:flex-initial">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search symbol/mint (e.g. MONTRA, FLOAT, STONK)..."
                    className="w-full sm:w-64 rounded-lg border border-slate-800 bg-[#090D16] pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/50 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 whitespace-nowrap shrink-0"
                >
                  Scan Symbol
                </button>
              </form>
            </div>

            {/* Primary Screener Filter Tabs + Secondary Platform & Sort Bar */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setFilterMode('all')}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      filterMode === 'all'
                        ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                        : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    All Verified ≥1 Platform ({candidates.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterMode('fib_618_786_oversold')}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      filterMode === 'fib_618_786_oversold'
                        ? 'border-emerald-500/55 bg-emerald-500/15 text-emerald-200'
                        : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Safe Entry: 0.618–0.786 + Stoch/RSI ({scannerData?.fib618To786OversoldCount ?? 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterMode('oversold')}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      filterMode === 'oversold'
                        ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                        : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Stoch/RSI OS &amp; OB ({scannerData?.oversoldCount ?? 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterMode('pullback_intact')}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      filterMode === 'pullback_intact'
                        ? 'border-sky-500/50 bg-sky-500/15 text-sky-200'
                        : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Retrace &amp; Intact Trend ({scannerData?.pullbackIntactCount ?? 0})
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400 tabular-nums">
                  {typeof scannerData?.longCount === 'number' && typeof scannerData?.shortCount === 'number' && (
                    <span>
                      <span className="text-emerald-300">{scannerData.longCount} Long</span>
                      {' · '}
                      <span className="text-rose-300">{scannerData.shortCount} Short</span>
                    </span>
                  )}
                  {typeof scannerData?.verifiedUniverseCount === 'number' && (
                    <span>
                      {candidates.length}/{scannerData.verifiedUniverseCount} Verified Coins
                    </span>
                  )}
                </div>
              </div>

              {/* Secondary Platform Verification Filter + Sort Control */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#090D16] px-3 py-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-slate-400 mr-1">Filter Platform:</span>
                  {(
                    [
                      { id: 'all', label: 'All Platforms (≥1 Verified)' },
                      { id: 'cex_hl', label: 'CEX / Hyperliquid' },
                      { id: 'coingecko', label: 'CoinGecko Verified' },
                      { id: 'dex_verified', label: 'DexScreener / On-Chain' },
                    ] as const
                  ).map((pf) => (
                    <button
                      key={pf.id}
                      type="button"
                      onClick={() => setPlatformFilter(pf.id)}
                      className={`rounded border px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        platformFilter === pf.id
                          ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                          : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {pf.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0">
                  <label htmlFor="swing-volume-filter" className="text-[11px] text-slate-400">
                    24h Vol:
                  </label>
                  <select
                    id="swing-volume-filter"
                    value={minVolumeFilter}
                    onChange={(e) =>
                      setMinVolumeFilter(
                        e.target.value as 'all' | '100k' | '500k' | '1m' | '10m'
                      )
                    }
                    className={`w-full sm:w-auto max-w-full min-w-0 rounded border px-2 py-1 text-[11px] font-medium focus:border-cyan-500/50 focus:outline-none ${
                      minVolumeFilter !== 'all'
                        ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                        : 'border-slate-700 bg-[#0F1623] text-slate-200'
                    }`}
                  >
                    <option value="all">All 24h Volumes</option>
                    <option value="100k">&gt; $100K 24h Vol</option>
                    <option value="500k">&gt; $500K 24h Vol</option>
                    <option value="1m">&gt; $1M 24h Vol</option>
                    <option value="10m">&gt; $10M 24h Vol</option>
                  </select>

                  <label htmlFor="swing-sort-mode" className="text-[11px] text-slate-400">
                    Sort:
                  </label>
                  <select
                    id="swing-sort-mode"
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as SwingSortMode)}
                    className="w-full sm:w-auto max-w-full min-w-0 rounded border border-slate-700 bg-[#0F1623] px-2 py-1 text-[11px] font-medium text-slate-200 focus:border-cyan-500/50 focus:outline-none"
                  >
                    <option value="score">Highest Swing Score</option>
                    <option value="oversold">Extreme Stoch (OS / OB)</option>
                    <option value="volume">Largest 24h Volume</option>
                    <option value="platforms">Multi-Platform Verified</option>
                  </select>
                </div>
              </div>

              {/* Dedicated RSI(14) Oversold / Overbought Toggle Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-purple-500/25 bg-[#090D16] px-3 py-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-purple-300 mr-1">
                    RSI(14) Filter Toggle:
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setRsiFilterMode((prev) => (prev === 'extreme' ? 'all' : 'extreme'))
                    }
                    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      rsiFilterMode === 'extreme'
                        ? 'border-purple-400/60 bg-purple-500/20 text-purple-200'
                        : 'border-slate-800 bg-[#0F1623] text-slate-300 hover:border-purple-500/40'
                    }`}
                  >
                    <span>RSI OS &amp; OB ({rsiFilterCounts.extreme})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRsiFilterMode((prev) => (prev === 'oversold' ? 'all' : 'oversold'))
                    }
                    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      rsiFilterMode === 'oversold'
                        ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200'
                        : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:text-emerald-200'
                    }`}
                  >
                    <span>RSI Oversold ≤38 ({rsiFilterCounts.oversold})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRsiFilterMode((prev) => (prev === 'overbought' ? 'all' : 'overbought'))
                    }
                    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      rsiFilterMode === 'overbought'
                        ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                        : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:text-rose-200'
                    }`}
                  >
                    <span>RSI Overbought ≥62 ({rsiFilterCounts.overbought})</span>
                  </button>
                </div>
                {rsiFilterMode !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setRsiFilterMode('all')}
                    className="rounded border border-slate-700 bg-[#0F1623] px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:text-white"
                  >
                    Clear RSI Filter
                  </button>
                )}
              </div>
            </div>

            {error && (
              <div className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
                <span>{error}</span>
              </div>
            )}
          </>
        )}
      </section>

      {subTab === 'screener' && (
        <>
          {/* Golden Pocket Reversal Alert Detector (Fib 0.618 Bounce vs Massive Sell Breakdown / Fakeout) */}
          <section
            aria-label="Golden Pocket 0.618 and Volume Surge Alert Detector"
            className="rounded-xl border border-yellow-500/35 bg-[#0F1623] p-4 space-y-3"
          >
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-0.5 w-full min-w-0 lg:flex-1">
                <div className="flex flex-wrap items-center gap-2 text-sm font-semibold leading-snug text-slate-100">
                  <Zap className="h-4 w-4 text-yellow-400 shrink-0" />
                  <span className="text-balance">Golden Pocket Detector (Fib 0.618 + Volume Surge)</span>
                  <span className="rounded border border-yellow-500/40 bg-yellow-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-yellow-200 tabular-nums whitespace-nowrap">
                    {goldenPocketAlerts.length} Signals Detected
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-400">
                  Monitors bounces directly at <strong className="text-yellow-300">Fibonacci 0.618</strong> with volume surges, distinguishing healthy bounces vs{' '}
                  <strong className="text-amber-300">massive sell volume (trend break or fakeout risk)</strong> via staged AI analysis <strong className="text-cyan-300">1D → 4H → 30m → 15m → 5m → 1m</strong>.
                </p>
              </div>
              {selectedCandidate && (
                <button
                  type="button"
                  onClick={() => void runGoldenPocketAiAnalysis(selectedCandidate.symbol)}
                  disabled={gpAiLoading}
                  className="inline-flex items-center gap-1.5 self-start lg:self-auto rounded-lg border border-cyan-500/45 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Cpu className={`h-3.5 w-3.5 ${gpAiLoading ? 'animate-spin' : ''}`} />
                  <span>
                    {gpAiLoading
                      ? `Analyzing ${selectedCandidate.symbol}...`
                      : `Top-Down AI Analysis ${selectedCandidate.symbol} (1D → 1m)`}
                  </span>
                </button>
              )}
            </div>

            {goldenPocketAlerts.length === 0 ? (
              <div className="rounded-lg border border-slate-800 bg-[#090D16] px-3.5 py-2.5 text-xs text-slate-400">
                No coins are currently bouncing directly inside the 0.618 zone with an extreme volume surge on the {timeframe.toUpperCase()} timeframe. You can still click <strong className="text-cyan-300">Top-Down AI Analysis (1D → 1m)</strong> to inspect fakeout vs breakdown structure on the selected coin.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {goldenPocketAlerts.map((coin) => {
                  const gp = coin.goldenPocketSignal!;
                  const isMassiveSell = gp.massiveSellWarning;
                  return (
                    <div
                      key={coin.symbol}
                      className={`rounded-lg border p-3.5 space-y-2.5 ${
                        isMassiveSell
                          ? 'border-amber-500/45 bg-[#090D16]'
                          : 'border-emerald-500/45 bg-[#090D16]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-display text-sm font-bold text-slate-50">
                              {coin.symbol}
                            </span>
                            <span
                              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                isMassiveSell
                                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                                  : 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                              }`}
                            >
                              {isMassiveSell ? 'MASSIVE SELL / FAKEOUT WATCH' : 'GOLDEN POCKET BOUNCE'}
                            </span>
                          </div>
                          <p className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                            {formatSwingPrice(coin.priceUsd)} · Fib 0.618:{' '}
                            <span className="text-yellow-300">{formatSwingPrice(coin.fib.fib618)}</span>
                          </p>
                        </div>
                        <span className="font-mono text-[11px] font-semibold text-cyan-300 tabular-nums">
                          Vol {gp.volumeSurgeRatio.toFixed(2)}x
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-slate-400 tabular-nums">
                        <span>0.618 Dist: {gp.distanceTo0618Pct.toFixed(2)}%</span>
                        <span className={gp.sellVolumePct >= 58 ? 'text-amber-300 font-semibold' : 'text-emerald-300'}>
                          Sell Vol: {gp.sellVolumePct.toFixed(0)}%
                        </span>
                        <span>{gp.bounceConfirmed ? 'Bounce Confirmed' : 'Testing 0.618 Reaction'}</span>
                      </div>

                      <p className="text-xs text-slate-300 leading-relaxed">{gp.reason}</p>

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setFilterMode('all');
                            handleSelectCoin(coin.symbol, true);
                          }}
                          className="rounded border border-slate-700 bg-[#0F1623] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0"
                        >
                          View Chart
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFilterMode('all');
                            handleSelectCoin(coin.symbol, true);
                            void runGoldenPocketAiAnalysis(coin.symbol);
                          }}
                          disabled={gpAiLoading}
                          className="inline-flex items-center gap-1 rounded border border-cyan-500/45 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <Cpu className="h-3 w-3" />
                          <span>Analyze AI (1D → 1m)</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

      {/* Main Workspace Grid: Left Screener Table + Right Real-Time Chart & X Sentiment */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Screener List Table */}
        <section className="xl:col-span-5 min-w-0 rounded-xl border border-slate-800 bg-[#0F1623] overflow-hidden flex flex-col">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <h2 className="text-xs font-semibold text-slate-100">
              {filterMode === 'all'
                ? `All Verified ≥1 Platform Coins (${filteredCandidates.length})`
                : filterMode === 'fib_618_786_oversold'
                ? `Safe Entry Fib 0.618–0.786 & Oversold (${filteredCandidates.length})`
                : `Filtered Radar (${filteredCandidates.length} Coins)`}
            </h2>
            <span className="font-mono text-[11px] text-slate-400">Further Filterable</span>
          </div>

          <div className="overflow-x-auto max-h-[820px] overflow-y-auto">
            {loading && candidates.length === 0 ? (
              <div className="space-y-2 p-4">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <div
                    key={n}
                    className="h-14 animate-pulse rounded-lg border border-slate-800 bg-[#090D16]"
                  />
                ))}
              </div>
            ) : filteredCandidates.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <p className="text-xs text-slate-400">
                  No coins match the current filter combination on the {timeframe.toUpperCase()} timeframe.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setFilterMode('all');
                    setPlatformFilter('all');
                    setMinVolumeFilter('all');
                    setRsiFilterMode('all');
                    setSearchInput('');
                  }}
                  className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25"
                >
                  Reset &amp; Show All Verified Coins
                </button>
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-[#090D16] border-b border-slate-800 font-mono text-[10px] uppercase text-slate-400">
                  <tr>
                    <th className="py-2.5 px-3">Coin &amp; Trend</th>
                    <th className="py-2.5 px-2 text-right">Price / Move</th>
                    <th className="py-2.5 px-2">Fib 0.618–0.786</th>
                    <th className="py-2.5 px-3 text-right">RSI / Stoch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-xs">
                  {filteredCandidates.map((item) => {
                    const isSelected = selectedCandidate?.symbol === item.symbol;
                    const isShortItem = item.direction === 'SHORT';
                    const isOscOk = Boolean(item.isOscillatorConfirmed ?? item.isOversoldAny);
                    const platforms = item.verifiedPlatforms?.length
                      ? item.verifiedPlatforms
                      : [item.sourceExchange];
                    return (
                      <tr
                        key={item.symbol}
                        onClick={() => handleSelectCoin(item.symbol, false)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? isShortItem
                              ? 'bg-rose-500/10'
                              : 'bg-emerald-500/10'
                            : 'hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-2.5 px-3 align-top space-y-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-display font-bold text-slate-100">
                              {item.symbol}
                            </span>
                            <span
                              className={`rounded border px-1 py-0.5 font-mono text-[9px] font-bold uppercase ${
                                isShortItem
                                  ? 'border-rose-500/45 bg-rose-500/15 text-rose-300'
                                  : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                              }`}
                            >
                              {isShortItem ? 'SHORT' : 'LONG'}
                            </span>
                            {(item.reversalAnalysis?.phase === 'BULLISH_TO_BEARISH_CONFIRMED' ||
                              item.reversalAnalysis?.phase === 'BEARISH_TO_BULLISH_CONFIRMED') && (
                              <span
                                className={`rounded border px-1 py-0.5 font-mono text-[9px] font-bold uppercase ${
                                  item.reversalAnalysis.phase === 'BULLISH_TO_BEARISH_CONFIRMED'
                                    ? 'border-pink-500/45 bg-pink-500/15 text-pink-300'
                                    : 'border-sky-500/45 bg-sky-500/15 text-sky-300'
                                }`}
                                title={item.reversalAnalysis.reversalStatusLabel}
                              >
                                {item.reversalAnalysis.phase === 'BULLISH_TO_BEARISH_CONFIRMED' ? 'REV↓' : 'REV↑'}
                              </span>
                            )}
                            {item.qualifiesSafeFibOversoldEntry && (
                              <CheckCircle2
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  isShortItem ? 'text-rose-400' : 'text-emerald-400'
                                }`}
                              />
                            )}
                            {item.chainId && (
                              <span className="rounded border border-slate-700 bg-[#090D16] px-1 py-0.5 font-mono text-[9px] uppercase text-slate-400">
                                {item.chainId}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-400 truncate max-w-[130px]">
                            {item.name} · {item.category}
                          </p>
                          <div className="flex flex-wrap items-center gap-1">
                            {platforms.slice(0, 2).map((plat) => (
                              <span
                                key={plat}
                                className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[9px] text-cyan-200 whitespace-nowrap"
                              >
                                {plat}
                              </span>
                            ))}
                            {platforms.length > 2 && (
                              <span className="font-mono text-[9px] text-slate-400">
                                +{platforms.length - 2}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 px-2 text-right font-mono tabular-nums align-top">
                          <div className="font-semibold text-slate-100">
                            {formatSwingPrice(item.priceUsd)}
                          </div>
                          <div
                            className={`text-[11px] ${
                              isShortItem
                                ? (item.bounceFromLowPct ?? 0) >= 3
                                  ? 'text-rose-300'
                                  : 'text-slate-400'
                                : item.pullbackFromHighPct <= -3
                                ? 'text-amber-300'
                                : 'text-slate-400'
                            }`}
                          >
                            {isShortItem
                              ? `+${Math.max(0, item.bounceFromLowPct ?? 0).toFixed(1)}% from Low`
                              : `${item.pullbackFromHighPct.toFixed(1)}% from High`}
                          </div>
                        </td>

                        <td className="py-2.5 px-2 align-top font-mono tabular-nums">
                          <div
                            className={`text-[11px] font-medium ${
                              item.fib.inFib618To786
                                ? isShortItem
                                  ? 'text-rose-300'
                                  : 'text-emerald-300'
                                : 'text-slate-400'
                            }`}
                          >
                            {item.fib.inFib618To786 ? 'Inside 0.618–0.786' : item.fib.currentFibZone}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {formatSwingPrice(item.safeEntryZoneLow)} – {formatSwingPrice(item.safeEntryZoneHigh)}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 text-right font-mono tabular-nums align-top">
                          <div className="flex items-start justify-end gap-2">
                            <div>
                              <div
                                className={`font-semibold ${
                                  isOscOk
                                    ? isShortItem
                                      ? 'text-rose-400'
                                      : 'text-emerald-400'
                                    : 'text-slate-300'
                                }`}
                              >
                                RSI {item.rsi14.toFixed(0)} · K {item.stochasticK.toFixed(0)}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                D {item.stochasticD.toFixed(0)} · R:R {item.riskRewardRatio}x
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSelectCoin(item.symbol, false);
                                setChartModalOpen(true);
                              }}
                              title={`Open Fibonacci Chart Modal ${item.symbol}`}
                              aria-label={`Open Fibonacci Chart Modal ${item.symbol}`}
                              className="rounded border border-slate-700 bg-[#090D16] p-1 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200 shrink-0"
                            >
                              <Maximize2 className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>

        {/* Right: Real-Time Fibonacci + Stochastic Chart + Trade Plan + X & Crypto News Sentiment */}
        <section className="xl:col-span-7 min-w-0 space-y-5">
          {selectedCandidate ? (
            <>
              {/* Coin Detail Header + Chart + Trade Plan */}
              <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4 sm:p-5 space-y-4 overflow-hidden">
                <div className="flex flex-col gap-3 border-b border-slate-800/80 pb-3.5">
                  {/* Top Row: Coin Identity + Score Readout */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-lg font-bold text-slate-50">
                          {selectedCandidate.name} ({selectedCandidate.symbol})
                        </h3>
                        <span
                          className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                            selectedCandidate.direction === 'SHORT'
                              ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                              : 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          {selectedCandidate.direction === 'SHORT'
                            ? 'SHORT · Bearish (High→Low)'
                            : 'LONG · Bullish (Low→High)'}
                        </span>
                        <span className="font-mono text-xs text-slate-400">
                          · {selectedCandidate.sourceExchange} · TF {selectedCandidate.timeframe.toUpperCase()}
                        </span>
                        {selectedCandidate.chainId && (
                          <span className="rounded border border-slate-700 bg-[#090D16] px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-300">
                            {selectedCandidate.chainId}
                          </span>
                        )}
                        {selectedCandidate.dexUrl && (
                          <a
                            href={selectedCandidate.dexUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded border border-cyan-500/35 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] font-medium text-cyan-200 hover:bg-cyan-500/20 whitespace-nowrap"
                          >
                            <span>DEX Pool</span>
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        )}
                      </div>
                      <p className="font-mono text-xs text-slate-400 tabular-nums">
                        Price: <strong className="text-slate-100">{formatSwingPrice(selectedCandidate.priceUsd)}</strong>
                        {' · '}24h:{' '}
                        <span
                          className={
                            selectedCandidate.priceChange24h >= 0 ? 'text-emerald-400' : 'text-red-400'
                          }
                        >
                          {formatSignedPct(selectedCandidate.priceChange24h)}
                        </span>
                        {' · '}24h Vol: {formatCompactUsd(selectedCandidate.volume24hUsd)}
                        {typeof selectedCandidate.liquidityUsd === 'number' &&
                        selectedCandidate.liquidityUsd > 0
                          ? ` · Liq: ${formatCompactUsd(selectedCandidate.liquidityUsd)}`
                          : ''}
                      </p>
                      {(selectedCandidate.verifiedPlatforms?.length ?? 0) > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] text-slate-400">Verified on:</span>
                          {selectedCandidate.verifiedPlatforms!.map((plat) => (
                            <span
                              key={plat}
                              className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300"
                            >
                              {plat}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="font-mono text-[11px] text-slate-400 tabular-nums sm:text-right">
                      Swing Score: <strong className="text-slate-200">{selectedCandidate.swingScore}/100</strong>
                      {' · '}Updated: {new Date(selectedCandidate.updatedAt).toLocaleTimeString('en-US')}
                    </div>
                  </div>

                  {/* Bottom Action Row: Live Status, AI Top-Down, Chart Modals & Entry Readiness Badge */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="inline-flex items-center gap-1.5 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-1 font-mono text-[10px] font-semibold text-emerald-300 tabular-nums whitespace-nowrap">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        <span>
                          {liveCoinLoading ? `Syncing ${selectedCandidate.symbol}...` : 'REAL-TIME LIVE'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => void runGoldenPocketAiAnalysis(selectedCandidate.symbol)}
                        disabled={gpAiLoading}
                        className="inline-flex items-center gap-1.5 rounded-md border border-yellow-500/45 bg-yellow-500/15 px-2.5 py-1 text-xs font-medium text-yellow-200 hover:bg-yellow-500/25 disabled:opacity-50 transition-colors whitespace-nowrap"
                      >
                        <Cpu className={`h-3.5 w-3.5 shrink-0 ${gpAiLoading ? 'animate-spin' : ''}`} />
                        <span>
                          {gpAiLoading ? 'Analyzing AI...' : 'Analyze AI Top-Down (1D → 1m)'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setChartModalOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/45 bg-cyan-500/15 px-2.5 py-1 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 transition-colors whitespace-nowrap"
                      >
                        <Maximize2 className="h-3.5 w-3.5 shrink-0" />
                        <span>Open Chart Modal (4H · 1D · 1W)</span>
                      </button>
                      {selectedCandidate.mintAddress &&
                        selectedCandidate.pairAddress &&
                        onOpenTokenChartModal && (
                          <button
                            type="button"
                            onClick={() => onOpenTokenChartModal(selectedCandidate)}
                            className="inline-flex items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-200 hover:bg-sky-500/20 transition-colors whitespace-nowrap"
                          >
                            <Activity className="h-3.5 w-3.5 shrink-0" />
                            <span>Live DEX Modal</span>
                          </button>
                        )}
                    </div>

                    <div
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold max-w-full ${
                        selectedCandidate.entryReadiness === 'Ready to Enter (Pullback + Fib + Stoch OS)'
                          ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                          : selectedCandidate.entryReadiness === 'Ready to Short (Bounce + Fib + Stoch OB)'
                          ? 'border-rose-500/45 bg-rose-500/15 text-rose-300'
                          : selectedCandidate.entryReadiness === 'Watch Zone'
                          ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                          : 'border-red-500/40 bg-red-500/10 text-red-300'
                      }`}
                    >
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{selectedCandidate.entryReadiness}</span>
                    </div>
                  </div>
                </div>

                {/* Clear Explicit Swing Entry Point Banner (Explicit Entry + Fib Zone + Target C + Red SL) */}
                {(() => {
                  const isShortSel = selectedCandidate.direction === 'SHORT';
                  const explicitEntry = getSwingEntryPrice(selectedCandidate);
                  const diffPct =
                    selectedCandidate.priceUsd > 0
                      ? ((explicitEntry - selectedCandidate.priceUsd) / selectedCandidate.priceUsd) * 100
                      : 0;
                  const slPct =
                    explicitEntry > 0
                      ? ((selectedCandidate.stopLossPrice - explicitEntry) / explicitEntry) * 100
                      : 0;
                  const tp1Pct =
                    explicitEntry > 0
                      ? isShortSel
                        ? ((explicitEntry - selectedCandidate.target1Price) / explicitEntry) * 100
                        : ((selectedCandidate.target1Price - explicitEntry) / explicitEntry) * 100
                      : 0;
                  const actionStatus =
                    selectedCandidate.entryActionStatus ??
                    (isShortSel ? 'SET_LIMIT_SHORT' : 'SET_LIMIT_BUY');
                  const statusTone =
                    actionStatus === 'ENTRY_NOW'
                      ? isShortSel
                        ? 'border-rose-500/50 bg-rose-500/10 text-rose-200'
                        : 'border-emerald-500/50 bg-emerald-500/10 text-emerald-200'
                      : actionStatus === 'SET_LIMIT_BUY' || actionStatus === 'SET_LIMIT_SHORT'
                      ? 'border-cyan-500/45 bg-cyan-500/10 text-cyan-200'
                      : actionStatus === 'WAIT_PULLBACK' || actionStatus === 'WAIT_BOUNCE'
                      ? 'border-amber-500/45 bg-amber-500/10 text-amber-200'
                      : 'border-red-500/45 bg-red-500/10 text-red-200';

                  return (
                    <div
                      className={`rounded-lg border bg-[#090D16] p-3 space-y-2.5 ${
                        isShortSel ? 'border-rose-500/35' : 'border-emerald-500/35'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`font-mono text-[11px] font-bold uppercase tracking-wider ${
                              isShortSel ? 'text-rose-300' : 'text-emerald-300'
                            }`}
                          >
                            {isShortSel
                              ? `Swing Short Entry Point (${selectedCandidate.symbol})`
                              : `Swing Long Entry Point (${selectedCandidate.symbol})`}
                          </span>
                          <span className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${statusTone}`}>
                            {selectedCandidate.entryActionLabel ??
                              (isShortSel
                                ? 'Limit Short at Golden Pocket 0.618'
                                : 'Limit Buy at Golden Pocket 0.618')}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {Math.abs(diffPct) < 0.4
                            ? 'Current price is right at Entry Point!'
                            : `Distance to Entry Point: ${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(2)}%`}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 font-mono tabular-nums">
                        <div
                          className={`rounded border px-2.5 py-2 ${
                            isShortSel
                              ? 'border-rose-500/40 bg-rose-500/10'
                              : 'border-emerald-500/40 bg-emerald-500/10'
                          }`}
                        >
                          <p
                            className={`text-[10px] ${
                              isShortSel ? 'text-rose-300' : 'text-emerald-300'
                            }`}
                          >
                            {isShortSel ? 'Explicit Entry Point (Short)' : 'Explicit Entry Point (Buy)'}
                          </p>
                          <p className="mt-0.5 text-sm font-bold text-slate-50">
                            {formatSwingPrice(explicitEntry)}
                          </p>
                          <p
                            className={`text-[10px] ${
                              isShortSel ? 'text-rose-200/80' : 'text-emerald-200/80'
                            }`}
                          >
                            Layer 2 (0.786): {formatSwingPrice(selectedCandidate.fib.fib786)}
                          </p>
                        </div>

                        <div className="rounded border border-yellow-500/35 bg-yellow-500/5 px-2.5 py-2">
                          <p className="text-[10px] text-yellow-300">
                            {isShortSel ? 'High→Low 0.618–0.786' : 'Low→High 0.618–0.786'}
                          </p>
                          <p className="mt-0.5 text-xs font-semibold text-slate-100">
                            {formatSwingPrice(selectedCandidate.safeEntryZoneLow)} –{' '}
                            {formatSwingPrice(selectedCandidate.safeEntryZoneHigh)}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {selectedCandidate.fib.currentFibZone}
                          </p>
                        </div>

                        <div className="rounded border border-red-500/35 bg-red-500/5 px-2.5 py-2">
                          <p className="text-[10px] text-red-400">Stop Loss (Red Line)</p>
                          <p className="mt-0.5 text-sm font-bold text-red-300">
                            {formatSwingPrice(selectedCandidate.stopLossPrice)}
                          </p>
                          <p className="text-[10px] text-red-300/80">
                            Risk: {slPct >= 0 ? '+' : ''}
                            {slPct.toFixed(1)}%
                          </p>
                        </div>

                        <div className="rounded border border-purple-500/35 bg-purple-500/10 px-2.5 py-2">
                          <p className="text-[10px] text-purple-300">Target C (Purple Box)</p>
                          <p className="mt-0.5 text-sm font-bold text-purple-200">
                            {formatSwingPrice(selectedCandidate.target1Price)} ({isShortSel ? 'Gain ' : '+'}
                            {tp1Pct.toFixed(1)}%)
                          </p>
                          <p className="text-[10px] text-purple-200/80">
                            TP2: {formatSwingPrice(selectedCandidate.target2Price)} · R:R {selectedCandidate.riskRewardRatio}x
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Real-Time Multi-Pane Candlestick (Fib + A->B->C Wave + Purple Target Box + Volume) + Stochastic */}
                <SwingFibStochChart
                  key={`${selectedCandidate.symbol}-${selectedCandidate.timeframe}`}
                  candidate={selectedCandidate}
                />

                {/* Entry Plan Metrics Grid */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 font-mono tabular-nums">
                  <div className="rounded-lg border border-emerald-500/30 bg-[#090D16] p-2.5">
                    <p className="text-[10px] text-emerald-400">Safe Swing Entry Zone</p>
                    <p className="mt-0.5 text-xs font-semibold text-slate-100">
                      {formatSwingPrice(selectedCandidate.safeEntryZoneLow)} –{' '}
                      {formatSwingPrice(selectedCandidate.safeEntryZoneHigh)}
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      {selectedCandidate.fib.currentFibZone}
                    </p>
                  </div>

                  <div className="rounded-lg border border-red-500/30 bg-[#090D16] p-2.5">
                    <p className="text-[10px] text-red-400">Stop Loss (Invalidation)</p>
                    <p className="mt-0.5 text-xs font-semibold text-red-300">
                      {formatSwingPrice(selectedCandidate.stopLossPrice)}
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      {selectedCandidate.direction === 'SHORT' ? 'Above' : 'Below'} Fib 0.786 (
                      {formatSwingPrice(selectedCandidate.fib.fib786)})
                    </p>
                  </div>

                  <div className="rounded-lg border border-cyan-500/30 bg-[#090D16] p-2.5">
                    <p className="text-[10px] text-cyan-400">Profit Targets (TP1 / TP2)</p>
                    <p className="mt-0.5 text-xs font-semibold text-emerald-300">
                      {formatSwingPrice(selectedCandidate.target1Price)} /{' '}
                      {formatSwingPrice(selectedCandidate.target2Price)}
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      Risk:Reward {selectedCandidate.riskRewardRatio}x
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-2.5">
                    <p className="text-[10px] text-slate-400">RSI(14) &amp; Stochastic</p>
                    <p
                      className={`mt-0.5 text-xs font-semibold ${
                        Boolean(selectedCandidate.isOscillatorConfirmed ?? selectedCandidate.isOversoldAny)
                          ? selectedCandidate.direction === 'SHORT'
                            ? 'text-rose-400'
                            : 'text-emerald-400'
                          : 'text-slate-200'
                      }`}
                    >
                      RSI {selectedCandidate.rsi14.toFixed(1)} · {selectedCandidate.stochasticStatus}
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      EMA200: {formatSwingPrice(selectedCandidate.ema200)}
                    </p>
                  </div>
                </div>

                {/* Technical Checklist Reasons */}
                <ul className="space-y-1.5 rounded-lg border border-slate-800/90 bg-[#090D16] p-3 text-xs text-slate-300">
                  {selectedCandidate.reasons.map((r, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <Activity className="h-3.5 w-3.5 text-cyan-400 shrink-0 mt-0.5" />
                      <span>{r}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* AI Top-Down Chart Analysis Panel (1D -> 4H -> 30m -> 15m -> 5m -> 1m) */}
              {(gpAiLoading || gpAiError || gpAiData) && (
                <div className="rounded-xl border border-cyan-500/35 bg-[#0F1623] p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-3">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-100">
                        <Cpu className="h-4 w-4 text-cyan-400 shrink-0" />
                        <span>
                          Top-Down Golden Pocket AI Analysis ·{' '}
                          {gpAiData?.symbol ?? selectedCandidate.symbol}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">
                          (1D → 4H → 30m → 15m → 5m → 1m)
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400">
                        Verifies whether selling pressure at Fib 0.618 is a valid reversal, bear-trap fakeout, or trend breakdown driven by massive sell volume.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void runGoldenPocketAiAnalysis(gpAiData?.symbol ?? selectedCandidate.symbol)
                      }
                      disabled={gpAiLoading}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${gpAiLoading ? 'animate-spin' : ''}`} />
                      <span>Re-Analyze</span>
                    </button>
                  </div>

                  {gpAiLoading ? (
                    <div className="space-y-2.5">
                      <div className="h-16 animate-pulse rounded-lg border border-slate-800 bg-[#090D16]" />
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {[1, 2, 3, 4, 5, 6].map((n) => (
                          <div
                            key={n}
                            className="h-24 animate-pulse rounded-lg border border-slate-800 bg-[#090D16]"
                          />
                        ))}
                      </div>
                    </div>
                  ) : gpAiError ? (
                    <div className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
                      <span>{gpAiError}</span>
                    </div>
                  ) : gpAiData ? (
                    <div className="space-y-4">
                      {/* Step 1: Overall Verdict & Beginner Summary */}
                      <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-800/80 pb-2.5">
                          <div className="space-y-1">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-xs font-semibold ${
                                gpAiData.verdict === 'GOLDEN_POCKET_REVERSAL_VALID'
                                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                                  : gpAiData.verdict === 'FAKEOUT_POTENTIAL_RECLAIM'
                                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                                  : 'border-red-500/50 bg-red-500/15 text-red-300'
                              }`}
                            >
                              {gpAiData.direction === 'SHORT' ? 'SHORT · ' : ''}
                              {gpAiData.verdict === 'GOLDEN_POCKET_REVERSAL_VALID'
                                ? gpAiData.direction === 'SHORT'
                                  ? 'VALID GOLDEN POCKET SHORT REJECTION'
                                  : 'VALID GOLDEN POCKET REVERSAL'
                                : gpAiData.verdict === 'FAKEOUT_POTENTIAL_RECLAIM'
                                ? 'FAKEOUT WATCH / WAIT FOR CONFIRMATION'
                                : gpAiData.direction === 'SHORT'
                                ? 'SHORT SQUEEZE / STRUCTURE BROKEN'
                                : 'BROKEN TREND / MASSIVE SELL VOLUME'}
                            </span>
                            <p className="text-[11px] text-slate-300">
                              {gpAiData.verdict === 'GOLDEN_POCKET_REVERSAL_VALID'
                                ? gpAiData.direction === 'SHORT'
                                  ? 'Sellers are rejecting price cleanly at the High→Low 0.618 resistance zone.'
                                  : 'Buyers are defending the key 0.618 support zone cleanly.'
                                : gpAiData.verdict === 'FAKEOUT_POTENTIAL_RECLAIM'
                                ? gpAiData.direction === 'SHORT'
                                  ? 'Wait for price to reject back below the confirmation price before shorting.'
                                  : 'Wait for price to climb back above the confirmation price before entering.'
                                : gpAiData.direction === 'SHORT'
                                ? 'Heavy buying broke above resistance — avoid shorting until downtrend resumes.'
                                : 'Heavy selling broke support — avoid buying until structure stabilizes.'}
                            </p>
                          </div>
                          <span className="font-mono text-xs text-slate-300 tabular-nums">
                            AI Confidence:{' '}
                            <strong translate="no" className="notranslate text-cyan-300">
                              {gpAiData.confidencePct}%
                            </strong>{' '}
                            <span translate="no" className="notranslate text-slate-400">
                              · {gpAiData.model}
                            </span>
                          </span>
                        </div>

                        <div className="space-y-2 text-xs">
                          <div>
                            <span className="block text-[11px] font-semibold text-slate-300 mb-0.5">
                              1. Overall Market Read
                            </span>
                            <p className="text-slate-100 leading-relaxed">{gpAiData.summary}</p>
                          </div>

                          <div className="rounded-lg border border-amber-500/20 bg-amber-500/[0.05] px-3 py-2">
                            <span className="block text-[11px] font-semibold text-amber-300 mb-0.5">
                              2. {gpAiData.direction === 'SHORT' ? 'Buy Squeeze & Volume Check' : 'Sell Pressure Check'}
                            </span>
                            <p className="text-amber-100 leading-relaxed">{gpAiData.sellVolumeDiagnosis}</p>
                          </div>
                        </div>

                        {/* Step 2: Key Entry & Safety Levels */}
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 pt-1">
                          <div className="rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2 space-y-0.5">
                            <span className="text-slate-400 block text-[10px] uppercase tracking-wider">
                              Suggested Entry Plan
                            </span>
                            <span className="text-xs text-slate-100 leading-snug block">
                              {gpAiData.entryPlan}
                            </span>
                          </div>
                          <div className="rounded-lg border border-emerald-500/25 bg-[#0F1623] px-3 py-2 space-y-0.5">
                            <span className="text-emerald-400 block text-[10px] uppercase tracking-wider">
                              {gpAiData.direction === 'SHORT'
                                ? 'Confirmation Price (Rejection)'
                                : 'Confirmation Price (Reclaim)'}
                            </span>
                            <span translate="no" className="notranslate font-mono text-xs text-emerald-300 font-semibold tabular-nums block">
                              {formatSwingPrice(gpAiData.reclaimTriggerPrice)}
                            </span>
                            <span className="text-[10px] text-slate-400 block">
                              {gpAiData.direction === 'SHORT'
                                ? 'Safer to short once candles reject below this price'
                                : 'Safer to buy once candles hold above this price'}
                            </span>
                          </div>
                          <div className="rounded-lg border border-red-500/25 bg-[#0F1623] px-3 py-2 space-y-0.5">
                            <span className="text-red-400 block text-[10px] uppercase tracking-wider">
                              Safety Exit (Invalidation)
                            </span>
                            <span translate="no" className="notranslate font-mono text-xs text-red-300 font-semibold tabular-nums block">
                              {formatSwingPrice(gpAiData.invalidationPrice)}
                            </span>
                            <span className="text-[10px] text-slate-400 block">
                              {gpAiData.direction === 'SHORT'
                                ? 'Short fails if candles close above this ceiling'
                                : 'Setup fails if candles break below this floor'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Ordered Top-Down Sequence Cards: 1D -> 4H -> 30m -> 15m -> 5m -> 1m */}
                      <div className="space-y-2.5">
                        <div>
                          <p className="text-xs font-semibold text-slate-200">
                            3. Step-by-Step Timeframe Check (
                            <span translate="no" className="notranslate font-mono text-[11px] text-cyan-300">
                              1D → 4H → 30m → 15m → 5m → 1m
                            </span>
                            )
                          </p>
                          <p className="text-[11px] text-slate-400">
                            Big timeframes show the main trend direction; small timeframes show exact entry timing.
                          </p>
                        </div>
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                          {gpAiData.timeframeSequence.map((step, idx) => (
                            <div
                              key={step.timeframe}
                              className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2 border-b border-slate-800/70 pb-1.5">
                                <span translate="no" className="notranslate font-mono text-xs font-bold text-slate-100">
                                  Step {idx + 1} · {step.timeframe.toUpperCase()}
                                </span>
                                <span
                                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                    step.trendBias === 'Bullish'
                                      ? 'bg-emerald-500/15 text-emerald-300'
                                      : step.trendBias === 'Bearish'
                                      ? 'bg-red-500/15 text-red-300'
                                      : 'bg-amber-500/15 text-amber-200'
                                  }`}
                                >
                                  {step.trendBias}
                                </span>
                              </div>
                              <p className="text-[11px] text-cyan-300">
                                <span className="text-slate-400">0.618 Zone: </span>
                                {step.fib0618Relation}
                              </p>
                              <p className="text-[11px] text-slate-300">
                                <span className="text-slate-400">Volume: </span>
                                {step.volumeSignal}
                              </p>
                              <p className="text-xs text-slate-200 leading-relaxed pt-0.5">
                                {step.priceActionNote}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              )}

              {/* Live News & X (Twitter) Sentiment Panel */}
              <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                      <Newspaper className="h-4 w-4 text-cyan-400 shrink-0" />
                      <span>X (Twitter) News &amp; Sentiment · {selectedCandidate.symbol}</span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Aggregated X community sentiment &amp; breaking crypto news for swing fundamental confirmation
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <a
                      href={`https://x.com/search?q=${encodeURIComponent(
                        `$${selectedCandidate.symbol} OR ${selectedCandidate.name}`
                      )}&src=typed_query&f=live`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#090D16] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500/40 hover:text-cyan-200 whitespace-nowrap shrink-0"
                    >
                      <span>Open Live X</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => void fetchCoinSentiment(selectedCandidate, true)}
                      disabled={sentimentLoading}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${sentimentLoading ? 'animate-spin' : ''}`} />
                      <span>Refresh News &amp; X</span>
                    </button>
                  </div>
                </div>

                {sentimentLoading && !sentimentData ? (
                  <div className="space-y-2.5">
                    <div className="h-16 animate-pulse rounded-lg border border-slate-800 bg-[#090D16]" />
                    <div className="h-24 animate-pulse rounded-lg border border-slate-800 bg-[#090D16]" />
                  </div>
                ) : sentimentError ? (
                  <div className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
                    <span>{sentimentError}</span>
                  </div>
                ) : sentimentData ? (
                  <div className="space-y-3.5">
                    {sentimentData.warning && (
                      <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                        {sentimentData.warning}
                      </div>
                    )}

                    {/* Overall Sentiment Summary Strip */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                      <div className="sm:col-span-4 rounded-lg border border-slate-800 bg-[#090D16] p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-slate-400">Dominant Sentiment</span>
                          {sentimentData.overallSentiment === 'Bullish' ? (
                            <TrendingUp className="h-4 w-4 text-emerald-400" />
                          ) : sentimentData.overallSentiment === 'Bearish' ? (
                            <TrendingDown className="h-4 w-4 text-red-400" />
                          ) : (
                            <Activity className="h-4 w-4 text-amber-300" />
                          )}
                        </div>
                        <div className="mt-1 flex items-baseline justify-between">
                          <span
                            className={`font-display text-lg font-bold ${
                              sentimentData.overallSentiment === 'Bullish'
                                ? 'text-emerald-400'
                                : sentimentData.overallSentiment === 'Bearish'
                                ? 'text-red-400'
                                : 'text-amber-300'
                            }`}
                          >
                            {sentimentData.overallSentiment.toUpperCase()}
                          </span>
                          <span className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
                            {sentimentData.sentimentScore}/100
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-[10px] text-slate-500">
                          {sentimentData.engine === 'gemini-search-grounding'
                            ? 'Gemini Search & X Grounding'
                            : 'Live Crypto & X News Wire'}
                        </p>
                      </div>

                      <div className="sm:col-span-8 rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1.5 text-xs">
                        <div className="flex items-start gap-2 text-slate-200">
                          <Sparkles className="h-3.5 w-3.5 text-cyan-400 shrink-0 mt-0.5" />
                          <p>{sentimentData.xSentimentSummary}</p>
                        </div>
                        <p className="text-[11px] text-emerald-300">
                          <strong>Catalyst:</strong> {sentimentData.catalystSummary}
                        </p>
                        <p className="text-[11px] text-amber-300">
                          <strong>Risk:</strong> {sentimentData.riskNote}
                        </p>
                      </div>
                    </div>

                    {/* News & X Feed Items */}
                    <div className="space-y-2">
                      {sentimentData.items.length === 0 ? (
                        <p className="text-xs text-slate-400">
                          No recent news or posts yet for {selectedCandidate.symbol}. Use the &quot;Open Live X&quot; button above.
                        </p>
                      ) : (
                        sentimentData.items.map((news) => (
                          <a
                            key={news.id}
                            href={news.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block rounded-lg border border-slate-800 bg-[#090D16] p-3 hover:border-cyan-500/40 transition-colors"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <div className="flex items-center gap-2 font-mono text-slate-400">
                                <span
                                  className={
                                    news.platform === 'X (Twitter)'
                                      ? 'text-cyan-300 font-semibold'
                                      : 'text-slate-300 font-semibold'
                                  }
                                >
                                  {news.platform}
                                </span>
                                <span>· {news.author}</span>
                                <span>· {new Date(news.publishedAt).toLocaleDateString('en-US')}</span>
                              </div>
                              <div className="flex items-center gap-1.5 font-mono">
                                <span
                                  className={`inline-flex items-center gap-0.5 font-semibold ${
                                    news.sentiment === 'Bullish'
                                      ? 'text-emerald-400'
                                      : news.sentiment === 'Bearish'
                                      ? 'text-red-400'
                                      : 'text-amber-300'
                                  }`}
                                >
                                  {news.sentiment === 'Bullish' ? (
                                    <ArrowUpRight className="h-3 w-3" />
                                  ) : news.sentiment === 'Bearish' ? (
                                    <ArrowDownRight className="h-3 w-3" />
                                  ) : null}
                                  {news.sentiment}
                                </span>
                                <ExternalLink className="h-3 w-3 text-slate-500" />
                              </div>
                            </div>
                            <p className="mt-1 text-xs font-medium text-slate-100 leading-snug">
                              {news.title}
                            </p>
                            {news.summary && news.summary !== news.title && (
                              <p className="mt-1 text-[11px] text-slate-400 leading-relaxed">
                                {news.summary}
                              </p>
                            )}
                          </a>
                        ))
                      )}
                    </div>

                    {/* Google Grounding Citations if available */}
                    {sentimentData.groundingSources.length > 0 && (
                      <div className="border-t border-slate-800/80 pt-2.5">
                        <p className="text-[10px] font-mono uppercase text-slate-500 mb-1.5">
                          Verified Web &amp; X Grounding Sources:
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {sentimentData.groundingSources.map((src, i) => (
                            <a
                              key={`${src.url}-${i}`}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded border border-slate-800 bg-[#090D16] px-2 py-1 text-[11px] text-cyan-300 hover:border-cyan-500/40"
                            >
                              <span className="truncate max-w-[200px]">{src.title}</span>
                              <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            </>
          ) : liveCoinLoading && selectedSymbol ? (
            <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-8 text-center space-y-2">
              <RefreshCw className="mx-auto h-5 w-5 animate-spin text-cyan-400" />
              <p className="text-sm font-semibold text-slate-100">
                Loading Real-Time &amp; Fibonacci Data for {selectedSymbol}...
              </p>
              <p className="text-xs text-slate-400">
                Syncing {timeframe.toUpperCase()} candles, live price, and entry levels for {selectedSymbol}.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-8 text-center text-xs text-slate-400">
              Select a coin from the left list or search for a verified coin symbol to inspect its Fibonacci chart, Stochastic, and real-time X news.
            </div>
          )}
        </section>
      </div>

      {/* Dedicated Real-Time News & X Integration Panel for Fibonacci Support / Oversold Coins (Google Search) */}
      <section
        aria-label="Real-Time X and Crypto Media News Integration for Fibonacci Support and Oversold Coins"
        className="rounded-xl border border-slate-800 bg-[#0F1623] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Newspaper className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>Real-Time News Integration (X &amp; Crypto News Platforms · Google Search)</span>
            </div>
            <p className="text-xs text-slate-400">
              Latest headlines from <strong className="text-cyan-300">X (Twitter)</strong> &amp; crypto news outlets specifically for coins currently in <strong className="text-emerald-300">Fibonacci support (0.618–0.786)</strong> or <strong className="text-amber-300">Oversold</strong> conditions.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void fetchSupportNews(supportAndOversoldCoins, true)}
            disabled={supportNewsLoading || supportAndOversoldCoins.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${supportNewsLoading ? 'animate-spin' : ''}`} />
            <span>Search Latest Google &amp; X News</span>
          </button>
        </div>

        {/* Covered Coins Quick Filter */}
        {supportNewsData && supportNewsData.coinsCovered.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSupportNewsCoinFilter('ALL')}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                supportNewsCoinFilter === 'ALL'
                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                  : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
              }`}
            >
              All Support/Oversold Coins ({supportNewsData.headlines.length})
            </button>
            {supportNewsData.coinsCovered.map((c) => (
              <button
                key={c.symbol}
                type="button"
                onClick={() => setSupportNewsCoinFilter(c.symbol)}
                className={`rounded-md border px-2.5 py-1 font-mono text-xs transition-colors whitespace-nowrap shrink-0 ${
                  supportNewsCoinFilter === c.symbol
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-slate-800 bg-[#090D16] text-slate-300 hover:border-slate-600'
                }`}
              >
                {c.symbol} · {c.supportReason}
              </button>
            ))}
          </div>
        )}

        {supportNewsData?.warning && (
          <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
            {supportNewsData.warning}
          </div>
        )}

        {supportNewsLoading && !supportNewsData ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-24 animate-pulse rounded-lg border border-slate-800 bg-[#090D16]"
              />
            ))}
          </div>
        ) : supportNewsError ? (
          <div className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
            <span>{supportNewsError}</span>
          </div>
        ) : supportNewsData && supportNewsData.headlines.length > 0 ? (
          <>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {supportNewsData.headlines
                .filter(
                  (h) => supportNewsCoinFilter === 'ALL' || h.symbol === supportNewsCoinFilter
                )
                .map((item) => (
                  <a
                    key={item.id}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 hover:border-cyan-500/45 transition-colors flex flex-col justify-between gap-2"
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-emerald-300">{item.symbol}</span>
                          <span className="text-slate-500">·</span>
                          <span
                            className={
                              item.platform === 'X (Twitter)'
                                ? 'text-cyan-300 font-semibold'
                                : 'text-slate-300 font-semibold'
                            }
                          >
                            {item.platform}
                          </span>
                          <span className="text-slate-500">· {item.sourceName}</span>
                        </div>
                        <span
                          className={`inline-flex items-center gap-0.5 font-semibold ${
                            item.sentiment === 'Bullish'
                              ? 'text-emerald-400'
                              : item.sentiment === 'Bearish'
                              ? 'text-red-400'
                              : 'text-amber-300'
                          }`}
                        >
                          {item.sentiment === 'Bullish' ? (
                            <ArrowUpRight className="h-3 w-3" />
                          ) : item.sentiment === 'Bearish' ? (
                            <ArrowDownRight className="h-3 w-3" />
                          ) : null}
                          {item.sentiment}
                        </span>
                      </div>

                      <p className="text-xs font-semibold text-slate-100 leading-snug">
                        {item.title}
                      </p>
                      {item.summary && item.summary !== item.title && (
                        <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-2">
                          {item.summary}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between border-t border-slate-800/80 pt-2 font-mono text-[10px] text-slate-500">
                      <span>{item.supportReason}</span>
                      <span className="inline-flex items-center gap-1 text-cyan-300">
                        {new Date(item.publishedAt).toLocaleDateString('en-US')}
                        <ExternalLink className="h-2.5 w-2.5" />
                      </span>
                    </div>
                  </a>
                ))}
            </div>

            {supportNewsData.groundingSources.length > 0 && (
              <div className="border-t border-slate-800/80 pt-3">
                <p className="text-[10px] font-mono uppercase text-slate-500 mb-1.5">
                  Google Search References (X &amp; Crypto News Outlets):
                </p>
                <div className="flex flex-wrap gap-2">
                  {supportNewsData.groundingSources.map((src, idx) => (
                    <a
                      key={`${src.url}-${idx}`}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-slate-800 bg-[#090D16] px-2 py-1 text-[11px] text-cyan-300 hover:border-cyan-500/40"
                    >
                      <span className="truncate max-w-[220px]">{src.title}</span>
                      <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="text-xs text-slate-400">
            Waiting for coins in the Fibonacci support or oversold zone to fetch the latest X &amp; crypto news headlines.
          </p>
        )}
      </section>
        </>
      )}

      {subTab === 'backtest' && (
        <section
          aria-label="30-Day Fibonacci and Stochastic Backtest Simulator"
          className="space-y-6"
        >
          {/* Parameters & Controls Card */}
          <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4 sm:p-5 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-3.5">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <FlaskConical className="h-4 w-4 text-cyan-400 shrink-0" />
                  <span>Backtest Simulator (30-Day Historical · Zero Look-Ahead)</span>
                </div>
                <p className="text-xs text-slate-400">
                  Tests accuracy of <strong className="text-yellow-300">Fibonacci Retracement (Low→High / High→Low)</strong> + <strong className="text-cyan-300">Stochastic/RSI OS &amp; OB</strong> entry rules across Auto, Long, or Short trends on real 30-day candles.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void runBacktestSimulation()}
                disabled={btLoading}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                {btLoading ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                <span>{btLoading ? 'Calculating Backtest...' : 'Run 30-Day Backtest'}</span>
              </button>
            </div>

            {/* Row 1: Symbol + Direction Mode + Timeframe + Lookback */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="lg:col-span-6 min-w-0 space-y-2">
                <label className="block text-xs font-medium text-slate-300">
                  Test Coin (Quick Select or Type Symbol)
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {BACKTEST_QUICK_SYMBOLS.map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      translate="no"
                      onClick={() => {
                        setBtParams((prev) => ({ ...prev, symbol: sym }));
                        setBtCustomSymbolInput(sym);
                        void runBacktestSimulation({ symbol: sym });
                      }}
                      className={`notranslate rounded-md border px-2.5 py-1.5 font-mono text-xs font-medium transition-colors shrink-0 ${
                        btParams.symbol === sym
                          ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
                          : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {sym}
                    </button>
                  ))}
                  <div className="flex items-center gap-1.5 ml-0 sm:ml-auto">
                    <input
                      type="text"
                      aria-label="Custom backtest coin symbol"
                      value={btCustomSymbolInput}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
                        setBtCustomSymbolInput(val);
                        setBtParams((prev) => ({ ...prev, symbol: val }));
                      }}
                      placeholder="Symbol..."
                      className="w-24 rounded-md border border-slate-700 bg-[#090D16] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6 min-w-0 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300">Direction Mode</label>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'auto', label: 'Auto' },
                        { id: 'long', label: 'Long' },
                        { id: 'short', label: 'Short' },
                      ] as const
                    ).map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() =>
                          setBtParams((prev) => ({
                            ...prev,
                            directionMode: d.id,
                          }))
                        }
                        className={`rounded-md border py-1.5 font-mono text-xs font-medium transition-colors ${
                          (btParams.directionMode ?? 'auto') === d.id
                            ? d.id === 'short'
                              ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                              : d.id === 'long'
                              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                              : 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                            : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300">Timeframe</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['1h', '4h'] as const).map((tf) => (
                      <button
                        key={tf}
                        type="button"
                        onClick={() =>
                          setBtParams((prev) => ({
                            ...prev,
                            timeframe: tf,
                            lookbackBars: tf === '4h' ? 48 : 72,
                          }))
                        }
                        className={`rounded-md border py-1.5 font-mono text-xs font-medium transition-colors ${
                          btParams.timeframe === tf
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                            : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {tf.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="bt-lookback" className="block text-xs font-medium text-slate-300">
                    Swing Window (Candles)
                  </label>
                  <select
                    id="bt-lookback"
                    value={btParams.lookbackBars}
                    onChange={(e) =>
                      setBtParams((prev) => ({ ...prev, lookbackBars: Number(e.target.value) }))
                    }
                    className="w-full rounded-md border border-slate-700 bg-[#090D16] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                  >
                    <option value={36}>36 candles</option>
                    <option value={48}>48 candles</option>
                    <option value={72}>72 candles</option>
                    <option value={96}>96 candles</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Row 2: Fib Entry Zone + Stochastic & RSI Thresholds + TP/SL */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3 border-t border-slate-800/80 pt-4">
              {/* Fib Zone Config */}
              <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-yellow-300">Fibonacci Retracement Zone</span>
                  <span className="font-mono text-slate-300 tabular-nums">
                    {btParams.fibEntryLow.toFixed(3)} – {btParams.fibEntryHigh.toFixed(3)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { label: '0.618–0.786', low: 0.618, high: 0.786 },
                    { label: '0.500–0.786', low: 0.5, high: 0.786 },
                    { label: '0.382–0.618', low: 0.382, high: 0.618 },
                  ].map((preset) => {
                    const active =
                      Math.abs(btParams.fibEntryLow - preset.low) < 0.005 &&
                      Math.abs(btParams.fibEntryHigh - preset.high) < 0.005;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          setBtParams((prev) => ({
                            ...prev,
                            fibEntryLow: preset.low,
                            fibEntryHigh: preset.high,
                          }))
                        }
                        className={`rounded border py-1 font-mono text-[11px] transition-colors ${
                          active
                            ? 'border-yellow-500/50 bg-yellow-500/15 text-yellow-200'
                            : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                  <label className="space-y-1">
                    <span className="text-slate-400">Upper Bound (Low)</span>
                    <input
                      type="number"
                      step={0.01}
                      min={0.236}
                      max={0.75}
                      value={btParams.fibEntryLow}
                      onChange={(e) =>
                        setBtParams((prev) => ({
                          ...prev,
                          fibEntryLow: Number(e.target.value) || 0.618,
                        }))
                      }
                      className="w-full rounded border border-slate-700 bg-[#0F1623] px-2 py-1 text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Lower Bound (High)</span>
                    <input
                      type="number"
                      step={0.01}
                      min={0.382}
                      max={0.9}
                      value={btParams.fibEntryHigh}
                      onChange={(e) =>
                        setBtParams((prev) => ({
                          ...prev,
                          fibEntryHigh: Number(e.target.value) || 0.786,
                        }))
                      }
                      className="w-full rounded border border-slate-700 bg-[#0F1623] px-2 py-1 text-slate-100"
                    />
                  </label>
                </div>
              </div>

              {/* Stochastic & RSI Config */}
              <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-cyan-300">
                    Stochastic &amp; RSI {btParams.directionMode === 'short' ? 'Overbought' : btParams.directionMode === 'long' ? 'Oversold' : 'OS / OB'}
                  </span>
                  <span className="font-mono text-emerald-300 tabular-nums">
                    {btParams.directionMode === 'short'
                      ? `%K ≥ ${100 - btParams.stochOversoldMax}`
                      : btParams.directionMode === 'long'
                      ? `%K ≤ ${btParams.stochOversoldMax}`
                      : `≤${btParams.stochOversoldMax} / ≥${100 - btParams.stochOversoldMax}`}
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Stochastic Oversold Threshold"
                  min={10}
                  max={45}
                  step={1}
                  value={btParams.stochOversoldMax}
                  onChange={(e) =>
                    setBtParams((prev) => ({ ...prev, stochOversoldMax: Number(e.target.value) }))
                  }
                  className="w-full accent-cyan-400 cursor-pointer"
                />
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5 sm:gap-1">
                  {[15, 20, 25, 30, 35].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setBtParams((prev) => ({ ...prev, stochOversoldMax: v }))}
                      className={`min-h-[38px] sm:min-h-0 rounded border py-1.5 sm:py-1 font-mono text-xs sm:text-[11px] transition-colors ${
                        btParams.stochOversoldMax === v
                          ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                          : 'border-slate-800 bg-[#0F1623] text-slate-400'
                      }`}
                    >
                      &le;{v}
                    </button>
                  ))}
                </div>
                <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
                  <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={btParams.useRsiFilter}
                      onChange={(e) =>
                        setBtParams((prev) => ({ ...prev, useRsiFilter: e.target.checked }))
                      }
                      className="rounded border-slate-700 bg-[#0F1623] accent-emerald-500"
                    />
                    <span>
                      {btParams.directionMode === 'short'
                        ? 'Require RSI(14) OB ≥'
                        : 'Require RSI(14) ≤ (OB ≥ 100-X)'}
                    </span>
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={50}
                    disabled={!btParams.useRsiFilter}
                    value={btParams.rsiOversoldMax}
                    onChange={(e) =>
                      setBtParams((prev) => ({
                        ...prev,
                        rsiOversoldMax: Number(e.target.value) || 35,
                      }))
                    }
                    className="w-16 rounded border border-slate-700 bg-[#0F1623] px-2 py-0.5 font-mono text-xs text-slate-100 disabled:opacity-40"
                  />
                </div>
              </div>

              {/* TP & SL Exit Rules */}
              <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 space-y-2.5">
                <span className="block text-xs font-semibold text-emerald-300">
                  Backtest Take Profit &amp; Stop Loss
                </span>
                <div className="space-y-1.5">
                  <label className="block text-[11px] text-slate-400">Take Profit Mode</label>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <select
                      aria-label="Backtest Take Profit Mode"
                      value={btParams.tpMode}
                      onChange={(e) =>
                        setBtParams((prev) => ({
                          ...prev,
                          tpMode: e.target.value as SwingBacktestTpMode,
                        }))
                      }
                      className="flex-1 min-w-0 max-w-full rounded border border-slate-700 bg-[#0F1623] px-2 py-1 text-xs text-slate-100"
                    >
                      <option value="fib_0382">Fib 0.382 (Conservative)</option>
                      <option value="swing_high">Swing High / Low (Full)</option>
                      <option value="fixed_pct">Fixed Profit %</option>
                    </select>
                    {btParams.tpMode === 'fixed_pct' && (
                      <input
                        type="number"
                        min={3}
                        max={100}
                        value={btParams.fixedTpPct}
                        onChange={(e) =>
                          setBtParams((prev) => ({
                            ...prev,
                            fixedTpPct: Number(e.target.value) || 12,
                          }))
                        }
                        className="w-16 shrink-0 rounded border border-slate-700 bg-[#0F1623] px-2 py-1 font-mono text-xs text-emerald-300"
                      />
                    )}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[11px] text-slate-400">Stop Loss Mode</label>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <select
                      aria-label="Backtest Stop Loss Mode"
                      value={btParams.slMode}
                      onChange={(e) =>
                        setBtParams((prev) => ({
                          ...prev,
                          slMode: e.target.value as SwingBacktestSlMode,
                        }))
                      }
                      className="flex-1 min-w-0 max-w-full rounded border border-slate-700 bg-[#0F1623] px-2 py-1 text-xs text-slate-100"
                    >
                      <option value="below_fib_786">Beyond Fib 0.786 (±2.5%)</option>
                      <option value="fixed_pct">Fixed Stop Loss %</option>
                    </select>
                    {btParams.slMode === 'fixed_pct' && (
                      <input
                        type="number"
                        min={2}
                        max={35}
                        value={btParams.fixedSlPct}
                        onChange={(e) =>
                          setBtParams((prev) => ({
                            ...prev,
                            fixedSlPct: Number(e.target.value) || 6,
                          }))
                        }
                        className="w-16 rounded border border-slate-700 bg-[#0F1623] px-2 py-1 font-mono text-xs text-red-300"
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>

            {btError && (
              <div className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
                <span>{btError}</span>
              </div>
            )}
          </div>

          {/* Backtest Results Dashboard */}
          {btLoading && !btResult ? (
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="h-24 animate-pulse rounded-xl border border-slate-800 bg-[#0F1623]"
                />
              ))}
            </div>
          ) : btResult ? (
            <>
              {/* 4 KPI Summary Cards */}
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 font-mono tabular-nums">
                <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
                  <p className="font-sans text-xs text-slate-400">Entry Accuracy (Win Rate)</p>
                  <p
                    className={`mt-1.5 text-xl sm:text-2xl font-bold ${
                      btResult.winRatePct >= 55
                        ? 'text-emerald-400'
                        : btResult.winRatePct >= 40
                        ? 'text-amber-300'
                        : 'text-red-400'
                    }`}
                  >
                    {btResult.winRatePct.toFixed(1)}%
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {btResult.wins} Win · {btResult.losses} Loss · {btResult.openTrades} Open ({btResult.totalSignals} signals)
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
                  <p className="font-sans text-xs text-slate-400">Cumulative Return (30 Days)</p>
                  <p
                    className={`mt-1.5 text-xl sm:text-2xl font-bold ${
                      btResult.cumulativeReturnPct >= 0 ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {btResult.cumulativeReturnPct >= 0 ? '+' : ''}
                    {btResult.cumulativeReturnPct.toFixed(2)}%
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    vs Buy &amp; Hold:{' '}
                    <span
                      className={
                        btResult.buyAndHoldPct >= 0 ? 'text-emerald-300' : 'text-red-300'
                      }
                    >
                      {btResult.buyAndHoldPct >= 0 ? '+' : ''}
                      {btResult.buyAndHoldPct.toFixed(2)}%
                    </span>
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
                  <p className="font-sans text-xs text-slate-400">Profit Factor &amp; Expectancy</p>
                  <p className="mt-1.5 text-xl sm:text-2xl font-bold text-cyan-300">
                    {btResult.profitFactor.toFixed(2)}x
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Avg/Trade: {btResult.expectancyPct >= 0 ? '+' : ''}
                    {btResult.expectancyPct.toFixed(2)}% (W +{btResult.avgWinPct.toFixed(1)}% / L{' '}
                    {btResult.avgLossPct.toFixed(1)}%)
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
                  <p className="font-sans text-xs text-slate-400">Max Drawdown &amp; Hold</p>
                  <p className="mt-1.5 text-xl sm:text-2xl font-bold text-amber-300">
                    -{Math.abs(btResult.maxDrawdownPct).toFixed(2)}%
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Avg Hold: {btResult.avgHoldHours.toFixed(1)}h ({btResult.symbol}{' '}
                    {btResult.timeframe.toUpperCase()})
                  </p>
                </div>
              </div>

              {/* Cumulative Equity Curve Chart */}
              <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      30-Day Simulated Equity Curve · {btResult.symbol} ({btResult.timeframe.toUpperCase()})
                    </h3>
                    <p className="text-[11px] text-slate-400 font-mono">
                      Period {new Date(btResult.dateRangeStart).toLocaleDateString('en-US')} to{' '}
                      {new Date(btResult.dateRangeEnd).toLocaleDateString('en-US')} · Source:{' '}
                      {btResult.sourceExchange}
                    </p>
                  </div>
                  <span className="font-mono text-xs text-slate-400 tabular-nums">
                    {btResult.trades.length} executed positions
                  </span>
                </div>

                {btResult.equityCurve.length <= 1 ? (
                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-6 text-center text-xs text-slate-400">
                    No signals matched this strict filter over the past 30 days. Try widening the Stochastic threshold (%K &le; 30/35) or using the Fib 0.500–0.786 zone.
                  </div>
                ) : (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={btResult.equityCurve}
                        margin={{ top: 10, right: 16, left: 0, bottom: 0 }}
                      >
                        <defs>
                          <linearGradient id="btEquityGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" vertical={false} />
                        <XAxis
                          dataKey="dateLabel"
                          stroke="#64748b"
                          tick={{ fill: '#94a3b8', fontSize: 11 }}
                        />
                        <YAxis
                          stroke="#64748b"
                          tick={{ fill: '#94a3b8', fontSize: 11 }}
                          tickFormatter={(v: number) => `${v}%`}
                        />
                        <ReferenceLine y={0} stroke="#475569" strokeDasharray="4 4" />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#090D16',
                            borderColor: '#334155',
                            borderRadius: '8px',
                            fontSize: '12px',
                          }}
                          formatter={(value, name) => {
                            const num = typeof value === 'number' ? value : Number(value ?? 0);
                            if (name === 'equityPct') {
                              return [`${num >= 0 ? '+' : ''}${num.toFixed(2)}%`, 'Cumulative Equity'];
                            }
                            return [`-${num.toFixed(2)}%`, 'Drawdown'];
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="equityPct"
                          stroke="#10b981"
                          strokeWidth={2}
                          fill="url(#btEquityGrad)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Simulated Historical Trades Table */}
              <div className="rounded-xl border border-slate-800 bg-[#0F1623] overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                    <History className="h-4 w-4 text-cyan-400" />
                    <span>Signal &amp; Simulated Entry History (Last 30 Days)</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    {btResult.trades.length} trades
                  </span>
                </div>

                {btResult.trades.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    No simulated positions found for the current Fib &amp; Stochastic parameter combination.
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
                    <table className="w-full text-left border-collapse">
                      <thead className="sticky top-0 z-10 bg-[#090D16] border-b border-slate-800 font-mono text-[10px] uppercase text-slate-400">
                        <tr>
                          <th className="py-2.5 px-3"># / Dir</th>
                          <th className="py-2.5 px-3">Entry Time</th>
                          <th className="py-2.5 px-3">Entry Price (Retrace)</th>
                          <th className="py-2.5 px-3">Fib 0.618–0.786</th>
                          <th className="py-2.5 px-3">Stoch / RSI</th>
                          <th className="py-2.5 px-3">Target / SL</th>
                          <th className="py-2.5 px-3">Outcome</th>
                          <th className="py-2.5 px-3 text-right">PnL %</th>
                          <th className="py-2.5 px-3 text-right">MFE / MAE</th>
                          <th className="py-2.5 px-3 text-right">Hold</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70 font-mono text-xs tabular-nums">
                        {btResult.trades.map((tr) => (
                          <tr key={tr.id} className="hover:bg-slate-800/35">
                            <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                              <span className="mr-1.5">#{tr.id}</span>
                              <span
                                className={`inline-block rounded border px-1 py-0.5 text-[9px] font-bold ${
                                  tr.direction === 'SHORT'
                                    ? 'border-rose-500/45 bg-rose-500/15 text-rose-300'
                                    : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                                }`}
                              >
                                {tr.direction === 'SHORT' ? 'SHORT' : 'LONG'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap">
                              <div>
                                {new Date(tr.entryTimestamp).toLocaleString('en-US', {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                Exit:{' '}
                                {new Date(tr.exitTimestamp).toLocaleString('en-US', {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="text-slate-100 font-semibold">
                                {formatSwingPrice(tr.entryPrice)}
                              </div>
                              <div className="text-[10px] text-cyan-300">
                                Retrace {tr.retracementAtEntry.toFixed(1)}%
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-[11px] text-slate-300 whitespace-nowrap">
                              {formatSwingPrice(Math.min(tr.fib786AtEntry, tr.fib618AtEntry))} –{' '}
                              {formatSwingPrice(Math.max(tr.fib786AtEntry, tr.fib618AtEntry))}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span className="text-cyan-300">%K {tr.stochKAtEntry.toFixed(1)}</span>
                              <span className="text-slate-500"> · </span>
                              <span className="text-slate-300">RSI {tr.rsi14AtEntry.toFixed(0)}</span>
                            </td>
                            <td className="py-2.5 px-3 text-[11px] whitespace-nowrap">
                              <div className="text-emerald-300">
                                TP {formatSwingPrice(tr.targetPrice)}
                              </div>
                              <div className="text-red-300">
                                SL {formatSwingPrice(tr.stopLossPrice)}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                                  tr.outcome === 'WIN'
                                    ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                                    : tr.outcome === 'LOSS'
                                    ? 'border-red-500/45 bg-red-500/15 text-red-300'
                                    : 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                                }`}
                              >
                                {tr.outcome}
                              </span>
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-semibold ${
                                tr.pnlPct >= 0 ? 'text-emerald-400' : 'text-red-400'
                              }`}
                            >
                              {tr.pnlPct >= 0 ? '+' : ''}
                              {tr.pnlPct.toFixed(2)}%
                            </td>
                            <td className="py-2.5 px-3 text-right text-[11px]">
                              <span className="text-emerald-400">+{tr.maxFavorablePct.toFixed(1)}%</span>
                              {' / '}
                              <span className="text-red-400">{tr.maxAdversePct.toFixed(1)}%</span>
                            </td>
                            <td className="py-2.5 px-3 text-right text-slate-400">
                              {tr.holdHours.toFixed(0)}h
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </section>
      )}

      {subTab === 'telegram' && (
        <section
          aria-label="Swing Trade Telegram Notification Configuration"
          className="grid grid-cols-1 gap-6 lg:grid-cols-12"
        >
          {/* Left: Swing Telegram Alert Config */}
          <div className="lg:col-span-7 min-w-0 overflow-hidden rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
              <div className="min-w-0 flex-1 space-y-1">
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Instant Telegram Alerts · Swing Fib 0.618–0.786 (Long &amp; Short)
                </h2>
                <p className="text-xs text-slate-400">
                  The server monitors verified coins 24/7 and pushes an instant Telegram alert for both <strong className="text-emerald-300">Long (Low→High + Stoch/RSI Oversold)</strong> and <strong className="text-rose-300">Short (High→Low + Stoch/RSI Overbought)</strong> setups inside <strong className="text-yellow-300">Fib 0.618–0.786</strong> without keeping the app open.
                </p>
              </div>
              <button
                type="button"
                disabled={swingTgSaving}
                onClick={() => void handleSaveSwingTelegram(!swingTgNotifyEnabled)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-center text-xs font-semibold transition-colors leading-tight disabled:opacity-50 ${
                  swingTgMasterEnabled && swingTgNotifyEnabled
                    ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                    : 'border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {swingTgMasterEnabled && swingTgNotifyEnabled ? (
                  <Bell className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <BellOff className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>
                  {swingTgMasterEnabled && swingTgNotifyEnabled ? 'Alert Swing Active' : 'Disabled'}
                </span>
              </button>
            </div>

            {!telegramStatus?.botConfigured && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 leading-relaxed">
                Server Telegram bot integration is not configured yet. Credentials remain strictly server-side.
              </div>
            )}

            {/* Chat ID Input + Detect */}
            <div className="space-y-2">
              <label htmlFor="swing-tg-chat-id" className="block text-xs font-medium text-slate-300">
                Target Telegram Chat ID
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="swing-tg-chat-id"
                  type="text"
                  value={swingTgChatId}
                  onChange={(e) => setSwingTgChatId(e.target.value)}
                  placeholder="Example: 123456789 or @your_swing_channel"
                  className="flex-1 rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleDetectSwingChats()}
                  disabled={swingTgDetecting || !onDetectTelegramChats}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span>{swingTgDetecting ? 'Searching...' : 'Detect Chat ID'}</span>
                </button>
              </div>

              {swingTgDetectedChats.length > 0 && (
                <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-[#090D16]">
                  {swingTgDetectedChats.map((chat) => (
                    <button
                      key={chat.chatId}
                      type="button"
                      onClick={() => setSwingTgChatId(chat.chatId)}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-800/60"
                    >
                      <span className="text-slate-200 font-medium">
                        {chat.title}
                        {chat.username ? ` (@${chat.username})` : ''}
                      </span>
                      <span className="font-mono text-emerald-400 tabular-nums">{chat.chatId}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Condition Parameters */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-slate-800/80 pt-4">
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-300">Scan Timeframe</span>
                <div className="grid grid-cols-3 gap-1">
                  {(['1h', '4h', '1d'] as SwingTradeTimeframe[]).map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setSwingTgTimeframe(tf)}
                      className={`rounded border py-1.5 font-mono text-xs font-medium ${
                        swingTgTimeframe === tf
                          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {tf.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-300">
                  Stoch Oversold &le;
                </span>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 sm:gap-1">
                  {[20, 25, 30, 35].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setSwingTgStochMax(val)}
                      className={`min-h-[38px] sm:min-h-0 rounded border py-1.5 font-mono text-xs font-medium tabular-nums ${
                        swingTgStochMax === val
                          ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                          : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-300">
                  RSI(14) Oversold &le;
                </span>
                <div className="grid grid-cols-3 gap-1.5 sm:gap-1">
                  {[30, 35, 40].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setSwingTgRsiMax(val)}
                      className={`min-h-[38px] sm:min-h-0 rounded border py-1.5 font-mono text-xs font-medium tabular-nums ${
                        swingTgRsiMax === val
                          ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                          : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Watch Symbols Selection */}
            <div className="space-y-2 border-t border-slate-800/80 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-medium text-slate-200 block">
                    Monitored Swing Coins on Telegram
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {swingTgWatchSymbols.length === 0
                      ? 'All Verified mode active (HYPE, SUI, SOL, BTC, ONDO, and the entire verified list).'
                      : `Monitoring ${swingTgWatchSymbols.length} selected coins only.`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSwingTgWatchSymbols([])}
                  className={`rounded border px-2.5 py-1 text-[11px] font-medium ${
                    swingTgWatchSymbols.length === 0
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                      : 'border-slate-700 bg-[#090D16] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  All Verified
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {SWING_WATCH_UNIVERSE.map((sym) => {
                  const selected = swingTgWatchSymbols.includes(sym);
                  return (
                    <button
                      key={sym}
                      type="button"
                      onClick={() =>
                        setSwingTgWatchSymbols((prev) =>
                          prev.includes(sym) ? prev.filter((s) => s !== sym) : [...prev, sym]
                        )
                      }
                      className={`rounded-md border px-2.5 py-1 font-mono text-xs transition-colors ${
                        selected
                          ? 'border-cyan-500/55 bg-cyan-500/15 text-cyan-200 font-semibold'
                          : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {sym}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pt-2">
              <button
                type="button"
                onClick={() => void handleSaveSwingTelegram()}
                disabled={swingTgSaving || !onSaveSwingTelegramSettings}
                className="rounded-lg bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors"
              >
                {swingTgSaving ? 'Saving...' : 'Save Swing Telegram Settings'}
              </button>
              <button
                type="button"
                onClick={() => void handleTestSwingTelegram()}
                disabled={swingTgTesting}
                className="rounded-lg border border-cyan-500/45 bg-cyan-500/15 px-4 py-2.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50 transition-colors"
              >
                {swingTgTesting ? 'Sending Test...' : 'Send Test Swing Alert'}
              </button>
            </div>

            {swingTgFeedback && (
              <p
                role="status"
                className={`text-xs leading-relaxed ${
                  swingTgFeedback.type === 'ok' ? 'text-emerald-300' : 'text-red-300'
                }`}
              >
                {swingTgFeedback.text}
              </p>
            )}
          </div>

          {/* Right: Dedicated Swing Telegram Delivery Logs */}
          <div className="lg:col-span-5 min-w-0 rounded-xl border border-slate-800 bg-[#0F1623] overflow-hidden flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-slate-100">
                  Swing Telegram Push Logs (Fib + Oversold)
                </h3>
                <p className="text-[11px] text-slate-400">
                  History of swing notifications pushed automatically by the server bot
                </p>
              </div>
              {onRefreshTelegramStatus && (
                <button
                  type="button"
                  onClick={() => void onRefreshTelegramStatus()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#090D16] px-2.5 py-1 text-xs text-slate-300 hover:text-white shrink-0"
                >
                  <RefreshCw className="h-3 w-3 shrink-0" />
                  <span>Refresh</span>
                </button>
              )}
            </div>

            <div className="divide-y divide-slate-800/70 overflow-y-auto max-h-[520px]">
              {swingTelegramLogs.length === 0 ? (
                <div className="p-6 text-center space-y-2 text-xs text-slate-400">
                  <Send className="mx-auto h-5 w-5 text-slate-500" />
                  <p>
                    No Swing Fib 0.618–0.786 + Oversold push alerts sent yet.
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Enable the Swing Alert toggle on the left and click &quot;Send Test Swing Alert&quot; to verify your Telegram connection.
                  </p>
                </div>
              ) : (
                swingTelegramLogs.map((log) => (
                  <div key={log.id} className="px-4 py-3 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={
                            log.status === 'sent'
                              ? 'font-semibold text-emerald-400'
                              : 'font-semibold text-red-400'
                          }
                        >
                          {log.status === 'sent' ? 'Sent' : 'Failed'}
                        </span>
                        <span className="font-bold text-slate-100">{log.symbol}</span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {new Date(log.sentAt).toLocaleString('en-US', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-slate-300">{log.messagePreview}</p>
                    {log.error && <p className="text-[11px] text-red-300">{log.error}</p>}
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      )}

      {subTab === 'ultra_strict' && (
        <SwingUltraStrictPanel
          refreshRateSec={refreshRateSec}
          isAutoRefreshPaused={isAutoRefreshPaused}
          onInspectFibSymbol={(symOrMint) => {
            setSubTab('screener');
            setSearchInput(symOrMint);
            handleSelectCoin(symOrMint, true);
          }}
        />
      )}

      <SwingChartModal
        open={chartModalOpen}
        onClose={() => setChartModalOpen(false)}
        candidate={selectedCandidate}
        timeframe={timeframe}
        onTimeframeChange={setTimeframe}
        directionMode={directionMode}
        onDirectionModeChange={setDirectionMode}
        liveSyncing={liveCoinLoading}
        onOpenTokenChartModal={onOpenTokenChartModal}
      />
    </div>
  );
};
