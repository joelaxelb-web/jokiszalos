import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart2,
  Bell,
  Check,
  ExternalLink,
  EyeOff,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  UserPlus,
  Wallet,
} from 'lucide-react';
import type {
  DismissedEntryCoin,
  FollowedWhaleProfile,
  PumpFunChainId,
  WhaleEarlyEntryConfig,
  WhaleEarlySafeCandidate,
  WhaleEarlySafeScanResponse,
} from '../types/solana';
import {
  buildChainDexTradeUrl,
  buildChainExplorerAccountUrl,
  buildPumpFunTradeUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainDexLabel,
  getChainExplorerLabel,
  getPumpFunChainMeta,
  getSessionAuthHeaders,
  shortenAddress,
} from '../utils/solanaWallet';
import { evaluateCoinExpectancyProfile } from '../utils/expectancy';
import { ADAPTIVE_UPDATE_EVENT } from '../utils/adaptiveLearning';
import { evaluateCandidateWithSystemBrain } from '../utils/systemBrain';
import { DismissedCoinsManager } from './DismissedCoinsManager';

interface WhaleEarlyEntryPanelProps {
  selectedChain?: PumpFunChainId;
  followedWhales: FollowedWhaleProfile[];
  onFollowWhale: (payload: {
    walletAddress: string;
    label?: string;
    chainId?: string;
    autoTelegramNotify?: boolean;
  }) => Promise<void>;
  onAddWatchlist: (mint: string) => void;
  onOpenFullChart: (token: {
    mint: string;
    pairAddress: string;
    symbol: string;
    name: string;
    priceUsd: number;
    url: string;
    chainId?: string;
    target2xPriceUsd?: number;
  }) => void;
  dismissedCoins?: DismissedEntryCoin[];
  onDismissCoin?: (coin: {
    mint: string;
    symbol?: string;
    name?: string;
    reason?: string;
  }) => void;
  onRestoreCoin?: (mint: string) => void;
  onClearDismissedCoins?: () => void;
  refreshRateSec?: number;
  isAutoRefreshPaused?: boolean;
}

const DEFAULT_CONFIG: WhaleEarlyEntryConfig = {
  enabled: true,
  autoTelegramAlert: true,
  maxPairAgeHours: 72,
  maxMarketCapUsd: 20_000_000,
  minLiquidityUsd: 15_000,
  minWhaleNetBuyUsd: 1_000,
  minWhaleBuyCount: 1,
  minWhaleWinRatePct: 70,
  minRugSafetyScore: 65,
  maxTop10HoldersPct: 50,
  requireMintRenounced: true,
  requireFreezeDisabled: true,
  excludeDevDump: true,
  maxPriceChange24hPct: 250,
  minBuyPressurePct: 52,
  targetUpsideMultiplier: 3.0,
  updatedAt: '',
};

const PRESETS: Array<{
  id: string;
  label: string;
  patch: Partial<WhaleEarlyEntryConfig>;
}> = [
  {
    id: 'conservative',
    label: 'Conservative Anti-Dump',
    patch: {
      maxPairAgeHours: 72,
      maxMarketCapUsd: 20_000_000,
      minLiquidityUsd: 35_000,
      minWhaleNetBuyUsd: 1_500,
      minWhaleBuyCount: 2,
      minWhaleWinRatePct: 75,
      minRugSafetyScore: 76,
      maxTop10HoldersPct: 45,
      requireMintRenounced: true,
      requireFreezeDisabled: true,
      excludeDevDump: true,
      maxPriceChange24hPct: 120,
      minBuyPressurePct: 55,
      targetUpsideMultiplier: 2.5,
    },
  },
  {
    id: 'early_hunter',
    label: 'Early 3x–5x Hunter',
    patch: {
      maxPairAgeHours: 72,
      maxMarketCapUsd: 20_000_000,
      minLiquidityUsd: 15_000,
      minWhaleNetBuyUsd: 1_000,
      minWhaleBuyCount: 1,
      minWhaleWinRatePct: 70,
      minRugSafetyScore: 65,
      maxTop10HoldersPct: 50,
      requireMintRenounced: true,
      requireFreezeDisabled: true,
      excludeDevDump: true,
      maxPriceChange24hPct: 250,
      minBuyPressurePct: 52,
      targetUpsideMultiplier: 3.0,
    },
  },
  {
    id: 'ultra_fresh',
    label: 'New Listings (<24h)',
    patch: {
      maxPairAgeHours: 24,
      maxMarketCapUsd: 10_000_000,
      minLiquidityUsd: 15_000,
      minWhaleNetBuyUsd: 500,
      minWhaleBuyCount: 1,
      minRugSafetyScore: 62,
      maxTop10HoldersPct: 55,
      requireMintRenounced: true,
      requireFreezeDisabled: true,
      excludeDevDump: true,
      maxPriceChange24hPct: 300,
      minBuyPressurePct: 50,
      targetUpsideMultiplier: 5.0,
    },
  },
];

