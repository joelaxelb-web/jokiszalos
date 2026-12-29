import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart2,
  ClipboardPaste,
  ExternalLink,
  Loader2,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { fetchEvmTokenSecurity, getGoPlusChainId, isValidEvmAddress } from '../utils/evmSecurity';
import { fetchSolanaRugCheckSecurity } from '../utils/solanaSecurity';
import { evaluateCandidateWithSystemBrain } from '../utils/systemBrain';
import {
  buildChainDexTradeUrl,
  buildPumpFunTradeUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainDexLabel,
  getPumpFunChainMeta,
  isPumpFunToken,
} from '../utils/solanaWallet';

interface ContractSafetyScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialAddress?: string;
  onOpenChart?: (token: {
    mint: string;
    pairAddress: string;
    symbol: string;
    name: string;
    priceUsd: number;
    url: string;
    chainId?: string;
  }) => void;
}

interface ScanReport {
  address: string;
  chainId: string;
  pairAddress: string;
  dexId: string;
  symbol: string;
  name: string;
  logoUri?: string;
  priceUsd: number;
  liquidityUsd: number;
  marketCap: number;
  volume1h: number;
  priceChange5m: number;
  priceChange1h: number;
  priceChange24h: number;
  txns1hBuys: number;
  txns1hSells: number;
  url: string;
  verdict: 'SAFE' | 'CAUTION' | 'AVOID';
  checks: Array<{ label: string; value: string; status: 'ok' | 'warn' | 'bad' }>;
  risks: string[];
  isSolana: boolean;
}

function isSolanaMint(value: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value.trim());
}

const EVM_CHAINS = ['ethereum', 'base', 'bsc', 'arbitrum', 'polygon', 'optimism', 'avalanche'];

