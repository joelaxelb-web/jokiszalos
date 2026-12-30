import type { EarlyWhaleEntryCoin } from '../types/solana';
import type { RecordedSignal } from './signalHistory';
import {
  assessChartContinuation,
  createEmptyConsensus,
  enforceConstitutionOnAdjustments,
  isCoinForgotten,
  judgeCandidateAgainstConstitution,
  runDualBrainDebate,
  runDualBrainValidationAudit,
  type CompiledBrainSyncSnapshot,
  type ConstitutionMode,
  type DualBrainConsensus,
  type StrategyCritiqueAdjustments,
  type ValidationAuditReport,
} from './counterBrain';
import { pushAlertInboxItem } from './alertInbox';

const BRAIN_STORAGE_KEY = 'quenvora_system_brain_v1';
const REPEAT_SL_COOLDOWN_MS = 48 * 3_600_000;
const SYMBOL_RELAUNCH_COOLDOWN_MS = 12 * 3_600_000;
const MAX_OBSERVATIONS = 400;
const MAX_THEORIES = 100;
const BAYES_PRIOR_WR = 0.55;
const BAYES_PRIOR_WEIGHT = 2.0;

export type BrainOutcome = 'win' | 'loss';
export type BrainTheoryRole = 'companion_boost' | 'companion_caution' | 'companion_veto' | 'neutral';

export interface SlCooldownEntry {
  mint: string;
  pairAddress?: string;
  chainId: string;
  symbol: string;
  slAt: number;
  expiresAt: number;
  roiPct: number;
  hits: number;
}

export interface BrainObservation {
  key: string; // dedupe key: signalId:outcome
  mint: string;
  pairAddress?: string;
  symbol?: string;
  chainId: string;
  mode: string;
  outcome: BrainOutcome;
  roiPct: number;
  peakRoiPct: number;
  drawdownPct: number;
  liquidityUsd?: number;
  marketCap?: number;
  features: string[];
  recordedAt: number;
}

export interface BrainTheory {
  signature: string; // sorted feature key(s) joined by '+'
  order: 1 | 2;
  total: number;
  wins: number;
  losses: number;
  smoothedWr: number;
  avgRoiPct: number;
  avgDrawdownPct: number;
  confidence: number; // 0..1
  role: BrainTheoryRole;
  updatedAt: number;
}

export interface SystemBrainState {
  version: 1;
  totalAnalyzed: number;
  totalWins: number;
  totalLosses: number;
  slCooldowns: Record<string, SlCooldownEntry>;
  observations: BrainObservation[];
  theories: Record<string, BrainTheory>;
  consensus: DualBrainConsensus;
  serverSyncSnapshot?: CompiledBrainSyncSnapshot | null;
  updatedAt: number;
}

export interface BrainEvaluation {
  blocked: boolean;
  blockKind:
    | 'sl_cooldown'
    | 'symbol_relaunch_guard'
    | 'forgotten_coin'
    | 'constitutional_violation'
    | 'one_strike_repeat'
    | 'companion_veto'
    | 'counter_veto'
    | null;
  scoreDelta: number;
  matchedBoosts: number;
  matchedCautions: number;
}

export interface GenericBrainCandidateInput {
  mode?: ConstitutionMode;
  enforceStrictConstitution?: boolean;
  riskLevel?: string | null;
  mintAuthorityRenounced?: boolean | null;
  freezeAuthorityDisabled?: boolean | null;
  devDumpDetected?: boolean | null;
  mint?: string | null;
  pairAddress?: string | null;
  symbol?: string | null;
  chainId?: string | null;
  liquidityUsd?: number | null;
  marketCap?: number | null;
  pairAgeHours?: number | null;
  pairCreatedAt?: number | null;
  priceChange5m?: number | null;
  priceChange1h?: number | null;
  buyRatio5m?: number | null;
  volume1h?: number | null;
  safetyScore?: number | null;
  trustScore?: number | null;
  top10HoldersPct?: number | null;
  expectedPct?: number | null;
  profitFactor?: number | null;
  solLpLockedPct?: number | null;
  priorTradeCount?: number | null;
}

export interface RealtimeOutcomeHeuristic {
  rollingSamples: number;
  rollingWinRatePct: number;
  rollingAvgRoiPct: number;
  rollingAvgDrawdownPct: number;
  strictTightenLevel: 0 | 1 | 2 | 3;
  scoreDelta: number;
}

let memoryBrain: SystemBrainState | null = null;

function createEmptyBrain(): SystemBrainState {
  return {
    version: 1,
    totalAnalyzed: 0,
    totalWins: 0,
    totalLosses: 0,
    slCooldowns: {},
    observations: [],
    theories: {},
    consensus: createEmptyConsensus(),
    serverSyncSnapshot: null,
    updatedAt: Date.now(),
  };
}

function pruneExpiredCooldowns(state: SystemBrainState, now = Date.now()): boolean {
  let pruned = false;
  for (const [k, entry] of Object.entries(state.slCooldowns)) {
    if (!entry || typeof entry.expiresAt !== 'number' || entry.expiresAt <= now) {
      delete state.slCooldowns[k];
      pruned = true;
    }
  }
  return pruned;
}

