import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  BarChart2,
  Bookmark,
  CheckCircle2,
  Droplets,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import type {
  AntiRugAuditCandidate,
  PumpFunChainId,
  SolanaTokenMarket,
  TokenTopWhaleHolder,
  TokenTopWhalesResponse,
} from '../types/solana';
import {
  buildChainDexTradeUrl,
  buildChainExplorerAccountUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainDexLabel,
  getChainExplorerLabel,
  getPumpFunChainMeta,
  shortenAddress,
} from '../utils/solanaWallet';

interface MintAuditPayload {
  mint: string;
  mintAuthorityRenounced: boolean;
  freezeAuthorityDisabled: boolean;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  decimals: number;
  supplyUi: number;
  tokenProgram?: string;
  checkedAt: string;
}

interface TokenRiskAssessmentModalProps {
  token: SolanaTokenMarket | null;
  initialRiskHint?: {
    score: number;
    riskLevel: AntiRugAuditCandidate['rugRiskLevel'];
    reasons: string[];
  };
  initialWhales?: TokenTopWhaleHolder[];
  isWatched: boolean;
  onClose: () => void;
  onOpenChart: (token: SolanaTokenMarket) => void;
  onAnalyzeSentiment: (token: SolanaTokenMarket) => void;
  onToggleWatchlist: (mint: string) => void;
}

