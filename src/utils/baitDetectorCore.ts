export type Regime = 'trend_up' | 'trend_down' | 'range';
export type BaitVerdict = 'clean_flow' | 'caution_crowded' | 'likely_exit_liquidity';

export interface FibLevels {
  r382: number;
  r500: number;
  r618: number;
  ext1272: number;
}

export interface BaitInput {
  symbol: string;
  regime: Regime;
  price: number;
  change24hPct: number;
  whaleNetFlowUsd: number;
  upperWickRatio: number; // 0..1: (high - max(open,close)) / (high - low)
  lowerWickRatio: number; // 0..1: (min(open,close) - low) / (high - low)
  fibLevels: FibLevels;
}

export interface BaitAssessment {
  symbol: string;
  regime: Regime;
  nearestFibKey: keyof FibLevels;
  fibDistancePct: number;
  baitRisk: number; // 0..1
  verdict: BaitVerdict;
  historicalTrapRatePct: number | null;
  historicalSamples: number;
  reasons: string[];
  evaluatedAt: number;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
const round2 = (v: number): number => Math.round(v * 100) / 100;

export function findNearestFib(
  price: number,
  fibLevels: FibLevels
): { key: keyof FibLevels; distancePct: number } {
  const entries = Object.entries(fibLevels) as Array<[keyof FibLevels, number]>;
  let bestKey: keyof FibLevels = 'r500';
  let bestDist = Infinity;

  for (const [key, level] of entries) {
    if (!Number.isFinite(level) || level <= 0 || !Number.isFinite(price) || price <= 0) continue;
    const dist = Math.abs(price - level) / level;
    if (dist < bestDist) {
      bestDist = dist;
      bestKey = key;
    }
  }

  return {
    key: bestKey,
    distancePct: Number.isFinite(bestDist) ? round2(bestDist * 100) : 100,
  };
}

/** Pure deterministic scorer (zero LLM calls, runtime-agnostic for Node/Express & Cloudflare Workers). */
export function computeBaitRiskCore(
  input: BaitInput,
  historicalSamples: number,
  historicalLosses: number,
  now = Date.now()
): BaitAssessment {
  const symbol = input.symbol.toUpperCase();
  const { key: nearestFibKey, distancePct } = findNearestFib(input.price, input.fibLevels);
  const reasons: string[] = [];

  // 1. Proximity to key Fibonacci level (highest risk when <= 1.2% away)
  const fibProximityScore = clamp01(1 - distancePct / 3.0);
  if (distancePct <= 1.2) {
    reasons.push(`Price sits ${distancePct}% from ${nearestFibKey}`);
  }

  // 2. Whale net-flow vs price & wick-rejection divergence
  let divergenceScore = 0;
  const heavyInflow = input.whaleNetFlowUsd >= 250_000;
  const heavyOutflow = input.whaleNetFlowUsd <= -250_000;
  const upperWick = clamp01(input.upperWickRatio);
  const lowerWick = clamp01(input.lowerWickRatio);

  if (heavyInflow && (input.change24hPct <= -1.5 || upperWick >= 0.45)) {
    divergenceScore = 0.85;
    reasons.push('Positive whale flow met price weakness or upper-wick rejection');
  } else if (heavyOutflow && (input.change24hPct >= 1.5 || lowerWick >= 0.45)) {
    divergenceScore = 0.75;
    reasons.push('Negative whale flow met dip absorption or lower-wick bounce');
  } else if (Math.abs(input.whaleNetFlowUsd) >= 150_000) {
    divergenceScore = 0.25;
  }

  // 3. Historical trap rate (only activates when >= 6 graded samples exist)
  const safeSamples = Math.max(0, Math.floor(historicalSamples));
  const safeLosses = Math.max(0, Math.min(safeSamples, Math.floor(historicalLosses)));
  const hasEnoughHistory = safeSamples >= 6;
  const trapRate = hasEnoughHistory ? safeLosses / safeSamples : 0.35;
  const historicalTrapRatePct = hasEnoughHistory ? round2(trapRate * 100) : null;

  if (hasEnoughHistory && trapRate >= 0.55) {
    reasons.push(
      `High-whale setups lost ${historicalTrapRatePct}% over ${safeSamples} graded samples in ${input.regime}`
    );
  }

  const baitRisk = round2(
    clamp01(divergenceScore * 0.5 + fibProximityScore * 0.25 + trapRate * 0.25)
  );

  const verdict: BaitVerdict =
    baitRisk >= 0.65
      ? 'likely_exit_liquidity'
      : baitRisk >= 0.42
      ? 'caution_crowded'
      : 'clean_flow';

  return {
    symbol,
    regime: input.regime,
    nearestFibKey,
    fibDistancePct: distancePct,
    baitRisk,
    verdict,
    historicalTrapRatePct,
    historicalSamples: safeSamples,
    reasons,
    evaluatedAt: now,
  };
}