export function loadSystemBrain(): SystemBrainState {
  if (typeof window === 'undefined') {
    return memoryBrain ?? createEmptyBrain();
  }
  if (memoryBrain) {
    const changed = pruneExpiredCooldowns(memoryBrain);
    if (changed) saveSystemBrain(memoryBrain);
    return memoryBrain;
  }
  try {
    const raw = window.localStorage.getItem(BRAIN_STORAGE_KEY);
    if (!raw) {
      memoryBrain = createEmptyBrain();
      return memoryBrain;
    }
    const parsed = JSON.parse(raw) as Partial<SystemBrainState>;
    const state: SystemBrainState = {
      version: 1,
      totalAnalyzed: typeof parsed.totalAnalyzed === 'number' ? parsed.totalAnalyzed : 0,
      totalWins: typeof parsed.totalWins === 'number' ? parsed.totalWins : 0,
      totalLosses: typeof parsed.totalLosses === 'number' ? parsed.totalLosses : 0,
      slCooldowns:
        parsed.slCooldowns && typeof parsed.slCooldowns === 'object'
          ? { ...parsed.slCooldowns }
          : {},
      observations: Array.isArray(parsed.observations) ? parsed.observations : [],
      theories:
        parsed.theories && typeof parsed.theories === 'object' ? { ...parsed.theories } : {},
      consensus:
        parsed.consensus && typeof parsed.consensus === 'object' && parsed.consensus.version === 1
          ? {
              ...createEmptyConsensus(),
              ...parsed.consensus,
              strategyAdjustments: {
                ...createEmptyConsensus().strategyAdjustments,
                ...(parsed.consensus.strategyAdjustments ?? {}),
              },
              forgottenMints: parsed.consensus.forgottenMints ?? {},
              forgottenPairs: parsed.consensus.forgottenPairs ?? {},
              forgottenSymbols: parsed.consensus.forgottenSymbols ?? {},
              counterVetoes: parsed.consensus.counterVetoes ?? {},
              counterCautions: parsed.consensus.counterCautions ?? {},
              challengedBoostWeights: parsed.consensus.challengedBoostWeights ?? {},
            }
          : createEmptyConsensus(),
      serverSyncSnapshot: parsed.serverSyncSnapshot ?? null,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
    pruneExpiredCooldowns(state);
    memoryBrain = state;
    return state;
  } catch {
    memoryBrain = createEmptyBrain();
    return memoryBrain;
  }
}

function saveSystemBrain(state: SystemBrainState): void {
  state.updatedAt = Date.now();
  memoryBrain = state;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BRAIN_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Trim oldest observations on quota pressure while keeping cooldowns & theories
    try {
      state.observations = state.observations.slice(0, 120);
      window.localStorage.setItem(BRAIN_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }
}

export function emitBrainUpdatedEvent(mode?: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent('qv:adaptive-learning-updated', { detail: { mode: mode ?? 'all' } })
    );
  } catch {
    // Ignore event errors in non-DOM contexts
  }
}

/** Reset in-memory cache (helpful for tests or isolated runs). */
export function _resetSystemBrainCache(): void {
  memoryBrain = null;
}

function normMint(mint: string): string {
  return (mint || '').trim().toLowerCase();
}

export function extractFeatureTokens(input: {
  chainId?: string;
  liquidityUsd?: number;
  marketCap?: number;
  pairAgeHours?: number | null;
  priceChange5m?: number;
  buyRatio5m?: number;
  safetyScore?: number;
  trustScore?: number;
  top10HoldersPct?: number | null;
  expectedPct?: number;
  profitFactor?: number;
  solLpLockedPct?: number | null;
}): string[] {
  const tokens: string[] = [];
  const ch = (input.chainId || 'solana').toLowerCase();
  tokens.push(`ch:${ch}`);

  if (typeof input.liquidityUsd === 'number' && input.liquidityUsd > 0) {
    if (input.liquidityUsd < 20_000) tokens.push('liq:lt20k');
    else if (input.liquidityUsd < 60_000) tokens.push('liq:20k_60k');
    else tokens.push('liq:gte60k');
  }

  if (typeof input.marketCap === 'number' && input.marketCap > 0) {
    if (input.marketCap < 100_000) tokens.push('mc:lt100k');
    else if (input.marketCap < 500_000) tokens.push('mc:100k_500k');
    else tokens.push('mc:gte500k');
  }

  if (typeof input.pairAgeHours === 'number' && Number.isFinite(input.pairAgeHours) && input.pairAgeHours >= 0) {
    if (input.pairAgeHours < 1) tokens.push('age:lt1h');
    else if (input.pairAgeHours < 6) tokens.push('age:1h_6h');
    else if (input.pairAgeHours < 24) tokens.push('age:6h_24h');
    else tokens.push('age:gte24h');
  }

  if (typeof input.priceChange5m === 'number' && Number.isFinite(input.priceChange5m)) {
    if (input.priceChange5m < 5) tokens.push('m5:lt5');
    else if (input.priceChange5m <= 15) tokens.push('m5:5_15');
    else tokens.push('m5:gt15');
  }

  if (typeof input.buyRatio5m === 'number' && Number.isFinite(input.buyRatio5m)) {
    if (input.buyRatio5m < 60) tokens.push('br5:lt60');
    else if (input.buyRatio5m <= 75) tokens.push('br5:60_75');
    else tokens.push('br5:gt75');
  }

  if (typeof input.safetyScore === 'number' && Number.isFinite(input.safetyScore)) {
    if (input.safetyScore >= 86) tokens.push('sf:high');
    else if (input.safetyScore >= 78) tokens.push('sf:mid');
    else tokens.push('sf:base');
  }

  if (typeof input.trustScore === 'number' && Number.isFinite(input.trustScore) && input.trustScore > 0) {
    if (input.trustScore >= 84) tokens.push('tr:high');
    else if (input.trustScore >= 76) tokens.push('tr:mid');
    else tokens.push('tr:base');
  }

  if (typeof input.top10HoldersPct === 'number' && Number.isFinite(input.top10HoldersPct)) {
    if (input.top10HoldersPct <= 25) tokens.push('t10:tight');
    else if (input.top10HoldersPct <= 38) tokens.push('t10:mid');
    else tokens.push('t10:wide');
  }

  if (typeof input.expectedPct === 'number' && Number.isFinite(input.expectedPct)) {
    if (input.expectedPct >= 18) tokens.push('ev:high');
    else if (input.expectedPct >= 13) tokens.push('ev:mid');
    else tokens.push('ev:base');
  }

  if (typeof input.solLpLockedPct === 'number' && Number.isFinite(input.solLpLockedPct)) {
    if (input.solLpLockedPct >= 80) tokens.push('lp:locked');
    else if (input.solLpLockedPct >= 40) tokens.push('lp:partial');
    else tokens.push('lp:low');
  }

  return Array.from(new Set(tokens)).sort();
}

function deriveRole(
  signature: string,
  order: 1 | 2,
  total: number,
  losses: number,
  smoothedWr: number,
  avgRoiPct: number,
  avgDrawdownPct: number
): BrainTheoryRole {
  const isSingleChainOnly = order === 1 && signature.startsWith('ch:');
  if (order === 2 && losses >= 6 && smoothedWr <= 0.25 && avgRoiPct < -8) {
    return 'companion_veto';
  }
  if (order === 2 && losses >= 5 && smoothedWr <= 0.3 && avgDrawdownPct <= -16) {
    return 'companion_veto';
  }
  if (total >= 2 && smoothedWr >= 0.64 && avgRoiPct > 2) {
    return 'companion_boost';
  }
  if (losses >= 2 && (smoothedWr <= 0.44 || avgDrawdownPct <= -9.5)) {
    return 'companion_caution';
  }
  return 'neutral';
}

