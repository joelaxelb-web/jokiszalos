import {
  computeBaitRiskCore,
  findNearestFib,
  type BaitAssessment,
  type BaitInput,
  type BaitVerdict,
  type FibLevels,
  type Regime,
} from '../../src/utils/baitDetectorCore';

export {
  computeBaitRiskCore,
  findNearestFib,
  type BaitAssessment,
  type BaitInput,
  type BaitVerdict,
  type FibLevels,
  type Regime,
};

export interface BaitEnv {
  DB: D1Database;
  SENTIMENT_KV: KVNamespace;
}

export async function evaluateWhaleBaitRisk(
  input: BaitInput,
  env: BaitEnv
): Promise<BaitAssessment> {
  const symbol = input.symbol.toUpperCase();
  const sinceMs = Date.now() - 30 * 24 * 60 * 60 * 1000;

  const hist = await env.DB.prepare(
    `SELECT
       COUNT(*) AS n,
       SUM(CASE WHEN status = 'LOSS' THEN 1 ELSE 0 END) AS losses
     FROM signal_ledger
     WHERE symbol = ?
       AND regime = ?
       AND whale_score >= 0.65
       AND status IN ('WIN', 'LOSS')
       AND resolved_at >= ?`
  )
    .bind(symbol, input.regime, sinceMs)
    .first<{ n: number | null; losses: number | null }>();

  const assessment = computeBaitRiskCore(
    input,
    Number(hist?.n ?? 0),
    Number(hist?.losses ?? 0)
  );

  await env.SENTIMENT_KV.put(`bait:${symbol}`, JSON.stringify(assessment), {
    expirationTtl: 1800,
  });

  return assessment;
}

export async function handleBaitRiskRequest(
  rawSymbol: string,
  env: BaitEnv
): Promise<Response> {
  const normalized = rawSymbol.trim().toUpperCase();
  if (!/^[A-Z0-9-]{2,12}$/.test(normalized)) {
    return Response.json({ error: 'Invalid symbol format' }, { status: 400 });
  }
  const cached = await env.SENTIMENT_KV.get(`bait:${normalized}`);
  if (!cached) {
    return Response.json({ symbol: normalized, status: 'pending' }, { status: 202 });
  }
  return new Response(cached, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=60, s-maxage=180',
    },
  });
}
