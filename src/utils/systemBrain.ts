import type { EarlyWhaleEntryCoin } from '../types/solana';
import type { RecordedSignal } from './signalHistory';

const BRAIN_STORAGE_KEY = 'quenvora_system_brain_v1';
const REPEAT_SL_COOLDOWN_MS = 48 * 3_600_000;
const MAX_OBSERVATIONS = 400;
const MAX_THEORIES = 100;
const BAYES_PRIOR_WR = 0.55;
const BAYES_PRIOR_WEIGHT = 2.0;

export type BrainOutcome = 'win' | 'loss';
export type BrainTheoryRole = 'companion_boost' | 'companion_caution' | 'companion_veto' | 'neutral';

export interface SlCooldownEntry {
  mint: string;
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
  chainId: string;
  mode: string;
  outcome: BrainOutcome;
  roiPct: number;
  peakRoiPct: number;
  drawdownPct: number;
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
  updatedAt: number;
}

export interface BrainEvaluation {
  blocked: boolean;
  blockKind: 'sl_cooldown' | 'companion_veto' | null;
  scoreDelta: number;
  matchedBoosts: number;
  matchedCautions: number;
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
  order: 1 | 2,
  total: number,
  losses: number,
  smoothedWr: number,
  avgRoiPct: number
): BrainTheoryRole {
  if (order === 2 && losses >= 3 && smoothedWr <= 0.34 && avgRoiPct < -3) {
    return 'companion_veto';
  }
  if (order === 1 && losses >= 4 && smoothedWr <= 0.3 && avgRoiPct < -4) {
    return 'companion_veto';
  }
  if (total >= 2 && smoothedWr >= 0.64 && avgRoiPct > 2) {
    return 'companion_boost';
  }
  if (losses >= 2 && smoothedWr <= 0.44) {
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
    const role = deriveRole(val.order, total, val.losses, smoothedWr, avgRoiPct);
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
}

export function lockTokenSlCooldown(params: {
  mint: string;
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

  const existing = state.slCooldowns[key];
  if (existing && existing.expiresAt >= expiresAt && existing.slAt >= slAt) {
    return false;
  }
  state.slCooldowns[key] = {
    mint: params.mint,
    chainId: (params.chainId || existing?.chainId || 'solana').toLowerCase(),
    symbol: params.symbol || existing?.symbol || 'TOKEN',
    slAt: Math.max(slAt, existing?.slAt ?? 0),
    expiresAt: Math.max(expiresAt, existing?.expiresAt ?? 0),
    roiPct: typeof params.roiPct === 'number' ? params.roiPct : existing?.roiPct ?? -12,
    hits: (existing?.hits ?? 0) + 1,
  };
  saveSystemBrain(state);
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
    chainId: (sig.chainId || 'solana').toLowerCase(),
    mode: sig.mode,
    outcome,
    roiPct: sig.roiPct,
    peakRoiPct: sig.peakRoiPct,
    drawdownPct: Number(drawdownPct.toFixed(2)),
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

export function evaluateWithSystemBrain(coin: EarlyWhaleEntryCoin): BrainEvaluation {
  if (isTokenInSlCooldown(coin.mint)) {
    return {
      blocked: true,
      blockKind: 'sl_cooldown',
      scoreDelta: -100,
      matchedBoosts: 0,
      matchedCautions: 0,
    };
  }

  const state = loadSystemBrain();
  const theories = Object.values(state.theories);
  if (theories.length === 0) {
    return {
      blocked: false,
      blockKind: null,
      scoreDelta: 0,
      matchedBoosts: 0,
      matchedCautions: 0,
    };
  }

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

  let scoreDelta = 0;
  let matchedBoosts = 0;
  let matchedCautions = 0;
  let vetoHit = false;

  for (const theory of theories) {
    const parts = theory.signature.split('+');
    if (!parts.every((p) => featSet.has(p))) continue;

    if (theory.role === 'companion_veto') {
      vetoHit = true;
      break;
    }
    if (theory.role === 'companion_boost') {
      const weight = theory.order === 2 ? 6 : 3.5;
      scoreDelta += weight * theory.confidence;
      matchedBoosts += 1;
    } else if (theory.role === 'companion_caution') {
      const weight = theory.order === 2 ? 5.5 : 3;
      scoreDelta -= weight * theory.confidence;
      matchedCautions += 1;
    }
  }

  if (vetoHit) {
    return {
      blocked: true,
      blockKind: 'companion_veto',
      scoreDelta: -60,
      matchedBoosts,
      matchedCautions: matchedCautions + 1,
    };
  }

  return {
    blocked: false,
    blockKind: null,
    scoreDelta: Math.round(Math.max(-20, Math.min(24, scoreDelta))),
    matchedBoosts,
    matchedCautions,
  };
}