function synthesizeTheories(state: SystemBrainState): void {
  const buckets = new Map<
    string,
    { order: 1 | 2; wins: number; losses: number; roiSum: number; ddSum: number }
  >();

  const bump = (sig: string, order: 1 | 2, obs: BrainObservation) => {
    let b = buckets.get(sig);
    if (!b) {
      b = { order, wins: 0, losses: 0, roiSum: 0, ddSum: 0 };
      buckets.set(sig, b);
    }
    if (obs.outcome === 'win') b.wins += 1;
    else b.losses += 1;
    b.roiSum += obs.roiPct;
    b.ddSum += obs.drawdownPct;
  };

  for (const obs of state.observations) {
    const f = obs.features;
    // 1st-order single feature hypotheses
    for (let i = 0; i < f.length; i++) {
      bump(f[i], 1, obs);
    }
    // 2nd-order pairwise interaction hypotheses ("tafsiran & teori baru")
    const limit = Math.min(f.length, 10);
    for (let i = 0; i < limit; i++) {
      for (let j = i + 1; j < limit; j++) {
        bump(`${f[i]}+${f[j]}`, 2, obs);
      }
    }
  }

  const ranked: BrainTheory[] = [];
  const now = Date.now();
  for (const [signature, val] of buckets.entries()) {
    const total = val.wins + val.losses;
    if (total < 2) continue;
    const smoothedWr = (val.wins + BAYES_PRIOR_WR * BAYES_PRIOR_WEIGHT) / (total + BAYES_PRIOR_WEIGHT);
    const avgRoiPct = val.roiSum / total;
    const avgDrawdownPct = val.ddSum / total;
    const confidence = Math.min(1, total / 8);
    const role = deriveRole(signature, val.order, total, val.losses, smoothedWr, avgRoiPct, avgDrawdownPct);
    if (role === 'neutral' && total < 4) continue;
    ranked.push({
      signature,
      order: val.order,
      total,
      wins: val.wins,
      losses: val.losses,
      smoothedWr: Number(smoothedWr.toFixed(3)),
      avgRoiPct: Number(avgRoiPct.toFixed(2)),
      avgDrawdownPct: Number(avgDrawdownPct.toFixed(2)),
      confidence: Number(confidence.toFixed(3)),
      role,
      updatedAt: now,
    });
  }

  ranked.sort((a, b) => {
    const rolePriority = (r: BrainTheoryRole) =>
      r === 'companion_veto' ? 3 : r === 'companion_boost' ? 2 : r === 'companion_caution' ? 1 : 0;
    return (
      rolePriority(b.role) - rolePriority(a.role) ||
      b.confidence - a.confidence ||
      Math.abs(b.avgRoiPct) - Math.abs(a.avgRoiPct)
    );
  });

  const nextTheories: Record<string, BrainTheory> = {};
  for (const t of ranked.slice(0, MAX_THEORIES)) {
    nextTheories[t.signature] = t;
  }
  state.theories = nextTheories;

  // Immediately convene Brain 2 (adversarial devil's advocate) on the exact same dataset
  state.consensus = runDualBrainDebate({
    observations: state.observations,
    brain1Theories: Object.values(state.theories),
    slCooldowns: state.slCooldowns,
    previousConsensus: state.consensus,
    now,
  });
}

export function lockTokenSlCooldown(params: {
  mint: string;
  pairAddress?: string;
  chainId?: string;
  symbol?: string;
  roiPct?: number;
  slAt?: number;
}): boolean {
  const key = normMint(params.mint);
  if (!key) return false;
  const state = loadSystemBrain();
  const now = Date.now();
  const slAt = typeof params.slAt === 'number' && params.slAt > 0 ? params.slAt : now;
  const expiresAt = slAt + REPEAT_SL_COOLDOWN_MS;
  if (expiresAt <= now) return false;

  const normPair = normMint(params.pairAddress || '');
  const existing = state.slCooldowns[key];
  if (
    existing &&
    existing.expiresAt >= expiresAt &&
    existing.slAt >= slAt &&
    (!normPair || existing.pairAddress === normPair)
  ) {
    return false;
  }
  state.slCooldowns[key] = {
    mint: params.mint,
    pairAddress: normPair || existing?.pairAddress,
    chainId: (params.chainId || existing?.chainId || 'solana').toLowerCase(),
    symbol: params.symbol || existing?.symbol || 'TOKEN',
    slAt: Math.max(slAt, existing?.slAt ?? 0),
    expiresAt: Math.max(expiresAt, existing?.expiresAt ?? 0),
    roiPct: typeof params.roiPct === 'number' ? params.roiPct : existing?.roiPct ?? -12,
    hits: (existing?.hits ?? 0) + 1,
  };
  saveSystemBrain(state);
  emitBrainUpdatedEvent();
  return true;
}

export function isTokenInSlCooldown(mint: string): boolean {
  const key = normMint(mint);
  if (!key) return false;
  const state = loadSystemBrain();
  const entry = state.slCooldowns[key];
  if (!entry) return false;
  if (entry.expiresAt <= Date.now()) {
    delete state.slCooldowns[key];
    saveSystemBrain(state);
    return false;
  }
  return true;
}

export function isPairInSlCooldown(pairAddress?: string | null): boolean {
  const key = normMint(pairAddress || '');
  if (!key) return false;
  const state = loadSystemBrain();
  const now = Date.now();
  for (const entry of Object.values(state.slCooldowns)) {
    if (!entry || entry.expiresAt <= now) continue;
    if (entry.pairAddress && normMint(entry.pairAddress) === key) {
      return true;
    }
  }
  return false;
}

