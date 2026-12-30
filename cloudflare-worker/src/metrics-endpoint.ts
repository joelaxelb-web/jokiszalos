export interface MetricsEnv {
  DB: D1Database;
  SENTIMENT_KV: KVNamespace;
}

type Regime = 'trend_up' | 'trend_down' | 'range';

interface AggregateRow {
  regime: Regime | null;
  wins: number | null;
  losses: number | null;
  expired: number | null;
  expectancy_pct: number | null;
  avg_win_pct: number | null;
  avg_loss_pct: number | null;
  gross_win_sum: number | null;
  gross_loss_sum: number | null;
}

interface DailyRow {
  day: string;
  wins: number | null;
  losses: number | null;
  daily_net_pct: number | null;
}

interface ConfigRow {
  version: string;
  stage: 'ACTIVE' | 'SHADOW';
  min_confidence: number;
}

interface TieredWatchlist {
  T0?: string[];
  T1?: string[];
  T2?: string[];
}

const VALID_DAYS = new Set([7, 30, 90]);
const CORE_SYMBOLS = ['SOL', 'ETH', 'ARB', 'SUI'];
const MIN_VERIFIED_SAMPLES = 30;
const PROMOTION_MIN_SAMPLES = 100;
const KV_CACHE_TTL = 300;

const round2 = (n: number | null | undefined): number | null =>
  typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 100) / 100 : null;

function formatBucket(row: AggregateRow | null | undefined) {
  const wins = Number(row?.wins ?? 0);
  const losses = Number(row?.losses ?? 0);
  const expired = Number(row?.expired ?? 0);
  const sampleSize = wins + losses;
  const grossWin = Number(row?.gross_win_sum ?? 0);
  const grossLossAbs = Math.abs(Number(row?.gross_loss_sum ?? 0));

  return {
    sampleSize,
    wins,
    losses,
    expired,
    lowSampleWarning: sampleSize < MIN_VERIFIED_SAMPLES,
    winRatePct: sampleSize > 0 ? round2((wins / sampleSize) * 100) : null,
    expectancyPct: sampleSize > 0 ? round2(row?.expectancy_pct) : null,
    avgWinPct: wins > 0 ? round2(row?.avg_win_pct) : null,
    avgLossPct: losses > 0 ? round2(row?.avg_loss_pct) : null,
    profitFactor:
      sampleSize > 0 && grossLossAbs > 0 ? round2(grossWin / grossLossAbs) : null,
  };
}

export async function invalidateMetricsCache(env: MetricsEnv): Promise<void> {
  const keys: string[] = [];
  for (const scope of ['active', 'all']) {
    for (const days of VALID_DAYS) {
      keys.push(`metrics:v3:${scope}:${days}d:ALL`);
    }
  }
  await Promise.all(keys.map((key) => env.SENTIMENT_KV.delete(key)));
}

async function resolveAllowedSymbols(env: MetricsEnv): Promise<Set<string>> {
  const allowed = new Set(CORE_SYMBOLS);
  const tiered = await env.SENTIMENT_KV.get<TieredWatchlist>('watchlist:tiered', 'json');
  for (const list of [tiered?.T0, tiered?.T1, tiered?.T2]) {
    if (!Array.isArray(list)) continue;
    for (const sym of list) {
      if (typeof sym === 'string' && /^[A-Z0-9-]{2,12}$/.test(sym)) {
        allowed.add(sym);
      }
    }
  }
  return allowed;
}

