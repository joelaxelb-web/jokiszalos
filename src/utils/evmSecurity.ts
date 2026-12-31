export interface EvmTopHolder {
  address: string;
  balance: number;
  pct: number;
  isContract: boolean;
  isLocked: boolean;
  tag: string;
}

export interface EvmTokenSecurityResult {
  verified: boolean;
  chainId: string;
  numericChainId: string;
  address: string;
  isHoneypot: boolean;
  buyTaxPct: number | null;
  sellTaxPct: number | null;
  isMintable: boolean;
  isProxy: boolean;
  isOpenSource: boolean;
  canTakeBackOwnership: boolean;
  hasBlacklist: boolean;
  cannotSellAll: boolean;
  top10HoldersPct: number | null;
  holderCount: number | null;
  creatorAddress?: string | null;
  creatorPercent?: number | null;
  topHolders: EvmTopHolder[];
  source: 'GoPlus' | 'Honeypot.is';
  checkedAt: number;
}

const CHAIN_TO_GOPLUS_ID: Record<string, string> = {
  ethereum: '1',
  eth: '1',
  bsc: '56',
  bnb: '56',
  polygon: '137',
  arbitrum: '42161',
  optimism: '10',
  avalanche: '43114',
  base: '8453',
  linea: '59144',
  blast: '81457',
  zksync: '324',
  cronos: '25',
  sonic: '146',
  berachain: '80094',
  unichain: '130',
};

const evmSecurityCache = new Map<string, { data: EvmTokenSecurityResult | null; ts: number }>();
const EVM_SECURITY_TTL_MS = 180_000;
const EVM_SECURITY_MISS_TTL_MS = 45_000;

export function getGoPlusChainId(chainId?: string): string | null {
  const norm = (chainId || '').trim().toLowerCase();
  return CHAIN_TO_GOPLUS_ID[norm] ?? null;
}

export function isValidEvmAddress(addr?: string): boolean {
  return Boolean(addr && /^0x[a-fA-F0-9]{40}$/.test(addr.trim()));
}

function parseTaxPct(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  // GoPlus returns decimal ratios like "0.03" for 3%, or "1" for 100%
  const pct = num <= 1 ? num * 100 : num;
  return Number(Math.min(100, Math.max(0, pct)).toFixed(1));
}

function parseGoPlusEntry(
  raw: Record<string, unknown>,
  chainId: string,
  numericChainId: string,
  address: string
): EvmTokenSecurityResult {
  const isHoneypot = String(raw.is_honeypot ?? '0') === '1';
  const cannotSellAll = String(raw.cannot_sell_all ?? '0') === '1';
  const isMintable = String(raw.is_mintable ?? '0') === '1';
  const isProxy = String(raw.is_proxy ?? '0') === '1';
  const isOpenSource = String(raw.is_open_source ?? '1') !== '0';
  const canTakeBackOwnership = String(raw.can_take_back_ownership ?? '0') === '1';
  const hasBlacklist = String(raw.is_blacklisted ?? '0') === '1';
  const buyTaxPct = parseTaxPct(raw.buy_tax);
  const sellTaxPct = parseTaxPct(raw.sell_tax);

  let top10HoldersPct: number | null = null;
  const topHolders: EvmTopHolder[] = [];
  if (Array.isArray(raw.holders) && raw.holders.length > 0) {
    let sum = 0;
    let validCount = 0;
    for (const h of raw.holders.slice(0, 15)) {
      const rec = h as {
        address?: string;
        balance?: string | number;
        percent?: string | number;
        is_contract?: number;
        is_locked?: number;
        tag?: string;
      };
      const holderAddr = typeof rec?.address === 'string' ? rec.address.trim() : '';
      const balNum = Number(rec?.balance ?? 0);
      const pctRaw = Number(rec?.percent ?? NaN);
      const pct = Number.isFinite(pctRaw) && pctRaw >= 0 ? (pctRaw <= 1 ? pctRaw * 100 : pctRaw) : 0;
      if (holderAddr) {
        topHolders.push({
          address: holderAddr,
          balance: Number.isFinite(balNum) && balNum >= 0 ? balNum : 0,
          pct: Number(Math.min(100, Math.max(0, pct)).toFixed(3)),
          isContract: Number(rec?.is_contract ?? 0) === 1,
          isLocked: Number(rec?.is_locked ?? 0) === 1,
          tag: typeof rec?.tag === 'string' ? rec.tag.trim() : '',
        });
      }
      if (validCount < 10 && rec?.is_locked !== 1 && Number.isFinite(pctRaw) && pctRaw >= 0) {
        sum += pct;
        validCount += 1;
      }
    }
    if (validCount > 0) {
      top10HoldersPct = Number(Math.min(100, Math.max(0, sum)).toFixed(1));
    }
  }

  const creatorAddress =
    typeof raw.creator_address === 'string' && raw.creator_address.trim()
      ? raw.creator_address.trim()
      : null;
  const creatorPctRaw = Number(raw.creator_percent ?? NaN);
  const creatorPercent =
    Number.isFinite(creatorPctRaw) && creatorPctRaw >= 0
      ? Number(Math.min(100, creatorPctRaw <= 1 ? creatorPctRaw * 100 : creatorPctRaw).toFixed(2))
      : null;

  const rawHolders = Number(raw.holder_count ?? NaN);
  const holderCount = Number.isFinite(rawHolders) && rawHolders > 0 ? Math.round(rawHolders) : null;

  return {
    verified: true,
    chainId,
    numericChainId,
    address: address.toLowerCase(),
    isHoneypot: isHoneypot || cannotSellAll,
    buyTaxPct,
    sellTaxPct,
    isMintable,
    isProxy,
    isOpenSource,
    canTakeBackOwnership,
    hasBlacklist,
    cannotSellAll,
    top10HoldersPct,
    holderCount,
    creatorAddress,
    creatorPercent,
    topHolders,
    source: 'GoPlus',
    checkedAt: Date.now(),
  };
}

