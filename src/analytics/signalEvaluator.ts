export type LiquidityTier = 'high' | 'medium' | 'low';
export type SignalOutcome = 'WIN' | 'LOSS' | 'EXPIRED';

export interface SignalFeatures {
  whaleScore: number;
  fibScore: number;
  sentimentScore: number;
}

export interface FrozenSignalSpec {
  id: string;
  symbol: string;
  createdAtMs: number;
  entryPrice: number;
  targetPrice: number;
  invalidationPrice: number;
  expiryHours: 24 | 72;
  aiConfidence: number;
  liquidityTier: LiquidityTier;
  features: SignalFeatures;
  specHash: string;
}

export interface Candle {
  timestampMs: number;
  high: number;
  low: number;
  close: number;
}

export interface EvaluatedSignal {
  id: string;
  symbol: string;
  outcome: SignalOutcome;
  grossReturnPct: number;
  roundTripCostPct: number;
  netReturnPct: number;
  aiConfidence: number;
  isWin: 0 | 1;
  closedAtMs: number;
}

export interface RuleWeights {
  whale: number;
  fib: number;
  sentiment: number;
  minCompositeScore: number;
}

export interface CalibrationBucket {
  bucket: string;
  count: number;
  avgPredictedProb: number;
  observedWinRate: number;
}

export interface TransparencyReport {
  mode: 'read-only-research-analytics';
  disclaimer: string;
  periodStartIso: string;
  periodEndIso: string;
  sampleSize: number;
  wins: number;
  losses: number;
  expired: number;
  winRatePct: number;
  avgWinPct: number;
  avgLossPct: number;
  winLossRatio: number | null;
  expectancyPct: number;
  maxDrawdownPct: number;
  brierScore: number;
  calibrationBuckets: CalibrationBucket[];
  activeWeights: RuleWeights;
}

/**
 * 1. Bekukan definisi menang, kalah, dan kedaluwarsa (24 atau 72 jam)
 * menggunakan Object.freeze + hash SHA-256 sebelum pengujian dimulai.
 */
export async function freezeSignalSpec(
  input: Omit<FrozenSignalSpec, 'specHash'>
): Promise<Readonly<FrozenSignalSpec>> {
  if (!Number.isFinite(input.entryPrice) || input.entryPrice <= 0) {
    throw new Error('entryPrice harus berupa angka positif.');
  }
  if (!Number.isFinite(input.targetPrice) || input.targetPrice <= input.entryPrice) {
    throw new Error('targetPrice harus lebih tinggi dari entryPrice.');
  }
  if (
    !Number.isFinite(input.invalidationPrice) ||
    input.invalidationPrice <= 0 ||
    input.invalidationPrice >= input.entryPrice
  ) {
    throw new Error('invalidationPrice harus di antara 0 dan entryPrice.');
  }
  if (input.expiryHours !== 24 && input.expiryHours !== 72) {
    throw new Error('expiryHours hanya boleh 24 atau 72 jam.');
  }

  const normalizedFeatures: SignalFeatures = {
    whaleScore: clamp01(input.features.whaleScore),
    fibScore: clamp01(input.features.fibScore),
    sentimentScore: clamp01(input.features.sentimentScore),
  };

  const canonical = JSON.stringify({
    id: input.id,
    symbol: input.symbol,
    createdAtMs: input.createdAtMs,
    entryPrice: input.entryPrice,
    targetPrice: input.targetPrice,
    invalidationPrice: input.invalidationPrice,
    expiryHours: input.expiryHours,
    aiConfidence: clamp01(input.aiConfidence),
    liquidityTier: input.liquidityTier,
    features: normalizedFeatures,
  });

  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonical)
  );
  const specHash = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return Object.freeze({
    id: input.id,
    symbol: input.symbol,
    createdAtMs: input.createdAtMs,
    entryPrice: input.entryPrice,
    targetPrice: input.targetPrice,
    invalidationPrice: input.invalidationPrice,
    expiryHours: input.expiryHours,
    aiConfidence: clamp01(input.aiConfidence),
    liquidityTier: input.liquidityTier,
    features: Object.freeze(normalizedFeatures),
    specHash,
  });
}

/**
 * 3. Estimasi biaya bursa/DEX + slippage altcoin pulang-pergi (0,2% - 1,0%)
 * berdasarkan tingkat likuiditas.
 */
export function getRoundTripCostPct(tier: LiquidityTier): number {
  switch (tier) {
    case 'high':
      return 0.2;
    case 'medium':
      return 0.55;
    case 'low':
      return 1.0;
  }
}

/**
 * Evaluasi satu sinyal beku terhadap candle nyata setelah sinyal terbit.
 * Jika target dan invalidasi tersentuh di candle yang sama, dicatat LOSS (konservatif).
 */
