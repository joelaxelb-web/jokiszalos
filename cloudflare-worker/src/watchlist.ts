export interface WatchlistEnv {
  DB: D1Database;
  SENTIMENT_KV: KVNamespace;
}

export interface TieredWatchlist {
  T0: string[];
  T1: string[];
  T2: string[];
  updatedAt: number;
}

const HALF_LIFE_MS = 6 * 60 * 60 * 1000;
const T1_LIMIT = 12;
const T2_LIMIT = 24;
const T1_MIN_SCORE = 3;
const T2_MIN_SCORE = 1;
const CORE_SYMBOLS = ['SOL', 'ETH', 'ARB', 'SUI'];

const ALLOWED_SYMBOL_RE = /^[A-Z0-9-]{2,12}$/;

export function isSupportedWatchlistSymbol(symbol: string): boolean {
  return ALLOWED_SYMBOL_RE.test(symbol);
}

export async function recordTokenView(
  request: Request,
  rawSymbol: string,
  env: WatchlistEnv
): Promise<void> {
  const symbol = rawSymbol.toUpperCase();
  if (!isSupportedWatchlistSymbol(symbol)) return;

  const viewer =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-wallet-address') ||
    'anon';
  const bucket = Math.floor(Date.now() / (15 * 60 * 1000));
  const dedupKey = new Request(
    `https://internal.quenvora/view/${encodeURIComponent(symbol)}/${bucket}/${encodeURIComponent(viewer)}`
  );

  const cache = caches.default;
  if (await cache.match(dedupKey)) return;

  await cache.put(
    dedupKey,
    new Response('1', { headers: { 'cache-control': 'max-age=900' } })
  );

  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO token_interest (symbol, decayed_score, unique_hits_window, last_hit_at, last_decay_at)
     VALUES (?, 1.0, 1, ?, ?)
     ON CONFLICT(symbol) DO UPDATE SET
       decayed_score = decayed_score * pow(0.5, MAX(0, (? - last_decay_at)) / ?) + 1.0,
       unique_hits_window = unique_hits_window + 1,
       last_hit_at = ?,
       last_decay_at = ?`
  )
    .bind(symbol, now, now, now, HALF_LIFE_MS, now, now)
    .run();
}

export async function rebalanceWatchlist(env: WatchlistEnv): Promise<TieredWatchlist> {
  const now = Date.now();
  const { results } = await env.DB.prepare(
    `SELECT symbol, is_core, decayed_score, last_decay_at
     FROM token_interest`
  ).all<{
    symbol: string;
    is_core: number;
    decayed_score: number;
    last_decay_at: number;
  }>();

  const scored = results.map((row) => {
    const elapsed = Math.max(0, now - row.last_decay_at);
    const freshScore = row.decayed_score * Math.pow(0.5, elapsed / HALF_LIFE_MS);
    return { ...row, freshScore };
  });

  const T0 = scored.filter((r) => r.is_core === 1).map((r) => r.symbol);
  const nonCore = scored
    .filter((r) => r.is_core === 0)
    .sort((a, b) => b.freshScore - a.freshScore);

  const T1 = nonCore
    .filter((r) => r.freshScore >= T1_MIN_SCORE)
    .slice(0, T1_LIMIT)
    .map((r) => r.symbol);

  const t1Set = new Set(T1);
  const T2 = nonCore
    .filter((r) => !t1Set.has(r.symbol) && r.freshScore >= T2_MIN_SCORE)
    .slice(0, T2_LIMIT)
    .map((r) => r.symbol);

  const t2Set = new Set(T2);
  const updates = scored.map((r) => {
    const tier = r.is_core
      ? 'T0'
      : t1Set.has(r.symbol)
      ? 'T1'
      : t2Set.has(r.symbol)
      ? 'T2'
      : 'T3';
    return env.DB.prepare(
      `UPDATE token_interest
       SET decayed_score = ?, tier = ?, unique_hits_window = 0, last_decay_at = ?
       WHERE symbol = ?`
    ).bind(r.freshScore, tier, now, r.symbol);
  });

  if (updates.length > 0) await env.DB.batch(updates);

  const snapshot: TieredWatchlist = {
    T0: T0.length > 0 ? T0 : CORE_SYMBOLS,
    T1,
    T2,
    updatedAt: now,
  };
  await env.SENTIMENT_KV.put('watchlist:tiered', JSON.stringify(snapshot), {
    expirationTtl: 3600,
  });
  return snapshot;
}

export async function getTieredWatchlist(env: WatchlistEnv): Promise<TieredWatchlist> {
  const cached = await env.SENTIMENT_KV.get<TieredWatchlist>('watchlist:tiered', 'json');
  if (cached && Array.isArray(cached.T0)) return cached;
  return { T0: CORE_SYMBOLS, T1: [], T2: [], updatedAt: Date.now() };
}
