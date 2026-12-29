import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart2,
  Bell,
  BellOff,
  Calculator,
  Check,
  Copy,
  ExternalLink,
  GitFork,
  Pause,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  TrendingUp,
  UserCheck,
  UserPlus,
  Wallet,
} from 'lucide-react';
import type {
  CopyTradeGuardedExecuteResponse,
  CopyTradeStrategy,
  CopyTradeWhaleProfile,
  CopyTradeWhaleToken,
  FollowedWhaleProfile,
  SmartOrderRoutePlan,
  SmartOrderRoutingConfig,
  SmartRouteDexName,
  WhaleLookupResult,
} from '../types/solana';
import {
  buildPumpFunTradeUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  shortenAddress,
} from '../utils/solanaWallet';
import { validateStrategyNotificationExpectancy } from '../utils/expectancy';
import { ADAPTIVE_UPDATE_EVENT } from '../utils/adaptiveLearning';
import { isTokenStrictlySlBanned } from '../utils/systemBrain';
import { WhalePnlLeaderboard } from './WhalePnlLeaderboard';

interface CopyTradingViewProps {
  walletSolBalance?: number;
  strategies: CopyTradeStrategy[];
  followedWhales: FollowedWhaleProfile[];
  onFollowWhale: (payload: {
    walletAddress: string;
    label?: string;
    autoTelegramNotify?: boolean;
  }) => Promise<void>;
  onPatchFollowedWhale: (
    id: string,
    patch: Partial<{ active: boolean; autoTelegramNotify: boolean; label: string }>
  ) => Promise<void>;
  onDeleteFollowedWhale: (id: string) => Promise<void>;
  onSaveStrategy: (payload: {
    walletAddress: string;
    whaleLabel: string;
    trackRecordScore: number;
    winRatePct: number;
    allocationSol: number;
    takeProfitPct: number;
    stopLossPct: number;
    maxSlippageBps: number;
    aggressiveSlippageGuard?: boolean;
    autoTelegramNotify: boolean;
    active?: boolean;
    smartOrderRouting?: SmartOrderRoutingConfig;
    focusTokens: CopyTradeWhaleToken[];
  }) => Promise<void>;
  onPatchStrategy: (
    id: string,
    patch: Partial<{
      active: boolean;
      autoTelegramNotify: boolean;
      allocationSol: number;
      takeProfitPct: number;
      stopLossPct: number;
      maxSlippageBps: number;
      aggressiveSlippageGuard: boolean;
      smartOrderRouting: SmartOrderRoutingConfig;
    }>
  ) => Promise<void>;
  onDeleteStrategy: (id: string) => Promise<void>;
  onOpenChart: (token: {
    mint: string;
    pairAddress: string;
    symbol: string;
    name?: string;
    priceUsd: number;
    url?: string;
    target50Price?: number;
    target2xPrice?: number;
  }) => void;
  onAddWatchlist: (mint: string) => void;
}

type WhaleFilterMode = 'all' | 'smart_money' | 'high_winrate' | 'copied';