export const WhaleEarlyEntryPanel: React.FC<WhaleEarlyEntryPanelProps> = ({
  selectedChain = 'all',
  followedWhales,
  onFollowWhale,
  onAddWatchlist,
  onOpenFullChart,
  dismissedCoins = [],
  onDismissCoin,
  onRestoreCoin,
  onClearDismissedCoins,
  refreshRateSec = 5,
  isAutoRefreshPaused = false,
}) => {
  const [config, setConfig] = useState<WhaleEarlyEntryConfig>(DEFAULT_CONFIG);
  const [draft, setDraft] = useState<WhaleEarlyEntryConfig>(DEFAULT_CONFIG);
  const [showSettings, setShowSettings] = useState(true);
  const [showDismissedManager, setShowDismissedManager] = useState(false);

  const [candidates, setCandidates] = useState<WhaleEarlySafeCandidate[]>([]);
  const [scannedPoolsCount, setScannedPoolsCount] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [followingAddr, setFollowingAddr] = useState<string | null>(null);
  const [addedWatchlist, setAddedWatchlist] = useState<Set<string>>(new Set());

  const [brainTick, setBrainTick] = useState(0);
  useEffect(() => {
    const onBrainUpdate = () => setBrainTick((n) => n + 1);
    window.addEventListener(ADAPTIVE_UPDATE_EVENT, onBrainUpdate);
    return () => window.removeEventListener(ADAPTIVE_UPDATE_EVENT, onBrainUpdate);
  }, []);

  const dismissedMintSet = React.useMemo(
    () => new Set(dismissedCoins.map((c) => c.mint)),
    [dismissedCoins]
  );
  const visibleCandidates = React.useMemo(() => {
    void brainTick;
    const scored: Array<{ c: WhaleEarlySafeCandidate; delta: number }> = [];
    for (const c of candidates) {
      if (dismissedMintSet.has(c.mint)) continue;
      const ev = evaluateCandidateWithSystemBrain({
        mint: c.mint,
        pairAddress: c.pairAddress,
        symbol: c.symbol,
        chainId: c.chainId,
        liquidityUsd: c.liquidityUsd,
        marketCap: c.marketCap,
        pairAgeHours: c.pairAgeHours,
        pairCreatedAt: c.pairCreatedAt,
        priceChange5m: c.priceChange5m,
        safetyScore: c.rugSafetyScore,
        top10HoldersPct: c.top10HoldersPct,
      });
      if (ev.blocked) continue;
      scored.push({ c, delta: ev.scoreDelta });
    }
    return scored
      .sort((a, b) => b.delta - a.delta || b.c.rugSafetyScore - a.c.rugSafetyScore)
      .map((s) => s.c);
  }, [candidates, dismissedMintSet, brainTick]);

  const inFlightRef = useRef(false);

  const fetchScan = useCallback(async (forceRefresh = false, silent = false) => {
    if (inFlightRef.current && !forceRefresh) return;
    inFlightRef.current = true;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const params = new URLSearchParams();
      params.set('chain', selectedChain);
      if (forceRefresh) params.set('refresh', '1');
      const url = `/api/solana/whales/early-safe-entries?${params.toString()}`;
      const res = await fetch(url);
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to scan anti-dump new tokens.');
      }
      const data = (await res.json()) as WhaleEarlySafeScanResponse;
      setCandidates(data.candidates ?? []);
      setScannedPoolsCount(data.scannedPoolsCount ?? 0);
      setUpdatedAt(data.updatedAt);
      setError(null);
      if (data.config) {
        setConfig(data.config);
        setDraft((prev) => (prev.updatedAt ? prev : data.config));
      }
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Failed to load early whale token radar.');
      }
    } finally {
      inFlightRef.current = false;
      if (!silent) setLoading(false);
    }
  }, [selectedChain]);

  useEffect(() => {
    const init = async () => {
      try {
        const cfgRes = await fetch('/api/whales/early-config');
        if (cfgRes.ok) {
          const cfgData = (await cfgRes.json()) as { config: WhaleEarlyEntryConfig };
          if (cfgData.config) {
            setConfig(cfgData.config);
            setDraft(cfgData.config);
          }
        }
      } catch {
        // Non-blocking fallback
      }
      await fetchScan(false, false);
    };
    void init();
    if (isAutoRefreshPaused) return;
    const intervalMs = Math.max(8, refreshRateSec * 2) * 1000;
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchScan(false, true);
    }, intervalMs);
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void fetchScan(true, true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [fetchScan, refreshRateSec, isAutoRefreshPaused]);

  const handleSaveAndScan = async (overrideConfig?: WhaleEarlyEntryConfig) => {
    const payload = overrideConfig ?? draft;
    setSaving(true);
    setError(null);
    setSaveNotice(null);
    try {
      const res = await fetch('/api/whales/early-config', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...getSessionAuthHeaders(),
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to save filter settings.');
      }
      const data = (await res.json()) as { config: WhaleEarlyEntryConfig };
      setConfig(data.config);
      setDraft(data.config);
      setSaveNotice(
        'Settings saved & synced to 24/7 Telegram monitor. Scanning latest tokens...'
      );
      await fetchScan(true);
      window.setTimeout(() => setSaveNotice(null), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleApplyPreset = (presetPatch: Partial<WhaleEarlyEntryConfig>) => {
    const next = { ...draft, ...presetPatch };
    setDraft(next);
    void handleSaveAndScan(next);
  };

  const handleFollowEarlyWhale = async (
    walletAddress: string,
    symbol: string,
    coinChainId?: string
  ) => {
    setFollowingAddr(walletAddress);
    try {
      await onFollowWhale({
        walletAddress,
        label: `Early Whale ${symbol}`,
        chainId: coinChainId,
        autoTelegramNotify: true,
      });
    } finally {
      setFollowingAddr(null);
    }
  };

  return (
    <section className="rounded-xl border border-slate-800 bg-[#0F1623]">
      {/* Header */}
      <div className="border-b border-slate-800 px-5 py-4 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-400 font-medium">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>Custom Anti-Dump Early Entry Filter</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="text-slate-400">
              {config.enabled && config.autoTelegramAlert
                ? '24/7 Telegram Sync Active'
                : 'Web Monitor Only'}
            </span>
          </div>
          <h2 className="font-display text-base font-semibold text-slate-100">
            Early Whale Token Radar (Dump-Safe &amp; High Upside)
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Customize max token age, anti-rug score, top-10 holder concentration, minimum whale accumulation, and profit targets. Qualified tokens appear here automatically and are pushed to your Telegram.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSettings((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
              showSettings
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>{showSettings ? 'Close Settings' : 'Edit Settings'}</span>
          </button>

          {onDismissCoin && onRestoreCoin && onClearDismissedCoins && (
            <button
              type="button"
              onClick={() => setShowDismissedManager((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                showDismissedManager || dismissedCoins.length > 0
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                  : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:text-white'
              }`}
            >
              <EyeOff className="h-3.5 w-3.5 shrink-0" />
              <span>Hidden ({dismissedCoins.length})</span>
            </button>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={() => fetchScan(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Scanning...' : 'Live Scan'}</span>
          </button>
        </div>
      </div>

      {/* Active Rules Summary Strip (Clean inline metadata) */}
      <div className="border-b border-slate-800/80 bg-[#090D16]/60 px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 font-mono tabular-nums">
        <span>
          Active Rules: Whale WR &ge; {config.minWhaleWinRatePct ?? 70}% · Accum &ge;{' '}
          {formatCompactUsd(config.minWhaleNetBuyUsd)} · Pool &le; {config.maxPairAgeHours}h · MCap &le;{' '}
          {formatCompactUsd(config.maxMarketCapUsd)} · Liq &ge;{' '}
          {formatCompactUsd(config.minLiquidityUsd)} · Safety &ge; {config.minRugSafetyScore}/100 ·
          Top-10 &le; {config.maxTop10HoldersPct}% · Target {config.targetUpsideMultiplier}x
        </span>
        <span>
          {scannedPoolsCount > 0
            ? `${visibleCandidates.length} passed of ${scannedPoolsCount} audited pools`
            : 'Awaiting audit results'}
        </span>
      </div>

      {/* Editable Specific Settings Drawer */}
      {showSettings && (
        <div className="border-b border-slate-800 bg-[#090D16] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold text-slate-200">
                Specific Rules (Editable Anytime)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Pick a quick preset or customize anti-dump thresholds and profit targets.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={saving}
                  onClick={() => handleApplyPreset(preset.patch)}
                  className="rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/40 hover:text-emerald-300 disabled:opacity-50 transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {/* 1. Pool Age & Price */}
            <label className="space-y-1.5 text-xs">
              <span className="block text-slate-300 font-medium">Max Pool Age (Hours)</span>
              <input
                type="number"
                min={1}
                max={720}
                value={draft.maxPairAgeHours}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, maxPairAgeHours: Number(e.target.value) || 1 }))
                }
                className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
              />
              <span className="block text-[11px] text-slate-500">
                e.g. 24h (very fresh), 72h (early 3 days)
              </span>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="block text-slate-300 font-medium">Max Market Cap (USD)</span>
              <input
                type="number"
                min={100000}
                step={500000}
                value={draft.maxMarketCapUsd}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, maxMarketCapUsd: Number(e.target.value) || 1000000 }))
                }
                className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
              />
              <span className="block text-[11px] text-slate-500">
                Lower cap leaves larger upside room ({formatCompactUsd(draft.maxMarketCapUsd)})
              </span>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="block text-slate-300 font-medium">Min Pool Liquidity (USD)</span>
              <input
                type="number"
                min={5000}
                step={5000}
                value={draft.minLiquidityUsd}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, minLiquidityUsd: Number(e.target.value) || 5000 }))
                }
                className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
              />
              <span className="block text-[11px] text-slate-500">
                Avoid illiquid pools &amp; extreme slippage ({formatCompactUsd(draft.minLiquidityUsd)})
              </span>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="block text-slate-300 font-medium">Max 24h Gain (%)</span>
              <input
                type="number"
                min={5}
                max={500}
                value={draft.maxPriceChange24hPct}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, maxPriceChange24hPct: Number(e.target.value) || 50 }))
                }
                className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
              />
              <span className="block text-[11px] text-slate-500">
                Avoid late entries after a steep pump
              </span>
            </label>

            {/* 2. Anti-Dump Protection */}
            <label className="space-y-1.5 text-xs">
              <span className="block text-slate-300 font-medium">Min Anti-Rug Score (0–100)</span>
              <input
                type="number"
                min={30}
                max={100}
                value={draft.minRugSafetyScore}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, minRugSafetyScore: Number(e.target.value) || 60 }))
                }
                className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
              />
              <span className="block text-[11px] text-slate-500">
                Recommended &ge; 72 for strong anti-dump protection
              </span>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="block text-slate-300 font-medium">Max Top-10 Holders (%)</span>
              <input
                type="number"
                min={10}
                max={95}
                value={draft.maxTop10HoldersPct}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, maxTop10HoldersPct: Number(e.target.value) || 45 }))
                }
                className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
              />
              <span className="block text-[11px] text-slate-500">
                Reject tokens heavily concentrated in a few wallets
              </span>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="block text-slate-300 font-medium">Min Whale Net Buy (USD)</span>
              <input
                type="number"
                min={250}
                step={250}
                value={draft.minWhaleNetBuyUsd}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, minWhaleNetBuyUsd: Number(e.target.value) || 500 }))
                }
                className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
              />
              <span className="block text-[11px] text-slate-500">
                Minimum net inflow from large wallets
              </span>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="block text-slate-300 font-medium">Target Profit Multiplier (x)</span>
              <div className="grid grid-cols-3 gap-1.5">
                {[2, 3, 5].map((mult) => (
                  <button
                    key={mult}
                    type="button"
                    onClick={() => setDraft((p) => ({ ...p, targetUpsideMultiplier: mult }))}
                    className={`rounded-lg border py-2 font-mono text-xs font-semibold tabular-nums transition-colors ${
                      draft.targetUpsideMultiplier === mult
                        ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-700 bg-[#0F1623] text-slate-300 hover:text-white'
                    }`}
                  >
                    {mult}.0x
                  </button>
                ))}
              </div>
              <span className="block text-[11px] text-slate-500">
                Computes target price &amp; upside score
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 pt-1">
            <label className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2.5 text-xs text-slate-200 cursor-pointer">
              <span>Require Mint Renounced</span>
              <input
                type="checkbox"
                checked={draft.requireMintRenounced}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, requireMintRenounced: e.target.checked }))
                }
                className="h-4 w-4 accent-emerald-500"
              />
            </label>

            <label className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2.5 text-xs text-slate-200 cursor-pointer">
              <span>Require Freeze Disabled</span>
              <input
                type="checkbox"
                checked={draft.requireFreezeDisabled}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, requireFreezeDisabled: e.target.checked }))
                }
                className="h-4 w-4 accent-emerald-500"
              />
            </label>

            <label className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2.5 text-xs text-slate-200 cursor-pointer">
              <span>Block Dev/Whale Dump</span>
              <input
                type="checkbox"
                checked={draft.excludeDevDump}
                onChange={(e) => setDraft((p) => ({ ...p, excludeDevDump: e.target.checked }))}
                className="h-4 w-4 accent-emerald-500"
              />
            </label>

            <label className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2.5 text-xs text-slate-200 cursor-pointer">
              <span className="inline-flex items-center gap-1.5">
                <Bell className="h-3.5 w-3.5 text-cyan-400" />
                24/7 Telegram Push
              </span>
              <input
                type="checkbox"
                checked={draft.autoTelegramAlert}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, autoTelegramAlert: e.target.checked }))
                }
                className="h-4 w-4 accent-emerald-500"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
              <label className="inline-flex items-center gap-2">
                <span>Min. Whale Win-Rate (%):</span>
                <input
                  type="number"
                  min={40}
                  max={95}
                  value={draft.minWhaleWinRatePct ?? 70}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      minWhaleWinRatePct: Math.min(95, Math.max(40, Number(e.target.value) || 70)),
                    }))
                  }
                  className="w-16 rounded border border-slate-700 bg-[#0F1623] px-2 py-1 font-mono text-emerald-300 tabular-nums"
                />
              </label>

              <label className="inline-flex flex-wrap items-center gap-2 max-w-full">
                <span>Min Whale Buy Orders:</span>
                <select
                  value={draft.minWhaleBuyCount}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, minWhaleBuyCount: Number(e.target.value) }))
                  }
                  className="max-w-full min-w-0 rounded border border-slate-700 bg-[#0F1623] px-2 py-1 font-mono text-slate-200"
                >
                  <option value={1}>1x Buy</option>
                  <option value={2}>2x Buys (Steady)</option>
                  <option value={3}>3x+ Buys (Strong Confirmation)</option>
                </select>
              </label>

              <label className="inline-flex flex-wrap items-center gap-2 max-w-full">
                <span>Min Buy Pressure:</span>
                <select
                  value={draft.minBuyPressurePct}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, minBuyPressurePct: Number(e.target.value) }))
                  }
                  className="max-w-full min-w-0 rounded border border-slate-700 bg-[#0F1623] px-2 py-1 font-mono text-slate-200"
                >
                  <option value={50}>50%</option>
                  <option value={55}>55%</option>
                  <option value={58}>58%</option>
                  <option value={65}>65%</option>
                </select>
              </label>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveAndScan()}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{saving ? 'Saving...' : 'Save Settings & Apply Filter'}</span>
            </button>
          </div>

          {saveNotice && (
            <p className="text-xs text-emerald-400">{saveNotice}</p>
          )}
        </div>
      )}

      {/* Results Area */}
      <div className="p-5 space-y-4">
        {showDismissedManager && onDismissCoin && onRestoreCoin && onClearDismissedCoins && (
          <DismissedCoinsManager
            dismissedCoins={dismissedCoins}
            onDismissCoin={onDismissCoin}
            onRestoreCoin={onRestoreCoin}
            onClearDismissedCoins={onClearDismissedCoins}
            onClose={() => setShowDismissedManager(false)}
            knownCoins={candidates.map((c) => ({
              mint: c.mint,
              symbol: c.symbol,
              name: c.name,
            }))}
          />
        )}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200"
          >
            {error}
          </div>
        )}

        {loading && visibleCandidates.length === 0 ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {Array.from({ length: 2 }).map((_, idx) => (
              <div
                key={idx}
                className="h-44 rounded-xl border border-slate-800 bg-[#090D16] p-4 animate-pulse"
              />
            ))}
          </div>
        ) : visibleCandidates.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-[#090D16] px-5 py-10 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-200">
              No new tokens currently pass all anti-dump criteria
            </p>
            <p className="text-xs text-slate-400 max-w-xl mx-auto leading-relaxed">
              Out of {scannedPoolsCount} newly audited on-chain pools, none met all your strict thresholds simultaneously. You can wait for 24/7 Telegram alerts or switch to a slightly broader preset.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleApplyPreset(PRESETS[1].patch)}
                className="rounded-lg bg-emerald-500/15 border border-emerald-500/40 px-3.5 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 transition-colors"
              >
                Use Early 3x–5x Hunter Preset
              </button>
              {!showSettings && (
                <button
                  type="button"
                  onClick={() => setShowSettings(true)}
                  className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white transition-colors"
                >
                  Open Filter Settings
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {visibleCandidates.map((coin) => {
              const isWatchAdded = addedWatchlist.has(coin.mint);
              const chainMeta = getPumpFunChainMeta(coin.chainId, coin.mint);
              const dexLabel = getChainDexLabel(coin.chainId, coin.mint);
              const explorerLabel = getChainExplorerLabel(coin.chainId, coin.mint);
              return (
                <article
                  key={`${coin.chainId || 'sol'}-${coin.mint}`}
                  className="rounded-xl border border-slate-800 bg-[#090D16] p-4 space-y-3.5"
                >
                  {/* Top Row: Token Identity + Upside Score */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      {coin.logoUri ? (
                        <img
                          src={coin.logoUri}
                          alt={coin.symbol}
                          referrerPolicy="no-referrer"
                          className="mt-0.5 h-9 w-9 shrink-0 rounded-full bg-slate-800 object-cover"
                        />
                      ) : (
                        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800 font-mono text-xs font-bold text-slate-200">
                          {coin.symbol.slice(0, 2)}
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <h3 className="font-display text-base font-bold text-slate-50 whitespace-nowrap shrink-0">
                            {coin.symbol}
                          </h3>
                          <span
                            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold whitespace-nowrap shrink-0 ${chainMeta.badgeClass}`}
                          >
                            {chainMeta.shortLabel}
                          </span>
                          {coin.name && coin.name.trim().toLowerCase() !== coin.symbol.trim().toLowerCase() && (
                            <span className="text-xs text-slate-400 truncate min-w-0">
                              {coin.name}
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-[11px] text-slate-400 tabular-nums truncate">
                          Age {coin.pairAgeLabel} · {coin.dexId} · MCap{' '}
                          {formatCompactUsd(coin.marketCap)} · Liq{' '}
                          {formatCompactUsd(coin.liquidityUsd)}
                        </p>
                      </div>
                    </div>

                    <div className="text-right font-mono tabular-nums shrink-0 space-y-0.5">
                      <p className="text-xs font-semibold text-emerald-400 whitespace-nowrap">
                        Upside {coin.potentialUpsideScore}/100
                      </p>
                      <p className="text-xs text-slate-300 whitespace-nowrap">
                        Safety {coin.rugSafetyScore}/100
                      </p>
                    </div>
                  </div>

                  {/* Price & Target Profit Row */}
                  <div className="grid grid-cols-3 gap-3 rounded-lg border border-slate-800/80 bg-[#0F1623] px-3 py-2.5 font-mono text-xs tabular-nums">
                    <div>
                      <p className="text-[11px] font-sans text-slate-400">Entry Price</p>
                      <p className="font-semibold text-slate-100 mt-0.5">
                        {formatPrice(coin.priceUsd)}
                      </p>
                      <p
                        className={
                          coin.priceChange24h >= 0 ? 'text-[11px] text-emerald-400' : 'text-[11px] text-red-400'
                        }
                      >
                        {formatSignedPct(coin.priceChange24h)} (24h)
                      </p>
                    </div>

                    <div>
                      <p className="text-[11px] font-sans text-slate-400">
                        Target {coin.targetUpsideMultiplier}x
                      </p>
                      <p className="font-semibold text-emerald-400 mt-0.5">
                        {formatPrice(coin.targetUpsidePriceUsd)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Buy {coin.buyPressurePct.toFixed(0)}%
                      </p>
                    </div>

                    <div>
                      <p className="text-[11px] font-sans text-slate-400">Whale Accumulation</p>
                      <p className="font-semibold text-amber-300 mt-0.5">
                        +{formatCompactUsd(coin.totalWhaleNetBuyUsd)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {coin.whaleBuyOrdersCount}x buy orders
                      </p>
                    </div>
                  </div>

                  {/* Anti-Dump Verification Metadata & Expectancy EV */}
                  <div className="space-y-1.5 text-xs text-slate-300">
                    <p className="font-mono text-[11px] text-emerald-300 tabular-nums">
                      Anti-Dump Audit: {coin.mintAuthorityRenounced ? 'Mint Disabled ✓' : 'Mint Active'} ·{' '}
                      {coin.freezeAuthorityDisabled ? 'Freeze Disabled ✓' : 'Freeze Active'} · Top-10
                      Holders {coin.top10HoldersPct !== null ? `${coin.top10HoldersPct}%` : 'N/A'} ·{' '}
                      {coin.devDumpDetected ? 'Dev Dump Detected' : 'No Dev Dump ✓'}
                    </p>
                    {(() => {
                      const ev =
                        coin.expectancy ??
                        evaluateCoinExpectancyProfile({
                          priceUsd: coin.priceUsd,
                          liquidityUsd: coin.liquidityUsd,
                          marketCap: coin.marketCap,
                          buyPressurePct: coin.buyPressurePct,
                          rugSafetyScore: coin.rugSafetyScore,
                          mintAuthorityRenounced: coin.mintAuthorityRenounced,
                          freezeAuthorityDisabled: coin.freezeAuthorityDisabled,
                          devDumpDetected: coin.devDumpDetected,
                          top10HoldersPct: coin.top10HoldersPct,
                          priceChange1h: coin.priceChange1h,
                          priceChange24h: coin.priceChange24h,
                          repeatWhaleCount: coin.earlyWhales.length,
                        });
                      return (
                        <p className="font-mono text-[11px] text-cyan-300 tabular-nums">
                          Expectancy E = ({(ev.pw * 100).toFixed(0)}% × +{ev.wPct}%) − ({(ev.pl * 100).toFixed(0)}% × {ev.lPct}%) − {ev.cPct}% ={' '}
                          <strong className={ev.expectedPct >= 10 ? 'text-emerald-400' : 'text-amber-300'}>
                            {ev.expectedPct >= 0 ? '+' : ''}{ev.expectedPct.toFixed(2)}%
                          </strong>{' '}
                          · TP1 +25% ({formatPrice(coin.target25PriceUsd ?? ev.target25PriceUsd)}) / TP2 +50% ({formatPrice(coin.target50PriceUsd ?? ev.target50PriceUsd)})
                        </p>
                      );
                    })()}
                  </div>

                  {/* Early-Entering Whale Wallets (Real Follow from Early Entry) */}
                  {coin.earlyWhales.length > 0 && (
                    <div className="border-t border-slate-800/80 pt-3 space-y-2">
                      <p className="text-xs font-medium text-slate-300">
                        Early Entering Whales (Follow to track buys/sells on Telegram):
                      </p>
                      <div className="space-y-2">
                        {coin.earlyWhales.slice(0, 2).map((wh) => {
                          const isFollowed = followedWhales.some(
                            (fw) => fw.walletAddress === wh.walletAddress
                          );
                          return (
                            <div
                              key={wh.walletAddress}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2 text-xs"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2 font-mono">
                                  <Wallet className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                  <span className="font-semibold text-slate-100">
                                    {shortenAddress(wh.walletAddress, 5)}
                                  </span>
                                  <span className="text-slate-600" aria-hidden="true">·</span>
                                  <span className="font-sans text-emerald-400 font-medium">
                                    {wh.trackRecordLabel}
                                  </span>
                                  {typeof wh.winRatePct === 'number' && (
                                    <>
                                      <span className="text-slate-600" aria-hidden="true">·</span>
                                      <span
                                        className={`font-semibold tabular-nums ${
                                          wh.winRatePct >= (config.minWhaleWinRatePct ?? 70)
                                            ? 'text-emerald-300'
                                            : 'text-amber-300'
                                        }`}
                                      >
                                        WR {wh.winRatePct}%
                                      </span>
                                    </>
                                  )}
                                </div>
                                <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                                  Net +{formatCompactUsd(wh.netBuyUsd)} ({wh.buyCount}x buys) · Port{' '}
                                  {formatCompactUsd(wh.portfolioValueUsd)}
                                </p>
                              </div>

                              <button
                                type="button"
                                disabled={isFollowed || followingAddr === wh.walletAddress}
                                onClick={() =>
                                  handleFollowEarlyWhale(wh.walletAddress, coin.symbol, coin.chainId)
                                }
                                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors shrink-0 ${
                                  isFollowed
                                    ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                    : 'bg-cyan-500/20 border border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/30'
                                }`}
                              >
                                {isFollowed ? (
                                  <>
                                    <Check className="h-3.5 w-3.5" />
                                    <span>Following (TG)</span>
                                  </>
                                ) : (
                                  <>
                                    <UserPlus className="h-3.5 w-3.5" />
                                    <span>
                                      {followingAddr === wh.walletAddress
                                        ? 'Activating...'
                                        : 'Follow Whale'}
                                    </span>
                                  </>
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Coin Action Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenFullChart({
                            mint: coin.mint,
                            pairAddress: coin.pairAddress,
                            symbol: coin.symbol,
                            name: coin.name,
                            priceUsd: coin.priceUsd,
                            url: coin.url,
                            chainId: coin.chainId,
                            target2xPriceUsd: coin.targetUpsidePriceUsd,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors"
                      >
                        <BarChart2 className="h-3.5 w-3.5" />
                        <span>Chart &amp; Targets</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onAddWatchlist(coin.mint);
                          setAddedWatchlist((prev) => new Set(prev).add(coin.mint));
                        }}
                        className="rounded-lg border border-slate-700 bg-slate-800/60 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors whitespace-nowrap"
                      >
                        {isWatchAdded ? 'In Watchlist ✓' : '+ Watchlist'}
                      </button>

                      {onDismissCoin && (
                        <button
                          type="button"
                          onClick={() =>
                            onDismissCoin({
                              mint: coin.mint,
                              symbol: coin.symbol,
                              name: coin.name,
                              reason: 'Dismissed from Whale Early Entry Radar',
                            })
                          }
                          title={`Hide ${coin.symbol} from entry suggestions`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/60 px-2.5 py-1.5 text-xs font-medium text-slate-400 hover:border-amber-500/40 hover:text-amber-200 transition-colors whitespace-nowrap"
                        >
                          <EyeOff className="h-3.5 w-3.5 shrink-0" />
                          <span>Hide Forever</span>
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-slate-400 max-w-full min-w-0">
                      <a
                        href={buildChainExplorerAccountUrl(coin.mint, coin.chainId, coin.url)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 hover:text-slate-100 whitespace-nowrap"
                      >
                        <span>{explorerLabel}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                      <a
                        href={buildPumpFunTradeUrl(coin.mint, coin.chainId)}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-mobile-direct-app="1"
                        className="inline-flex items-center justify-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-medium text-emerald-300 hover:bg-emerald-500/25 max-w-full min-w-0 whitespace-nowrap"
                      >
                        <span>Pump.fun</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                      <a
                        href={buildChainDexTradeUrl({
                          action: 'buy',
                          mint: coin.mint,
                          pairAddress: coin.pairAddress,
                          chainId: coin.chainId,
                          dexUrl: coin.url,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-mobile-direct-app="1"
                        className="inline-flex items-center justify-center gap-1 font-medium text-emerald-400 hover:text-emerald-300 max-w-full min-w-0 whitespace-nowrap"
                      >
                        <span>{dexLabel}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {updatedAt && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-500">
            <span>Multi-chain real-time on-chain audit: Pool Safety + Holder Concentration + RPC/DexScreener Pool Trades</span>
            <span className="font-mono tabular-nums">
              Updated: {new Date(updatedAt).toLocaleTimeString('en-US')}
            </span>
          </div>
        )}
      </div>
    </section>
  );
};
