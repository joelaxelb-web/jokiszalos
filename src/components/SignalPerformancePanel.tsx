import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart2,
  Bell,
  BellOff,
  History,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  clearSignalHistory,
  computeSignalStats,
  deleteSignalById,
  isTpSlAlertsEnabled,
  loadSignalHistory,
  refreshSignalPricesLive,
  setTpSlAlertsEnabled,
  type RecordedSignal,
  type SignalMode,
} from '../utils/signalHistory';
import { ADAPTIVE_UPDATE_EVENT } from '../utils/adaptiveLearning';
import {
  CIRCUIT_BREAKER_EVENT,
  evaluateDailyCircuitBreaker,
  loadCircuitBreakerConfig,
  resetCircuitBreakerToStrictDefaults,
  saveCircuitBreakerConfig,
  type CircuitBreakerConfig,
} from '../utils/circuitBreaker';
import {
  loadDailyDigestPref,
  saveDailyDigestPref,
  sendDailyTelegramDigest,
} from '../utils/telegramDigest';
import {
  formatPrice,
  formatSignedPct,
  getPumpFunChainMeta,
} from '../utils/solanaWallet';
import { TpSlDistanceBar } from './TpSlDistanceBar';

interface SignalPerformancePanelProps {
  mode: SignalMode;
  refreshNonce?: number;
  title?: string;
  onInspectSymbol?: (symbolOrMint: string) => void;
}

function getExecutionBadge(sig: RecordedSignal): { label: string; className: string; title?: string } {
  if (sig.outcome === 'tp2_hit') {
    return {
      label: 'TP2 +50%',
      className: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300',
    };
  }
  if (sig.outcome === 'sl_hit') {
    return {
      label: 'SL · 48H BAN',
      className: 'border-rose-500/45 bg-rose-500/15 text-rose-300',
      title: 'Stop-loss triggered and isolated for 48 hours',
    };
  }
  if (sig.outcome === 'tp1_hit') {
    if (sig.closeReason === 'tp1_trailing_exit') {
      return {
        label: 'TRAILING LOCK',
        className: 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200',
        title: 'Closed via protected trailing profit floor while hunting TP2',
      };
    }
    if (sig.tp2HuntActive && !sig.closedAt) {
      const floorText =
        typeof sig.trailingFloorPriceUsd === 'number'
          ? ` (floor ${formatPrice(sig.trailingFloorPriceUsd)})`
          : '';
      return {
        label: 'HUNTING TP2',
        className: 'border-amber-500/45 bg-amber-500/15 text-amber-200',
        title: `TP1 reached — trailing toward TP2 with protected profit floor${floorText}`,
      };
    }
    return {
      label: 'TP1 LOCKED',
      className: 'border-emerald-500/45 bg-emerald-500/12 text-emerald-300',
      title: 'Closed immediately at TP1 to lock consistent profit',
    };
  }
  return {
    label: 'Active',
    className: 'border-slate-700 bg-slate-800/80 text-slate-300',
  };
}