async function sha256Short(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)]
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function getPublicMetricsResponse(
  request: Request,
  env: MetricsEnv
): Promise<Response> {
  const url = new URL(request.url);
  const requestedDays = Number(url.searchParams.get('days') || '30');
  const days = VALID_DAYS.has(requestedDays) ? requestedDays : 30;
  const scope = url.searchParams.get('config') === 'all' ? 'all' : 'active';

  const rawSymbol = (url.searchParams.get('symbol') || '').trim().toUpperCase();
  const allowedSymbols = rawSymbol ? await resolveAllowedSymbols(env) : null;
  if (rawSymbol && !allowedSymbols?.has(rawSymbol)) {
    return Response.json({ error: 'Unsupported symbol filter' }, { status: 400 });
  }

  const symbolKey = rawSymbol || 'ALL';
  const cacheKey = `metrics:v3:${scope}:${days}d:${symbolKey}`;
  let payload = await env.SENTIMENT_KV.get(cacheKey);
  let cacheStatus: 'hit' | 'miss' = 'hit';

  if (!payload) {
    cacheStatus = 'miss';
    const configs = await env.DB.prepare(
      `SELECT version, stage, min_confidence
       FROM model_configs
       WHERE stage IN ('ACTIVE', 'SHADOW')
       ORDER BY created_at DESC`
    ).all<ConfigRow>();

    const activeCfg = configs.results.find((c) => c.stage === 'ACTIVE') ?? null;
    const shadowCfg = configs.results.find((c) => c.stage === 'SHADOW') ?? null;

    const now = Date.now();
    const sinceMs = now - days * 24 * 60 * 60 * 1000;
    const filters = [`resolved_at >= ?`, `status IN ('WIN', 'LOSS', 'EXPIRED')`];
    const args: Array<string | number> = [sinceMs];

    if (scope === 'active' && activeCfg) {
      filters.push(`config_version = ?`);
      args.push(activeCfg.version);
    }
    if (rawSymbol) {
      filters.push(`symbol = ?`);
      args.push(rawSymbol);
    }
    const whereClause = `WHERE ${filters.join(' AND ')}`;

    const selectCols = `
      SUM(CASE WHEN status = 'WIN' THEN 1 ELSE 0 END) AS wins,
      SUM(CASE WHEN status = 'LOSS' THEN 1 ELSE 0 END) AS losses,
      SUM(CASE WHEN status = 'EXPIRED' THEN 1 ELSE 0 END) AS expired,
      AVG(CASE WHEN status IN ('WIN', 'LOSS') THEN net_return_pct END) AS expectancy_pct,
      AVG(CASE WHEN status = 'WIN' THEN net_return_pct END) AS avg_win_pct,
      AVG(CASE WHEN status = 'LOSS' THEN net_return_pct END) AS avg_loss_pct,
      SUM(CASE WHEN status = 'WIN' THEN net_return_pct ELSE 0 END) AS gross_win_sum,
      SUM(CASE WHEN status = 'LOSS' THEN net_return_pct ELSE 0 END) AS gross_loss_sum
    `;

    const [overall, byRegime, daily, shadowRow] = await Promise.all([
      env.DB.prepare(`SELECT NULL AS regime, ${selectCols} FROM signal_ledger ${whereClause}`)
        .bind(...args)
        .first<AggregateRow>(),
      env.DB.prepare(`SELECT regime, ${selectCols} FROM signal_ledger ${whereClause} GROUP BY regime`)
        .bind(...args)
        .all<AggregateRow>(),
      env.DB.prepare(
        `SELECT
           strftime('%Y-%m-%d', resolved_at / 1000, 'unixepoch') AS day,
           SUM(CASE WHEN status = 'WIN' THEN 1 ELSE 0 END) AS wins,
           SUM(CASE WHEN status = 'LOSS' THEN 1 ELSE 0 END) AS losses,
           SUM(CASE WHEN status IN ('WIN', 'LOSS') THEN net_return_pct ELSE 0 END) AS daily_net_pct
         FROM signal_ledger
         ${whereClause}
         GROUP BY day
         ORDER BY day ASC`
      )
        .bind(...args)
        .all<DailyRow>(),
      shadowCfg
        ? env.DB.prepare(
            `SELECT NULL AS regime, ${selectCols}
             FROM signal_ledger
             WHERE config_version = ? AND status IN ('WIN', 'LOSS', 'EXPIRED')`
          )
            .bind(shadowCfg.version)
            .first<AggregateRow>()
        : Promise.resolve(null),
    ]);

    const regimeMap = new Map<Regime, AggregateRow>();
    for (const row of byRegime.results) {
      if (row.regime) regimeMap.set(row.regime, row);
    }

    let cumulativeNetPct = 0;
    const dailySeries = daily.results.map((d) => {
      const net = Number(d.daily_net_pct ?? 0);
      cumulativeNetPct += net;
      return {
        day: d.day,
        wins: Number(d.wins ?? 0),
        losses: Number(d.losses ?? 0),
        dailyNetPct: round2(net),
        cumulativeNetPct: round2(cumulativeNetPct),
      };
    });

    const shadowSummary = shadowCfg ? formatBucket(shadowRow) : null;

    payload = JSON.stringify({
      service: 'Quenvora',
      mode: 'read-only-analytics',
      scope,
      symbol: symbolKey,
      windowDays: days,
      window: {
        days,
        from: new Date(sinceMs).toISOString(),
        to: new Date(now).toISOString(),
      },
      activeConfig: activeCfg
        ? { version: activeCfg.version, minConfidence: activeCfg.min_confidence }
        : null,
      overall: formatBucket(overall),
      byRegime: {
        trend_up: formatBucket(regimeMap.get('trend_up')),
        trend_down: formatBucket(regimeMap.get('trend_down')),
        range: formatBucket(regimeMap.get('range')),
      },
      dailySeries,
      shadowCandidate:
        shadowCfg && shadowSummary
          ? {
              version: shadowCfg.version,
              ...shadowSummary,
              remainingSamplesForPromotion: Math.max(
                0,
                PROMOTION_MIN_SAMPLES - shadowSummary.sampleSize
              ),
            }
          : null,
      methodology: {
        resolutionRule: 'Conservative candle check (invalidation evaluated before target)',
        estimatedRoundTripCostPct: 0.2,
        minSamplesForConfidence: MIN_VERIFIED_SAMPLES,
        disclaimer:
          'Historical evaluation metrics reflect past graded snapshots after estimated costs and do not guarantee future outcomes.',
      },
      updatedAt: new Date(now).toISOString(),
    });

    await env.SENTIMENT_KV.put(cacheKey, payload, { expirationTtl: KV_CACHE_TTL });
  }

  const etag = `"${await sha256Short(payload)}"`;
  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        etag,
        'cache-control': 'public, max-age=60, s-maxage=300',
        'x-metrics-cache': cacheStatus,
      },
    });
  }

  return new Response(payload, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      etag,
      'cache-control': 'public, max-age=60, s-maxage=300',
      'x-metrics-cache': cacheStatus,
    },
  });
}
