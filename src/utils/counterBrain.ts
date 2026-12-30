/**
 * Adversarial Second Brain (Counter-Brain / Devil's Advocate) & Dual-Brain Consensus Engine.
 * Pure TypeScript, zero external dependencies — runs identically on Node.js 24/7 server and browser.
 *
 * Design principles:
 * - Shares the EXACT same observation dataset as Brain 1 (`systemBrain.ts`).
 * - Applies a strictly skeptical, tail-risk-first, anti-bias viewpoint to challenge Brain 1's theses.
 * - Strictly additive-only: NEVER loosens core baseline rules or Brain 1's 48h SL ban.
 * - Identifies coins/pairs/copycat families that must be forgotten long-term (`forgottenVault`).
 * - Never exposed directly in UI copy/labels.
 */

export type CounterChallengeKind =
  | 'small_sample_challenge'
  | 'tail_risk_challenge'
  | 'boost_trap_challenge'
  | 'loss_cluster_challenge'
  | 'strategy_critique'
  | 'forget_coin_challenge'
  | 'constitutional_reminder';

export type CounterPatternRole = 'counter_veto' | 'counter_caution' | 'neutral';

export type ConstitutionMode = 'std' | 'ultra_strict';

/**
 * Immutable foundational rules planted from the beginning of the platform.
 * Neither Brain 1 nor Brain 2 may ever violate, bypass, or lower these floors.
 */
export const FOUNDATIONAL_CONSTITUTION = Object.freeze({
  std: Object.freeze({
    minSafetyScore: 72,
    minTrustScore: 70,
    minExpectedPct: 10,
    minProfitFactor: 1.5,
    minLiquidityUsd: 8_000,
    maxReentriesPerCoin: 2,
    requireLowRisk: true,
    requireMintRenounced: true,
    requireFreezeDisabled: true,
    forbidDevDump: true,
  }),
  ultra_strict: Object.freeze({
    minSafetyScore: 80,
    minTrustScore: 76,
    minExpectedPct: 12,
    minProfitFactor: 1.8,
    minLiquidityUsd: 15_000,
    maxReentriesPerCoin: 2,
    requireLowRisk: true,
    requireMintRenounced: true,
    requireFreezeDisabled: true,
    forbidDevDump: true,
  }),
});

export interface ChartContinuationAssessment {
  allowTp2Hunt: boolean;
  allowReentryAfterTwoTrades: boolean;
  tp2Score: number; // 0..100
  recommendation: 'close_tp1' | 'hunt_tp2_protected' | 'block_exhausted';
  reasons: string[];
}

/**
 * Multi-chain chart & on-chain continuation analyzer.
 * Core philosophy: small consistent TP1 profit with near-zero losses.
 * Only allows hunting TP2 (with trailing profit lock) or re-entering after 2 prior trades
 * when live chart momentum and on-chain buy flow strongly confirm continuation.
 */
export function assessChartContinuation(input: {
  priceChange5m?: number | null;
  priceChange1h?: number | null;
  buyRatio5m?: number | null;
  liquidityUsd?: number | null;
  volume1h?: number | null;
  top10HoldersPct?: number | null;
  safetyScore?: number | null;
  trustScore?: number | null;
  devDumpDetected?: boolean | null;
  priorTradeCount?: number | null;
}): ChartContinuationAssessment {
  const reasons: string[] = [];
  if (input.devDumpDetected === true) {
    return {
      allowTp2Hunt: false,
      allowReentryAfterTwoTrades: false,
      tp2Score: 0,
      recommendation: 'block_exhausted',
      reasons: ['dev_dump_detected'],
    };
  }

  const m5 = typeof input.priceChange5m === 'number' && Number.isFinite(input.priceChange5m) ? input.priceChange5m : null;
  const h1 = typeof input.priceChange1h === 'number' && Number.isFinite(input.priceChange1h) ? input.priceChange1h : null;
  const br5 = typeof input.buyRatio5m === 'number' && Number.isFinite(input.buyRatio5m) ? input.buyRatio5m : null;
  const liq = typeof input.liquidityUsd === 'number' && Number.isFinite(input.liquidityUsd) ? input.liquidityUsd : null;
  const vol1h = typeof input.volume1h === 'number' && Number.isFinite(input.volume1h) ? input.volume1h : null;
  const t10 = typeof input.top10HoldersPct === 'number' && Number.isFinite(input.top10HoldersPct) ? input.top10HoldersPct : null;
  const sf = typeof input.safetyScore === 'number' && Number.isFinite(input.safetyScore) ? input.safetyScore : null;
  const tr = typeof input.trustScore === 'number' && Number.isFinite(input.trustScore) ? input.trustScore : null;
  const priorTrades = typeof input.priorTradeCount === 'number' && Number.isFinite(input.priorTradeCount) ? input.priorTradeCount : 0;

  let score = 40;
  if (br5 !== null) {
    if (br5 >= 65) { score += 18; reasons.push('strong_buy_flow'); }
    else if (br5 >= 62) { score += 12; reasons.push('healthy_buy_flow'); }
    else if (br5 < 55) { score -= 22; reasons.push('weak_buy_flow'); }
  }
  if (m5 !== null) {
    if (m5 >= 2 && m5 <= 14) { score += 16; reasons.push('steady_5m_climb'); }
    else if (m5 >= 1.5 && m5 <= 18) { score += 10; reasons.push('active_5m_climb'); }
    else if (m5 > 22) { score -= 18; reasons.push('overextended_5m'); }
    else if (m5 < 0.5) { score -= 20; reasons.push('fading_5m_momentum'); }
  }
  if (h1 !== null) {
    if (h1 >= 5 && h1 <= 65) { score += 10; reasons.push('healthy_1h_trend'); }
    else if (h1 < 0) { score -= 16; reasons.push('negative_1h_trend'); }
    else if (h1 > 110) { score -= 12; reasons.push('overheated_1h'); }
  }
  if (liq !== null) {
    if (liq >= 25_000) score += 10;
    else if (liq >= 15_000) score += 5;
    else score -= 18;
  }
  if (liq !== null && liq > 0 && vol1h !== null && vol1h > 0) {
    const turnover = vol1h / liq;
    if (turnover >= 0.8 && turnover <= 6) { score += 8; reasons.push('healthy_turnover'); }
    else if (turnover < 0.2) { score -= 10; reasons.push('thin_turnover'); }
  }
  if (t10 !== null) {
    if (t10 <= 22) score += 8;
    else if (t10 > 32) { score -= 16; reasons.push('whale_concentration'); }
  }
  if (sf !== null) {
    if (sf >= 82) score += 8;
    else if (sf < 72) score -= 20;
  }
  if (tr !== null) {
    if (tr >= 78) score += 6;
    else if (tr < 70) score -= 15;
  }

  const tp2Score = Math.max(0, Math.min(100, Math.round(score)));

  // Require real live momentum confirmation to keep a TP1 winner open for TP2
  const allowTp2Hunt =
    tp2Score >= 70 &&
    br5 !== null &&
    br5 >= 62 &&
    m5 !== null &&
    m5 >= 1.5 &&
    m5 <= 18 &&
    (h1 === null || (h1 >= 0 && h1 <= 85)) &&
    (liq === null || liq >= 15_000) &&
    (t10 === null || t10 <= 28) &&
    (sf === null || sf >= 78) &&
    (tr === null || tr >= 74);

  // Even stricter bar to allow recommending/re-entering a coin already traded >= 2 times
  const allowReentryAfterTwoTrades =
    allowTp2Hunt &&
    tp2Score >= 76 &&
    br5 !== null &&
    br5 >= 65 &&
    m5 !== null &&
    m5 >= 2 &&
    m5 <= 14;

  const recommendation: ChartContinuationAssessment['recommendation'] =
    priorTrades >= 2 && !allowReentryAfterTwoTrades
      ? 'block_exhausted'
      : allowTp2Hunt
      ? 'hunt_tp2_protected'
      : 'close_tp1';

  return {
    allowTp2Hunt,
    allowReentryAfterTwoTrades,
    tp2Score,
    recommendation,
    reasons,
  };
}

export interface JudgeVerdict {
  compliant: boolean;
  violatedRules: string[];
  action: 'allow' | 'judge_veto';
  reminder: string | null;
}

export interface ConstitutionalCandidateCheckInput {
  mode?: ConstitutionMode;
  mint?: string | null;
  pairAddress?: string | null;
  symbol?: string | null;
  chainId?: string | null;
  riskLevel?: string | null;
  mintAuthorityRenounced?: boolean | null;
  freezeAuthorityDisabled?: boolean | null;
  devDumpDetected?: boolean | null;
  safetyScore?: number | null;
  trustScore?: number | null;
  expectedPct?: number | null;
  profitFactor?: number | null;
  liquidityUsd?: number | null;
  isSlBannedOrForgotten?: boolean;
  priorTradeCount?: number | null;
  chartSupportsContinuation?: boolean | null;
}