export function evaluateFrozenSignal(
  spec: Readonly<FrozenSignalSpec>,
  candles: Candle[]
): EvaluatedSignal {
  const expiryMs = spec.createdAtMs + spec.expiryHours * 3_600_000;
  const relevant = candles
    .filter((c) => c.timestampMs > spec.createdAtMs && c.timestampMs <= expiryMs)
    .sort((a, b) => a.timestampMs - b.timestampMs);

  let outcome: SignalOutcome = 'EXPIRED';
  let exitPrice =
    relevant.length > 0 ? relevant[relevant.length - 1].close : spec.entryPrice;
  let closedAtMs = expiryMs;

  for (const candle of relevant) {
    const hitInvalidation = candle.low <= spec.invalidationPrice;
    const hitTarget = candle.high >= spec.targetPrice;

    if (hitInvalidation) {
      outcome = 'LOSS';
      exitPrice = spec.invalidationPrice;
      closedAtMs = candle.timestampMs;
      break;
    }
    if (hitTarget) {
      outcome = 'WIN';
      exitPrice = spec.targetPrice;
      closedAtMs = candle.timestampMs;
      break;
    }
  }

  const grossReturnPct = ((exitPrice - spec.entryPrice) / spec.entryPrice) * 100;
  const roundTripCostPct = getRoundTripCostPct(spec.liquidityTier);
  const netReturnPct = grossReturnPct - roundTripCostPct;

  return {
    id: spec.id,
    symbol: spec.symbol,
    outcome,
    grossReturnPct: round4(grossReturnPct),
    roundTripCostPct: round4(roundTripCostPct),
    netReturnPct: round4(netReturnPct),
    aiConfidence: spec.aiConfidence,
    isWin: outcome === 'WIN' ? 1 : 0,
    closedAtMs,
  };
}

export function passesWeights(
  spec: Readonly<FrozenSignalSpec>,
  weights: RuleWeights
): boolean {
  const composite =
    spec.features.whaleScore * weights.whale +
    spec.features.fibScore * weights.fib +
    spec.features.sentimentScore * weights.sentiment;
  return composite >= weights.minCompositeScore;
}

/**
 * 2. Kalibrasi bobot aturan hanya pada potongan data latih (periode sebelumnya).
 */
export function calibrateWeightsOnTrainSet(
  trainItems: Array<{ spec: Readonly<FrozenSignalSpec>; result: EvaluatedSignal }>
): RuleWeights {
  const candidates: RuleWeights[] = [
    { whale: 0.45, fib: 0.3, sentiment: 0.25, minCompositeScore: 0.72 },
    { whale: 0.5, fib: 0.3, sentiment: 0.2, minCompositeScore: 0.75 },
    { whale: 0.4, fib: 0.4, sentiment: 0.2, minCompositeScore: 0.75 },
    { whale: 0.55, fib: 0.25, sentiment: 0.2, minCompositeScore: 0.78 },
  ];

  let bestWeights = candidates[0];
  let bestMeanNet = Number.NEGATIVE_INFINITY;

  for (const candidate of candidates) {
    const matched = trainItems.filter((item) => passesWeights(item.spec, candidate));
    if (matched.length === 0) continue;

    const meanNet =
      matched.reduce((sum, item) => sum + item.result.netReturnPct, 0) /
      matched.length;
    if (meanNet > bestMeanNet) {
      bestMeanNet = meanNet;
      bestWeights = candidate;
    }
  }

  return bestWeights;
}

/**
 * Jalankan evaluasi walk-forward (trainDays -> testDays) hanya dari data nyata.
 */
export function runWalkForwardEvaluation(
  dataset: Array<{ spec: Readonly<FrozenSignalSpec>; candles: Candle[] }>,
  options: { trainDays: number; testDays: number } = { trainDays: 30, testDays: 7 }
): TransparencyReport {
  const defaultWeights: RuleWeights = {
    whale: 0.5,
    fib: 0.3,
    sentiment: 0.2,
    minCompositeScore: 0.75,
  };

  if (dataset.length === 0) {
    return buildTransparencyReport([], defaultWeights);
  }

  const sorted = [...dataset].sort((a, b) => a.spec.createdAtMs - b.spec.createdAtMs);
  const dayMs = 86_400_000;
  const trainMs = options.trainDays * dayMs;
  const testMs = options.testDays * dayMs;

  const firstTs = sorted[0].spec.createdAtMs;
  const lastTs = sorted[sorted.length - 1].spec.createdAtMs;

  const evaluatedAll = sorted.map((row) => ({
    spec: row.spec,
    result: evaluateFrozenSignal(row.spec, row.candles),
  }));

  const outOfSample: EvaluatedSignal[] = [];
  let latestWeights = defaultWeights;

  for (let splitTs = firstTs + trainMs; splitTs <= lastTs; splitTs += testMs) {
    const trainSlice = evaluatedAll.filter(
      (x) => x.spec.createdAtMs >= splitTs - trainMs && x.spec.createdAtMs < splitTs
    );
    const testSlice = evaluatedAll.filter(
      (x) => x.spec.createdAtMs >= splitTs && x.spec.createdAtMs < splitTs + testMs
    );

    if (trainSlice.length === 0 || testSlice.length === 0) continue;

    latestWeights = calibrateWeightsOnTrainSet(trainSlice);
    for (const item of testSlice) {
      if (passesWeights(item.spec, latestWeights)) {
        outOfSample.push(item.result);
      }
    }
  }

  return buildTransparencyReport(outOfSample, latestWeights);
}

