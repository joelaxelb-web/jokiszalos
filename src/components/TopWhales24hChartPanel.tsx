import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart,
  Bar,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowUpRight,
  Check,
  Copy,
  Download,
  RefreshCw,
  TrendingUp,
  UserPlus,
  Wallet,
} from 'lucide-react';
import type {
  CopyTradeStrategy,
  CopyTradeWhaleToken,
  FollowedWhaleLiveActivityItem,
  FollowedWhaleProfile,
  PumpFunChainId,
  SmartOrderRoutingConfig,
  WhaleLeaderboardEntry,
  WhaleLeaderboardResponse,
} from '../types/solana';
import { downloadCsvFile } from '../utils/csvExport';
import {
  buildChainExplorerAccountUrl,
  buildChainExplorerTxUrl,
  formatCompactUsd,
  getPumpFunChainMeta,
  getSessionAuthHeaders,
  PUMPFUN_CHAIN_LIST,
  shortenAddress,
} from '../utils/solanaWallet';

interface AutoCopyStrategyPayload {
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
}

interface TopWhales24hChartPanelProps {
  selectedChain?: PumpFunChainId;
  onSelectChain?: (chain: PumpFunChainId) => void;
  followedWhales: FollowedWhaleProfile[];
  copyStrategies: CopyTradeStrategy[];
  walletSolBalance?: number;
  onFollowWhale: (payload: {
    walletAddress: string;
    label?: string;
    chainId?: string;
    autoTelegramNotify?: boolean;
  }) => Promise<void>;
  onSaveCopyStrategy: (payload: AutoCopyStrategyPayload) => Promise<void>;
  onOpenWhaleRadar: () => void;
  onOpenCopyTrade?: () => void;
  refreshRateSec?: number;
  isAutoRefreshPaused?: boolean;
}

const BAR_COLORS = ['#10b981', '#34d399', '#38bdf8', '#818cf8', '#f59e0b'];

const CHART_MARGIN = { top: 10, right: 12, left: 0, bottom: 4 };
const AXIS_TICK = { fill: '#94a3b8', fontSize: 11 };
const X_AXIS_LINE = { stroke: '#334155' };
const TOOLTIP_CURSOR = { fill: 'rgba(148, 163, 184, 0.08)' };
const BAR_RADIUS: [number, number, number, number] = [5, 5, 0, 0];

const formatYAxisUsd = (v: number): string =>
  v >= 1000 ? `$${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}K` : `$${v}`;

interface TopWhaleChartPoint {
  rankLabel: string;
  walletAddress: string;
  buyVolumeUsd: number;
  netBuyUsd: number;
  winRatePct: number;
  buyTradesCount: number;
  portfolioValueUsd: number;
  topAsset: string;
}

const TopWhalesTooltipContent: React.FC<{
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: TopWhaleChartPoint }>;
}> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;
  return (
    <div className="rounded-lg border border-slate-700 bg-[#0F1623] px-3.5 py-2.5 shadow-xl text-xs space-y-1 font-mono tabular-nums">
      <p className="font-semibold text-slate-100">{item.rankLabel}</p>
      <p className="text-emerald-400">
        Buy Capital: {formatCompactUsd(item.buyVolumeUsd)}
      </p>
      <p className={item.netBuyUsd >= 0 ? 'text-sky-400' : 'text-red-400'}>
        Net Accumulation: {item.netBuyUsd >= 0 ? '+' : '-'}
        {formatCompactUsd(Math.abs(item.netBuyUsd))}
      </p>
      <p className="text-slate-300">
        Win-Rate {item.winRatePct}% · {item.buyTradesCount}x Buys · Top: {item.topAsset}
      </p>
    </div>
  );
};

const renderTopWhalesTooltip = (props: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: TopWhaleChartPoint }>;
}) => <TopWhalesTooltipContent active={props.active} payload={props.payload} />;

