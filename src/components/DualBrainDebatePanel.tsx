import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Gavel,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Target,
  TrendingUp,
} from 'lucide-react';
import type { EarlyWhaleEntryCoin } from '../types/solana';
import {
  FOUNDATIONAL_CONSTITUTION,
  type ConstitutionMode,
  type DebateExchange,
  type StrategyCritiqueAdjustments,
  type ValidationAuditReport,
} from '../utils/counterBrain';
import {
  evaluateWithSystemBrain,
  getLocalDualBrainPanelData,
  runAndLogDualBrainValidation,
} from '../utils/systemBrain';
import { ADAPTIVE_UPDATE_EVENT } from '../utils/adaptiveLearning';
import { formatCompactUsd, formatPrice } from '../utils/solanaWallet';

interface OneStrikeItem {
  signature: string;
  symbol: string;
  chainId: string;
  roiPct: number;
  drawdownPct: number;
  lockedAt: number;
}

interface RecentRoundItem {
  round: number;
  timestamp: number;
  posture: 'balanced' | 'skeptical' | 'defensive' | 'lockdown';
  challenges: number;
  judgeBlocked: number;
  oneStrikeAdded: number;
  constitutionIntact: boolean;
}

interface DualBrainDebatePayload {
  round: number;
  updatedAt: number;
  lastCycleAt?: number;
  observations: number;
  wins: number;
  losses: number;
  openTrackedCount?: number;
  posture: 'balanced' | 'skeptical' | 'defensive' | 'lockdown';
  constitutionIntact: boolean;
  activeSlBanCount: number;
  forgottenCount: number;
  oneStrikeCount: number;
  oneStrikeList: OneStrikeItem[];
  counterVetoCount: number;
  judgeRemindersCount: number;
  judgeBlockedCount: number;
  exchanges: DebateExchange[];
  adjustments: StrategyCritiqueAdjustments;
  recentRounds?: RecentRoundItem[];
  source: 'server' | 'local';
}

interface DualBrainDebatePanelProps {
  allCandidates: EarlyWhaleEntryCoin[];
  qualifiedNewlyReleased: EarlyWhaleEntryCoin[];
  mode?: ConstitutionMode;
  onInspectCoin?: (coin: EarlyWhaleEntryCoin) => void;
}

type ExchangeFilter = 'all' | 'judge' | 'counter' | 'one_strike' | 'forget';

function postureStyle(posture: DualBrainDebatePayload['posture']) {
  switch (posture) {
    case 'lockdown':
      return 'border-rose-500/45 bg-rose-500/15 text-rose-200';
    case 'defensive':
      return 'border-amber-500/45 bg-amber-500/15 text-amber-200';
    case 'skeptical':
      return 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200';
    default:
      return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200';
  }
}

function postureLabel(posture: DualBrainDebatePayload['posture']): string {
  switch (posture) {
    case 'lockdown':
      return 'Lockdown';
    case 'defensive':
      return 'Defensive';
    case 'skeptical':
      return 'Skeptical';
    default:
      return 'Balanced';
  }
}

function resolutionMeta(res: DebateExchange['resolution']): { label: string; cls: string } {
  switch (res) {
    case 'judge_violation_blocked':
      return { label: 'Judge Blocked', cls: 'border-amber-500/45 bg-amber-500/15 text-amber-200' };
    case 'one_strike_locked':
      return { label: '1-Strike Locked', cls: 'border-rose-500/45 bg-rose-500/15 text-rose-200' };
    case 'forget_locked':
      return { label: 'Forgotten', cls: 'border-rose-500/40 bg-rose-500/10 text-rose-200' };
    case 'accepted_veto':
      return { label: 'Veto Accepted', cls: 'border-rose-500/35 bg-rose-500/10 text-rose-200' };
    case 'boost_cancelled':
      return { label: 'Boost Cancelled', cls: 'border-amber-500/35 bg-amber-500/10 text-amber-200' };
    case 'boost_dampened':
      return { label: 'Boost Dampened', cls: 'border-cyan-500/35 bg-cyan-500/10 text-cyan-200' };
    case 'accepted_caution':
      return { label: 'Caution Active', cls: 'border-amber-500/30 bg-amber-500/10 text-amber-200' };
    default:
      return { label: 'Guarded', cls: 'border-slate-700 bg-slate-800/80 text-slate-300' };
  }
}

