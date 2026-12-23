import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
} from 'lucide-react';
import type {
  CustomPriceAlertTarget,
  DirectRouteVerificationResponse,
  OhlcvCandle,
  OhlcvTimeframe,
  PoolRecentTrade,
  SmartEntryAiAnalysis,
} from '../types/solana';
import type { PivotPointLevels } from '../utils/pivotPoints';
import {
  buildChainDexTradeUrl,
  buildPumpFunTradeUrl,
  DEFAULT_JUPITER_ENTRY_SOL,
  formatPrice,
  getChainDexLabel,
} from '../utils/solanaWallet';
import { calculateTradeExpectancy } from '../utils/expectancy';
import type { SmartEntryChartLevels } from './LightweightTokenChart';

export type SmartStrategyPresetId =
  | 'balanced'
  | 'conservative'
  | 'aggressive'
  | 'oversold_rebound';

interface SmartEntryAssistantCardProps {
  mint: string;
  pairAddress: string;
  chainId?: string;
  symbol: string;
  name?: string;
  currentPrice: number;
  timeframe: OhlcvTimeframe;
  candles: OhlcvCandle[];
  pivotLevels: PivotPointLevels | null;
  recentTrades: PoolRecentTrade[];
  entrySol: number;
  directRoute: DirectRouteVerificationResponse | null;
  showOnChart: boolean;
  onToggleShowOnChart: () => void;
  onSmartLevelsChange?: (levels: SmartEntryChartLevels | null) => void;
  onApplySlTpAlerts?: (
    stopLossPrice: number,
    takeProfitPrice: number,
    meta?: { presetLabel?: string; isAutoPreset?: boolean }
  ) => void;
  savedAlert?: CustomPriceAlertTarget | null;
  onSaveRetestAlert?: (
    supportPrice: number
  ) => Promise<{ telegramSynced: boolean; telegramActive: boolean }> | void;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function calculateWilderAtr(candles: OhlcvCandle[], period = 14): number | null {
  if (candles.length < 2) return null;
  const sorted = [...candles].sort((a, b) => a.timestamp - b.timestamp);
  const trs: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const curr = sorted[i];
    const prevClose = sorted[i - 1].close;
    const highLow = Math.max(0, curr.high - curr.low);
    const highPrev = Math.abs(curr.high - prevClose);
    const lowPrev = Math.abs(curr.low - prevClose);
    trs.push(Math.max(highLow, highPrev, lowPrev));
  }
  if (trs.length === 0) return null;

  const effectivePeriod = Math.min(period, trs.length);
  let atr =
    trs.slice(0, effectivePeriod).reduce((acc, v) => acc + v, 0) / effectivePeriod;
  for (let i = effectivePeriod; i < trs.length; i++) {
    atr = (atr * (effectivePeriod - 1) + trs[i]) / effectivePeriod;
  }
  return atr > 0 && Number.isFinite(atr) ? atr : null;
}

function calculateWilderRsi14(candles: OhlcvCandle[], period = 14): number | null {
  if (candles.length < 5) return null;
  const closes = [...candles]
    .sort((a, b) => a.timestamp - b.timestamp)
    .map((c) => c.close)
    .filter((v) => Number.isFinite(v) && v > 0);
  if (closes.length < 5) return null;
  const eff = closes.length >= period + 2 ? period : Math.max(4, closes.length - 2);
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
  if (avgLoss <= 1e-12) return avgGain > 1e-12 ? 85 : 50;
  const rs = avgGain / avgLoss;
  return Number((100 - 100 / (1 + rs)).toFixed(1));
}

function computeQuantitativeDemandBaseline(
  candles: OhlcvCandle[],
  price: number,
  pivotLevels: PivotPointLevels | null
): {
  demandZoneLow: number;
  demandZoneHigh: number;
  keySupportPrice: number;
  keyResistancePrice: number;
} {
  const sorted = [...candles].sort((a, b) => a.timestamp - b.timestamp);
  const window = sorted.slice(-28);

  if (window.length < 3) {
    const fallbackLow = price * 0.94;
    const fallbackHigh = price * 0.975;
    const fallbackRes =
      pivotLevels?.r2 && pivotLevels.r2 > price * 1.1
        ? pivotLevels.r2
        : price * 1.32;
    return {
      demandZoneLow: fallbackLow,
      demandZoneHigh: fallbackHigh,
      keySupportPrice: pivotLevels?.s1 && pivotLevels.s1 < price ? pivotLevels.s1 : fallbackLow,
      keyResistancePrice: fallbackRes,
    };
  }

  // Historical swing resistance from recent highs + daily Pivot R1/R2
  const windowHigh = Math.max(...window.map((c) => c.high).filter((v) => v > 0));
  const pivotRes =
    pivotLevels?.r2 && pivotLevels.r2 > price * 1.05
      ? pivotLevels.r2
      : pivotLevels?.r1 && pivotLevels.r1 > price * 1.05
      ? pivotLevels.r1
      : price * 1.3;
  const keyResistancePrice = Math.max(price * 1.15, Math.min(price * 1.75, Math.max(windowHigh, pivotRes)));

  // Look for bullish impulse origin candles (order block / demand base)
  const avgVol =
    window.reduce((sum, c) => sum + (c.volume || 0), 0) / Math.max(1, window.length);
  const demandCandidates: Array<{ low: number; high: number; score: number }> = [];

  for (let i = 0; i < window.length - 1; i++) {
    const base = window[i];
    const next = window[i + 1];
    const nextMovePct = base.close > 0 ? ((next.close - base.open) / base.close) * 100 : 0;
    if (nextMovePct > 1.2 && base.low > 0 && base.high > 0 && base.low <= price * 1.01) {
      const volWeight = avgVol > 0 ? Math.min(3, (next.volume || avgVol) / avgVol) : 1;
      const bodyHigh = Math.max(base.open, base.close);
      demandCandidates.push({
        low: base.low,
        high: Math.min(base.high, bodyHigh * 1.005),
        score: nextMovePct * volWeight,
      });
    }
  }

  if (demandCandidates.length > 0) {
    demandCandidates.sort((a, b) => b.score - a.score);
    const best = demandCandidates[0];
    const dLow = Math.min(best.low, best.high);
    const dHigh = Math.max(best.low, best.high);
    const supportCandidates = [
      dLow,
      pivotLevels?.s1 && pivotLevels.s1 <= price * 1.01 ? pivotLevels.s1 : null,
    ].filter((v): v is number => typeof v === 'number' && v > 0);
    return {
      demandZoneLow: dLow,
      demandZoneHigh: dHigh,
      keySupportPrice:
        supportCandidates.length > 0 ? Math.min(...supportCandidates) : dLow,
      keyResistancePrice,
    };
  }

  const recentLow = Math.min(...window.map((c) => c.low).filter((v) => v > 0));
  const dLow = recentLow > 0 ? recentLow : price * 0.94;
  const dHigh = Math.min(price * 0.992, dLow * 1.03);
  return {
    demandZoneLow: dLow,
    demandZoneHigh: Math.max(dLow, dHigh),
    keySupportPrice:
      pivotLevels?.s1 && pivotLevels.s1 > 0 && pivotLevels.s1 <= price * 1.01
        ? Math.min(dLow, pivotLevels.s1)
        : dLow,
    keyResistancePrice,
  };
}

