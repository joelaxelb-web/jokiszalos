export interface CalibratorEnv {
  DB: D1Database;
  SENTIMENT_KV: KVNamespace;
}

export type Regime = 'trend_up' | 'trend_down' | 'range';
export type FeatureWeights = { whale: number; sentiment: number; fib: number };
export type WeightsByRegime = Record<Regime, FeatureWeights>;
export type LessonsByRegime = Record<Regime, string[]>;

export interface GradedLedgerRow {
  regime: Regime;
  confidence: number;
  whale_score: number;
  sentiment_score: number;
  fib_score: number;
  status: 'WIN' | 'LOSS';
  net_return_pct: number;
  resolved_at: number;
}

const REGIMES: Regime[] = ['trend_up', 'trend_down', 'range'];
const WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const HALF_LIFE_MS = 10 * 24 * 60 * 60 * 1000;
const MIN_REGIME_SAMPLES = 30;
const MIN_BUCKET_SAMPLES = 8;
const MAX_STEP = 0.08;
const MIN_WEIGHT = 0.12;
const MAX_WEIGHT = 0.68;
const LEARNING_RATE = 0.25;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round3 = (v: number): number => Math.round(v * 1000) / 1000;
const round2 = (v: number): number => Math.round(v * 100) / 100;

export function recencyWeight(resolvedAt: number, now: number): number {
  const age = Math.max(0, now - resolvedAt);
  return Math.pow(0.5, age / HALF_LIFE_MS);
}

export function normalizeWeights(w: FeatureWeights): FeatureWeights {
  const keys: Array<keyof FeatureWeights> = ['whale', 'sentiment', 'fib'];
  const vals: FeatureWeights = {
    whale: clamp(w.whale, MIN_WEIGHT, MAX_WEIGHT),
    sentiment: clamp(w.sentiment, MIN_WEIGHT, MAX_WEIGHT),
    fib: clamp(w.fib, MIN_WEIGHT, MAX_WEIGHT),
  };

  for (let iter = 0; iter < 12; iter++) {
    const sum = vals.whale + vals.sentiment + vals.fib;
    const diff = 1 - sum;
    if (Math.abs(diff) < 1e-9) break;
    const free = keys.filter((k) =>
      diff > 0 ? vals[k] < MAX_WEIGHT - 1e-9 : vals[k] > MIN_WEIGHT + 1e-9
    );
    if (free.length === 0) break;
    const share = diff / free.length;
    for (const k of free) {
      vals[k] = clamp(vals[k] + share, MIN_WEIGHT, MAX_WEIGHT);
    }
  }

  let whale = round3(vals.whale);
  let sentiment = round3(vals.sentiment);
  let fib = round3(1 - whale - sentiment);
  if (fib < MIN_WEIGHT) {
    fib = MIN_WEIGHT;
    const rem = 1 - fib;
    whale = clamp(round3(rem * (vals.whale / Math.max(vals.whale + vals.sentiment, 1e-9))), MIN_WEIGHT, MAX_WEIGHT);
    sentiment = round3(rem - whale);
  } else if (fib > MAX_WEIGHT) {
    fib = MAX_WEIGHT;
    const rem = 1 - fib;
    whale = clamp(round3(rem * (vals.whale / Math.max(vals.whale + vals.sentiment, 1e-9))), MIN_WEIGHT, MAX_WEIGHT);
    sentiment = round3(rem - whale);
  }
  return { whale, sentiment, fib };
}

export function calibrateRegimeWeights(
  current: FeatureWeights,
  rows: GradedLedgerRow[],
  now: number
): FeatureWeights {
  if (rows.length < MIN_REGIME_SAMPLES) return current;

  const weightedEdge = (getter: (r: GradedLedgerRow) => number): number => {
    let num = 0;
    let den = 0;
    for (const r of rows) {
      const timeW = recencyWeight(r.resolved_at, now);
      const magW = clamp(Math.abs(r.net_return_pct) / 2, 0.5, 2.5);
      const w = timeW * magW;
      const outcome = r.status === 'WIN' ? 1 : -1;
      num += (clamp(getter(r), 0, 1) - 0.5) * outcome * w;
      den += w;
    }
    return den > 0 ? num / den : 0;
  };

  const target = normalizeWeights({
    whale: Math.max(0.05, current.whale + weightedEdge((r) => r.whale_score) * LEARNING_RATE),
    sentiment: Math.max(
      0.05,
      current.sentiment + weightedEdge((r) => r.sentiment_score) * LEARNING_RATE
    ),
    fib: Math.max(0.05, current.fib + weightedEdge((r) => r.fib_score) * LEARNING_RATE),
  });

  return normalizeWeights({
    whale: current.whale + clamp(target.whale - current.whale, -MAX_STEP, MAX_STEP),
    sentiment:
      current.sentiment + clamp(target.sentiment - current.sentiment, -MAX_STEP, MAX_STEP),
    fib: current.fib + clamp(target.fib - current.fib, -MAX_STEP, MAX_STEP),
  });
}

