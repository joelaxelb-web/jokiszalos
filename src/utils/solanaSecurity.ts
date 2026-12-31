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

export interface SolanaTopHolder {
  owner: string;
  tokenAccount: string;
  uiAmount: number;
  pct: number;
  insider: boolean;
}

export interface SolanaTopHoldersReport {
  holders: SolanaTopHolder[];
  top10ConcentrationPct: number | null;
  totalSupplyUi: number | null;
  creator: string | null;
  mintAuthorityRenounced: boolean | null;
  freezeAuthorityDisabled: boolean | null;
}

const fullReportCache = new Map<string, { data: SolanaTopHoldersReport | null; ts: number }>();
const fullReportInFlight = new Map<string, Promise<SolanaTopHoldersReport | null>>();

export async function fetchSolanaTopHoldersFromRugCheck(
  mint: string,
  fetchImpl: typeof fetch = fetch
): Promise<SolanaTopHoldersReport | null> {
  const clean = (mint || '').trim();
  if (!isValidSolanaMint(clean)) return null;

  const now = Date.now();
  const cached = fullReportCache.get(clean);
  if (cached) {
    const ttl = cached.data ? 120_000 : 45_000;
    if (now - cached.ts < ttl) {
      return cached.data;
    }
  }

  const pending = fullReportInFlight.get(clean);
  if (pending) return pending;

  const runner = (async (): Promise<SolanaTopHoldersReport | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const resp = await fetchImpl(
        `https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(clean)}/report`,
        {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        }
      );
      clearTimeout(timer);
      if (!resp.ok) {
        fullReportCache.set(clean, { data: null, ts: Date.now() });
        return null;
      }
      const json = (await resp.json().catch(() => null)) as {
        creator?: string | null;
        token?: {
          supply?: number;
          decimals?: number;
          mintAuthority?: string | null;
          freezeAuthority?: string | null;
        };
        topHolders?: Array<{
          address?: string;
          owner?: string;
          uiAmount?: number;
          pct?: number;
          insider?: boolean;
        }>;
      } | null;

      if (!json || typeof json !== 'object') {
        fullReportCache.set(clean, { data: null, ts: Date.now() });
        return null;
      }

      const holders: SolanaTopHolder[] = [];
      for (const h of Array.isArray(json.topHolders) ? json.topHolders.slice(0, 15) : []) {
        const owner = typeof h?.owner === 'string' && h.owner.trim() ? h.owner.trim() : '';
        const tokenAccount = typeof h?.address === 'string' ? h.address.trim() : '';
        const uiAmount = Number(h?.uiAmount ?? 0);
        const pct = Number(h?.pct ?? 0);
        if (!owner || (!Number.isFinite(uiAmount) && !Number.isFinite(pct))) continue;
        holders.push({
          owner,
          tokenAccount,
          uiAmount: Number.isFinite(uiAmount) && uiAmount > 0 ? uiAmount : 0,
          pct: Number.isFinite(pct) && pct > 0 ? Number(Math.min(100, pct).toFixed(3)) : 0,
          insider: Boolean(h?.insider),
        });
      }

      const top10Sum = holders.slice(0, 10).reduce((s, h) => s + (h.pct || 0), 0);
      const decimals = Number(json.token?.decimals ?? 0);
      const rawSupply = Number(json.token?.supply ?? 0);
      const totalSupplyUi =
        Number.isFinite(rawSupply) && rawSupply > 0 && Number.isFinite(decimals) && decimals >= 0
          ? rawSupply / Math.pow(10, decimals)
          : null;

      const report: SolanaTopHoldersReport = {
        holders,
        top10ConcentrationPct: holders.length > 0 ? Number(Math.min(100, top10Sum).toFixed(1)) : null,
        totalSupplyUi,
        creator: typeof json.creator === 'string' && json.creator.trim() ? json.creator.trim() : null,
        mintAuthorityRenounced:
          json.token && 'mintAuthority' in json.token ? json.token.mintAuthority === null : null,
        freezeAuthorityDisabled:
          json.token && 'freezeAuthority' in json.token ? json.token.freezeAuthority === null : null,
      };
      fullReportCache.set(clean, { data: report, ts: Date.now() });
      return report;
    } catch {
      clearTimeout(timer);
      fullReportCache.set(clean, { data: null, ts: Date.now() });
      return null;
    } finally {
      fullReportInFlight.delete(clean);
    }
  })();

  fullReportInFlight.set(clean, runner);
  return runner;
}
