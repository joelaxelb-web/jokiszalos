import type { EarlyWhaleEntryCoin } from '../types/solana';
import {
  computeSignalStats,
  loadSignalHistory,
  type RecordedSignal,
  type SignalMode,
} from './signalHistory';
import {
  countPriorTradesForCoin,
  evaluateWithSystemBrain,
  getDualBrainStrategyAdjustments,
  getRealtimeOutcomeHeuristic,
  isTokenStrictlySlBanned,
} from './systemBrain';
import { assessChartContinuation, judgeCandidateAgainstConstitution } from './counterBrain';

const ADAPTIVE_PREF_KEY = 'quenvora_adaptive_learning_v1';
export const ADAPTIVE_UPDATE_EVENT = 'qv:adaptive-learning-updated';
const REPEAT_SL_COOLDOWN_MS = 48 * 3_600_000;

export type AdaptivePosture = 'normal' | 'defensive' | 'strict_guard' | 'lockdown_guard';

export interface AdaptiveLearningPreferences {
  stdEnabled: boolean;
  ultraStrictEnabled: boolean;
}

export interface BlockedTokenRule {
  chainId: string;
  mint: string;
  symbol: string;
  slCount: number;
  lastSlAt: number;
  expiresAt: number;
  lastRoiPct: number;
}

export interface BucketPerformance {
  dimension: 'chain' | 'liquidity' | 'age' | 'momentum5m' | 'buyRatio5m';
  bucket: string;
  label: string;
  decided: number;
  wins: number;
  losses: number;
  winRatePct: number;
  avgRoiPct: number;
  avgDrawdownPct: number;
  status: 'strong' | 'neutral' | 'weak';
}

export interface LearnedGuardrailRule {
  id: string;
  severity: 'info' | 'warn' | 'critical';
  title: string;
  detail: string;
}

export interface AdaptiveProfile {
  mode: SignalMode;
  enabled: boolean;
  posture: AdaptivePosture;
  decidedSamples: number;
  currentSlStreak: number;
  avgDrawdownPct: number;
  worstDrawdownPct: number;
  blockedTokens: BlockedTokenRule[];
  minSafetyBoost: number;
  minTrustBoost: number;
  minEvBoost: number;
  raisedMinLiquidityUsd: number | null;
  cappedMaxMove5mPct: number | null;
  raisedMinBuyRatio5mPct: number | null;
  avoidEarlyAgeHours: number | null;
  raisedMinProfitFactor: number | null;
  cappedMaxTop10Pct: number | null;
  rollingWinRatePct: number | null;
  weakChainBoosts: Record<string, { safetyBoost: number; trustBoost: number; evBoost: number }>;
  strongBuckets: BucketPerformance[];
  weakBuckets: BucketPerformance[];
  rules: LearnedGuardrailRule[];
  updatedAt: number;
}

export interface AdaptiveCoinEvaluation {
  allowed: boolean;
  blockedReason: string | null;
  scoreDelta: number;
  tags: Array<{ label: string; tone: 'positive' | 'warn' }>;
}

const DEFAULT_PREFS: AdaptiveLearningPreferences = {
  stdEnabled: true,
  ultraStrictEnabled: true,
};