export const ContractSafetyScannerModal: React.FC<ContractSafetyScannerModalProps> = ({
  isOpen,
  onClose,
  initialAddress = '',
  onOpenChart,
}) => {
  const [address, setAddress] = useState(initialAddress);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ScanReport | null>(null);

  useEffect(() => {
    if (isOpen && initialAddress) {
      setAddress(initialAddress);
    }
  }, [isOpen, initialAddress]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const runScan = useCallback(async (rawInput: string) => {
    const clean = rawInput.trim();
    if (!clean) {
      setError('Paste a valid Solana mint or EVM contract address.');
      return;
    }
    const sol = isSolanaMint(clean);
    const evm = isValidEvmAddress(clean);
    if (!sol && !evm) {
      setError('Invalid address format. Expected a Solana mint or 0x EVM contract.');
      return;
    }

    setLoading(true);
    setError(null);
    setReport(null);

    try {
      const dexRes = await fetch(
        `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(clean)}`,
        { headers: { Accept: 'application/json' } }
      );
      if (!dexRes.ok) {
        throw new Error('Market lookup failed. Please try again.');
      }
      const dexJson = (await dexRes.json().catch(() => ({}))) as {
        pairs?: Array<{
          chainId?: string;
          dexId?: string;
          url?: string;
          pairAddress?: string;
          baseToken?: { address?: string; symbol?: string; name?: string };
          priceUsd?: string;
          liquidity?: { usd?: number };
          marketCap?: number;
          fdv?: number;
          volume?: { h1?: number };
          priceChange?: { m5?: number; h1?: number; h24?: number };
          txns?: { h1?: { buys?: number; sells?: number } };
          info?: { imageUrl?: string };
        }>;
      };

      const matchingPairs = (dexJson.pairs ?? []).filter((p) =>
        p.baseToken?.address ? p.baseToken.address.toLowerCase() === clean.toLowerCase() : true
      );
      const bestPair = (matchingPairs.length > 0 ? matchingPairs : dexJson.pairs ?? []).sort(
        (a, b) => Number(b.liquidity?.usd ?? 0) - Number(a.liquidity?.usd ?? 0)
      )[0];

      const detectedChain = (
        bestPair?.chainId || (sol ? 'solana' : 'ethereum')
      ).toLowerCase();

      const checks: ScanReport['checks'] = [];
      const risks: string[] = [];
      let badCount = 0;
      let warnCount = 0;

      if (sol) {
        const rug = await fetchSolanaRugCheckSecurity(clean);
        if (rug?.verified) {
          if (rug.hasDangerRisk) {
            badCount += 1;
            checks.push({ label: 'RugCheck Risk', value: 'Danger Flag', status: 'bad' });
          } else if (rug.deployerRisk) {
            warnCount += 1;
            checks.push({ label: 'Deployer Check', value: 'Caution Flag', status: 'warn' });
          } else {
            checks.push({ label: 'Deployer Check', value: 'Clean', status: 'ok' });
          }

          if (rug.lpLockedPct !== null) {
            const st =
              rug.lpLockedPct >= 80
                ? 'ok'
                : rug.lpLockedPct >= 40
                ? 'warn'
                : 'bad';
            if (st === 'bad') badCount += 1;
            else if (st === 'warn') warnCount += 1;
            checks.push({
              label: 'LP Locked',
              value: `${rug.lpLockedPct.toFixed(1)}%`,
              status: st,
            });
          } else {
            checks.push({ label: 'LP Locked', value: 'Unreported', status: 'warn' });
            warnCount += 1;
          }

          if (rug.scoreNormalised !== null) {
            const st =
              rug.scoreNormalised <= 15
                ? 'ok'
                : rug.scoreNormalised <= 40
                ? 'warn'
                : 'bad';
            if (st === 'bad') badCount += 1;
            else if (st === 'warn') warnCount += 1;
            checks.push({
              label: 'Risk Index',
              value: `${rug.scoreNormalised}/100`,
              status: st,
            });
          }
          if (rug.mutableMetadata) {
            checks.push({ label: 'Metadata', value: 'Mutable', status: 'warn' });
          } else {
            checks.push({ label: 'Metadata', value: 'Immutable', status: 'ok' });
          }
          risks.push(...rug.risksSummary);
        } else {
          warnCount += 1;
          checks.push({ label: 'RugCheck API', value: 'Unavailable', status: 'warn' });
        }
      } else {
        const queryChain = EVM_CHAINS.includes(detectedChain) || getGoPlusChainId(detectedChain)
          ? detectedChain
          : 'ethereum';
        const evmSec = await fetchEvmTokenSecurity(queryChain, clean);
        if (evmSec?.verified) {
          if (evmSec.isHoneypot || evmSec.cannotSellAll) {
            badCount += 2;
            checks.push({ label: 'Honeypot Check', value: 'HONEYPOT', status: 'bad' });
            risks.push('Token cannot be reliably sold (honeypot risk).');
          } else {
            checks.push({ label: 'Honeypot Check', value: 'Sellable', status: 'ok' });
          }

          const bTax = evmSec.buyTaxPct ?? 0;
          const sTax = evmSec.sellTaxPct ?? 0;
          const taxStatus = bTax > 10 || sTax > 10 ? 'bad' : bTax > 5 || sTax > 5 ? 'warn' : 'ok';
          if (taxStatus === 'bad') {
            badCount += 1;
            risks.push(`High swap tax (Buy ${bTax}% / Sell ${sTax}%).`);
          } else if (taxStatus === 'warn') {
            warnCount += 1;
          }
          checks.push({ label: 'Buy / Sell Tax', value: `${bTax}% / ${sTax}%`, status: taxStatus });

          if (evmSec.isMintable) {
            warnCount += 1;
            checks.push({ label: 'Mintable', value: 'Yes', status: 'warn' });
            risks.push('Contract owner can mint additional supply.');
          } else {
            checks.push({ label: 'Mintable', value: 'No', status: 'ok' });
          }

          if (evmSec.hasBlacklist) {
            warnCount += 1;
            checks.push({ label: 'Blacklist', value: 'Active', status: 'warn' });
            risks.push('Blacklist function detected in contract.');
          } else {
            checks.push({ label: 'Blacklist', value: 'None', status: 'ok' });
          }

          if (evmSec.top10HoldersPct !== null) {
            const t10Status =
              evmSec.top10HoldersPct > 55
                ? 'bad'
                : evmSec.top10HoldersPct > 38
                ? 'warn'
                : 'ok';
            if (t10Status === 'bad') badCount += 1;
            else if (t10Status === 'warn') warnCount += 1;
            checks.push({
              label: 'Top-10 Holders',
              value: `${evmSec.top10HoldersPct.toFixed(1)}%`,
              status: t10Status,
            });
          }

          if (evmSec.canTakeBackOwnership) {
            badCount += 1;
            checks.push({ label: 'Ownership', value: 'Reclaimable', status: 'bad' });
            risks.push('Contract allows reclaiming ownership.');
          }
        } else {
          warnCount += 1;
          checks.push({ label: 'EVM Security', value: 'Unverified', status: 'warn' });
        }
      }

      const liq = Number(bestPair?.liquidity?.usd ?? 0);
      if (bestPair) {
        if (liq < 5_000) {
          badCount += 1;
          risks.push('Very thin pool liquidity (< $5K).');
        } else if (liq < 15_000) {
          warnCount += 1;
        }
        const buys = Number(bestPair.txns?.h1?.buys ?? 0);
        const sells = Number(bestPair.txns?.h1?.sells ?? 0);
        if (buys >= 20 && sells <= 1) {
          badCount += 1;
          risks.push('Suspicious buy/sell imbalance (almost zero sells in 1h).');
        }
      } else {
        warnCount += 1;
        risks.push('No active DEX liquidity pair found yet.');
      }

      const buys1h = Number(bestPair?.txns?.h1?.buys ?? 0);
      const sells1h = Number(bestPair?.txns?.h1?.sells ?? 0);
      const buyRatio1h = buys1h + sells1h > 0 ? (buys1h / (buys1h + sells1h)) * 100 : undefined;
      const brainCheck = evaluateCandidateWithSystemBrain({
        mint: clean,
        symbol: bestPair?.baseToken?.symbol,
        chainId: detectedChain,
        liquidityUsd: liq,
        marketCap: Number(bestPair?.marketCap ?? bestPair?.fdv ?? 0),
        priceChange5m: Number(bestPair?.priceChange?.m5 ?? 0),
        buyRatio5m: buyRatio1h,
        safetyScore: badCount > 0 ? 45 : warnCount >= 2 ? 68 : 84,
      });
      if (brainCheck.blocked) {
        badCount += 1;
        risks.push(
          brainCheck.blockKind === 'sl_cooldown' || brainCheck.blockKind === 'symbol_relaunch_guard'
            ? 'Recent stop-loss drawdown recorded on this token or ticker — avoid re-entry.'
            : 'Historical risk profile shows elevated drawdown probability — trade with caution.'
        );
      } else if (brainCheck.scoreDelta <= -6) {
        warnCount += 1;
        risks.push('Elevated drawdown conditions detected compared to stronger setups.');
      }

      const verdict: ScanReport['verdict'] =
        badCount > 0 ? 'AVOID' : warnCount >= 2 ? 'CAUTION' : 'SAFE';

      setReport({
        address: clean,
        chainId: detectedChain,
        pairAddress: bestPair?.pairAddress || clean,
        dexId: bestPair?.dexId || 'dex',
        symbol: bestPair?.baseToken?.symbol || (sol ? 'SOL-TOK' : 'EVM-TOK'),
        name: bestPair?.baseToken?.name || clean.slice(0, 12),
        logoUri: bestPair?.info?.imageUrl,
        priceUsd: Number(bestPair?.priceUsd ?? 0),
        liquidityUsd: liq,
        marketCap: Number(bestPair?.marketCap ?? bestPair?.fdv ?? 0),
        volume1h: Number(bestPair?.volume?.h1 ?? 0),
        priceChange5m: Number(bestPair?.priceChange?.m5 ?? 0),
        priceChange1h: Number(bestPair?.priceChange?.h1 ?? 0),
        priceChange24h: Number(bestPair?.priceChange?.h24 ?? 0),
        txns1hBuys: Number(bestPair?.txns?.h1?.buys ?? 0),
        txns1hSells: Number(bestPair?.txns?.h1?.sells ?? 0),
        url: bestPair?.url || '',
        verdict,
        checks,
        risks,
        isSolana: sol,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan contract address.');
    } finally {
      setLoading(false);
    }
  }, []);

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text?.trim()) {
        setAddress(text.trim());
        void runScan(text.trim());
      }
    } catch {
      setError('Clipboard access denied — paste the address manually.');
    }
  };

  if (!isOpen) return null;

  const chainMeta = report ? getPumpFunChainMeta(report.chainId, report.address) : null;
  const dexLabel = report ? getChainDexLabel(report.chainId, report.address) : 'Trade';
  const showPump = report
    ? isPumpFunToken({
        mint: report.address,
        dexId: report.dexId,
        url: report.url,
        chainId: report.chainId,
      })
    : false;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Contract Address Safety Scanner"
    >
      <div
        className="w-full max-w-xl rounded-2xl border border-slate-700/80 bg-[#0F1623] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4.5 w-4.5 text-cyan-400" />
            <h2 className="font-display text-sm sm:text-base font-semibold text-slate-100">
              One-Tap Contract Safety Scanner
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-800/80 text-slate-300 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runScan(address);
            }}
            className="flex flex-col gap-2 sm:flex-row"
          >
            <div className="relative flex-1 min-w-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Paste Solana mint or 0x EVM contract..."
                className="h-10 w-full rounded-lg border border-slate-700 bg-[#090D16] pl-9 pr-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/60 focus:outline-none"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handlePaste()}
                className="inline-flex h-10 flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                <span>Paste</span>
              </button>
              <button
                type="submit"
                disabled={loading}
                className="inline-flex h-10 flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-lg bg-cyan-500 px-4 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                <span>Scan</span>
              </button>
            </div>
          </form>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          {loading && (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-800 bg-[#090D16] py-8 text-xs text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
              <span>Checking live LP lock, honeypot, tax &amp; holder safety...</span>
            </div>
          )}

          {report && !loading && (
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#090D16] p-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  {report.logoUri ? (
                    <img
                      src={report.logoUri}
                      alt={report.symbol}
                      referrerPolicy="no-referrer"
                      className="h-10 w-10 rounded-full border border-slate-700 object-cover shrink-0"
                    />
                  ) : (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-700 bg-slate-800 font-mono text-xs font-bold text-slate-200">
                      {report.symbol.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-display text-sm font-bold text-slate-100 truncate">
                        {report.symbol}
                      </span>
                      {chainMeta && (
                        <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${chainMeta.badgeClass}`}>
                          {chainMeta.shortLabel}
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[11px] text-slate-400 truncate">
                      {report.name} · {report.dexId}
                    </p>
                  </div>
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs font-bold ${
                    report.verdict === 'SAFE'
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                      : report.verdict === 'CAUTION'
                      ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                      : 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                  }`}
                >
                  {report.verdict === 'SAFE' ? (
                    <ShieldCheck className="h-3.5 w-3.5" />
                  ) : report.verdict === 'CAUTION' ? (
                    <AlertTriangle className="h-3.5 w-3.5" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5" />
                  )}
                  <span>{report.verdict}</span>
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px] tabular-nums">
                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-2.5">
                  <span className="block text-[10px] text-slate-500">Price</span>
                  <strong className="text-slate-100">{report.priceUsd > 0 ? formatPrice(report.priceUsd) : '—'}</strong>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-2.5">
                  <span className="block text-[10px] text-slate-500">Liquidity</span>
                  <strong className="text-cyan-300">{report.liquidityUsd > 0 ? formatCompactUsd(report.liquidityUsd) : '—'}</strong>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-2.5">
                  <span className="block text-[10px] text-slate-500">MCap</span>
                  <strong className="text-slate-200">{report.marketCap > 0 ? formatCompactUsd(report.marketCap) : '—'}</strong>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-2.5">
                  <span className="block text-[10px] text-slate-500">5m / 1h</span>
                  <strong className={report.priceChange5m >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                    {formatSignedPct(report.priceChange5m)} / {formatSignedPct(report.priceChange1h)}
                  </strong>
                </div>
              </div>

              {report.checks.length > 0 && (
                <div className="grid grid-cols-2 gap-2">
                  {report.checks.map((c) => (
                    <div
                      key={c.label}
                      className={`rounded-lg border px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-mono ${
                        c.status === 'ok'
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                          : c.status === 'warn'
                          ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                          : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                      }`}
                    >
                      <span className="opacity-80">{c.label}</span>
                      <strong className="tabular-nums">{c.value}</strong>
                    </div>
                  ))}
                </div>
              )}

              {report.risks.length > 0 && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 space-y-1 text-[11px] text-amber-100">
                  <div className="font-semibold">Flagged Risks</div>
                  <ul className="list-disc pl-4 space-y-0.5 opacity-90">
                    {report.risks.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {onOpenChart && report.priceUsd > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChart({
                        mint: report.address,
                        pairAddress: report.pairAddress,
                        symbol: report.symbol,
                        name: report.name,
                        priceUsd: report.priceUsd,
                        url: report.url,
                        chainId: report.chainId,
                      });
                      onClose();
                    }}
                    className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-cyan-500/45 bg-cyan-500/15 px-3 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
                  >
                    <BarChart2 className="h-3.5 w-3.5" />
                    <span>Open Chart</span>
                  </button>
                )}
                <a
                  href={buildChainDexTradeUrl({
                    action: 'buy',
                    mint: report.address,
                    pairAddress: report.pairAddress,
                    chainId: report.chainId,
                    dexUrl: report.url,
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-mobile-direct-app="1"
                  className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25"
                >
                  <span>{dexLabel}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                {showPump && (
                  <a
                    href={buildPumpFunTradeUrl(report.address, report.chainId)}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-mobile-direct-app="1"
                    className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 text-xs font-medium text-slate-200 hover:bg-slate-800"
                  >
                    <span>Pump.fun</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
          )}

          {!report && !loading && !error && (
            <p className="text-center text-xs text-slate-500 py-3">
              Supports Solana (RugCheck LP lock &amp; deployer) and EVM chains (GoPlus / Honeypot.is tax, mint, blacklist &amp; holders).
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