export function getDualBrainStrategyAdjustments(
  mode: ConstitutionMode = 'std'
): StrategyCritiqueAdjustments {
  const state = loadSystemBrain();
  const local = enforceConstitutionOnAdjustments(
    state.consensus?.strategyAdjustments ?? createEmptyConsensus().strategyAdjustments,
    mode
  );
  const remoteRaw = state.serverSyncSnapshot?.adj;
  if (!remoteRaw) return local;
  const remote = enforceConstitutionOnAdjustments(remoteRaw, mode);

  const pickMin = (a: number | null, b: number | null): number | null => {
    if (a === null) return b;
    if (b === null) return a;
    return Math.min(a, b);
  };
  const pickMax = (a: number | null, b: number | null): number | null => {
    if (a === null) return b;
    if (b === null) return a;
    return Math.max(a, b);
  };

  return enforceConstitutionOnAdjustments(
    {
      extraSafetyBoost: Math.max(local.extraSafetyBoost, remote.extraSafetyBoost),
      extraTrustBoost: Math.max(local.extraTrustBoost, remote.extraTrustBoost),
      extraEvBoost: Math.max(local.extraEvBoost, remote.extraEvBoost),
      minProfitFactorFloor: pickMax(local.minProfitFactorFloor, remote.minProfitFactorFloor),
      maxTop10Cap: pickMin(local.maxTop10Cap, remote.maxTop10Cap),
      maxMove5mCap: pickMin(local.maxMove5mCap, remote.maxMove5mCap),
      minLiquidityUsd: pickMax(local.minLiquidityUsd, remote.minLiquidityUsd),
      avoidEarlyAgeHours: pickMax(local.avoidEarlyAgeHours, remote.avoidEarlyAgeHours),
      strictTightenLevel: Math.max(local.strictTightenLevel, remote.strictTightenLevel) as 0 | 1 | 2 | 3,
    },
    mode
  );
}

export function isTokenForgottenByDualBrain(input: {
  mint?: string | null;
  pairAddress?: string | null;
  symbol?: string | null;
  chainId?: string | null;
  marketCap?: number | null;
}): boolean {
  const state = loadSystemBrain();
  const now = Date.now();
  if (state.consensus && isCoinForgotten(state.consensus, input, now)) {
    return true;
  }
  const snap = state.serverSyncSnapshot;
  if (snap) {
    const mk = normMint(input.mint || '');
    if (mk && snap.forgetMints.some((e) => e.exp > now && normMint(e.k) === mk)) return true;
    const pk = normMint(input.pairAddress || '');
    if (pk && snap.forgetPairs.some((e) => e.exp > now && normMint(e.k) === pk)) return true;
    const sym = normSymbol(input.symbol);
    if (sym && sym.length >= 3 && !MAJOR_TICKERS.has(sym)) {
      const mcap = typeof input.marketCap === 'number' && Number.isFinite(input.marketCap) ? input.marketCap : null;
      if (mcap === null || mcap < 5_000_000) {
        const famKey = `${(input.chainId || 'solana').toLowerCase()}:${sym}`;
        if (snap.forgetSymbols.some((e) => e.exp > now && e.k === famKey)) return true;
      }
    }
  }
  return false;
}

export function isTokenStrictlySlBanned(input: {
  mint?: string | null;
  pairAddress?: string | null;
  symbol?: string | null;
  chainId?: string | null;
  marketCap?: number | null;
}): boolean {
  if (input.mint && isTokenInSlCooldown(input.mint)) return true;
  if (input.pairAddress && isPairInSlCooldown(input.pairAddress)) return true;
  if (isTokenForgottenByDualBrain(input)) return true;
  if (
    input.symbol &&
    typeof input.marketCap === 'number' &&
    input.marketCap > 0 &&
    input.marketCap < 5_000_000 &&
    isSymbolInRecentSlGuard(input.symbol, input.chainId)
  ) {
    return true;
  }
  return false;
}

/** Merge compiled 24/7 server dual-brain snapshot additively (never weakens local bans). */
export function hydrateBrainFromServerSnapshot(snapshot: CompiledBrainSyncSnapshot): boolean {
  if (!snapshot || snapshot.v !== 1) return false;
  const state = loadSystemBrain();
  const now = Date.now();
  let changed = false;

  for (const ban of Array.isArray(snapshot.bans) ? snapshot.bans : []) {
    if (!ban || !ban.m || typeof ban.exp !== 'number' || ban.exp <= now) continue;
    const key = normMint(ban.m);
    if (!key) continue;
    const existing = state.slCooldowns[key];
    if (
      !existing ||
      ban.exp > existing.expiresAt ||
      (ban.p && !existing.pairAddress) ||
      (ban.h ?? 1) > existing.hits
    ) {
      state.slCooldowns[key] = {
        mint: ban.m,
        pairAddress: normMint(ban.p || '') || existing?.pairAddress,
        chainId: (ban.c || existing?.chainId || 'solana').toLowerCase(),
        symbol: ban.s || existing?.symbol || 'TOKEN',
        slAt: Math.max(ban.at || 0, existing?.slAt ?? 0) || now,
        expiresAt: Math.max(ban.exp, existing?.expiresAt ?? 0),
        roiPct: typeof ban.r === 'number' ? ban.r : existing?.roiPct ?? -12,
        hits: Math.max(ban.h || 1, existing?.hits ?? 1),
      };
      changed = true;
    }
  }

  const prevSnap = state.serverSyncSnapshot;
  if (
    !prevSnap ||
    snapshot.gen !== prevSnap.gen ||
    snapshot.ts > prevSnap.ts ||
    snapshot.obsCount !== prevSnap.obsCount
  ) {
    state.serverSyncSnapshot = snapshot;
    changed = true;
  }

  if (changed) {
    saveSystemBrain(state);
    emitBrainUpdatedEvent();
  }
  return changed;
}

export function getRealtimeOutcomeHeuristic(
  input?: GenericBrainCandidateInput
): RealtimeOutcomeHeuristic {
  const state = loadSystemBrain();
  const recent = state.observations.slice(0, 20);
  if (recent.length === 0) {
    return {
      rollingSamples: 0,
      rollingWinRatePct: 0,
      rollingAvgRoiPct: 0,
      rollingAvgDrawdownPct: 0,
      strictTightenLevel: 0,
      scoreDelta: 0,
    };
  }
  let wins = 0;
  let roiSum = 0;
  let ddSum = 0;
  for (const obs of recent) {
    if (obs.outcome === 'win') wins += 1;
    roiSum += obs.roiPct;
    ddSum += obs.drawdownPct;
  }
  const rollingWinRatePct = (wins / recent.length) * 100;
  const rollingAvgRoiPct = roiSum / recent.length;
  const rollingAvgDrawdownPct = ddSum / recent.length;

  const adj = getDualBrainStrategyAdjustments();
  let strictTightenLevel: 0 | 1 | 2 | 3 = 0;
  if (recent.length >= 6 && (rollingWinRatePct < 35 || rollingAvgDrawdownPct <= -12)) {
    strictTightenLevel = 3;
  } else if (recent.length >= 4 && (rollingWinRatePct < 45 || rollingAvgDrawdownPct <= -9.5)) {
    strictTightenLevel = 2;
  } else if (recent.length >= 2 && (rollingWinRatePct < 55 || rollingAvgDrawdownPct <= -7.5)) {
    strictTightenLevel = 1;
  }
  if (adj.strictTightenLevel > strictTightenLevel) {
    strictTightenLevel = adj.strictTightenLevel;
  }

  let scoreDelta = 0;
  if (input) {
    scoreDelta = evaluateCandidateWithSystemBrain(input).scoreDelta;
  }
  return {
    rollingSamples: recent.length,
    rollingWinRatePct: Number(rollingWinRatePct.toFixed(1)),
    rollingAvgRoiPct: Number(rollingAvgRoiPct.toFixed(2)),
    rollingAvgDrawdownPct: Number(rollingAvgDrawdownPct.toFixed(2)),
    strictTightenLevel,
    scoreDelta,
  };
}

