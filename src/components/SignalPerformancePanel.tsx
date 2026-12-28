import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart2,
  Bell,
  BellOff,
  History,
  RefreshCw,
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
  formatPrice,
  formatSignedPct,
  getPumpFunChainMeta,
} from '../utils/solanaWallet';

interface SignalPerformancePanelProps {
  mode: SignalMode;
  refreshNonce?: number;
  title?: string;
  onInspectSymbol?: (symbolOrMint: string) => void;
}

const OUTCOME_META: Record<
  RecordedSignal['outcome'],
  { label: string; className: string }
> = {
  tp2_hit: {
    label: 'TP2 +50%',
    className: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300',
  },
  tp1_hit: {
    label: 'TP1 +25%',
    className: 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200',
  },
  sl_hit: {
    label: 'SL Hit',
    className: 'border-rose-500/45 bg-rose-500/15 text-rose-300',
  },
  active: {
    label: 'Active',
    className: 'border-slate-700 bg-slate-800/80 text-slate-300',
  },
};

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
    const [updating, setUpdating] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const [alertsOn, setAlertsOn] = useState<boolean>(() => isTpSlAlertsEnabled());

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

    const stats = useMemo(() => computeSignalStats(signals), [signals]);

    const visibleSignals = useMemo(() => {
      if (statusFilter === 'active') {
        return signals.filter((s) => s.outcome === 'active' || s.outcome === 'tp1_hit');
      }
      if (statusFilter === 'closed') {
        return signals.filter((s) => s.outcome === 'tp2_hit' || s.outcome === 'sl_hit');
      }
      return signals;
    }, [signals, statusFilter]);

    const handleDelete = (id: string) => {
      setSignals(deleteSignalById(id).filter((s) => s.mode === mode));
      window.dispatchEvent(new CustomEvent(ADAPTIVE_UPDATE_EVENT, { detail: { mode } }));
    };

    const handleClear = () => {
      setSignals(clearSignalHistory(mode).filter((s) => s.mode === mode));
      window.dispatchEvent(new CustomEvent(ADAPTIVE_UPDATE_EVENT, { detail: { mode } }));
    };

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

        {expanded && (
          <div className="space-y-2.5 border-t border-slate-800/80 pt-3">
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
                  const outcome = OUTCOME_META[sig.outcome];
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
                            className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${outcome.className}`}
                          >
                            {outcome.label}
                          </span>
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
