import React, { useCallback, useEffect, useState } from 'react';
import { Radar, RefreshCw, Search } from 'lucide-react';
import { BaitRiskBadge, type BaitVerdict } from './BaitRiskBadge';

interface BaitRiskPayload {
  symbol: string;
  regime: 'trend_up' | 'trend_down' | 'range';
  nearestFibKey: 'r382' | 'r500' | 'r618' | 'ext1272';
  fibDistancePct: number;
  baitRisk: number;
  verdict: BaitVerdict;
  historicalTrapRatePct: number | null;
  historicalSamples: number;
  reasons: string[];
  evaluatedAt: number;
  status?: 'pending';
}

const QUICK_SYMBOLS = ['SOL', 'ETH', 'ARB', 'SUI'] as const;

const REGIME_TEXT: Record<BaitRiskPayload['regime'], string> = {
  trend_up: 'Trend Up',
  trend_down: 'Trend Down',
  range: 'Range',
};

const FIB_TEXT: Record<BaitRiskPayload['nearestFibKey'], string> = {
  r382: 'Fib 0.382',
  r500: 'Fib 0.500',
  r618: 'Fib 0.618',
  ext1272: 'Ext 1.272',
};

export const BaitRiskCard: React.FC = () => {
  const [symbol, setSymbol] = useState<string>('SOL');
  const [inputVal, setInputVal] = useState<string>('SOL');
  const [data, setData] = useState<BaitRiskPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inspectSymbol = useCallback(async (target: string) => {
    const clean = target.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
    if (clean.length < 2) {
      setError('Enter a valid ticker symbol (2–12 chars).');
      return;
    }
    setSymbol(clean);
    setInputVal(clean);
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/bait-risk/${encodeURIComponent(clean)}`, {
        headers: { accept: 'application/json' },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as BaitRiskPayload;
      if (json.status === 'pending') {
        setData(null);
        setError(`No market snapshot available yet for ${clean}.`);
        return;
      }
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch bait-risk score.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void inspectSymbol('SOL');
  }, [inspectSymbol]);

  const riskPct = Math.round(Math.min(1, Math.max(0, data?.baitRisk ?? 0)) * 100);
  const barTone =
    data?.verdict === 'likely_exit_liquidity'
      ? 'bg-rose-400'
      : data?.verdict === 'caution_crowded'
      ? 'bg-amber-400'
      : 'bg-emerald-400';

  return (
    <section className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Radar className="h-4 w-4 text-amber-400 shrink-0" />
            <h3 className="font-display text-base font-semibold text-slate-100">
              Whale-to-Fib Exhaustion &amp; Bait Detector
            </h3>
            <span className="rounded border border-slate-700 bg-[#090D16] px-2 py-0.5 font-mono text-[10px] text-slate-400">
              0 LLM calls · Read-only
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Flags potential exit-liquidity traps when heavy whale flow diverges from price action near key Fibonacci levels.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void inspectSymbol(inputVal);
          }}
          className="flex flex-wrap items-center gap-2 shrink-0"
        >
          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-0.5 font-mono text-[11px]">
            {QUICK_SYMBOLS.map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => void inspectSymbol(sym)}
                className={`rounded-md px-2 py-1 transition-colors ${
                  symbol === sym
                    ? 'bg-slate-800 text-amber-300 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {sym}
              </button>
            ))}
          </div>

          <div className="relative flex items-center">
            <input
              type="text"
              value={inputVal}
              onChange={(e) => setInputVal(e.target.value.toUpperCase())}
              aria-label="Inspect token symbol for bait risk"
              placeholder="Ticker..."
              className="w-24 rounded-lg border border-slate-700 bg-[#090D16] px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-500/40 hover:text-white disabled:opacity-50 transition-colors"
          >
            {loading ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            <span>Inspect</span>
          </button>
        </form>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {data && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#090D16] p-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-bold text-slate-100">{data.symbol}</span>
                <BaitRiskBadge verdict={data.verdict} baitRisk={data.baitRisk} />
                <span className="font-mono text-[11px] text-slate-400">
                  {REGIME_TEXT[data.regime]}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                Nearest anchor: {FIB_TEXT[data.nearestFibKey]} ({data.fibDistancePct.toFixed(2)}% away)
              </p>
            </div>

            <div className="min-w-[160px] flex-1 max-w-xs space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                <span className="text-slate-400">Bait Risk Score</span>
                <span className="font-semibold text-slate-100">{riskPct}% ({data.baitRisk.toFixed(2)})</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded bg-slate-800">
                <div className={`h-full transition-all duration-300 ${barTone}`} style={{ width: `${riskPct}%` }} />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
              <p className="text-[11px] text-slate-500">Fibonacci Distance</p>
              <p className="mt-1 font-mono text-base font-semibold text-cyan-300 tabular-nums">
                {data.fibDistancePct.toFixed(2)}%
              </p>
              <p className="font-mono text-[10px] text-slate-500">{FIB_TEXT[data.nearestFibKey]}</p>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
              <p className="text-[11px] text-slate-500">Historical Trap Rate (30d)</p>
              <p className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
                {data.historicalTrapRatePct !== null ? `${data.historicalTrapRatePct.toFixed(1)}%` : 'Insufficient'}
              </p>
              <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                n = {data.historicalSamples} graded (min 6)
              </p>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
              <p className="text-[11px] text-slate-500">Triggered Signals</p>
              {data.reasons.length === 0 ? (
                <p className="mt-1.5 text-xs text-emerald-300/90">
                  No exhaustion or divergence warning triggered.
                </p>
              ) : (
                <ul className="mt-1 space-y-1 text-[11px] text-amber-200/90 list-disc pl-4">
                  {data.reasons.map((r, idx) => (
                    <li key={idx}>{r}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
