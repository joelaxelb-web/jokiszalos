import type { D1DatabaseLike } from './d1SignalStore';
import {
  evaluateFrozenSignal,
  freezeSignalSpec,
  type Candle,
  type LiquidityTier,
} from './signalEvaluator';

interface OpenLedgerRow {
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

export interface SettleSummary {
  checked: number;
  settled: number;
  wins: number;
  losses: number;
  expired: number;
}

function normalizeTier(raw?: string | null): LiquidityTier {
  if (raw === 'high' || raw === 'medium' || raw === 'low') return raw;
  return 'medium';
}

function parseStoredCandles(raw?: string | null): Candle[] {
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
 * Evaluate OPEN bullish signals from D1 whose expiry window has elapsed
 * (or whose stored candles already hit invalidation/target) and persist settled outcomes.
 */
export async function settleDueSignalsFromD1(
  db: D1DatabaseLike,
  nowMs = Date.now()
): Promise<SettleSummary> {
  const { results = [] } = await db
    .prepare(
      `SELECT
         id, symbol, created_at, entry_price, tp_price, invalidation_price,
         confidence, whale_score, fib_score, sentiment_score
       FROM signal_ledger
       WHERE status = 'OPEN'
         AND bias = 'bullish'
       ORDER BY created_at ASC
       LIMIT 100`
    )
    .all<OpenLedgerRow>();

  const summary: SettleSummary = {
    checked: results.length,
    settled: 0,
    wins: 0,
    losses: 0,
    expired: 0,
  };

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
        liquidityTier: normalizeTier(row.liquidity_tier),
        features: {
          whaleScore: Number(row.whale_score),
          fibScore: Number(row.fib_score),
          sentimentScore: Number(row.sentiment_score),
        },
      });

      if (row.spec_hash && row.spec_hash !== spec.specHash) {
        continue;
      }

      const candles = parseStoredCandles(row.candles_json);
      const isDue = nowMs >= spec.createdAtMs + expiryHours * 3_600_000;
      const evaluated = evaluateFrozenSignal(spec, candles);

      // Only persist if TP/SL actually hit inside candles OR the signal's expiry window elapsed
      if (evaluated.outcome === 'EXPIRED' && !isDue) {
        continue;
      }

      const updateStmt = db
        .prepare(
          `UPDATE signal_ledger
           SET status = ?, net_return_pct = ?, resolved_at = ?
           WHERE id = ? AND status = 'OPEN'`
        )
        .bind(evaluated.outcome, evaluated.netReturnPct, evaluated.closedAtMs, row.id);

      if (typeof updateStmt.run === 'function') {
        await updateStmt.run();
      } else {
        await updateStmt.all();
      }

      summary.settled += 1;
      if (evaluated.outcome === 'WIN') summary.wins += 1;
      else if (evaluated.outcome === 'LOSS') summary.losses += 1;
      else summary.expired += 1;
    } catch {
      // Skip individual malformed rows without interrupting the batch
    }
  }

  return summary;
}
