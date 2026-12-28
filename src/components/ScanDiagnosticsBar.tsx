import React, { useMemo } from 'react';
import { Activity, Filter } from 'lucide-react';
import type { ScanDiagnostics } from '../types/solana';

interface ScanDiagnosticsBarProps {
  diagnostics?: ScanDiagnostics;
  compact?: boolean;
}

const CHAIN_LABELS: Record<string, string> = {
  solana: 'SOL',
  ethereum: 'ETH',
  eth: 'ETH',
  base: 'BASE',
  bsc: 'BSC',
  bnb: 'BSC',
  arbitrum: 'ARB',
  polygon: 'POL',
  avalanche: 'AVAX',
  optimism: 'OP',
  sui: 'SUI',
  ton: 'TON',
  elysium: 'ELY',
  hyperevm: 'HYPE',
  linea: 'LIN',
  blast: 'BLS',
};

/**
 * Maps internal scanner rejection strings to clean category labels
 * without exposing exact thresholds, percentages, or proprietary formulas.
 */
function sanitizeRejectionCategory(raw: string): string {
  const s = (raw || '').toLowerCase();
  if (s.includes('honeypot') || s.includes('sell count') || s.includes('sell activity')) {
    return 'Sellability check';
  }
  if (s.includes('lp/mcap') || s.includes('liquidity') || s.includes('mcap')) {
    return 'Pool depth check';
  }
  if (s.includes('age')) {
    return 'Pool maturity check';
  }
  if (s.includes('buy flow') || s.includes('buy ratio') || s.includes('flow')) {
    return 'Order flow balance';
  }
  if (s.includes('5m') || s.includes('1h move') || s.includes('24h') || s.includes('trend')) {
    return 'Momentum timing';
  }
  if (s.includes('volume') || s.includes('spike') || s.includes('txns') || s.includes('traction')) {
    return 'Trading activity';
  }
  if (s.includes('jupiter') || s.includes('route') || s.includes('impact')) {
    return 'Execution depth';
  }
  if (
    s.includes('rug') ||
    s.includes('mint') ||
    s.includes('freeze') ||
    s.includes('holder') ||
    s.includes('deployer') ||
    s.includes('security') ||
    s.includes('tax') ||
    s.includes('blacklist') ||
    s.includes('lp lock')
  ) {
    return 'Safety audit';
  }
  return 'Quality filter';
}

export const ScanDiagnosticsBar: React.FC<ScanDiagnosticsBarProps> = React.memo(
  ({ diagnostics, compact = false }) => {
    const groupedReasons = useMemo(() => {
      if (!diagnostics?.topRejectionReasons?.length) return [];
      const counts = new Map<string, number>();
      for (const item of diagnostics.topRejectionReasons) {
        const category = sanitizeRejectionCategory(item.reason);
        counts.set(category, (counts.get(category) ?? 0) + item.count);
      }
      return Array.from(counts.entries())
        .map(([reason, count]) => ({ reason, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, compact ? 3 : 5);
    }, [diagnostics?.topRejectionReasons, compact]);

    if (!diagnostics || diagnostics.totalDiscovered === 0) return null;

    const topChains = diagnostics.byChain.slice(0, compact ? 6 : 8);

    return (
      <div className="rounded-lg border border-slate-800/90 bg-[#090D16] p-3 sm:p-3.5 space-y-2.5 text-[11px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-medium text-slate-200">
            <Activity className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
            <span>Live Scan Diagnostics</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-slate-400 tabular-nums">
            <span>
              Scanned <strong className="text-slate-100">{diagnostics.totalDiscovered}</strong>
            </span>
            <span>
              Audited <strong className="text-cyan-300">{diagnostics.totalAudited}</strong>
            </span>
            <span>
              Passed <strong className="text-emerald-300">{diagnostics.totalQualified}</strong>
            </span>
          </div>
        </div>

        {topChains.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {topChains.map((ch) => {
              const label =
                CHAIN_LABELS[ch.chainId.toLowerCase()] ?? ch.chainId.slice(0, 4).toUpperCase();
              const hasPass = ch.qualified > 0;
              return (
                <span
                  key={ch.chainId}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] tabular-nums ${
                    hasPass
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : 'border-slate-800 bg-[#0F1623] text-slate-300'
                  }`}
                >
                  <span className="font-semibold">{label}</span>
                  <span className="text-slate-500">{ch.discovered}</span>
                  {ch.audited > 0 && (
                    <span className={hasPass ? 'text-emerald-300' : 'text-cyan-300'}>
                      ({ch.qualified}/{ch.audited})
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        )}

        {groupedReasons.length > 0 && (
          <div className="flex flex-col gap-1 border-t border-slate-800/80 pt-2">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-500">
              <Filter className="h-3 w-3 shrink-0" />
              <span>Filter Breakdown</span>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10px] text-slate-400 tabular-nums">
              {groupedReasons.map((r) => (
                <span key={r.reason} className="inline-flex items-center gap-1">
                  <span className="text-amber-300/90">{r.count}×</span>
                  <span>{r.reason}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }
);
