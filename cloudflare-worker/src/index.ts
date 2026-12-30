import { generateSentimentJSON, type MarketSnapshot } from './sentiment-generator';
import { orchestrateAltcoinSentiment } from './ai-orchestrator';
import {
  evaluateWhaleBaitRisk,
  handleBaitRiskRequest,
  type BaitAssessment,
  type BaitInput,
} from './bait-detector';
import {
  gradeOpenSignals,
  maybePromoteShadowConfig,
  maybeRollbackActiveConfig,
} from './grader';
import {
  getTieredWatchlist,
  isSupportedWatchlistSymbol,
  rebalanceWatchlist,
  recordTokenView,
} from './watchlist';
import { runDailyCalibratorV2 } from './calibrator-v2';
import { getPublicMetricsResponse } from './metrics-endpoint';
import { handleCalibrationReportRequest } from './routes/calibrationReport';
import { settleDueSignalsFromD1 } from '../../src/analytics/cronEvaluator';
import type { D1DatabaseLike } from '../../src/analytics/d1SignalStore';

export interface Env {
  DB: D1Database;
  SENTIMENT_KV: KVNamespace;
  SENTIMENT_QUEUE: Queue<SentimentJob>;
  AI_DAILY_CAP: string;
  CORE_ORIGIN_URL?: string;
  INTERNAL_BRIDGE_TOKEN?: string;
  PRIMARY_LLM_URL: string;
  PRIMARY_LLM_KEY: string;
  PRIMARY_LLM_MODEL: string;
  FALLBACK_LLM_URL: string;
  FALLBACK_LLM_KEY: string;
  FALLBACK_LLM_MODEL: string;
}

interface SentimentJob {
  symbol: string;
  tier: 'T0' | 'T1' | 'T2' | 'T3';
  reason: 'delta' | 'stale' | 'on_demand';
}

interface OriginSnapshot extends MarketSnapshot {
  upperWickRatio: number;
  lowerWickRatio: number;
}

const MAX_STALE_MS = 3 * 60 * 60 * 1000;
const ON_DEMAND_COOLDOWN_TTL = 180;

async function fetchOriginSnapshot(symbol: string, env: Env): Promise<OriginSnapshot | null> {
  if (!env.CORE_ORIGIN_URL || !env.INTERNAL_BRIDGE_TOKEN) return null;
  try {
    const res = await fetch(
      `${env.CORE_ORIGIN_URL.replace(/\/+$/, '')}/api/internal/snapshot/${encodeURIComponent(symbol)}`,
      { headers: { 'x-internal-token': env.INTERNAL_BRIDGE_TOKEN } }
    );
    if (!res.ok) return null;
    return (await res.json()) as OriginSnapshot;
  } catch {
    return null;
  }
}

