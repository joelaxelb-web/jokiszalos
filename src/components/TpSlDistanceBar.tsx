import React from 'react';

interface TpSlDistanceBarProps {
  currentPriceUsd: number;
  entryPriceUsd: number;
  tp1PriceUsd: number;
  slPriceUsd: number;
  tp2PriceUsd?: number;
  trailingFloorPriceUsd?: number;
  tp2HuntActive?: boolean;
  compact?: boolean;
}

export const TpSlDistanceBar: React.FC<TpSlDistanceBarProps> = React.memo(
  ({
    currentPriceUsd,
    entryPriceUsd,
    tp1PriceUsd,
    slPriceUsd,
    tp2PriceUsd,
    trailingFloorPriceUsd,
    tp2HuntActive = false,
    compact = false,
  }) => {
    if (
      !Number.isFinite(currentPriceUsd) ||
      currentPriceUsd <= 0 ||
      !Number.isFinite(entryPriceUsd) ||
      entryPriceUsd <= 0 ||
      !Number.isFinite(tp1PriceUsd) ||
      !Number.isFinite(slPriceUsd) ||
      tp1PriceUsd <= slPriceUsd
    ) {
      return null;
    }

    const activeFloor =
      tp2HuntActive && typeof trailingFloorPriceUsd === 'number' && trailingFloorPriceUsd > slPriceUsd
        ? trailingFloorPriceUsd
        : slPriceUsd;
    const activeTarget =
      tp2HuntActive && typeof tp2PriceUsd === 'number' && tp2PriceUsd > tp1PriceUsd
        ? tp2PriceUsd
        : tp1PriceUsd;

    const span = activeTarget - activeFloor;
    if (span <= 0) return null;

    const rawPos = ((currentPriceUsd - activeFloor) / span) * 100;
    const posPct = Math.max(0, Math.min(100, rawPos));
    const entryPct = Math.max(4, Math.min(96, ((entryPriceUsd - activeFloor) / span) * 100));

    const distToTargetPct = ((activeTarget - currentPriceUsd) / currentPriceUsd) * 100;
    const distAboveFloorPct = ((currentPriceUsd - activeFloor) / currentPriceUsd) * 100;
    const isNearTarget = posPct >= 75;
    const isNearStop = posPct <= 25;

    const markerColor = isNearTarget
      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
      : isNearStop
      ? 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.7)]'
      : 'bg-cyan-300 shadow-[0_0_6px_rgba(103,232,249,0.55)]';

    const targetLabel = tp2HuntActive ? 'TP2' : 'TP1';
    const floorLabel = tp2HuntActive && trailingFloorPriceUsd ? 'Floor' : 'SL';

    return (
      <div className={compact ? 'space-y-1 pt-0.5' : 'space-y-1.5 pt-1.5'}>
        <div className="flex items-center justify-between gap-2 font-mono text-[9.5px] tabular-nums">
          <span className={isNearStop ? 'text-rose-300 font-semibold' : 'text-rose-300/80'}>
            {floorLabel}: {distAboveFloorPct >= 0 ? `${distAboveFloorPct.toFixed(1)}% buffer` : `${Math.abs(distAboveFloorPct).toFixed(1)}% below`}
          </span>
          <span className={isNearTarget ? 'text-emerald-300 font-semibold' : 'text-emerald-300/85'}>
            {distToTargetPct <= 0 ? `${targetLabel} reached` : `+${distToTargetPct.toFixed(1)}% to ${targetLabel}`}
          </span>
        </div>

        <div className="relative h-2 w-full rounded-full bg-slate-900/95 ring-1 ring-slate-800/90 overflow-hidden">
          <div
            className="absolute inset-y-0 left-0 bg-gradient-to-r from-rose-500/35 via-slate-700/30 to-emerald-500/40"
            style={{ width: '100%' }}
          />
          <div
            className={`absolute inset-y-0 left-0 transition-all duration-300 ${
              isNearTarget
                ? 'bg-emerald-500/30'
                : isNearStop
                ? 'bg-rose-500/30'
                : 'bg-cyan-500/20'
            }`}
            style={{ width: `${posPct}%` }}
          />
          {/* Entry reference tick */}
          <div
            title="Entry price"
            className="absolute inset-y-0 w-[1.5px] bg-slate-300/75"
            style={{ left: `${entryPct}%` }}
          />
          {/* Current price marker */}
          <div
            className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-2.5 w-2.5 rounded-full border border-[#090D16] transition-all duration-300 ${markerColor}`}
            style={{ left: `${posPct}%` }}
          />
        </div>
      </div>
    );
  }
);