export function loadAdaptivePreferences(): AdaptiveLearningPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFS };
  try {
    const raw = window.localStorage.getItem(ADAPTIVE_PREF_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<AdaptiveLearningPreferences>;
    return {
      stdEnabled: typeof parsed.stdEnabled === 'boolean' ? parsed.stdEnabled : true,
      ultraStrictEnabled:
        typeof parsed.ultraStrictEnabled === 'boolean' ? parsed.ultraStrictEnabled : true,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function isAdaptiveEnabledForMode(mode: SignalMode): boolean {
  const prefs = loadAdaptivePreferences();
  return mode === 'ultra_strict' ? prefs.ultraStrictEnabled : prefs.stdEnabled;
}

export function setAdaptiveEnabledForMode(mode: SignalMode, enabled: boolean): void {
  if (typeof window === 'undefined') return;
  const current = loadAdaptivePreferences();
  const next: AdaptiveLearningPreferences =
    mode === 'ultra_strict'
      ? { ...current, ultraStrictEnabled: enabled }
      : { ...current, stdEnabled: enabled };
  try {
    window.localStorage.setItem(ADAPTIVE_PREF_KEY, JSON.stringify(next));
    window.dispatchEvent(
      new CustomEvent(ADAPTIVE_UPDATE_EVENT, { detail: { mode, enabled } })
    );
  } catch {
    // Ignore storage quota issues
  }
}

function getLiquidityBucket(liq?: number): string | null {
  if (typeof liq !== 'number' || !Number.isFinite(liq) || liq <= 0) return null;
  if (liq < 20_000) return 'lt20k';
  if (liq < 60_000) return '20k_60k';
  return 'gte60k';
}

function getAgeBucket(ageH?: number | null): string | null {
  if (typeof ageH !== 'number' || !Number.isFinite(ageH) || ageH < 0) return null;
  if (ageH < 1) return 'lt1h';
  if (ageH < 6) return '1h_6h';
  if (ageH < 24) return '6h_24h';
  return 'gte24h';
}

function getMomentum5mBucket(move?: number): string | null {
  if (typeof move !== 'number' || !Number.isFinite(move)) return null;
  if (move < 5) return 'lt5';
  if (move <= 15) return '5_15';
  return 'gt15';
}

function getBuyRatioBucket(buyRatio?: number): string | null {
  if (typeof buyRatio !== 'number' || !Number.isFinite(buyRatio)) return null;
  if (buyRatio < 60) return 'lt60';
  if (buyRatio <= 75) return '60_75';
  return 'gt75';
}

function formatBucketLabel(dimension: BucketPerformance['dimension'], bucket: string): string {
  if (dimension === 'chain') return bucket.toUpperCase();
  if (dimension === 'liquidity') {
    if (bucket === 'lt20k') return 'Liq <$20K';
    if (bucket === '20k_60k') return 'Liq $20K–$60K';
    return 'Liq ≥$60K';
  }
  if (dimension === 'age') {
    if (bucket === 'lt1h') return 'Age <1h';
    if (bucket === '1h_6h') return 'Age 1h–6h';
    if (bucket === '6h_24h') return 'Age 6h–24h';
    return 'Age ≥24h';
  }
  if (dimension === 'momentum5m') {
    if (bucket === 'lt5') return '5m <+5%';
    if (bucket === '5_15') return '5m +5%..+15%';
    return '5m >+15%';
  }
  if (bucket === 'lt60') return 'Buy <60%';
  if (bucket === '60_75') return 'Buy 60%–75%';
  return 'Buy >75%';
}

function buildBucketStats(
  decided: RecordedSignal[],
  dimension: BucketPerformance['dimension'],
  extractor: (s: RecordedSignal) => string | null
): BucketPerformance[] {
  const map = new Map<
    string,
    { wins: number; losses: number; roiSum: number; ddSum: number; count: number }
  >();

  for (const s of decided) {
    const key = extractor(s);
    if (!key) continue;
    const prev = map.get(key) ?? { wins: 0, losses: 0, roiSum: 0, ddSum: 0, count: 0 };
    const isWin = s.outcome === 'tp1_hit' || s.outcome === 'tp2_hit';
    const dd =
      typeof s.maxDrawdownPct === 'number'
        ? Math.min(0, s.maxDrawdownPct)
        : s.entryPriceUsd > 0
        ? Math.min(0, ((s.lowPriceUsd - s.entryPriceUsd) / s.entryPriceUsd) * 100)
        : 0;
    prev.count += 1;
    if (isWin) prev.wins += 1;
    else prev.losses += 1;
    prev.roiSum += s.roiPct;
    prev.ddSum += dd;
    map.set(key, prev);
  }

  const results: BucketPerformance[] = [];
  for (const [bucket, val] of map.entries()) {
    const wr = val.count > 0 ? (val.wins / val.count) * 100 : 0;
    const avgRoi = val.count > 0 ? val.roiSum / val.count : 0;
    const avgDd = val.count > 0 ? val.ddSum / val.count : 0;
    let status: BucketPerformance['status'] = 'neutral';
    if (val.count >= 2 && wr >= 65 && avgRoi > 0) status = 'strong';
    else if (val.losses >= 2 && wr < 40) status = 'weak';
    results.push({
      dimension,
      bucket,
      label: formatBucketLabel(dimension, bucket),
      decided: val.count,
      wins: val.wins,
      losses: val.losses,
      winRatePct: Number(wr.toFixed(1)),
      avgRoiPct: Number(avgRoi.toFixed(2)),
      avgDrawdownPct: Number(avgDd.toFixed(2)),
      status,
    });
  }
  return results.sort((a, b) => b.decided - a.decided || b.winRatePct - a.winRatePct);
}

export function buildAdaptiveProfile(
  mode: SignalMode,
  rawSignals?: RecordedSignal[],
  enabledOverride?: boolean
): AdaptiveProfile {
  const now = Date.now();
  const enabled = enabledOverride ?? isAdaptiveEnabledForMode(mode);
  const all = rawSignals ?? loadSignalHistory();
  const modeSignals = all.filter((s) => s.mode === mode);
  const stats = computeSignalStats(modeSignals);

  const modeDecided = modeSignals.filter(
    (s) => s.outcome === 'tp1_hit' || s.outcome === 'tp2_hit' || s.outcome === 'sl_hit'
  );
  // Pool cross-mode decided outcomes when a single mode has limited history so win-rate learning ramps up faster
  const crossDecided =
    modeDecided.length >= 6
      ? modeDecided
      : all.filter(
          (s) => s.outcome === 'tp1_hit' || s.outcome === 'tp2_hit' || s.outcome === 'sl_hit'
        );
  const decided = crossDecided;

  // 1) Repeat-SL token cooldown (48h)
  const slMap = new Map<string, BlockedTokenRule>();
  for (const s of modeSignals) {
    if (s.outcome !== 'sl_hit') continue;
    const closedTs = s.closedAt ?? s.lastUpdatedAt ?? s.recordedAt;
    const expiresAt = closedTs + REPEAT_SL_COOLDOWN_MS;
    if (expiresAt <= now) continue;
    const key = `${s.chainId.toLowerCase()}:${s.mint.toLowerCase()}`;
    const prev = slMap.get(key);
    if (!prev) {
      slMap.set(key, {
        chainId: s.chainId.toLowerCase(),
        mint: s.mint,
        symbol: s.symbol,
        slCount: 1,
        lastSlAt: closedTs,
        expiresAt,
        lastRoiPct: s.roiPct,
      });
    } else {
      prev.slCount += 1;
      if (closedTs > prev.lastSlAt) {
        prev.lastSlAt = closedTs;
        prev.expiresAt = expiresAt;
        prev.lastRoiPct = s.roiPct;
      }
    }
  }
  const blockedTokens = Array.from(slMap.values()).sort((a, b) => b.lastSlAt - a.lastSlAt);

  // 2) Drawdown & consecutive-SL circuit breaker
  let posture: AdaptivePosture = 'normal';
  let minSafetyBoost = 0;
  let minTrustBoost = 0;
  let minEvBoost = 0;

  const rules: LearnedGuardrailRule[] = [];

  if (blockedTokens.length > 0) {
    rules.push({
      id: 'repeat-sl-cooldown',
      severity: 'warn',
      title: `${blockedTokens.length} token SL cooldown (48h)`,
      detail: 'Stops re-entering exact tokens that already hit Stop-Loss.',
    });
  }

  const realtimeHeuristic = getRealtimeOutcomeHeuristic();
  const rollingSorted = [...decided].sort(
    (a, b) => (b.closedAt ?? b.recordedAt) - (a.closedAt ?? a.recordedAt)
  );
  const rollingWindow = rollingSorted.slice(0, 10);
  const rollingWins = rollingWindow.filter(
    (s) => s.outcome === 'tp1_hit' || s.outcome === 'tp2_hit'
  ).length;
  const rollingWinRatePct =
    rollingWindow.length > 0 ? Number(((rollingWins / rollingWindow.length) * 100).toFixed(1)) : null;

  if (
    stats.currentSlStreak >= 4 ||
    realtimeHeuristic.strictTightenLevel >= 3 ||
    (rollingWindow.length >= 6 && rollingWinRatePct !== null && rollingWinRatePct < 35)
  ) {
    posture = 'lockdown_guard';
    minSafetyBoost = 10;
    minTrustBoost = 8;
    minEvBoost = 5;
  } else if (
    stats.currentSlStreak >= 3 ||
    realtimeHeuristic.strictTightenLevel >= 2
  ) {
    posture = 'strict_guard';
    minSafetyBoost = 8;
    minTrustBoost = 6;
    minEvBoost = 4;
    rules.push({
      id: 'streak-sl-strict',
      severity: 'critical',
      title: `Drawdown circuit breaker (${stats.currentSlStreak}x SL streak)`,
      detail: 'Raised min Safety +8, Trust +6, and EV +4% until a winning setup closes.',
    });
  } else if (
    stats.currentSlStreak >= 2 ||
    realtimeHeuristic.strictTightenLevel >= 1 ||
    (decided.length >= 4 && stats.avgDrawdownPct <= -9)
  ) {
    posture = 'defensive';
    minSafetyBoost = 4;
    minTrustBoost = 4;
    minEvBoost = 2;
    rules.push({
      id: 'defensive-guard',
      severity: 'warn',
      title:
        stats.currentSlStreak >= 2
          ? `Defensive mode (${stats.currentSlStreak}x SL streak)`
          : `Defensive mode (Avg DD ${stats.avgDrawdownPct.toFixed(1)}%)`,
      detail: 'Raised min Safety +4, Trust +4, and EV +2% to reduce drawdown.',
    });
  }

  // 3) Feature bucket analysis
  const chainStats = buildBucketStats(decided, 'chain', (s) => s.chainId.toLowerCase());
  const liqStats = buildBucketStats(decided, 'liquidity', (s) => getLiquidityBucket(s.liquidityUsd));
  const ageStats = buildBucketStats(decided, 'age', (s) => getAgeBucket(s.pairAgeHours));
  const momStats = buildBucketStats(decided, 'momentum5m', (s) => getMomentum5mBucket(s.priceChange5m));
  const buyStats = buildBucketStats(decided, 'buyRatio5m', (s) => getBuyRatioBucket(s.buyRatio5m));

  const allBuckets = [...chainStats, ...liqStats, ...ageStats, ...momStats, ...buyStats];
  const strongBuckets = allBuckets.filter((b) => b.status === 'strong');
  const weakBuckets = allBuckets.filter((b) => b.status === 'weak');

  const weakChainBoosts: AdaptiveProfile['weakChainBoosts'] = {};
  for (const ch of chainStats) {
    if (ch.decided >= 3 && ch.winRatePct < 35 && ch.avgRoiPct < -3) {
      weakChainBoosts[ch.bucket] = { safetyBoost: 6, trustBoost: 5, evBoost: 2 };
      rules.push({
        id: `weak-chain-${ch.bucket}`,
        severity: 'warn',
        title: `${ch.label} tight filter (WR ${ch.winRatePct}%)`,
        detail: `${ch.losses} SL / ${ch.wins} TP · raises Safety +6, Trust +5, EV +2% on ${ch.label}.`,
      });
    }
  }

  // Liquidity floor tightening if low-liquidity bucket keeps losing
  let raisedMinLiquidityUsd: number | null = null;
  const lt20k = liqStats.find((b) => b.bucket === 'lt20k');
  if (lt20k && lt20k.status === 'weak' && mode === 'std') {
    raisedMinLiquidityUsd = 20_000;
    rules.push({
      id: 'liq-floor-20k',
      severity: 'warn',
      title: 'Raised min Liquidity to $20K',
      detail: `Sub-$20K pools had WR ${lt20k.winRatePct}% (${lt20k.losses} SL / ${lt20k.wins} TP).`,
    });
  }

  // 5m chase cap tightening if >+15% spikes keep reversing into SL
  let cappedMaxMove5mPct: number | null = null;
  const gt15 = momStats.find((b) => b.bucket === 'gt15');
  if (gt15 && gt15.status === 'weak') {
    cappedMaxMove5mPct = 15;
    rules.push({
      id: 'cap-5m-chase',
      severity: 'warn',
      title: 'Capped 5m entry move at +15%',
      detail: `Chasing >+15% spikes had WR ${gt15.winRatePct}% (${gt15.losses} SL / ${gt15.wins} TP).`,
    });
  }

  // Buy ratio tightening if <60% entries underperform
  let raisedMinBuyRatio5mPct: number | null = null;
  const lt60 = buyStats.find((b) => b.bucket === 'lt60');
  if (lt60 && lt60.status === 'weak') {
    raisedMinBuyRatio5mPct = 60;
    rules.push({
      id: 'buy-ratio-floor',
      severity: 'warn',
      title: 'Raised min 5m Buy Ratio to 60%',
      detail: `<60% buy ratio entries had WR ${lt60.winRatePct}% (${lt60.losses} SL / ${lt60.wins} TP).`,
    });
  }

  // Ultra-fresh age guard if <1h entries repeatedly stop out
  let avoidEarlyAgeHours: number | null = null;
  const lt1h = ageStats.find((b) => b.bucket === 'lt1h');
  if (lt1h && lt1h.status === 'weak' && lt1h.losses >= 3) {
    avoidEarlyAgeHours = 1;
    rules.push({
      id: 'age-guard-1h',
      severity: 'warn',
      title: 'Skipping <1h launches temporarily',
      detail: `<1h entries had WR ${lt1h.winRatePct}% (${lt1h.losses} SL / ${lt1h.wins} TP).`,
    });
  }

  if (strongBuckets.length > 0) {
    rules.push({
      id: 'strong-pattern-boost',
      severity: 'info',
      title: `${strongBuckets.length} high-WR pattern${strongBuckets.length > 1 ? 's' : ''} prioritized`,
      detail: strongBuckets
        .slice(0, 3)
        .map((b) => `${b.label} (${b.winRatePct}% WR)`)
        .join(' · '),
    });
  }

  if (rules.length === 0) {
    rules.push({
      id: 'learning-collecting',
      severity: 'info',
      title: decided.length > 0 ? 'Baseline optimal — no losses flagged' : 'Collecting outcome data',
      detail:
        decided.length > 0
          ? `${decided.length} closed/TP signal${decided.length > 1 ? 's' : ''} logged; baseline strict filters remain active.`
          : 'Auto-Learn activates stricter guardrails automatically after TP/SL outcomes are recorded.',
    });
  }

  // Profit Factor floor tightening when lower-PF entries repeatedly hit SL
  let raisedMinProfitFactor: number | null = null;
  const basePfCutoff = mode === 'ultra_strict' ? 2.0 : 1.8;
  const lowPfDecided = decided.filter(
    (s) => typeof s.profitFactor === 'number' && s.profitFactor < basePfCutoff
  );
  const lowPfLosses = lowPfDecided.filter((s) => s.outcome === 'sl_hit').length;
  if (lowPfDecided.length >= 2 && lowPfLosses / lowPfDecided.length >= 0.55) {
    raisedMinProfitFactor = basePfCutoff;
  }

  // Top-10 holder concentration cap tightening when concentrated pools dump into SL
  let cappedMaxTop10Pct: number | null = null;
  const wideHolders = decided.filter(
    (s) => typeof s.top10HoldersPct === 'number' && s.top10HoldersPct > 35
  );
  const wideHolderLosses = wideHolders.filter((s) => s.outcome === 'sl_hit').length;
  if (wideHolders.length >= 2 && wideHolderLosses >= 2 && wideHolderLosses / wideHolders.length >= 0.55) {
    cappedMaxTop10Pct = posture === 'lockdown_guard' ? 30 : 35;
  }

  // Merge Brain 2 adversarial strategy critiques (strictly additive — never loosens baseline or Brain 1)
  const dualAdj = getDualBrainStrategyAdjustments(mode);
  minSafetyBoost = Math.max(minSafetyBoost, dualAdj.extraSafetyBoost);
  minTrustBoost = Math.max(minTrustBoost, dualAdj.extraTrustBoost);
  minEvBoost = Math.max(minEvBoost, dualAdj.extraEvBoost);
  if (dualAdj.minProfitFactorFloor !== null) {
    raisedMinProfitFactor =
      raisedMinProfitFactor === null
        ? dualAdj.minProfitFactorFloor
        : Math.max(raisedMinProfitFactor, dualAdj.minProfitFactorFloor);
  }
  if (dualAdj.maxTop10Cap !== null) {
    cappedMaxTop10Pct =
      cappedMaxTop10Pct === null
        ? dualAdj.maxTop10Cap
        : Math.min(cappedMaxTop10Pct, dualAdj.maxTop10Cap);
  }
  if (dualAdj.maxMove5mCap !== null) {
    cappedMaxMove5mPct =
      cappedMaxMove5mPct === null
        ? dualAdj.maxMove5mCap
        : Math.min(cappedMaxMove5mPct, dualAdj.maxMove5mCap);
  }
  if (dualAdj.minLiquidityUsd !== null && mode === 'std') {
    raisedMinLiquidityUsd =
      raisedMinLiquidityUsd === null
        ? dualAdj.minLiquidityUsd
        : Math.max(raisedMinLiquidityUsd, dualAdj.minLiquidityUsd);
  }
  if (dualAdj.avoidEarlyAgeHours !== null) {
    avoidEarlyAgeHours =
      avoidEarlyAgeHours === null
        ? dualAdj.avoidEarlyAgeHours
        : Math.max(avoidEarlyAgeHours, dualAdj.avoidEarlyAgeHours);
  }
  if (dualAdj.strictTightenLevel >= 3 && posture !== 'lockdown_guard') {
    posture = 'lockdown_guard';
  } else if (dualAdj.strictTightenLevel >= 2 && posture === 'normal') {
    posture = 'strict_guard';
  } else if (dualAdj.strictTightenLevel >= 1 && posture === 'normal') {
    posture = 'defensive';
  }

  return {
    mode,
    enabled,
    posture,
    decidedSamples: decided.length,
    currentSlStreak: stats.currentSlStreak,
    avgDrawdownPct: stats.avgDrawdownPct,
    worstDrawdownPct: stats.worstDrawdownPct ?? 0,
    blockedTokens,
    minSafetyBoost,
    minTrustBoost,
    minEvBoost,
    raisedMinLiquidityUsd,
    cappedMaxMove5mPct,
    raisedMinBuyRatio5mPct,
    avoidEarlyAgeHours,
    raisedMinProfitFactor,
    cappedMaxTop10Pct,
    rollingWinRatePct,
    weakChainBoosts,
    strongBuckets,
    weakBuckets,
    rules,
    updatedAt: now,
  };
}

export function evaluateCoinWithAdaptiveLearning(
  coin: EarlyWhaleEntryCoin,
  profile: AdaptiveProfile
): AdaptiveCoinEvaluation {
  // 0) Global persistent 48h SL ban (mint, pairAddress, or micro-cap symbol relaunch across ALL modes & sections)
  if (
    isTokenStrictlySlBanned({
      mint: coin.mint,
      pairAddress: coin.pairAddress,
      symbol: coin.symbol,
      chainId: coin.chainId,
      marketCap: coin.marketCap,
    })
  ) {
    return {
      allowed: false,
      blockedReason: `SL cooldown (${coin.symbol} hit SL)`,
      scoreDelta: -100,
      tags: [{ label: 'SL Cooldown', tone: 'warn' }],
    };
  }

  // 0b) Constitutional Judge gate: foundational rules CANNOT be bypassed even if adaptive learning is toggled off
  const priorTrades = countPriorTradesForCoin(coin.mint, coin.chainId);
  const continuation = assessChartContinuation({
    priceChange5m: coin.priceChange5m,
    priceChange1h: coin.priceChange1h,
    buyRatio5m: coin.buyRatio5m,
    liquidityUsd: coin.liquidityUsd,
    volume1h: coin.volume1h,
    top10HoldersPct: coin.top10HoldersPct,
    safetyScore: coin.rugSafetyScore,
    trustScore: coin.whaleTrustScore,
    devDumpDetected: coin.devDumpDetected,
    priorTradeCount: priorTrades,
  });
  const judgeVerdict = judgeCandidateAgainstConstitution({
    mode: profile.mode,
    mint: coin.mint,
    pairAddress: coin.pairAddress,
    symbol: coin.symbol,
    chainId: coin.chainId,
    riskLevel: coin.riskLevel,
    mintAuthorityRenounced: coin.mintAuthorityRenounced,
    freezeAuthorityDisabled: coin.freezeAuthorityDisabled,
    devDumpDetected: coin.devDumpDetected,
    safetyScore: coin.rugSafetyScore,
    trustScore: coin.whaleTrustScore,
    expectedPct: coin.expectancy?.expectedPct,
    profitFactor: coin.expectancy?.profitFactor,
    liquidityUsd: coin.liquidityUsd,
    priorTradeCount: priorTrades,
    chartSupportsContinuation: continuation.allowReentryAfterTwoTrades,
  });
  if (!judgeVerdict.compliant) {
    return {
      allowed: false,
      blockedReason: `Core rule guard (${judgeVerdict.violatedRules[0]})`,
      scoreDelta: -100,
      tags: [],
    };
  }

  if (!profile.enabled) {
    return { allowed: true, blockedReason: null, scoreDelta: 0, tags: [] };
  }

  const chainKey = (coin.chainId || 'solana').toLowerCase();
  const mintKey = coin.mint.toLowerCase();

  // 1) Repeat-SL token cooldown (mode history fallback)
  const blockedMatch = profile.blockedTokens.find(
    (b) => b.chainId === chainKey && b.mint.toLowerCase() === mintKey
  );
  if (blockedMatch) {
    return {
      allowed: false,
      blockedReason: `SL cooldown (${blockedMatch.symbol} hit SL)`,
      scoreDelta: -100,
      tags: [{ label: 'SL Cooldown', tone: 'warn' }],
    };
  }

  // 1b) Companion self-learning brain evaluation (strictly additive — never loosens core rules)
  const brainEval = evaluateWithSystemBrain(coin, profile.mode);
  if (brainEval.blocked) {
    return {
      allowed: false,
      blockedReason:
        brainEval.blockKind === 'sl_cooldown' ||
        brainEval.blockKind === 'symbol_relaunch_guard' ||
        brainEval.blockKind === 'forgotten_coin'
          ? `SL cooldown (${coin.symbol} hit SL)`
          : brainEval.blockKind === 'constitutional_violation'
          ? `Core rule guard (${coin.symbol})`
          : brainEval.blockKind === 'one_strike_repeat'
          ? `1-strike mistake lock (${coin.symbol})`
          : 'Companion caution filter',
      scoreDelta: brainEval.scoreDelta,
      tags: [],
    };
  }

  // 2) Baseline thresholds per mode + learned boosts
  const baseSafety = profile.mode === 'ultra_strict' ? 80 : 72;
  const baseTrust = profile.mode === 'ultra_strict' ? 76 : 70;
  const baseEv = profile.mode === 'ultra_strict' ? 12 : 10;

  const chBoost = profile.weakChainBoosts[chainKey] ?? {
    safetyBoost: 0,
    trustBoost: 0,
    evBoost: 0,
  };

  const reqSafety = baseSafety + profile.minSafetyBoost + chBoost.safetyBoost;
  const reqTrust = baseTrust + profile.minTrustBoost + chBoost.trustBoost;
  const reqEv = baseEv + profile.minEvBoost + chBoost.evBoost;

  const trust = coin.whaleTrustScore ?? 0;
  const evPct = coin.expectancy?.expectedPct ?? 0;
  const ageH =
    coin.pairAgeHours ??
    (coin.pairCreatedAt ? (Date.now() - coin.pairCreatedAt) / 3_600_000 : null);

  if (profile.raisedMinLiquidityUsd !== null && coin.liquidityUsd < profile.raisedMinLiquidityUsd) {
    return {
      allowed: false,
      blockedReason: `Auto-Learn Liq < $${Math.round(profile.raisedMinLiquidityUsd / 1000)}K`,
      scoreDelta: -30,
      tags: [],
    };
  }

  if (
    profile.cappedMaxMove5mPct !== null &&
    coin.priceChange5m > profile.cappedMaxMove5mPct
  ) {
    return {
      allowed: false,
      blockedReason: `Auto-Learn 5m > +${profile.cappedMaxMove5mPct}% chase guard`,
      scoreDelta: -25,
      tags: [],
    };
  }

  if (
    profile.raisedMinBuyRatio5mPct !== null &&
    typeof coin.buyRatio5m === 'number' &&
    coin.buyRatio5m < profile.raisedMinBuyRatio5mPct
  ) {
    return {
      allowed: false,
      blockedReason: `Auto-Learn Buy < ${profile.raisedMinBuyRatio5mPct}%`,
      scoreDelta: -20,
      tags: [],
    };
  }

  if (
    profile.avoidEarlyAgeHours !== null &&
    ageH !== null &&
    ageH < profile.avoidEarlyAgeHours
  ) {
    return {
      allowed: false,
      blockedReason: `Auto-Learn Age < ${profile.avoidEarlyAgeHours}h guard`,
      scoreDelta: -20,
      tags: [],
    };
  }

  if (
    (profile.minSafetyBoost > 0 || chBoost.safetyBoost > 0) &&
    coin.rugSafetyScore < reqSafety
  ) {
    return {
      allowed: false,
      blockedReason: `Auto-Learn Safety ${coin.rugSafetyScore} < ${reqSafety}`,
      scoreDelta: -20,
      tags: [],
    };
  }

  if ((profile.minTrustBoost > 0 || chBoost.trustBoost > 0) && trust < reqTrust) {
    return {
      allowed: false,
      blockedReason: `Auto-Learn Trust ${trust} < ${reqTrust}`,
      scoreDelta: -20,
      tags: [],
    };
  }

  if ((profile.minEvBoost > 0 || chBoost.evBoost > 0) && evPct < reqEv) {
    return {
      allowed: false,
      blockedReason: `Auto-Learn EV +${evPct.toFixed(1)}% < +${reqEv}%`,
      scoreDelta: -20,
      tags: [],
    };
  }

  const pfVal = coin.expectancy?.profitFactor;
  if (
    profile.raisedMinProfitFactor !== null &&
    typeof pfVal === 'number' &&
    pfVal > 0 &&
    pfVal < profile.raisedMinProfitFactor
  ) {
    return {
      allowed: false,
      blockedReason: `PF ${pfVal.toFixed(2)}x < ${profile.raisedMinProfitFactor.toFixed(1)}x`,
      scoreDelta: -22,
      tags: [],
    };
  }

  if (
    profile.cappedMaxTop10Pct !== null &&
    typeof coin.top10HoldersPct === 'number' &&
    coin.top10HoldersPct > profile.cappedMaxTop10Pct
  ) {
    return {
      allowed: false,
      blockedReason: `Top-10 ${coin.top10HoldersPct.toFixed(0)}% > ${profile.cappedMaxTop10Pct}%`,
      scoreDelta: -22,
      tags: [],
    };
  }

  // 3) Compute ranking bonus/penalty from winning & weak buckets
  let scoreDelta = 0;
  let strongMatchCount = 0;
  let weakMatchCount = 0;

  const coinBuckets: Array<[BucketPerformance['dimension'], string | null]> = [
    ['chain', chainKey],
    ['liquidity', getLiquidityBucket(coin.liquidityUsd)],
    ['age', getAgeBucket(ageH)],
    ['momentum5m', getMomentum5mBucket(coin.priceChange5m)],
    ['buyRatio5m', getBuyRatioBucket(coin.buyRatio5m)],
  ];

  for (const [dim, bkt] of coinBuckets) {
    if (!bkt) continue;
    if (profile.strongBuckets.some((s) => s.dimension === dim && s.bucket === bkt)) {
      scoreDelta += 6;
      strongMatchCount += 1;
    }
    if (profile.weakBuckets.some((w) => w.dimension === dim && w.bucket === bkt)) {
      scoreDelta -= 5;
      weakMatchCount += 1;
    }
  }

  const tags: AdaptiveCoinEvaluation['tags'] = [];
  if (strongMatchCount >= 2 || (strongMatchCount >= 1 && weakMatchCount === 0)) {
    tags.push({
      label: `High-WR Match (${strongMatchCount})`,
      tone: 'positive',
    });
  } else if (weakMatchCount > 0) {
    tags.push({
      label: 'Cautious Bucket',
      tone: 'warn',
    });
  }

  return {
    allowed: true,
    blockedReason: null,
    scoreDelta: scoreDelta + brainEval.scoreDelta,
    tags,
  };
}

export function formatRemainingCooldown(expiresAt: number): string {
  const diffMs = Math.max(0, expiresAt - Date.now());
  const h = Math.floor(diffMs / 3_600_000);
  const m = Math.floor((diffMs % 3_600_000) / 60_000);
  if (h > 0) return `${h}h ${m}m`;
  return `${Math.max(1, m)}m`;
}