function formatSignalAge(ts: number): string {
  const diffMin = Math.max(1, Math.round((Date.now() - ts) / 60_000));
  if (diffMin < 60) return `${diffMin}m`;
  const h = Math.floor(diffMin / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  return `${d}d`;
}

export const SignalPerformancePanel: React.FC<SignalPerformancePanelProps> = React.memo(
  ({ mode, refreshNonce = 0, title = 'Signal Performance & History', onInspectSymbol }) => {
    const [signals, setSignals] = useState<RecordedSignal[]>(() =>
      loadSignalHistory().filter((s) => s.mode === mode)
    );
    const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'closed'>('all');
    const [chainFilter, setChainFilter] = useState<string>('all');
    const [updating, setUpdating] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const [alertsOn, setAlertsOn] = useState<boolean>(() => isTpSlAlertsEnabled());
    const [cbConfig, setCbConfig] = useState<CircuitBreakerConfig>(() => loadCircuitBreakerConfig());
    const [sendingDigest, setSendingDigest] = useState(false);
    const [digestMsg, setDigestMsg] = useState<{ text: string; ok: boolean } | null>(null);
    const [autoDigest, setAutoDigest] = useState<boolean>(() => loadDailyDigestPref().autoEnabled);

    useEffect(() => {
      const syncCb = () => setCbConfig(loadCircuitBreakerConfig());
      window.addEventListener(CIRCUIT_BREAKER_EVENT, syncCb);
      return () => window.removeEventListener(CIRCUIT_BREAKER_EVENT, syncCb);
    }, []);

    const handleUpdateCb = (patch: Partial<CircuitBreakerConfig>) => {
      setCbConfig(saveCircuitBreakerConfig({ ...cbConfig, ...patch }));
    };

    const handleSendDigest = useCallback(async () => {
      setSendingDigest(true);
      setDigestMsg(null);
      try {
        const res = await sendDailyTelegramDigest(loadSignalHistory());
        setDigestMsg({ text: res.message, ok: res.sent });
      } finally {
        setSendingDigest(false);
      }
    }, []);

    const handleToggleAutoDigest = () => {
      const next = !autoDigest;
      setAutoDigest(next);
      const prev = loadDailyDigestPref();
      saveDailyDigestPref({ ...prev, autoEnabled: next });
    };

    // Optional once-per-day auto Telegram digest when enabled and signals exist
    useEffect(() => {
      if (!autoDigest || signals.length === 0) return;
      const pref = loadDailyDigestPref();
      const today = new Date();
      const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      if (pref.lastSentDayKey === todayKey || today.getHours() < 20) return;
      void sendDailyTelegramDigest(loadSignalHistory());
    }, [autoDigest, signals.length]);

    const handleToggleAlerts = () => {
      const next = !alertsOn;
      setAlertsOn(next);
      setTpSlAlertsEnabled(next);
      if (next && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
        void Notification.requestPermission().catch(() => {});
      }
    };

    useEffect(() => {
      setSignals(loadSignalHistory().filter((s) => s.mode === mode));
    }, [mode, refreshNonce]);

    const handleRefreshLive = useCallback(async () => {
      setUpdating(true);
      try {
        const updated = await refreshSignalPricesLive(mode);
        setSignals(updated.filter((s) => s.mode === mode));
        window.dispatchEvent(new CustomEvent(ADAPTIVE_UPDATE_EVENT, { detail: { mode } }));
      } finally {
        setUpdating(false);
      }
    }, [mode]);

    useEffect(() => {
      const id = window.setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        const activeCount = loadSignalHistory().filter(
          (s) => s.mode === mode && (s.outcome === 'active' || s.outcome === 'tp1_hit')
        ).length;
        if (activeCount > 0) {
          void handleRefreshLive();
        }
      }, 60_000);
      return () => window.clearInterval(id);
    }, [handleRefreshLive, mode]);

    const availableChains = useMemo(() => {
      const map = new Map<string, { id: string; label: string; count: number }>();
      for (const sig of signals) {
        const meta = getPumpFunChainMeta(sig.chainId, sig.mint);
        const existing = map.get(meta.id);
        if (existing) {
          existing.count += 1;
        } else {
          map.set(meta.id, { id: meta.id, label: meta.shortLabel, count: 1 });
        }
      }
      const order = ['solana', 'base', 'bsc', 'ethereum', 'arbitrum', 'polygon', 'optimism'];
      return Array.from(map.values()).sort((a, b) => {
        const ia = order.indexOf(a.id);
        const ib = order.indexOf(b.id);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return b.count - a.count;
      });
    }, [signals]);

    const activeChainFilter =
      chainFilter === 'all' || availableChains.some((c) => c.id === chainFilter)
        ? chainFilter
        : 'all';

    const chainSignals = useMemo(() => {
      if (activeChainFilter === 'all') return signals;
      return signals.filter(
        (s) => getPumpFunChainMeta(s.chainId, s.mint).id === activeChainFilter
      );
    }, [signals, activeChainFilter]);

    const stats = useMemo(() => computeSignalStats(chainSignals), [chainSignals]);

    const wrTrend = useMemo(() => {
      const decided = chainSignals
        .filter(
          (s) => s.outcome === 'tp1_hit' || s.outcome === 'tp2_hit' || s.outcome === 'sl_hit'
        )
        .slice()
        .sort((a, b) => (a.closedAt ?? a.recordedAt) - (b.closedAt ?? b.recordedAt));
      let wins = 0;
      const points = decided.map((sig, idx) => {
        if (sig.outcome === 'tp1_hit' || sig.outcome === 'tp2_hit') wins += 1;
        return {
          idx: idx + 1,
          pct: (wins / (idx + 1)) * 100,
          win: sig.outcome === 'tp1_hit' || sig.outcome === 'tp2_hit',
        };
      });
      return points;
    }, [chainSignals]);

    const drawdownCurve = useMemo(() => {
      const decided = chainSignals
        .filter(
          (s) => s.outcome === 'tp1_hit' || s.outcome === 'tp2_hit' || s.outcome === 'sl_hit'
        )
        .slice()
        .sort((a, b) => (a.closedAt ?? a.recordedAt) - (b.closedAt ?? b.recordedAt));
      let equity = 0;
      let peak = 0;
      let worstDd = 0;
      const points = decided.map((sig, idx) => {
        equity += sig.roiPct;
        if (equity > peak) peak = equity;
        const dd = equity - peak; // <= 0
        if (dd < worstDd) worstDd = dd;
        return { idx: idx + 1, dd, equity };
      });
      return { points, worstDd };
    }, [chainSignals]);

    const bestHourBlocks = useMemo(() => {
      const buckets = [
        { label: '00–04', start: 0, end: 4, wins: 0, losses: 0, roiSum: 0, count: 0 },
        { label: '04–08', start: 4, end: 8, wins: 0, losses: 0, roiSum: 0, count: 0 },
        { label: '08–12', start: 8, end: 12, wins: 0, losses: 0, roiSum: 0, count: 0 },
        { label: '12–16', start: 12, end: 16, wins: 0, losses: 0, roiSum: 0, count: 0 },
        { label: '16–20', start: 16, end: 20, wins: 0, losses: 0, roiSum: 0, count: 0 },
        { label: '20–24', start: 20, end: 24, wins: 0, losses: 0, roiSum: 0, count: 0 },
      ];
      for (const s of chainSignals) {
        if (s.outcome !== 'tp1_hit' && s.outcome !== 'tp2_hit' && s.outcome !== 'sl_hit') continue;
        const hour = new Date(s.recordedAt).getHours();
        const b = buckets.find((x) => hour >= x.start && hour < x.end) ?? buckets[0];
        b.count += 1;
        b.roiSum += s.roiPct;
        if (s.outcome === 'tp1_hit' || s.outcome === 'tp2_hit') b.wins += 1;
        else b.losses += 1;
      }
      const populated = buckets.filter((b) => b.count > 0);
      let bestLabel: string | null = null;
      let bestScore = -Infinity;
      for (const b of populated) {
        const wr = (b.wins / b.count) * 100;
        const avgRoi = b.roiSum / b.count;
        const score = wr * 0.6 + avgRoi * 1.2 + Math.min(3, b.count) * 4;
        if (score > bestScore) {
          bestScore = score;
          bestLabel = b.label;
        }
      }
      return {
        buckets: buckets.map((b) => ({
          ...b,
          wr: b.count > 0 ? (b.wins / b.count) * 100 : 0,
          avgRoi: b.count > 0 ? b.roiSum / b.count : 0,
        })),
        totalDecided: populated.reduce((acc, b) => acc + b.count, 0),
        bestLabel,
      };
    }, [chainSignals]);

    const circuitStatus = useMemo(
      () => evaluateDailyCircuitBreaker(loadSignalHistory(), Date.now(), cbConfig),
      [signals, cbConfig]
    );

    const visibleSignals = useMemo(() => {
      const isClosedSig = (s: RecordedSignal) =>
        s.outcome === 'tp2_hit' ||
        s.outcome === 'sl_hit' ||
        (s.outcome === 'tp1_hit' && Boolean(s.closedAt || s.closedAtTp1));
      if (statusFilter === 'active') {
        return chainSignals.filter((s) => !isClosedSig(s));
      }
      if (statusFilter === 'closed') {
        return chainSignals.filter(isClosedSig);
      }
      return chainSignals;
    }, [chainSignals, statusFilter]);

    const handleDelete = (id: string) => {
      setSignals(deleteSignalById(id).filter((s) => s.mode === mode));
      window.dispatchEvent(new CustomEvent(ADAPTIVE_UPDATE_EVENT, { detail: { mode } }));
    };

    const handleClear = () => {
      setSignals(clearSignalHistory(mode).filter((s) => s.mode === mode));
      window.dispatchEvent(new CustomEvent(ADAPTIVE_UPDATE_EVENT, { detail: { mode } }));
    };

    const trendLatestPct = wrTrend.length > 0 ? wrTrend[wrTrend.length - 1].pct : 0;
    const trendStartPct = wrTrend.length > 0 ? wrTrend[0].pct : 0;
    const trendIsStrong = trendLatestPct >= 50;
    const chartW = 320;
    const chartH = 56;
    const padX = 6;
    const padY = 6;
    const trendCoords =
      wrTrend.length >= 2
        ? wrTrend.map((pt, i) => {
            const x = padX + (i / (wrTrend.length - 1)) * (chartW - padX * 2);
            const y = padY + (1 - pt.pct / 100) * (chartH - padY * 2);
            return { x, y, pct: pt.pct };
          })
        : [];
    const trendLinePath =
      trendCoords.length >= 2
        ? trendCoords.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
        : '';
    const trendAreaPath =
      trendCoords.length >= 2
        ? `${trendLinePath} L${trendCoords[trendCoords.length - 1].x.toFixed(1)},${(chartH - padY).toFixed(1)} L${trendCoords[0].x.toFixed(1)},${(chartH - padY).toFixed(1)} Z`
        : '';
    const gradId = `wr-grad-${mode}`;
    const ddGradId = `dd-grad-${mode}`;
    const ddMaxDepth = Math.max(10, Math.abs(drawdownCurve.worstDd));
    const ddCoords =
      drawdownCurve.points.length >= 2
        ? drawdownCurve.points.map((pt, i) => {
            const x = padX + (i / (drawdownCurve.points.length - 1)) * (chartW - padX * 2);
            const y = padY + (Math.abs(pt.dd) / ddMaxDepth) * (chartH - padY * 2);
            return { x, y, dd: pt.dd };
          })
        : [];
    const ddLinePath =
      ddCoords.length >= 2
        ? ddCoords.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
        : '';
    const ddAreaPath =
      ddCoords.length >= 2
        ? `M${ddCoords[0].x.toFixed(1)},${padY} ${ddCoords.map((p) => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')} L${ddCoords[ddCoords.length - 1].x.toFixed(1)},${padY} Z`
        : '';

    return (
      <div className="rounded-xl border border-slate-800 bg-[#090D16] p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex items-center gap-2 text-left min-w-0"
          >
            <History className="h-4 w-4 text-cyan-400 shrink-0" />
            <span className="text-xs sm:text-sm font-semibold text-slate-100 truncate">
              {title}
            </span>
            <span className="rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-300 tabular-nums shrink-0">
              {stats.total} logged
            </span>
          </button>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleToggleAlerts}
              title="Sound & browser push alerts for TP/SL hits"
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                alertsOn
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                  : 'border-slate-700 bg-[#0F1623] text-slate-400 hover:text-slate-200'
              }`}
            >
              {alertsOn ? <Bell className="h-3 w-3" /> : <BellOff className="h-3 w-3" />}
              <span>{alertsOn ? 'TP/SL Alerts' : 'Muted'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSendDigest()}
              disabled={sendingDigest}
              title="Send 24h ROI & win-rate summary to Telegram"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-45"
            >
              <Send className={`h-3 w-3 ${sendingDigest ? 'animate-pulse' : ''}`} />
              <span>Daily Digest</span>
            </button>
            <button
              type="button"
              onClick={() => void handleRefreshLive()}
              disabled={updating || signals.length === 0}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0F1623] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-cyan-500/45 disabled:opacity-40"
            >
              <RefreshCw className={`h-3 w-3 ${updating ? 'animate-spin' : ''}`} />
              <span>Update ROI</span>
            </button>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex min-h-[34px] items-center rounded-lg border border-slate-700 bg-[#0F1623] px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:border-cyan-500/45"
            >
              {expanded ? 'Hide Log' : 'View Log'}
            </button>
          </div>
        </div>

        {digestMsg && (
          <div
            className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-[11px] ${
              digestMsg.ok
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                : 'border-amber-500/35 bg-amber-500/10 text-amber-200'
            }`}
          >
            <span>{digestMsg.text}</span>
            <button
              type="button"
              onClick={() => setDigestMsg(null)}
              className="font-mono text-[10px] underline underline-offset-2 opacity-80"
            >
              OK
            </button>
          </div>
        )}

        {/* Daily Guard Circuit Breaker Strip (SL Cap, Max Loss, Profit Target, 1x TP2 Stop, Open Cap) */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] ${
            circuitStatus.tripped && circuitStatus.profitTargetReached
              ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-100'
              : circuitStatus.tripped
              ? 'border-rose-500/45 bg-rose-500/12 text-rose-100'
              : 'border-slate-800/80 bg-[#0F1623] text-slate-300'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {circuitStatus.tripped && !circuitStatus.profitTargetReached ? (
              <ShieldAlert className="h-3.5 w-3.5 text-rose-300 shrink-0" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            )}
            <span className="font-medium">
              {circuitStatus.tripped
                ? `Recommendations Paused · ${circuitStatus.reason}`
                : `Daily Guard: ${circuitStatus.slHitsToday}/${cbConfig.maxDailySlHits} SL · Open ${circuitStatus.openCount}${cbConfig.maxConcurrentOpen > 0 ? `/${cbConfig.maxConcurrentOpen}` : ''} · Today ${formatSignedPct(circuitStatus.netRoiTodayPct)}${cbConfig.dailyProfitTargetPct > 0 ? ` / +${cbConfig.dailyProfitTargetPct}%` : ''}`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
            <label className="inline-flex items-center gap-1 text-slate-400" title="Auto-stop after this many SL hits today">
              <span>SL</span>
              <select
                aria-label="Max daily stop-loss hits"
                value={cbConfig.maxDailySlHits}
                onChange={(e) => handleUpdateCb({ maxDailySlHits: Number(e.target.value) })}
                className="rounded border border-slate-700 bg-[#090D16] px-1 py-0.5 text-slate-200"
              >
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
            <label className="inline-flex items-center gap-1 text-slate-400" title="Auto-stop when today net loss reaches this limit">
              <span>Max</span>
              <select
                aria-label="Max daily net loss percent"
                value={cbConfig.maxDailyNetLossPct}
                onChange={(e) => handleUpdateCb({ maxDailyNetLossPct: Number(e.target.value) })}
                className="rounded border border-slate-700 bg-[#090D16] px-1 py-0.5 text-slate-200"
              >
                {[-15, -25, -35, -50].map((v) => (
                  <option key={v} value={v}>{v}%</option>
                ))}
              </select>
            </label>
            <label className="inline-flex items-center gap-1 text-slate-400" title="Auto-pause after reaching daily profit target">
              <span>TP</span>
              <select
                aria-label="Daily profit target percent"
                value={cbConfig.dailyProfitTargetPct}
                onChange={(e) => handleUpdateCb({ dailyProfitTargetPct: Number(e.target.value) })}
                className="rounded border border-slate-700 bg-[#090D16] px-1 py-0.5 text-slate-200"
              >
                {[0, 25, 50, 75, 100, 150].map((v) => (
                  <option key={v} value={v}>{v === 0 ? 'Manual' : `+${v}%`}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => handleUpdateCb({ stopOnSingleTp2: !cbConfig.stopOnSingleTp2 })}
              title="Automatically pause new recommendations after hitting 1x TP2 (+50%) profit today"
              className={`rounded border px-1.5 py-0.5 transition-colors ${
                cbConfig.stopOnSingleTp2
                  ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                  : 'border-slate-700 bg-[#090D16] text-slate-400 hover:text-slate-200'
              }`}
            >
              1x TP2: {cbConfig.stopOnSingleTp2 ? 'AUTO' : 'MANUAL'}
            </button>
            <label className="inline-flex items-center gap-1 text-slate-400" title="Max concurrent open signals">
              <span>Open</span>
              <select
                aria-label="Max concurrent open signals"
                value={cbConfig.maxConcurrentOpen}
                onChange={(e) => handleUpdateCb({ maxConcurrentOpen: Number(e.target.value) })}
                className="rounded border border-slate-700 bg-[#090D16] px-1 py-0.5 text-slate-200"
              >
                {[0, 2, 3, 4, 5, 8, 10].map((n) => (
                  <option key={n} value={n}>{n === 0 ? 'Off' : n}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={handleToggleAutoDigest}
              className={`rounded border px-1.5 py-0.5 transition-colors ${
                autoDigest
                  ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200'
                  : 'border-slate-700 bg-[#090D16] text-slate-400 hover:text-slate-200'
              }`}
              title="Automatically send daily ROI digest to Telegram after 20:00 local time"
            >
              Auto 24h: {autoDigest ? 'ON' : 'OFF'}
            </button>
            {circuitStatus.tripped ? (
              <button
                type="button"
                onClick={() => handleUpdateCb({ manualResumeDayKey: circuitStatus.dayKey })}
                className="rounded border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 text-amber-200 hover:bg-amber-500/25"
              >
                Resume
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  handleUpdateCb({
                    enabled: !cbConfig.enabled,
                    manualResumeDayKey: null,
                  })
                }
                className={`rounded border px-1.5 py-0.5 ${
                  cbConfig.enabled
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                    : 'border-slate-700 bg-[#090D16] text-slate-400'
                }`}
              >
                {cbConfig.enabled ? 'AUTO' : 'MANUAL'}
              </button>
            )}
            {(!cbConfig.enabled ||
              cbConfig.maxDailySlHits > 1 ||
              cbConfig.dailyProfitTargetPct !== 50 ||
              !cbConfig.stopOnSingleTp2) && (
              <button
                type="button"
                onClick={() => setCbConfig(resetCircuitBreakerToStrictDefaults())}
                title="Reset to strict defaults: AUTO, 1x SL, +50% TP target, 1x TP2 stop"
                className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-emerald-200 hover:bg-emerald-500/25"
              >
                Strict 50%/1SL
              </button>
            )}
          </div>
        </div>

        {availableChains.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setChainFilter('all')}
              className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors tabular-nums ${
                activeChainFilter === 'all'
                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                  : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:text-slate-200'
              }`}
            >
              ALL ({signals.length})
            </button>
            {availableChains.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => setChainFilter(ch.id)}
                className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors tabular-nums ${
                  activeChainFilter === ch.id
                    ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                    : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:text-slate-200'
                }`}
              >
                {ch.label} ({ch.count})
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums">
          <div className="rounded-lg border border-slate-800/80 bg-[#0F1623] px-2.5 py-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Win Rate</div>
            <div className="text-sm font-semibold text-emerald-300">
              {stats.total > 0 ? `${stats.winRatePct.toFixed(1)}%` : '—'}
            </div>
          </div>
          <div className="rounded-lg border border-slate-800/80 bg-[#0F1623] px-2.5 py-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Avg ROI</div>
            <div
              className={`text-sm font-semibold ${
                stats.avgRoiPct > 0
                  ? 'text-emerald-300'
                  : stats.avgRoiPct < 0
                  ? 'text-rose-300'
                  : 'text-slate-200'
              }`}
            >
              {stats.total > 0 ? formatSignedPct(stats.avgRoiPct) : '—'}
            </div>
          </div>
          <div className="rounded-lg border border-slate-800/80 bg-[#0F1623] px-2.5 py-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">TP1 / TP2</div>
            <div className="text-sm font-semibold text-cyan-300">
              {stats.tp1Hit} / {stats.tp2Hit}
            </div>
          </div>
          <div className="rounded-lg border border-slate-800/80 bg-[#0F1623] px-2.5 py-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">SL / Active</div>
            <div className="text-sm font-semibold text-slate-200">
              <span className="text-rose-300">{stats.slHit}</span> / {stats.active}
            </div>
          </div>
        </div>

        {wrTrend.length >= 2 && (
          <div className="rounded-lg border border-slate-800/80 bg-[#0F1623] px-3 py-2 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] tabular-nums">
              <span className="uppercase tracking-wider text-slate-400">
                Cumulative Win-Rate Trend
              </span>
              <span className="flex items-center gap-2 text-slate-400">
                <span>Start {trendStartPct.toFixed(0)}%</span>
                <span aria-hidden="true">&rarr;</span>
                <strong className={trendIsStrong ? 'text-emerald-300' : 'text-rose-300'}>
                  {trendLatestPct.toFixed(1)}%
                </strong>
                <span>({wrTrend.length} decided)</span>
              </span>
            </div>
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              preserveAspectRatio="none"
              className="h-14 w-full overflow-visible"
              role="img"
              aria-label={`Cumulative win rate trend ending at ${trendLatestPct.toFixed(1)} percent across ${wrTrend.length} decided signals`}
            >
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor={trendIsStrong ? '#34d399' : '#fb7185'}
                    stopOpacity="0.28"
                  />
                  <stop
                    offset="100%"
                    stopColor={trendIsStrong ? '#34d399' : '#fb7185'}
                    stopOpacity="0.02"
                  />
                </linearGradient>
              </defs>
              <line
                x1={padX}
                y1={chartH / 2}
                x2={chartW - padX}
                y2={chartH / 2}
                stroke="#475569"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <path d={trendAreaPath} fill={`url(#${gradId})`} />
              <path
                d={trendLinePath}
                fill="none"
                stroke={trendIsStrong ? '#34d399' : '#fb7185'}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle
                cx={trendCoords[trendCoords.length - 1].x}
                cy={trendCoords[trendCoords.length - 1].y}
                r="3"
                fill={trendIsStrong ? '#34d399' : '#fb7185'}
              />
            </svg>
          </div>
        )}

        {(drawdownCurve.points.length >= 2 || bestHourBlocks.totalDecided >= 2) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {drawdownCurve.points.length >= 2 && (
              <div className="rounded-lg border border-slate-800/80 bg-[#0F1623] px-3 py-2 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] tabular-nums">
                  <span className="uppercase tracking-wider text-slate-400">
                    Drawdown Curve
                  </span>
                  <span className="text-slate-400">
                    Max DD{' '}
                    <strong className={drawdownCurve.worstDd < 0 ? 'text-rose-300' : 'text-emerald-300'}>
                      {drawdownCurve.worstDd.toFixed(1)}%
                    </strong>
                  </span>
                </div>
                <svg
                  viewBox={`0 0 ${chartW} ${chartH}`}
                  preserveAspectRatio="none"
                  className="h-14 w-full overflow-visible"
                  role="img"
                  aria-label={`Cumulative drawdown curve with max drawdown ${drawdownCurve.worstDd.toFixed(1)} percent`}
                >
                  <defs>
                    <linearGradient id={ddGradId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#fb7185" stopOpacity="0.06" />
                      <stop offset="100%" stopColor="#fb7185" stopOpacity="0.34" />
                    </linearGradient>
                  </defs>
                  <line
                    x1={padX}
                    y1={padY}
                    x2={chartW - padX}
                    y2={padY}
                    stroke="#475569"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  <path d={ddAreaPath} fill={`url(#${ddGradId})`} />
                  <path
                    d={ddLinePath}
                    fill="none"
                    stroke="#fb7185"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle
                    cx={ddCoords[ddCoords.length - 1].x}
                    cy={ddCoords[ddCoords.length - 1].y}
                    r="3"
                    fill="#fb7185"
                  />
                </svg>
              </div>
            )}

            {bestHourBlocks.totalDecided >= 2 && (
              <div className="rounded-lg border border-slate-800/80 bg-[#0F1623] px-3 py-2 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] tabular-nums">
                  <span className="uppercase tracking-wider text-slate-400">
                    Best Trading Hours (Local)
                  </span>
                  {bestHourBlocks.bestLabel && (
                    <span className="text-emerald-300 font-semibold">
                      Top: {bestHourBlocks.bestLabel}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-6 gap-1.5 items-end pt-1">
                  {bestHourBlocks.buckets.map((b) => {
                    const isBest = b.count > 0 && b.label === bestHourBlocks.bestLabel;
                    const barHeightPct = b.count > 0 ? Math.max(14, b.wr) : 6;
                    return (
                      <div key={b.label} className="flex flex-col items-center gap-1 min-w-0">
                        <div className="flex h-10 w-full items-end justify-center rounded bg-[#090D16] p-0.5">
                          <div
                            title={
                              b.count > 0
                                ? `${b.label}: ${b.wr.toFixed(0)}% WR (${b.wins}W/${b.losses}L) · Avg ${formatSignedPct(b.avgRoi)}`
                                : `${b.label}: No closed signals`
                            }
                            style={{ height: `${barHeightPct}%` }}
                            className={`w-full rounded-sm transition-all ${
                              b.count === 0
                                ? 'bg-slate-800'
                                : isBest
                                ? 'bg-emerald-400'
                                : b.wr >= 50
                                ? 'bg-cyan-400/80'
                                : 'bg-rose-400/80'
                            }`}
                          />
                        </div>
                        <span
                          className={`font-mono text-[9px] tabular-nums leading-none ${
                            isBest ? 'text-emerald-300 font-semibold' : 'text-slate-500'
                          }`}
                        >
                          {b.label.slice(0, 2)}h
                        </span>
                        <span className="font-mono text-[8.5px] tabular-nums leading-none text-slate-400">
                          {b.count > 0 ? `${Math.round(b.wr)}%` : '—'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {expanded && (
          <div className="space-y-2.5 border-t border-slate-800/80 pt-3">
            {wrTrend.length < 2 && chainSignals.length > 0 && (
              <p className="text-[10px] font-mono text-slate-500">
                Win-rate trend chart appears automatically once at least 2 signals hit TP or SL.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {(['all', 'active', 'closed'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setStatusFilter(tab)}
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium capitalize transition-colors ${
                      statusFilter === tab
                        ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                        : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
              {signals.length > 0 && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-800 px-2 py-1 text-[11px] text-slate-400 hover:border-rose-500/40 hover:text-rose-300"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Clear</span>
                </button>
              )}
            </div>

            {visibleSignals.length === 0 ? (
              <div className="rounded-lg border border-slate-800/80 bg-[#0F1623] px-3 py-3 text-[11px] text-slate-400 flex items-center gap-2">
                <TrendingUp className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                <span>
                  Every token that passes this scan is automatically logged here to track live ROI and TP/SL hit rate.
                </span>
              </div>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-0.5">
                {visibleSignals.slice(0, 30).map((sig) => {
                  const chainMeta = getPumpFunChainMeta(sig.chainId, sig.mint);
                  const outcome = getExecutionBadge(sig);
                  return (
                    <div
                      key={sig.id}
                      className="rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-display text-xs font-bold text-slate-100 truncate">
                            {sig.symbol}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${chainMeta.badgeClass}`}
                          >
                            {chainMeta.shortLabel}
                          </span>
                          <span
                            title={outcome.title}
                            className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${outcome.className}`}
                          >
                            {outcome.label}
                          </span>
                          {typeof sig.tp2PotentialScore === 'number' && sig.tp2PotentialScore >= 70 && (
                            <span
                              title="Live chart continuation score for TP2"
                              className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[9px] text-cyan-300 tabular-nums"
                            >
                              TP2 {sig.tp2PotentialScore}
                            </span>
                          )}
                          <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                            {formatSignalAge(sig.recordedAt)} ago
                          </span>
                        </div>
                        <div className="font-mono text-[10px] text-slate-400 tabular-nums flex flex-wrap gap-x-2.5 gap-y-0.5">
                          <span>Entry {formatPrice(sig.entryPriceUsd)}</span>
                          <span>Now {formatPrice(sig.currentPriceUsd)}</span>
                          <span className="text-emerald-300/90">TP1 {formatPrice(sig.tp1PriceUsd)}</span>
                          <span className="text-rose-300/90">SL {formatPrice(sig.slPriceUsd)}</span>
                        </div>
                        {(sig.outcome === 'active' || (sig.outcome === 'tp1_hit' && sig.tp2HuntActive && !sig.closedAt)) && (
                          <TpSlDistanceBar
                            currentPriceUsd={sig.currentPriceUsd || sig.entryPriceUsd}
                            entryPriceUsd={sig.entryPriceUsd}
                            tp1PriceUsd={sig.tp1PriceUsd}
                            tp2PriceUsd={sig.tp2PriceUsd}
                            slPriceUsd={sig.slPriceUsd}
                            trailingFloorPriceUsd={sig.trailingFloorPriceUsd}
                            tp2HuntActive={Boolean(sig.tp2HuntActive && !sig.closedAt)}
                            compact
                          />
                        )}
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                        <div className="text-left sm:text-right font-mono tabular-nums">
                          <div
                            className={`text-xs font-semibold ${
                              sig.roiPct > 0
                                ? 'text-emerald-300'
                                : sig.roiPct < 0
                                ? 'text-rose-300'
                                : 'text-slate-200'
                            }`}
                          >
                            {formatSignedPct(sig.roiPct)}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            Peak {formatSignedPct(sig.peakRoiPct)}
                          </div>
                        </div>

                        {onInspectSymbol && (
                          <button
                            type="button"
                            onClick={() => onInspectSymbol(sig.mint || sig.symbol)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-700 bg-slate-800/80 text-cyan-300 hover:border-cyan-500/50"
                            title={`Inspect ${sig.symbol}`}
                          >
                            <BarChart2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDelete(sig.id)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-800 bg-[#090D16] text-slate-500 hover:border-rose-500/40 hover:text-rose-300"
                          title="Remove from history"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
);
