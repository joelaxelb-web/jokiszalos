import React, { useCallback, useEffect, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  FlaskConical,
  Play,
  Send,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  evaluateDailyCircuitBreaker,
  STRICT_DEFAULT_CIRCUIT_BREAKER,
  type CircuitBreakerConfig,
  type CircuitBreakerStatus,
} from '../utils/circuitBreaker';
import { assessChartContinuation } from '../utils/counterBrain';
import type { RecordedSignal } from '../utils/signalHistory';

interface SimulationResultRow {
  id: string;
  name: string;
  passed: boolean;
  expected: string;
  actual: string;
  status: CircuitBreakerStatus | null;
}

interface StoredAuditLesson {
  id: string;
  timestamp: number;
  passedCount: number;
  failedCount: number;
  summary: string;
}

function makeMockSignal(
  id: string,
  symbol: string,
  outcome: RecordedSignal['outcome'],
  roiPct: number,
  closedAt?: number
): RecordedSignal {
  const now = Date.now();
  return {
    id,
    mode: 'std',
    chainId: 'solana',
    mint: `SimMint_${id}`,
    pairAddress: `SimPair_${id}`,
    symbol,
    name: `Simulated ${symbol}`,
    entryPriceUsd: 1,
    currentPriceUsd: 1 + roiPct / 100,
    highPriceUsd: Math.max(1, 1 + roiPct / 100),
    lowPriceUsd: Math.min(1, 1 + roiPct / 100),
    tp1PriceUsd: 1.25,
    tp2PriceUsd: 1.5,
    slPriceUsd: 0.88,
    safetyScore: 88,
    trustScore: 84,
    roiPct,
    peakRoiPct: Math.max(0, roiPct),
    maxDrawdownPct: Math.min(0, roiPct),
    outcome,
    closedAtTp1: outcome === 'tp1_hit' && closedAt !== undefined,
    recordedAt: closedAt ?? now,
    lastUpdatedAt: closedAt ?? now,
    closedAt: outcome === 'active' ? undefined : (closedAt ?? now),
  };
}

