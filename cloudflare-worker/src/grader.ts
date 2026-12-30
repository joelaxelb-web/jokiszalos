import { invalidateMetricsCache } from './metrics-endpoint';

export interface GraderEnv {
  DB: D1Database;
  SENTIMENT_KV: KVNamespace;
}

interface LedgerOpenRow {
  id: string;
  symbol: string;
  bias: 'bullish' | 'bearish';
  entry_price: number;
  tp_price: number;
  invalidation_price: number;
  created_at: number;
}

interface ModelConfigRow {
  version: string;
  stage: 'ACTIVE' | 'SHADOW' | 'ARCHIVED';
  weights_json: string;
  min_confidence: number;
  lessons_json: string;
  expectancy_pct: number | null;
}

interface ActiveConfigKV {
  version: string;
  weights: Record<string, { whale: number; sentiment: number; fib: number }>;
  minConfidence: number;
  lessons: unknown;
}

const MAX_SIGNAL_AGE_MS = 24 * 60 * 60 * 1000;
const ROUND_TRIP_COST_RATE = 0.002; // 0.2% round-trip fee & slippage estimate
const PROMOTION_MIN_SAMPLES = 100;
const ROLLBACK_MIN_SAMPLES = 30;
const ROLLBACK_EXPECTANCY_FLOOR_PCT = -1.5;