export function calibrateConfidenceThreshold(
  currentThreshold: number,
  rows: GradedLedgerRow[],
  now: number
): { threshold: number; brierScore: number | null } {
  if (rows.length < 40) {
    return { threshold: currentThreshold, brierScore: null };
  }

  let bestThreshold = currentThreshold;
  let bestObjective = -Infinity;
  let bestBrier: number | null = null;

  for (let t = 0.55; t <= 0.851; t += 0.05) {
    const threshold = round2(t);
    const subset = rows.filter((r) => r.confidence >= threshold);
    if (subset.length < 20) continue;

    let wSum = 0;
    let retSum = 0;
    let brierSum = 0;
    for (const r of subset) {
      const w = recencyWeight(r.resolved_at, now);
      const y = r.status === 'WIN' ? 1 : 0;
      const err = clamp(r.confidence, 0, 1) - y;
      wSum += w;
      retSum += r.net_return_pct * w;
      brierSum += err * err * w;
    }

    const avgReturn = retSum / wSum;
    const brier = brierSum / wSum;
    const objective = avgReturn - brier * 1.5;

    if (objective > bestObjective) {
      bestObjective = objective;
      bestThreshold = threshold;
      bestBrier = round3(brier);
    }
  }

  const stepped = round2(clamp(bestThreshold, currentThreshold - 0.05, currentThreshold + 0.05));
  return { threshold: stepped, brierScore: bestBrier };
}

export function buildLessonsByRegime(rows: GradedLedgerRow[], now: number): LessonsByRegime {
  const out: LessonsByRegime = { trend_up: [], trend_down: [], range: [] };

  for (const regime of REGIMES) {
    const regimeRows = rows.filter((r) => r.regime === regime);
    const buckets = new Map<
      string,
      { n: number; wSum: number; winW: number; netW: number }
    >();

    for (const r of regimeRows) {
      const key = [
        r.whale_score >= 0.65 ? 'whale+' : 'whale-',
        r.sentiment_score >= 0.65 ? 'sent+' : 'sent-',
        r.fib_score >= 0.65 ? 'fib+' : 'fib-',
      ].join('/');
      const w = recencyWeight(r.resolved_at, now);
      const cur = buckets.get(key) ?? { n: 0, wSum: 0, winW: 0, netW: 0 };
      cur.n += 1;
      cur.wSum += w;
      if (r.status === 'WIN') cur.winW += w;
      cur.netW += r.net_return_pct * w;
      buckets.set(key, cur);
    }

    const summarized = [...buckets.entries()]
      .filter(([, b]) => b.n >= MIN_BUCKET_SAMPLES && b.wSum > 0)
      .map(([pattern, b]) => ({
        pattern,
        n: b.n,
        winPct: Math.round((b.winW / b.wSum) * 100),
        avgNet: round2(b.netW / b.wSum),
      }));

    const cautions = summarized
      .filter((s) => s.avgNet < 0)
      .sort((a, b) => a.avgNet - b.avgNet)
      .slice(0, 2)
      .map(
        (s) =>
          `AVOID ${s.pattern} in ${regime} (n=${s.n}, wr=${s.winPct}%, net=${s.avgNet}%)`
      );

    const edges = summarized
      .filter((s) => s.avgNet > 0)
      .sort((a, b) => b.avgNet - a.avgNet)
      .slice(0, 1)
      .map(
        (s) =>
          `PREFER ${s.pattern} in ${regime} (n=${s.n}, wr=${s.winPct}%, net=+${s.avgNet}%)`
      );

    out[regime] = [...cautions, ...edges];
  }

  return out;
}

export async function runDailyCalibratorV2(
  env: CalibratorEnv
): Promise<{ version: string; brierScore: number | null } | null> {
  const active = await env.DB.prepare(
    `SELECT version, weights_json, min_confidence
     FROM model_configs
     WHERE stage = 'ACTIVE'
     ORDER BY created_at DESC
     LIMIT 1`
  ).first<{ version: string; weights_json: string; min_confidence: number }>();

  if (!active) return null;

  const now = Date.now();
  const since = now - WINDOW_MS;
  const { results } = await env.DB.prepare(
    `SELECT regime, confidence, whale_score, sentiment_score, fib_score,
            status, net_return_pct, resolved_at
     FROM signal_ledger
     WHERE status IN ('WIN', 'LOSS') AND resolved_at >= ?`
  )
    .bind(since)
    .all<GradedLedgerRow>();

  if (results.length < MIN_REGIME_SAMPLES) return null;

  const currentWeights: WeightsByRegime = JSON.parse(active.weights_json);
  const nextWeights = {} as WeightsByRegime;

  for (const regime of REGIMES) {
    const subset = results.filter((r) => r.regime === regime);
    nextWeights[regime] = calibrateRegimeWeights(currentWeights[regime], subset, now);
  }

  const { threshold, brierScore } = calibrateConfidenceThreshold(
    active.min_confidence,
    results,
    now
  );
  const lessonsByRegime = buildLessonsByRegime(results, now);
  const version = `cal-${new Date(now).toISOString().slice(0, 10)}`;

  await env.DB.batch([
    env.DB.prepare(`UPDATE model_configs SET stage = 'ARCHIVED' WHERE stage = 'SHADOW'`),
    env.DB.prepare(
      `INSERT OR REPLACE INTO model_configs
         (version, stage, weights_json, min_confidence, lessons_json, sample_size, created_at)
       VALUES (?, 'SHADOW', ?, ?, ?, ?, ?)`
    ).bind(
      version,
      JSON.stringify(nextWeights),
      threshold,
      JSON.stringify(lessonsByRegime),
      results.length,
      now
    ),
  ]);

  return { version, brierScore };
}
