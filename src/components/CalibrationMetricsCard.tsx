import React, { useCallback, useEffect, useState } from 'react';
import { Activity, AlertTriangle, Layers, RefreshCw, ShieldCheck } from 'lucide-react';

interface BucketMetrics {
  sampleSize: number;
  wins: number;
  losses: number;
  expired: number;
  winRatePct: number | null;
  expectancyPct: number | null;
  avgWinPct: number | null;
  avgLossPct: number | null;
  profitFactor: number | null;
  lowSampleWarning: boolean;
}

interface MetricsPayload {
  windowDays: number;
  overall: BucketMetrics & { openCount: number };
  byRegime: {
    trend_up: BucketMetrics;
    trend_down: BucketMetrics;
    range: BucketMetrics;
  };
  dailySeries: Array<{ day: string; wins: number; losses: number; dailyNetPct: number }>;
  activeConfig: {
    version: string;
    minConfidence: number;
    strictTightenLevel: number;
    totalAuditLessons: number;
  };
  shadowCandidate: {
    version: string;
    minConfidence: number;
    sampleSize: number;
    requiredSamples: number;
    readinessPct: number;
    readyForPromotion: boolean;
  };
  tieredWatchlist?: {
    T0: string[];
    T1: string[];
    T2: string[];
    halfLifeHours: number;
  };
  sentimentCache?: {
    symbolsCached: number;
    servedHits: number;
    deltaRecomputes: number;
  };
  aiDirectBrowserCalls?: number;
  methodology: string;
  updatedAt: number;
}

const REGIME_LABELS: Array<{ key: 'trend_up' | 'trend_down' | 'range'; label: string; accent: string }> = [
  { key: 'trend_up', label: 'Trend Up', accent: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10' },
  { key: 'trend_down', label: 'Trend Down', accent: 'text-rose-300 border-rose-500/30 bg-rose-500/10' },
  { key: 'range', label: 'Range / Sideways', accent: 'text-cyan-300 border-cyan-500/30 bg-cyan-500/10' },
];

const fmtPct = (v: number | null | undefined, signed = false): string => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  return `${signed && v > 0 ? '+' : ''}${v.toFixed(2)}%`;
};

const fmtNum = (v: number | null | undefined): string => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  return v.toFixed(2);
};