export const CopyTradingView: React.FC<CopyTradingViewProps> = ({
  walletSolBalance = 0,
  strategies,
  followedWhales,
  onFollowWhale,
  onPatchFollowedWhale,
  onDeleteFollowedWhale,
  onSaveStrategy,
  onPatchStrategy,
  onDeleteStrategy,
  onOpenChart,
  onAddWatchlist,
}) => {
  const [whales, setWhales] = useState<CopyTradeWhaleProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const [filterMode, setFilterMode] = useState<WhaleFilterMode>('all');
  const [defaultSolAllocation, setDefaultSolAllocation] = useState<number>(0.01);
  const [copyingAddress, setCopyingAddress] = useState<string | null>(null);
  const [copiedWalletToast, setCopiedWalletToast] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Search Any Custom Whale Wallet + Follow All Its Activities 24/7
  const [whaleSearchAddr, setWhaleSearchAddr] = useState('');
  const [whaleSearchLabel, setWhaleSearchLabel] = useState('');
  const [whaleSearching, setWhaleSearching] = useState(false);
  const [whaleLookupError, setWhaleLookupError] = useState<string | null>(null);
  const [whaleLookupResult, setWhaleLookupResult] = useState<WhaleLookupResult | null>(null);
  const [followingSaving, setFollowingSaving] = useState(false);

  // Smart Order Routing (SOR) Multi-Pool Split State (Raydium + Jupiter + Orca + Pump.fun)
  const [sorConfig, setSorConfig] = useState<SmartOrderRoutingConfig>({
    enabled: true,
    splitThresholdSol: 1.0,
    preferredDexes: ['Raydium', 'Jupiter', 'Orca', 'Pump.fun'],
    maxPools: 3,
  });
  const [sorSimAmountSol, setSorSimAmountSol] = useState<number>(2.5);
  const [sorSelectedMint, setSorSelectedMint] = useState<string>('');
  const [sorPlan, setSorPlan] = useState<SmartOrderRoutePlan | null>(null);
  const [sorLoading, setSorLoading] = useState(false);
  const [sorError, setSorError] = useState<string | null>(null);

  // Aggressive Slippage Protection State (Auto-Cancel if > 2% / 200 bps)
  const [aggressiveSlippageGuard, setAggressiveSlippageGuard] = useState<boolean>(true);
  const [maxSlippageBps, setMaxSlippageBps] = useState<number>(200);
  const [guardedCheckKey, setGuardedCheckKey] = useState<string | null>(null);
  const [guardedResult, setGuardedResult] = useState<CopyTradeGuardedExecuteResponse | null>(null);
  const [slippageAbortLogs, setSlippageAbortLogs] = useState<CopyTradeGuardedExecuteResponse[]>([]);

  // Expectancy Profit Simulator & Notification Validation Gate (Target 25%–50%)
  const [simWinRatePct, setSimWinRatePct] = useState<number>(72);
  const [simTpPct, setSimTpPct] = useState<number>(35);
  const [simSlPct, setSimSlPct] = useState<number>(8);
  const [simPoolLiqUsd, setSimPoolLiqUsd] = useState<number>(25_000);

  const inFlightRef = useRef(false);

  const fetchCopyWhales = async (showSpinner = false) => {
    if (inFlightRef.current && !showSpinner) return;
    inFlightRef.current = true;
    if (showSpinner) setLoading(true);
    try {
      const res = await fetch('/api/solana/copytrade/whales');
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to load copy-trading whale list.');
      }
      const data = (await res.json()) as {
        whales: CopyTradeWhaleProfile[];
        updatedAt: string;
      };
      setWhales(data.whales ?? []);
      setUpdatedAt(data.updatedAt);
      setError(null);
    } catch (err) {
      if (showSpinner) {
        setError(err instanceof Error ? err.message : 'Failed to load whale profiles.');
      }
    } finally {
      inFlightRef.current = false;
      if (showSpinner) setLoading(false);
    }
  };

  useEffect(() => {
    void fetchCopyWhales(true);
    const interval = window.setInterval(() => {
      void fetchCopyWhales(false);
    }, 1000);
    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const strategyByWallet = useMemo(() => {
    const map = new Map<string, CopyTradeStrategy>();
    for (const s of strategies) {
      map.set(s.walletAddress, s);
    }
    return map;
  }, [strategies]);

  const filteredWhales = useMemo(() => {
    return whales.filter((w) => {
      if (filterMode === 'smart_money') return w.trackRecordLabel === 'Verified Smart Money';
      if (filterMode === 'high_winrate') return w.winRatePct >= 70;
      if (filterMode === 'copied') return strategyByWallet.has(w.walletAddress);
      return true;
    });
  }, [whales, filterMode, strategyByWallet]);

  const strategyEvPreview = useMemo(() => {
    return validateStrategyNotificationExpectancy({
      winRatePct: simWinRatePct,
      takeProfitPct: simTpPct,
      stopLossPct: simSlPct,
      liquidityUsd: simPoolLiqUsd,
    });
  }, [simWinRatePct, simTpPct, simSlPct, simPoolLiqUsd]);

  const validatedStrategyStats = useMemo(() => {
    let passed = 0;
    let blocked = 0;
    for (const s of strategies) {
      const check = validateStrategyNotificationExpectancy({
        winRatePct: s.winRatePct,
        takeProfitPct: s.takeProfitPct,
        stopLossPct: s.stopLossPct,
      });
      if (check.isValid) passed += 1;
      else blocked += 1;
    }
    return { passed, blocked };
  }, [strategies]);

  const summary = useMemo(() => {
    const activeStrategies = strategies.filter((s) => s.active);
    const totalAllocatedSol = activeStrategies.reduce((acc, s) => acc + s.allocationSol, 0);
    const avgWinRate =
      whales.length > 0
        ? whales.reduce((acc, w) => acc + w.winRatePct, 0) / whales.length
        : 0;
    return {
      whaleCount: whales.length,
      activeCount: activeStrategies.length,
      avgWinRate,
      totalAllocatedSol,
    };
  }, [whales, strategies]);

  const [brainTick, setBrainTick] = useState(0);
  useEffect(() => {
    const onBrainUpdate = () => setBrainTick((n) => n + 1);
    window.addEventListener(ADAPTIVE_UPDATE_EVENT, onBrainUpdate);
    return () => window.removeEventListener(ADAPTIVE_UPDATE_EVENT, onBrainUpdate);
  }, []);

  const availableSorTokens = useMemo(() => {
    void brainTick;
    const map = new Map<string, { mint: string; symbol: string; name: string }>();
    for (const s of strategies) {
      for (const tok of s.focusTokens) {
        if (
          !isTokenStrictlySlBanned({
            mint: tok.mint,
            pairAddress: tok.pairAddress,
            symbol: tok.symbol,
          }) &&
          !map.has(tok.mint)
        ) {
          map.set(tok.mint, { mint: tok.mint, symbol: tok.symbol, name: tok.name });
        }
      }
    }
    for (const w of whales) {
      for (const tok of w.activeTokens) {
        if (
          !isTokenStrictlySlBanned({
            mint: tok.mint,
            pairAddress: tok.pairAddress,
            symbol: tok.symbol,
          }) &&
          !map.has(tok.mint)
        ) {
          map.set(tok.mint, { mint: tok.mint, symbol: tok.symbol, name: tok.name });
        }
      }
    }
    if (map.size === 0) {
      map.set('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', {
        mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
        symbol: 'JUP',
        name: 'Jupiter',
      });
      map.set('4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', {
        mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R',
        symbol: 'RAY',
        name: 'Raydium',
      });
    }
    return Array.from(map.values()).slice(0, 12);
  }, [strategies, whales]);

  const activeSorToken = useMemo(() => {
    return (
      availableSorTokens.find((t) => t.mint === sorSelectedMint) ??
      availableSorTokens[0] ?? {
        mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
        symbol: 'JUP',
        name: 'Jupiter',
      }
    );
  }, [availableSorTokens, sorSelectedMint]);

  useEffect(() => {
    if (!sorSelectedMint && activeSorToken.mint) {
      setSorSelectedMint(activeSorToken.mint);
    }
  }, [activeSorToken.mint, sorSelectedMint]);

  const computeSmartOrderRoute = async (
    targetMint = activeSorToken.mint,
    targetSymbol = activeSorToken.symbol,
    amountSol = sorSimAmountSol,
    cfg = sorConfig,
    slippageCapBps = maxSlippageBps,
    guardActive = aggressiveSlippageGuard
  ) => {
    if (!targetMint) return;
    setSorLoading(true);
    setSorError(null);
    try {
      const res = await fetch('/api/copytrade/smart-route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mint: targetMint,
          symbol: targetSymbol,
          allocationSol: amountSol,
          splitThresholdSol: cfg.enabled ? cfg.splitThresholdSol : 9999,
          preferredDexes: cfg.preferredDexes,
          maxPools: cfg.maxPools,
          maxSlippageBps: slippageCapBps,
          aggressiveSlippageGuard: guardActive,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as SmartOrderRoutePlan & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to compute DEX split route.');
      }
      setSorPlan(data);
    } catch (err) {
      setSorError(err instanceof Error ? err.message : 'Failed to compute Smart Order Routing.');
    } finally {
      setSorLoading(false);
    }
  };

  useEffect(() => {
    if (!activeSorToken.mint) return;
    void computeSmartOrderRoute(
      activeSorToken.mint,
      activeSorToken.symbol,
      sorSimAmountSol,
      sorConfig,
      maxSlippageBps,
      aggressiveSlippageGuard
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeSorToken.mint,
    sorSimAmountSol,
    sorConfig.enabled,
    sorConfig.splitThresholdSol,
    sorConfig.preferredDexes.join(','),
    sorConfig.maxPools,
    maxSlippageBps,
    aggressiveSlippageGuard,
  ]);

  const handleGuardedExecuteSwap = async (params: {
    key: string;
    mint: string;
    symbol: string;
    allocationSol: number;
    customMaxSlippageBps?: number;
    customGuard?: boolean;
    customSor?: SmartOrderRoutingConfig;
  }) => {
    setGuardedCheckKey(params.key);
    setActionFeedback(null);
    const guardEnabled = params.customGuard ?? aggressiveSlippageGuard;
    const capBps = guardEnabled
      ? Math.min(200, params.customMaxSlippageBps ?? maxSlippageBps)
      : params.customMaxSlippageBps ?? maxSlippageBps;

    try {
      const res = await fetch('/api/copytrade/execute-guarded', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mint: params.mint,
          symbol: params.symbol,
          allocationSol: params.allocationSol,
          maxSlippageBps: capBps,
          aggressiveSlippageGuard: guardEnabled,
          smartOrderRouting: params.customSor ?? sorConfig,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as CopyTradeGuardedExecuteResponse & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to verify pre-execution slippage estimate.');
      }
      setGuardedResult(data);
      if (data.status === 'ABORTED_SLIPPAGE') {
        setSlippageAbortLogs((prev) => [data, ...prev].slice(0, 8));
        setActionFeedback({
          type: 'err',
          text:
            data.abortReason ||
            `Execution for ${data.symbol} auto-aborted: estimated slippage ${data.estimatedSlippagePct.toFixed(2)}% > ${(data.maxSlippagePct).toFixed(2)}%.`,
        });
      } else {
        setActionFeedback({
          type: 'ok',
          text: `Slippage Protection Passed (${data.symbol}): Estimated ${data.estimatedSlippagePct.toFixed(2)}% <= ${data.maxSlippagePct.toFixed(2)}%. Click "Proceed Safe Swap" in the verification panel.`,
        });
      }
    } catch (err) {
      setActionFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to run Slippage Protection.',
      });
    } finally {
      setGuardedCheckKey(null);
    }
  };

  const togglePreferredDex = (dex: SmartRouteDexName) => {
    setSorConfig((prev) => {
      const exists = prev.preferredDexes.includes(dex);
      if (exists && prev.preferredDexes.length === 1) return prev;
      const next = exists
        ? prev.preferredDexes.filter((d) => d !== dex)
        : [...prev.preferredDexes, dex];
      return { ...prev, preferredDexes: next };
    });
  };

  const handleOneClickCopy = async (whale: CopyTradeWhaleProfile) => {
    setCopyingAddress(whale.walletAddress);
    setActionFeedback(null);
    try {
      const effectiveMaxBps = aggressiveSlippageGuard
        ? Math.min(200, maxSlippageBps)
        : whale.recommendedStrategy.maxSlippageBps;
      await onSaveStrategy({
        walletAddress: whale.walletAddress,
        whaleLabel: whale.trackRecordLabel,
        trackRecordScore: whale.trackRecordScore,
        winRatePct: whale.winRatePct,
        allocationSol: defaultSolAllocation || whale.recommendedStrategy.allocationSol,
        takeProfitPct: whale.recommendedStrategy.takeProfitPct,
        stopLossPct: whale.recommendedStrategy.stopLossPct,
        maxSlippageBps: effectiveMaxBps,
        aggressiveSlippageGuard,
        autoTelegramNotify: true,
        active: true,
        smartOrderRouting: sorConfig,
        focusTokens: whale.activeTokens,
      });
      for (const tok of whale.activeTokens.slice(0, 2)) {
        onAddWatchlist(tok.mint);
      }
      setActionFeedback({
        type: 'ok',
        text: `Whale strategy ${shortenAddress(whale.walletAddress, 4)} copied (${defaultSolAllocation} SOL · TP +${whale.recommendedStrategy.takeProfitPct}% / SL -${whale.recommendedStrategy.stopLossPct}%) & monitored 24/7.`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to copy whale strategy.',
      });
    } finally {
      setCopyingAddress(null);
    }
  };

  const handleCopyAddress = async (addr: string) => {
    try {
      await navigator.clipboard.writeText(addr);
      setCopiedWalletToast(addr);
      window.setTimeout(() => setCopiedWalletToast(null), 1500);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const handleLookupWhaleWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    const addr = whaleSearchAddr.trim();
    if (!addr) return;
    setWhaleSearching(true);
    setWhaleLookupError(null);
    setWhaleLookupResult(null);
    try {
      const res = await fetch(`/api/solana/whale-lookup/${encodeURIComponent(addr)}`);
      const data = (await res.json().catch(() => ({}))) as WhaleLookupResult & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to read whale wallet address on Solana RPC.');
      }
      setWhaleLookupResult(data);
    } catch (err) {
      setWhaleLookupError(err instanceof Error ? err.message : 'Failed to inspect whale wallet.');
    } finally {
      setWhaleSearching(false);
    }
  };

  const handleFollowLookupWhale = async (address: string, customLabel?: string) => {
    setFollowingSaving(true);
    setActionFeedback(null);
    try {
      await onFollowWhale({
        walletAddress: address,
        label: customLabel?.trim() || undefined,
        autoTelegramNotify: true,
      });
      setActionFeedback({
        type: 'ok',
        text: `Whale wallet ${shortenAddress(address, 5)} followed. All subsequent on-chain activities will be pushed to Telegram tagged [WHALE ACTIVITY].`,
      });
      setWhaleSearchAddr('');
      setWhaleSearchLabel('');
    } catch (err) {
      setActionFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to follow whale wallet.',
      });
    } finally {
      setFollowingSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 4-Column Copy-Trading KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Detected Whales Ready to Copy</p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-semibold text-slate-50 tabular-nums">
            {summary.whaleCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Verified via on-chain balance &amp; order flow
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Active Copy-Trade Strategies</p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-semibold text-emerald-400 tabular-nums">
            {summary.activeCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Synced to 24/7 Telegram signal monitor
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Leaderboard Est. Win Rate</p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-semibold text-amber-400 tabular-nums">
            {summary.avgWinRate.toFixed(1)}%
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Based on net buy &amp; hold consistency
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Total Copy Capital Allocated</p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-semibold text-slate-50 tabular-nums">
            {summary.totalAllocatedSol.toFixed(2)} SOL
          </p>
          <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
            {walletSolBalance > 0
              ? `Wallet balance: ${walletSolBalance.toFixed(3)} SOL`
              : 'Standalone mode (no login required)'}
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200"
        >
          {error}
        </div>
      )}

      {actionFeedback && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-xs ${
            actionFeedback.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-red-500/30 bg-red-500/10 text-red-200'
          }`}
        >
          {actionFeedback.text}
        </div>
      )}

      {/* Search Any Custom Whale Wallet + Follow All Its Activities 24/7 */}
      <section className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3.5">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-100">
              Search &amp; Follow Any Whale Wallet Activity (24/7 Telegram)
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Enter any Solana wallet address to inspect its balance, token holdings, and recent transactions, then follow it to stream all activity to Telegram Bot
            </p>
          </div>
          <span className="font-mono text-xs text-emerald-400 tabular-nums">
            {followedWhales.length} whales followed
          </span>
        </div>

        <form onSubmit={(e) => void handleLookupWhaleWallet(e)} className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={whaleSearchAddr}
              onChange={(e) => setWhaleSearchAddr(e.target.value)}
              placeholder="Paste Solana whale wallet address (e.g. GThUX...)"
              className="w-full rounded-lg border border-slate-700 bg-[#090D16] py-2 pl-9 pr-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <input
            type="text"
            value={whaleSearchLabel}
            onChange={(e) => setWhaleSearchLabel(e.target.value)}
            placeholder="Name / Label (e.g. Insider Whale 1)"
            className="sm:w-56 rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={whaleSearching || whaleSearchAddr.trim().length < 32}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Search className={`h-3.5 w-3.5 ${whaleSearching ? 'animate-spin' : ''}`} />
            <span>{whaleSearching ? 'Checking RPC...' : 'Lookup Wallet'}</span>
          </button>
        </form>

        {whaleLookupError && (
          <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
            {whaleLookupError}
          </div>
        )}

        {whaleLookupResult && (
          <div className="rounded-lg border border-slate-700 bg-[#090D16] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="space-y-0.5">
                <p className="font-mono text-xs font-semibold text-slate-100 break-all">
                  {whaleLookupResult.walletAddress}
                </p>
                <p className="font-mono text-xs text-slate-300 tabular-nums">
                  Balance: <strong className="text-emerald-400">{whaleLookupResult.solBalance.toFixed(3)} SOL</strong> · Est. Portfolio:{' '}
                  <strong className="text-slate-100">{formatCompactUsd(whaleLookupResult.totalUsdValue)}</strong> · {whaleLookupResult.tokenCount} SPL tokens
                </p>
              </div>
              <button
                type="button"
                disabled={followingSaving}
                onClick={() =>
                  void handleFollowLookupWhale(whaleLookupResult.walletAddress, whaleSearchLabel)
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>
                  {followingSaving ? 'Saving...' : 'Follow All Activity (+ 24/7 Telegram Bot)'}
                </span>
              </button>
            </div>

            {whaleLookupResult.topTokens.length > 0 && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                {whaleLookupResult.topTokens.map((tok, idx) => (
                  <div
                    key={`${tok.mint.toLowerCase()}-${idx}`}
                    className="rounded border border-slate-800 bg-[#0F1623] px-2.5 py-2 font-mono text-[11px] tabular-nums"
                  >
                    <p className="font-semibold text-slate-100 truncate">{tok.symbol}</p>
                    <p className="text-emerald-400">
                      {tok.valueUsd > 0 ? formatCompactUsd(tok.valueUsd) : `${tok.amount.toFixed(2)}`}
                    </p>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-300">
                Latest 6 On-Chain Transactions of This Wallet
              </p>
              <div className="divide-y divide-slate-800/70 rounded border border-slate-800 bg-[#0F1623]">
                {whaleLookupResult.recentTransactions.length === 0 ? (
                  <p className="px-3 py-3 text-xs text-slate-500">
                    No recent transactions recorded on RPC for this address yet.
                  </p>
                ) : (
                  whaleLookupResult.recentTransactions.map((tx) => (
                    <div
                      key={tx.signature}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 font-mono text-[11px] tabular-nums"
                    >
                      <span className="font-semibold text-slate-100">{tx.actionLabel}</span>
                      <div className="flex items-center gap-3 text-slate-400">
                        <span className={tx.solDelta >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                          {tx.solDelta >= 0 ? '+' : ''}
                          {tx.solDelta.toFixed(4)} SOL
                        </span>
                        <span>{new Date(tx.timestamp).toLocaleTimeString('en-US')}</span>
                        <a
                          href={tx.explorerUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sky-400 hover:underline"
                        >
                          Solscan
                        </a>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {followedWhales.length > 0 && (
          <div className="space-y-2 pt-1">
            <p className="text-xs font-semibold text-slate-300">
              Whale Wallets Currently Followed 24/7
            </p>
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {followedWhales.map((fw) => (
                <div
                  key={fw.id}
                  className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-slate-800 bg-[#090D16] px-3.5 py-2.5 text-xs min-w-0"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-100 truncate">{fw.label}</span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {shortenAddress(fw.walletAddress, 4)}
                      </span>
                      <span className={fw.active ? 'text-emerald-400 font-semibold' : 'text-slate-500'}>
                        {fw.active ? 'Active' : 'Paused'}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-slate-400 truncate">
                      {fw.lastActivitySummary || 'Waiting for new transaction activity...'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        void onPatchFollowedWhale(fw.id, { autoTelegramNotify: !fw.autoTelegramNotify })
                      }
                      title="Toggle 24/7 Telegram Alerts"
                      className={`rounded border p-1 ${
                        fw.autoTelegramNotify
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-700 bg-slate-800 text-slate-400'
                      }`}
                    >
                      {fw.autoTelegramNotify ? <Bell className="h-3 w-3" /> : <BellOff className="h-3 w-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onPatchFollowedWhale(fw.id, { active: !fw.active })}
                      title={fw.active ? 'Pause' : 'Activate'}
                      className="rounded border border-slate-700 bg-slate-800 p-1 text-slate-300 hover:text-white"
                    >
                      {fw.active ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteFollowedWhale(fw.id)}
                      title="Remove Followed Wallet"
                      className="rounded border border-slate-700 bg-slate-800 p-1 text-slate-400 hover:text-red-300"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Smart Order Routing (SOR) Multi-Pool Split Engine (Raydium + Jupiter + Orca) */}
      <section
        aria-label="Multi-DEX Smart Order Routing"
        className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4"
      >
        <div className="flex flex-col gap-3 border-b border-slate-800 pb-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <GitFork className="h-4 w-4 text-cyan-400 shrink-0" />
              <h2 className="font-display text-base font-semibold text-slate-100">
                Smart Order Routing · Auto-Split Multi-Pool DEX (Raydium &amp; Jupiter)
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Automatically splits large allocations across Raydium, Jupiter Aggregator, and Orca liquidity pools during volatile whale entries to reduce execution slippage.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              role="switch"
              aria-checked={aggressiveSlippageGuard}
              onClick={() => setAggressiveSlippageGuard((prev) => !prev)}
              className={`inline-flex min-h-[38px] sm:min-h-0 w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-center text-xs font-semibold transition-colors whitespace-normal sm:whitespace-nowrap ${
                aggressiveSlippageGuard
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                  : 'border-slate-700 bg-[#090D16] text-slate-400 hover:text-slate-200'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              <span>
                {aggressiveSlippageGuard
                  ? `Slippage Protection: Auto-Abort > ${(maxSlippageBps / 100).toFixed(1)}%`
                  : 'Slippage Protection: Disabled'}
              </span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={sorConfig.enabled}
              onClick={() =>
                setSorConfig((prev) => ({ ...prev, enabled: !prev.enabled }))
              }
              className={`inline-flex min-h-[38px] sm:min-h-0 items-center gap-2 rounded-lg border px-3 py-1.5 text-center text-xs font-semibold transition-colors leading-tight ${
                sorConfig.enabled
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-700 bg-[#090D16] text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>{sorConfig.enabled ? 'Auto-Split Active' : 'Auto-Split Disabled'}</span>
            </button>

            <button
              type="button"
              onClick={() => void computeSmartOrderRoute()}
              disabled={sorLoading}
              className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-center text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition-colors leading-tight"
            >
              <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${sorLoading ? 'animate-spin' : ''}`} />
              <span>Compute Route</span>
            </button>
          </div>
        </div>

        {/* SOR + Aggressive Slippage Protection Configuration Strip */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-5 text-xs">
          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1.5">
            <label htmlFor="sor-token-select" className="block text-[11px] text-slate-400">
              Simulation &amp; Routing Target Token
            </label>
            <select
              id="sor-token-select"
              value={activeSorToken.mint}
              onChange={(e) => setSorSelectedMint(e.target.value)}
              className="w-full rounded border border-slate-700 bg-[#0F1623] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              {availableSorTokens.map((t, idx) => (
                <option key={`${t.mint.toLowerCase()}-${idx}`} value={t.mint}>
                  {t.symbol} · {t.name}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1.5">
            <label htmlFor="sor-alloc-select" className="block text-[11px] text-slate-400">
              Copy-Trade Order Size
            </label>
            <select
              id="sor-alloc-select"
              value={sorSimAmountSol}
              onChange={(e) => setSorSimAmountSol(Number(e.target.value))}
              className="w-full rounded border border-slate-700 bg-[#0F1623] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value={0.01}>0.01 SOL (Micro)</option>
              <option value={0.5}>0.50 SOL (Small)</option>
              <option value={1}>1.00 SOL (Medium)</option>
              <option value={2.5}>2.50 SOL (Large)</option>
              <option value={5}>5.00 SOL (Whale Entry)</option>
              <option value={10}>10.00 SOL (Max Size)</option>
            </select>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1.5">
            <label htmlFor="sor-threshold-select" className="block text-[11px] text-slate-400">
              Auto-Split Threshold (&ge; SOL)
            </label>
            <select
              id="sor-threshold-select"
              value={sorConfig.splitThresholdSol}
              onChange={(e) =>
                setSorConfig((prev) => ({ ...prev, splitThresholdSol: Number(e.target.value) }))
              }
              className="w-full rounded border border-slate-700 bg-[#0F1623] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
            >
              <option value={0.5}>&ge; 0.50 SOL</option>
              <option value={1}>&ge; 1.00 SOL</option>
              <option value={2}>&ge; 2.00 SOL</option>
              <option value={5}>&ge; 5.00 SOL</option>
            </select>
          </div>

          <div className="rounded-lg border border-amber-500/25 bg-[#090D16] p-3 space-y-1.5">
            <label htmlFor="sor-max-slippage-select" className="block text-[11px] text-amber-300">
              Slippage Protection Cap
            </label>
            <select
              id="sor-max-slippage-select"
              value={maxSlippageBps}
              onChange={(e) => setMaxSlippageBps(Number(e.target.value))}
              className="w-full rounded border border-slate-700 bg-[#0F1623] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
            >
              <option value={100}>Max 1.0% (Ultra Tight)</option>
              <option value={150}>Max 1.5% (Tight)</option>
              <option value={200}>Max 2.0% (Auto-Abort &gt;2%)</option>
            </select>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1.5">
            <span className="block text-[11px] text-slate-400">Priority DEX Pools</span>
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {(['Raydium', 'Jupiter', 'Orca', 'Pump.fun'] as const).map((dex) => {
                const active = sorConfig.preferredDexes.includes(dex);
                return (
                  <button
                    key={dex}
                    type="button"
                    onClick={() => togglePreferredDex(dex)}
                    className={`rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                        : 'border-slate-700 bg-[#0F1623] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {dex}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {sorError && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
            {sorError}
          </div>
        )}

        {/* Pre-Execution Slippage Guard Result Banner */}
        {guardedResult && (
          <div
            role="status"
            className={`rounded-lg border px-4 py-3 text-xs space-y-2 ${
              guardedResult.status === 'ABORTED_SLIPPAGE'
                ? 'border-red-500/45 bg-red-500/10 text-red-200'
                : 'border-emerald-500/45 bg-emerald-500/10 text-emerald-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                {guardedResult.status === 'ABORTED_SLIPPAGE' ? (
                  <ShieldAlert className="h-4 w-4 text-red-400 shrink-0" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                )}
                <span>
                  {guardedResult.status === 'ABORTED_SLIPPAGE'
                    ? `EXECUTION AUTO-ABORTED · ${guardedResult.symbol} (Slippage ${guardedResult.estimatedSlippagePct.toFixed(2)}% > ${guardedResult.maxSlippagePct.toFixed(2)}%)`
                    : `SLIPPAGE PROTECTION PASSED · ${guardedResult.symbol} (${guardedResult.estimatedSlippagePct.toFixed(2)}% <= ${guardedResult.maxSlippagePct.toFixed(2)}%)`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setGuardedResult(null)}
                className="text-[11px] text-slate-300 hover:text-white underline"
              >
                Close
              </button>
            </div>
            <p className="font-mono text-[11px] tabular-nums">
              {guardedResult.status === 'ABORTED_SLIPPAGE'
                ? guardedResult.abortReason
                : `Verified route via ${guardedResult.dexRouteLabel} · Pool Liquidity ${formatCompactUsd(guardedResult.poolLiquidityUsd)} · Order ${guardedResult.allocationSol} SOL.`}
            </p>
            {guardedResult.status === 'ALLOWED' && guardedResult.swapUrl && (
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={guardedResult.swapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors"
                >
                  <span>
                    Proceed Safe Swap ({guardedResult.allocationSol} SOL · Est. Slippage{' '}
                    {guardedResult.estimatedSlippagePct.toFixed(2)}%)
                  </span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <a
                  href={buildPumpFunTradeUrl(guardedResult.mint)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors"
                >
                  <span>Trade on Pump.fun</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}
          </div>
        )}

        {sorPlan && (
          <div className="space-y-3">
            {sorPlan.executionBlocked ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/45 bg-red-500/10 px-4 py-3 text-xs text-red-200"
              >
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-red-400 shrink-0" />
                  <span className="font-semibold">{sorPlan.abortReason}</span>
                </div>
                <span className="font-mono text-[11px] text-red-300 tabular-nums">
                  Est. {sorPlan.estimatedSlippagePct.toFixed(2)}% &gt; Limit{' '}
                  {sorPlan.maxSlippagePct.toFixed(2)}%
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-[#090D16] px-4 py-2 text-xs text-emerald-300">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span>
                    Slippage Protection:{' '}
                    <strong>
                      {sorPlan.slippageStatus === 'CAUTION' ? 'CAUTION (Near Limit)' : 'SAFE'}
                    </strong>{' '}
                    · Est. Slippage{' '}
                    <strong className="font-mono tabular-nums">
                      {sorPlan.estimatedSlippagePct.toFixed(2)}%
                    </strong>{' '}
                    (&le; {sorPlan.maxSlippagePct.toFixed(2)}% max)
                  </span>
                </div>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {sorPlan.jupiterQuoteVerified
                    ? `Jupiter Quote Live${sorPlan.jupiterPriceImpactBps !== null ? ` (${(sorPlan.jupiterPriceImpactBps / 100).toFixed(2)}%)` : ''}`
                    : 'Live Pool Depth Calculation'}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#090D16] px-4 py-3 text-xs">
              <div className="space-y-0.5">
                <p className="font-semibold text-slate-100">
                  {sorPlan.symbol} · {sorPlan.strategyLabel}
                </p>
                <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {sorPlan.poolsAnalyzed} Solana liquidity pools analyzed · Order size {sorPlan.totalAllocationSol} SOL ({formatCompactUsd(sorPlan.totalAllocationUsd)})
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-5 font-mono tabular-nums">
                <div>
                  <span className="block font-sans text-[10px] text-slate-500">Single-Pool Slippage</span>
                  <span className="text-red-300 font-semibold">
                    {(sorPlan.singleDexWorstSlippageBps / 100).toFixed(2)}% ({sorPlan.singleDexWorstSlippageBps} bps)
                  </span>
                </div>
                <div>
                  <span className="block font-sans text-[10px] text-slate-500">SOR Multi-Pool</span>
                  <span className={sorPlan.executionBlocked ? 'text-red-400 font-semibold' : 'text-emerald-400 font-semibold'}>
                    {sorPlan.estimatedSlippagePct.toFixed(2)}% ({sorPlan.estimatedSlippageBps} bps)
                  </span>
                </div>
                <div>
                  <span className="block font-sans text-[10px] text-slate-500">Slippage Efficiency</span>
                  <span className="text-cyan-300 font-semibold">
                    Saved {sorPlan.slippageSavedBps} bps ({sorPlan.slippageSavedPct}%)
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {sorPlan.legs.map((leg, i) => (
                <div
                  key={`${leg.dexLabel}-${i}`}
                  className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 space-y-2.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-100">{leg.dexLabel}</p>
                      <p className="text-[11px] text-slate-400">{leg.poolType}</p>
                    </div>
                    <span className="font-mono text-sm font-bold text-cyan-300 tabular-nums">
                      {leg.sharePct}%
                    </span>
                  </div>

                  {/* Clean horizontal allocation proportion bar */}
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full transition-all ${
                        sorPlan.executionBlocked ? 'bg-red-400' : 'bg-emerald-400'
                      }`}
                      style={{ width: `${leg.sharePct}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between font-mono text-[11px] text-slate-300 tabular-nums">
                    <span>
                      Allocation: <strong className="text-slate-100">{leg.allocationSol} SOL</strong> ({formatCompactUsd(leg.allocationUsd)})
                    </span>
                    <span className={leg.routedSlippageBps > sorPlan.maxSlippageBps ? 'text-red-400' : 'text-emerald-400'}>
                      Est. {(leg.routedSlippageBps / 100).toFixed(2)}%
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-1 text-[11px]">
                    <span className="font-mono text-slate-500 tabular-nums">
                      Liq Pool {formatCompactUsd(leg.liquidityUsd)}
                    </span>
                    {sorPlan.executionBlocked ? (
                      <span className="inline-flex items-center gap-1 font-medium text-red-400">
                        <AlertTriangle className="h-3 w-3" />
                        <span>Aborted (&gt;{(sorPlan.maxSlippagePct).toFixed(1)}%)</span>
                      </span>
                    ) : (
                      <a
                        href={leg.swapUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-emerald-400 hover:text-emerald-300"
                      >
                        <span>Execute Leg</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {slippageAbortLogs.length > 0 && (
              <div className="rounded-lg border border-red-500/25 bg-[#090D16] p-3 space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between text-red-300 font-semibold">
                  <span>Slippage Protection Auto-Abort History (&gt;2%)</span>
                  <button
                    type="button"
                    onClick={() => setSlippageAbortLogs([])}
                    className="text-slate-400 hover:text-white font-normal"
                  >
                    Clear
                  </button>
                </div>
                <div className="divide-y divide-slate-800/70">
                  {slippageAbortLogs.slice(0, 4).map((ab, idx) => (
                    <div
                      key={`${ab.mint}-${ab.checkedAt}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 py-1.5 font-mono tabular-nums"
                    >
                      <span className="text-slate-200">
                        {ab.symbol} ({ab.allocationSol} SOL) ·{' '}
                        <strong className="text-red-400">
                          Est. {ab.estimatedSlippagePct.toFixed(2)}%
                        </strong>{' '}
                        &gt; Limit {ab.maxSlippagePct.toFixed(2)}%
                      </span>
                      <span className="text-slate-500">
                        Liq {formatCompactUsd(ab.poolLiquidityUsd)} ·{' '}
                        {new Date(ab.checkedAt).toLocaleTimeString('en-US')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Whale PNL Leaderboard: Ranked by Real-Time 30-Day Profit + Auto-Copy Quick-Toggle */}
      <WhalePnlLeaderboard
        strategies={strategies}
        defaultAllocationSol={defaultSolAllocation}
        smartOrderRouting={sorConfig}
        onSaveStrategy={onSaveStrategy}
        onPatchStrategy={onPatchStrategy}
        onOpenChart={onOpenChart}
        onAddWatchlist={onAddWatchlist}
      />

      {/* Expectancy Calculator & Notification Validation Gate Module */}
      <section
        aria-label="Copy-Trading Expectancy Calculator"
        className="rounded-xl border border-cyan-500/25 bg-[#0F1623] p-5 space-y-4"
      >
        <div className="flex flex-col gap-3 border-b border-slate-800 pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-2">
              <Calculator className="mt-0.5 h-4 w-4 text-cyan-400 shrink-0" />
              <h2 className="font-display text-base font-semibold leading-snug text-slate-100 text-balance">
                Expectancy Validation &amp; Notification Gate · E = (Pw × W) − (Pl × L) − C
              </h2>
            </div>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
              Every Copy-Trading signal must meet the 25%–50% profit target and yield positive Expectancy (E &gt; 0%) before alerts are pushed to dashboard or Telegram.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums lg:shrink-0">
            <span className="rounded-lg border border-slate-800 bg-[#090D16] px-3 py-1.5 text-slate-300">
              EV+ Passed Strategies:{' '}
              <strong className="text-emerald-400">
                {validatedStrategyStats.passed}/{strategies.length}
              </strong>
              {validatedStrategyStats.blocked > 0 && (
                <span className="text-amber-300"> ({validatedStrategyStats.blocked} held)</span>
              )}
            </span>
            <span
              className={`rounded-lg border px-3 py-1.5 font-semibold ${
                strategyEvPreview.isValid
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-red-500/40 bg-red-500/10 text-red-300'
              }`}
            >
              {strategyEvPreview.isValid
                ? 'EV+ NOTIFICATION PASSED ✓'
                : 'NOTIFICATION HELD'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 text-xs">
          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1.5">
            <label htmlFor="ev-sim-winrate" className="block text-[11px] text-slate-400">
              Whale Win-Rate Pw (%)
            </label>
            <input
              id="ev-sim-winrate"
              type="number"
              min={15}
              max={92}
              value={simWinRatePct}
              onChange={(e) => setSimWinRatePct(Math.max(15, Math.min(92, Number(e.target.value) || 50)))}
              className="w-full rounded border border-slate-700 bg-[#0F1623] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1.5">
            <label htmlFor="ev-sim-tp" className="block text-[11px] text-slate-400">
              Profit Target W (25%–50%)
            </label>
            <input
              id="ev-sim-tp"
              type="number"
              min={5}
              max={100}
              value={simTpPct}
              onChange={(e) => setSimTpPct(Math.max(5, Math.min(100, Number(e.target.value) || 25)))}
              className="w-full rounded border border-slate-700 bg-[#0F1623] px-2.5 py-1.5 font-mono text-xs text-emerald-300 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1.5">
            <label htmlFor="ev-sim-sl" className="block text-[11px] text-slate-400">
              Stop-Loss L (%)
            </label>
            <input
              id="ev-sim-sl"
              type="number"
              min={2}
              max={35}
              value={simSlPct}
              onChange={(e) => setSimSlPct(Math.max(2, Math.min(35, Number(e.target.value) || 8)))}
              className="w-full rounded border border-slate-700 bg-[#0F1623] px-2.5 py-1.5 font-mono text-xs text-red-300 focus:border-red-500 focus:outline-none"
            />
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1.5">
            <label htmlFor="ev-sim-liq" className="block text-[11px] text-slate-400">
              Pool Liquidity (Cost C)
            </label>
            <select
              id="ev-sim-liq"
              value={simPoolLiqUsd}
              onChange={(e) => setSimPoolLiqUsd(Number(e.target.value))}
              className="w-full rounded border border-slate-700 bg-[#0F1623] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            >
              <option value={10000}>$10K (Cost ~2.07%)</option>
              <option value={25000}>$25K (Cost ~1.57%)</option>
              <option value={75000}>$75K (Cost ~1.17%)</option>
              <option value={200000}>$200K+ (Cost ~0.87%)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#090D16] px-4 py-3 font-mono text-xs tabular-nums">
          <div className="space-y-1">
            <p className="text-slate-200">
              E = ({(strategyEvPreview.pw * 100).toFixed(1)}% × +{strategyEvPreview.wPct}%) − ({(strategyEvPreview.pl * 100).toFixed(1)}% × {strategyEvPreview.lPct}%) − {strategyEvPreview.cPct}% ={' '}
              <strong
                className={
                  strategyEvPreview.expectedPct >= 10
                    ? 'text-emerald-400'
                    : strategyEvPreview.expectedPct > 0
                    ? 'text-amber-300'
                    : 'text-red-400'
                }
              >
                {strategyEvPreview.expectedPct >= 0 ? '+' : ''}
                {strategyEvPreview.expectedPct.toFixed(2)}% / trade
              </strong>
            </p>
            <p className="font-sans text-[11px] text-slate-400">{strategyEvPreview.reason}</p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[11px]">
            <span>
              Profit Factor:{' '}
              <strong className="text-cyan-300">{strategyEvPreview.profitFactor.toFixed(2)}x</strong>
            </span>
            <span>
              Est. +25%/Day Goal:{' '}
              <strong className="text-emerald-300">
                {strategyEvPreview.tradesForDaily25
                  ? `~${strategyEvPreview.tradesForDaily25} trades`
                  : 'Skip (EV <= 0)'}
              </strong>
            </span>
          </div>
        </div>
      </section>

      {/* Main 2-Column Split: Left Whale Leaderboard (7 cols) + Right Copied Strategies (5 cols) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left: Detected Profitable Whales Ready for 1-Click Copy */}
        <div className="lg:col-span-7 min-w-0 overflow-hidden rounded-xl border border-slate-800 bg-[#0F1623]">
          <div className="border-b border-slate-800 p-5 space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-base font-semibold text-slate-100">
                  1-Click Whale Strategy Copy-Trading
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Copy entry sizing, Take-Profit, Stop-Loss targets, and 24/7 tracking from active Solana whale wallets
                </p>
              </div>
              <button
                type="button"
                onClick={() => void fetchCopyWhales(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 shrink-0 leading-tight"
              >
                <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh Whales</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap max-w-full items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1">
                {(
                  [
                    { id: 'all', label: 'All Whales' },
                    { id: 'smart_money', label: 'Smart Money' },
                    { id: 'high_winrate', label: 'Win Rate >= 70%' },
                    { id: 'copied', label: `Copied (${strategies.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterMode(tab.id)}
                    className={`rounded-md px-2.5 py-1 text-center text-xs font-medium transition-colors leading-tight ${
                      filterMode === tab.id
                        ? 'bg-slate-800 text-slate-50'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs w-full sm:w-auto min-w-0">
                <label htmlFor="copy-default-sol" className="text-slate-400">
                  1-Click Capital:
                </label>
                <select
                  id="copy-default-sol"
                  value={defaultSolAllocation}
                  onChange={(e) => setDefaultSolAllocation(Number(e.target.value))}
                  className="max-w-full min-w-0 rounded-lg border border-slate-700 bg-[#090D16] px-2.5 py-1 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  <option value={0.01}>0.01 SOL</option>
                  <option value={0.05}>0.05 SOL</option>
                  <option value={0.1}>0.10 SOL</option>
                  <option value={0.25}>0.25 SOL</option>
                  <option value={0.5}>0.50 SOL</option>
                  <option value={1}>1.00 SOL</option>
                  <option value={2}>2.00 SOL</option>
                  <option value={5}>5.00 SOL</option>
                </select>
              </div>
            </div>
          </div>

          <div className="divide-y divide-slate-800/75">
            {loading && whales.length === 0 ? (
              Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="p-5">
                  <div className="h-20 w-full rounded bg-slate-800/40" />
                </div>
              ))
            ) : filteredWhales.length === 0 ? (
              <div className="px-5 py-12 text-center text-xs text-slate-400">
                No whales match this filter yet. Click &ldquo;All Whales&rdquo; or press &ldquo;Refresh Whales&rdquo;.
              </div>
            ) : (
              filteredWhales.map((whale, index) => {
                const existing = strategyByWallet.get(whale.walletAddress);
                const isCopying = copyingAddress === whale.walletAddress;

                return (
                  <div key={whale.walletAddress} className="p-5 space-y-3.5 hover:bg-slate-800/20 transition-colors">
                    {/* Top Row: Rank, Address, Label & 1-Click Copy CTA */}
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-slate-500 tabular-nums">
                            #{index + 1}
                          </span>
                          <Wallet className="h-3.5 w-3.5 text-slate-400" />
                          <span className="font-mono font-semibold text-slate-100">
                            {shortenAddress(whale.walletAddress, 6)}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyAddress(whale.walletAddress)}
                            className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-100"
                          >
                            {copiedWalletToast === whale.walletAddress ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>{copiedWalletToast === whale.walletAddress ? 'Copied' : 'Copy'}</span>
                          </button>
                          <span className="text-slate-700" aria-hidden="true">·</span>
                          <span
                            className={`font-semibold ${
                              whale.trackRecordLabel === 'Verified Smart Money'
                                ? 'text-emerald-400'
                                : whale.trackRecordLabel === 'Active Whale'
                                ? 'text-amber-300'
                                : 'text-slate-300'
                            }`}
                          >
                            {whale.trackRecordLabel} ({whale.trackRecordScore}/100)
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs tabular-nums text-slate-300">
                          <span>
                            Win Rate: <strong className="text-emerald-400">{whale.winRatePct}%</strong>
                          </span>
                          <span>
                            Est. Momentum:{' '}
                            <strong
                              className={
                                whale.estimatedRoiPct >= 0 ? 'text-emerald-400' : 'text-red-400'
                              }
                            >
                              {formatSignedPct(whale.estimatedRoiPct)}
                            </strong>
                          </span>
                          <span>
                            Net Buy: <strong className="text-slate-100">{formatCompactUsd(whale.totalNetBuyUsd)}</strong>
                          </span>
                          <span>
                            Portfolio:{' '}
                            <strong className="text-slate-100">
                              {whale.portfolioValueUsd > 0
                                ? formatCompactUsd(whale.portfolioValueUsd)
                                : `${whale.solBalance} SOL`}
                            </strong>
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:shrink-0">
                        <a
                          href={`https://solscan.io/account/${whale.walletAddress}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white transition-colors leading-tight"
                        >
                          <span translate="no" className="notranslate">Solscan</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>

                        <button
                          type="button"
                          disabled={isCopying}
                          onClick={() => void handleOneClickCopy(whale)}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-center text-xs font-semibold transition-colors leading-tight disabled:opacity-50 ${
                            existing
                              ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                              : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                          }`}
                        >
                          <UserCheck className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {isCopying
                              ? 'Copying...'
                              : existing
                              ? 'Copied · Update'
                              : 'Copy Strategy (1 Click)'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Recommended Preset Line + Expectancy Validation */}
                    <div className="space-y-1 text-xs font-mono tabular-nums">
                      <p className="text-slate-400">
                        Strategy Style: <span className="text-slate-200">{whale.recommendedStrategy.styleLabel}</span> · {whale.totalBuysCount}x buys detected · Avg order {formatCompactUsd(whale.avgOrderUsd)}
                      </p>
                      {(() => {
                        const whaleEv =
                          whale.expectancy ??
                          validateStrategyNotificationExpectancy({
                            winRatePct: whale.winRatePct,
                            takeProfitPct: whale.recommendedStrategy.takeProfitPct,
                            stopLossPct: whale.recommendedStrategy.stopLossPct,
                          }).metrics;
                        return (
                          <p className="text-[11px] text-cyan-300">
                            Expectancy E ={' '}
                            <strong
                              className={
                                whaleEv.expectedPct >= 10
                                  ? 'text-emerald-400'
                                  : whaleEv.expectedPct > 0
                                  ? 'text-amber-300'
                                  : 'text-red-400'
                              }
                            >
                              {whaleEv.expectedPct >= 0 ? '+' : ''}
                              {whaleEv.expectedPct.toFixed(2)}%
                            </strong>{' '}
                            (TP +25%..+{whale.recommendedStrategy.takeProfitPct}% · SL -{whale.recommendedStrategy.stopLossPct}% · PF {whaleEv.profitFactor.toFixed(2)}x) ·{' '}
                            <span className={whaleEv.expectedPct > 0 ? 'text-emerald-400' : 'text-red-400'}>
                              {whaleEv.expectedPct > 0 ? 'EV+ Validated ✓' : 'Weak EV'}
                            </span>
                          </p>
                        );
                      })()}
                    </div>

                    {/* Active Token Positions of This Whale */}
                    {whale.activeTokens.length > 0 && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {whale.activeTokens.slice(0, 4).map((tok) => (
                          <div
                            key={`${whale.walletAddress}-${tok.mint}`}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-xs min-w-0"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-slate-100">{tok.symbol}</span>
                                <span className="text-slate-600" aria-hidden="true">·</span>
                                <span className="font-mono text-slate-300 tabular-nums">
                                  {formatPrice(tok.priceUsd)}
                                </span>
                                {tok.rugSafe && (
                                  <ShieldCheck
                                    className="h-3.5 w-3.5 text-emerald-400 shrink-0"
                                    aria-label="Passed baseline Anti-Rug check"
                                  />
                                )}
                              </div>
                              <p className="font-mono text-[11px] text-slate-400 tabular-nums truncate">
                                {tok.buyCount}x buys · Net {formatCompactUsd(tok.netBuyUsd)} ·{' '}
                                <span className={tok.priceChange1h >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                                  {formatSignedPct(tok.priceChange1h)} 1h
                                </span>
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenChart({
                                    mint: tok.mint,
                                    pairAddress: tok.pairAddress,
                                    symbol: tok.symbol,
                                    name: tok.name,
                                    priceUsd: tok.priceUsd,
                                    url: tok.dexUrl,
                                    target50Price: tok.priceUsd * 1.5,
                                    target2xPrice: tok.priceUsd * 2,
                                  })
                                }
                                title="Open Token Chart"
                                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300"
                              >
                                <BarChart2 className="h-3.5 w-3.5" />
                              </button>
                              <a
                                href={buildPumpFunTradeUrl(tok.mint)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={`Trade ${tok.symbol} on Pump.fun`}
                                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:border-emerald-500/50 transition-colors"
                              >
                                <span>Pump.fun</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                              <button
                                type="button"
                                disabled={
                                  guardedCheckKey === `whale-${whale.walletAddress}-${tok.mint}`
                                }
                                onClick={() =>
                                  void handleGuardedExecuteSwap({
                                    key: `whale-${whale.walletAddress}-${tok.mint}`,
                                    mint: tok.mint,
                                    symbol: tok.symbol,
                                    allocationSol: defaultSolAllocation || 0.01,
                                  })
                                }
                                title="Verify Slippage Protection (<=2%) & Mirror Swap"
                                className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
                              >
                                <ShieldCheck className="h-3 w-3" />
                                <span>
                                  {guardedCheckKey === `whale-${whale.walletAddress}-${tok.mint}`
                                    ? 'Checking...'
                                    : 'Mirror (<2%)'}
                                </span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {updatedAt && (
            <div className="border-t border-slate-800/80 px-5 py-2.5 text-[11px] text-slate-500 flex items-center justify-between">
              <span>On-chain data sources: GeckoTerminal &amp; Solana Mainnet RPC</span>
              <span className="font-mono tabular-nums">
                Updated {new Date(updatedAt).toLocaleTimeString('en-US')}
              </span>
            </div>
          )}
        </div>

        {/* Right: User's Active Copied Strategies (Synced 24/7 with Server & Telegram) */}
        <div className="lg:col-span-5 min-w-0 overflow-hidden rounded-xl border border-slate-800 bg-[#0F1623]">
          <div className="border-b border-slate-800 px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <TrendingUp className="h-4 w-4 text-emerald-400 shrink-0" />
                <h3 className="font-display text-base font-semibold text-slate-100">
                  My Copy-Trading Strategies
                </h3>
              </div>
              <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
                {strategies.length} saved
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Every new active whale transaction is automatically monitored 24/7 by the server &amp; sent to your Telegram
            </p>
          </div>

          <div className="divide-y divide-slate-800/80">
            {strategies.length === 0 ? (
              <div className="px-6 py-12 text-center space-y-2">
                <UserCheck className="mx-auto h-6 w-6 text-slate-500" />
                <p className="text-sm font-medium text-slate-300">
                  No Copied Whale Strategies Yet
                </p>
                <p className="mx-auto max-w-xs text-xs text-slate-500">
                  Click the &ldquo;Copy Strategy (1 Click)&rdquo; button on a whale wallet on the left to mirror its TP/SL targets and monitor its activity 24/7.
                </p>
              </div>
            ) : (
              strategies.map((strat) => {
                const primaryToken = strat.focusTokens[0];
                const evCheck = validateStrategyNotificationExpectancy({
                  winRatePct: strat.winRatePct,
                  takeProfitPct: strat.takeProfitPct,
                  stopLossPct: strat.stopLossPct,
                });
                return (
                  <div key={strat.id} className="p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-slate-100">
                            {shortenAddress(strat.walletAddress, 5)}
                          </span>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span
                            className={`font-semibold ${
                              strat.active ? 'text-emerald-400' : 'text-slate-500'
                            }`}
                          >
                            {strat.active ? 'Active' : 'Paused'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          {strat.whaleLabel} · Score {strat.trackRecordScore}/100 · Win Rate {strat.winRatePct}%
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            void onPatchStrategy(strat.id, {
                              autoTelegramNotify: !strat.autoTelegramNotify,
                            })
                          }
                          title="Toggle 24/7 Telegram Notifications"
                          className={`rounded-md border p-1.5 transition-colors ${
                            strat.autoTelegramNotify
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                              : 'border-slate-700 bg-slate-800 text-slate-400'
                          }`}
                        >
                          {strat.autoTelegramNotify ? (
                            <Bell className="h-3.5 w-3.5" />
                          ) : (
                            <BellOff className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void onPatchStrategy(strat.id, { active: !strat.active })}
                          title={strat.active ? 'Pause Strategy' : 'Activate Strategy'}
                          className="rounded-md border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white transition-colors"
                        >
                          {strat.active ? (
                            <Pause className="h-3.5 w-3.5" />
                          ) : (
                            <Play className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteStrategy(strat.id)}
                          title="Delete Strategy"
                          className="rounded-md border border-slate-700 bg-slate-800 p-1.5 text-slate-400 hover:text-red-300 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Editable Allocation & TP/SL Controls */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                      <div className="min-w-0 rounded-lg border border-slate-800 bg-[#090D16] px-2.5 py-2">
                        <span className="block font-sans text-[10px] text-slate-500">Copy Size</span>
                        <div className="mt-0.5 flex items-center justify-between gap-1">
                          <span className="font-semibold text-slate-100">
                            {strat.allocationSol} SOL
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void onPatchStrategy(strat.id, {
                                allocationSol: strat.allocationSol >= 2 ? 0.5 : strat.allocationSol * 2,
                              })
                            }
                            className="font-sans text-[10px] text-emerald-400 hover:underline"
                          >
                            Edit
                          </button>
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-800 bg-[#090D16] px-2.5 py-2">
                        <span className="block font-sans text-[10px] text-slate-500">Take Profit (25-50%)</span>
                        <div className="mt-0.5 flex items-center justify-between gap-1">
                          <span
                            className={`font-semibold ${
                              evCheck.inTargetBand25to50 ? 'text-emerald-400' : 'text-amber-300'
                            }`}
                          >
                            +{strat.takeProfitPct}%
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void onPatchStrategy(strat.id, {
                                takeProfitPct:
                                  strat.takeProfitPct >= 50 || strat.takeProfitPct < 25
                                    ? 25
                                    : Math.min(50, strat.takeProfitPct + 5),
                              })
                            }
                            className="font-sans text-[10px] text-slate-400 hover:text-white"
                          >
                            +5%
                          </button>
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-800 bg-[#090D16] px-2.5 py-2">
                        <span className="block font-sans text-[10px] text-slate-500">Stop Loss</span>
                        <div className="mt-0.5 flex items-center justify-between gap-1">
                          <span className="font-semibold text-red-400">-{strat.stopLossPct}%</span>
                          <button
                            type="button"
                            onClick={() =>
                              void onPatchStrategy(strat.id, {
                                stopLossPct: strat.stopLossPct >= 15 ? 5 : strat.stopLossPct + 2,
                              })
                            }
                            className="font-sans text-[10px] text-slate-400 hover:text-white"
                          >
                            +2%
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Expectancy Notification Gate Status */}
                    <div
                      className={`rounded-lg border px-3 py-2 font-mono text-[11px] tabular-nums space-y-1 ${
                        evCheck.isValid
                          ? 'border-emerald-500/30 bg-[#090D16]'
                          : 'border-amber-500/40 bg-amber-500/5'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-slate-300">
                          E = ({(evCheck.pw * 100).toFixed(0)}%×+{evCheck.wPct}%) − ({(evCheck.pl * 100).toFixed(0)}%×{evCheck.lPct}%) − {evCheck.cPct}%
                        </span>
                        <strong className={evCheck.expectedPct > 0 ? 'text-emerald-400' : 'text-red-400'}>
                          E = {evCheck.expectedPct >= 0 ? '+' : ''}
                          {evCheck.expectedPct.toFixed(2)}%
                        </strong>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 font-sans text-[10px]">
                        <span className={evCheck.isValid ? 'text-emerald-300' : 'text-amber-300'}>
                          {evCheck.isValid
                            ? 'EV+ NOTIFICATIONS ACTIVE ✓ (25%–50% target validated)'
                            : `NOTIFICATIONS HELD: ${evCheck.reason}`}
                        </span>
                        {!evCheck.inTargetBand25to50 && (
                          <button
                            type="button"
                            onClick={() =>
                              void onPatchStrategy(strat.id, {
                                takeProfitPct: strat.takeProfitPct < 25 ? 25 : 50,
                              })
                            }
                            className="font-semibold text-cyan-300 hover:underline whitespace-nowrap"
                          >
                            {strat.takeProfitPct < 25 ? 'Set TP 25%' : 'Set TP 50%'}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Smart Order Routing + Aggressive Slippage Protection per Strategy */}
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/90 bg-[#090D16] px-3 py-2 text-[11px]">
                        <div className="flex items-center gap-1.5 text-slate-300">
                          <GitFork className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                          <span>
                            {strat.smartOrderRouting?.enabled !== false
                              ? strat.allocationSol >= (strat.smartOrderRouting?.splitThresholdSol ?? 1.0)
                                ? `SOR Split Active: Raydium + Jupiter (>= ${strat.smartOrderRouting?.splitThresholdSol ?? 1.0} SOL)`
                                : `SOR Standby: Auto-Split if order >= ${strat.smartOrderRouting?.splitThresholdSol ?? 1.0} SOL`
                              : 'SOR Split Disabled (Single DEX)'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void onPatchStrategy(strat.id, {
                              smartOrderRouting: {
                                enabled: !(strat.smartOrderRouting?.enabled ?? true),
                                splitThresholdSol: strat.smartOrderRouting?.splitThresholdSol ?? 1.0,
                                preferredDexes: strat.smartOrderRouting?.preferredDexes ?? ['Raydium', 'Jupiter', 'Orca', 'Pump.fun'],
                                maxPools: strat.smartOrderRouting?.maxPools ?? 3,
                              },
                            })
                          }
                          className="font-medium text-cyan-300 hover:text-cyan-200 whitespace-nowrap"
                        >
                          {strat.smartOrderRouting?.enabled !== false ? 'Disable SOR' : 'Enable SOR'}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-[#090D16] px-3 py-2 text-[11px]">
                        <div className="flex items-center gap-1.5 text-amber-200">
                          <ShieldAlert className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                          <span>
                            {strat.aggressiveSlippageGuard !== false
                              ? `Slippage Protection: Auto-Abort > ${(Math.min(200, strat.maxSlippageBps || 200) / 100).toFixed(1)}%`
                              : `Guard Disabled (Max ${(strat.maxSlippageBps / 100).toFixed(1)}%)`}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void onPatchStrategy(strat.id, {
                                maxSlippageBps:
                                  strat.maxSlippageBps <= 100
                                    ? 150
                                    : strat.maxSlippageBps <= 150
                                    ? 200
                                    : 100,
                                aggressiveSlippageGuard: true,
                              })
                            }
                            className="font-mono text-[10px] text-amber-300 hover:text-amber-100"
                          >
                            Edit Limit
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void onPatchStrategy(strat.id, {
                                aggressiveSlippageGuard: strat.aggressiveSlippageGuard === false,
                              })
                            }
                            className="font-medium text-slate-300 hover:text-white"
                          >
                            {strat.aggressiveSlippageGuard !== false ? 'ON' : 'OFF'}
                          </button>
                        </div>
                      </div>
                    </div>

                    {primaryToken && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                        <span className="text-slate-400 font-mono tabular-nums">
                          Focus token: <strong className="text-slate-100">{primaryToken.symbol}</strong> ({formatPrice(primaryToken.priceUsd)})
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenChart({
                                mint: primaryToken.mint,
                                pairAddress: primaryToken.pairAddress,
                                symbol: primaryToken.symbol,
                                name: primaryToken.name,
                                priceUsd: primaryToken.priceUsd,
                                url: primaryToken.dexUrl,
                                target50Price: primaryToken.priceUsd * 1.5,
                                target2xPrice: primaryToken.priceUsd * 2,
                              })
                            }
                            className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:text-white"
                          >
                            Chart
                          </button>
                          <a
                            href={buildPumpFunTradeUrl(primaryToken.mint)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:border-emerald-500/50 transition-colors"
                          >
                            <span>Pump.fun</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                          <button
                            type="button"
                            disabled={guardedCheckKey === `strat-${strat.id}`}
                            onClick={() =>
                              void handleGuardedExecuteSwap({
                                key: `strat-${strat.id}`,
                                mint: primaryToken.mint,
                                symbol: primaryToken.symbol,
                                allocationSol: strat.allocationSol,
                                customMaxSlippageBps: strat.maxSlippageBps,
                                customGuard: strat.aggressiveSlippageGuard !== false,
                                customSor: strat.smartOrderRouting,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                          >
                            <ShieldCheck className="h-3 w-3" />
                            <span>
                              {guardedCheckKey === `strat-${strat.id}`
                                ? 'Checking Slippage...'
                                : `Safe Swap ${strat.allocationSol} SOL`}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