function formatSignatureCompact(sig: string): string {
  return sig
    .split('+')
    .map((tok) => tok.replace(/^[a-z]+:/, '').replace(/_/g, ' '))
    .join(' · ');
}

function formatRelativeTime(ts?: number): string {
  if (!ts || ts <= 0) return 'Standby';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

export const DualBrainDebatePanel: React.FC<DualBrainDebatePanelProps> = React.memo(
  ({ allCandidates, qualifiedNewlyReleased, mode = 'std', onInspectCoin }) => {
    const [expanded, setExpanded] = useState(false);
    const [loading, setLoading] = useState(false);
    const [exchangeFilter, setExchangeFilter] = useState<ExchangeFilter>('all');
    const [auditBanner, setAuditBanner] = useState<ValidationAuditReport | null>(null);
    const [validating, setValidating] = useState(false);
    const [data, setData] = useState<DualBrainDebatePayload>(() => ({
      ...getLocalDualBrainPanelData(),
      source: 'local',
    }));

    const loadDebateState = useCallback(async () => {
      const localFallback = getLocalDualBrainPanelData();
      setLoading(true);
      try {
        const res = await fetch('/api/internal/qv-debate', {
          method: 'GET',
          headers: { accept: 'application/json' },
        });
        if (!res.ok) throw new Error('debate_unavailable');
        const remote = (await res.json()) as Partial<DualBrainDebatePayload>;
        const useServer =
          typeof remote.round === 'number' && remote.round >= localFallback.round;
        const mergedExchanges =
          Array.isArray(remote.exchanges) && remote.exchanges.length > 0
            ? remote.exchanges
            : localFallback.exchanges;
        setData({
          round: Math.max(remote.round ?? 0, localFallback.round),
          updatedAt: Math.max(remote.updatedAt ?? 0, localFallback.updatedAt),
          lastCycleAt: remote.lastCycleAt,
          observations: Math.max(remote.observations ?? 0, localFallback.observations),
          wins: Math.max(remote.wins ?? 0, localFallback.wins),
          losses: Math.max(remote.losses ?? 0, localFallback.losses),
          openTrackedCount: remote.openTrackedCount ?? 0,
          posture: useServer && remote.posture ? remote.posture : localFallback.posture,
          constitutionIntact:
            (remote.constitutionIntact ?? true) && localFallback.constitutionIntact,
          activeSlBanCount: Math.max(
            remote.activeSlBanCount ?? 0,
            localFallback.activeSlBanCount
          ),
          forgottenCount: Math.max(remote.forgottenCount ?? 0, localFallback.forgottenCount),
          oneStrikeCount: Math.max(remote.oneStrikeCount ?? 0, localFallback.oneStrikeCount),
          oneStrikeList:
            Array.isArray(remote.oneStrikeList) && remote.oneStrikeList.length > 0
              ? remote.oneStrikeList
              : localFallback.oneStrikeList,
          counterVetoCount: Math.max(
            remote.counterVetoCount ?? 0,
            localFallback.counterVetoCount
          ),
          judgeRemindersCount: Math.max(
            remote.judgeRemindersCount ?? 0,
            localFallback.judgeRemindersCount
          ),
          judgeBlockedCount: Math.max(
            remote.judgeBlockedCount ?? 0,
            localFallback.judgeBlockedCount
          ),
          exchanges: mergedExchanges,
          adjustments: remote.adjustments ?? localFallback.adjustments,
          recentRounds: Array.isArray(remote.recentRounds) ? remote.recentRounds : [],
          source: 'server',
        });
      } catch {
        setData({
          ...localFallback,
          source: 'local',
        });
      } finally {
        setLoading(false);
      }
    }, []);

    useEffect(() => {
      void loadDebateState();
      const timer = window.setInterval(() => {
        void loadDebateState();
      }, 60_000);
      const onUpdate = () => {
        void loadDebateState();
      };
      window.addEventListener(ADAPTIVE_UPDATE_EVENT, onUpdate);
      return () => {
        window.clearInterval(timer);
        window.removeEventListener(ADAPTIVE_UPDATE_EVENT, onUpdate);
      };
    }, [loadDebateState]);

    const handleRunValidation = useCallback(() => {
      setValidating(true);
      try {
        const report = runAndLogDualBrainValidation(allCandidates, mode, true);
        setAuditBanner(report);
        setExpanded(true);
        void loadDebateState();
      } finally {
        setValidating(false);
      }
    }, [allCandidates, mode, loadDebateState]);

    const rules = FOUNDATIONAL_CONSTITUTION[mode];

    const constitutionChecks = useMemo(
      () => [
        { label: `Safety ≥ ${rules.minSafetyScore}`, ok: data.constitutionIntact },
        { label: `Trust ≥ ${rules.minTrustScore}`, ok: data.constitutionIntact },
        { label: `EV ≥ +${rules.minExpectedPct}%`, ok: data.constitutionIntact },
        { label: `PF ≥ ${rules.minProfitFactor}x`, ok: data.constitutionIntact },
        {
          label: `Liq ≥ ${formatCompactUsd(rules.minLiquidityUsd)}`,
          ok: data.constitutionIntact,
        },
        { label: 'Mint/Freeze Safe', ok: data.constitutionIntact },
        { label: 'No Dev Dump', ok: data.constitutionIntact },
        { label: '48h SL Ban', ok: true },
      ],
      [rules, data.constitutionIntact]
    );

    const executorPlans = useMemo(() => {
      const seen = new Set<string>();
      const compliant: Array<{
        coin: EarlyWhaleEntryCoin;
        entry: number;
        tp1: number;
        tp2: number;
        sl: number;
        rr: number;
        scoreDelta: number;
      }> = [];
      for (const coin of qualifiedNewlyReleased) {
        if (!coin?.mint || seen.has(coin.mint)) continue;
        if (!(coin.priceUsd > 0)) continue;
        const brainEval = evaluateWithSystemBrain(coin, mode);
        if (brainEval.blocked) continue;
        seen.add(coin.mint);
        const entry = coin.priceUsd;
        const tp1 = entry * 1.25;
        const tp2 = entry * 1.5;
        const sl = entry * 0.88;
        const rr = Number(((tp2 - entry) / Math.max(entry - sl, entry * 0.0001)).toFixed(2));
        compliant.push({
          coin,
          entry,
          tp1,
          tp2,
          sl,
          rr,
          scoreDelta: brainEval.scoreDelta,
        });
        if (compliant.length >= 5) break;
      }
      return compliant;
    }, [qualifiedNewlyReleased, mode]);

    const filteredExchanges = useMemo(() => {
      const list = data.exchanges ?? [];
      if (exchangeFilter === 'all') return list;
      return list.filter((ex) => {
        if (exchangeFilter === 'judge') {
          return (
            ex.kind === 'constitutional_reminder' ||
            ex.resolution === 'judge_violation_blocked'
          );
        }
        if (exchangeFilter === 'one_strike') {
          return ex.resolution === 'one_strike_locked';
        }
        if (exchangeFilter === 'forget') {
          return (
            ex.kind === 'forget_coin_challenge' || ex.resolution === 'forget_locked'
          );
        }
        return (
          ex.kind !== 'constitutional_reminder' &&
          ex.kind !== 'forget_coin_challenge' &&
          ex.resolution !== 'one_strike_locked'
        );
      });
    }, [data.exchanges, exchangeFilter]);

    const winRatePct = useMemo(() => {
      const total = data.wins + data.losses;
      if (total <= 0) return null;
      return Math.round((data.wins / total) * 100);
    }, [data.wins, data.losses]);

    const activeTightenings = useMemo(() => {
      const adj = data.adjustments;
      const items: string[] = [];
      if (adj.extraSafetyBoost > 0) items.push(`Safety +${adj.extraSafetyBoost}`);
      if (adj.extraTrustBoost > 0) items.push(`Trust +${adj.extraTrustBoost}`);
      if (adj.extraEvBoost > 0) items.push(`EV +${adj.extraEvBoost}%`);
      if (adj.minProfitFactorFloor && adj.minProfitFactorFloor > rules.minProfitFactor) {
        items.push(`PF ≥ ${adj.minProfitFactorFloor}x`);
      }
      if (adj.minLiquidityUsd && adj.minLiquidityUsd > rules.minLiquidityUsd) {
        items.push(`Liq ≥ ${formatCompactUsd(adj.minLiquidityUsd)}`);
      }
      if (adj.maxTop10Cap) items.push(`Top10 ≤ ${adj.maxTop10Cap}%`);
      if (adj.maxMove5mCap) items.push(`5m ≤ +${adj.maxMove5mCap}%`);
      return items;
    }, [data.adjustments, rules]);

    return (
      <div className="rounded-xl border border-slate-800 bg-[#090D16] overflow-hidden">
        {/* Compact Header Strip */}
        <div className="flex flex-col gap-2.5 px-3.5 sm:px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="flex flex-wrap items-center gap-2 text-left min-w-0 flex-1"
            aria-expanded={expanded}
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-cyan-500/35 bg-cyan-500/10 text-cyan-300 shrink-0">
              <Brain className="h-4 w-4" />
            </span>
            <span className="font-display text-xs sm:text-sm font-semibold text-slate-100 whitespace-nowrap">
              Dual-Brain Engine
            </span>
            <span className="rounded-md border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-300 tabular-nums whitespace-nowrap">
              R#{data.round}
            </span>
            <span
              className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-medium whitespace-nowrap ${postureStyle(
                data.posture
              )}`}
            >
              {postureLabel(data.posture)}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10px] whitespace-nowrap ${
                data.constitutionIntact
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                  : 'border-rose-500/45 bg-rose-500/15 text-rose-200'
              }`}
            >
              {data.constitutionIntact ? (
                <ShieldCheck className="h-3 w-3 shrink-0" />
              ) : (
                <ShieldAlert className="h-3 w-3 shrink-0" />
              )}
              <span>{data.constitutionIntact ? 'Rules Intact' : 'Rule Alert'}</span>
            </span>
            <span className="hidden md:inline-flex items-center gap-2 font-mono text-[10px] text-slate-400 tabular-nums">
              <span>{executorPlans.length} Plan{executorPlans.length === 1 ? '' : 's'}</span>
              <span>·</span>
              <span>{data.oneStrikeCount} 1-Strike</span>
              <span>·</span>
              <span>{data.activeSlBanCount} SL Ban</span>
              <span>·</span>
              <span>{data.forgottenCount} Forgotten</span>
            </span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={validating}
              onClick={handleRunValidation}
              className="inline-flex min-h-[30px] items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Gavel className={`h-3.5 w-3.5 shrink-0 ${validating ? 'animate-pulse' : ''}`} />
              <span>Run Validation</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadDebateState()}
              aria-label="Refresh Dual-Brain state"
              className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-lg border border-slate-700 bg-slate-800/80 text-slate-300 hover:text-white disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-label={expanded ? 'Collapse Dual-Brain panel' : 'Expand Dual-Brain panel'}
              className="inline-flex h-[30px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2 text-[11px] text-slate-300 hover:text-white transition-colors"
            >
              {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{expanded ? 'Hide' : 'Open'}</span>
            </button>
          </div>
        </div>

        {/* Inline Validation Audit Summary */}
        {auditBanner && (
          <div
            className={`mx-3.5 sm:mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] ${
              auditBanner.flaggedCount > 0 || !auditBanner.constitutionIntact
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-100'
                : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <Scale className="h-3.5 w-3.5 shrink-0" />
              <span className="font-medium">
                Audit checked {auditBanner.checkedCandidates} candidate
                {auditBanner.checkedCandidates === 1 ? '' : 's'} ·{' '}
                {auditBanner.flaggedCount > 0
                  ? `${auditBanner.flaggedCount} flagged & logged to Alert Inbox`
                  : 'All active rules intact · 0 violations'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAuditBanner(null)}
              className="font-mono text-[10px] underline underline-offset-2 opacity-80 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Expanded Interactive Panel */}
        {expanded && (
          <div className="border-t border-slate-800 p-3.5 sm:p-4 space-y-4">
            {/* Dual Column: Otak 1 (Executor) vs Otak 2 (Judge & Skeptic) */}
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
              {/* Otak 1 Card */}
              <div className="rounded-xl border border-cyan-500/25 bg-[#0F1623] p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
                      <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                      <span>Otak 1 · Momentum &amp; Trend (Executor)</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Data-driven plans · 1-strike memory prevents repeating losing patterns
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="text-xs font-semibold text-slate-100">
                      {data.wins}W / {data.losses}L
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {winRatePct !== null ? `${winRatePct}% WR` : `${data.observations} obs`}
                    </div>
                  </div>
                </div>

                {/* 1-Strike Mistake Locks */}
                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-rose-300">
                      1-Strike Mistake Locks (14d)
                    </span>
                    <span className="font-mono text-rose-200 tabular-nums">
                      {data.oneStrikeCount} active
                    </span>
                  </div>
                  {data.oneStrikeList.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {data.oneStrikeList.slice(0, 5).map((item) => (
                        <span
                          key={item.signature}
                          title={`${item.symbol} · ${item.signature}`}
                          className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 font-mono text-[10px] text-rose-200"
                        >
                          <span className="truncate max-w-[140px]">
                            {formatSignatureCompact(item.signature)}
                          </span>
                          <span className="text-rose-400 tabular-nums">
                            {item.drawdownPct.toFixed(0)}%
                          </span>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[10px] text-slate-500">
                      No losing mistake fingerprints locked yet. Any SL loss immediately locks its 3-factor setup.
                    </p>
                  )}
                </div>

                {/* Executor Trade Plan Queue */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-300">
                      <Target className="h-3.5 w-3.5 shrink-0" />
                      <span>Compliant Executor Plans (Strict + Judge Approved)</span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                      {executorPlans.length} ready
                    </span>
                  </div>

                  {executorPlans.length > 0 ? (
                    <div className="space-y-2">
                      {executorPlans.map(({ coin, entry, tp1, tp2, sl, rr, scoreDelta }) => (
                        <div
                          key={coin.mint}
                          className="rounded-lg border border-slate-800 bg-[#090D16] p-2.5 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-semibold text-xs text-slate-100 truncate">
                                {coin.symbol}
                              </span>
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[9px] uppercase text-slate-400">
                                {coin.chainId}
                              </span>
                              <span
                                className={`font-mono text-[10px] tabular-nums ${
                                  scoreDelta >= 0 ? 'text-emerald-300' : 'text-amber-300'
                                }`}
                              >
                                {scoreDelta >= 0 ? `+${scoreDelta}` : scoreDelta}
                              </span>
                            </div>
                            {onInspectCoin && (
                              <button
                                type="button"
                                onClick={() => onInspectCoin(coin)}
                                className="rounded border border-cyan-500/35 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-medium text-cyan-200 hover:bg-cyan-500/20 whitespace-nowrap"
                              >
                                Inspect
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 font-mono text-[10px] tabular-nums">
                            <div className="rounded bg-[#0F1623] px-1.5 py-1">
                              <div className="text-slate-500">Entry</div>
                              <div className="text-slate-200">{formatPrice(entry)}</div>
                            </div>
                            <div className="rounded bg-[#0F1623] px-1.5 py-1">
                              <div className="text-slate-500">TP1 +25%</div>
                              <div className="text-emerald-300">{formatPrice(tp1)}</div>
                            </div>
                            <div className="rounded bg-[#0F1623] px-1.5 py-1">
                              <div className="text-slate-500">TP2 +50%</div>
                              <div className="text-emerald-400">{formatPrice(tp2)}</div>
                            </div>
                            <div className="rounded bg-[#0F1623] px-1.5 py-1">
                              <div className="text-slate-500">SL -12%</div>
                              <div className="text-rose-300">{formatPrice(sl)}</div>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-400 tabular-nums">
                            <span>R:R {rr.toFixed(1)}x · Liq {formatCompactUsd(coin.liquidityUsd)}</span>
                            <span>
                              Safety {coin.rugSafetyScore} · Trust {Math.round(coin.whaleTrustScore ?? 0)} · {postureLabel(data.posture)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2.5 text-[11px] text-slate-400">
                      No Newly Released candidate currently passes all foundational rules, 48h SL ban, 1-strike lock, and Otak 2 audit. Standing by.
                    </div>
                  )}
                </div>
              </div>

              {/* Otak 2 Card */}
              <div className="rounded-xl border border-amber-500/25 bg-[#0F1623] p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                      <Gavel className="h-3.5 w-3.5 shrink-0" />
                      <span>Otak 2 · Skeptic &amp; Rule Enforcer (Judge)</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Guards immutable developer rules, counter-argues hype &amp; isolates repeat losers
                    </p>
                  </div>
                  <span className="font-mono text-[10px] text-slate-400 whitespace-nowrap">
                    {data.source === 'server' ? '24/7 Server' : 'Local'} · {formatRelativeTime(data.updatedAt)}
                  </span>
                </div>

                {/* Judge Stats Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums">
                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-2">
                    <div className="text-[10px] text-slate-500">Counter-Vetoes</div>
                    <div className="text-sm font-semibold text-amber-300">
                      {data.counterVetoCount}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-2">
                    <div className="text-[10px] text-slate-500">Forgotten</div>
                    <div className="text-sm font-semibold text-rose-300">
                      {data.forgottenCount}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-2">
                    <div className="text-[10px] text-slate-500">Reminders</div>
                    <div className="text-sm font-semibold text-cyan-300">
                      {data.judgeRemindersCount}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-2">
                    <div className="text-[10px] text-slate-500">Judge Blocked</div>
                    <div className="text-sm font-semibold text-emerald-300">
                      {data.judgeBlockedCount}
                    </div>
                  </div>
                </div>

                {/* Foundational Constitution Checklist */}
                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-emerald-300">
                      Foundational Rules ({mode === 'ultra_strict' ? 'Ultra Strict' : 'Strict Selection'})
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {data.activeSlBanCount} SL bans active
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {constitutionChecks.map((rule) => (
                      <div
                        key={rule.label}
                        className="flex items-center gap-1.5 text-[10px] font-mono text-slate-300"
                      >
                        <CheckCircle2
                          className={`h-3 w-3 shrink-0 ${
                            rule.ok ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        />
                        <span className="truncate">{rule.label}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Active Dynamic Tightenings */}
                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-2.5 space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-300">
                    Active Adaptive Tightenings (Additive Only)
                  </div>
                  {activeTightenings.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {activeTightenings.map((item) => (
                        <span
                          key={item}
                          className="rounded border border-cyan-500/35 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200"
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[10px] text-slate-500">
                      Operating at exact foundational baseline floors (no weakening allowed).
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Interactive Debate Feed */}
            <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-3.5 space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs font-semibold text-slate-100">
                  Live Otak 1 vs Otak 2 Debate Feed
                </div>
                <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1">
                  {(
                    [
                      ['all', 'All'],
                      ['judge', 'Judge'],
                      ['counter', 'Counter'],
                      ['one_strike', '1-Strike'],
                      ['forget', 'Forget'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setExchangeFilter(key)}
                      className={`rounded px-2 py-1 text-[10px] font-medium transition-colors ${
                        exchangeFilter === key
                          ? 'bg-slate-800 text-cyan-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredExchanges.length > 0 ? (
                <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                  {filteredExchanges.map((ex) => {
                    const meta = resolutionMeta(ex.resolution);
                    return (
                      <div
                        key={ex.id}
                        className="rounded-lg border border-slate-800 bg-[#090D16] p-2.5 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-[10px] text-slate-300 truncate max-w-[260px]">
                            {formatSignatureCompact(ex.target)}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-medium whitespace-nowrap ${meta.cls}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 gap-1.5 md:grid-cols-2 text-[11px] leading-relaxed">
                          <div className="rounded border border-cyan-500/15 bg-cyan-500/5 px-2 py-1.5 text-slate-300">
                            <span className="font-semibold text-cyan-300">Otak 1: </span>
                            {ex.brain1Position}
                          </div>
                          <div className="rounded border border-amber-500/15 bg-amber-500/5 px-2 py-1.5 text-slate-300">
                            <span className="font-semibold text-amber-300">Otak 2: </span>
                            {ex.brain2Question}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">
                  No debate exchanges in this category yet. As live outcomes settle, Otak 1 and Otak 2 continuously cross-examine patterns 24/7.
                </p>
              )}
            </div>

            {/* Recent 24/7 Rounds Strip */}
            {data.recentRounds && data.recentRounds.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono tabular-nums">
                <span className="text-slate-500 mr-1">Recent 24/7 Rounds:</span>
                {data.recentRounds.slice(0, 6).map((r) => (
                  <span
                    key={r.round}
                    className={`rounded border px-1.5 py-0.5 ${postureStyle(r.posture)}`}
                    title={`Challenges: ${r.challenges} · Judge Blocked: ${r.judgeBlocked} · 1-Strike Added: ${r.oneStrikeAdded}`}
                  >
                    R#{r.round} · {postureLabel(r.posture)}
                    {r.judgeBlocked > 0 ? ` · J:${r.judgeBlocked}` : ''}
                    {r.oneStrikeAdded > 0 ? ` · 1S:+${r.oneStrikeAdded}` : ''}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
);