export interface DualBrainObservation {
  key: string;
  mint: string;
  pairAddress?: string;
  symbol?: string;
  chainId: string;
  mode: string;
  outcome: 'win' | 'loss';
  roiPct: number;
  peakRoiPct: number;
  drawdownPct: number;
  liquidityUsd?: number;
  marketCap?: number;
  features: string[];
  recordedAt: number;
  source?: 'client' | 'server_247';
}

export interface DualBrainSlCooldownRef {
  mint: string;
  pairAddress?: string;
  chainId: string;
  symbol: string;
  slAt: number;
  expiresAt: number;
  roiPct: number;
  hits: number;
}

export interface Brain1TheorySummary {
  signature: string;
  order: 1 | 2;
  total: number;
  wins: number;
  losses: number;
  smoothedWr: number;
  avgRoiPct: number;
  avgDrawdownPct: number;
  confidence: number;
  role: 'companion_boost' | 'companion_caution' | 'companion_veto' | 'neutral';
}

export interface ForgottenCoinEntry {
  key: string; // normalized mint or pair/symbol key
  kind: 'mint' | 'pair' | 'symbol_family';
  chainId: string;
  symbol: string;
  mint?: string;
  pairAddress?: string;
  reasonCode: 'repeat_sl' | 'catastrophic_dd' | 'liquidity_collapse' | 'copycat_rug_family';
  lossCount: number;
  worstDrawdownPct: number;
  worstRoiPct: number;
  forgottenAt: number;
  expiresAt: number;
}

export interface CounterPatternFinding {
  signature: string;
  order: 1 | 2 | 3;
  total: number;
  wins: number;
  losses: number;
  wilsonUpperWr: number;
  wilsonLowerWr: number;
  lossRate: number;
  expectancyPct: number;
  avgDrawdownPct: number;
  worstDrawdownPct: number;
  lossVelocityScore: number;
  role: CounterPatternRole;
  challengeKind: CounterChallengeKind;
}

export interface StrategyCritiqueAdjustments {
  extraSafetyBoost: number;
  extraTrustBoost: number;
  extraEvBoost: number;
  minProfitFactorFloor: number | null;
  maxTop10Cap: number | null;
  maxMove5mCap: number | null;
  minLiquidityUsd: number | null;
  avoidEarlyAgeHours: number | null;
  strictTightenLevel: 0 | 1 | 2 | 3;
}

export interface DebateExchange {
  id: string;
  kind: CounterChallengeKind;
  target: string;
  brain1Position: string;
  brain2Question: string;
  resolution:
    | 'accepted_veto'
    | 'accepted_caution'
    | 'boost_dampened'
    | 'boost_cancelled'
    | 'forget_locked'
    | 'retained_with_guard'
    | 'judge_violation_blocked'
    | 'one_strike_locked';
  severity: number; // 1..3
}

export interface OneStrikeMistakeLock {
  signature: string; // composite 3-feature failure fingerprint (never lone ch:*)
  symbol: string;
  chainId: string;
  mint: string;
  roiPct: number;
  drawdownPct: number;
  lockedAt: number;
  expiresAt: number;
}

export interface ValidationVerdictEntry {
  id: string;
  kind: 'strategy_deviation' | 'sl_banned_candidate' | 'forgotten_candidate' | 'core_rule_violation' | 'one_strike_repeat';
  severity: 'warn' | 'critical';
  symbol: string;
  mint?: string;
  chainId: string;
  title: string;
  detail: string;
  timestamp: number;
}

export interface ValidationAuditReport {
  timestamp: number;
  mode: ConstitutionMode;
  checkedCandidates: number;
  flaggedCount: number;
  constitutionIntact: boolean;
  verdicts: ValidationVerdictEntry[];
}

export interface DebateRoundRecord {
  round: number;
  timestamp: number;
  observationCount: number;
  brain1BoostCount: number;
  brain1VetoCount: number;
  brain2ChallengeCount: number;
  brain2CounterVetoCount: number;
  forgottenAddedCount: number;
  oneStrikeAddedCount: number;
  oneStrikeTotalCount: number;
  judgeRemindersCount: number;
  judgeViolationsBlockedCount: number;
  constitutionIntact: boolean;
  consensusPosture: 'balanced' | 'skeptical' | 'defensive' | 'lockdown';
  topExchanges: DebateExchange[];
}

export interface DualBrainConsensus {
  version: 1;
  generation: number;
  updatedAt: number;
  observationCount: number;
  brain1ThesisCount: number;
  challengedBoostWeights: Record<string, number>; // multiplier 0..1 applied to Brain 1 boosts
  counterVetoes: Record<string, CounterPatternFinding>;
  counterCautions: Record<string, CounterPatternFinding>;
  strategyAdjustments: StrategyCritiqueAdjustments;
  forgottenMints: Record<string, ForgottenCoinEntry>;
  forgottenPairs: Record<string, ForgottenCoinEntry>;
  forgottenSymbols: Record<string, ForgottenCoinEntry>;
  oneStrikeLocks: Record<string, OneStrikeMistakeLock>;
  lastRound: DebateRoundRecord;
}

/** Opaque, formula-free snapshot safe to transmit between server and client. */
export interface CompiledBrainSyncSnapshot {
  v: 1;
  gen: number;
  ts: number;
  obsCount: number;
  bans: Array<{
    m: string;
    p?: string;
    c: string;
    s: string;
    at: number;
    exp: number;
    r: number;
    h: number;
  }>;
  forgetMints: Array<{ k: string; c: string; s: string; exp: number; lc: number; wd: number }>;
  forgetPairs: Array<{ k: string; c: string; s: string; exp: number }>;
  forgetSymbols: Array<{ k: string; c: string; s: string; exp: number }>;
  oneStrikeSigs: Array<{ sig: string; exp: number; s: string; c: string; dd: number }>;
  dampenedBoosts: Record<string, number>;
  vetoSigs: string[];
  cautionSigs: Array<{ sig: string; w: number }>;
  adj: StrategyCritiqueAdjustments;
}

const FORGET_SINGLE_CATASTROPHIC_MS = 30 * 24 * 3_600_000; // 30 days
const FORGET_REPEAT_OFFENDER_MS = 90 * 24 * 3_600_000; // 90 days
const FORGET_COPYCAT_FAMILY_MS = 14 * 24 * 3_600_000; // 14 days
const ONE_STRIKE_LOCK_MS = 3 * 24 * 3_600_000; // 3 days cooldown for specific high-risk mistake combos
const REPEAT_SL_WINDOW_MS = 14 * 24 * 3_600_000; // 2+ SL within 14d => forget
const MAX_COUNTER_PATTERNS = 24;
const MAX_FORGOTTEN_ENTRIES = 600;
const MAX_ONE_STRIKE_LOCKS = 24;

const MAJOR_TICKERS = new Set([
  'btc', 'eth', 'sol', 'bnb', 'usdc', 'usdt', 'dai', 'wbtc', 'weth', 'wsol',
  'avax', 'sui', 'arb', 'op', 'matic', 'pol', 'link', 'uni', 'aave', 'jup',
]);

function normKey(v?: string | null): string {
  return (v || '').trim().toLowerCase();
}

function normSymbol(symbol?: string | null): string {
  return (symbol || '').trim().toLowerCase().replace(/^\$/, '');
}

/** Wilson score interval (z = 1.645 ~ 90% confidence band) for adversarial skepticism. */
function wilsonBounds(wins: number, total: number, z = 1.645): { lower: number; upper: number } {
  if (total <= 0) return { lower: 0, upper: 1 };
  const p = wins / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / denom;
  return {
    lower: Math.max(0, center - margin),
    upper: Math.min(1, center + margin),
  };
}