const TopWhalesBarChartSection = React.memo<{ chartData: TopWhaleChartPoint[] }>(
  ({ chartData }) => (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
        <BarChart data={chartData} margin={CHART_MARGIN} barGap={6}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
          <XAxis
            dataKey="rankLabel"
            tick={AXIS_TICK}
            axisLine={X_AXIS_LINE}
            tickLine={false}
          />
          <YAxis
            width={56}
            tick={AXIS_TICK}
            axisLine={false}
            tickLine={false}
            tickFormatter={formatYAxisUsd}
          />
          <Tooltip cursor={TOOLTIP_CURSOR} content={renderTopWhalesTooltip} />
          <Bar
            dataKey="buyVolumeUsd"
            name="24h Buy Capital"
            radius={BAR_RADIUS}
            maxBarSize={36}
            isAnimationActive={false}
          >
            {chartData.map((entry, index) => (
              <Cell
                key={entry.walletAddress}
                fill={BAR_COLORS[index % BAR_COLORS.length]}
              />
            ))}
          </Bar>
          <Bar
            dataKey="netBuyUsd"
            name="Net Accumulation"
            fill="#334155"
            radius={BAR_RADIUS}
            maxBarSize={28}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
);

const DEFAULT_SMART_ORDER_ROUTING: SmartOrderRoutingConfig = {
  enabled: true,
  splitThresholdSol: 1.0,
  preferredDexes: ['Raydium', 'Jupiter', 'Orca'],
  maxPools: 3,
};

export const TopWhales24hChartPanel: React.FC<TopWhales24hChartPanelProps> = React.memo(({
  selectedChain = 'all',
  followedWhales,
  copyStrategies,
  walletSolBalance = 0,
  onFollowWhale,
  onSaveCopyStrategy,
  onOpenWhaleRadar,
  onOpenCopyTrade,
  refreshRateSec = 5,
  isAutoRefreshPaused = false,
}) => {
  const [whales, setWhales] = useState<WhaleLeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [followingAddr, setFollowingAddr] = useState<string | null>(null);
  const [copyingAddr, setCopyingAddr] = useState<string | null>(null);
  const [autoCopyingAll, setAutoCopyingAll] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [autoCopyFeedback, setAutoCopyFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const inFlightRef = useRef(false);
  const lastWhalesSigRef = useRef('');
  const lastUpdatedAtRef = useRef<string | null>(null);

  const fetchTopWhales = useCallback(async (showSpinner = false, forceRefresh = false) => {
    if (inFlightRef.current && !showSpinner && !forceRefresh) return;
    inFlightRef.current = true;
    if (showSpinner) {
      setLoading(true);
      setError((prev) => (prev === null ? prev : null));
    }
    try {
      const res = await fetch(
        `/api/solana/whales/leaderboard?sort=volume&chain=${encodeURIComponent(selectedChain)}${
          forceRefresh ? '&refresh=1' : ''
        }`,
        {
          headers: getSessionAuthHeaders(),
        }
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to load 24h whale buy capital distribution.');
      }
      const data = (await res.json()) as WhaleLeaderboardResponse;
      const top5 = [...(data.leaderboard ?? [])]
        .sort((a, b) => b.buyVolumeUsd - a.buyVolumeUsd || b.netBuyUsd - a.netBuyUsd)
        .slice(0, 5);
      const nextSig = top5
        .map(
          (w) =>
            `${w.chainId ?? ''}:${w.walletAddress}:${Math.round(w.buyVolumeUsd)}:${Math.round(w.netBuyUsd)}:${w.winRatePct}:${w.buyTradesCount}:${w.accumulatingAssets[0]?.symbol ?? ''}`
        )
        .join('|');
      if (nextSig !== lastWhalesSigRef.current) {
        lastWhalesSigRef.current = nextSig;
        setWhales(top5);
      }
      const nextUpdatedAt = data.updatedAt ?? null;
      if (nextUpdatedAt && nextUpdatedAt !== lastUpdatedAtRef.current) {
        lastUpdatedAtRef.current = nextUpdatedAt;
        setUpdatedAt(nextUpdatedAt);
      }
      setError((prev) => (prev === null ? prev : null));
    } catch (err) {
      if (showSpinner) {
        setError(
          err instanceof Error ? err.message : 'Failed to load top 5 whales 24h chart.'
        );
      }
    } finally {
      inFlightRef.current = false;
      if (showSpinner) setLoading(false);
    }
  }, [selectedChain]);

  useEffect(() => {
    void fetchTopWhales(true, false);
    if (isAutoRefreshPaused) return;
    const intervalMs = Math.max(8, refreshRateSec * 2) * 1000;
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchTopWhales(false, false);
    }, intervalMs);
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void fetchTopWhales(false, true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [fetchTopWhales, refreshRateSec, isAutoRefreshPaused]);

  const chartData = useMemo(() => {
    return whales.map((w, idx) => ({
      rankLabel: `#${idx + 1} ${shortenAddress(w.walletAddress, 4)}`,
      walletAddress: w.walletAddress,
      buyVolumeUsd: Math.round(w.buyVolumeUsd),
      netBuyUsd: Math.round(w.netBuyUsd),
      winRatePct: w.winRatePct,
      buyTradesCount: w.buyTradesCount,
      portfolioValueUsd: w.portfolioValueUsd,
      topAsset: w.accumulatingAssets[0]?.symbol ?? 'SOL',
    }));
  }, [whales]);

  const totalTop5BuyUsd = useMemo(
    () => chartData.reduce((sum, item) => sum + item.buyVolumeUsd, 0),
    [chartData]
  );

  // 5% allocation per whale based on active wallet SOL balance (fallback baseline 1 SOL -> 0.05 SOL)
  const effectiveSolBaseline = walletSolBalance > 0 ? walletSolBalance : 1;
  const perWhaleAllocationSol = useMemo(
    () => Math.max(0.01, Number((effectiveSolBaseline * 0.05).toFixed(4))),
    [effectiveSolBaseline]
  );

  const copiedAddresses = useMemo(
    () => new Set(copyStrategies.map((s) => s.walletAddress)),
    [copyStrategies]
  );

  const copiedTopCount = useMemo(
    () => whales.filter((w) => copiedAddresses.has(w.walletAddress)).length,
    [whales, copiedAddresses]
  );

  const buildDefaultStrategyPayload = useCallback(
    (w: WhaleLeaderboardEntry): AutoCopyStrategyPayload => ({
      walletAddress: w.walletAddress,
      whaleLabel: w.label || `Top Whale #${w.rank} (${shortenAddress(w.walletAddress, 4)})`,
      trackRecordScore: Number(w.trackRecordScore ?? 75),
      winRatePct: Number(w.winRatePct ?? 60),
      allocationSol: perWhaleAllocationSol,
      takeProfitPct: 25,
      stopLossPct: 8,
      maxSlippageBps: 200,
      aggressiveSlippageGuard: true,
      autoTelegramNotify: true,
      active: true,
      smartOrderRouting: DEFAULT_SMART_ORDER_ROUTING,
      focusTokens: (w.accumulatingAssets ?? []).slice(0, 5).map((asset) => ({
        mint: asset.mint,
        pairAddress: asset.pairAddress,
        symbol: asset.symbol,
        name: asset.name,
        priceUsd: asset.priceUsd,
        buyCount: asset.buyCount,
        netBuyUsd: asset.netBuyUsd,
        priceChange1h: asset.priceChange1h,
        priceChange24h: asset.priceChange1h,
        rugSafe: asset.rugSafe,
        dexUrl: asset.dexUrl,
      })),
    }),
    [perWhaleAllocationSol]
  );

  const handleFollow = async (w: WhaleLeaderboardEntry) => {
    setFollowingAddr(w.walletAddress);
    try {
      await onFollowWhale({
        walletAddress: w.walletAddress,
        label: w.label,
        chainId: w.chainId,
        autoTelegramNotify: true,
      });
    } finally {
      setFollowingAddr(null);
    }
  };

  const handleAutoCopySingle = async (w: WhaleLeaderboardEntry) => {
    setCopyingAddr(w.walletAddress);
    setAutoCopyFeedback(null);
    try {
      await onSaveCopyStrategy(buildDefaultStrategyPayload(w));
      setAutoCopyFeedback({
        type: 'ok',
        text: `Auto-Copy strategy for ${shortenAddress(
          w.walletAddress,
          5
        )} active (${perWhaleAllocationSol} SOL / 5% allocation · TP +25% / SL -8%).`,
      });
    } catch (err) {
      setAutoCopyFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Failed to create Auto-Copy strategy for this whale.',
      });
    } finally {
      setCopyingAddr(null);
    }
  };

  const handleAutoCopyTopWhales = async () => {
    if (whales.length === 0 || autoCopyingAll) return;
    setAutoCopyingAll(true);
    setAutoCopyFeedback(null);
    try {
      const targets = whales.filter((w) => !copiedAddresses.has(w.walletAddress));
      const batch = targets.length > 0 ? targets : whales;
      let savedCount = 0;
      for (const whale of batch) {
        await onSaveCopyStrategy(buildDefaultStrategyPayload(whale));
        savedCount += 1;
      }
      setAutoCopyFeedback({
        type: 'ok',
        text:
          targets.length > 0
            ? `${savedCount} new copy-trading strategies created automatically (5% / ${perWhaleAllocationSol} SOL per whale · TP +25% / SL -8% / Slippage Guard 2%).`
            : `All ${savedCount} Top Whales updated with default settings (5% / ${perWhaleAllocationSol} SOL per whale).`,
      });
    } catch (err) {
      setAutoCopyFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Failed to create automatic Auto-Copy strategies.',
      });
    } finally {
      setAutoCopyingAll(false);
    }
  };

  const handleExportWhaleActivityCsv = async () => {
    if (exportingCsv) return;
    setExportingCsv(true);
    setAutoCopyFeedback(null);
    try {
      let liveActivities: FollowedWhaleLiveActivityItem[] = [];
      if (followedWhales.length > 0) {
        try {
          const res = await fetch('/api/whales/follow/activity', {
            credentials: 'same-origin',
            headers: getSessionAuthHeaders(),
          });
          if (res.ok) {
            const json = (await res.json()) as {
              activities?: FollowedWhaleLiveActivityItem[];
            };
            if (Array.isArray(json.activities)) {
              liveActivities = json.activities;
            }
          }
        } catch {
          // Fallback cleanly to inline followedWhales activities + Top 5 whales
        }
      }

      const activityMap = new Map<string, FollowedWhaleLiveActivityItem>();
      for (const fw of followedWhales) {
        for (const tx of fw.recentActivities ?? []) {
          const key = `${fw.walletAddress}:${tx.signature}`;
          activityMap.set(key, {
            ...tx,
            id: key,
            walletId: fw.id,
            walletAddress: fw.walletAddress,
            walletLabel: fw.label,
          });
        }
      }
      for (const act of liveActivities) {
        const key = `${act.walletAddress}:${act.signature}`;
        activityMap.set(key, act);
      }

      const sortedActivities = Array.from(activityMap.values()).sort(
        (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0)
      );

      if (sortedActivities.length === 0 && followedWhales.length === 0 && whales.length === 0) {
        setAutoCopyFeedback({
          type: 'err',
          text: 'No monitored whale activity available to export to CSV yet.',
        });
        return;
      }

      const header = [
        'Category',
        'Chain',
        'Whale_Label',
        'Wallet_Address',
        'Action_Or_Status',
        'Token_Symbol',
        'Token_Mint',
        'Estimated_Value_USD',
        'SOL_Delta',
        'Sell_Portion_Pct',
        'Buy_Capital_24h_USD',
        'Net_Accumulation_24h_USD',
        'Win_Rate_Pct',
        'Signature_Or_Order',
        'Timestamp_ISO',
        'Explorer_URL',
      ];

      const rows: string[][] = [];

      for (const act of sortedActivities) {
        const actChain = getPumpFunChainMeta(act.chainId, act.walletAddress);
        rows.push([
          'FOLLOWED_WHALE_ACTIVITY',
          actChain.label,
          act.walletLabel || 'Followed Whale',
          act.walletAddress,
          `${(act.tradeSide ?? 'transfer').toUpperCase()} - ${act.actionLabel}`,
          act.coinSymbol || actChain.nativeSymbol,
          act.coinMint || '',
          typeof act.estimatedUsd === 'number' ? act.estimatedUsd.toFixed(2) : '0.00',
          typeof act.solDelta === 'number' ? act.solDelta.toFixed(4) : '0.0000',
          typeof act.soldPortionPct === 'number' ? act.soldPortionPct.toFixed(1) : '',
          '',
          '',
          '',
          act.signature,
          act.timestamp,
          act.explorerUrl || buildChainExplorerTxUrl(act.signature, act.chainId),
        ]);
      }

      // Include followed whales that do not yet have individual tx rows
      const walletsWithTx = new Set(sortedActivities.map((a) => a.walletAddress));
      for (const fw of followedWhales) {
        if (walletsWithTx.has(fw.walletAddress)) continue;
        const fwChain = getPumpFunChainMeta(fw.chainId, fw.walletAddress);
        rows.push([
          'FOLLOWED_WHALE_MONITORED',
          fwChain.label,
          fw.label,
          fw.walletAddress,
          fw.active ? fw.lastActivitySummary || 'Actively Monitored' : 'Paused',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          fw.lastSeenSignature || '',
          fw.lastCheckedAt || fw.updatedAt,
          buildChainExplorerAccountUrl(fw.walletAddress, fw.chainId),
        ]);
      }

      // Include Top 5 active 24h whales currently monitored on this chart panel
      for (const w of whales) {
        const topAsset = w.accumulatingAssets[0];
        const wChain = getPumpFunChainMeta(w.chainId ?? topAsset?.chainId, w.walletAddress);
        rows.push([
          `TOP_5_WHALE_24H_#${w.rank}`,
          wChain.label,
          w.label || `Top Whale #${w.rank}`,
          w.walletAddress,
          `${w.buyTradesCount}x Buys / ${w.sellTradesCount}x Sells`,
          topAsset?.symbol ?? wChain.nativeSymbol,
          topAsset?.mint ?? '',
          w.portfolioValueUsd.toFixed(2),
          '',
          '',
          w.buyVolumeUsd.toFixed(2),
          w.netBuyUsd.toFixed(2),
          w.winRatePct.toFixed(1),
          `${w.totalTradesCount} trades`,
          w.lastActiveAt || updatedAt || new Date().toISOString(),
          buildChainExplorerAccountUrl(w.walletAddress, w.chainId ?? topAsset?.chainId),
        ]);
      }

      const dateStamp = new Date().toISOString().slice(0, 10);
      downloadCsvFile(`quenvora-whale-activity-${dateStamp}.csv`, header, rows);

      setAutoCopyFeedback({
        type: 'ok',
        text: `Downloaded ${rows.length} whale activity & radar rows to CSV.`,
      });
    } catch (err) {
      setAutoCopyFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Failed to export whale activity list to CSV.',
      });
    } finally {
      setExportingCsv(false);
    }
  };

  const activeChainMeta =
    PUMPFUN_CHAIN_LIST.find((c) => c.id === selectedChain) ?? PUMPFUN_CHAIN_LIST[0];

  return (
    <section className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-400 font-medium">
            <TrendingUp className="h-4 w-4 shrink-0" />
            <span>Whale Buy Capital Distribution · Last 24 Hours</span>
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${activeChainMeta.badgeClass}`}
            >
              {activeChainMeta.label}
            </span>
          </div>
          <h2 className="font-display text-base font-semibold text-slate-100">
            Top 5 Whales by Buy Capital (24h)
          </h2>
          <p className="text-xs text-slate-400">
            Comparison of total buy capital and net accumulation across the 5 most aggressive smart money addresses on multi-chain Pump.fun ({activeChainMeta.label})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleAutoCopyTopWhales()}
            disabled={loading || autoCopyingAll || whales.length === 0}
            title={`Create automatic copy-trading strategies for Top 5 Whales (${perWhaleAllocationSol} SOL / 5% allocation per whale, TP +18%, SL -8%)`}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 ${
              copiedTopCount === whales.length && whales.length > 0
                ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                : 'border-cyan-500/50 bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400'
            }`}
          >
            {copiedTopCount === whales.length && whales.length > 0 && !autoCopyingAll ? (
              <Check className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <Copy className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>
              {autoCopyingAll
                ? 'Creating...'
                : copiedTopCount === whales.length && whales.length > 0
                ? `Auto-Copy (${copiedTopCount}/${whales.length})`
                : 'Auto-Copy'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportWhaleActivityCsv()}
            disabled={exportingCsv || (whales.length === 0 && followedWhales.length === 0)}
            title="Download the currently monitored whale activity & radar list in CSV format"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className={`h-3.5 w-3.5 shrink-0 ${exportingCsv ? 'animate-pulse' : ''}`} />
            <span>{exportingCsv ? 'Exporting...' : 'Export CSV'}</span>
          </button>
          <button
            type="button"
            onClick={() => void fetchTopWhales(true, true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={onOpenWhaleRadar}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 transition-colors whitespace-nowrap shrink-0"
          >
            <span>Open Whale Radar</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {autoCopyFeedback && (
        <div
          role="status"
          className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs ${
            autoCopyFeedback.type === 'ok'
              ? 'border-cyan-500/35 bg-cyan-500/10 text-cyan-200'
              : 'border-red-500/30 bg-red-500/10 text-red-200'
          }`}
        >
          <span>{autoCopyFeedback.text}</span>
          <div className="flex flex-wrap items-center gap-2">
            {autoCopyFeedback.type === 'ok' && onOpenCopyTrade && (
              <button
                type="button"
                onClick={onOpenCopyTrade}
                className="rounded-md border border-cyan-500/40 bg-cyan-500/20 px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/30 transition-colors whitespace-nowrap"
              >
                View Copy-Trade Strategies
              </button>
            )}
            <button
              type="button"
              onClick={() => setAutoCopyFeedback(null)}
              className="text-slate-400 hover:text-slate-100 whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200"
        >
          {error}
        </div>
      )}

      {loading && chartData.length === 0 ? (
        <div className="h-64 rounded-lg border border-slate-800/70 bg-[#090D16] animate-pulse" />
      ) : chartData.length === 0 ? (
        <div className="rounded-lg border border-slate-800/70 bg-[#090D16] py-10 text-center text-xs text-slate-400">
          Not enough 24h whale transaction data to visualize yet. Click Refresh in a moment.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-center">
          {/* Left: Recharts Bar Distribution */}
          <div className="lg:col-span-7 min-w-0 overflow-hidden rounded-lg border border-slate-800/90 bg-[#090D16] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-300">
                24h Buy Capital vs Net Accumulation (USD)
              </span>
              <span translate="no" className="notranslate font-mono text-emerald-400 tabular-nums">
                Total Top 5: {formatCompactUsd(totalTop5BuyUsd)}
              </span>
            </div>

            <TopWhalesBarChartSection chartData={chartData} />
          </div>

          {/* Right: 5 Whale Breakdown with 1-Click Follow & Auto-Copy */}
          <div className="lg:col-span-5 min-w-0 overflow-hidden divide-y divide-slate-800/70 rounded-lg border border-slate-800/90 bg-[#090D16]">
            {whales.map((w, idx) => {
              const isFollowed = followedWhales.some(
                (fw) => fw.walletAddress === w.walletAddress
              );
              const isCopied = copiedAddresses.has(w.walletAddress);
              const sharePct =
                totalTop5BuyUsd > 0 ? ((w.buyVolumeUsd / totalTop5BuyUsd) * 100).toFixed(1) : '0.0';
              const wChain = getPumpFunChainMeta(
                w.chainId ?? w.accumulatingAssets[0]?.chainId,
                w.walletAddress
              );
              return (
                <div
                  key={w.walletAddress}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono">
                      <span
                        translate="no"
                        className="notranslate font-semibold"
                        style={{ color: BAR_COLORS[idx % BAR_COLORS.length] }}
                      >
                        #{idx + 1}
                      </span>
                      <Wallet className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                      <span translate="no" className="notranslate font-semibold text-slate-100 truncate">
                        {shortenAddress(w.walletAddress, 5)}
                      </span>
                      <span
                        translate="no"
                        className={`notranslate rounded border px-1 py-0.5 font-mono text-[9px] font-semibold ${wChain.badgeClass}`}
                      >
                        {wChain.shortLabel}
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="text-slate-400 tabular-nums">{sharePct}% share</span>
                    </div>
                    <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                      Bought{' '}
                      <span translate="no" className="notranslate">
                        {formatCompactUsd(w.buyVolumeUsd)}
                      </span>{' '}
                      · WR{' '}
                      <span translate="no" className="notranslate">
                        {w.winRatePct}%
                      </span>{' '}
                      · Focus:{' '}
                      <span translate="no" className="notranslate text-slate-200">
                        {w.accumulatingAssets[0]?.symbol ?? wChain.nativeSymbol}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
                    <button
                      type="button"
                      disabled={isCopied || copyingAddr === w.walletAddress || autoCopyingAll}
                      onClick={() => void handleAutoCopySingle(w)}
                      title={`Create 5% Auto-Copy strategy (${perWhaleAllocationSol} SOL)`}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors shrink-0 ${
                        isCopied
                          ? 'border border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                          : 'border border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20'
                      }`}
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3 w-3 shrink-0" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3 shrink-0" />
                          <span>{copyingAddr === w.walletAddress ? '...' : 'Auto-Copy'}</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isFollowed || followingAddr === w.walletAddress}
                      onClick={() => void handleFollow(w)}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors shrink-0 ${
                        isFollowed
                          ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'border border-slate-700 bg-slate-800 text-slate-200 hover:border-cyan-500/50 hover:text-cyan-300'
                      }`}
                    >
                      {isFollowed ? (
                        <>
                          <Check className="h-3 w-3 shrink-0" />
                          <span>Following</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="h-3 w-3 shrink-0" />
                          <span>{followingAddr === w.walletAddress ? '...' : 'Follow'}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {updatedAt && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            Source: DEX pool &amp; RPC aggregation · Default Auto-Copy: 5% ({perWhaleAllocationSol} SOL/whale · TP +18% / SL -8%)
          </span>
          <span className="font-mono tabular-nums">
            Updated: {new Date(updatedAt).toLocaleTimeString('en-US')}
          </span>
        </div>
      )}
    </section>
  );
});
