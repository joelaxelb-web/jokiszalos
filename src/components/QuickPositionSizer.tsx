import React, { useMemo, useState } from 'react';
import { Calculator } from 'lucide-react';
import { formatCompactUsd } from '../utils/solanaWallet';

interface QuickPositionSizerProps {
  entryPriceUsd: number;
  stopLossPriceUsd: number;
  tp1PriceUsd: number;
  tp2PriceUsd: number;
  liquidityUsd?: number;
}

const POS_SIZER_KEY = 'quenvora_pos_sizer_v1';

function loadDefaults(): { accountUsd: number; riskPct: number } {
  if (typeof window === 'undefined') return { accountUsd: 1000, riskPct: 2 };
  try {
    const raw = window.localStorage.getItem(POS_SIZER_KEY);
    if (!raw) return { accountUsd: 1000, riskPct: 2 };
    const parsed = JSON.parse(raw) as { accountUsd?: number; riskPct?: number };
    return {
      accountUsd:
        typeof parsed.accountUsd === 'number' && parsed.accountUsd > 0 ? parsed.accountUsd : 1000,
      riskPct:
        typeof parsed.riskPct === 'number' && parsed.riskPct > 0 && parsed.riskPct <= 25
          ? parsed.riskPct
          : 2,
    };
  } catch {
    return { accountUsd: 1000, riskPct: 2 };
  }
}

function saveDefaults(accountUsd: number, riskPct: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(POS_SIZER_KEY, JSON.stringify({ accountUsd, riskPct }));
  } catch {
    // Ignore quota errors
  }
}