interface FactorBreakdown {
  key: 'liquidity' | 'rugpull' | 'concentration';
  label: string;
  weightPct: number;
  riskScore: number;
  statusLabel: 'Low Risk' | 'Medium Risk' | 'High Risk';
  headlineMetric: string;
  findings: string[];
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function getRiskTier(riskScore: number): {
  label: 'Low Risk' | 'Medium Risk' | 'High Risk';
  textClass: string;
  barClass: string;
  borderClass: string;
  bgClass: string;
} {
  if (riskScore <= 34) {
    return {
      label: 'Low Risk',
      textClass: 'text-[#2DE2B1]',
      barClass: 'bg-[#2DE2B1]',
      borderClass: 'border-[#2DE2B1]/35',
      bgClass: 'bg-[#2DE2B1]/10',
    };
  }
  if (riskScore <= 64) {
    return {
      label: 'Medium Risk',
      textClass: 'text-amber-300',
      barClass: 'bg-amber-400',
      borderClass: 'border-amber-500/35',
      bgClass: 'bg-amber-500/10',
    };
  }
  return {
    label: 'High Risk',
    textClass: 'text-rose-400',
    barClass: 'bg-rose-500',
    borderClass: 'border-rose-500/40',
    bgClass: 'bg-rose-500/10',
  };
}

function formatAgeText(pairCreatedAt?: number): string {
  if (!pairCreatedAt || !Number.isFinite(pairCreatedAt)) return 'Pool age not recorded';
  const diffMin = Math.max(1, Math.round((Date.now() - pairCreatedAt) / 60_000));
  if (diffMin < 60) return `${diffMin}m`;
  const hours = Math.floor(diffMin / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

interface HolderConcentrationMeta {
  top10ConcentrationPct: number | null;
  holderCount: number | null;
  holderSource: 'goplus' | 'rugcheck' | 'solana_rpc' | 'pool_trades' | 'mixed' | null;
}

interface RiskModalCacheEntry {
  mintAudit: MintAuditPayload | null;
  antiRugCandidate: AntiRugAuditCandidate | null;
  whales: TokenTopWhaleHolder[];
  holderMeta: HolderConcentrationMeta;
  ts: number;
}

const riskModalCache = new Map<string, RiskModalCacheEntry>();

function formatCompactTokenAmt(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  if (value >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (value >= 1e3) return `${(value / 1e3).toFixed(1)}K`;
  if (value >= 1) return value.toFixed(2);
  return value.toFixed(4);
}

function formatHolderSourceLabel(
  source: HolderConcentrationMeta['holderSource']
): string {
  switch (source) {
    case 'goplus':
      return 'GoPlus On-Chain';
    case 'rugcheck':
      return 'RugCheck On-Chain';
    case 'solana_rpc':
      return 'Solana RPC';
    case 'mixed':
      return 'On-Chain + Pool';
    case 'pool_trades':
      return 'Pool Trades';
    default:
      return 'Scanning';
  }
}

export const TokenRiskAssessmentModal: React.FC<TokenRiskAssessmentModalProps> = ({
  token,
  initialRiskHint,
  initialWhales,
  isWatched,
  onClose,
  onOpenChart,
  onAnalyzeSentiment,
  onToggleWatchlist,
}) => {
  const cacheKey = token
    ? `${getPumpFunChainMeta(token.chainId, token.mint).id}:${token.mint.toLowerCase()}`
    : '';
  const cachedEntry = cacheKey ? riskModalCache.get(cacheKey) : undefined;

  const [mintAudit, setMintAudit] = useState<MintAuditPayload | null>(
    cachedEntry?.mintAudit ?? null
  );
  const [antiRugCandidate, setAntiRugCandidate] = useState<AntiRugAuditCandidate | null>(
    cachedEntry?.antiRugCandidate ?? null
  );
  const [whales, setWhales] = useState<TokenTopWhaleHolder[]>(
    cachedEntry?.whales.length ? cachedEntry.whales : initialWhales ?? []
  );
  const [holderMeta, setHolderMeta] = useState<HolderConcentrationMeta>(
    cachedEntry?.holderMeta ?? {
      top10ConcentrationPct: null,
      holderCount: null,
      holderSource: null,
    }
  );
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if (!token) return;
    const hit = riskModalCache.get(
      `${getPumpFunChainMeta(token.chainId, token.mint).id}:${token.mint.toLowerCase()}`
    );
    if (hit) {
      setMintAudit(hit.mintAudit);
      setAntiRugCandidate(hit.antiRugCandidate);
      setWhales(hit.whales.length > 0 ? hit.whales : initialWhales ?? []);
      setHolderMeta(hit.holderMeta);
    } else {
      setMintAudit(null);
      setAntiRugCandidate(null);
      setWhales(initialWhales ?? []);
      setHolderMeta({
        top10ConcentrationPct: null,
        holderCount: null,
        holderSource: null,
      });
    }
  }, [token?.mint, token?.chainId, initialWhales]);

  useEffect(() => {
    if (!token) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [token, onClose]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const { signal } = controller;
    const chainId = getPumpFunChainMeta(token.chainId, token.mint).id;
    const isSolana = chainId === 'solana';
    const key = `${chainId}:${token.mint.toLowerCase()}`;
    const existing = riskModalCache.get(key);
    const isManualRefresh = refreshTick > 0;

    setLoadingAudit(true);
    setAuditError(null);

    const runAudits = async () => {
      const whaleParams = new URLSearchParams();
      if (token.pairAddress) whaleParams.set('pairAddress', token.pairAddress);
      if (token.priceUsd > 0) whaleParams.set('priceUsd', String(token.priceUsd));
      if (chainId) whaleParams.set('chain', String(chainId));
      if (isManualRefresh) whaleParams.set('refresh', '1');

      let nextMintAudit: MintAuditPayload | null = existing?.mintAudit ?? null;
      let nextAntiRug: AntiRugAuditCandidate | null = existing?.antiRugCandidate ?? null;
      let nextWhales: TokenTopWhaleHolder[] = existing?.whales ?? initialWhales ?? [];
      let nextMeta: HolderConcentrationMeta = existing?.holderMeta ?? {
        top10ConcentrationPct: null,
        holderCount: null,
        holderSource: null,
      };

      const tasks: Promise<void>[] = [
        fetch(
          `/api/solana/token/${encodeURIComponent(token.mint)}/top-whales?${whaleParams.toString()}`,
          {
            signal,
            headers: { Accept: 'application/json' },
          }
        )
          .then(async (res) => {
            if (!res.ok) return;
            const data = (await res.json()) as TokenTopWhalesResponse;
            if (signal.aborted) return;
            if (Array.isArray(data?.whales) && data.whales.length > 0) {
              nextWhales = data.whales;
              setWhales(data.whales);
            }
            nextMeta = {
              top10ConcentrationPct:
                typeof data?.top10ConcentrationPct === 'number'
                  ? data.top10ConcentrationPct
                  : nextMeta.top10ConcentrationPct,
              holderCount:
                typeof data?.holderCount === 'number'
                  ? data.holderCount
                  : nextMeta.holderCount,
              holderSource: data?.holderSource ?? nextMeta.holderSource,
            };
            setHolderMeta(nextMeta);
          })
          .catch(() => {
            // Keep existing/initialWhales on transient lookup failure
          }),
      ];

      if (isSolana) {
        tasks.push(
          fetch(`/api/solana/mint-audit/${encodeURIComponent(token.mint)}`, {
            signal,
            headers: { Accept: 'application/json' },
          })
            .then(async (res) => {
              if (!res.ok) return;
              const data = (await res.json()) as MintAuditPayload;
              if (!signal.aborted && data?.mint) {
                nextMintAudit = data;
                setMintAudit(data);
              }
            })
            .catch(() => {
              // Non-blocking fallback to token metrics
            }),
          fetch(`/api/solana/antirug-inspect/${encodeURIComponent(token.mint)}`, {
            signal,
            headers: { Accept: 'application/json' },
          })
            .then(async (res) => {
              if (!res.ok) return;
              const data = (await res.json()) as { candidate?: AntiRugAuditCandidate };
              if (!signal.aborted && data?.candidate) {
                nextAntiRug = data.candidate;
                setAntiRugCandidate(data.candidate);
              }
            })
            .catch(() => {
              // Non-blocking fallback
            })
        );
      }

      try {
        await Promise.allSettled(tasks);
        if (!signal.aborted) {
          riskModalCache.set(key, {
            mintAudit: nextMintAudit,
            antiRugCandidate: nextAntiRug,
            whales: nextWhales,
            holderMeta: nextMeta,
            ts: Date.now(),
          });
        }
      } catch (err) {
        if (!signal.aborted) {
          setAuditError(
            err instanceof Error ? err.message : 'Some on-chain audit data is unavailable.'
          );
        }
      } finally {
        if (!signal.aborted) {
          setLoadingAudit(false);
        }
      }
    };

    void runAudits();
    return () => controller.abort();
  }, [token, refreshTick]);

  const assessment = useMemo(() => {
    if (!token) return null;

    const liq = Math.max(0, Number(token.liquidityUsd) || 0);
    const mcap = Math.max(0, Number(token.marketCap || token.fdv) || 0);
    const vol24h = Math.max(0, Number(token.volume24h) || 0);
    const mcapToLiq = liq > 0 && mcap > 0 ? mcap / liq : 0;
    const turnover = liq > 0 ? vol24h / liq : 0;

    // 1. Liquidity Risk (35% weight) — higher score = higher risk
    let liqRisk = 18;
    const liqFindings: string[] = [];
    if (liq < 10_000) {
      liqRisk = 88;
      liqFindings.push(`Very thin liquidity (${formatCompactUsd(liq)}), extreme slippage likely.`);
    } else if (liq < 30_000) {
      liqRisk = 66;
      liqFindings.push(`Low liquidity (${formatCompactUsd(liq)}), vulnerable to large-order impact.`);
    } else if (liq < 100_000) {
      liqRisk = 40;
      liqFindings.push(`Moderate liquidity (${formatCompactUsd(liq)}), sufficient for standard position sizes.`);
    } else if (liq < 500_000) {
      liqRisk = 22;
      liqFindings.push(`Solid liquidity (${formatCompactUsd(liq)}) supports more stable entries and exits.`);
    } else {
      liqRisk = 12;
      liqFindings.push(`Deep liquidity (${formatCompactUsd(liq)}) dampens thin-book manipulation risk.`);
    }

    if (mcapToLiq > 25) {
      liqRisk += 14;
      liqFindings.push(`High MCap/Liquidity ratio (${mcapToLiq.toFixed(1)}x), LP depth is relatively thin.`);
    } else if (mcapToLiq > 10) {
      liqRisk += 6;
      liqFindings.push(`MCap/Liquidity ratio of ${mcapToLiq.toFixed(1)}x requires attention on exit.`);
    } else if (mcapToLiq > 0) {
      liqFindings.push(`Healthy MCap/Liquidity ratio (${mcapToLiq.toFixed(1)}x).`);
    }

    if (liq > 0 && turnover < 0.25) {
      liqRisk += 5;
      liqFindings.push(`Low 24h volume turnover (${turnover.toFixed(2)}x LP).`);
    } else if (turnover >= 1.5) {
      liqFindings.push(`Active 24h volume turnover (${turnover.toFixed(1)}x LP).`);
    }
    liqRisk = clampScore(liqRisk);

    // 2. Rugpull History & Contract Authority Risk (40% weight)
    let rugRisk = 22;
    const rugFindings: string[] = [];

    const mintRenounced =
      antiRugCandidate?.mintAuthorityRenounced ?? mintAudit?.mintAuthorityRenounced ?? null;
    const freezeDisabled =
      antiRugCandidate?.freezeAuthorityDisabled ?? mintAudit?.freezeAuthorityDisabled ?? null;

    if (mintRenounced === false) {
      rugRisk += 36;
      rugFindings.push('Mint Authority is still active — supply can be minted by the authority holder.');
    } else if (mintRenounced === true) {
      rugFindings.push('Mint Authority is renounced/disabled (no new tokens can be minted).');
    }

    if (freezeDisabled === false) {
      rugRisk += 28;
      rugFindings.push('Freeze Authority is active — holder accounts could potentially be frozen.');
    } else if (freezeDisabled === true) {
      rugFindings.push('Freeze Authority is disabled (holder balances cannot be frozen).');
    }

    if (antiRugCandidate?.devDumpDetected) {
      rugRisk += 32;
      rugFindings.push(
        antiRugCandidate.dumpWarningReason ||
          'Significant dev/whale dump pattern detected in recent transactions.'
      );
    }

    if (token.buyRatio1h < 38) {
      rugRisk += 15;
      rugFindings.push(`1h sell pressure is dominant (${(100 - token.buyRatio1h).toFixed(0)}% sell vs ${token.buyRatio1h.toFixed(0)}% buy).`);
    } else {
      rugFindings.push(`1h buy flow at ${token.buyRatio1h.toFixed(0)}% with ${token.volumeSpikeRatio.toFixed(1)}x volume spike ratio.`);
    }

    if (token.pairCreatedAt) {
      const ageHours = (Date.now() - token.pairCreatedAt) / 3_600_000;
      if (ageHours < 6) {
        rugRisk += 14;
        rugFindings.push(`Pool is very new (${formatAgeText(token.pairCreatedAt)}), rug history is not yet battle-tested.`);
      } else {
        rugFindings.push(`Pool age recorded at ${formatAgeText(token.pairCreatedAt)}.`);
      }
    }

    const hintSafety =
      antiRugCandidate?.rugSafetyScore ??
      initialRiskHint?.score ??
      (typeof token.safetyScore === 'number' ? token.safetyScore : null);
    if (hintSafety !== null) {
      const impliedRisk = clampScore(100 - hintSafety);
      rugRisk = clampScore(rugRisk * 0.65 + impliedRisk * 0.35);
    }
    const extraReasons = [
      ...(antiRugCandidate?.safetyChecks ?? []),
      ...(initialRiskHint?.reasons ?? []),
      ...(token.riskReasons ?? []),
    ];
    for (const reason of extraReasons) {
      const cleaned = reason.trim();
      if (cleaned && !rugFindings.some((f) => f.toLowerCase().includes(cleaned.toLowerCase().slice(0, 18)))) {
        rugFindings.push(cleaned);
      }
      if (rugFindings.length >= 4) break;
    }
    rugRisk = clampScore(rugRisk);

    // 3. Holder Concentration Risk (25% weight)
    let concentrationRisk = 28;
    const concFindings: string[] = [];
    const totalTrackedWhaleUsd = whales.reduce((sum, w) => sum + (Number(w.holdingUsd) || 0), 0);
    const derivedTopWhalePct =
      mcap > 0 && totalTrackedWhaleUsd > 0
        ? Math.min(100, (totalTrackedWhaleUsd / mcap) * 100)
        : null;
    const top10Pct =
      typeof holderMeta.top10ConcentrationPct === 'number'
        ? holderMeta.top10ConcentrationPct
        : typeof antiRugCandidate?.top10HoldersPct === 'number'
        ? antiRugCandidate.top10HoldersPct
        : derivedTopWhalePct;

    if (top10Pct !== null && Number.isFinite(top10Pct)) {
      if (top10Pct >= 55) {
        concentrationRisk = 86;
        concFindings.push(`High concentration: top holders/whales control ~${top10Pct.toFixed(1)}% of supply/MCap.`);
      } else if (top10Pct >= 35) {
        concentrationRisk = 58;
        concFindings.push(`Moderate-high concentration (~${top10Pct.toFixed(1)}% held by large wallets).`);
      } else if (top10Pct >= 20) {
        concentrationRisk = 34;
        concFindings.push(`Balanced distribution (~${top10Pct.toFixed(1)}% in top wallets).`);
      } else {
        concentrationRisk = 16;
        concFindings.push(`Healthy holder distribution (~${top10Pct.toFixed(1)}% in top wallets).`);
      }
    } else if (whales.length >= 3) {
      concentrationRisk = 36;
      concFindings.push(`${whales.length} active whale wallets tracked in this pool.`);
    } else if (whales.length > 0) {
      concentrationRisk = 44;
      concFindings.push(`${whales.length} large wallets tracked holding ${formatCompactUsd(totalTrackedWhaleUsd)} total.`);
    } else {
      concentrationRisk = 48;
      concFindings.push('On-chain top-10 holder distribution data is limited; monitor incoming trade sizes.');
    }

    const whaleWithBiggestHold = whales[0];
    if (whaleWithBiggestHold && whaleWithBiggestHold.holdingUsd > 0) {
      concFindings.push(
        `Top holder ${shortenAddress(whaleWithBiggestHold.walletAddress, 4)} holds ${formatCompactUsd(whaleWithBiggestHold.holdingUsd)}.`
      );
    }
    concentrationRisk = clampScore(concentrationRisk);

    const compositeRiskScore = clampScore(
      liqRisk * 0.35 + rugRisk * 0.4 + concentrationRisk * 0.25
    );
    const safetyEquivalentScore = clampScore(100 - compositeRiskScore);

    const factors: FactorBreakdown[] = [
      {
        key: 'liquidity',
        label: 'Liquidity & Pool Depth',
        weightPct: 35,
        riskScore: liqRisk,
        statusLabel: getRiskTier(liqRisk).label,
        headlineMetric: formatCompactUsd(liq),
        findings: liqFindings.slice(0, 3),
      },
      {
        key: 'rugpull',
        label: 'Rugpull History & Contract',
        weightPct: 40,
        riskScore: rugRisk,
        statusLabel: getRiskTier(rugRisk).label,
        headlineMetric:
          mintRenounced === false
            ? 'Mint Active'
            : freezeDisabled === false
            ? 'Freeze Active'
            : antiRugCandidate?.devDumpDetected
            ? 'Dump Detected'
            : 'Clean Contract',
        findings: rugFindings.slice(0, 3),
      },
      {
        key: 'concentration',
        label: 'Holder & Whale Concentration',
        weightPct: 25,
        riskScore: concentrationRisk,
        statusLabel: getRiskTier(concentrationRisk).label,
        headlineMetric: top10Pct !== null ? `${top10Pct.toFixed(1)}% Top` : `${whales.length} Whales`,
        findings: concFindings.slice(0, 3),
      },
    ];

    return {
      compositeRiskScore,
      safetyEquivalentScore,
      tier: getRiskTier(compositeRiskScore),
      factors,
      mintRenounced,
      freezeDisabled,
      top10Pct,
      mcap,
      liq,
    };
  }, [token, antiRugCandidate, mintAudit, whales, holderMeta, initialRiskHint]);

  if (!token || !assessment) return null;

  const chainMeta = getPumpFunChainMeta(token.chainId, token.mint);
  const tradeUrl = buildChainDexTradeUrl({
    action: 'buy',
    mint: token.mint,
    pairAddress: token.pairAddress,
    chainId: token.chainId,
    dexUrl: token.url,
  });
  const dexLabel = getChainDexLabel(token.chainId, token.mint);
  const explorerLabel = getChainExplorerLabel(token.chainId, token.mint);

  const modalContent = (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4 sm:p-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="risk-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[calc(100dvh-2.5rem)] sm:max-h-[min(86dvh,760px)] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-800 bg-[#0F1623] text-[#F2F6FC] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-800 bg-[#0B1220] px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-3 min-w-0">
            {token.logoUri ? (
              <img
                src={token.logoUri}
                alt={token.symbol}
                referrerPolicy="no-referrer"
                className="h-9 w-9 shrink-0 rounded-full bg-slate-800 object-cover"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800 font-mono text-xs font-bold text-slate-200">
                {token.symbol.slice(0, 3)}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="risk-modal-title"
                  className="font-display text-base sm:text-lg font-bold text-slate-50 truncate"
                >
                  Risk Assessment · {token.symbol}
                </h2>
                <span className="font-mono text-[11px] text-slate-400">
                  {chainMeta.label} · {token.dexId}
                </span>
              </div>
              <p className="font-mono text-[11px] text-slate-400 truncate tabular-nums">
                {token.name} · {shortenAddress(token.mint, 6)} · {formatPrice(token.priceUsd)} (
                <span className={token.priceChange1h >= 0 ? 'text-[#2DE2B1]' : 'text-rose-400'}>
                  {formatSignedPct(token.priceChange1h)} 1h
                </span>
                )
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setRefreshTick((prev) => prev + 1)}
              disabled={loadingAudit}
              title="Refresh on-chain risk audit"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingAudit ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Re-Audit</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close risk assessment"
              className="rounded-md border border-slate-700 bg-slate-800/70 p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 sm:px-5 space-y-4">
          {auditError && (
            <div
              role="status"
              className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
            >
              {auditError}
            </div>
          )}

          {/* Composite Score Banner */}
          <div className="rounded-xl border border-slate-800 bg-[#10192B] p-4 space-y-3">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="space-y-1">
                <p className="text-xs font-medium text-slate-400">
                  Composite Risk Score (Liquidity 35% · Rugpull &amp; Contract 40% · Concentration 25%)
                </p>
                <div className="flex flex-wrap items-baseline gap-3">
                  <span
                    className={`font-mono text-2xl sm:text-3xl font-bold tabular-nums ${assessment.tier.textClass}`}
                  >
                    {assessment.compositeRiskScore}
                    <span className="text-base font-normal text-slate-500"> / 100</span>
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 text-sm font-semibold ${assessment.tier.textClass}`}
                  >
                    {assessment.compositeRiskScore <= 34 ? (
                      <ShieldCheck className="h-4 w-4 shrink-0" />
                    ) : assessment.compositeRiskScore <= 64 ? (
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 shrink-0" />
                    )}
                    <span>{assessment.tier.label}</span>
                  </span>
                  <span className="font-mono text-xs text-slate-400 tabular-nums">
                    Safety {assessment.safetyEquivalentScore}/100
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4 border-t border-slate-800 pt-3 md:border-t-0 md:pt-0 shrink-0 font-mono text-xs tabular-nums">
                <div>
                  <span className="block text-[11px] text-slate-400">Liquidity</span>
                  <strong className="text-slate-100">{formatCompactUsd(assessment.liq)}</strong>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400">Market Cap</span>
                  <strong className="text-slate-100">
                    {assessment.mcap > 0 ? formatCompactUsd(assessment.mcap) : '—'}
                  </strong>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400">Top Holders</span>
                  <strong className="text-slate-100">
                    {assessment.top10Pct !== null ? `${assessment.top10Pct.toFixed(1)}%` : `${whales.length} Whales`}
                  </strong>
                </div>
              </div>
            </div>

            {/* Composite Gauge Bar */}
            <div className="space-y-1">
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-900 border border-slate-800">
                <div
                  className={`h-full transition-all duration-300 ${assessment.tier.barClass}`}
                  style={{ width: `${Math.max(4, assessment.compositeRiskScore)}%` }}
                />
              </div>
              <div className="flex justify-between font-mono text-[10px] text-slate-500 tabular-nums">
                <span>0 · Very Safe</span>
                <span>35 · Caution</span>
                <span>65+ · High Risk</span>
              </div>
            </div>
          </div>

          {/* 3-Pillar Risk Breakdown */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {assessment.factors.map((factor) => {
              const tier = getRiskTier(factor.riskScore);
              const Icon =
                factor.key === 'liquidity'
                  ? Droplets
                  : factor.key === 'rugpull'
                  ? ShieldAlert
                  : Users;
              return (
                <div
                  key={factor.key}
                  className="rounded-xl border border-slate-800 bg-[#0B1220] p-3.5 space-y-2.5 flex flex-col"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100 whitespace-nowrap">
                        <Icon className="h-3.5 w-3.5 text-slate-300 shrink-0" />
                        <span className="truncate">{factor.label}</span>
                      </div>
                      <p className="font-mono text-[11px] text-slate-400 tabular-nums truncate">
                        Weight {factor.weightPct}% · {factor.headlineMetric}
                      </p>
                    </div>
                    <div className="text-right shrink-0 font-mono tabular-nums">
                      <span className={`text-sm font-bold ${tier.textClass}`}>
                        {factor.riskScore}
                      </span>
                      <span className="text-[10px] text-slate-500">/100</span>
                    </div>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full transition-all duration-300 ${tier.barClass}`}
                      style={{ width: `${Math.max(5, factor.riskScore)}%` }}
                    />
                  </div>

                  <p className={`text-[11px] font-semibold ${tier.textClass}`}>{tier.label}</p>

                  <ul className="space-y-1 text-[11px] leading-relaxed text-slate-300">
                    {factor.findings.map((finding, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span className="mt-1 h-1 w-1 rounded-full bg-slate-500 shrink-0" />
                        <span>{finding}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>

          {/* Contract Authorities Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#0B1220] px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                {assessment.mintRenounced === false ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#2DE2B1]" />
                )}
                <span className="text-slate-400">Mint Authority:</span>
                <strong
                  className={
                    assessment.mintRenounced === false ? 'text-rose-300' : 'text-[#2DE2B1]'
                  }
                >
                  {loadingAudit && assessment.mintRenounced === null
                    ? 'Checking...'
                    : assessment.mintRenounced === false
                    ? 'Still Active'
                    : 'Renounced / Safe'}
                </strong>
              </span>
              <span className="text-slate-700" aria-hidden="true">
                ·
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                {assessment.freezeDisabled === false ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#2DE2B1]" />
                )}
                <span className="text-slate-400">Freeze Authority:</span>
                <strong
                  className={
                    assessment.freezeDisabled === false ? 'text-rose-300' : 'text-[#2DE2B1]'
                  }
                >
                  {loadingAudit && assessment.freezeDisabled === null
                    ? 'Checking...'
                    : assessment.freezeDisabled === false
                    ? 'Active (Caution)'
                    : 'Disabled / Safe'}
                </strong>
              </span>
            </div>

            <a
              href={buildChainExplorerAccountUrl(token.mint, token.chainId as PumpFunChainId, token.url)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-[11px] text-sky-300 hover:text-sky-200 whitespace-nowrap"
            >
              <span>Check on {explorerLabel}</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          {/* Holder / Top Whale Concentration Table */}
          <div className="rounded-xl border border-slate-800 bg-[#0B1220] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-xs font-semibold text-slate-100">
                  Top Wallet &amp; Pool Whale Concentration
                </h3>
                {holderMeta.holderSource && (
                  <span className="rounded border border-cyan-500/35 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-200">
                    {formatHolderSourceLabel(holderMeta.holderSource)}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2.5 font-mono text-[11px] text-slate-400 tabular-nums">
                {assessment.top10Pct !== null && (
                  <span className="text-slate-200">
                    Top-10: <strong className={assessment.top10Pct >= 55 ? 'text-rose-300' : assessment.top10Pct >= 35 ? 'text-amber-300' : 'text-[#2DE2B1]'}>{assessment.top10Pct.toFixed(1)}%</strong>
                  </span>
                )}
                {typeof holderMeta.holderCount === 'number' && holderMeta.holderCount > 0 && (
                  <span>{holderMeta.holderCount.toLocaleString('en-US')} holders</span>
                )}
                <span>
                  {loadingAudit && whales.length === 0
                    ? 'Scanning holders...'
                    : `${whales.length} wallets`}
                </span>
              </div>
            </div>

            {whales.length === 0 ? (
              <div className="px-4 py-5 text-center text-xs text-slate-400">
                {loadingAudit
                  ? 'Scanning on-chain holders and pool whale concentration...'
                  : 'No dedicated top holder snapshot recorded for this pool yet.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-400">
                      <th className="px-3.5 py-2">Wallet</th>
                      <th className="px-3 py-2 text-right">Holding Value</th>
                      <th className="px-3 py-2 text-right">Concentration %</th>
                      <th className="px-3 py-2 text-right">Avg Buy / PnL</th>
                      <th className="px-3.5 py-2 text-right">Explorer</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                    {whales.slice(0, 10).map((w, idx) => {
                      const sharePct =
                        typeof w.sharePct === 'number' && Number.isFinite(w.sharePct)
                          ? w.sharePct
                          : assessment.mcap > 0 && w.holdingUsd > 0
                          ? Math.min(100, (w.holdingUsd / assessment.mcap) * 100)
                          : null;
                      const pnlPct =
                        w.avgBuyPriceUsd && w.avgBuyPriceUsd > 0 && token.priceUsd > 0
                          ? ((token.priceUsd - w.avgBuyPriceUsd) / w.avgBuyPriceUsd) * 100
                          : null;
                      return (
                        <tr key={`${w.walletAddress}-${idx}`} className="hover:bg-slate-800/35">
                          <td className="px-3.5 py-2 text-slate-200 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] text-slate-500 w-4">#{idx + 1}</span>
                              <span>{shortenAddress(w.walletAddress, 5)}</span>
                              {w.tag && (
                                <span
                                  className={`rounded border px-1 py-0.5 text-[9px] font-semibold ${
                                    w.isInsider || w.isCreator
                                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                                      : w.isLocked
                                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                                      : 'border-slate-700 bg-slate-800 text-slate-300'
                                  }`}
                                >
                                  {w.tag}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right text-slate-100 whitespace-nowrap">
                            {w.holdingUsd > 0
                              ? formatCompactUsd(w.holdingUsd)
                              : w.holdingTokens > 0
                              ? formatCompactTokenAmt(w.holdingTokens)
                              : '—'}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {sharePct !== null ? (
                              <div className="inline-flex items-center gap-2 justify-end">
                                <div className="hidden sm:block h-1.5 w-14 overflow-hidden rounded-full bg-slate-800">
                                  <div
                                    className={`h-full transition-all duration-300 ${
                                      sharePct >= 15
                                        ? 'bg-rose-400'
                                        : sharePct >= 6
                                        ? 'bg-amber-400'
                                        : 'bg-[#2DE2B1]'
                                    }`}
                                    style={{ width: `${Math.max(4, Math.min(100, sharePct * 2))}%` }}
                                  />
                                </div>
                                <span className="text-slate-200 min-w-[46px]">
                                  {Math.min(100, sharePct).toFixed(2)}%
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {w.avgBuyPriceUsd ? (
                              <span>
                                <span className="text-slate-300">
                                  {formatPrice(w.avgBuyPriceUsd)}
                                </span>{' '}
                                {pnlPct !== null && (
                                  <span
                                    className={
                                      pnlPct >= 0 ? 'text-[#2DE2B1]' : 'text-rose-400'
                                    }
                                  >
                                    ({formatSignedPct(pnlPct)})
                                  </span>
                                )}
                              </span>
                            ) : w.totalBoughtUsd > 0 ? (
                              <span className="text-slate-400">
                                Buy {formatCompactUsd(w.totalBoughtUsd)}
                              </span>
                            ) : (
                              <span className="text-slate-500">On-chain</span>
                            )}
                          </td>
                          <td className="px-3.5 py-2 text-right whitespace-nowrap">
                            <a
                              href={buildChainExplorerAccountUrl(
                                w.walletAddress,
                                token.chainId as PumpFunChainId
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200"
                            >
                              <span>View</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="grid grid-cols-2 sm:flex shrink-0 sm:flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-[#0B1220] px-3.5 py-3 sm:px-5">
          <div className="contents sm:flex sm:flex-wrap sm:items-center sm:gap-2">
            <button
              type="button"
              onClick={() => onToggleWatchlist(token.mint)}
              className={`inline-flex min-h-[38px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg border px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isWatched
                  ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                  : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-800'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5 shrink-0" fill={isWatched ? 'currentColor' : 'none'} />
              <span>{isWatched ? 'In Watchlist' : 'Watchlist'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onAnalyzeSentiment(token);
                onClose();
              }}
              className="inline-flex min-h-[38px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500/50 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Sentiment</span>
            </button>
          </div>

          <div className="contents sm:flex sm:flex-wrap sm:items-center sm:gap-2">
            <button
              type="button"
              onClick={() => {
                onOpenChart(token);
                onClose();
              }}
              className="inline-flex min-h-[38px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 transition-colors whitespace-nowrap shrink-0"
            >
              <BarChart2 className="h-3.5 w-3.5 shrink-0" />
              <span>Open Chart</span>
            </button>
            <a
              href={tradeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[38px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg border border-[#2DE2B1]/45 bg-[#2DE2B1]/15 px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold text-[#2DE2B1] hover:bg-[#2DE2B1]/25 transition-colors whitespace-nowrap shrink-0"
            >
              <span className="truncate">Swap ({dexLabel})</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') {
    return modalContent;
  }

  return createPortal(modalContent, document.body);
};