export function getActiveSlCooldownMints(): Set<string> {
  const state = loadSystemBrain();
  const now = Date.now();
  const set = new Set<string>();
  for (const [k, entry] of Object.entries(state.slCooldowns)) {
    if (entry && entry.expiresAt > now) {
      set.add(k);
    }
  }
  return set;
}

export function getActiveSlCooldownEntries(): SlCooldownEntry[] {
  const state = loadSystemBrain();
  const now = Date.now();
  const byMint = new Map<string, SlCooldownEntry>();

  for (const [k, entry] of Object.entries(state.slCooldowns)) {
    if (!entry || entry.expiresAt <= now) continue;
    byMint.set(k.toLowerCase(), { ...entry });
  }

  const syncedBans = state.serverSyncSnapshot?.bans ?? [];
  for (const b of syncedBans) {
    if (!b || !b.m || b.exp <= now) continue;
    const mk = b.m.toLowerCase();
    const existing = byMint.get(mk);
    if (!existing) {
      byMint.set(mk, {
        mint: b.m,
        pairAddress: b.p,
        chainId: b.c || 'solana',
        symbol: b.s || 'TOKEN',
        slAt: b.at || Math.max(0, b.exp - REPEAT_SL_COOLDOWN_MS),
        expiresAt: b.exp,
        roiPct: typeof b.r === 'number' ? b.r : -12,
        hits: Math.max(1, b.h || 1),
      });
    } else if (b.exp > existing.expiresAt) {
      existing.expiresAt = b.exp;
      existing.hits = Math.max(existing.hits, b.h || 1);
      existing.roiPct = Math.min(existing.roiPct, typeof b.r === 'number' ? b.r : existing.roiPct);
    }
  }

  return Array.from(byMint.values()).sort((a, b) => b.slAt - a.slAt);
}

export function recordBrainObservation(sig: RecordedSignal): boolean {
  if (sig.outcome !== 'tp1_hit' && sig.outcome !== 'tp2_hit' && sig.outcome !== 'sl_hit') {
    return false;
  }
  const state = loadSystemBrain();
  const outcome: BrainOutcome = sig.outcome === 'sl_hit' ? 'loss' : 'win';
  const obsKey = `${sig.id}:${sig.outcome}`;
  if (state.observations.some((o) => o.key === obsKey)) {
    if (outcome === 'loss') {
      lockTokenSlCooldown({
        mint: sig.mint,
        chainId: sig.chainId,
        symbol: sig.symbol,
        roiPct: sig.roiPct,
        slAt: sig.closedAt ?? sig.lastUpdatedAt ?? sig.recordedAt,
      });
    }
    return false;
  }

  // Upgrade from tp1_hit -> tp2_hit cleanly without double-counting as two losses/wins
  const tp1UpgradeIdx =
    sig.outcome === 'tp2_hit'
      ? state.observations.findIndex((o) => o.key === `${sig.id}:tp1_hit`)
      : -1;

  const drawdownPct =
    typeof sig.maxDrawdownPct === 'number'
      ? Math.min(0, sig.maxDrawdownPct)
      : sig.entryPriceUsd > 0
      ? Math.min(0, ((sig.lowPriceUsd - sig.entryPriceUsd) / sig.entryPriceUsd) * 100)
      : 0;

  const features = extractFeatureTokens({
    chainId: sig.chainId,
    liquidityUsd: sig.liquidityUsd,
    marketCap: sig.marketCap,
    pairAgeHours: sig.pairAgeHours,
    priceChange5m: sig.priceChange5m,
    buyRatio5m: sig.buyRatio5m,
    safetyScore: sig.safetyScore,
    trustScore: sig.trustScore,
    top10HoldersPct: sig.top10HoldersPct,
    expectedPct: sig.expectedPct,
    profitFactor: sig.profitFactor,
  });

  const obs: BrainObservation = {
    key: obsKey,
    mint: normMint(sig.mint),
    pairAddress: normMint(sig.pairAddress || '') || undefined,
    symbol: sig.symbol || undefined,
    chainId: (sig.chainId || 'solana').toLowerCase(),
    mode: sig.mode,
    outcome,
    roiPct: sig.roiPct,
    peakRoiPct: sig.peakRoiPct,
    drawdownPct: Number(drawdownPct.toFixed(2)),
    liquidityUsd: typeof sig.liquidityUsd === 'number' ? sig.liquidityUsd : undefined,
    marketCap: typeof sig.marketCap === 'number' ? sig.marketCap : undefined,
    features,
    recordedAt: sig.closedAt ?? sig.lastUpdatedAt ?? Date.now(),
  };

  if (tp1UpgradeIdx >= 0) {
    state.observations[tp1UpgradeIdx] = obs;
  } else {
    state.observations.unshift(obs);
    state.totalAnalyzed += 1;
    if (outcome === 'win') state.totalWins += 1;
    else state.totalLosses += 1;
  }

  if (state.observations.length > MAX_OBSERVATIONS) {
    state.observations = state.observations.slice(0, MAX_OBSERVATIONS);
  }

  if (outcome === 'loss') {
    const slAt = sig.closedAt ?? sig.lastUpdatedAt ?? sig.recordedAt;
    const mintKey = normMint(sig.mint);
    if (slAt + REPEAT_SL_COOLDOWN_MS > Date.now()) {
      const prev = state.slCooldowns[mintKey];
      state.slCooldowns[mintKey] = {
        mint: sig.mint,
        pairAddress: normMint(sig.pairAddress || '') || prev?.pairAddress,
        chainId: (sig.chainId || 'solana').toLowerCase(),
        symbol: sig.symbol,
        slAt: Math.max(slAt, prev?.slAt ?? 0),
        expiresAt: Math.max(slAt + REPEAT_SL_COOLDOWN_MS, prev?.expiresAt ?? 0),
        roiPct: sig.roiPct,
        hits: (prev?.hits ?? 0) + 1,
      };
    }
  }

  synthesizeTheories(state);
  saveSystemBrain(state);
  emitBrainUpdatedEvent(sig.mode);
  return true;
}

