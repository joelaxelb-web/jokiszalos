export interface SolanaRugCheckRisk {
  name?: string;
  level?: string;
  value?: string;
  description?: string;
  score?: number;
}

export interface SolanaRugCheckResult {
  verified: boolean;
  lpLockedPct: number | null;
  score: number | null;
  scoreNormalised: number | null;
  hasDangerRisk: boolean;
  deployerRisk: boolean;
  mutableMetadata: boolean;
  lpUnlockedWarn: boolean;
  risksSummary: string[];
  source: 'rugcheck';
}

const HIT_TTL_MS = 180_000;
const MISS_TTL_MS = 45_000;

const cache = new Map<string, { data: SolanaRugCheckResult | null; ts: number }>();
const inFlight = new Map<string, Promise<SolanaRugCheckResult | null>>();

function isValidSolanaMint(mint: string): boolean {
  return typeof mint === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint.trim());
}

export async function fetchSolanaRugCheckSecurity(
  mint: string,
  fetchImpl: typeof fetch = fetch
): Promise<SolanaRugCheckResult | null> {
  const clean = (mint || '').trim();
  if (!isValidSolanaMint(clean)) return null;

  const now = Date.now();
  const cached = cache.get(clean);
  if (cached) {
    const ttl = cached.data ? HIT_TTL_MS : MISS_TTL_MS;
    if (now - cached.ts < ttl) {
      return cached.data;
    }
  }

  const pending = inFlight.get(clean);
  if (pending) return pending;

  const runner = (async (): Promise<SolanaRugCheckResult | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const resp = await fetchImpl(
        `https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(clean)}/report/summary`,
        {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        }
      );
      clearTimeout(timer);
      if (!resp.ok) {
        cache.set(clean, { data: null, ts: Date.now() });
        return null;
      }
      const json = (await resp.json().catch(() => null)) as {
        score?: number;
        score_normalised?: number;
        lpLockedPct?: number;
        risks?: SolanaRugCheckRisk[];
      } | null;

      if (!json || typeof json !== 'object') {
        cache.set(clean, { data: null, ts: Date.now() });
        return null;
      }

      const risks = Array.isArray(json.risks) ? json.risks : [];
      const hasDangerRisk = risks.some(
        (r) => String(r.level || '').toLowerCase() === 'danger'
      );
      const deployerRisk = risks.some((r) => {
        const text = `${r.name || ''} ${r.description || ''}`.toLowerCase();
        const level = String(r.level || '').toLowerCase();
        return (
          (level === 'danger' || level === 'warn') &&
          (text.includes('creator') ||
            text.includes('deployer') ||
            text.includes('rug history') ||
            text.includes('insider') ||
            text.includes('mint authority'))
        );
      });
      const mutableMetadata = risks.some((r) =>
        String(r.name || '').toLowerCase().includes('mutable metadata')
      );
      const lpUnlockedWarn = risks.some((r) => {
        const nm = String(r.name || '').toLowerCase();
        return nm.includes('lp unlocked') || nm.includes('liquidity unlocked');
      });
      const lpLockedPct =
        typeof json.lpLockedPct === 'number' && Number.isFinite(json.lpLockedPct)
          ? Number(Math.min(100, Math.max(0, json.lpLockedPct)).toFixed(1))
          : null;

      const risksSummary = risks
        .slice(0, 3)
        .map((r) => String(r.name || '').trim())
        .filter(Boolean);

      const result: SolanaRugCheckResult = {
        verified: true,
        lpLockedPct,
        score: typeof json.score === 'number' ? Math.round(json.score) : null,
        scoreNormalised:
          typeof json.score_normalised === 'number' ? Math.round(json.score_normalised) : null,
        hasDangerRisk,
        deployerRisk,
        mutableMetadata,
        lpUnlockedWarn,
        risksSummary,
        source: 'rugcheck',
      };
      cache.set(clean, { data: result, ts: Date.now() });
      return result;
    } catch {
      clearTimeout(timer);
      cache.set(clean, { data: null, ts: Date.now() });
      return null;
    } finally {
      inFlight.delete(clean);
    }
  })();

  inFlight.set(clean, runner);
  return runner;
}

export async function prefetchSolanaRugCheckBatch(
  mints: string[],
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  const unique = Array.from(new Set(mints.filter(isValidSolanaMint))).slice(0, 12);
  if (unique.length === 0) return;

  let cursor = 0;
  const workers = Array.from({ length: Math.min(3, unique.length) }, async () => {
    while (cursor < unique.length) {
      const idx = cursor++;
      const mint = unique[idx];
      if (!mint) continue;
      await fetchSolanaRugCheckSecurity(mint, fetchImpl).catch(() => null);
    }
  });
  await Promise.allSettled(workers);
}