export const LockoutSimulationPanel: React.FC = () => {
  const [results, setResults] = useState<SimulationResultRow[]>([]);
  const [customTp2, setCustomTp2] = useState(0);
  const [customNetRoi, setCustomNetRoi] = useState(0);
  const [customSl, setCustomSl] = useState(0);
  const [customOpen, setCustomOpen] = useState(0);
  const [customAutoMode, setCustomAutoMode] = useState(true);
  const [customStopOnTp2, setCustomStopOnTp2] = useState(true);
  const [customDailyTarget, setCustomDailyTarget] = useState(50);
  const [customMaxSl, setCustomMaxSl] = useState(1);
  const [customStatus, setCustomStatus] = useState<CircuitBreakerStatus | null>(null);
  const [sending, setSending] = useState(false);
  const [sendMsg, setSendMsg] = useState<string | null>(null);
  const [recentLessons, setRecentLessons] = useState<StoredAuditLesson[]>([]);

  const loadAuditLessons = useCallback(async () => {
    try {
      const res = await fetch('/api/brain/audit-lessons');
      if (!res.ok) return;
      const data = (await res.json()) as { lessons?: StoredAuditLesson[] };
      if (Array.isArray(data.lessons)) setRecentLessons(data.lessons.slice(0, 5));
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    void loadAuditLessons();
  }, [loadAuditLessons]);

  const runFullSuite = useCallback(() => {
    const now = Date.now();
    const yesterday = now - 24 * 3_600_000;
    const strictCfg: CircuitBreakerConfig = { ...STRICT_DEFAULT_CIRCUIT_BREAKER };

    const sTp2 = evaluateDailyCircuitBreaker(
      [makeMockSignal('t1', 'SOLSIM', 'tp2_hit', 52, now)],
      now,
      strictCfg
    );
    const sLive50 = evaluateDailyCircuitBreaker(
      [makeMockSignal('t2', 'WIFSIM', 'active', 51, undefined)],
      now,
      strictCfg
    );
    const sCum50 = evaluateDailyCircuitBreaker(
      [
        makeMockSignal('t3', 'PUMP1', 'tp1_hit', 26, now),
        makeMockSignal('t4', 'PUMP2', 'tp1_hit', 25, now),
      ],
      now,
      { ...strictCfg, stopOnSingleTp2: false, dailyProfitTargetPct: 50 }
    );
    const sSingleSl = evaluateDailyCircuitBreaker(
      [makeMockSignal('t5', 'DUMPSIM', 'sl_hit', -11, now)],
      now,
      strictCfg
    );
    const sYesterdaySl = evaluateDailyCircuitBreaker(
      [makeMockSignal('t6', 'OLDSIM', 'sl_hit', -12, yesterday)],
      now,
      strictCfg
    );
    const exhaustion = assessChartContinuation({
      priceChange5m: 0.4,
      priceChange1h: -1.5,
      buyRatio5m: 44,
      liquidityUsd: 12_000,
      volume1h: 2_500,
      top10HoldersPct: 48,
      safetyScore: 70,
      trustScore: 68,
      devDumpDetected: false,
      priorTradeCount: 2,
    });

    const rows: SimulationResultRow[] = [
      {
        id: 'tp2_closed',
        name: '1x TP2 (+50%) Closed Lockout',
        passed: sTp2.tripped && sTp2.stopReasonKind === 'tp2_once' && sTp2.profitTargetReached,
        expected: 'Locked (tp2_once, triggerSymbol=SOLSIM)',
        actual: `${sTp2.tripped ? 'Locked' : 'Open'} · ${sTp2.stopReasonKind ?? 'none'} · $${sTp2.triggerSymbol ?? '-'}`,
        status: sTp2,
      },
      {
        id: 'live_open_50',
        name: 'Live Open Position ≥ +50% Lockout',
        passed: sLive50.tripped && sLive50.stopReasonKind === 'tp2_once' && sLive50.profitTargetReached,
        expected: 'Locked immediately on +51% live ROI',
        actual: `${sLive50.tripped ? 'Locked' : 'Open'} · ${sLive50.stopReasonKind ?? 'none'} · $${sLive50.triggerSymbol ?? '-'}`,
        status: sLive50,
      },
      {
        id: 'cumulative_50',
        name: 'Cumulative Daily +50% Profit Lockout',
        passed: sCum50.tripped && sCum50.stopReasonKind === 'profit_target',
        expected: 'Locked (+51% vs +50% target)',
        actual: `${sCum50.tripped ? 'Locked' : 'Open'} · ${sCum50.netRoiTodayPct >= 0 ? '+' : ''}${sCum50.netRoiTodayPct}% (${sCum50.stopReasonKind ?? 'none'})`,
        status: sCum50,
      },
      {
        id: 'single_sl',
        name: 'Single Stop-Loss (1x SL) Safety Trigger',
        passed: sSingleSl.tripped && sSingleSl.stopReasonKind === 'sl_limit' && sSingleSl.singleSlTriggered,
        expected: 'Locked (1/1 SL, 48h ban triggered)',
        actual: `${sSingleSl.tripped ? 'Locked' : 'Open'} · ${sSingleSl.slHitsToday}/1 SL · $${sSingleSl.triggerSymbol ?? '-'}`,
        status: sSingleSl,
      },
      {
        id: 'yesterday_sl',
        name: 'Yesterday SL Isolation Check',
        passed: !sYesterdaySl.tripped && sYesterdaySl.slHitsToday === 0,
        expected: 'Open (ignores yesterday SL)',
        actual: `${sYesterdaySl.tripped ? 'Locked' : 'Open'} · ${sYesterdaySl.slHitsToday}/1 SL today`,
        status: sYesterdaySl,
      },
      {
        id: 'momentum_2x',
        name: '2-Trade Momentum Exhaustion Rule',
        passed: !exhaustion.allowReentryAfterTwoTrades,
        expected: 'Blocked (weak chart after 2 trades)',
        actual: exhaustion.allowReentryAfterTwoTrades ? 'Allowed (UNEXPECTED)' : 'Blocked ✓',
        status: null,
      },
    ];
    setResults(rows);
    setSendMsg(null);
  }, []);

  const runCustomSimulation = useCallback(() => {
    const now = Date.now();
    const signals: RecordedSignal[] = [];
    for (let i = 0; i < customTp2; i += 1) {
      signals.push(makeMockSignal(`ctp2-${i}`, `TP2_${i + 1}`, 'tp2_hit', 50, now));
    }
    if (customNetRoi !== 0) {
      signals.push(
        makeMockSignal(
          'croi',
          'CUMROI',
          customNetRoi > 0 ? 'tp1_hit' : 'sl_hit',
          customNetRoi,
          customNetRoi > 0 ? now : undefined
        )
      );
      if (customNetRoi < 0) {
        signals[signals.length - 1].closedAt = now;
      }
    }
    for (let i = 0; i < customSl; i += 1) {
      signals.push(makeMockSignal(`csl-${i}`, `SL_${i + 1}`, 'sl_hit', -10, now));
    }
    for (let i = 0; i < customOpen; i += 1) {
      signals.push(makeMockSignal(`copen-${i}`, `OPEN_${i + 1}`, 'active', 2, undefined));
    }
    const status = evaluateDailyCircuitBreaker(signals, now, {
      enabled: customAutoMode,
      maxDailySlHits: customMaxSl,
      maxDailyNetLossPct: -25,
      dailyProfitTargetPct: customDailyTarget,
      stopOnSingleTp2: customStopOnTp2,
      maxConcurrentOpen: 5,
      manualResumeDayKey: null,
    });
    setCustomStatus(status);
  }, [
    customAutoMode,
    customDailyTarget,
    customMaxSl,
    customNetRoi,
    customOpen,
    customSl,
    customStopOnTp2,
    customTp2,
  ]);

  const sendToDualBrainLearning = useCallback(async () => {
    if (results.length === 0) return;
    setSending(true);
    setSendMsg(null);
    try {
      const passedCount = results.filter((r) => r.passed).length;
      const failedCount = results.length - passedCount;
      const res = await fetch('/api/brain/audit-learn', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          source: 'simulation_panel',
          summary: `Lockout & SL Safety Audit: ${passedCount}/${results.length} passed (${failedCount} gaps)`,
          checks: results.map((r) => ({
            name: r.name,
            passed: r.passed,
            detail: r.actual,
          })),
          brain1Lessons: results.map(
            (r) =>
              `[Otak 1 Execution] ${r.passed ? 'ENFORCE' : 'TIGHTEN'}: ${r.name} -> ${r.actual}`
          ),
          brain2Lessons: results.map(
            (r) =>
              `[Otak 2 Judge] ${r.passed ? 'VERIFIED' : 'GAP_FLAGGED'}: ${r.name} (${r.expected})`
          ),
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to save audit lessons.');
      }
      setSendMsg(
        `Saved to Brain 1 & Brain 2 vault (${passedCount}/${results.length} checks logged for ongoing learning).`
      );
      await loadAuditLessons();
    } catch (err) {
      setSendMsg(err instanceof Error ? err.message : 'Failed to send audit results.');
    } finally {
      setSending(false);
    }
  }, [loadAuditLessons, results]);

  const passedTotal = results.filter((r) => r.passed).length;

  return (
    <section
      aria-label="Profit Lockout & Stop-Loss Simulation Panel"
      className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3.5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-cyan-400 shrink-0" />
            <h3 className="font-display text-base font-semibold text-slate-100">
              Lockout &amp; Stop-Loss Simulation Sandbox
            </h3>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed max-w-2xl">
            Safely test the 50% daily profit lockout, live +50% open trigger, single stop-loss safety stop, and 2-trade momentum rule without modifying real history. Send results directly to Brain 1 &amp; Brain 2 so every audit strengthens future decisions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={runFullSuite}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/45 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
          >
            <Play className="h-3.5 w-3.5" />
            <span>Run Safety Audit</span>
          </button>
          <button
            type="button"
            disabled={results.length === 0 || sending}
            onClick={() => void sendToDualBrainLearning()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/45 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-45"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{sending ? 'Saving...' : 'Teach Brain 1 & 2'}</span>
          </button>
        </div>
      </div>

      {sendMsg && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          {sendMsg}
        </div>
      )}

      {/* Automated Test Suite Results */}
      {results.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between font-mono text-[11px] text-slate-300">
            <span>Automated Gate Audit Results</span>
            <span
              className={
                passedTotal === results.length ? 'text-emerald-300 font-bold' : 'text-amber-300 font-bold'
              }
            >
              {passedTotal}/{results.length} Passed
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {results.map((row) => (
              <div
                key={row.id}
                className={`rounded-lg border p-3 text-xs space-y-1 ${
                  row.passed
                    ? 'border-emerald-500/35 bg-emerald-500/10'
                    : 'border-rose-500/40 bg-rose-500/10'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-100">{row.name}</span>
                  {row.passed ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                  ) : (
                    <XCircle className="h-4 w-4 text-rose-400 shrink-0" />
                  )}
                </div>
                <p className="font-mono text-[10px] text-slate-300">Expected: {row.expected}</p>
                <p className="font-mono text-[10px] text-slate-400">Actual: {row.actual}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Interactive Custom Sandbox */}
      <div className="rounded-xl border border-slate-800 bg-[#090D16] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wide text-slate-300">
            Custom Trigger Simulator
          </span>
          <button
            type="button"
            onClick={runCustomSimulation}
            className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-100 hover:border-cyan-500/50"
          >
            Simulate State
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono text-[11px]">
          <label className="space-y-1 text-slate-400">
            <span>TP2 Hits Today</span>
            <input
              type="number"
              min={0}
              max={5}
              value={customTp2}
              onChange={(e) => setCustomTp2(Number(e.target.value))}
              className="w-full rounded border border-slate-700 bg-[#0F1623] px-2 py-1 text-slate-100"
            />
          </label>
          <label className="space-y-1 text-slate-400">
            <span>Daily Net ROI (%)</span>
            <input
              type="number"
              min={-100}
              max={300}
              value={customNetRoi}
              onChange={(e) => setCustomNetRoi(Number(e.target.value))}
              className="w-full rounded border border-slate-700 bg-[#0F1623] px-2 py-1 text-slate-100"
            />
          </label>
          <label className="space-y-1 text-slate-400">
            <span>SL Hits Today</span>
            <input
              type="number"
              min={0}
              max={5}
              value={customSl}
              onChange={(e) => setCustomSl(Number(e.target.value))}
              className="w-full rounded border border-slate-700 bg-[#0F1623] px-2 py-1 text-slate-100"
            />
          </label>
          <label className="space-y-1 text-slate-400">
            <span>Open Signals</span>
            <input
              type="number"
              min={0}
              max={10}
              value={customOpen}
              onChange={(e) => setCustomOpen(Number(e.target.value))}
              className="w-full rounded border border-slate-700 bg-[#0F1623] px-2 py-1 text-slate-100"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-slate-300">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={customAutoMode}
              onChange={(e) => setCustomAutoMode(e.target.checked)}
            />
            <span>Guard AUTO</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={customStopOnTp2}
              onChange={(e) => setCustomStopOnTp2(e.target.checked)}
            />
            <span>1x TP2 Stop</span>
          </label>
          <label className="inline-flex items-center gap-1.5">
            <span className="text-slate-400">TP%</span>
            <select
              value={customDailyTarget}
              onChange={(e) => setCustomDailyTarget(Number(e.target.value))}
              className="rounded border border-slate-700 bg-[#0F1623] px-1.5 py-0.5 text-slate-200"
            >
              {[0, 25, 50, 75, 100].map((v) => (
                <option key={v} value={v}>
                  {v === 0 ? 'Manual' : `+${v}%`}
                </option>
              ))}
            </select>
          </label>
          <label className="inline-flex items-center gap-1.5">
            <span className="text-slate-400">Max SL</span>
            <select
              value={customMaxSl}
              onChange={(e) => setCustomMaxSl(Number(e.target.value))}
              className="rounded border border-slate-700 bg-[#0F1623] px-1.5 py-0.5 text-slate-200"
            >
              {[1, 2, 3].map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </div>

        {customStatus && (
          <div
            className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${
              customStatus.tripped && customStatus.profitTargetReached
                ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-100'
                : customStatus.tripped
                ? 'border-rose-500/45 bg-rose-500/12 text-rose-100'
                : 'border-slate-700 bg-[#0F1623] text-slate-200'
            }`}
          >
            {customStatus.tripped && !customStatus.profitTargetReached ? (
              <ShieldAlert className="h-4 w-4 text-rose-300 shrink-0 mt-0.5" />
            ) : (
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
            )}
            <div className="space-y-0.5">
              <p className="font-semibold">
                {customStatus.tripped
                  ? `LOCKED OUT — ${customStatus.reason}`
                  : 'ALLOWED — New recommendations remain active under this simulation'}
              </p>
              <p className="font-mono text-[10px] opacity-85">
                kind={customStatus.stopReasonKind ?? 'none'} · singleSl={String(customStatus.singleSlTriggered)} · tp2Today={customStatus.tp2HitsToday} · netRoi={customStatus.netRoiTodayPct}%
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Recent Stored Audit Lessons */}
      {recentLessons.length > 0 && (
        <div className="space-y-2 border-t border-slate-800 pt-3">
          <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-slate-300">
            <Brain className="h-3.5 w-3.5 text-emerald-400" />
            <span>Recent Audit Lessons Stored for Brain 1 &amp; Brain 2</span>
          </div>
          <div className="space-y-1.5">
            {recentLessons.map((lesson) => (
              <div
                key={lesson.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-[11px]"
              >
                <span className="text-slate-200 truncate">{lesson.summary}</span>
                <span className="font-mono text-[10px] text-slate-400 shrink-0 tabular-nums">
                  {lesson.passedCount} pass / {lesson.failedCount} fail ·{' '}
                  {new Date(lesson.timestamp).toLocaleTimeString('en-US')}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