export function syncSignalsIntoSystemBrain(signals: RecordedSignal[]): boolean {
  let changed = false;
  for (const s of signals) {
    const hitSlByPrice =
      s.entryPriceUsd > 0 &&
      s.slPriceUsd > 0 &&
      (s.lowPriceUsd <= s.slPriceUsd || s.currentPriceUsd <= s.slPriceUsd);
    if (s.outcome === 'sl_hit' || hitSlByPrice) {
      const locked = lockTokenSlCooldown({
        mint: s.mint,
        pairAddress: s.pairAddress,
        chainId: s.chainId,
        symbol: s.symbol,
        roiPct: s.roiPct,
        slAt: s.closedAt ?? s.lastUpdatedAt ?? s.recordedAt,
      });
      if (locked) changed = true;
    }
    if (s.outcome === 'tp1_hit' || s.outcome === 'tp2_hit' || s.outcome === 'sl_hit') {
      const learned = recordBrainObservation(s);
      if (learned) changed = true;
    }
  }
  return changed;
}

function normSymbol(symbol?: string | null): string {
  return (symbol || '').trim().toLowerCase().replace(/^\$/, '');
}

const MAJOR_TICKERS = new Set([
  'btc', 'eth', 'sol', 'bnb', 'usdc', 'usdt', 'dai', 'wbtc', 'weth', 'wsol', 'avax', 'sui', 'arb', 'op', 'matic',
]);

export function isSymbolInRecentSlGuard(symbol?: string | null, chainId?: string | null): boolean {
  const sym = normSymbol(symbol);
  if (!sym || sym.length < 3 || MAJOR_TICKERS.has(sym)) return false;
  const ch = (chainId || 'solana').toLowerCase();
  const state = loadSystemBrain();
  const now = Date.now();
  for (const entry of Object.values(state.slCooldowns)) {
    if (!entry || entry.expiresAt <= now) continue;
    if (
      entry.chainId === ch &&
      normSymbol(entry.symbol) === sym &&
      now - entry.slAt <= SYMBOL_RELAUNCH_COOLDOWN_MS
    ) {
      return true;
    }
  }
  return false;
}