export async function fetchEvmTokenSecurity(
  chainId: string | undefined,
  address: string,
  fetchImpl: typeof fetch = fetch
): Promise<EvmTokenSecurityResult | null> {
  if (!isValidEvmAddress(address)) return null;
  const numericChainId = getGoPlusChainId(chainId);
  if (!numericChainId) return null;

  const lowerAddr = address.trim().toLowerCase();
  const cacheKey = `${numericChainId}:${lowerAddr}`;
  const cached = evmSecurityCache.get(cacheKey);
  if (cached) {
    const ttl = cached.data ? EVM_SECURITY_TTL_MS : EVM_SECURITY_MISS_TTL_MS;
    if (Date.now() - cached.ts < ttl) {
      return cached.data;
    }
  }

  // Primary: GoPlus Token Security API (supports ETH, BSC, Base, Arbitrum, Polygon, Avalanche, Optimism, Linea, Blast)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetchImpl(
      `https://api.gopluslabs.io/api/v1/token_security/${encodeURIComponent(numericChainId)}?contract_addresses=${encodeURIComponent(lowerAddr)}`,
      { headers: { Accept: 'application/json' }, signal: controller.signal }
    );
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json().catch(() => ({}))) as {
        code?: number;
        result?: Record<string, Record<string, unknown>>;
      };
      const entry = json?.result?.[lowerAddr];
      if (json?.code === 1 && entry && typeof entry === 'object' && Object.keys(entry).length > 0) {
        const parsed = parseGoPlusEntry(entry, (chainId || 'ethereum').toLowerCase(), numericChainId, lowerAddr);
        evmSecurityCache.set(cacheKey, { data: parsed, ts: Date.now() });
        return parsed;
      }
    }
  } catch {
    // Fall through to Honeypot.is backup on supported chains
  }

  // Secondary fallback: Honeypot.is v2 (ETH, BSC, Base)
  if (numericChainId === '1' || numericChainId === '56' || numericChainId === '8453') {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const res = await fetchImpl(
        `https://api.honeypot.is/v2/IsHoneypot?address=${encodeURIComponent(lowerAddr)}&chainID=${encodeURIComponent(numericChainId)}`,
        { headers: { Accept: 'application/json' }, signal: controller.signal }
      );
      clearTimeout(timer);
      if (res.ok) {
        const json = (await res.json().catch(() => ({}))) as {
          honeypotResult?: { isHoneypot?: boolean };
          simulationResult?: { buyTax?: number; sellTax?: number };
          holderAnalysis?: { holders?: string; failed?: string };
        };
        if (json?.honeypotResult) {
          const buyTax =
            typeof json.simulationResult?.buyTax === 'number'
              ? Number(Math.max(0, Math.min(100, json.simulationResult.buyTax)).toFixed(1))
              : null;
          const sellTax =
            typeof json.simulationResult?.sellTax === 'number'
              ? Number(Math.max(0, Math.min(100, json.simulationResult.sellTax)).toFixed(1))
              : null;
          const holderNum = Number(json.holderAnalysis?.holders ?? NaN);
          const parsed: EvmTokenSecurityResult = {
            verified: true,
            chainId: (chainId || 'ethereum').toLowerCase(),
            numericChainId,
            address: lowerAddr,
            isHoneypot: Boolean(json.honeypotResult.isHoneypot),
            buyTaxPct: buyTax,
            sellTaxPct: sellTax,
            isMintable: false,
            isProxy: false,
            isOpenSource: true,
            canTakeBackOwnership: false,
            hasBlacklist: false,
            cannotSellAll: Boolean(json.honeypotResult.isHoneypot),
            top10HoldersPct: null,
            holderCount: Number.isFinite(holderNum) && holderNum > 0 ? Math.round(holderNum) : null,
            topHolders: [],
            source: 'Honeypot.is',
            checkedAt: Date.now(),
          };
          evmSecurityCache.set(cacheKey, { data: parsed, ts: Date.now() });
          return parsed;
        }
      }
    } catch {
      // Ignore fallback error
    }
  }

  evmSecurityCache.set(cacheKey, { data: null, ts: Date.now() });
  return null;
}