/**
 * 4 & 5. Hitung Brier score (kalibrasi probabilitas), max drawdown,
 * rasio untung-rugi rata-rata, dan laporan transparan read-only.
 */
export function buildTransparencyReport(
  results: EvaluatedSignal[],
  activeWeights: RuleWeights
): TransparencyReport {
  const ordered = [...results].sort((a, b) => a.closedAtMs - b.closedAtMs);
  const sampleSize = ordered.length;

  const winsList = ordered.filter((r) => r.outcome === 'WIN');
  const lossesList = ordered.filter((r) => r.outcome === 'LOSS');
  const expired = ordered.filter((r) => r.outcome === 'EXPIRED').length;

  const winRatePct = sampleSize > 0 ? (winsList.length / sampleSize) * 100 : 0;
  const avgWinPct =
    winsList.length > 0
      ? winsList.reduce((sum, r) => sum + r.netReturnPct, 0) / winsList.length
      : 0;
  const avgLossPct =
    lossesList.length > 0
      ? lossesList.reduce((sum, r) => sum + r.netReturnPct, 0) / lossesList.length
      : 0;

  const winLossRatio =
    avgLossPct < 0 ? round4(avgWinPct / Math.abs(avgLossPct)) : null;
  const expectancyPct =
    sampleSize > 0
      ? ordered.reduce((sum, r) => sum + r.netReturnPct, 0) / sampleSize
      : 0;

  let equity = 100;
  let peak = 100;
  let maxDrawdownPct = 0;
  for (const r of ordered) {
    equity = equity * (1 + r.netReturnPct / 100);
    if (equity > peak) peak = equity;
    const drawdown = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
    if (drawdown > maxDrawdownPct) maxDrawdownPct = drawdown;
  }

  const brierScore =
    sampleSize > 0
      ? ordered.reduce((sum, r) => sum + Math.pow(r.aiConfidence - r.isWin, 2), 0) /
        sampleSize
      : 0;

  const ranges: Array<[string, number, number]> = [
    ['0.50-0.69', 0.5, 0.7],
    ['0.70-0.79', 0.7, 0.8],
    ['0.80-0.89', 0.8, 0.9],
    ['0.90-1.00', 0.9, 1.01],
  ];
  const calibrationBuckets: CalibrationBucket[] = ranges.map(([bucket, min, max]) => {
    const group = ordered.filter(
      (r) => r.aiConfidence >= min && r.aiConfidence < max
    );
    const count = group.length;
    const avgPredictedProb =
      count > 0
        ? round4(group.reduce((sum, r) => sum + r.aiConfidence, 0) / count)
        : 0;
    const observedWinRate =
      count > 0 ? round4(group.reduce((sum, r) => sum + r.isWin, 0) / count) : 0;
    return { bucket, count, avgPredictedProb, observedWinRate };
  });

  const periodStartIso =
    sampleSize > 0 ? new Date(ordered[0].closedAtMs).toISOString() : '';
  const periodEndIso =
    sampleSize > 0
      ? new Date(ordered[sampleSize - 1].closedAtMs).toISOString()
      : '';

  return {
    mode: 'read-only-research-analytics',
    disclaimer:
      'Quenvora (quenvora.web.id) is read-only analytics software. Historical metrics include modeled fees/slippage and do not guarantee future results.',
    periodStartIso,
    periodEndIso,
    sampleSize,
    wins: winsList.length,
    losses: lossesList.length,
    expired,
    winRatePct: round4(winRatePct),
    avgWinPct: round4(avgWinPct),
    avgLossPct: round4(avgLossPct),
    winLossRatio,
    expectancyPct: round4(expectancyPct),
    maxDrawdownPct: round4(maxDrawdownPct),
    brierScore: round4(brierScore),
    calibrationBuckets,
    activeWeights,
  };
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
