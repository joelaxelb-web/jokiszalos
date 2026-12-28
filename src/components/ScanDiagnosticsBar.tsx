import React from 'react';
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

export const ScanDiagnosticsBar: React.FC<ScanDiagnosticsBarProps> = React.memo(
  ({ diagnostics, compact = false }) => {
    if (!diagnostics || diagnostics.totalDiscovered === 0) return null;

    const topChains = diagnostics.byChain.slice(0, compact ? 6 : 8);
    const topReasons = diagnostics.topRejectionReasons.slice(0, compact ? 3 : 5);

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
              Pre-filter <strong className="text-slate-100">{diagnostics.totalPassedPrefilter}</strong>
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
              const label = CHAIN_LABELS[ch.chainId.toLowerCase()] ?? ch.chainId.slice(0, 4).toUpperCase();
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

        {topReasons.length > 0 && (
          <div className="flex flex-col gap-1 border-t border-slate-800/80 pt-2">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-500">
              <Filter className="h-3 w-3 shrink-0" />
              <span>Top Filter Rejections</span>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10px] text-slate-400 tabular-nums">
              {topReasons.map((r) => (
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