function isProtectedSingleChain(signature: string, order: 1 | 2 | 3): boolean {
  return order === 1 && signature.startsWith('ch:');
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Check whether a Brain 1 boost thesis contains features that drift below foundational developer rules.
 * If so, Judge Brain 2 reminds Brain 1 and cancels the boost so weak patterns are never favored.
 */
function findConstitutionalDriftInSignature(signature: string): string | null {
  const parts = signature.split('+');
  if (parts.includes('sf:base')) return 'safety_below_core_tier';
  if (parts.includes('tr:base')) return 'trust_below_core_tier';
  if (parts.includes('ev:base')) return 'ev_below_core_tier';
  if (parts.includes('lp:low')) return 'lp_lock_weak';
  return null;
}

/**
 * Ensure neither Brain 1 nor Brain 2 can ever emit negative boosts or weaken baseline thresholds.
 * Always strictly additive / non-relaxing relative to FOUNDATIONAL_CONSTITUTION.
 */
export function enforceConstitutionOnAdjustments(
  adj: StrategyCritiqueAdjustments,
  mode: ConstitutionMode = 'std'
): StrategyCritiqueAdjustments {
  const rules = FOUNDATIONAL_CONSTITUTION[mode];
  const clampMinPos = (v: number): number => (Number.isFinite(v) ? Math.max(0, v) : 0);
  const clampMinFloor = (v: number | null, floor: number): number | null => {
    if (v === null || !Number.isFinite(v)) return null;
    return Math.max(floor, v);
  };
  return {
    extraSafetyBoost: clampMinPos(adj.extraSafetyBoost),
    extraTrustBoost: clampMinPos(adj.extraTrustBoost),
    extraEvBoost: clampMinPos(adj.extraEvBoost),
    minProfitFactorFloor: clampMinFloor(adj.minProfitFactorFloor, rules.minProfitFactor),
    maxTop10Cap: adj.maxTop10Cap !== null && Number.isFinite(adj.maxTop10Cap)
      ? Math.max(5, Math.min(100, adj.maxTop10Cap))
      : null,
    maxMove5mCap: adj.maxMove5mCap !== null && Number.isFinite(adj.maxMove5mCap)
      ? Math.max(1, Math.min(100, adj.maxMove5mCap))
      : null,
    minLiquidityUsd: clampMinFloor(adj.minLiquidityUsd, rules.minLiquidityUsd),
    avoidEarlyAgeHours: adj.avoidEarlyAgeHours !== null && Number.isFinite(adj.avoidEarlyAgeHours)
      ? Math.max(0, adj.avoidEarlyAgeHours)
      : null,
    strictTightenLevel: Math.max(0, Math.min(3, Math.round(adj.strictTightenLevel))) as 0 | 1 | 2 | 3,
  };
}

/**
 * Judge gate: verifies a candidate complies with the immutable foundational rules.
 * Neither Brain 1 nor Brain 2 can ever override, boost, or pass a token that violates these rules.
 * Only validates fields that are explicitly provided (safe across partial scanner tabs).
 */
export function judgeCandidateAgainstConstitution(
  input: ConstitutionalCandidateCheckInput
): JudgeVerdict {
  const mode: ConstitutionMode = input.mode === 'ultra_strict' ? 'ultra_strict' : 'std';
  const rules = FOUNDATIONAL_CONSTITUTION[mode];
  const violatedRules: string[] = [];

  if (input.isSlBannedOrForgotten === true) {
    violatedRules.push('sl_or_forgotten_ban');
  }
  if (rules.requireMintRenounced && input.mintAuthorityRenounced === false) {
    violatedRules.push('mint_authority_active');
  }
  if (rules.requireFreezeDisabled && input.freezeAuthorityDisabled === false) {
    violatedRules.push('freeze_authority_active');
  }
  if (rules.forbidDevDump && input.devDumpDetected === true) {
    violatedRules.push('dev_dump_detected');
  }
  if (
    rules.requireLowRisk &&
    typeof input.riskLevel === 'string' &&
    input.riskLevel.trim().length > 0 &&
    input.riskLevel.trim().toLowerCase() !== 'low'
  ) {
    violatedRules.push(`risk_level_${input.riskLevel.trim().toLowerCase()}`);
  }
  if (
    typeof input.safetyScore === 'number' &&
    Number.isFinite(input.safetyScore) &&
    input.safetyScore > 0 &&
    input.safetyScore < rules.minSafetyScore
  ) {
    violatedRules.push(`safety_below_${rules.minSafetyScore}`);
  }
  if (
    typeof input.trustScore === 'number' &&
    Number.isFinite(input.trustScore) &&
    input.trustScore > 0 &&
    input.trustScore < rules.minTrustScore
  ) {
    violatedRules.push(`trust_below_${rules.minTrustScore}`);
  }
  if (
    typeof input.expectedPct === 'number' &&
    Number.isFinite(input.expectedPct) &&
    input.expectedPct < rules.minExpectedPct
  ) {
    violatedRules.push(`ev_below_${rules.minExpectedPct}`);
  }
  if (
    typeof input.profitFactor === 'number' &&
    Number.isFinite(input.profitFactor) &&
    input.profitFactor > 0 &&
    input.profitFactor < rules.minProfitFactor
  ) {
    violatedRules.push(`pf_below_${rules.minProfitFactor}`);
  }
  if (
    typeof input.liquidityUsd === 'number' &&
    Number.isFinite(input.liquidityUsd) &&
    input.liquidityUsd > 0 &&
    input.liquidityUsd < rules.minLiquidityUsd
  ) {
    violatedRules.push(`liq_below_${rules.minLiquidityUsd}`);
  }
  if (
    typeof input.priorTradeCount === 'number' &&
    Number.isFinite(input.priorTradeCount) &&
    input.priorTradeCount >= rules.maxReentriesPerCoin &&
    input.chartSupportsContinuation !== true
  ) {
    violatedRules.push('momentum_exhausted_2_trades');
  }

  if (violatedRules.length > 0) {
    return {
      compliant: false,
      violatedRules,
      action: 'judge_veto',
      reminder: `Constitutional violation (${violatedRules.join(', ')}) — blocked regardless of Brain 1/2 score`,
    };
  }

  return {
    compliant: true,
    violatedRules: [],
    action: 'allow',
    reminder: null,
  };
}

export function createEmptyConsensus(): DualBrainConsensus {
  return {
    version: 1,
    generation: 0,
    updatedAt: Date.now(),
    observationCount: 0,
    brain1ThesisCount: 0,
    challengedBoostWeights: {},
    counterVetoes: {},
    counterCautions: {},
    strategyAdjustments: {
      extraSafetyBoost: 0,
      extraTrustBoost: 0,
      extraEvBoost: 0,
      minProfitFactorFloor: null,
      maxTop10Cap: null,
      maxMove5mCap: null,
      minLiquidityUsd: null,
      avoidEarlyAgeHours: null,
      strictTightenLevel: 0,
    },
    forgottenMints: {},
    forgottenPairs: {},
    forgottenSymbols: {},
    oneStrikeLocks: {},
    lastRound: {
      round: 0,
      timestamp: Date.now(),
      observationCount: 0,
      brain1BoostCount: 0,
      brain1VetoCount: 0,
      brain2ChallengeCount: 0,
      brain2CounterVetoCount: 0,
      forgottenAddedCount: 0,
      oneStrikeAddedCount: 0,
      oneStrikeTotalCount: 0,
      judgeRemindersCount: 0,
      judgeViolationsBlockedCount: 0,
      constitutionIntact: true,
      consensusPosture: 'balanced',
      topExchanges: [],
    },
  };
}

const ONE_STRIKE_PRIORITY_PREFIXES = ['liq:', 'age:', 'm5:', 'br5:', 't10:', 'lp:', 'sf:', 'tr:', 'mc:', 'ev:'];

/**
 * Extract a specific 3-feature composite failure signature from a losing entry.
 * Excludes lone chain tokens so Otak 1 never blacks out an entire blockchain from 1 mistake.
 */
export function buildOneStrikeSignature(features: string[]): string | null {
  const unique = Array.from(new Set(features)).filter((f) => !f.startsWith('ch:'));
  unique.sort((a, b) => {
    const ia = ONE_STRIKE_PRIORITY_PREFIXES.findIndex((p) => a.startsWith(p));
    const ib = ONE_STRIKE_PRIORITY_PREFIXES.findIndex((p) => b.startsWith(p));
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
  });
  const chosen = unique.slice(0, 3).sort();
  if (chosen.length < 3) return null;
  // Require at least one concrete high-risk marker (never lock healthy high-safety setups on modest momentum)
  const hasHighRiskMarker = chosen.some(
    (f) =>
      f === 'liq:lt20k' ||
      f === 'age:lt1h' ||
      f === 'm5:gt15' ||
      f === 't10:wide' ||
      f === 'lp:low' ||
      f === 'sf:base' ||
      f === 'tr:base'
  );
  if (!hasHighRiskMarker) return null;
  if (chosen.includes('sf:high') && !chosen.includes('liq:lt20k') && !chosen.includes('t10:wide') && !chosen.includes('lp:low')) {
    return null;
  }
  return chosen.join('+');
}

/** Update Brain 1's mistake memory: locks repeated or severe tail-loss risky composite fingerprints for 3 days. */
export function auditOneStrikeLocks(
  observations: DualBrainObservation[],
  existing: Record<string, OneStrikeMistakeLock> | undefined,
  now = Date.now()
): { locks: Record<string, OneStrikeMistakeLock>; added: OneStrikeMistakeLock[] } {
  const locks: Record<string, OneStrikeMistakeLock> = {};
  const added: OneStrikeMistakeLock[] = [];

  for (const [k, e] of Object.entries(existing ?? {})) {
    if (e && e.expiresAt > now) locks[k] = e;
  }

  const lossCounts = new Map<string, number>();
  for (const obs of observations) {
    if (obs.outcome !== 'loss') continue;
    const sig = buildOneStrikeSignature(obs.features);
    if (!sig) continue;
    lossCounts.set(sig, (lossCounts.get(sig) ?? 0) + 1);
  }

  for (const obs of observations) {
    if (obs.outcome !== 'loss') continue;
    const sig = buildOneStrikeSignature(obs.features);
    if (!sig) continue;
    const count = lossCounts.get(sig) ?? 0;
    if (count < 2 && obs.drawdownPct > -22) continue;
    const exp = obs.recordedAt + ONE_STRIKE_LOCK_MS;
    if (exp <= now) continue;
    const prev = locks[sig];
    if (!prev || exp > prev.expiresAt) {
      const entry: OneStrikeMistakeLock = {
        signature: sig,
        symbol: obs.symbol || prev?.symbol || 'TOKEN',
        chainId: obs.chainId,
        mint: obs.mint,
        roiPct: Math.min(obs.roiPct, prev?.roiPct ?? obs.roiPct),
        drawdownPct: Math.min(obs.drawdownPct, prev?.drawdownPct ?? obs.drawdownPct),
        lockedAt: Math.max(obs.recordedAt, prev?.lockedAt ?? 0),
        expiresAt: Math.max(exp, prev?.expiresAt ?? 0),
      };
      if (!prev) added.push(entry);
      locks[sig] = entry;
    }
  }

  const entries = Object.entries(locks);
  if (entries.length > MAX_ONE_STRIKE_LOCKS) {
    entries.sort((a, b) => b[1].lockedAt - a[1].lockedAt);
    const trimmed: Record<string, OneStrikeMistakeLock> = {};
    for (const [k, v] of entries.slice(0, MAX_ONE_STRIKE_LOCKS)) trimmed[k] = v;
    return { locks: trimmed, added };
  }
  return { locks, added };
}

/**
 * Brain 2 audits the shared observations + Brain 1 cooldowns to propose coins/pairs/copycat families
 * that should be completely forgotten long-term (not just 48h).
 */
export function auditForgottenCoins(
  observations: DualBrainObservation[],
  slCooldowns: Record<string, DualBrainSlCooldownRef>,
  existing: {
    forgottenMints: Record<string, ForgottenCoinEntry>;
    forgottenPairs: Record<string, ForgottenCoinEntry>;
    forgottenSymbols: Record<string, ForgottenCoinEntry>;
  },
  now = Date.now()
): {
  forgottenMints: Record<string, ForgottenCoinEntry>;
  forgottenPairs: Record<string, ForgottenCoinEntry>;
  forgottenSymbols: Record<string, ForgottenCoinEntry>;
  added: ForgottenCoinEntry[];
} {
  const forgottenMints: Record<string, ForgottenCoinEntry> = {};
  const forgottenPairs: Record<string, ForgottenCoinEntry> = {};
  const forgottenSymbols: Record<string, ForgottenCoinEntry> = {};
  const added: ForgottenCoinEntry[] = [];

  // Preserve non-expired existing entries
  for (const [k, e] of Object.entries(existing.forgottenMints)) {
    if (e && e.expiresAt > now) forgottenMints[k] = e;
  }
  for (const [k, e] of Object.entries(existing.forgottenPairs)) {
    if (e && e.expiresAt > now) forgottenPairs[k] = e;
  }
  for (const [k, e] of Object.entries(existing.forgottenSymbols)) {
    if (e && e.expiresAt > now) forgottenSymbols[k] = e;
  }

  // Group losses by mint
  const mintLosses = new Map<
    string,
    {
      chainId: string;
      symbol: string;
      mint: string;
      pairAddresses: Set<string>;
      lossTimes: number[];
      worstDd: number;
      worstRoi: number;
      latestLiq: number | null;
    }
  >();

  // Group distinct losing mints by chain:symbol to catch copycat rug families
  const symbolFamilyLosses = new Map<
    string,
    { chainId: string; symbol: string; mints: Set<string>; worstDd: number; worstRoi: number; lastAt: number }
  >();

  for (const obs of observations) {
    if (obs.outcome !== 'loss') continue;
    const mk = normKey(obs.mint);
    if (!mk) continue;
    const ch = normKey(obs.chainId || 'solana');
    const sym = (obs.symbol || '').trim();
    const rec = mintLosses.get(mk) ?? {
      chainId: ch,
      symbol: sym || 'TOKEN',
      mint: obs.mint,
      pairAddresses: new Set<string>(),
      lossTimes: [],
      worstDd: 0,
      worstRoi: 0,
      latestLiq: null,
    };
    if (obs.pairAddress) rec.pairAddresses.add(normKey(obs.pairAddress));
    rec.lossTimes.push(obs.recordedAt);
    rec.worstDd = Math.min(rec.worstDd, obs.drawdownPct);
    rec.worstRoi = Math.min(rec.worstRoi, obs.roiPct);
    if (isFiniteNum(obs.liquidityUsd) && obs.liquidityUsd > 0) {
      rec.latestLiq = rec.latestLiq === null ? obs.liquidityUsd : Math.min(rec.latestLiq, obs.liquidityUsd);
    }
    if (sym && rec.symbol === 'TOKEN') rec.symbol = sym;
    mintLosses.set(mk, rec);

    const nSym = normSymbol(sym);
    if (nSym && nSym.length >= 3 && !MAJOR_TICKERS.has(nSym)) {
      const mcap = isFiniteNum(obs.marketCap) ? obs.marketCap : null;
      if (mcap === null || mcap < 5_000_000) {
        const famKey = `${ch}:${nSym}`;
        const fam = symbolFamilyLosses.get(famKey) ?? {
          chainId: ch,
          symbol: sym,
          mints: new Set<string>(),
          worstDd: 0,
          worstRoi: 0,
          lastAt: 0,
        };
        fam.mints.add(mk);
        fam.worstDd = Math.min(fam.worstDd, obs.drawdownPct);
        fam.worstRoi = Math.min(fam.worstRoi, obs.roiPct);
        fam.lastAt = Math.max(fam.lastAt, obs.recordedAt);
        symbolFamilyLosses.set(famKey, fam);
      }
    }
  }

  // Incorporate Brain 1 SL cooldown repeat hit counts
  for (const [k, cd] of Object.entries(slCooldowns)) {
    const mk = normKey(cd.mint || k);
    if (!mk) continue;
    const ch = normKey(cd.chainId || 'solana');
    const rec = mintLosses.get(mk) ?? {
      chainId: ch,
      symbol: cd.symbol || 'TOKEN',
      mint: cd.mint || k,
      pairAddresses: new Set<string>(),
      lossTimes: [],
      worstDd: cd.roiPct,
      worstRoi: cd.roiPct,
      latestLiq: null,
    };
    if (cd.pairAddress) rec.pairAddresses.add(normKey(cd.pairAddress));
    if (rec.lossTimes.length < cd.hits) {
      rec.lossTimes.push(cd.slAt);
    }
    rec.worstRoi = Math.min(rec.worstRoi, cd.roiPct);
    rec.worstDd = Math.min(rec.worstDd, cd.roiPct);
    mintLosses.set(mk, rec);
  }

  const upsertMintForget = (entry: ForgottenCoinEntry) => {
    const prev = forgottenMints[entry.key];
    if (!prev || entry.expiresAt > prev.expiresAt || entry.lossCount > prev.lossCount) {
      const isNew = !prev;
      forgottenMints[entry.key] = {
        ...entry,
        expiresAt: Math.max(entry.expiresAt, prev?.expiresAt ?? 0),
        lossCount: Math.max(entry.lossCount, prev?.lossCount ?? 0),
        worstDrawdownPct: Math.min(entry.worstDrawdownPct, prev?.worstDrawdownPct ?? 0),
        worstRoiPct: Math.min(entry.worstRoiPct, prev?.worstRoiPct ?? 0),
      };
      if (isNew) added.push(forgottenMints[entry.key]);
    }
    if (entry.pairAddress) {
      const pk = normKey(entry.pairAddress);
      if (pk) {
        forgottenPairs[pk] = {
          key: pk,
          kind: 'pair',
          chainId: entry.chainId,
          symbol: entry.symbol,
          mint: entry.mint,
          pairAddress: pk,
          reasonCode: entry.reasonCode,
          lossCount: entry.lossCount,
          worstDrawdownPct: entry.worstDrawdownPct,
          worstRoiPct: entry.worstRoiPct,
          forgottenAt: entry.forgottenAt,
          expiresAt: Math.max(entry.expiresAt, forgottenPairs[pk]?.expiresAt ?? 0),
        };
      }
    }
  };

  for (const [mk, rec] of mintLosses.entries()) {
    const recentLosses = rec.lossTimes.filter((t) => now - t <= REPEAT_SL_WINDOW_MS).length;
    const primaryPair = Array.from(rec.pairAddresses)[0];
    if (recentLosses >= 2 || rec.lossTimes.length >= 2) {
      upsertMintForget({
        key: mk,
        kind: 'mint',
        chainId: rec.chainId,
        symbol: rec.symbol,
        mint: rec.mint,
        pairAddress: primaryPair,
        reasonCode: 'repeat_sl',
        lossCount: rec.lossTimes.length,
        worstDrawdownPct: Number(rec.worstDd.toFixed(2)),
        worstRoiPct: Number(rec.worstRoi.toFixed(2)),
        forgottenAt: now,
        expiresAt: now + FORGET_REPEAT_OFFENDER_MS,
      });
    } else if (rec.worstDd <= -28 || rec.worstRoi <= -25) {
      upsertMintForget({
        key: mk,
        kind: 'mint',
        chainId: rec.chainId,
        symbol: rec.symbol,
        mint: rec.mint,
        pairAddress: primaryPair,
        reasonCode: 'catastrophic_dd',
        lossCount: rec.lossTimes.length,
        worstDrawdownPct: Number(rec.worstDd.toFixed(2)),
        worstRoiPct: Number(rec.worstRoi.toFixed(2)),
        forgottenAt: now,
        expiresAt: now + FORGET_SINGLE_CATASTROPHIC_MS,
      });
    } else if (rec.latestLiq !== null && rec.latestLiq < 3_000 && rec.lossTimes.length >= 1) {
      upsertMintForget({
        key: mk,
        kind: 'mint',
        chainId: rec.chainId,
        symbol: rec.symbol,
        mint: rec.mint,
        pairAddress: primaryPair,
        reasonCode: 'liquidity_collapse',
        lossCount: rec.lossTimes.length,
        worstDrawdownPct: Number(rec.worstDd.toFixed(2)),
        worstRoiPct: Number(rec.worstRoi.toFixed(2)),
        forgottenAt: now,
        expiresAt: now + FORGET_SINGLE_CATASTROPHIC_MS,
      });
    }
    // Mirror any extra pair aliases for forgotten mints
    if (forgottenMints[mk]) {
      for (const pk of rec.pairAddresses) {
        if (!pk) continue;
        forgottenPairs[pk] = {
          ...forgottenMints[mk],
          key: pk,
          kind: 'pair',
          pairAddress: pk,
        };
      }
    }
  }

  for (const [famKey, fam] of symbolFamilyLosses.entries()) {
    if (fam.mints.size >= 2) {
      const prev = forgottenSymbols[famKey];
      const nextEntry: ForgottenCoinEntry = {
        key: famKey,
        kind: 'symbol_family',
        chainId: fam.chainId,
        symbol: fam.symbol,
        reasonCode: 'copycat_rug_family',
        lossCount: fam.mints.size,
        worstDrawdownPct: Number(fam.worstDd.toFixed(2)),
        worstRoiPct: Number(fam.worstRoi.toFixed(2)),
        forgottenAt: now,
        expiresAt: Math.max(now + FORGET_COPYCAT_FAMILY_MS, prev?.expiresAt ?? 0),
      };
      forgottenSymbols[famKey] = nextEntry;
      if (!prev) added.push(nextEntry);
    }
  }

  // Bound map sizes while keeping worst offenders & newest entries
  const trimMap = (map: Record<string, ForgottenCoinEntry>): Record<string, ForgottenCoinEntry> => {
    const entries = Object.entries(map);
    if (entries.length <= MAX_FORGOTTEN_ENTRIES) return map;
    entries.sort((a, b) => b[1].lossCount - a[1].lossCount || b[1].expiresAt - a[1].expiresAt);
    const out: Record<string, ForgottenCoinEntry> = {};
    for (const [k, v] of entries.slice(0, MAX_FORGOTTEN_ENTRIES)) out[k] = v;
    return out;
  };

  return {
    forgottenMints: trimMap(forgottenMints),
    forgottenPairs: trimMap(forgottenPairs),
    forgottenSymbols: trimMap(forgottenSymbols),
    added,
  };
}

/**
 * Run a full adversarial debate round between Brain 1 (primary theses) and Brain 2 (devil's advocate).
 * Both brains analyze the EXACT same `observations` dataset with opposite risk lenses.
 */
export function runDualBrainDebate(params: {
  observations: DualBrainObservation[];
  brain1Theories: Brain1TheorySummary[];
  slCooldowns: Record<string, DualBrainSlCooldownRef>;
  previousConsensus?: DualBrainConsensus | null;
  now?: number;
}): DualBrainConsensus {
  const now = params.now ?? Date.now();
  const observations = params.observations;
  const prev = params.previousConsensus ?? createEmptyConsensus();
  const exchanges: DebateExchange[] = [];

  // 1) Mine 1st, 2nd, and 3rd-order loss-cluster & risk patterns (Brain 2's independent scan)
  const buckets = new Map<
    string,
    {
      order: 1 | 2 | 3;
      wins: number;
      losses: number;
      roiSum: number;
      ddSum: number;
      worstDd: number;
      recentLossScore: number;
      recentTotal: number;
    }
  >();

  const bump = (sig: string, order: 1 | 2 | 3, obs: DualBrainObservation) => {
    let b = buckets.get(sig);
    if (!b) {
      b = {
        order,
        wins: 0,
        losses: 0,
        roiSum: 0,
        ddSum: 0,
        worstDd: 0,
        recentLossScore: 0,
        recentTotal: 0,
      };
      buckets.set(sig, b);
    }
    const ageHours = Math.max(0, (now - obs.recordedAt) / 3_600_000);
    const recencyWeight = Math.exp(-ageHours / 72); // 3-day decay for velocity
    if (obs.outcome === 'win') {
      b.wins += 1;
    } else {
      b.losses += 1;
      b.recentLossScore += recencyWeight;
    }
    b.recentTotal += recencyWeight;
    b.roiSum += obs.roiPct;
    b.ddSum += obs.drawdownPct;
    b.worstDd = Math.min(b.worstDd, obs.drawdownPct);
  };

  for (const obs of observations) {
    const f = Array.from(new Set(obs.features)).sort();
    // 1st-order
    for (let i = 0; i < f.length; i++) {
      bump(f[i], 1, obs);
    }
    // 2nd-order
    const lim2 = Math.min(f.length, 9);
    for (let i = 0; i < lim2; i++) {
      for (let j = i + 1; j < lim2; j++) {
        bump(`${f[i]}+${f[j]}`, 2, obs);
      }
    }
    // 3rd-order toxic triad mining (only on focused high-signal dimensions to prevent overfitting)
    const riskFeats = f.filter(
      (t) =>
        t.startsWith('liq:') ||
        t.startsWith('age:') ||
        t.startsWith('m5:') ||
        t.startsWith('br5:') ||
        t.startsWith('t10:') ||
        t.startsWith('sf:') ||
        t.startsWith('ch:')
    );
    const lim3 = Math.min(riskFeats.length, 6);
    for (let i = 0; i < lim3; i++) {
      for (let j = i + 1; j < lim3; j++) {
        for (let k = j + 1; k < lim3; k++) {
          bump(`${riskFeats[i]}+${riskFeats[j]}+${riskFeats[k]}`, 3, obs);
        }
      }
    }
  }

  // Evaluate Brain 2's independent loss-pattern findings
  const findings: CounterPatternFinding[] = [];
  for (const [signature, b] of buckets.entries()) {
    const total = b.wins + b.losses;
    if (total < 2) continue;
    const { lower, upper } = wilsonBounds(b.wins, total);
    const lossRate = b.losses / total;
    const expectancyPct = b.roiSum / total;
    const avgDrawdownPct = b.ddSum / total;
    const lossVelocityScore = b.recentTotal > 0 ? b.recentLossScore / b.recentTotal : lossRate;
    const isSingleChain = isProtectedSingleChain(signature, b.order);

    let role: CounterPatternRole = 'neutral';
    let challengeKind: CounterChallengeKind = 'loss_cluster_challenge';

    if (!isSingleChain && b.order >= 2) {
      // Require strong repeated statistical evidence before issuing a hard counter-veto
      if (b.order === 3 && b.losses >= 5 && lossRate >= 0.8 && expectancyPct < -6) {
        role = 'counter_veto';
        challengeKind = 'loss_cluster_challenge';
      } else if (b.order === 2 && b.losses >= 6 && lossRate >= 0.8 && expectancyPct < -7) {
        role = 'counter_veto';
        challengeKind = 'loss_cluster_challenge';
      } else if (b.order === 2 && b.losses >= 4 && b.worstDd <= -28 && expectancyPct < -10) {
        role = 'counter_veto';
        challengeKind = 'tail_risk_challenge';
      }
    }

    if (role === 'neutral') {
      if (
        (b.losses >= 2 && lossRate >= 0.5 && expectancyPct < -1.5) ||
        (b.losses >= 2 && avgDrawdownPct <= -10) ||
        (b.losses >= 2 && lossVelocityScore >= 0.7 && total >= 3)
      ) {
        role = 'counter_caution';
        challengeKind = avgDrawdownPct <= -10 ? 'tail_risk_challenge' : 'loss_cluster_challenge';
      }
    }

    if (role === 'neutral') continue;

    findings.push({
      signature,
      order: b.order,
      total,
      wins: b.wins,
      losses: b.losses,
      wilsonUpperWr: Number(upper.toFixed(3)),
      wilsonLowerWr: Number(lower.toFixed(3)),
      lossRate: Number(lossRate.toFixed(3)),
      expectancyPct: Number(expectancyPct.toFixed(2)),
      avgDrawdownPct: Number(avgDrawdownPct.toFixed(2)),
      worstDrawdownPct: Number(b.worstDd.toFixed(2)),
      lossVelocityScore: Number(lossVelocityScore.toFixed(3)),
      role,
      challengeKind,
    });
  }

  findings.sort((a, b) => {
    const prio = (r: CounterPatternRole) => (r === 'counter_veto' ? 2 : 1);
    return (
      prio(b.role) - prio(a.role) ||
      b.losses - a.losses ||
      a.expectancyPct - b.expectancyPct ||
      a.avgDrawdownPct - b.avgDrawdownPct
    );
  });

  const counterVetoes: Record<string, CounterPatternFinding> = {};
  const counterCautions: Record<string, CounterPatternFinding> = {};
  for (const f of findings.slice(0, MAX_COUNTER_PATTERNS)) {
    if (f.role === 'counter_veto') counterVetoes[f.signature] = f;
    else counterCautions[f.signature] = f;
  }

  // 2) Brain 2 interrogates every Brain 1 boost thesis ("side kontra, pertanyaan, & pengingat aturan utama")
  const challengedBoostWeights: Record<string, number> = {};
  let brain1BoostCount = 0;
  let brain1VetoCount = 0;
  let judgeRemindersCount = 0;
  let judgeViolationsBlockedCount = 0;

  for (const t of params.brain1Theories) {
    if (t.role === 'companion_veto') brain1VetoCount += 1;
    if (t.role !== 'companion_boost') continue;
    brain1BoostCount += 1;

    const constitutionalDrift = findConstitutionalDriftInSignature(t.signature);
    const { lower } = wilsonBounds(t.wins, t.total);
    const hasCounterVeto = Boolean(counterVetoes[t.signature]);
    const hasRecentTrap =
      t.losses >= 2 && (t.losses / Math.max(1, t.total) >= 0.45 || t.avgDrawdownPct <= -11);

    if (constitutionalDrift) {
      // Judge Brain 2 reminds Brain 1 of foundational rules planted by the developer and blocks drift!
      challengedBoostWeights[t.signature] = 0;
      judgeRemindersCount += 1;
      judgeViolationsBlockedCount += 1;
      exchanges.push({
        id: `judge:${t.signature}`,
        kind: 'constitutional_reminder',
        target: t.signature,
        brain1Position: `Boost ${(t.smoothedWr * 100).toFixed(0)}% WR (${t.wins}W/${t.losses}L)`,
        brain2Question: `Reminder: ${t.signature} violates foundational rule (${constitutionalDrift}). Brain 1 may not reward weak core metrics.`,
        resolution: 'judge_violation_blocked',
        severity: 3,
      });
    } else if (hasCounterVeto) {
      challengedBoostWeights[t.signature] = 0;
      exchanges.push({
        id: `trap:${t.signature}`,
        kind: 'boost_trap_challenge',
        target: t.signature,
        brain1Position: `Boost ${(t.smoothedWr * 100).toFixed(0)}% WR (${t.wins}W/${t.losses}L)`,
        brain2Question: `Why trust ${t.signature} when tail losses cluster at ${t.avgDrawdownPct.toFixed(1)}% DD?`,
        resolution: 'boost_cancelled',
        severity: 3,
      });
    } else if (hasRecentTrap) {
      challengedBoostWeights[t.signature] = 0.25;
      exchanges.push({
        id: `tail:${t.signature}`,
        kind: 'tail_risk_challenge',
        target: t.signature,
        brain1Position: `Boost avg ROI ${t.avgRoiPct >= 0 ? '+' : ''}${t.avgRoiPct.toFixed(1)}%`,
        brain2Question: `Are ${t.losses} SL hits and ${t.avgDrawdownPct.toFixed(1)}% avg DD masking a false-positive trap?`,
        resolution: 'boost_dampened',
        severity: 2,
      });
    } else if (t.total < 4 || lower < 0.42) {
      // Sample-illusion skepticism: dampen boost until statistical evidence grows
      const weight = t.total >= 3 && lower >= 0.36 ? 0.6 : 0.35;
      challengedBoostWeights[t.signature] = weight;
      exchanges.push({
        id: `sample:${t.signature}`,
        kind: 'small_sample_challenge',
        target: t.signature,
        brain1Position: `Early boost (${t.wins}W/${t.losses}L)`,
        brain2Question: `With n=${t.total} and 90% lower WR bound ${(lower * 100).toFixed(0)}%, could this be variance?`,
        resolution: 'boost_dampened',
        severity: 1,
      });
    } else {
      challengedBoostWeights[t.signature] = 1;
    }
  }

  // Record top newly detected loss-cluster vetoes in the debate transcript
  for (const v of Object.values(counterVetoes).slice(0, 6)) {
    exchanges.push({
      id: `veto:${v.signature}`,
      kind: v.challengeKind,
      target: v.signature,
      brain1Position: 'Monitoring pattern within baseline rules',
      brain2Question: `${v.losses}L/${v.wins}W (exp ${v.expectancyPct.toFixed(1)}%, worst DD ${v.worstDrawdownPct.toFixed(1)}%) — why keep entering this setup?`,
      resolution: 'accepted_veto',
      severity: 3,
    });
  }

  // 3) Brain 2 entry-strategy critique from rolling recent outcomes
  const recentSorted = [...observations].sort((a, b) => b.recordedAt - a.recordedAt);
  const recent20 = recentSorted.slice(0, 20);
  const rWins = recent20.filter((o) => o.outcome === 'win').length;
  const rWr = recent20.length > 0 ? (rWins / recent20.length) * 100 : 100;
  const rAvgDd =
    recent20.length > 0
      ? recent20.reduce((sum, o) => sum + o.drawdownPct, 0) / recent20.length
      : 0;
  const rAvgRoi =
    recent20.length > 0
      ? recent20.reduce((sum, o) => sum + o.roiPct, 0) / recent20.length
      : 0;

  let strictTightenLevel: 0 | 1 | 2 | 3 = 0;
  let extraSafetyBoost = 0;
  let extraTrustBoost = 0;
  let extraEvBoost = 0;

  if (recent20.length >= 10 && (rWr < 25 || rAvgDd <= -18 || rAvgRoi <= -8)) {
    strictTightenLevel = 3;
    extraSafetyBoost = 4;
    extraTrustBoost = 3;
    extraEvBoost = 2;
  } else if (recent20.length >= 8 && (rWr < 35 || rAvgDd <= -14 || rAvgRoi <= -5)) {
    strictTightenLevel = 2;
    extraSafetyBoost = 2;
    extraTrustBoost = 2;
    extraEvBoost = 1;
  } else if (recent20.length >= 6 && (rWr < 45 || rAvgDd <= -11)) {
    strictTightenLevel = 1;
    extraSafetyBoost = 1;
    extraTrustBoost = 1;
    extraEvBoost = 0;
  }

  const hasWeak = (sig: string, minLosses = 4, maxWr = 0.35): boolean => {
    const b = buckets.get(sig);
    if (!b) return false;
    const total = b.wins + b.losses;
    return b.losses >= minLosses && b.wins / Math.max(1, total) <= maxWr;
  };

  const minLiquidityUsd = hasWeak('liq:lt20k', 4, 0.35) ? 18_000 : null;
  const maxMove5mCap = hasWeak('m5:gt15', 4, 0.35) ? 22 : null;
  const avoidEarlyAgeHours = hasWeak('age:lt1h', 5, 0.32) ? 0.5 : null;
  const maxTop10Cap = hasWeak('t10:wide', 4, 0.35) ? (strictTightenLevel >= 3 ? 35 : 40) : null;
  const minProfitFactorFloor = strictTightenLevel >= 3 ? 1.65 : strictTightenLevel >= 2 ? 1.5 : null;

  if (strictTightenLevel > 0) {
    exchanges.push({
      id: `strategy:tighten:${strictTightenLevel}`,
      kind: 'strategy_critique',
      target: 'entry_thresholds',
      brain1Position: 'Maintain current adaptive thresholds',
      brain2Question: `Rolling 20 WR=${rWr.toFixed(0)}%, avgDD=${rAvgDd.toFixed(1)}%, avgROI=${rAvgRoi.toFixed(1)}% — tighten entry standards?`,
      resolution: 'retained_with_guard',
      severity: strictTightenLevel,
    });
  }

  // 4) Audit permanently forgotten coins & copycat rug families
  const forgetAudit = auditForgottenCoins(
    observations,
    params.slCooldowns,
    {
      forgottenMints: prev.forgottenMints,
      forgottenPairs: prev.forgottenPairs,
      forgottenSymbols: prev.forgottenSymbols,
    },
    now
  );

  for (const fEntry of forgetAudit.added.slice(0, 6)) {
    exchanges.push({
      id: `forget:${fEntry.key}`,
      kind: 'forget_coin_challenge',
      target: `${fEntry.symbol}:${fEntry.chainId}`,
      brain1Position: '48h SL cooldown active',
      brain2Question: `Why ever re-evaluate ${fEntry.symbol} (${fEntry.reasonCode}, ${fEntry.lossCount}x loss, worst DD ${fEntry.worstDrawdownPct.toFixed(1)}%)?`,
      resolution: 'forget_locked',
      severity: 3,
    });
  }

  const consensusPosture: DebateRoundRecord['consensusPosture'] =
    strictTightenLevel >= 3
      ? 'lockdown'
      : strictTightenLevel >= 2
      ? 'defensive'
      : strictTightenLevel >= 1 || Object.keys(counterVetoes).length > 0
      ? 'skeptical'
      : 'balanced';

  // Self-audit Brain 2 & Brain 1 combined adjustments against immutable foundational rules
  const safeStrategyAdjustments = enforceConstitutionOnAdjustments(
    {
      extraSafetyBoost,
      extraTrustBoost,
      extraEvBoost,
      minProfitFactorFloor,
      maxTop10Cap,
      maxMove5mCap,
      minLiquidityUsd,
      avoidEarlyAgeHours,
      strictTightenLevel,
    },
    'std'
  );
  const constitutionIntact =
    safeStrategyAdjustments.extraSafetyBoost >= 0 &&
    safeStrategyAdjustments.extraTrustBoost >= 0 &&
    safeStrategyAdjustments.extraEvBoost >= 0 &&
    (safeStrategyAdjustments.minProfitFactorFloor === null ||
      safeStrategyAdjustments.minProfitFactorFloor >= FOUNDATIONAL_CONSTITUTION.std.minProfitFactor) &&
    (safeStrategyAdjustments.minLiquidityUsd === null ||
      safeStrategyAdjustments.minLiquidityUsd >= FOUNDATIONAL_CONSTITUTION.std.minLiquidityUsd);

  // 5) Otak 1 one-strike mistake memory ("cukup 1 kali salah dan tidak diulang")
  const oneStrikeAudit = auditOneStrikeLocks(observations, prev.oneStrikeLocks, now);
  for (const lock of oneStrikeAudit.added.slice(0, 4)) {
    exchanges.push({
      id: `strike:${lock.signature}`,
      kind: 'loss_cluster_challenge',
      target: lock.signature,
      brain1Position: `1-Strike Mistake Logged (${lock.symbol} ${lock.roiPct.toFixed(1)}%) — locked 14d`,
      brain2Question: `Confirmed: prevent repeating ${lock.signature} (DD ${lock.drawdownPct.toFixed(1)}%) on future entries.`,
      resolution: 'one_strike_locked',
      severity: 3,
    });
  }

  // 6) Core Judge guideline debate: "coin udah 2 kali di trade itu sudah kehilangan momentum nya" + TP1-secure discipline
  const tradesByMint = new Map<string, { symbol: string; count: number; losses: number }>();
  for (const obs of observations) {
    const mk = normKey(obs.mint);
    if (!mk) continue;
    const entry = tradesByMint.get(mk) ?? { symbol: obs.symbol || mk.slice(0, 6), count: 0, losses: 0 };
    entry.count += 1;
    if (obs.outcome === 'loss') entry.losses += 1;
    tradesByMint.set(mk, entry);
  }
  const exhaustedCoins = Array.from(tradesByMint.values()).filter((c) => c.count >= FOUNDATIONAL_CONSTITUTION.std.maxReentriesPerCoin);
  if (exhaustedCoins.length > 0) {
    const worst = exhaustedCoins.sort((a, b) => b.losses - a.losses || b.count - a.count)[0];
    judgeRemindersCount += 1;
    exchanges.push({
      id: `judge:exhaust:${worst.symbol.toLowerCase()}`,
      kind: 'constitutional_reminder',
      target: `exhausted:${exhaustedCoins.length}_coins`,
      brain1Position: `Tracking ${exhaustedCoins.length} coin(s) traded ≥2x (e.g., ${worst.symbol}: ${worst.count}x, ${worst.losses}L) — locking TP1 profit first unless chart strongly confirms TP2.`,
      brain2Question: `Rule reminder: coins traded 2+ times lose momentum. Block re-recommendations unless live chart & on-chain buy flow strongly confirm continuation.`,
      resolution: 'judge_violation_blocked',
      severity: 3,
    });
  } else {
    judgeRemindersCount += 1;
    exchanges.push({
      id: 'judge:policy:tp1_and_2trade',
      kind: 'constitutional_reminder',
      target: 'core:tp1_secure_and_2trade_limit',
      brain1Position: 'Close at TP1 (+25%) by default; only trail toward TP2 (+50%) with protected profit floor when multi-chain chart strongly confirms.',
      brain2Question: 'Enforcing guideline: small consistent profits, avoid SL losses, and block coins traded ≥2x when chart momentum weakens.',
      resolution: 'retained_with_guard',
      severity: 2,
    });
  }

  const round = (prev.generation ?? 0) + 1;
  const lastRound: DebateRoundRecord = {
    round,
    timestamp: now,
    observationCount: observations.length,
    brain1BoostCount,
    brain1VetoCount,
    brain2ChallengeCount: exchanges.length,
    brain2CounterVetoCount: Object.keys(counterVetoes).length,
    forgottenAddedCount: forgetAudit.added.length,
    oneStrikeAddedCount: oneStrikeAudit.added.length,
    oneStrikeTotalCount: Object.keys(oneStrikeAudit.locks).length,
    judgeRemindersCount,
    judgeViolationsBlockedCount,
    constitutionIntact,
    consensusPosture,
    topExchanges: exchanges
      .sort((a, b) => {
        const aPin = a.id.startsWith('judge:exhaust:') || a.id.startsWith('judge:policy:') ? 1 : 0;
        const bPin = b.id.startsWith('judge:exhaust:') || b.id.startsWith('judge:policy:') ? 1 : 0;
        return bPin - aPin || b.severity - a.severity;
      })
      .slice(0, 14),
  };

  return {
    version: 1,
    generation: round,
    updatedAt: now,
    observationCount: observations.length,
    brain1ThesisCount: params.brain1Theories.length,
    challengedBoostWeights,
    counterVetoes,
    counterCautions,
    strategyAdjustments: safeStrategyAdjustments,
    forgottenMints: forgetAudit.forgottenMints,
    forgottenPairs: forgetAudit.forgottenPairs,
    forgottenSymbols: forgetAudit.forgottenSymbols,
    oneStrikeLocks: oneStrikeAudit.locks,
    lastRound,
  };
}

/** Check if a coin/pair/symbol is inside Brain 2's long-term forgotten vault. */
export function isCoinForgotten(
  consensus: DualBrainConsensus,
  input: {
    mint?: string | null;
    pairAddress?: string | null;
    symbol?: string | null;
    chainId?: string | null;
    marketCap?: number | null;
  },
  now = Date.now()
): boolean {
  const mk = normKey(input.mint);
  if (mk) {
    const e = consensus.forgottenMints[mk];
    if (e && e.expiresAt > now) return true;
  }
  const pk = normKey(input.pairAddress);
  if (pk) {
    const e = consensus.forgottenPairs[pk];
    if (e && e.expiresAt > now) return true;
  }
  const nSym = normSymbol(input.symbol);
  if (nSym && nSym.length >= 3 && !MAJOR_TICKERS.has(nSym)) {
    const mcap = isFiniteNum(input.marketCap) ? input.marketCap : null;
    if (mcap === null || mcap < 5_000_000) {
      const ch = normKey(input.chainId || 'solana');
      const e = consensus.forgottenSymbols[`${ch}:${nSym}`];
      if (e && e.expiresAt > now) return true;
    }
  }
  return false;
}

/** Build an opaque, formula-free snapshot for silent client enforcement. */
export function buildCompiledSyncSnapshot(
  consensus: DualBrainConsensus,
  slCooldowns: Record<string, DualBrainSlCooldownRef>,
  now = Date.now()
): CompiledBrainSyncSnapshot {
  const bans = Object.values(slCooldowns)
    .filter((b) => b && b.expiresAt > now)
    .sort((a, b) => b.expiresAt - a.expiresAt)
    .slice(0, 300)
    .map((b) => ({
      m: b.mint,
      p: b.pairAddress,
      c: b.chainId,
      s: b.symbol,
      at: b.slAt,
      exp: b.expiresAt,
      r: b.roiPct,
      h: b.hits,
    }));

  const forgetMints = Object.values(consensus.forgottenMints)
    .filter((e) => e && e.expiresAt > now)
    .slice(0, 300)
    .map((e) => ({ k: e.key, c: e.chainId, s: e.symbol, exp: e.expiresAt, lc: e.lossCount, wd: e.worstDrawdownPct }));

  const forgetPairs = Object.values(consensus.forgottenPairs)
    .filter((e) => e && e.expiresAt > now)
    .slice(0, 300)
    .map((e) => ({ k: e.key, c: e.chainId, s: e.symbol, exp: e.expiresAt }));

  const forgetSymbols = Object.values(consensus.forgottenSymbols)
    .filter((e) => e && e.expiresAt > now)
    .slice(0, 200)
    .map((e) => ({ k: e.key, c: e.chainId, s: e.symbol, exp: e.expiresAt }));

  const cautionSigs = Object.values(consensus.counterCautions)
    .slice(0, 80)
    .map((c) => ({
      sig: c.signature,
      w: Number(Math.max(2, Math.min(10, c.order * 3 + Math.abs(c.avgDrawdownPct) * 0.25)).toFixed(1)),
    }));

  const oneStrikeSigs = Object.values(consensus.oneStrikeLocks ?? {})
    .filter((e) => e && e.expiresAt > now)
    .slice(0, 120)
    .map((e) => ({
      sig: e.signature,
      exp: e.expiresAt,
      s: e.symbol,
      c: e.chainId,
      dd: e.drawdownPct,
    }));

  return {
    v: 1,
    gen: consensus.generation,
    ts: consensus.updatedAt,
    obsCount: consensus.observationCount,
    bans,
    forgetMints,
    forgetPairs,
    forgetSymbols,
    oneStrikeSigs,
    dampenedBoosts: consensus.challengedBoostWeights,
    vetoSigs: Object.keys(consensus.counterVetoes).slice(0, 80),
    cautionSigs,
    adj: consensus.strategyAdjustments,
  };
}

/**
 * Automated validation routine auditing strategy adjustments and candidate tokens
 * against foundational developer rules, SL bans, forgotten coins, and 1-strike mistake locks.
 */
export function runDualBrainValidationAudit(params: {
  mode: ConstitutionMode;
  adjustments: StrategyCritiqueAdjustments;
  candidates: Array<{
    mint: string;
    pairAddress?: string;
    symbol: string;
    chainId?: string;
    riskLevel?: string | null;
    mintAuthorityRenounced?: boolean | null;
    freezeAuthorityDisabled?: boolean | null;
    devDumpDetected?: boolean | null;
    safetyScore?: number | null;
    trustScore?: number | null;
    expectedPct?: number | null;
    profitFactor?: number | null;
    liquidityUsd?: number | null;
    isSlBanned?: boolean;
    isForgotten?: boolean;
    matchedOneStrikeSig?: string | null;
    priorTradeCount?: number | null;
    chartSupportsContinuation?: boolean | null;
  }>;
  now?: number;
}): ValidationAuditReport {
  const now = params.now ?? Date.now();
  const rules = FOUNDATIONAL_CONSTITUTION[params.mode];
  const verdicts: ValidationVerdictEntry[] = [];

  // 1) Strategy deviation audit
  const adj = params.adjustments;
  const deviations: string[] = [];
  if (adj.extraSafetyBoost < 0) deviations.push('negative safety adjustment');
  if (adj.extraTrustBoost < 0) deviations.push('negative trust adjustment');
  if (adj.extraEvBoost < 0) deviations.push('negative EV adjustment');
  if (adj.minProfitFactorFloor !== null && adj.minProfitFactorFloor < rules.minProfitFactor) {
    deviations.push(`PF floor ${adj.minProfitFactorFloor} < ${rules.minProfitFactor}`);
  }
  if (adj.minLiquidityUsd !== null && adj.minLiquidityUsd < rules.minLiquidityUsd) {
    deviations.push(`Liquidity floor $${adj.minLiquidityUsd} < $${rules.minLiquidityUsd}`);
  }
  const constitutionIntact = deviations.length === 0;
  if (!constitutionIntact) {
    verdicts.push({
      id: `judge:strat:${params.mode}:${deviations.join(',')}`,
      kind: 'strategy_deviation',
      severity: 'critical',
      symbol: 'SYSTEM',
      chainId: 'all',
      title: `Judge blocked strategy deviation (${params.mode})`,
      detail: `Detected attempt to relax core rules: ${deviations.join('; ')}. Floors clamped back to baseline.`,
      timestamp: now,
    });
  }

  // 2) Candidate compliance audit
  for (const c of params.candidates.slice(0, 60)) {
    const ch = (c.chainId || 'solana').toLowerCase();
    if (c.isSlBanned) {
      verdicts.push({
        id: `judge:sl:${ch}:${c.mint.toLowerCase()}`,
        kind: 'sl_banned_candidate',
        severity: 'critical',
        symbol: c.symbol,
        mint: c.mint,
        chainId: ch,
        title: `Judge isolated SL-banned ${c.symbol}`,
        detail: `${ch.toUpperCase()} candidate is under 48h SL ban and blocked from strict recommendations.`,
        timestamp: now,
      });
      continue;
    }
    if (c.isForgotten) {
      verdicts.push({
        id: `judge:forget:${ch}:${c.mint.toLowerCase()}`,
        kind: 'forgotten_candidate',
        severity: 'critical',
        symbol: c.symbol,
        mint: c.mint,
        chainId: ch,
        title: `Judge blocked forgotten ${c.symbol}`,
        detail: `${ch.toUpperCase()} coin/family is blacklisted long-term due to repeat or severe rug losses.`,
        timestamp: now,
      });
      continue;
    }
    if (c.matchedOneStrikeSig) {
      verdicts.push({
        id: `judge:strike:${ch}:${c.mint.toLowerCase()}`,
        kind: 'one_strike_repeat',
        severity: 'warn',
        symbol: c.symbol,
        mint: c.mint,
        chainId: ch,
        title: `Judge prevented repeat mistake on ${c.symbol}`,
        detail: `Matched Otak 1 1-strike failure pattern (${c.matchedOneStrikeSig}).`,
        timestamp: now,
      });
      continue;
    }
    const jv = judgeCandidateAgainstConstitution({
      mode: params.mode,
      mint: c.mint,
      pairAddress: c.pairAddress,
      symbol: c.symbol,
      chainId: ch,
      riskLevel: c.riskLevel,
      mintAuthorityRenounced: c.mintAuthorityRenounced,
      freezeAuthorityDisabled: c.freezeAuthorityDisabled,
      devDumpDetected: c.devDumpDetected,
      safetyScore: c.safetyScore,
      trustScore: c.trustScore,
      expectedPct: c.expectedPct,
      profitFactor: c.profitFactor,
      liquidityUsd: c.liquidityUsd,
      priorTradeCount: c.priorTradeCount,
      chartSupportsContinuation: c.chartSupportsContinuation,
    });
    if (!jv.compliant) {
      verdicts.push({
        id: `judge:core:${ch}:${c.mint.toLowerCase()}`,
        kind: 'core_rule_violation',
        severity: jv.violatedRules.includes('momentum_exhausted_2_trades') ? 'critical' : 'warn',
        symbol: c.symbol,
        mint: c.mint,
        chainId: ch,
        title: jv.violatedRules.includes('momentum_exhausted_2_trades')
          ? `Judge blocked ${c.symbol} (2x traded, momentum exhausted)`
          : `Judge rejected ${c.symbol} (core rule)`,
        detail: `Violated foundational rule(s): ${jv.violatedRules.join(', ')}.`,
        timestamp: now,
      });
    }
  }

  return {
    timestamp: now,
    mode: params.mode,
    checkedCandidates: Math.min(60, params.candidates.length),
    flaggedCount: verdicts.length,
    constitutionIntact,
    verdicts: verdicts.slice(0, 20),
  };
}
