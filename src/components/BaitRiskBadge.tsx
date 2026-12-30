import React from 'react';
import { AlertTriangle, ShieldAlert, ShieldCheck } from 'lucide-react';

export type BaitVerdict = 'clean_flow' | 'caution_crowded' | 'likely_exit_liquidity';

interface BaitRiskBadgeProps {
  verdict: BaitVerdict;
  baitRisk: number;
  compact?: boolean;
}

export const BaitRiskBadge: React.FC<BaitRiskBadgeProps> = ({
  verdict,
  baitRisk,
  compact = false,
}) => {
  const scorePct = Math.round(Math.min(1, Math.max(0, baitRisk)) * 100);

  if (verdict === 'likely_exit_liquidity') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-rose-500/45 bg-rose-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-300 whitespace-nowrap">
        <ShieldAlert className="h-3 w-3 shrink-0" />
        <span>{compact ? `Bait ${scorePct}%` : `Likely Exit Liquidity · ${scorePct}%`}</span>
      </span>
    );
  }

  if (verdict === 'caution_crowded') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300 whitespace-nowrap">
        <AlertTriangle className="h-3 w-3 shrink-0" />
        <span>{compact ? `Caution ${scorePct}%` : `Caution Crowded · ${scorePct}%`}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300 whitespace-nowrap">
      <ShieldCheck className="h-3 w-3 shrink-0" />
      <span>{compact ? `Clean ${scorePct}%` : `Clean Flow · ${scorePct}%`}</span>
    </span>
  );
};