export function evaluateCandidateWithSystemBrain(
  input: GenericBrainCandidateInput
): BrainEvaluation {
  if (input.mint && isTokenInSlCooldown(input.mint)) {
    return {
      blocked: true,
      blockKind: 'sl_cooldown',
      scoreDelta: -100,
      matchedBoosts: 0,
      matchedCautions: 0,
    };
  }
  if (input.pairAddress && isPairInSlCooldown(input.pairAddress)) {
    return {
      blocked: true,
      blockKind: 'sl_cooldown',
      scoreDelta: -100,
      matchedBoosts: 0,
      matchedCautions: 0,
    };
  }

  // Block copycat micro-cap relaunches sharing exact symbol + chain shortly after an SL hit
  if (
    input.symbol &&
    typeof input.marketCap === 'number' &&
    input.marketCap > 0 &&
    input.marketCap < 5_000_000 &&
    isSymbolInRecentSlGuard(input.symbol, input.chainId)
  ) {
    return {
      blocked: true,
      blockKind: 'symbol_relaunch_guard',
      scoreDelta: -85,
      matchedBoosts: 0,
      matchedCautions: 1,
    };
  }

  // 1b) Brain 2 long-term forgotten-coin vault (repeat offenders, catastrophic rugs, copycat families)
  if (isTokenForgottenByDualBrain(input)) {
    return {
      blocked: true,
      blockKind: 'forgotten_coin',
      scoreDelta: -100,
      matchedBoosts: 0,
      matchedCautions: 1,
    };
  }

  // 1c) Brain 2 Judge gate: foundational developer rules CANNOT be violated by Brain 1 or Brain 2
  const priorTrades =
    typeof input.priorTradeCount === 'number' && Number.isFinite(input.priorTradeCount)
      ? input.priorTradeCount
      : countPriorTradesForCoin(input.mint, input.chainId);
  const continuation = assessChartContinuation({
    priceChange5m: input.priceChange5m,
    priceChange1h: input.priceChange1h,
    buyRatio5m: input.buyRatio5m,
    liquidityUsd: input.liquidityUsd,
    volume1h: input.volume1h,
    top10HoldersPct: input.top10HoldersPct,
    safetyScore: input.safetyScore,
    trustScore: input.trustScore,
    devDumpDetected: input.devDumpDetected,
    priorTradeCount: priorTrades,
  });

  const judgeVerdict = judgeCandidateAgainstConstitution({
    mode: input.mode ?? 'std',
    mint: input.mint,
    pairAddress: input.pairAddress,
    symbol: input.symbol,
    chainId: input.chainId,
    mintAuthorityRenounced: input.mintAuthorityRenounced,
    freezeAuthorityDisabled: input.freezeAuthorityDisabled,
    devDumpDetected: input.devDumpDetected,
    priorTradeCount: priorTrades,
    chartSupportsContinuation: continuation.allowReentryAfterTwoTrades,
    ...(input.enforceStrictConstitution
      ? {
          riskLevel: input.riskLevel,
          safetyScore: input.safetyScore,
          trustScore: input.trustScore,
          expectedPct: input.expectedPct,
          profitFactor: input.profitFactor,
          liquidityUsd: input.liquidityUsd,
        }
      : {}),
  });
  if (!judgeVerdict.compliant) {
    return {
      blocked: true,
      blockKind: 'constitutional_violation',
      scoreDelta: -100,
      matchedBoosts: 0,
      matchedCautions: judgeVerdict.violatedRules.length,
    };
  }

  const state = loadSystemBrain();
  const theories = Object.values(state.theories);
  const consensus = state.consensus;
  const snap = state.serverSyncSnapshot;
  const hasCounterVetoes =
    Object.keys(consensus?.counterVetoes ?? {}).length > 0 || (snap?.vetoSigs?.length ?? 0) > 0;
  const hasCounterCautions =
    Object.keys(consensus?.counterCautions ?? {}).length > 0 || (snap?.cautionSigs?.length ?? 0) > 0;
  const hasOneStrike =
    Object.keys(consensus?.oneStrikeLocks ?? {}).length > 0 || (snap?.oneStrikeSigs?.length ?? 0) > 0;

  if (theories.length === 0 && !hasCounterVetoes && !hasCounterCautions && !hasOneStrike) {
    return {
      blocked: false,
      blockKind: null,
      scoreDelta: 0,
      matchedBoosts: 0,
      matchedCautions: 0,
    };
  }

  const ageH =
    typeof input.pairAgeHours === 'number' && Number.isFinite(input.pairAgeHours)
      ? input.pairAgeHours
      : typeof input.pairCreatedAt === 'number' && input.pairCreatedAt > 0
      ? (Date.now() - input.pairCreatedAt) / 3_600_000
      : null;

  const featSet = new Set(
    extractFeatureTokens({
      chainId: input.chainId ?? undefined,
      liquidityUsd: typeof input.liquidityUsd === 'number' ? input.liquidityUsd : undefined,
      marketCap: typeof input.marketCap === 'number' ? input.marketCap : undefined,
      pairAgeHours: ageH,
      priceChange5m: typeof input.priceChange5m === 'number' ? input.priceChange5m : undefined,
      buyRatio5m: typeof input.buyRatio5m === 'number' ? input.buyRatio5m : undefined,
      safetyScore: typeof input.safetyScore === 'number' ? input.safetyScore : undefined,
      trustScore: typeof input.trustScore === 'number' ? input.trustScore : undefined,
      top10HoldersPct: input.top10HoldersPct ?? null,
      expectedPct: typeof input.expectedPct === 'number' ? input.expectedPct : undefined,
      profitFactor: typeof input.profitFactor === 'number' ? input.profitFactor : undefined,
      solLpLockedPct: input.solLpLockedPct ?? null,
    })
  );

  // 1d) Otak 1 mistake memory: hard-block only in strict constitution mode; apply ranking penalty on discovery views
  const strikeHit = findMatchingOneStrikeLock(featSet, state);
  if (strikeHit && input.enforceStrictConstitution) {
    return {
      blocked: true,
      blockKind: 'one_strike_repeat',
      scoreDelta: -75,
      matchedBoosts: 0,
      matchedCautions: 1,
    };
  }
  const strikePenalty = strikeHit ? 14 : 0;

  let scoreDelta = 0;
  let matchedBoosts = 0;
  let matchedCautions = 0;
  let vetoHit = false;
  let counterVetoHit = false;

  // Brain 1 evaluation — with Brain 2 adversarial boost dampening/cancellation applied
  for (const theory of theories) {
    const parts = theory.signature.split('+');
    if (!parts.every((p) => featSet.has(p))) continue;

    if (theory.role === 'companion_veto') {
      vetoHit = true;
      break;
    }
    if (theory.role === 'companion_boost') {
      const localMult = consensus?.challengedBoostWeights?.[theory.signature];
      const remoteMult = snap?.dampenedBoosts?.[theory.signature];
      let boostMult = 1;
      if (typeof localMult === 'number') boostMult = Math.min(boostMult, localMult);
      if (typeof remoteMult === 'number') boostMult = Math.min(boostMult, remoteMult);
      if (boostMult <= 0) {
        matchedCautions += 1;
        continue;
      }
      const weight = theory.order === 2 ? 6.5 : 3.5;
      scoreDelta += weight * theory.confidence * boostMult;
      matchedBoosts += 1;
    } else if (theory.role === 'companion_caution') {
      const weight = theory.order === 2 ? 6 : 3;
      scoreDelta -= weight * theory.confidence;
      matchedCautions += 1;
    }
  }

  // Brain 2 independent counter-veto & loss-cluster caution evaluation (local + 24/7 server)
  if (!vetoHit) {
    for (const sig of Object.keys(consensus?.counterVetoes ?? {})) {
      if (sig.split('+').every((p) => featSet.has(p))) {
        counterVetoHit = true;
        break;
      }
    }
  }
  if (!vetoHit && !counterVetoHit && snap?.vetoSigs) {
    for (const sig of snap.vetoSigs) {
      if (sig.split('+').every((p) => featSet.has(p))) {
        counterVetoHit = true;
        break;
      }
    }
  }

  if ((vetoHit || counterVetoHit) && input.enforceStrictConstitution) {
    return {
      blocked: true,
      blockKind: counterVetoHit ? 'counter_veto' : 'companion_veto',
      scoreDelta: -65,
      matchedBoosts,
      matchedCautions: matchedCautions + 1,
    };
  }
  if (vetoHit || counterVetoHit) {
    scoreDelta -= 18;
    matchedCautions += 1;
  }
  if (strikePenalty > 0) {
    scoreDelta -= strikePenalty;
    matchedCautions += 1;
  }

  const appliedCautions = new Set<string>();
  for (const [sig, c] of Object.entries(consensus?.counterCautions ?? {})) {
    if (!sig.split('+').every((p) => featSet.has(p))) continue;
    appliedCautions.add(sig);
    scoreDelta -= Math.max(2, Math.min(10, c.order * 3 + Math.abs(c.avgDrawdownPct) * 0.25));
    matchedCautions += 1;
  }
  if (snap?.cautionSigs) {
    for (const c of snap.cautionSigs) {
      if (appliedCautions.has(c.sig)) continue;
      if (!c.sig.split('+').every((p) => featSet.has(p))) continue;
      scoreDelta -= Math.max(2, Math.min(10, c.w));
      matchedCautions += 1;
    }
  }

  return {
    blocked: false,
    blockKind: null,
    scoreDelta: Math.round(Math.max(-28, Math.min(24, scoreDelta))),
    matchedBoosts,
    matchedCautions,
  };
}