export const CalibrationMetricsCard: React.FC = () => {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [data, setData] = useState<MetricsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMetrics = useCallback(async (selectedDays: 7 | 30 | 90) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/metrics?days=${selectedDays}`, {
        headers: { accept: 'application/json' },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as MetricsPayload;
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load evaluation metrics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMetrics(days);
  }, [days, loadMetrics]);

  const progressPct = Math.min(100, Math.max(0, data?.shadowCandidate.readinessPct ?? 0));

  return (
    <section className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="h-4 w-4 text-cyan-400 shrink-0" />
            <h3 className="font-display text-base font-semibold text-slate-100">
              Closed-Loop Calibration Metrics (Read-Only)
            </h3>
            {data?.overall.lowSampleWarning && (
              <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                <AlertTriangle className="h-3 w-3" />
                Low sample (&lt; 30)
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400">
            Historical outcome ledger after 0.2% estimated round-trip fee &amp; slippage. Zero browser-triggered LLM calls.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex items-center rounded-lg border border-slate-800 bg-[#090D16] p-0.5 font-mono text-[11px]">
            {([7, 30, 90] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setDays(w)}
                className={`rounded-md px-2.5 py-1 transition-colors ${
                  days === w
                    ? 'bg-slate-800 text-cyan-300 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {w}d
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void loadMetrics(days)}
            disabled={loading}
            aria-label="Refresh calibration metrics"
            className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-[#090D16] p-1.5 text-slate-300 hover:border-slate-600 hover:text-white disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          Failed to fetch calibration snapshot ({error}).
        </div>
      )}

      {data && (
        <>
          {/* Overall Metrics Grid */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
              <p className="text-[11px] text-slate-500">Samples</p>
              <p className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
                {data.overall.sampleSize}
              </p>
              <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                {data.overall.wins}W · {data.overall.losses}L
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
              <p className="text-[11px] text-slate-500">Win Rate</p>
              <p className="mt-1 font-mono text-base font-semibold text-emerald-300 tabular-nums">
                {fmtPct(data.overall.winRatePct)}
              </p>
              <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                {days}d window
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
              <p className="text-[11px] text-slate-500">Expectancy</p>
              <p
                className={`mt-1 font-mono text-base font-semibold tabular-nums ${
                  (data.overall.expectancyPct ?? 0) >= 0 ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {fmtPct(data.overall.expectancyPct, true)}
              </p>
              <p className="font-mono text-[10px] text-slate-500">net / trade</p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
              <p className="text-[11px] text-slate-500">Profit Factor</p>
              <p className="mt-1 font-mono text-base font-semibold text-cyan-300 tabular-nums">
                {fmtNum(data.overall.profitFactor)}
              </p>
              <p className="font-mono text-[10px] text-slate-500">
                gross W / |L|
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
              <p className="text-[11px] text-slate-500">Expired / Open</p>
              <p className="mt-1 font-mono text-base font-semibold text-slate-200 tabular-nums">
                {data.overall.expired} / {data.overall.openCount}
              </p>
              <p className="font-mono text-[10px] text-slate-500">24h expiry</p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
              <p className="text-[11px] text-slate-500">Min Confidence</p>
              <p className="mt-1 font-mono text-base font-semibold text-amber-300 tabular-nums">
                {(data.activeConfig.minConfidence * 100).toFixed(0)}%
              </p>
              <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                {data.activeConfig.totalAuditLessons} audits
              </p>
            </div>
          </div>

          {/* Per-Regime Breakdown */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {REGIME_LABELS.map(({ key, label, accent }) => {
              const b = data.byRegime[key];
              return (
                <div
                  key={key}
                  className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`inline-block rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${accent}`}>
                      {label}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      n = {b.sampleSize}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                    <div>
                      <p className="text-[10px] text-slate-500">Win Rate</p>
                      <p className="text-slate-100 font-semibold">{fmtPct(b.winRatePct)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-500">Expectancy</p>
                      <p className={(b.expectancyPct ?? 0) >= 0 ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
                        {fmtPct(b.expectancyPct, true)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-500">PF</p>
                      <p className="text-cyan-300 font-semibold">{fmtNum(b.profitFactor)}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Shadow Promotion Gate & Tiered Watchlist */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            <div className="lg:col-span-7 rounded-lg border border-slate-800 bg-[#090D16] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Shadow Promotion Gate ({data.shadowCandidate.version})</span>
                </div>
                <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                  {data.shadowCandidate.sampleSize} / {data.shadowCandidate.requiredSamples} resolved ({progressPct.toFixed(0)}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded bg-slate-800">
                <div
                  className={`h-full transition-all duration-300 ${
                    data.shadowCandidate.readyForPromotion ? 'bg-emerald-400' : 'bg-cyan-500'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500">
                {data.shadowCandidate.readyForPromotion
                  ? 'Sample threshold reached. Candidate is eligible if net expectancy beats active config.'
                  : 'New calibrated configs stay in SHADOW until 100 resolved WIN/LOSS samples confirm higher positive expectancy.'}
              </p>
            </div>

            <div className="lg:col-span-5 rounded-lg border border-slate-800 bg-[#090D16] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
                  <Layers className="h-3.5 w-3.5 text-amber-400" />
                  <span>Tiered Watchlist (6h Half-Life)</span>
                </div>
                <span className="font-mono text-[10px] text-emerald-400 tabular-nums">
                  AI browser calls: {data.aiDirectBrowserCalls ?? 0}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                <div className="rounded border border-slate-800 bg-[#0F1623] px-2.5 py-2">
                  <p className="text-[10px] text-slate-500">T0 Core</p>
                  <p className="text-slate-100 font-semibold">{data.tieredWatchlist?.T0.length ?? 4}</p>
                </div>
                <div className="rounded border border-slate-800 bg-[#0F1623] px-2.5 py-2">
                  <p className="text-[10px] text-amber-400">T1 Hot</p>
                  <p className="text-amber-300 font-semibold">{data.tieredWatchlist?.T1.length ?? 0}</p>
                </div>
                <div className="rounded border border-slate-800 bg-[#0F1623] px-2.5 py-2">
                  <p className="text-[10px] text-cyan-400">T2 Warm</p>
                  <p className="text-cyan-300 font-semibold">{data.tieredWatchlist?.T2.length ?? 0}</p>
                </div>
              </div>
              {data.sentimentCache && (
                <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                  Cache hits: {data.sentimentCache.servedHits} · Recomputes: {data.sentimentCache.deltaRecomputes} · Cached: {data.sentimentCache.symbolsCached}
                </p>
              )}
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-slate-500 border-t border-slate-800/80 pt-3">
            {data.methodology}
          </p>
        </>
      )}
    </section>
  );
};
