import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Scale } from 'lucide-react';
import type { TransparencyReport } from '../analytics/signalEvaluator';

const WINDOW_PRESETS = [
  { id: 'strict', label: '30d → 7d', trainDays: 30, testDays: 7 },
  { id: 'short', label: '7d → 1d', trainDays: 7, testDays: 1 },
] as const;

export const CalibrationSummary: React.FC = () => {
  const [presetId, setPresetId] = useState<'strict' | 'short'>('strict');
  const [report, setReport] = useState<TransparencyReport | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchReport = useCallback(async (trainDays: number, testDays: number, signal?: AbortSignal) => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/analytics/calibration-report?trainDays=${trainDays}&testDays=${testDays}`,
        { signal, headers: { accept: 'application/json' } }
      );
      if (!res.ok) return;
      const data = (await res.json()) as TransparencyReport;
      if (data && data.mode === 'read-only-research-analytics') {
        setReport(data);
      }
    } catch {
      // Keep UI quiet on abort or transient network failures
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const preset = WINDOW_PRESETS.find((p) => p.id === presetId) ?? WINDOW_PRESETS[0];
    const controller = new AbortController();
    void fetchReport(preset.trainDays, preset.testDays, controller.signal);
    return () => controller.abort();
  }, [presetId, fetchReport]);

  const activePreset = WINDOW_PRESETS.find((p) => p.id === presetId) ?? WINDOW_PRESETS[0];

  return (
    <section
      aria-label="Read-only walk-forward analytics evaluation"
      className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Scale className="h-4 w-4 text-emerald-400 shrink-0" />
            <h3 className="font-display text-base font-semibold text-slate-100">
              Out-of-Sample Evaluation (Walk-Forward)
            </h3>
            <span className="rounded border border-slate-700 bg-[#090D16] px-2 py-0.5 font-mono text-[10px] text-slate-400">
              Frozen SHA-256 Spec
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Calibrates weights strictly on prior training slices, then scores unseen future signals after modeled DEX fees &amp; slippage (0.2%–1.0%).
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex items-center rounded-lg border border-slate-800 bg-[#090D16] p-0.5 font-mono text-[11px]">
            {WINDOW_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPresetId(p.id)}
                className={`rounded-md px-2.5 py-1 transition-colors ${
                  presetId === p.id
                    ? 'bg-slate-800 text-emerald-300 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchReport(activePreset.trainDays, activePreset.testDays)}
            aria-label="Refresh walk-forward calibration report"
            className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-[#090D16] p-1.5 text-slate-300 hover:border-slate-600 hover:text-white disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {!report ? (
        <p className="text-xs text-slate-500">Loading walk-forward calibration report...</p>
      ) : report.sampleSize === 0 ? (
        <div className="rounded-lg border border-slate-800 bg-[#090D16] px-4 py-5 text-center space-y-1.5">
          <p className="text-xs font-medium text-slate-300">
            No settled out-of-sample signals recorded yet for the {activePreset.label} window.
          </p>
          <p className="text-[11px] text-slate-500">
            Switch to 7d → 1d for shorter history or wait until signals complete a full train/test cycle.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400 tabular-nums">
            <span>
              Period: {report.periodStartIso.slice(0, 10)} → {report.periodEndIso.slice(0, 10)}
            </span>
            <span>
              Samples: {report.sampleSize} (W: {report.wins} · L: {report.losses} · Exp: {report.expired})
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
              <p className="text-[11px] text-slate-500">Net Win Rate</p>
              <p className="mt-1 font-mono text-base font-semibold text-emerald-300 tabular-nums">
                {report.winRatePct.toFixed(2)}%
              </p>
              <p className="font-mono text-[10px] text-slate-500">after fees/slippage</p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
              <p className="text-[11px] text-slate-500">Avg Win / Loss</p>
              <p className="mt-1 font-mono text-sm font-semibold text-slate-100 tabular-nums">
                +{report.avgWinPct.toFixed(1)}% / {report.avgLossPct.toFixed(1)}%
              </p>
              <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                Ratio: {report.winLossRatio ?? 'N/A'}
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
              <p className="text-[11px] text-slate-500">Expectancy</p>
              <p
                className={`mt-1 font-mono text-base font-semibold tabular-nums ${
                  report.expectancyPct >= 0 ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {report.expectancyPct >= 0 ? '+' : ''}
                {report.expectancyPct.toFixed(2)}%
              </p>
              <p className="font-mono text-[10px] text-slate-500">per signal</p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
              <p className="text-[11px] text-slate-500">Max Drawdown</p>
              <p className="mt-1 font-mono text-base font-semibold text-rose-300 tabular-nums">
                -{report.maxDrawdownPct.toFixed(2)}%
              </p>
              <p className="font-mono text-[10px] text-slate-500">peak-to-trough</p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
              <p className="text-[11px] text-slate-500">Brier Score</p>
              <p className="mt-1 font-mono text-base font-semibold text-cyan-300 tabular-nums">
                {report.brierScore.toFixed(4)}
              </p>
              <p className="font-mono text-[10px] text-slate-500">0 = perfect cal.</p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#090D16]">
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead className="border-b border-slate-800 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="px-3.5 py-2.5">AI Confidence</th>
                  <th className="px-3.5 py-2.5">Samples</th>
                  <th className="px-3.5 py-2.5">Avg Predicted</th>
                  <th className="px-3.5 py-2.5">Observed Win Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {report.calibrationBuckets.map((b) => (
                  <tr key={b.bucket} className="text-slate-200">
                    <td className="px-3.5 py-2">{b.bucket}</td>
                    <td className="px-3.5 py-2 text-slate-400">{b.count}</td>
                    <td className="px-3.5 py-2">
                      {b.count > 0 ? `${(b.avgPredictedProb * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="px-3.5 py-2 text-emerald-300">
                      {b.count > 0 ? `${(b.observedWinRate * 100).toFixed(1)}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
            <span>
              Active Weights: Whale {(report.activeWeights.whale * 100).toFixed(0)}% · Fib{' '}
              {(report.activeWeights.fib * 100).toFixed(0)}% · Sentiment{' '}
              {(report.activeWeights.sentiment * 100).toFixed(0)}% (min{' '}
              {report.activeWeights.minCompositeScore.toFixed(2)})
            </span>
          </div>
        </div>
      )}

      {report && (
        <p className="text-[11px] leading-relaxed text-slate-500 border-t border-slate-800/80 pt-3">
          {report.disclaimer}
        </p>
      )}
    </section>
  );
};