export function countPriorTradesForCoin(mint?: string | null, chainId?: string | null): number {
  const mk = normMint(mint || '');
  if (!mk) return 0;
  const ch = (chainId || 'solana').toLowerCase();
  const state = loadSystemBrain();
  const seenKeys = new Set<string>();
  for (const obs of state.observations) {
    if (normMint(obs.mint) === mk && (obs.chainId || 'solana').toLowerCase() === ch) {
      seenKeys.add(obs.key.split(':')[0] || obs.key);
    }
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem('quenvora_signal_history_v1');
      if (raw) {
        const list = JSON.parse(raw) as Array<{ id?: string; mint?: string; chainId?: string }>;
        if (Array.isArray(list)) {
          for (const s of list) {
            if (normMint(s?.mint || '') === mk && (s?.chainId || 'solana').toLowerCase() === ch) {
              seenKeys.add(s.id || `${ch}:${mk}:${seenKeys.size}`);
            }
          }
        }
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return seenKeys.size;
}

export function evaluateWithSystemBrain(
  coin: EarlyWhaleEntryCoin,
  mode: ConstitutionMode = 'std'
): BrainEvaluation {
  const base = evaluateCandidateWithSystemBrain({
    mode,
    enforceStrictConstitution: true,
    riskLevel: coin.riskLevel,
    mintAuthorityRenounced: coin.mintAuthorityRenounced,
    freezeAuthorityDisabled: coin.freezeAuthorityDisabled,
    devDumpDetected: coin.devDumpDetected,
    mint: coin.mint,
    pairAddress: coin.pairAddress,
    symbol: coin.symbol,
    chainId: coin.chainId,
    liquidityUsd: coin.liquidityUsd,
    marketCap: coin.marketCap,
    pairAgeHours: coin.pairAgeHours,
    pairCreatedAt: coin.pairCreatedAt,
    priceChange5m: coin.priceChange5m,
    priceChange1h: coin.priceChange1h,
    buyRatio5m: coin.buyRatio5m,
    volume1h: coin.volume1h,
    safetyScore: coin.rugSafetyScore,
    trustScore: coin.whaleTrustScore,
    top10HoldersPct: coin.top10HoldersPct,
    expectedPct: coin.expectancy?.expectedPct,
    profitFactor: coin.expectancy?.profitFactor,
    solLpLockedPct: coin.solLpLockedPct,
  });
  if (base.blocked) return base;
  // Subtle additive ranking preference for multi-chain charts with strong TP2 continuation odds
  const cont = assessChartContinuation({
    priceChange5m: coin.priceChange5m,
    priceChange1h: coin.priceChange1h,
    buyRatio5m: coin.buyRatio5m,
    liquidityUsd: coin.liquidityUsd,
    volume1h: coin.volume1h,
    top10HoldersPct: coin.top10HoldersPct,
    safetyScore: coin.rugSafetyScore,
    trustScore: coin.whaleTrustScore,
    devDumpDetected: coin.devDumpDetected,
  });
  const tp2Bonus = cont.allowTp2Hunt ? 3 : cont.tp2Score >= 60 ? 1 : 0;
  return tp2Bonus > 0 ? { ...base, scoreDelta: Math.min(24, base.scoreDelta + tp2Bonus) } : base;
}

function findMatchingOneStrikeLock(featSet: Set<string>, state: SystemBrainState): string | null {
  const now = Date.now();
  for (const [sig, entry] of Object.entries(state.consensus?.oneStrikeLocks ?? {})) {
    if (!entry || entry.expiresAt <= now) continue;
    if (sig.split('+').every((p) => featSet.has(p))) return sig;
  }
  const remote = state.serverSyncSnapshot?.oneStrikeSigs;
  if (Array.isArray(remote)) {
    for (const entry of remote) {
      if (!entry || entry.exp <= now) continue;
      if (entry.sig.split('+').every((p) => featSet.has(p))) return entry.sig;
    }
  }
  return null;
}

/**
 * Automated Dual-Brain Validation Routine:
 * Flags any strategy deviation or banned SL-hit / forgotten / rule-violating candidate
 * against foundational developer rules, and logs Judge verdicts into the Alert Inbox.
 */
export function runAndLogDualBrainValidation(
  coins: EarlyWhaleEntryCoin[],
  mode: ConstitutionMode = 'std',
  logToInbox = true
): ValidationAuditReport {
  const state = loadSystemBrain();
  const rawAdj = getDualBrainStrategyAdjustments(mode);
  const candidates = coins.slice(0, 60).map((coin) => {
    const ageH =
      coin.pairAgeHours ??
      (coin.pairCreatedAt ? (Date.now() - coin.pairCreatedAt) / 3_600_000 : null);
    const featSet = new Set(
      extractFeatureTokens({
        chainId: coin.chainId,
        liquidityUsd: coin.liquidityUsd,
        marketCap: coin.marketCap,
        pairAgeHours: ageH,
        priceChange5m: coin.priceChange5m,
        buyRatio5m: coin.buyRatio5m,
        safetyScore: coin.rugSafetyScore,
        trustScore: coin.whaleTrustScore,
        top10HoldersPct: coin.top10HoldersPct,
        expectedPct: coin.expectancy?.expectedPct,
        profitFactor: coin.expectancy?.profitFactor,
        solLpLockedPct: coin.solLpLockedPct,
      })
    );
    const isSlBanned =
      isTokenInSlCooldown(coin.mint) || isPairInSlCooldown(coin.pairAddress);
    const isForgotten = isTokenForgottenByDualBrain({
      mint: coin.mint,
      pairAddress: coin.pairAddress,
      symbol: coin.symbol,
      chainId: coin.chainId,
      marketCap: coin.marketCap,
    });
    const matchedOneStrikeSig = findMatchingOneStrikeLock(featSet, state);
    const priorTradeCount = countPriorTradesForCoin(coin.mint, coin.chainId);
    const cont = assessChartContinuation({
      priceChange5m: coin.priceChange5m,
      priceChange1h: coin.priceChange1h,
      buyRatio5m: coin.buyRatio5m,
      liquidityUsd: coin.liquidityUsd,
      volume1h: coin.volume1h,
      top10HoldersPct: coin.top10HoldersPct,
      safetyScore: coin.rugSafetyScore,
      trustScore: coin.whaleTrustScore,
      devDumpDetected: coin.devDumpDetected,
      priorTradeCount,
    });

    return {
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
      isSlBanned,
      isForgotten,
      matchedOneStrikeSig,
      priorTradeCount,
      chartSupportsContinuation: cont.allowReentryAfterTwoTrades,
    };
  });

  const report = runDualBrainValidationAudit({
    mode,
    adjustments: rawAdj,
    candidates,
  });

  if (logToInbox && typeof window !== 'undefined') {
    const bucket6h = Math.floor(Date.now() / (6 * 3_600_000));
    for (const v of report.verdicts.slice(0, 5)) {
      pushAlertInboxItem({
        id: `${v.id}:${bucket6h}`,
        kind: 'judge_verdict',
        symbol: v.symbol,
        mint: v.mint || '',
        chainId: v.chainId,
        title: v.title,
        detail: v.detail,
        createdAt: v.timestamp,
      });
    }
  }

  return report;
}