async function notifyOriginBridge(
  env: Env,
  path: string,
  payload: Record<string, unknown>
): Promise<void> {
  if (!env.CORE_ORIGIN_URL || !env.INTERNAL_BRIDGE_TOKEN) return;
  try {
    await fetch(`${env.CORE_ORIGIN_URL.replace(/\/+$/, '')}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-internal-token': env.INTERNAL_BRIDGE_TOKEN,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // Keep edge pipeline resilient if origin is temporarily unreachable
  }
}

async function fetchMarketSnapshot(symbol: string, env: Env): Promise<OriginSnapshot> {
  const originSnap = await fetchOriginSnapshot(symbol, env);
  if (originSnap) return originSnap;

  const res = await fetch(
    `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(symbol)}`,
    { headers: { accept: 'application/json' } }
  );
  const json = (await res.json()) as {
    pairs?: Array<{
      baseToken?: { symbol?: string };
      priceUsd?: string;
      priceChange?: { h24?: number; h1?: number };
      volume?: { h24?: number };
      liquidity?: { usd?: number };
      pairAddress?: string;
    }>;
  };
  const allPairs = Array.isArray(json.pairs) ? json.pairs : [];
  const exactPairs = allPairs.filter(
    (p) => (p.baseToken?.symbol || '').toUpperCase() === symbol.toUpperCase()
  );
  const top = (exactPairs.length > 0 ? exactPairs : allPairs).sort(
    (a, b) => Number(b.liquidity?.usd ?? 0) - Number(a.liquidity?.usd ?? 0)
  )[0];
  const price = Math.max(0.000001, Number(top?.priceUsd ?? 1));
  const change24hPct = Number(top?.priceChange?.h24 ?? 0);
  const change1hPct = Number(top?.priceChange?.h1 ?? 0);
  const volume24hUsd = Number(top?.volume?.h24 ?? 0);
  const regime = change24hPct >= 3 ? 'trend_up' : change24hPct <= -3 ? 'trend_down' : 'range';

  // Conservative wick proxies when origin OHLC is unavailable
  const upperWickRatio = change24hPct > 0 && change1hPct < -1 ? 0.52 : 0.22;
  const lowerWickRatio = change24hPct < 0 && change1hPct > 1 ? 0.5 : 0.22;

  return {
    symbol,
    price,
    change24hPct,
    volume24hUsd,
    regime,
    lastWhaleTx: `${top?.pairAddress ?? 'na'}:${Math.round(volume24hUsd / 1000)}`,
    whaleNetFlowUsd: 0,
    upperWickRatio,
    lowerWickRatio,
    fibLevels: {
      r382: Number((price * 0.96).toFixed(6)),
      r500: Number((price * 0.93).toFixed(6)),
      r618: Number((price * 0.9).toFixed(6)),
      ext1272: Number((price * 1.15).toFixed(6)),
    },
    headlines: [],
  };
}

function tierQuotaAllowance(tier: 'T0' | 'T1' | 'T2' | 'T3', dailyCap: number): number {
  if (tier === 'T0' || tier === 'T1') return Math.max(1, Math.floor(dailyCap * 0.6));
  if (tier === 'T2') return Math.max(1, Math.floor(dailyCap * 0.25));
  return Math.max(1, Math.floor(dailyCap * 0.15));
}

async function enqueueSymbolIfChanged(
  symbol: string,
  tier: 'T0' | 'T1' | 'T2',
  delayIndex: number,
  env: Env,
  ctx: ExecutionContext,
  now: number
): Promise<boolean> {
  const latest = await fetchMarketSnapshot(symbol, env);

  // Deterministic Whale-to-Fib Bait Risk Detector (0 LLM calls)
  const baitInput: BaitInput = {
    symbol,
    regime: latest.regime,
    price: latest.price,
    change24hPct: latest.change24hPct,
    whaleNetFlowUsd: latest.whaleNetFlowUsd,
    upperWickRatio: latest.upperWickRatio,
    lowerWickRatio: latest.lowerWickRatio,
    fibLevels: latest.fibLevels,
  };
  const bait: BaitAssessment = await evaluateWhaleBaitRisk(baitInput, env);

  if (bait.verdict === 'likely_exit_liquidity') {
    ctx.waitUntil(
      notifyOriginBridge(env, '/api/internal/alerts', {
        type: 'bait_risk',
        symbol,
        assessment: bait,
      })
    );
  }

  const prev = await env.SENTIMENT_KV.get<{
    price: number;
    lastWhaleTx: string;
    analyzedAt: number;
  }>(`state:${symbol}`, 'json');

  const priceMoved =
    !prev || Math.abs(latest.price - prev.price) / Math.max(prev.price, 1e-9) >= 0.025;
  const newWhale = !prev || latest.lastWhaleTx !== prev.lastWhaleTx;
  const isStale = !prev || now - prev.analyzedAt >= MAX_STALE_MS;

  if (!priceMoved && !newWhale && !isStale) return false;
  const locked = await env.SENTIMENT_KV.get(`lock:${symbol}`);
  if (locked) return false;

  await env.SENTIMENT_KV.put(`lock:${symbol}`, '1', { expirationTtl: ON_DEMAND_COOLDOWN_TTL });
  await env.SENTIMENT_KV.put(
    `state:${symbol}`,
    JSON.stringify({
      price: latest.price,
      lastWhaleTx: latest.lastWhaleTx,
      analyzedAt: now,
      snapshot: { ...latest, bait },
      bait,
    }),
    { expirationTtl: 86_400 }
  );
  await env.SENTIMENT_QUEUE.send(
    { symbol, tier, reason: isStale ? 'stale' : 'delta' },
    { delaySeconds: delayIndex * 4 }
  );
  return true;
}

export default {
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    if (event.cron === '0 1 * * *') {
      ctx.waitUntil(
        (async () => {
          const cal = await runDailyCalibratorV2(env);
          await maybePromoteShadowConfig(env);
          await maybeRollbackActiveConfig(env);
          const activeConfig = await env.SENTIMENT_KV.get('config:active', 'json');
          await notifyOriginBridge(env, '/api/internal/dual-brain-sync', {
            calibratedVersion: cal?.version ?? null,
            brierScore: cal?.brierScore ?? null,
            activeConfig,
            syncedAt: Date.now(),
          });
        })()
      );
      return;
    }

    const now = Date.now();
    const minute = new Date(event.scheduledTime || now).getUTCMinutes();

    await gradeOpenSignals(env);
    await settleDueSignalsFromD1(env.DB as unknown as D1DatabaseLike, now);
    await maybeRollbackActiveConfig(env);

    const watchlist =
      minute % 30 === 0 ? await rebalanceWatchlist(env) : await getTieredWatchlist(env);

    const targets: Array<{ symbol: string; tier: 'T0' | 'T1' | 'T2' }> = [
      ...watchlist.T0.map((symbol) => ({ symbol, tier: 'T0' as const })),
      ...watchlist.T1.map((symbol) => ({ symbol, tier: 'T1' as const })),
      ...(minute % 30 === 0
        ? watchlist.T2.map((symbol) => ({ symbol, tier: 'T2' as const }))
        : []),
    ];

    let delayIdx = 0;
    for (const target of targets) {
      const enqueued = await enqueueSymbolIfChanged(
        target.symbol,
        target.tier,
        delayIdx,
        env,
        ctx,
        now
      );
      if (enqueued) delayIdx += 1;
    }
  },

  async queue(batch: MessageBatch<SentimentJob>, env: Env, ctx: ExecutionContext): Promise<void> {
    const today = new Date().toISOString().slice(0, 10);
    const totalCap = Math.max(10, Number(env.AI_DAILY_CAP || '150'));

    for (const msg of batch.messages) {
      const { symbol, tier } = msg.body;
      try {
        const tierBucket = tier === 'T0' || tier === 'T1' ? 'hot' : tier === 'T2' ? 'warm' : 'cold';
        const usedTotal = Number((await env.SENTIMENT_KV.get(`budget:${today}`)) || '0');
        const usedTier = Number((await env.SENTIMENT_KV.get(`budget:${today}:${tierBucket}`)) || '0');
        const tierCap = tierQuotaAllowance(tier, totalCap);

        if (usedTotal >= totalCap || usedTier >= tierCap) {
          msg.ack();
          continue;
        }

        let state = await env.SENTIMENT_KV.get<{
          snapshot: OriginSnapshot;
          bait?: BaitAssessment;
        }>(`state:${symbol}`, 'json');

        if (!state?.snapshot) {
          const snapshot = await fetchMarketSnapshot(symbol, env);
          const bait = await evaluateWhaleBaitRisk(
            {
              symbol,
              regime: snapshot.regime,
              price: snapshot.price,
              change24hPct: snapshot.change24hPct,
              whaleNetFlowUsd: snapshot.whaleNetFlowUsd,
              upperWickRatio: snapshot.upperWickRatio,
              lowerWickRatio: snapshot.lowerWickRatio,
              fibLevels: snapshot.fibLevels,
            },
            env
          );
          state = { snapshot: { ...snapshot, bait }, bait };
          await env.SENTIMENT_KV.put(
            `state:${symbol}`,
            JSON.stringify({
              price: snapshot.price,
              lastWhaleTx: snapshot.lastWhaleTx,
              analyzedAt: Date.now(),
              snapshot: state.snapshot,
              bait,
            }),
            { expirationTtl: 86_400 }
          );
        }

        const fibResult = await generateSentimentJSON(symbol, state.snapshot, {
          DB: env.DB,
          SENTIMENT_KV: env.SENTIMENT_KV,
          LLM_API_URL: env.PRIMARY_LLM_URL,
          LLM_API_KEY: env.PRIMARY_LLM_KEY,
          LLM_MODEL: env.PRIMARY_LLM_MODEL,
          FALLBACK_LLM_URL: env.FALLBACK_LLM_URL,
          FALLBACK_LLM_KEY: env.FALLBACK_LLM_KEY,
          FALLBACK_LLM_MODEL: env.FALLBACK_LLM_MODEL,
        });

        const orchestrated = await orchestrateAltcoinSentiment(
          symbol,
          {
            regime: state.snapshot.regime,
            price: state.snapshot.price,
            whaleNetFlowUsd: state.snapshot.whaleNetFlowUsd,
            fibLevels: state.snapshot.fibLevels,
            bias: fibResult.bias,
            fibAnchor: fibResult.fibAnchor,
            bait: state.bait ?? null,
          },
          env
        );

        const combined = {
          ...fibResult,
          tier,
          bait: state.bait ?? null,
          sentiment: orchestrated.data,
          providerUsed: orchestrated.providerUsed,
          latencyMs: orchestrated.latencyMs,
          totalTokens: orchestrated.totalTokens,
          generatedAt: Date.now(),
        };

        await Promise.all([
          env.SENTIMENT_KV.put(`budget:${today}`, String(usedTotal + 2), { expirationTtl: 172_800 }),
          env.SENTIMENT_KV.put(`budget:${today}:${tierBucket}`, String(usedTier + 2), {
            expirationTtl: 172_800,
          }),
          env.SENTIMENT_KV.put(`sentiment:${symbol}`, JSON.stringify(combined), {
            expirationTtl: 21_600,
          }),
        ]);

        if (fibResult.signalState === 'ACTIVE_SETUP') {
          ctx.waitUntil(
            notifyOriginBridge(env, '/api/internal/alerts', {
              type: 'active_setup',
              symbol,
              setup: combined,
            })
          );
        }

        msg.ack();
      } catch {
        msg.retry({ delaySeconds: 30 });
      } finally {
        await env.SENTIMENT_KV.delete(`lock:${symbol}`);
      }
    }
  },

  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/metrics' && request.method === 'GET') {
      return getPublicMetricsResponse(request, env);
    }

    if (url.pathname === '/api/analytics/calibration-report' && request.method === 'GET') {
      try {
        return await handleCalibrationReportRequest(env.DB as unknown as D1DatabaseLike);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to load calibration report';
        return new Response(
          JSON.stringify({
            mode: 'read-only-research-analytics',
            error: message,
          }),
          {
            status: 500,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
          }
        );
      }
    }

    if (url.pathname === '/api/watchlist/tiered' && request.method === 'GET') {
      const watchlist = await getTieredWatchlist(env);
      return Response.json(watchlist, {
        headers: { 'cache-control': 'public, max-age=60, s-maxage=300' },
      });
    }

    const baitMatch = url.pathname.match(/^\/api\/bait-risk\/([A-Za-z0-9-]{2,12})$/);
    if (baitMatch && request.method === 'GET') {
      return handleBaitRiskRequest(baitMatch[1], env);
    }

    const sentMatch = url.pathname.match(/^\/api\/sentiment\/([A-Za-z0-9-]{2,12})$/);
    if (sentMatch && request.method === 'GET') {
      const symbol = sentMatch[1].toUpperCase();
      if (!isSupportedWatchlistSymbol(symbol)) {
        return Response.json({ error: 'Invalid symbol format' }, { status: 400 });
      }
      ctx.waitUntil(recordTokenView(request, symbol, env));

      const cached = await env.SENTIMENT_KV.get(`sentiment:${symbol}`);
      if (!cached) {
        const locked = await env.SENTIMENT_KV.get(`lock:${symbol}`);
        if (!locked) {
          ctx.waitUntil(
            (async () => {
              await env.SENTIMENT_KV.put(`lock:${symbol}`, '1', {
                expirationTtl: ON_DEMAND_COOLDOWN_TTL,
              });
              await env.SENTIMENT_QUEUE.send({ symbol, tier: 'T3', reason: 'on_demand' });
            })()
          );
        }
        return Response.json({ symbol, status: 'pending', tier: 'T3' }, { status: 202 });
      }
      return new Response(cached, {
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=60, s-maxage=180',
        },
      });
    }

    return new Response('Not Found', { status: 404 });
  },
};