export async function prefetchEvmTokenSecurityBatch(
  tokens: Array<{ chainId?: string; mint: string }>,
  fetchImpl: typeof fetch = fetch
): Promise<Map<string, EvmTokenSecurityResult>> {
  const out = new Map<string, EvmTokenSecurityResult>();
  const byChain = new Map<string, { chainLabel: string; addrs: string[] }>();

  for (const t of tokens) {
    if (!isValidEvmAddress(t.mint)) continue;
    const numericId = getGoPlusChainId(t.chainId);
    if (!numericId) continue;
    const lowerAddr = t.mint.trim().toLowerCase();
    const cacheKey = `${numericId}:${lowerAddr}`;
    const cached = evmSecurityCache.get(cacheKey);
    if (cached && cached.data && Date.now() - cached.ts < EVM_SECURITY_TTL_MS) {
      out.set(cacheKey, cached.data);
      continue;
    }
    let group = byChain.get(numericId);
    if (!group) {
      group = { chainLabel: (t.chainId || 'ethereum').toLowerCase(), addrs: [] };
      byChain.set(numericId, group);
    }
    if (!group.addrs.includes(lowerAddr) && group.addrs.length < 15) {
      group.addrs.push(lowerAddr);
    }
  }

  await Promise.allSettled(
    Array.from(byChain.entries()).map(async ([numericChainId, group]) => {
      if (group.addrs.length === 0) return;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);
        const res = await fetchImpl(
          `https://api.gopluslabs.io/api/v1/token_security/${encodeURIComponent(numericChainId)}?contract_addresses=${encodeURIComponent(group.addrs.join(','))}`,
          { headers: { Accept: 'application/json' }, signal: controller.signal }
        );
        clearTimeout(timer);
        if (!res.ok) return;
        const json = (await res.json().catch(() => ({}))) as {
          code?: number;
          result?: Record<string, Record<string, unknown>>;
        };
        if (json?.code !== 1 || !json.result) return;
        for (const addr of group.addrs) {
          const entry = json.result[addr];
          if (entry && typeof entry === 'object' && Object.keys(entry).length > 0) {
            const parsed = parseGoPlusEntry(entry, group.chainLabel, numericChainId, addr);
            evmSecurityCache.set(`${numericChainId}:${addr}`, { data: parsed, ts: Date.now() });
            out.set(`${numericChainId}:${addr}`, parsed);
          }
        }
      } catch {
        // Individual fallback handled in audit
      }
    })
  );

  return out;
}