async function fetchHighLowCloseSince(
  symbol: string
): Promise<{ high: number; low: number; close: number } | null> {
  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(symbol)}`,
      { headers: { accept: 'application/json' } }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      pairs?: Array<{
        baseToken?: { symbol?: string };
        priceUsd?: string;
        priceChange?: { h24?: number; h1?: number };
        liquidity?: { usd?: number };
      }>;
    };
    const allPairs = Array.isArray(json.pairs) ? json.pairs : [];
    const exact = allPairs.filter(
      (p) => (p.baseToken?.symbol || '').toUpperCase() === symbol.toUpperCase()
    );
    const top = (exact.length > 0 ? exact : allPairs).sort(
      (a, b) => Number(b.liquidity?.usd ?? 0) - Number(a.liquidity?.usd ?? 0)
    )[0];
    const close = Number(top?.priceUsd ?? 0);
    if (!Number.isFinite(close) || close <= 0) return null;

    // Conservative range envelope from recent live quote & 1h move
    const move1h = Math.abs(Number(top?.priceChange?.h1 ?? 0)) / 100;
    const band = Math.min(0.25, Math.max(0.005, move1h * 0.6));
    return {
      high: close * (1 + band),
      low: close * (1 - band),
      close,
    };
  } catch {
    return null;
  }
}

export async function gradeOpenSignals(env: GraderEnv): Promise<{ graded: number }> {
  const { results } = await env.DB.prepare(
    `SELECT id, symbol, bias, entry_price, tp_price, invalidation_price, created_at
     FROM signal_ledger
     WHERE status = 'OPEN'
     ORDER BY created_at ASC
     LIMIT 50`
  ).all<LedgerOpenRow>();

  const now = Date.now();
  let graded = 0;

  for (const row of results) {
    const candle = await fetchHighLowCloseSince(row.symbol);
    if (!candle) continue;

    let status: 'OPEN' | 'WIN' | 'LOSS' | 'EXPIRED' = 'OPEN';
    let rawReturn = 0;

    if (row.bias === 'bullish') {
      // Conservative rule: check invalidation_price BEFORE tp_price inside same candle
      if (candle.low <= row.invalidation_price) {
        status = 'LOSS';
        rawReturn = (row.invalidation_price - row.entry_price) / row.entry_price;
      } else if (candle.high >= row.tp_price) {
        status = 'WIN';
        rawReturn = (row.tp_price - row.entry_price) / row.entry_price;
      } else if (now - row.created_at >= MAX_SIGNAL_AGE_MS) {
        status = 'EXPIRED';
        rawReturn = (candle.close - row.entry_price) / row.entry_price;
      }
    } else {
      if (candle.high >= row.invalidation_price) {
        status = 'LOSS';
        rawReturn = (row.entry_price - row.invalidation_price) / row.entry_price;
      } else if (candle.low <= row.tp_price) {
        status = 'WIN';
        rawReturn = (row.entry_price - row.tp_price) / row.entry_price;
      } else if (now - row.created_at >= MAX_SIGNAL_AGE_MS) {
        status = 'EXPIRED';
        rawReturn = (row.entry_price - candle.close) / row.entry_price;
      }
    }

    if (status === 'OPEN') continue;

    const netReturnPct = Math.round((rawReturn - ROUND_TRIP_COST_RATE) * 10_000) / 100;
    await env.DB.prepare(
      `UPDATE signal_ledger
       SET status = ?, net_return_pct = ?, resolved_at = ?
       WHERE id = ?`
    )
      .bind(status, netReturnPct, now, row.id)
      .run();
    graded += 1;
  }

  if (graded > 0) {
    await invalidateMetricsCache(env);
  }
  return { graded };
}

export async function maybePromoteShadowConfig(
  env: GraderEnv
): Promise<{ promoted: boolean; version: string | null }> {
  const active = await env.DB.prepare(
    `SELECT version, stage, weights_json, min_confidence, lessons_json, expectancy_pct
     FROM model_configs
     WHERE stage = 'ACTIVE'
     ORDER BY created_at DESC
     LIMIT 1`
  ).first<ModelConfigRow>();

  const shadow = await env.DB.prepare(
    `SELECT version, stage, weights_json, min_confidence, lessons_json, expectancy_pct
     FROM model_configs
     WHERE stage = 'SHADOW'
     ORDER BY created_at DESC
     LIMIT 1`
  ).first<ModelConfigRow>();

  if (!active || !shadow) return { promoted: false, version: null };

  const stats = await env.DB.prepare(
    `SELECT
       COUNT(*) AS n,
       AVG(CASE WHEN status = 'WIN' THEN 1.0 ELSE 0.0 END) AS win_rate,
       AVG(net_return_pct) AS expectancy
     FROM signal_ledger
     WHERE config_version = ? AND status IN ('WIN', 'LOSS')`
  )
    .bind(shadow.version)
    .first<{ n: number; win_rate: number; expectancy: number }>();

  if (!stats || stats.n < PROMOTION_MIN_SAMPLES) {
    return { promoted: false, version: null };
  }

  if (stats.expectancy > (active.expectancy_pct ?? -Infinity) && stats.expectancy > 0) {
    await env.DB.batch([
      env.DB.prepare(`UPDATE model_configs SET stage = 'ARCHIVED' WHERE version = ?`).bind(
        active.version
      ),
      env.DB.prepare(
        `UPDATE model_configs
         SET stage = 'ACTIVE', sample_size = ?, win_rate = ?, expectancy_pct = ?
         WHERE version = ?`
      ).bind(stats.n, stats.win_rate, stats.expectancy, shadow.version),
    ]);

    const nextConfig: ActiveConfigKV = {
      version: shadow.version,
      weights: JSON.parse(shadow.weights_json),
      minConfidence: shadow.min_confidence,
      lessons: JSON.parse(shadow.lessons_json),
    };
    await env.SENTIMENT_KV.put('config:prev', JSON.stringify(active));
    await env.SENTIMENT_KV.put('config:active', JSON.stringify(nextConfig));
    await invalidateMetricsCache(env);
    return { promoted: true, version: shadow.version };
  }

  return { promoted: false, version: null };
}

export async function maybeRollbackActiveConfig(
  env: GraderEnv
): Promise<{ rolledBack: boolean; restoredVersion: string | null }> {
  const active = await env.DB.prepare(
    `SELECT version FROM model_configs WHERE stage = 'ACTIVE' ORDER BY created_at DESC LIMIT 1`
  ).first<{ version: string }>();
  if (!active) return { rolledBack: false, restoredVersion: null };

  const stats = await env.DB.prepare(
    `SELECT COUNT(*) AS n, AVG(net_return_pct) AS expectancy
     FROM signal_ledger
     WHERE config_version = ? AND status IN ('WIN', 'LOSS')`
  )
    .bind(active.version)
    .first<{ n: number; expectancy: number }>();

  if (
    !stats ||
    stats.n < ROLLBACK_MIN_SAMPLES ||
    stats.expectancy > ROLLBACK_EXPECTANCY_FLOOR_PCT
  ) {
    return { rolledBack: false, restoredVersion: null };
  }

  const prev = await env.SENTIMENT_KV.get<ModelConfigRow>('config:prev', 'json');
  if (!prev || prev.version === active.version) {
    return { rolledBack: false, restoredVersion: null };
  }

  await env.DB.batch([
    env.DB.prepare(`UPDATE model_configs SET stage = 'ARCHIVED' WHERE version = ?`).bind(
      active.version
    ),
    env.DB.prepare(`UPDATE model_configs SET stage = 'ACTIVE' WHERE version = ?`).bind(
      prev.version
    ),
  ]);

  const restored: ActiveConfigKV = {
    version: prev.version,
    weights: JSON.parse(prev.weights_json),
    minConfidence: prev.min_confidence,
    lessons: JSON.parse(prev.lessons_json),
  };
  await env.SENTIMENT_KV.put('config:active', JSON.stringify(restored));
  await env.SENTIMENT_KV.delete('config:prev');
  await invalidateMetricsCache(env);
  return { rolledBack: true, restoredVersion: prev.version };
}