export const SmartEntryAssistantCard: React.FC<SmartEntryAssistantCardProps> = ({
  mint,
  pairAddress,
  chainId,
  symbol,
  name,
  currentPrice,
  timeframe,
  candles,
  pivotLevels,
  recentTrades,
  entrySol,
  directRoute,
  showOnChart,
  onToggleShowOnChart,
  onSmartLevelsChange,
  onApplySlTpAlerts,
  savedAlert,
  onSaveRetestAlert,
}) => {
  const effectiveSol = entrySol > 0 ? entrySol : DEFAULT_JUPITER_ENTRY_SOL;
  const [strategyPreset, setStrategyPreset] = useState<SmartStrategyPresetId>('balanced');
  const [aiAnalysis, setAiAnalysis] = useState<SmartEntryAiAnalysis | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [retestSaving, setRetestSaving] = useState(false);
  const [retestFeedback, setRetestFeedback] = useState<string | null>(null);
  const [showMathDetails, setShowMathDetails] = useState(false);

  const fetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef(false);
  const presetChangedByUserRef = useRef(false);

  const buyPressurePct = useMemo(() => {
    const buyVol = recentTrades
      .filter((t) => t.kind === 'buy')
      .reduce((acc, t) => acc + t.usdValue, 0);
    const totalVol = recentTrades.reduce((acc, t) => acc + t.usdValue, 0);
    return totalVol > 0 ? (buyVol / totalVol) * 100 : 50;
  }, [recentTrades]);

  const atrMetrics = useMemo(() => {
    const price =
      currentPrice > 0 ? currentPrice : candles[candles.length - 1]?.close ?? 0;
    if (price <= 0) return null;

    const computedAtr = calculateWilderAtr(candles, 14);
    const atr = computedAtr ?? price * 0.04;
    const atrPct = (atr / price) * 100;

    let volatilityRegime: 'Low' | 'Medium' | 'High' = 'Medium';
    let slAtrMultiple = 1.5;
    if (atrPct < 3) {
      volatilityRegime = 'Low';
      slAtrMultiple = 1.25;
    } else if (atrPct > 6.5) {
      volatilityRegime = 'High';
      slAtrMultiple = 1.8;
    }

    return {
      price,
      atr,
      atrPct,
      volatilityRegime,
      slAtrMultiple,
      isEstimatedAtr: computedAtr === null,
    };
  }, [currentPrice, candles]);

  const runAiDemandScan = useCallback(
    async (force = false) => {
      if (!mint || !atrMetrics || candles.length < 4) return;
      const cacheKey = `${mint}:${timeframe}`;
      if (!force && fetchedKeyRef.current === cacheKey) return;
      if (inFlightRef.current) return;

      inFlightRef.current = true;
      setAiLoading(true);
      setAiError(null);
      try {
        const res = await fetch('/api/chart/smart-entry-ai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mint,
            symbol,
            name,
            currentPrice: atrMetrics.price,
            timeframe,
            atr: atrMetrics.atr,
            atrPct: atrMetrics.atrPct,
            candles: candles.slice(-40),
            pivotLevels: pivotLevels
              ? {
                  p: pivotLevels.p,
                  s1: pivotLevels.s1,
                  s2: pivotLevels.s2,
                  r1: pivotLevels.r1,
                  r2: pivotLevels.r2,
                }
              : null,
            buyPressurePct,
          }),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Failed to run AI demand & support scan.');
        }
        const data = (await res.json()) as SmartEntryAiAnalysis;
        setAiAnalysis(data);
        fetchedKeyRef.current = cacheKey;
      } catch (err) {
        setAiError(
          err instanceof Error ? err.message : 'Failed to analyze AI demand zone.'
        );
      } finally {
        inFlightRef.current = false;
        setAiLoading(false);
      }
    },
    [mint, symbol, name, timeframe, atrMetrics, candles, pivotLevels, buyPressurePct]
  );

  // Reset AI cache when mint or timeframe changes
  useEffect(() => {
    setAiAnalysis(null);
    setAiError(null);
    setRetestFeedback(null);
    fetchedKeyRef.current = null;
  }, [mint, timeframe]);

  // Automatically analyze demand & support once candles are loaded for the current mint/timeframe
  useEffect(() => {
    if (!mint || candles.length < 4 || !atrMetrics) return;
    const cacheKey = `${mint}:${timeframe}`;
    if (fetchedKeyRef.current !== cacheKey) {
      void runAiDemandScan(false);
    }
  }, [mint, timeframe, candles.length, atrMetrics, runAiDemandScan]);

  const smartPlan = useMemo(() => {
    if (!atrMetrics) return null;
    const { price, atr, atrPct, volatilityRegime, slAtrMultiple, isEstimatedAtr } =
      atrMetrics;

    const baseline = computeQuantitativeDemandBaseline(candles, price, pivotLevels);
    const demandZoneLow =
      aiAnalysis && aiAnalysis.demandZoneLow > 0
        ? aiAnalysis.demandZoneLow
        : baseline.demandZoneLow;
    const demandZoneHigh =
      aiAnalysis && aiAnalysis.demandZoneHigh >= demandZoneLow
        ? aiAnalysis.demandZoneHigh
        : Math.max(demandZoneLow, baseline.demandZoneHigh);
    const keySupportPrice =
      aiAnalysis && aiAnalysis.keySupportPrice > 0
        ? aiAnalysis.keySupportPrice
        : baseline.keySupportPrice;
    const keyResistancePrice =
      aiAnalysis && aiAnalysis.keyResistancePrice && aiAnalysis.keyResistancePrice > price
        ? aiAnalysis.keyResistancePrice
        : baseline.keyResistancePrice;

    const rsi14 = calculateWilderRsi14(candles, 14);
    const isOversold = rsi14 !== null && rsi14 < 30;
    const isOverbought = rsi14 !== null && !isOversold && rsi14 > 70;

    // Price within 2% of calculated support or inside demand zone
    const distanceToSupportPct =
      keySupportPrice > 0 ? ((price - keySupportPrice) / keySupportPrice) * 100 : 0;
    const touchedSupport =
      keySupportPrice > 0 && Math.abs(distanceToSupportPct) <= 2.0;
    const distanceFromDemandPct =
      demandZoneHigh > 0 ? ((price - demandZoneHigh) / demandZoneHigh) * 100 : 0;
    const isNearDemand =
      touchedSupport ||
      (distanceFromDemandPct <= 2.0 && price >= demandZoneLow * 0.985);
    const demandMid = (demandZoneLow + demandZoneHigh) / 2;

    // Historical resistance upside potential from entry reference
    const resistanceUpsideFromPricePct =
      price > 0 ? ((keyResistancePrice - price) / price) * 100 : 30;

    // Strategy Preset calibration combining ATR volatility + AI historical support/resistance
    let presetLabel = 'Balanced AI (ATR + Demand)';
    let effectiveSlAtrMult = slAtrMultiple;
    let entryRef = isNearDemand ? Math.min(price, demandZoneHigh) : demandMid;
    let tp1Pct = clamp(Math.max(25, atrPct * 2.8), 25, 32);
    let tp2Pct = clamp(Math.max(tp1Pct + 12, atrPct * 4.6, resistanceUpsideFromPricePct), 40, 50);

    if (strategyPreset === 'conservative') {
      presetLabel = 'Conservative (Tight Support)';
      effectiveSlAtrMult = Math.max(1.0, slAtrMultiple * 0.72);
      entryRef = Math.min(demandZoneLow * 1.01, keySupportPrice * 1.015);
      tp1Pct = 25;
      tp2Pct = clamp(Math.max(30, resistanceUpsideFromPricePct * 0.9), 30, 38);
    } else if (strategyPreset === 'aggressive') {
      presetLabel = 'Aggressive Breakout (Wide ATR)';
      effectiveSlAtrMult = slAtrMultiple * 1.35;
      entryRef = isNearDemand ? price : demandZoneHigh;
      tp1Pct = clamp(Math.max(28, atrPct * 3.4), 28, 36);
      tp2Pct = clamp(Math.max(tp1Pct + 12, atrPct * 5.2, resistanceUpsideFromPricePct), 45, 50);
    } else if (strategyPreset === 'oversold_rebound') {
      presetLabel = 'Oversold Rebound (RSI < 30)';
      effectiveSlAtrMult = Math.max(1.15, slAtrMultiple * 0.85);
      entryRef = isOversold || touchedSupport ? price : demandMid;
      tp1Pct = clamp(Math.max(25, atrPct * 2.5), 25, 30);
      tp2Pct = clamp(Math.max(36, resistanceUpsideFromPricePct), 36, 45);
    }

    // ATR-based Dynamic Stop-Loss anchored below Demand Low & Key Support
    const structuralFloor = Math.min(demandZoneLow, keySupportPrice);
    const rawStopLoss =
      structuralFloor < entryRef
        ? structuralFloor - effectiveSlAtrMult * atr
        : entryRef - effectiveSlAtrMult * atr;
    const stopLoss = Math.max(entryRef * 0.55, Math.min(entryRef * 0.985, rawStopLoss));
    const riskPct = ((entryRef - stopLoss) / entryRef) * 100;
    const riskSol = effectiveSol * (riskPct / 100);
    const actualSlAtrMultiple = atr > 0 ? (entryRef - stopLoss) / atr : effectiveSlAtrMult;

    const tp1 = entryRef * (1 + tp1Pct / 100);
    const tp2 = entryRef * (1 + tp2Pct / 100);
    const tp1AtrMultiple = atr > 0 ? (tp1 - entryRef) / atr : 0;
    const tp2AtrMultiple = atr > 0 ? (tp2 - entryRef) / atr : 0;

    const rrTp1 = riskPct > 0 ? tp1Pct / riskPct : 2;
    const rrTp2 = riskPct > 0 ? tp2Pct / riskPct : 3.5;

    // 50% exit at TP1 + 50% exit at TP2 blended SOL profit simulation
    const blendedRewardPct = tp1Pct * 0.5 + tp2Pct * 0.5;
    const blendedRewardSol = effectiveSol * (blendedRewardPct / 100);

    const entryAction =
      isOverbought
        ? 'AVOID / WAIT CONFIRMATION'
        : aiAnalysis?.entryAction ??
          (isNearDemand || isOversold
            ? 'ENTER NOW (NEAR DEMAND)'
            : price < demandZoneLow * 0.96
            ? 'AVOID / WAIT CONFIRMATION'
            : 'WAIT FOR DEMAND RETEST');

    const demandConfidencePct = aiAnalysis?.demandConfidencePct ?? (isNearDemand ? 78 : 66);
    const meetsTechnicalSyarat = (isOversold || isNearDemand || touchedSupport) && !isOverbought;

    let pwEst = demandConfidencePct / 100 * 0.72 + (buyPressurePct >= 56 ? 0.06 : buyPressurePct < 45 ? -0.08 : 0);
    if (isOversold) pwEst += 0.05;
    if (isNearDemand || touchedSupport) pwEst += 0.04;
    if (isOverbought) pwEst -= 0.16;

    const expectancy = calculateTradeExpectancy({
      priceUsd: entryRef,
      pw: pwEst,
      wPct: clamp(blendedRewardPct, 25, 50),
      lPct: riskPct,
      tpOptimalPct: clamp(tp2Pct, 25, 50),
      liquidityUsd: directRoute?.optimalLiquidityUsd ?? 35_000,
    });

    return {
      price,
      atr,
      atrPct,
      isEstimatedAtr,
      volatilityRegime,
      presetLabel,
      rsi14,
      isOversold,
      isOverbought,
      touchedSupport,
      distanceToSupportPct,
      meetsTechnicalSyarat,
      demandZoneLow,
      demandZoneHigh,
      demandMid,
      keySupportPrice,
      keyResistancePrice,
      distanceFromDemandPct,
      isNearDemand,
      entryRef,
      stopLoss,
      riskPct,
      riskSol,
      actualSlAtrMultiple,
      tp1,
      tp1Pct,
      tp1AtrMultiple,
      rrTp1,
      tp2,
      tp2Pct,
      tp2AtrMultiple,
      rrTp2,
      blendedRewardPct,
      blendedRewardSol,
      expectancy,
      entryAction,
      demandConfidencePct,
      demandRead:
        aiAnalysis?.demandRead ??
        `Demand ${formatPrice(demandZoneLow)}–${formatPrice(demandZoneHigh)} · Support ${formatPrice(keySupportPrice)} · Resistance ${formatPrice(keyResistancePrice)}.`,
      entryTriggerNote:
        aiAnalysis?.entryTriggerNote ??
        (isNearDemand || isOversold
          ? 'Price is inside a high-probability zone (Oversold/At Support). Scale in gradually when a bounce candle forms with buy volume.'
          : `Set a limit order or wait for a retest into the ${formatPrice(demandZoneLow)} – ${formatPrice(demandZoneHigh)} demand zone to keep Stop-Loss risk tight.`),
      atrStopRationale:
        aiAnalysis?.atrStopRationale ??
        `Preset ${presetLabel}: SL ${actualSlAtrMultiple.toFixed(1)}x ATR (${formatPrice(atr)} / ${atrPct.toFixed(1)}%) below historical support at ${formatPrice(keySupportPrice)}.`,
      tpRangeRationale:
        aiAnalysis?.tpRangeRationale ??
        `Preset ${presetLabel}: TP1 +${tp1Pct.toFixed(1)}% & TP2 +${tp2Pct.toFixed(1)}% anchored to historical resistance at ${formatPrice(keyResistancePrice)} (25%–50% band).`,
      engine: aiAnalysis?.engine ?? 'quantitative-demand-engine',
    };
  }, [atrMetrics, candles, pivotLevels, aiAnalysis, effectiveSol, strategyPreset, buyPressurePct, directRoute?.optimalLiquidityUsd]);

  // Keep LightweightTokenChart / SVG overlay & ATR Entry/TP Markers synchronized without redundant object churn
  const lastEmittedSmartSigRef = useRef<string>('');
  useEffect(() => {
    if (!smartPlan) {
      if (lastEmittedSmartSigRef.current !== 'null') {
        lastEmittedSmartSigRef.current = 'null';
        onSmartLevelsChange?.(null);
      }
      return;
    }
    const nextSig = `${smartPlan.entryRef}:${smartPlan.atrPct}:${smartPlan.tp1Pct}:${smartPlan.tp2Pct}:${smartPlan.isNearDemand}:${smartPlan.demandZoneLow}:${smartPlan.demandZoneHigh}:${smartPlan.keySupportPrice}:${smartPlan.stopLoss}:${smartPlan.tp1}:${smartPlan.tp2}`;
    if (nextSig === lastEmittedSmartSigRef.current) return;
    lastEmittedSmartSigRef.current = nextSig;
    onSmartLevelsChange?.({
      entryRef: smartPlan.entryRef,
      atrPct: smartPlan.atrPct,
      tp1Pct: smartPlan.tp1Pct,
      tp2Pct: smartPlan.tp2Pct,
      isNearDemand: smartPlan.isNearDemand,
      demandZoneLow: smartPlan.demandZoneLow,
      demandZoneHigh: smartPlan.demandZoneHigh,
      keySupportPrice: smartPlan.keySupportPrice,
      stopLoss: smartPlan.stopLoss,
      tp1: smartPlan.tp1,
      tp2: smartPlan.tp2,
    });
  }, [smartPlan, onSmartLevelsChange]);

  // Auto-populate SL & TP targets when the user selects a Strategy Preset
  useEffect(() => {
    if (!presetChangedByUserRef.current || !smartPlan || !onApplySlTpAlerts) return;
    presetChangedByUserRef.current = false;
    onApplySlTpAlerts(smartPlan.stopLoss, smartPlan.tp2, {
      presetLabel: smartPlan.presetLabel,
      isAutoPreset: true,
    });
  }, [strategyPreset, smartPlan, onApplySlTpAlerts]);

  if (!smartPlan) return null;

  const actionToneClasses =
    smartPlan.entryAction === 'ENTER NOW (NEAR DEMAND)'
      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
      : smartPlan.entryAction === 'WAIT FOR DEMAND RETEST'
      ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
      : 'border-red-500/40 bg-red-500/15 text-red-300';

  const optimalBuyUrl =
    directRoute?.optimalSwapUrl ||
    buildChainDexTradeUrl({
      action: 'buy',
      mint,
      pairAddress,
      chainId,
      amountSol: effectiveSol,
    });

  const beginnerActionSummary =
    smartPlan.entryAction === 'ENTER NOW (NEAR DEMAND)'
      ? 'Price is sitting inside or near a buyer demand floor — favorable risk/reward to enter carefully.'
      : smartPlan.entryAction === 'WAIT FOR DEMAND RETEST'
      ? 'Price is currently above ideal support — patience pays off; wait for a pullback into the Buy Zone.'
      : 'Price looks stretched (overbought) — focus on securing profits rather than buying high.';

  return (
    <section
      aria-label={`Smart Entry Assistant AI & ATR for ${symbol}`}
      className="rounded-xl border border-slate-800 bg-[#090D16] p-4 sm:p-5 space-y-4"
    >
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-3.5">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="h-4 w-4 text-sky-400 shrink-0" />
            <h4 className="font-display text-sm font-bold text-slate-100">
              AI Smart Entry Plan ·{' '}
              <span translate="no" className="notranslate">
                {symbol}
              </span>
            </h4>
            <span className="text-[11px] text-slate-400">
              · {smartPlan.engine === 'gemini-ai' ? 'Gemini AI + ATR(14)' : 'Demand Engine + ATR(14)'}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Finds safer buy zones, automatic safety stop-loss based on price swings (
            <span translate="no" className="notranslate font-mono text-slate-200">
              ATR {smartPlan.atrPct.toFixed(1)}% · {smartPlan.volatilityRegime} Vol
            </span>
            ), and <span className="font-medium text-emerald-300">25%–50%</span> profit targets.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto min-w-0 max-w-full">
            <label
              htmlFor={`strategy-preset-${mint}`}
              className="text-[11px] font-medium text-slate-400"
            >
              Preset:
            </label>
            <select
              id={`strategy-preset-${mint}`}
              value={strategyPreset}
              onChange={(e) => {
                presetChangedByUserRef.current = true;
                setStrategyPreset(e.target.value as SmartStrategyPresetId);
              }}
              className="w-full sm:w-auto max-w-full min-w-0 truncate rounded-lg border border-sky-500/40 bg-[#0F1623] px-2.5 py-1.5 font-mono text-[11px] font-medium text-sky-200 focus:border-sky-400 focus:outline-none"
            >
              <option value="balanced">Balanced AI (ATR 1.5x · TP 25%-50%)</option>
              <option value="conservative">Conservative (Tight Support · TP 25%-38%)</option>
              <option value="aggressive">Aggressive Breakout (ATR 2.0x · TP 30%-50%)</option>
              <option value="oversold_rebound">Oversold Rebound (RSI &lt; 30 · Demand)</option>
            </select>
          </div>
          <button
            type="button"
            onClick={onToggleShowOnChart}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
              showOnChart
                ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                : 'border-slate-700 bg-[#0F1623] text-slate-400 hover:text-slate-200'
            }`}
          >
            {showOnChart ? <Eye className="h-3.5 w-3.5 shrink-0" /> : <EyeOff className="h-3.5 w-3.5 shrink-0" />}
            <span>Chart Lines: {showOnChart ? 'ON' : 'OFF'}</span>
          </button>
          <button
            type="button"
            onClick={() => void runAiDemandScan(true)}
            disabled={aiLoading || candles.length < 4}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0F1623] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:border-sky-500/40 hover:text-sky-300 disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${aiLoading ? 'animate-spin' : ''}`} />
            <span>{aiLoading ? 'Scanning AI...' : 'Scan AI Demand'}</span>
          </button>
        </div>
      </div>

      {/* Step 1: Clear AI Verdict & Beginner Explanation */}
      <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-3.5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${actionToneClasses}`}
              >
                {smartPlan.entryAction}
              </span>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                AI Confidence:{' '}
                <strong translate="no" className="notranslate text-slate-100">
                  {smartPlan.demandConfidencePct}%
                </strong>
              </span>
            </div>
            <p className="text-xs font-medium text-slate-100 leading-relaxed">
              {beginnerActionSummary}
            </p>
            <p className="text-xs text-slate-400 leading-relaxed">
              <span className="text-sky-300 font-medium">{smartPlan.demandRead}:</span>{' '}
              {smartPlan.entryTriggerNote}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 font-mono text-[11px] tabular-nums">
            <span className="text-cyan-300">
              Support:{' '}
              <strong translate="no" className="notranslate">
                {formatPrice(smartPlan.keySupportPrice)}
              </strong>
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="text-emerald-300">
              Resistance:{' '}
              <strong translate="no" className="notranslate">
                {formatPrice(smartPlan.keyResistancePrice)}
              </strong>
            </span>
          </div>
        </div>

        {/* 4 Beginner Market Health Checkpoints */}
        <div className="grid grid-cols-1 gap-2 border-t border-slate-800/80 pt-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="flex items-start gap-2 rounded-lg border border-slate-800/80 bg-[#090D16] px-3 py-2">
            {smartPlan.isNearDemand || smartPlan.touchedSupport ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <span className="block text-[11px] text-slate-400">Price vs Support</span>
              <span
                className={`font-mono text-xs font-semibold tabular-nums ${
                  smartPlan.isNearDemand || smartPlan.touchedSupport
                    ? 'text-emerald-300'
                    : 'text-amber-300'
                }`}
              >
                {smartPlan.isNearDemand || smartPlan.touchedSupport
                  ? 'Near Buy Zone (<=2%)'
                  : `+${smartPlan.distanceToSupportPct.toFixed(1)}% above support`}
              </span>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-slate-800/80 bg-[#090D16] px-3 py-2">
            <ShieldCheck className="h-4 w-4 text-cyan-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <span className="block text-[11px] text-slate-400">Momentum (RSI 14)</span>
              <span
                className={`font-mono text-xs font-semibold tabular-nums ${
                  smartPlan.isOversold
                    ? 'text-emerald-300'
                    : smartPlan.isOverbought
                    ? 'text-red-300'
                    : 'text-slate-200'
                }`}
              >
                <span translate="no" className="notranslate">
                  {smartPlan.rsi14 !== null ? smartPlan.rsi14.toFixed(1) : '--'}
                </span>{' '}
                ·{' '}
                {smartPlan.isOversold
                  ? 'Oversold (Dip Zone)'
                  : smartPlan.isOverbought
                  ? 'Overbought (High)'
                  : 'Balanced'}
              </span>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-slate-800/80 bg-[#090D16] px-3 py-2">
            <Activity className="h-4 w-4 text-sky-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <span className="block text-[11px] text-slate-400">Price Swing Size (ATR)</span>
              <span translate="no" className="notranslate font-mono text-xs font-semibold text-slate-100 tabular-nums">
                {smartPlan.atrPct.toFixed(1)}% ({smartPlan.volatilityRegime})
                {smartPlan.isEstimatedAtr ? ' · Est' : ''}
              </span>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-slate-800/80 bg-[#090D16] px-3 py-2">
            <Target className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <span className="block text-[11px] text-slate-400">Reward vs Risk (TP2)</span>
              <span translate="no" className="notranslate font-mono text-xs font-semibold text-emerald-300 tabular-nums">
                1:{smartPlan.rrTp2.toFixed(1)} · Buy {buyPressurePct.toFixed(0)}%
              </span>
            </div>
          </div>
        </div>

        {/* Technical Qualification Verdict */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#090D16] px-3 py-2 text-xs">
          <span className="text-slate-300">
            <strong className="text-slate-200">Entry Checklist: </strong>
            <span
              className={`font-semibold ${
                smartPlan.isOverbought
                  ? 'text-amber-300'
                  : smartPlan.meetsTechnicalSyarat
                  ? 'text-emerald-300'
                  : 'text-slate-300'
              }`}
            >
              {smartPlan.isOverbought
                ? 'Overbought (RSI > 70) — Take-profit zone, avoid chasing high.'
                : smartPlan.meetsTechnicalSyarat
                ? smartPlan.isOversold && (smartPlan.isNearDemand || smartPlan.touchedSupport)
                  ? 'Ready — Oversold (<30) and near Support/Demand (<=2%).'
                  : smartPlan.isOversold
                  ? 'Ready — Oversold signal (RSI < 30).'
                  : 'Ready — Price is at Support/Demand (<=2%).'
                : 'Waiting — Not oversold or at support yet. Set a Re-test Alert below.'}
            </span>
          </span>
          {savedAlert?.isRetestSupport && savedAlert.retestSupportPrice && (
            <span translate="no" className="notranslate font-mono text-[11px] text-cyan-300 tabular-nums">
              Active Re-test Alert: {formatPrice(savedAlert.retestSupportPrice)}
            </span>
          )}
        </div>

        {aiError && (
          <p className="text-[11px] text-amber-300">
            Note: {aiError} (using Quantitative Demand + ATR baseline).
          </p>
        )}
      </div>

      {/* Step 2: 5 Clear Price Levels (Where to Buy, Protect, and Take Profit) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <span className="font-semibold text-slate-200">
            Suggested Price Plan (Step-by-Step Levels)
          </span>
          <span>Follow left to right: Buy Zone → Safety Stop-Loss → Sell Targets</span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 text-xs">
          <div className="min-w-0 rounded-lg border border-sky-500/35 bg-[#0F1623] p-3 space-y-1">
            <span className="block font-medium text-[11px] text-sky-400">
              1. Buy Zone (Demand)
            </span>
            <p translate="no" className="notranslate font-mono text-xs font-bold text-slate-50 tabular-nums break-words">
              {formatPrice(smartPlan.demandZoneLow)} – {formatPrice(smartPlan.demandZoneHigh)}
            </p>
            <p className="font-mono text-[11px] text-sky-300 tabular-nums">
              Ideal entry:{' '}
              <span translate="no" className="notranslate font-semibold">
                {formatPrice(smartPlan.entryRef)}
              </span>
            </p>
          </div>

          <div className="min-w-0 rounded-lg border border-cyan-500/30 bg-[#0F1623] p-3 space-y-1">
            <span className="block font-medium text-[11px] text-cyan-400">
              2. Safety Floor (Support)
            </span>
            <p translate="no" className="notranslate font-mono text-sm font-bold text-cyan-200 tabular-nums">
              {formatPrice(smartPlan.keySupportPrice)}
            </p>
            <p className="text-[11px] text-slate-400 tabular-nums">
              Live price:{' '}
              <span translate="no" className="notranslate">
                {formatPrice(smartPlan.price)}
              </span>
            </p>
          </div>

          <div className="min-w-0 rounded-lg border border-red-500/35 bg-[#0F1623] p-3 space-y-1">
            <span className="block font-medium text-[11px] text-red-400">
              3. Stop-Loss (Max Risk)
            </span>
            <p translate="no" className="notranslate font-mono text-sm font-bold text-red-300 tabular-nums">
              {formatPrice(smartPlan.stopLoss)}
            </p>
            <p translate="no" className="notranslate font-mono text-[11px] text-red-400 tabular-nums">
              -{smartPlan.riskPct.toFixed(1)}% · {smartPlan.actualSlAtrMultiple.toFixed(1)}x ATR
            </p>
          </div>

          <div className="min-w-0 rounded-lg border border-emerald-500/30 bg-[#0F1623] p-3 space-y-1">
            <span className="block font-medium text-[11px] text-emerald-400">
              4. Target 1 (Sell Half)
            </span>
            <p translate="no" className="notranslate font-mono text-sm font-bold text-emerald-300 tabular-nums">
              {formatPrice(smartPlan.tp1)}
            </p>
            <p translate="no" className="notranslate font-mono text-[11px] text-emerald-400 tabular-nums">
              +{smartPlan.tp1Pct.toFixed(1)}% · R:R 1:{smartPlan.rrTp1.toFixed(1)}
            </p>
          </div>

          <div className="min-w-0 sm:col-span-2 lg:col-span-1 rounded-lg border border-emerald-500/40 bg-[#0F1623] p-3 space-y-1">
            <span className="block font-medium text-[11px] text-emerald-300">
              5. Target 2 (Full Exit)
            </span>
            <p translate="no" className="notranslate font-mono text-sm font-bold text-emerald-200 tabular-nums">
              {formatPrice(smartPlan.tp2)}
            </p>
            <p translate="no" className="notranslate font-mono text-[11px] text-emerald-300 tabular-nums">
              +{smartPlan.tp2Pct.toFixed(1)}% · R:R 1:{smartPlan.rrTp2.toFixed(1)}
            </p>
          </div>
        </div>
      </div>

      {/* Step 3: Clean Simulation Summary + Optional Formula & Rationale */}
      <div className="rounded-lg border border-slate-800 bg-[#0F1623] px-3.5 py-2.5 space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>
                Position Sim (<strong translate="no" className="notranslate font-mono text-slate-100">{effectiveSol} SOL</strong>):
              </span>
            </span>
            <span>
              Max Loss:{' '}
              <strong translate="no" className="notranslate font-mono text-red-400">
                -{smartPlan.riskSol.toFixed(4)} SOL
              </strong>
            </span>
            <span>
              Est. Profit (50/50):{' '}
              <strong translate="no" className="notranslate font-mono text-emerald-400">
                +{smartPlan.blendedRewardSol.toFixed(4)} SOL (+{smartPlan.blendedRewardPct.toFixed(1)}%)
              </strong>
            </span>
            <span className="text-slate-400">
              Setup Quality:{' '}
              <strong
                className={
                  smartPlan.expectancy.expectedPct >= 10
                    ? 'text-emerald-300'
                    : smartPlan.expectancy.expectedPct > 0
                    ? 'text-amber-300'
                    : 'text-red-300'
                }
              >
                {smartPlan.expectancy.evGrade} (E{' '}
                <span translate="no" className="notranslate font-mono">
                  {smartPlan.expectancy.expectedPct >= 0 ? '+' : ''}
                  {smartPlan.expectancy.expectedPct.toFixed(1)}%
                </span>
                )
              </strong>
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowMathDetails((v) => !v)}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#090D16] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-cyan-500/40 hover:text-cyan-200 transition-colors shrink-0"
          >
            <span>{showMathDetails ? 'Hide Formula & Notes' : 'Show Formula & Notes'}</span>
            {showMathDetails ? (
              <ChevronUp className="h-3 w-3 shrink-0" />
            ) : (
              <ChevronDown className="h-3 w-3 shrink-0" />
            )}
          </button>
        </div>

        {showMathDetails && (
          <div className="space-y-2.5 border-t border-slate-800/80 pt-2.5">
            <div className="rounded-lg border border-cyan-500/25 bg-[#090D16] px-3 py-2 space-y-1 font-mono text-[11px] tabular-nums">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-300">
                  Expectancy{' '}
                  <span translate="no" className="notranslate">
                    <strong className="text-cyan-300">E = (Pw × W) − (Pl × L) − C</strong> = ({(smartPlan.expectancy.pw * 100).toFixed(1)}% × +
                    {smartPlan.expectancy.wPct}%) − ({(smartPlan.expectancy.pl * 100).toFixed(1)}% × {smartPlan.expectancy.lPct}%) −{' '}
                    {smartPlan.expectancy.cPct}%
                  </span>
                </span>
                <span
                  translate="no"
                  className={`notranslate font-semibold ${
                    smartPlan.expectancy.expectedPct >= 10
                      ? 'text-emerald-400'
                      : smartPlan.expectancy.expectedPct > 0
                      ? 'text-amber-300'
                      : 'text-red-400'
                  }`}
                >
                  E = {smartPlan.expectancy.expectedPct >= 0 ? '+' : ''}
                  {smartPlan.expectancy.expectedPct.toFixed(2)}% ({smartPlan.expectancy.expectedPct >= 0 ? '+' : ''}
                  {((effectiveSol * smartPlan.expectancy.expectedPct) / 100).toFixed(4)} SOL/tx)
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
                <span>
                  Profit Factor{' '}
                  <span translate="no" className="notranslate">
                    {smartPlan.expectancy.profitFactor.toFixed(2)}x
                  </span>
                </span>
                <span className="text-cyan-300">
                  {smartPlan.expectancy.tradesForDaily25
                    ? `Target >=+25%/day: ~${smartPlan.expectancy.tradesForDaily25} EV+ trades`
                    : 'Negative EV — wait for a deeper demand retest'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 md:grid-cols-2 text-[11px]">
              <div className="rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-slate-300 leading-relaxed">
                <span className="font-semibold text-red-300 block mb-0.5">
                  How Stop-Loss Is Calculated (ATR)
                </span>
                {smartPlan.atrStopRationale}
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-slate-300 leading-relaxed">
                <span className="font-semibold text-emerald-300 block mb-0.5">
                  How Profit Targets Are Set (25% – 50%)
                </span>
                {smartPlan.tpRangeRationale}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Action Buttons Row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 text-[11px]">
        <span className="text-slate-400">
          Set an automatic alert or execute manually on DEX:
        </span>

        <div className="flex flex-wrap items-center gap-2">
          {onSaveRetestAlert && (
            <button
              type="button"
              disabled={retestSaving || smartPlan.price <= 0}
              onClick={async () => {
                setRetestSaving(true);
                setRetestFeedback(null);
                try {
                  const res = await onSaveRetestAlert(smartPlan.price);
                  if (res && !res.telegramActive) {
                    setRetestFeedback(
                      `Support level ${formatPrice(
                        smartPlan.price
                      )} saved for Re-test Alert. Enable Chat ID in the Alerts tab for Telegram push notifications on pullback.`
                    );
                  } else {
                    setRetestFeedback(
                      `Re-test Alert active at support ${formatPrice(
                        smartPlan.price
                      )} — Telegram & dashboard alerts ready if price pulls back into this zone.`
                    );
                  }
                } catch (err) {
                  setRetestFeedback(
                    err instanceof Error
                      ? err.message
                      : 'Failed to save Re-test Alert to server.'
                  );
                } finally {
                  setRetestSaving(false);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition-colors ${
                savedAlert?.isRetestSupport
                  ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                  : 'border-cyan-500/35 bg-[#090D16] text-cyan-300 hover:border-cyan-400/60'
              } disabled:opacity-50`}
            >
              <Bell className="h-3.5 w-3.5 text-cyan-400" />
              <span>
                {retestSaving
                  ? 'Saving Support...'
                  : savedAlert?.isRetestSupport && savedAlert.retestSupportPrice
                  ? `Re-test Alert (${formatPrice(savedAlert.retestSupportPrice)})`
                  : 'Re-test Alert'}
              </span>
            </button>
          )}
          {onApplySlTpAlerts && (
            <button
              type="button"
              onClick={() => onApplySlTpAlerts(smartPlan.stopLoss, smartPlan.tp2)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#090D16] px-2.5 py-1.5 font-medium text-slate-200 hover:border-amber-500/40 hover:text-amber-300 transition-colors"
            >
              <Bell className="h-3.5 w-3.5 text-amber-400" />
              <span>Set SL &amp; TP Alerts (25%-50%)</span>
            </button>
          )}
          <a
            href={buildPumpFunTradeUrl(mint, chainId)}
            target="_blank"
            rel="noopener noreferrer"
            data-mobile-direct-app="1"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/45 bg-emerald-500/15 px-3 py-1.5 font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors max-w-full min-w-0 whitespace-normal sm:whitespace-nowrap text-center leading-snug"
          >
            <span className="min-w-0 break-words">Pump.fun</span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
          <a
            href={optimalBuyUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-mobile-direct-app="1"
            className="inline-flex w-full sm:w-auto max-w-full min-w-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 sm:py-1.5 font-semibold text-slate-950 hover:bg-emerald-400 transition-colors whitespace-normal sm:whitespace-nowrap break-words text-center leading-snug"
          >
            <span className="min-w-0 break-words">
              Direct Entry {effectiveSol} SOL ({directRoute?.optimalDexLabel ?? getChainDexLabel(chainId, mint)})
            </span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
        </div>
      </div>

      {retestFeedback && (
        <div
          role="status"
          className="rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3.5 py-2 text-[11px] text-cyan-200"
        >
          {retestFeedback}
        </div>
      )}
    </section>
  );
};