export const QuickPositionSizer: React.FC<QuickPositionSizerProps> = React.memo(
  ({ entryPriceUsd, stopLossPriceUsd, tp1PriceUsd, tp2PriceUsd, liquidityUsd = 0 }) => {
    const [open, setOpen] = useState(false);
    const [accountUsd, setAccountUsd] = useState<number>(() => loadDefaults().accountUsd);
    const [riskPct, setRiskPct] = useState<number>(() => loadDefaults().riskPct);

    const calc = useMemo(() => {
      if (!entryPriceUsd || entryPriceUsd <= 0) return null;
      const safeSl =
        stopLossPriceUsd > 0 && stopLossPriceUsd < entryPriceUsd
          ? stopLossPriceUsd
          : entryPriceUsd * 0.88;
      const safeTp1 = tp1PriceUsd > entryPriceUsd ? tp1PriceUsd : entryPriceUsd * 1.25;
      const safeTp2 = tp2PriceUsd > safeTp1 ? tp2PriceUsd : entryPriceUsd * 1.5;

      const slDistancePct = Math.max(1, ((entryPriceUsd - safeSl) / entryPriceUsd) * 100);
      const maxLossUsd = accountUsd * (riskPct / 100);
      const positionUsd = Math.min(accountUsd, maxLossUsd / (slDistancePct / 100));
      const estTokens = positionUsd / entryPriceUsd;
      const tp1ProfitUsd = positionUsd * ((safeTp1 - entryPriceUsd) / entryPriceUsd);
      const tp2ProfitUsd = positionUsd * ((safeTp2 - entryPriceUsd) / entryPriceUsd);
      const rrTp1 = maxLossUsd > 0 ? tp1ProfitUsd / maxLossUsd : 0;
      const poolSharePct = liquidityUsd > 0 ? (positionUsd / liquidityUsd) * 100 : 0;
      // Constant-product AMM reserve approximation: half of total TVL is quote-side liquidity
      const quoteReserveUsd = liquidityUsd > 0 ? liquidityUsd / 2 : 0;
      const estBuyImpactPct =
        quoteReserveUsd > 0 ? (positionUsd / (quoteReserveUsd + positionUsd)) * 100 : 0;
      const dexFeePct = 0.3;
      const estRoundTripSlipPct =
        quoteReserveUsd > 0 ? estBuyImpactPct * 2 + dexFeePct * 2 : 0;
      const maxSizeFor1PctImpactUsd =
        quoteReserveUsd > 0 ? (quoteReserveUsd * 0.01) / 0.99 : 0;
      const slippageTone: 'safe' | 'warn' | 'high' =
        estBuyImpactPct >= 3 ? 'high' : estBuyImpactPct >= 1 ? 'warn' : 'safe';

      return {
        slDistancePct,
        maxLossUsd,
        positionUsd,
        estTokens,
        tp1ProfitUsd,
        tp2ProfitUsd,
        rrTp1,
        poolSharePct,
        estBuyImpactPct,
        estRoundTripSlipPct,
        maxSizeFor1PctImpactUsd,
        slippageTone,
      };
    }, [accountUsd, riskPct, entryPriceUsd, stopLossPriceUsd, tp1PriceUsd, tp2PriceUsd, liquidityUsd]);

    const handleAccountChange = (val: string) => {
      const n = Math.max(10, Number(val) || 0);
      setAccountUsd(n);
      saveDefaults(n, riskPct);
    };

    const handleRiskChange = (val: string) => {
      const n = Math.max(0.25, Math.min(25, Number(val) || 0));
      setRiskPct(n);
      saveDefaults(accountUsd, n);
    };

    return (
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
            open
              ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200'
              : 'border-slate-700/80 bg-[#0F1623] text-slate-300 hover:border-cyan-500/40 hover:text-cyan-200'
          }`}
        >
          <Calculator className="h-3 w-3 shrink-0" />
          <span>{open ? 'Hide Risk & Slippage' : 'Risk & Slippage'}</span>
        </button>

        {open && calc && (
          <div className="rounded-lg border border-slate-800 bg-[#0F1623] p-3 space-y-2.5 text-[11px] font-mono tabular-nums">
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="font-sans text-[10px] text-slate-400">Account ($)</span>
                <input
                  type="number"
                  min={10}
                  step={50}
                  value={accountUsd}
                  onChange={(e) => handleAccountChange(e.target.value)}
                  className="h-8 w-full rounded-md border border-slate-700 bg-[#090D16] px-2 text-xs text-slate-100 focus:border-cyan-500/60 focus:outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="font-sans text-[10px] text-slate-400">Max Risk (%)</span>
                <input
                  type="number"
                  min={0.25}
                  max={25}
                  step={0.5}
                  value={riskPct}
                  onChange={(e) => handleRiskChange(e.target.value)}
                  className="h-8 w-full rounded-md border border-slate-700 bg-[#090D16] px-2 text-xs text-slate-100 focus:border-cyan-500/60 focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 border-t border-slate-800/80 pt-2">
              <div>
                <span className="block font-sans text-[10px] text-slate-500">Suggested Entry</span>
                <strong className="text-cyan-300">{formatCompactUsd(calc.positionUsd)}</strong>
              </div>
              <div>
                <span className="block font-sans text-[10px] text-slate-500">Max Loss (SL -{calc.slDistancePct.toFixed(1)}%)</span>
                <strong className="text-rose-300">-{formatCompactUsd(calc.maxLossUsd)}</strong>
              </div>
              <div>
                <span className="block font-sans text-[10px] text-slate-500">TP1 / TP2 Profit</span>
                <strong className="text-emerald-300">
                  +{formatCompactUsd(calc.tp1ProfitUsd)} / +{formatCompactUsd(calc.tp2ProfitUsd)}
                </strong>
              </div>
              <div>
                <span className="block font-sans text-[10px] text-slate-500">R:R (TP1)</span>
                <strong className="text-slate-100">1 : {calc.rrTp1.toFixed(2)}</strong>
              </div>
            </div>

            {liquidityUsd > 0 && (
              <div className="rounded-md border border-slate-800/90 bg-[#090D16] p-2.5 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                  <span className="font-sans uppercase tracking-wider text-slate-400">
                    Liquidity Impact &amp; Slippage
                  </span>
                  <span
                    className={
                      calc.slippageTone === 'high'
                        ? 'font-semibold text-rose-300'
                        : calc.slippageTone === 'warn'
                        ? 'font-semibold text-amber-300'
                        : 'font-semibold text-emerald-300'
                    }
                  >
                    {calc.slippageTone === 'high'
                      ? 'High Slippage'
                      : calc.slippageTone === 'warn'
                      ? 'Moderate Impact'
                      : 'Low Impact'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <span className="block font-sans text-[10px] text-slate-500">Buy Impact</span>
                    <strong
                      className={
                        calc.slippageTone === 'high'
                          ? 'text-rose-300'
                          : calc.slippageTone === 'warn'
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                      }
                    >
                      ~{calc.estBuyImpactPct.toFixed(2)}%
                    </strong>
                  </div>
                  <div>
                    <span className="block font-sans text-[10px] text-slate-500">Est. Round-Trip</span>
                    <strong className="text-slate-200">~{calc.estRoundTripSlipPct.toFixed(2)}%</strong>
                  </div>
                  <div>
                    <span className="block font-sans text-[10px] text-slate-500">Max ≤1% Impact</span>
                    <strong className="text-cyan-300">{formatCompactUsd(calc.maxSizeFor1PctImpactUsd)}</strong>
                  </div>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full transition-all ${
                      calc.slippageTone === 'high'
                        ? 'bg-rose-400'
                        : calc.slippageTone === 'warn'
                        ? 'bg-amber-400'
                        : 'bg-emerald-400'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(4, (calc.estBuyImpactPct / 5) * 100))}%` }}
                  />
                </div>
                {calc.estBuyImpactPct >= 1 && (
                  <p className="font-sans text-[10px] text-amber-300">
                    Entry is {calc.poolSharePct.toFixed(1)}% of pool TVL ({formatCompactUsd(liquidityUsd)}). Split orders near {formatCompactUsd(calc.maxSizeFor1PctImpactUsd)} per tranche to keep slippage low.
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
);
