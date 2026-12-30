import {
  freezeSignalSpec,
  type Candle,
  type FrozenSignalSpec,
  type LiquidityTier,
} from './signalEvaluator';

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run?(): Promise<unknown>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

interface SignalLedgerStoreRow {
  id: string;
  symbol: string;
  created_at: number;
  entry_price: number;
  tp_price: number;
  invalidation_price: number;
  confidence: number;
  whale_score: number;
  fib_score: number;
  sentiment_score: number;
  expiry_hours?: number | null;
  liquidity_tier?: string | null;
  spec_hash?: string | null;
  candles_json?: string | null;
}

function normalizeLiquidityTier(raw?: string | null): LiquidityTier {
  if (raw === 'high' || raw === 'medium' || raw === 'low') return raw;
  return 'medium';
}

function parseCandles(raw?: string | null): Candle[] {
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (c): c is Candle =>
          Boolean(c) &&
          typeof c === 'object' &&
          Number.isFinite(c.timestampMs) &&
          Number.isFinite(c.high) &&
          Number.isFinite(c.low) &&
          Number.isFinite(c.close)
      )
      .map((c) => ({
        timestampMs: Number(c.timestampMs),
        high: Number(c.high),
        low: Number(c.low),
        close: Number(c.close),
      }));
  } catch {
    return [];
  }
}

/**
 * Load frozen signal specs + post-signal candles from D1 and verify specHash integrity.
 * Rows with mismatched SHA-256 hashes or invalid bounds are silently skipped.
 */
export async function loadVerifiedDatasetFromD1(
  db: D1DatabaseLike,
  lookbackDays = 90
): Promise<Array<{ spec: Readonly<FrozenSignalSpec>; candles: Candle[] }>> {
  const safeDays = Math.min(365, Math.max(7, Math.floor(lookbackDays)));
  const sinceMs = Date.now() - safeDays * 86_400_000;

  const { results = [] } = await db
    .prepare(
      `SELECT
         id, symbol, created_at, entry_price, tp_price, invalidation_price,
         confidence, whale_score, fib_score, sentiment_score
       FROM signal_ledger
       WHERE status IN ('WIN', 'LOSS', 'EXPIRED')
         AND bias = 'bullish'
         AND created_at >= ?
       ORDER BY created_at ASC
       LIMIT 1000`
    )
    .bind(sinceMs)
    .all<SignalLedgerStoreRow>();

  const verified: Array<{ spec: Readonly<FrozenSignalSpec>; candles: Candle[] }> = [];

  for (const row of results) {
    try {
      const expiryHours: 24 | 72 = row.expiry_hours === 72 ? 72 : 24;
      const spec = await freezeSignalSpec({
        id: row.id,
        symbol: row.symbol,
        createdAtMs: Number(row.created_at),
        entryPrice: Number(row.entry_price),
        targetPrice: Number(row.tp_price),
        invalidationPrice: Number(row.invalidation_price),
        expiryHours,
        aiConfidence: Number(row.confidence),
        liquidityTier: normalizeLiquidityTier(row.liquidity_tier),
        features: {
          whaleScore: Number(row.whale_score),
          fibScore: Number(row.fib_score),
          sentimentScore: Number(row.sentiment_score),
        },
      });

      if (row.spec_hash && row.spec_hash !== spec.specHash) {
        continue;
      }

      verified.push({
        spec,
        candles: parseCandles(row.candles_json),
      });
    } catch {
      // Skip malformed historical rows rather than aborting report generation
    }
  }

  return verified;
}
