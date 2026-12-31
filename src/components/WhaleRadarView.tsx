import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  BarChart2,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Filter,
  GitBranch,
  Link2,
  Network,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Tag,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import type {
  CopyTradeStrategy,
  CopyTradeWhaleToken,
  DismissedEntryCoin,
  FollowedWhaleLiveActivityItem,
  FollowedWhaleProfile,
  OhlcvCandle,
  PumpFunChainId,
  SmartOrderRoutingConfig,
  TokenNetFlowTimeframeMetric,
  WalletSession,
  Whale2xAnalysisResult,
  Whale2xCandidate,
  WhaleAutoBehaviorTag,
  WhaleEntityCategory,
  WhaleFundingClusterGraphResponse,
  WhaleLivePositionsResponse,
  WhaleWalletClusterTraceResponse,
} from '../types/solana';
import {
  buildChainExplorerAccountUrl,
  buildChainExplorerTxUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainExplorerLabel,
  getPumpFunChainMeta,
  isValidEvmAddress,
  PUMPFUN_CHAIN_LIST,
  shortenAddress,
} from '../utils/solanaWallet';
import { ADAPTIVE_UPDATE_EVENT } from '../utils/adaptiveLearning';
import { evaluateCandidateWithSystemBrain } from '../utils/systemBrain';
import { TokenChartPanel } from './TokenChartPanel';
import { WHALE_BEHAVIOR_TAG_PRESETS, WhaleWatcherList } from './WhaleWatcherList';
import { WhaleLeaderboard } from './WhaleLeaderboard';
import { WhalePnlLeaderboard } from './WhalePnlLeaderboard';
import { WhaleEarlyEntryPanel } from './WhaleEarlyEntryPanel';
import { DismissedCoinsManager } from './DismissedCoinsManager';
import { WhaleClusterNodeGraph } from './WhaleClusterNodeGraph';

interface WhaleRadarViewProps {
  selectedChain?: PumpFunChainId;
  onSelectChain?: (chain: PumpFunChainId) => void;
  followedWhales: FollowedWhaleProfile[];
  copyStrategies?: CopyTradeStrategy[];
  onSaveCopyStrategy?: (payload: {
    walletAddress: string;
    whaleLabel: string;
    trackRecordScore: number;
    winRatePct: number;
    allocationSol: number;
    takeProfitPct: number;
    stopLossPct: number;
    maxSlippageBps: number;
    autoTelegramNotify: boolean;
    active?: boolean;
    smartOrderRouting?: SmartOrderRoutingConfig;
    focusTokens: CopyTradeWhaleToken[];
  }) => Promise<void>;
  onPatchCopyStrategy?: (
    id: string,
    patch: Partial<{
      active: boolean;
      autoTelegramNotify: boolean;
      allocationSol: number;
      takeProfitPct: number;
      stopLossPct: number;
      smartOrderRouting: SmartOrderRoutingConfig;
    }>
  ) => Promise<void>;
  onFollowWhale: (payload: {
    walletAddress: string;
    label?: string;
    chainId?: string;
    tags?: string[];
    notes?: string;
    autoTelegramNotify?: boolean;
  }) => Promise<void>;
  onPatchFollowedWhale: (
    id: string,
    patch: Partial<{
      active: boolean;
      autoTelegramNotify: boolean;
      label: string;
      tags: string[];
      notes: string;
    }>
  ) => Promise<void>;
  onDeleteFollowedWhale: (id: string) => Promise<void>;
  onSaveFollowedWhales?: () => Promise<{ savedCount: number; savedAt: string }>;
  onImportFollowedWhales?: (
    whales: Array<string | Partial<FollowedWhaleProfile>>
  ) => Promise<{ importedCount: number; totalCount: number }>;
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
  onAddWatchlist: (mint: string) => void;
  onInspectMint?: (mint: string) => void;
  onNewWhaleActivities?: (items: FollowedWhaleLiveActivityItem[]) => void;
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
  ownerWalletAddress?: string | null;
  ownerProvider?: string | null;
  ownerWalletChain?: string | null;
}

type WhaleFilterTab = 'all' | 'routine' | 'discount' | 'high_2x';

export const WhaleRadarView: React.FC<WhaleRadarViewProps> = ({
  selectedChain,
  onSelectChain,
  followedWhales,
  copyStrategies = [],
  onSaveCopyStrategy,
  onPatchCopyStrategy,
  onFollowWhale,
  onPatchFollowedWhale,
  onDeleteFollowedWhale,
  onSaveFollowedWhales,
  onImportFollowedWhales,
  onOpenFullChart,
  onAddWatchlist,
  onInspectMint,
  onNewWhaleActivities,
  dismissedCoins = [],
  onDismissCoin,
  onRestoreCoin,
  onClearDismissedCoins,
  refreshRateSec = 5,
  isAutoRefreshPaused = false,
  ownerWalletAddress,
  ownerProvider,
  ownerWalletChain,
}) => {
  const [localChain, setLocalChain] = useState<PumpFunChainId>('all');
  const activeChain = selectedChain ?? localChain;
  const handleSelectChain = (nextChain: PumpFunChainId) => {
    if (onSelectChain) onSelectChain(nextChain);
    else setLocalChain(nextChain);
  };

  const [candidates, setCandidates] = useState<Whale2xCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const [filterTab, setFilterTab] = useState<WhaleFilterTab>('all');
  const [showDismissedManager, setShowDismissedManager] = useState(false);
  const [smartMoneyOnly, setSmartMoneyOnly] = useState<boolean>(false);
  const [maxMcap, setMaxMcap] = useState<number>(60_000_000);
  const [selectedMint, setSelectedMint] = useState<string | null>(null);
  const [recentCandles, setRecentCandles] = useState<OhlcvCandle[]>([]);

  const [aiResult, setAiResult] = useState<Whale2xAnalysisResult | null>(null);
  const [analyzingAi, setAnalyzingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Inspect any discovered whale wallet's full on-chain portfolio + live PnL% per coin
  const [inspectedWhale, setInspectedWhale] = useState<WalletSession | null>(null);
  const [inspectedPositions, setInspectedPositions] = useState<WhaleLivePositionsResponse | null>(null);
  const [inspectingAddress, setInspectingAddress] = useState<string | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [copiedWallet, setCopiedWallet] = useState<string | null>(null);

  // Noise filtering & Auto On-Chain Behavioral Tag filtering in Whale Radar
  const [hideNoiseEvents, setHideNoiseEvents] = useState<boolean>(true);
  const [entityFilter, setEntityFilter] = useState<
    'all' | 'smart_money' | 'dex_trader' | 'bridge_user' | 'fund_mm' | 'exchange_dev'
  >('all');

  // Pool-Wide Shared Funding Cluster Graph (Node Graph)
  const [poolFundingGraph, setPoolFundingGraph] = useState<WhaleFundingClusterGraphResponse | null>(null);
  const [loadingFundingGraph, setLoadingFundingGraph] = useState<boolean>(false);
  const [fundingGraphError, setFundingGraphError] = useState<string | null>(null);
  const [showFundingGraphPanel, setShowFundingGraphPanel] = useState<boolean>(true);

  // Deep Same-Owner Wallet & Cluster Forensic Tracer
  const [manualTraceInput, setManualTraceInput] = useState<string>('');
  const [clusterTrace, setClusterTrace] = useState<WhaleWalletClusterTraceResponse | null>(null);
  const [clusterHistory, setClusterHistory] = useState<string[]>([]);
  const [tracingAddress, setTracingAddress] = useState<string | null>(null);
  const [clusterTraceError, setClusterTraceError] = useState<string | null>(null);
  const [clusterTxFilter, setClusterTxFilter] = useState<'all' | 'real' | 'noise'>('all');

  // Inline note & behavioral tag editor for detected whale wallets
  const [editingNoteWallet, setEditingNoteWallet] = useState<string | null>(null);
  const [draftNoteTags, setDraftNoteTags] = useState<string[]>([]);
  const [draftCustomTag, setDraftCustomTag] = useState('');
  const [draftNoteText, setDraftNoteText] = useState('');
  const [savingNoteWallet, setSavingNoteWallet] = useState(false);

  const inFlightRef = useRef(false);

  const hasDataRef = useRef(false);
  useEffect(() => {
    hasDataRef.current = candidates.length > 0;
  }, [candidates.length]);

  const fetchWhaleRadar = async (showSpinner = false, forceRefresh = false) => {
    if (inFlightRef.current && !showSpinner && !forceRefresh) return;
    inFlightRef.current = true;
    const shouldShowSpinner = showSpinner && !hasDataRef.current;
    if (shouldShowSpinner) setLoading(true);
    try {
      const res = await fetch(
        `/api/solana/whales?maxMcap=${maxMcap}&minLiquidity=15000&chain=${encodeURIComponent(
          activeChain
        )}${forceRefresh ? '&refresh=1' : ''}`
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to scan multi-chain whale activity.');
      }
      const data = (await res.json()) as {
        candidates: Whale2xCandidate[];
        updatedAt: string;
      };
      const nextList = data.candidates ?? [];
      if (nextList.length > 0 || !hasDataRef.current || forceRefresh) {
        setCandidates(nextList);
        setSelectedMint((prev) => {
          if (prev && nextList.some((c) => c.mint === prev)) return prev;
          return nextList[0]?.mint ?? null;
        });
      }
      setUpdatedAt(data.updatedAt);
      setError(null);
    } catch (err) {
      if (shouldShowSpinner) {
        setError(err instanceof Error ? err.message : 'Failed to load whale radar.');
      }
    } finally {
      inFlightRef.current = false;
      if (shouldShowSpinner) setLoading(false);
    }
  };

  useEffect(() => {
    void fetchWhaleRadar(!hasDataRef.current, false);
    if (isAutoRefreshPaused) return;
    const intervalMs = Math.max(8, refreshRateSec * 2) * 1000;
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchWhaleRadar(false, false);
    }, intervalMs);
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void fetchWhaleRadar(false, false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maxMcap, activeChain, refreshRateSec, isAutoRefreshPaused]);

  const isWhaleSmartMoney = (w: Whale2xCandidate['topWhales'][number]) =>
    (w.winRatePct ?? 0) > 70 && (w.pnl30dUsd ?? 0) > 0;

  const [brainTick, setBrainTick] = useState(0);
  useEffect(() => {
    const onBrainUpdate = () => setBrainTick((n) => n + 1);
    window.addEventListener(ADAPTIVE_UPDATE_EVENT, onBrainUpdate);
    return () => window.removeEventListener(ADAPTIVE_UPDATE_EVENT, onBrainUpdate);
  }, []);

  const dismissedMintSet = useMemo(
    () => new Set(dismissedCoins.map((c) => c.mint)),
    [dismissedCoins]
  );

  const filteredCandidates = useMemo(() => {
    void brainTick;
    const scored: Array<{ c: Whale2xCandidate; delta: number }> = [];
    for (const c of candidates) {
      if (dismissedMintSet.has(c.mint)) continue;
      if (smartMoneyOnly && !c.topWhales.some(isWhaleSmartMoney)) continue;
      if (filterTab === 'routine' && c.routineWhaleCount < 1) continue;
      if (filterTab === 'discount' && c.priceChange24h > 15) continue;
      if (filterTab === 'high_2x' && c.upside2xScore < 70) continue;
      const ev = evaluateCandidateWithSystemBrain({
        mint: c.mint,
        pairAddress: c.pairAddress,
        symbol: c.symbol,
        chainId: c.chainId,
        liquidityUsd: c.liquidityUsd,
        marketCap: c.marketCap,
        priceChange5m: c.priceChange5m,
        buyRatio5m: c.buyRatio1h,
        safetyScore: typeof c.safetyScore === 'number' ? c.safetyScore : undefined,
      });
      if (ev.blocked) continue;
      scored.push({ c, delta: ev.scoreDelta });
    }
    return scored
      .sort((a, b) => b.c.upside2xScore + b.delta - (a.c.upside2xScore + a.delta))
      .map((s) => s.c);
  }, [candidates, dismissedMintSet, filterTab, smartMoneyOnly, brainTick]);

  const activeCandidate = useMemo(() => {
    return filteredCandidates.find((c) => c.mint === selectedMint) ?? filteredCandidates[0] ?? null;
  }, [filteredCandidates, selectedMint]);

  const followedAddressSet = useMemo(
    () => new Set(followedWhales.map((fw) => fw.walletAddress)),
    [followedWhales]
  );

  const visibleTopWhales = useMemo(() => {
    if (!activeCandidate) return [];
    return activeCandidate.topWhales.filter((w) => {
      const tags = w.autoBehaviorTags ?? [];
      if (smartMoneyOnly && !isWhaleSmartMoney(w)) return false;
      if (hideNoiseEvents && (w.isNoiseEntity || w.isBridgeUserNoise) && entityFilter !== 'bridge_user') {
        return false;
      }
      if (
        entityFilter === 'smart_money' &&
        w.entityCategory !== 'smart_money' &&
        !w.isSmartMoney70Plus &&
        !tags.includes('Smart Money')
      ) {
        return false;
      }
      if (
        entityFilter === 'dex_trader' &&
        !tags.includes('DEX Trader') &&
        w.entityCategory !== 'dex_contract'
      ) {
        return false;
      }
      if (
        entityFilter === 'bridge_user' &&
        !tags.includes('Bridge User') &&
        w.entityCategory !== 'bridge' &&
        !w.isBridgeUserNoise
      ) {
        return false;
      }
      if (
        entityFilter === 'fund_mm' &&
        w.entityCategory !== 'fund' &&
        w.entityCategory !== 'market_maker' &&
        !tags.includes('Market Maker')
      ) {
        return false;
      }
      if (
        entityFilter === 'exchange_dev' &&
        w.entityCategory !== 'exchange' &&
        w.entityCategory !== 'dev_wallet' &&
        !tags.includes('CEX Connected') &&
        !tags.includes('Dev / Deployer')
      ) {
        return false;
      }
      return true;
    });
  }, [activeCandidate, smartMoneyOnly, hideNoiseEvents, entityFilter]);

  const fetchPoolFundingClusterGraph = async (candidate: Whale2xCandidate) => {
    const wallets = candidate.topWhales.slice(0, 8);
    if (wallets.length === 0) {
      setPoolFundingGraph(null);
      return;
    }
    setLoadingFundingGraph(true);
    setFundingGraphError(null);
    try {
      const res = await fetch('/api/solana/whales/funding-cluster-graph', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          addresses: wallets.map((w) => w.walletAddress),
          chainId: candidate.chainId || 'solana',
          tokenSymbol: candidate.symbol,
          walletMeta: wallets.map((w) => ({
            address: w.walletAddress,
            netBuyUsd: w.netBuyUsd,
            entityCategory: w.entityCategory,
            entityLabel: w.entityLabel,
            autoBehaviorTags: w.autoBehaviorTags,
          })),
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to map cross-wallet funding graph.');
      }
      const data = (await res.json()) as WhaleFundingClusterGraphResponse;
      setPoolFundingGraph(data);
    } catch (err) {
      setFundingGraphError(
        err instanceof Error ? err.message : 'Failed to load funding cluster graph.'
      );
    } finally {
      setLoadingFundingGraph(false);
    }
  };

  useEffect(() => {
    setAiResult(null);
    setAiError(null);
    setInspectedWhale(null);
    setInspectedPositions(null);
    setInspectError(null);
    setClusterTrace(null);
    setClusterTraceError(null);
    setClusterHistory([]);
    setPoolFundingGraph(null);
    setFundingGraphError(null);
    if (activeCandidate && activeCandidate.topWhales.length > 0 && showFundingGraphPanel) {
      void fetchPoolFundingClusterGraph(activeCandidate);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCandidate?.mint]);

  const summary = useMemo(() => {
    const routineTotal = candidates.reduce((s, c) => s + c.routineWhaleCount, 0);
    const totalNetFlow = candidates.reduce((s, c) => s + c.totalWhaleNetBuyUsd, 0);
    const high2xCount = candidates.filter((c) => c.upside2xScore >= 70).length;
    return {
      preBaggerCount: candidates.length,
      routineTotal,
      totalNetFlow,
      high2xCount,
    };
  }, [candidates]);

  const handleAnalyzeWhale2x = async () => {
    if (!activeCandidate) return;
    setAnalyzingAi(true);
    setAiError(null);
    try {
      const res = await fetch('/api/whales/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidate: activeCandidate,
          recentCandles: recentCandles.slice(-24),
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to run AI Whale 2x analysis.');
      }
      const data = (await res.json()) as Partial<Whale2xAnalysisResult>;
      setAiResult({
        mint: data.mint || activeCandidate.mint,
        symbol: data.symbol || activeCandidate.symbol,
        verdict:
          data.verdict === 'Strong 2x Accumulation' || data.verdict === 'Distribution Warning'
            ? data.verdict
            : 'Watch Confirmation',
        thesis2x: data.thesis2x || 'Waiting for liquidity confirmation and continued accumulation.',
        whaleBehaviorRead: data.whaleBehaviorRead || 'Monitoring pool whale wallet transaction patterns.',
        chartStructureRead: data.chartStructureRead || 'Price structure monitored from OHLCV candles.',
        invalidationLevel: data.invalidationLevel || 'Stop-loss level below nearest support.',
        riskFactors: Array.isArray(data.riskFactors)
          ? data.riskFactors.map((r) => String(r)).filter(Boolean)
          : ['Monitor liquidity shifts and large-wallet sell activity.'],
        analyzedAt: data.analyzedAt || new Date().toISOString(),
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to analyze whale activity.');
    } finally {
      setAnalyzingAi(false);
    }
  };

  const handleInspectWhalePortfolio = async (walletAddress: string, hintChainId?: string) => {
    setInspectingAddress(walletAddress);
    setInspectError(null);
    const chainParam = encodeURIComponent(
      hintChainId ||
        activeCandidate?.chainId ||
        (isValidEvmAddress(walletAddress)
          ? activeChain !== 'all' && activeChain !== 'solana'
            ? activeChain
            : 'elysium'
          : 'solana')
    );
    try {
      const [walletSettled, positionsSettled] = await Promise.allSettled([
        fetch(`/api/solana/wallet/${encodeURIComponent(walletAddress)}?chain=${chainParam}`),
        fetch(
          `/api/solana/whale/${encodeURIComponent(walletAddress)}/live-positions?chain=${chainParam}`
        ),
      ]);

      if (walletSettled.status !== 'fulfilled' || !walletSettled.value.ok) {
        const err =
          walletSettled.status === 'fulfilled'
            ? ((await walletSettled.value.json().catch(() => ({}))) as { error?: string })
            : {};
        throw new Error(err.error || 'Failed to read whale portfolio.');
      }

      const data = (await walletSettled.value.json()) as Omit<
        WalletSession,
        'provider' | 'verified'
      >;
      setInspectedWhale({
        ...data,
        provider: 'manual',
        verified: false,
      });

      if (positionsSettled.status === 'fulfilled' && positionsSettled.value.ok) {
        const posJson = (await positionsSettled.value.json()) as WhaleLivePositionsResponse;
        setInspectedPositions(posJson);
      } else {
        setInspectedPositions(null);
      }
    } catch (err) {
      setInspectError(
        err instanceof Error ? err.message : 'Failed to inspect on-chain whale portfolio.'
      );
    } finally {
      setInspectingAddress(null);
    }
  };

  const handleTraceWhaleCluster = async (
    walletAddress: string,
    options?: { chainId?: string; mint?: string; appendBreadcrumb?: boolean }
  ) => {
    const cleanAddr = walletAddress.trim();
    if (!cleanAddr) return;
    setTracingAddress(cleanAddr);
    setClusterTraceError(null);

    const inferredChain =
      options?.chainId ||
      activeCandidate?.chainId ||
      (isValidEvmAddress(cleanAddr)
        ? activeChain !== 'all' && activeChain !== 'solana'
          ? activeChain
          : 'ethereum'
        : 'solana');

    try {
      const qs = new URLSearchParams({ chain: inferredChain });
      if (options?.mint || activeCandidate?.mint) {
        qs.set('mint', options?.mint || activeCandidate?.mint || '');
      }
      const res = await fetch(
        `/api/solana/whale/${encodeURIComponent(cleanAddr)}/cluster-trace?${qs.toString()}`
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to trace wallet cluster & owner.');
      }
      const traceData = (await res.json()) as WhaleWalletClusterTraceResponse;
      setClusterTrace(traceData);
      setClusterTxFilter('all');
      if (options?.appendBreadcrumb) {
        setClusterHistory((prev) =>
          prev[prev.length - 1] === cleanAddr ? prev : [...prev.slice(-5), cleanAddr]
        );
      } else {
        setClusterHistory([cleanAddr]);
      }
    } catch (err) {
      setClusterTraceError(
        err instanceof Error ? err.message : 'Failed to trace on-chain wallet network.'
      );
    } finally {
      setTracingAddress(null);
    }
  };

  const getEntityBadgeStyle = (cat?: WhaleEntityCategory) => {
    switch (cat) {
      case 'smart_money':
        return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
      case 'fund':
        return 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200';
      case 'market_maker':
        return 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200';
      case 'exchange':
        return 'border-amber-500/40 bg-amber-500/15 text-amber-200';
      case 'dev_wallet':
        return 'border-red-500/45 bg-red-500/15 text-red-300';
      case 'bridge':
      case 'dex_contract':
      case 'internal_transfer':
        return 'border-slate-700 bg-slate-800/80 text-slate-400';
      default:
        return 'border-slate-700 bg-slate-800/60 text-slate-200';
    }
  };

  const getAutoBehaviorBadgeStyle = (tag: WhaleAutoBehaviorTag) => {
    switch (tag) {
      case 'Smart Money':
        return 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300';
      case 'DEX Trader':
        return 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200';
      case 'Bridge User':
        return 'border-amber-500/45 bg-amber-500/15 text-amber-200';
      case 'CEX Connected':
        return 'border-yellow-500/40 bg-yellow-500/15 text-yellow-200';
      case 'Market Maker':
        return 'border-indigo-500/45 bg-indigo-500/15 text-indigo-200';
      case 'Dev / Deployer':
        return 'border-red-500/45 bg-red-500/15 text-red-300';
      case 'Internal Cluster':
        return 'border-violet-500/45 bg-violet-500/15 text-violet-200';
      default:
        return 'border-slate-700 bg-slate-800 text-slate-300';
    }
  };

  const renderNetFlowStatusTone = (status: TokenNetFlowTimeframeMetric['status']) => {
    if (status === 'Strong Accumulation') return 'text-emerald-400';
    if (status === 'Accumulation') return 'text-emerald-300';
    if (status === 'Strong Distribution') return 'text-red-400';
    if (status === 'Distribution') return 'text-red-300';
    return 'text-slate-300';
  };

  const handleCopyWallet = async (walletAddress: string) => {
    try {
      await navigator.clipboard.writeText(walletAddress);
      setCopiedWallet(walletAddress);
      window.setTimeout(() => setCopiedWallet(null), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleOpenNoteEditor = (walletAddress: string) => {
    if (editingNoteWallet === walletAddress) {
      setEditingNoteWallet(null);
      return;
    }
    const existing = followedWhales.find((fw) => fw.walletAddress === walletAddress);
    setEditingNoteWallet(walletAddress);
    setDraftNoteTags(existing?.tags ?? []);
    setDraftCustomTag('');
    setDraftNoteText(existing?.notes ?? '');
  };

  const handleToggleDraftTag = (tag: string) => {
    const clean = tag.trim().slice(0, 32);
    if (!clean) return;
    setDraftNoteTags((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === clean.toLowerCase());
      if (exists) return prev.filter((t) => t.toLowerCase() !== clean.toLowerCase());
      return prev.length >= 8 ? prev : [...prev, clean];
    });
  };

  const handleSaveWhaleNoteAndTags = async (
    walletAddress: string,
    defaultSymbol: string,
    coinChainId?: string
  ) => {
    setSavingNoteWallet(true);
    try {
      const existing = followedWhales.find((fw) => fw.walletAddress === walletAddress);
      if (existing) {
        await onPatchFollowedWhale(existing.id, {
          tags: draftNoteTags,
          notes: draftNoteText.trim(),
        });
      } else {
        await onFollowWhale({
          walletAddress,
          label: `Whale ${defaultSymbol}`,
          chainId: coinChainId,
          tags: draftNoteTags,
          notes: draftNoteText.trim() || undefined,
          autoTelegramNotify: true,
        });
      }
      setEditingNoteWallet(null);
    } finally {
      setSavingNoteWallet(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 4-Column Whale Radar KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Pre-Bagger Coins Tracked</p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-semibold text-slate-50 tabular-nums">
            {summary.preBaggerCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            24h gain &lt; 65% · Ready for expansion
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Recurring Accumulator Wallets</p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-semibold text-emerald-400 tabular-nums">
            {summary.routineTotal}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Wallets with &ge;2 buys &amp; positive net flow
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">Detected Whale Net Flow</p>
          <p
            className={`mt-1.5 font-mono text-xl sm:text-2xl font-semibold tabular-nums ${
              summary.totalNetFlow >= 0 ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {summary.totalNetFlow >= 0 ? '+' : ''}
            {formatCompactUsd(Math.abs(summary.totalNetFlow))}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Large buy vs sell volume delta
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-4">
          <p className="text-xs text-slate-400">High 2x Score Candidates (&ge;70)</p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-semibold text-amber-400 tabular-nums">
            {summary.high2xCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            2.0x expansion target (+100%)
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

      {/* Multi-Chain Pump.fun Network Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0F1623] px-5 py-3.5">
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-slate-200">
            Advanced Multi-Chain Pump.fun Whale Detection
          </p>
          <p className="text-[11px] text-slate-400">
            Track whale accumulation, 30D leaderboards, and safe early entries across all Pump.fun networks
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {PUMPFUN_CHAIN_LIST.map((chain) => {
            const isActive = activeChain === chain.id;
            return (
              <button
                key={chain.id}
                type="button"
                onClick={() => handleSelectChain(chain.id)}
                className={`inline-flex min-h-[36px] sm:min-h-0 items-center rounded-lg border px-2.5 py-1.5 font-mono text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? chain.badgeClass
                    : 'border-slate-700 bg-[#090D16] text-slate-400 hover:border-slate-600 hover:text-slate-200'
                }`}
              >
                {chain.id === 'all' ? 'All Chains' : `${chain.label} (${chain.shortLabel})`}
              </button>
            );
          })}
        </div>
      </div>

      {/* Smart Money Focus Filter Bar (Win-Rate > 70% & Positive 30d PNL) */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#0F1623] px-4 py-3.5 sm:px-5 sm:py-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-sm font-semibold leading-snug text-slate-100 text-balance">
            Smart Money Focus Filter (Win-Rate &gt; 70% &amp; Positive 30D PNL)
          </h2>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
            Filter the entire Whale Radar &amp; WhaleLeaderboard to show only whale wallets with proven 30-day profitability.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSmartMoneyOnly((prev) => !prev)}
          aria-pressed={smartMoneyOnly}
          className={`inline-flex min-h-[40px] lg:min-h-0 w-full lg:w-auto items-center justify-center gap-2 rounded-lg border px-4 py-2 text-center text-xs font-semibold transition-colors whitespace-normal lg:whitespace-nowrap lg:shrink-0 ${
            smartMoneyOnly
              ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
              : 'border-slate-700 bg-[#090D16] text-slate-200 hover:border-emerald-500/40 hover:text-emerald-300'
          }`}
        >
          {smartMoneyOnly && <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />}
          <span>
            {smartMoneyOnly
              ? 'Filter Active: Smart Money (>70% WR & +30D PNL)'
              : 'Enable Smart Money Filter (>70% WR & +PNL)'}
          </span>
        </button>
      </div>

      {/* Editable Early-Entry Safe Whale Coin Filter & Scanner */}
      <WhaleEarlyEntryPanel
        selectedChain={activeChain}
        followedWhales={followedWhales}
        onFollowWhale={onFollowWhale}
        onAddWatchlist={onAddWatchlist}
        onOpenFullChart={onOpenFullChart}
        dismissedCoins={dismissedCoins}
        onDismissCoin={onDismissCoin}
        onRestoreCoin={onRestoreCoin}
        onClearDismissedCoins={onClearDismissedCoins}
        refreshRateSec={refreshRateSec}
        isAutoRefreshPaused={isAutoRefreshPaused}
      />

      {/* WhaleLeaderboard: Ranked by Trading Volume & Win-Rate + Top Accumulated Assets Insight */}
      <WhaleLeaderboard
        selectedChain={activeChain}
        followedWhales={followedWhales}
        smartMoneyOnly={smartMoneyOnly}
        onToggleSmartMoneyOnly={setSmartMoneyOnly}
        onFollowWhale={onFollowWhale}
        onAddWatchlist={onAddWatchlist}
        refreshRateSec={refreshRateSec}
        isAutoRefreshPaused={isAutoRefreshPaused}
        onInspectAssetChart={(asset) =>
          onOpenFullChart({
            mint: asset.mint,
            pairAddress: asset.pairAddress,
            symbol: asset.symbol,
            name: asset.name,
            priceUsd: asset.priceUsd,
            url: asset.dexUrl,
            chainId: asset.chainId,
            target2xPriceUsd: asset.priceUsd * 2,
          })
        }
      />

      {onSaveCopyStrategy && onPatchCopyStrategy && (
        <WhalePnlLeaderboard
          selectedChain={activeChain}
          strategies={copyStrategies}
          onSaveStrategy={onSaveCopyStrategy}
          onPatchStrategy={onPatchCopyStrategy}
          onAddWatchlist={onAddWatchlist}
          refreshRateSec={refreshRateSec}
          isAutoRefreshPaused={isAutoRefreshPaused}
          onOpenChart={(tok) =>
            onOpenFullChart({
              mint: tok.mint,
              pairAddress: tok.pairAddress,
              symbol: tok.symbol,
              name: tok.name || tok.symbol,
              priceUsd: tok.priceUsd,
              url:
                tok.url ||
                `https://dexscreener.com/${encodeURIComponent(tok.chainId || 'solana')}/${tok.pairAddress}`,
              chainId: tok.chainId,
              target2xPriceUsd: tok.target2xPrice ?? tok.priceUsd * 2,
            })
          }
        />
      )}

      {/* Main Split: Left Pre-Bagger Coin List (5 cols) + Right Chart, Whale Wallets & AI Analysis (7 cols) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left: Coins Not Yet Bagger with Whale Activity */}
        <div className="lg:col-span-5 min-w-0 overflow-hidden rounded-xl border border-slate-800 bg-[#0F1623]">
          <div className="border-b border-slate-800 p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Whale Radar · Pre-Bagger Coins (2x)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Filters coins that have not 2x&apos;d yet with recurring large-wallet buy footprints
                </p>
              </div>
              <button
                type="button"
                onClick={() => fetchWhaleRadar(true, true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Scan</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap max-w-full items-center gap-1 rounded-lg border border-slate-800/80 bg-[#090D16] p-1">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'routine', label: 'Recurring Whales' },
                    { id: 'discount', label: 'Early Phase' },
                    { id: 'high_2x', label: 'Score >= 70' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterTab(tab.id)}
                    className={`rounded-md px-2.5 py-1 text-center text-xs font-medium transition-colors leading-tight ${
                      filterTab === tab.id
                        ? 'bg-slate-800 text-slate-50'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {onDismissCoin && onRestoreCoin && onClearDismissedCoins && (
                  <button
                    type="button"
                    aria-expanded={showDismissedManager}
                    onClick={() => setShowDismissedManager((prev) => !prev)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      showDismissedManager || dismissedCoins.length > 0
                        ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                        : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-amber-500/40'
                    }`}
                  >
                    <EyeOff className="h-3 w-3 shrink-0" />
                    <span>Hidden ({dismissedCoins.length})</span>
                  </button>
                )}
                <select
                  aria-label="Market Cap Limit"
                  value={maxMcap}
                  onChange={(e) => setMaxMcap(Number(e.target.value))}
                  className="max-w-full min-w-0 rounded-lg border border-slate-700 bg-[#090D16] px-2.5 py-1 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
                >
                  <option value={15_000_000}>MCap &lt; $15M</option>
                  <option value={40_000_000}>MCap &lt; $40M</option>
                  <option value={60_000_000}>MCap &lt; $60M</option>
                </select>
              </div>
            </div>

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
          </div>

          <div className="divide-y divide-slate-800/70">
            {loading && candidates.length === 0 ? (
              Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="p-4">
                  <div className="h-12 w-full rounded bg-slate-800/40" />
                </div>
              ))
            ) : filteredCandidates.length === 0 ? (
              <div className="px-4 py-12 text-center text-xs text-slate-400 space-y-2.5">
                <p>
                  {smartMoneyOnly
                    ? 'No pre-bagger coins currently have whales with Win-Rate > 70% and positive 30D PNL.'
                    : 'No coins match the current whale radar filter. Try selecting "All" or increasing the Market Cap limit.'}
                </p>
                {smartMoneyOnly && (
                  <button
                    type="button"
                    onClick={() => setSmartMoneyOnly(false)}
                    className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white"
                  >
                    Reset Smart Money Filter
                  </button>
                )}
              </div>
            ) : (
              filteredCandidates.map((item, idx) => {
                const isSelected = activeCandidate?.mint === item.mint;
                const itemChainMeta = getPumpFunChainMeta(item.chainId, item.mint);
                return (
                  <div
                    key={`${item.chainId || 'sol'}-${item.mint.toLowerCase()}-${item.pairAddress || idx}`}
                    onClick={() => setSelectedMint(item.mint)}
                    className={`cursor-pointer p-4 transition-colors space-y-2 ${
                      isSelected ? 'bg-slate-800/70' : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        {item.logoUri ? (
                          <img
                            src={item.logoUri}
                            alt={item.symbol}
                            referrerPolicy="no-referrer"
                            className="mt-0.5 h-8 w-8 shrink-0 rounded-full bg-slate-800 object-cover"
                          />
                        ) : (
                          <div translate="no" className="notranslate mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-800 font-mono text-[10px] font-semibold text-slate-300">
                            {item.symbol.slice(0, 2)}
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span translate="no" className="notranslate font-semibold text-sm text-slate-100 whitespace-nowrap shrink-0">
                              {item.symbol}
                            </span>
                            <span
                              translate="no"
                              className={`notranslate rounded border px-1 py-0.5 font-mono text-[9px] font-semibold whitespace-nowrap shrink-0 ${itemChainMeta.badgeClass}`}
                            >
                              {itemChainMeta.shortLabel}
                            </span>
                            {item.name && item.name.trim().toLowerCase() !== item.symbol.trim().toLowerCase() && (
                              <span translate="no" className="notranslate text-xs text-slate-400 truncate min-w-0">
                                {item.name}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-emerald-400 font-medium truncate">
                            {item.belumBaggerLabel}
                          </p>
                          <p translate="no" className="notranslate font-mono text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                            Cap {formatCompactUsd(item.marketCap)} · Liq {formatCompactUsd(item.liquidityUsd)}
                          </p>
                        </div>
                      </div>

                      <div translate="no" className="notranslate text-right font-mono tabular-nums shrink-0 space-y-0.5">
                        <p className="text-xs font-semibold text-slate-100 whitespace-nowrap">
                          2x Score: {item.upside2xScore}/100
                        </p>
                        <p className="text-[11px] text-emerald-400 whitespace-nowrap">
                          2x Target: {formatPrice(item.target2xPriceUsd)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-300">
                      <span>
                        Price {formatPrice(item.priceUsd)} (
                        <span className={item.priceChange24h >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                          {formatSignedPct(item.priceChange24h)} 24h
                        </span>
                        )
                      </span>
                      <span>
                        Recurring Whales:{' '}
                        <strong className={item.routineWhaleCount > 0 ? 'text-amber-400' : 'text-slate-400'}>
                          {item.routineWhaleCount} wallets
                        </strong>{' '}
                        · Net{' '}
                        <strong className={item.totalWhaleNetBuyUsd >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                          {item.totalWhaleNetBuyUsd >= 0 ? '+' : '-'}
                          {formatCompactUsd(Math.abs(item.totalWhaleNetBuyUsd))}
                        </strong>
                      </span>
                    </div>

                    {item.netFlowTimeframes && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/60 pt-1.5 text-[10px] font-mono tabular-nums text-slate-400">
                        <span>
                          Net Flow:{' '}
                          <span className={renderNetFlowStatusTone(item.netFlowTimeframes.h1.status)}>
                            1H {item.netFlowTimeframes.h1.netFlowScore}/100
                          </span>{' '}
                          ·{' '}
                          <span className={renderNetFlowStatusTone(item.netFlowTimeframes.h24.status)}>
                            24H {item.netFlowTimeframes.h24.netFlowScore}/100
                          </span>{' '}
                          ·{' '}
                          <span className={renderNetFlowStatusTone(item.netFlowTimeframes.d7.status)}>
                            7D {item.netFlowTimeframes.d7.netFlowScore}/100
                          </span>
                        </span>
                        {item.noiseStats && item.noiseStats.noiseEvents > 0 && (
                          <span className="text-slate-500">
                            {item.noiseStats.noiseEvents} noise filtered
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {updatedAt && (
            <div className="border-t border-slate-800/80 px-4 py-2.5 text-[11px] text-slate-500 flex items-center justify-between">
              <span>Transaction sources: GeckoTerminal &amp; DexScreener Multi-Chain</span>
              <span className="font-mono tabular-nums">
                {new Date(updatedAt).toLocaleTimeString('en-US')}
              </span>
            </div>
          )}
        </div>

        {/* Right: Live Specific Chart + Whale Wallets List + AI 2x Verification */}
        <div className="lg:col-span-7 min-w-0 space-y-5">
          {activeCandidate ? (
            <>
              {/* Top Action Header + Live Interactive Specific Chart */}
              <div className="min-w-0 overflow-hidden rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4">
                <div className="flex flex-col gap-3.5 border-b border-slate-800/80 pb-3.5">
                  <div className="flex items-start gap-3 min-w-0">
                    {activeCandidate.logoUri ? (
                      <img
                        src={activeCandidate.logoUri}
                        alt={activeCandidate.symbol}
                        referrerPolicy="no-referrer"
                        className="mt-0.5 h-10 w-10 shrink-0 rounded-full bg-slate-800 object-cover ring-1 ring-slate-700/80"
                      />
                    ) : (
                      <div
                        translate="no"
                        className="notranslate mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-800 font-mono text-xs font-bold text-slate-200 ring-1 ring-slate-700/80"
                      >
                        {activeCandidate.symbol.slice(0, 2)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <h3
                          translate="no"
                          className="notranslate font-display text-lg font-bold leading-snug text-slate-50 break-words"
                        >
                          {activeCandidate.symbol}
                          {activeCandidate.name &&
                          activeCandidate.name.trim().toLowerCase() !==
                            activeCandidate.symbol.trim().toLowerCase() ? (
                            <span className="font-semibold text-slate-300">
                              {' '}· {activeCandidate.name}
                            </span>
                          ) : null}
                        </h3>
                        <span
                          translate="no"
                          className={`notranslate rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold whitespace-nowrap shrink-0 ${
                            getPumpFunChainMeta(activeCandidate.chainId, activeCandidate.mint)
                              .badgeClass
                          }`}
                        >
                          {getPumpFunChainMeta(activeCandidate.chainId, activeCandidate.mint).label}
                        </span>
                      </div>
                      <div
                        translate="no"
                        className="notranslate flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-slate-400 tabular-nums"
                      >
                        <span className="whitespace-nowrap">
                          Price{' '}
                          <span className="text-slate-200 font-medium">
                            {formatPrice(activeCandidate.priceUsd)}
                          </span>
                        </span>
                        <span className="text-slate-600" aria-hidden="true">→</span>
                        <span className="whitespace-nowrap">
                          2x Target{' '}
                          <span className="text-emerald-400 font-semibold">
                            {formatPrice(activeCandidate.target2xPriceUsd)}
                          </span>
                        </span>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span className="whitespace-nowrap">DEX {activeCandidate.dexId}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onOpenFullChart(activeCandidate)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      <BarChart2 className="h-3.5 w-3.5 shrink-0" />
                      <span>Expand Chart</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddWatchlist(activeCandidate.mint)}
                      className="rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      + Watchlist
                    </button>
                    {onDismissCoin && (
                      <button
                        type="button"
                        onClick={() =>
                          onDismissCoin({
                            mint: activeCandidate.mint,
                            symbol: activeCandidate.symbol,
                            name: activeCandidate.name,
                            reason: 'Hidden from Whale Radar 2x',
                          })
                        }
                        title={`Stop showing ${activeCandidate.symbol} in entry suggestions`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-amber-500/45 hover:text-amber-200 transition-colors whitespace-nowrap shrink-0"
                      >
                        <EyeOff className="h-3.5 w-3.5 shrink-0" />
                        <span>Hide Coin</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={analyzingAi}
                      onClick={handleAnalyzeWhale2x}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 xl:ml-auto"
                    >
                      {analyzingAi ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin shrink-0" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>{analyzingAi ? 'Analyzing...' : 'Analyze Whale & 2x Upside'}</span>
                    </button>
                  </div>
                </div>

                {/* Live Specific Coin Chart right inside the Whale Radar inspector */}
                <TokenChartPanel
                  chainId={activeCandidate.chainId}
                  mint={activeCandidate.mint}
                  pairAddress={activeCandidate.pairAddress}
                  symbol={activeCandidate.symbol}
                  name={activeCandidate.name}
                  currentPrice={activeCandidate.priceUsd}
                  dexUrl={activeCandidate.url}
                  target50Price={activeCandidate.priceUsd * 1.5}
                  target2xPrice={activeCandidate.target2xPriceUsd}
                  height={270}
                  onCandlesLoaded={setRecentCandles}
                />
              </div>

              {/* AI 2x Analysis Output (when triggered) */}
              {aiError && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-200">
                  {aiError}
                </div>
              )}

              {aiResult && (
                <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-emerald-400" />
                      <h4 className="font-display text-sm font-semibold text-slate-100">
                        AI 2x Upside Verdict · {aiResult.symbol}
                      </h4>
                    </div>
                    <span
                      className={`font-display text-sm font-bold ${
                        aiResult.verdict === 'Strong 2x Accumulation'
                          ? 'text-emerald-400'
                          : aiResult.verdict === 'Watch Confirmation'
                          ? 'text-amber-400'
                          : 'text-red-400'
                      }`}
                    >
                      {aiResult.verdict}
                    </span>
                  </div>

                  <p className="text-sm leading-relaxed text-slate-200">{aiResult.thesis2x}</p>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1">
                      <p className="font-semibold text-slate-300">Whale Wallet Behavior</p>
                      <p className="leading-relaxed text-slate-400">{aiResult.whaleBehaviorRead}</p>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1">
                      <p className="font-semibold text-slate-300">Chart Structure Read</p>
                      <p className="leading-relaxed text-slate-400">{aiResult.chartStructureRead}</p>
                    </div>
                  </div>

                  <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 space-y-1">
                    <p className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      2x Scenario Invalidation Level
                    </p>
                    <p className="text-slate-300 leading-relaxed">{aiResult.invalidationLevel}</p>
                  </div>

                  <ul className="space-y-1 text-slate-400">
                    {(Array.isArray(aiResult.riskFactors) ? aiResult.riskFactors : []).map((rf, i) => (
                      <li key={i} className="inline-flex items-start gap-1.5 block">
                        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                        <span>{rf}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Multi-Timeframe Net Flow Score Panel (1H / 24H / 7D) */}
              {activeCandidate.netFlowTimeframes && (
                <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="font-display text-sm font-semibold text-slate-100">
                        {activeCandidate.symbol} Net Flow Score (Accumulation vs Distribution)
                      </h4>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Measures authentic buy/sell dominance across 1h, 24h, and 7d windows (internal transfers, bridges &amp; DEX routers separated).
                      </p>
                    </div>
                    {activeCandidate.noiseStats && (
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {activeCandidate.noiseStats.realTradeEvents} real trades · {activeCandidate.noiseStats.noiseEvents} noise filtered
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {(
                      [
                        activeCandidate.netFlowTimeframes.h1,
                        activeCandidate.netFlowTimeframes.h24,
                        activeCandidate.netFlowTimeframes.d7,
                      ] as TokenNetFlowTimeframeMetric[]
                    ).map((tf) => {
                      const isPositive = tf.netFlowUsd >= 0;
                      return (
                        <div
                          key={tf.window}
                          className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-slate-400">{tf.label}</span>
                            <span
                              className={`font-mono text-xs font-semibold tabular-nums ${renderNetFlowStatusTone(
                                tf.status
                              )}`}
                            >
                              {tf.netFlowScore}/100
                            </span>
                          </div>

                          <div className="flex items-baseline justify-between gap-2">
                            <span
                              className={`text-sm font-bold ${renderNetFlowStatusTone(tf.status)}`}
                            >
                              {tf.status}
                            </span>
                            <span
                              className={`font-mono text-xs font-semibold tabular-nums ${
                                isPositive ? 'text-emerald-400' : 'text-red-400'
                              }`}
                            >
                              {isPositive ? '+' : '-'}
                              {formatCompactUsd(Math.abs(tf.netFlowUsd))}
                            </span>
                          </div>

                          {/* Buy vs Sell Proportional Flow Bar */}
                          <div className="space-y-1">
                            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-red-500/35">
                              <div
                                className="h-full bg-emerald-400 transition-all"
                                style={{ width: `${Math.min(100, Math.max(0, tf.buySharePct))}%` }}
                              />
                            </div>
                            <div className="flex items-center justify-between font-mono text-[10px] text-slate-400 tabular-nums">
                              <span className="text-emerald-400">
                                Buy {tf.buySharePct}% ({formatCompactUsd(tf.buyUsd)})
                              </span>
                              <span className="text-red-400">
                                Sell {100 - tf.buySharePct}% ({formatCompactUsd(tf.sellUsd)})
                              </span>
                            </div>
                          </div>

                          <p className="text-[10px] text-slate-500">
                            {tf.sourceBasis}
                            {typeof tf.noiseExcludedCount === 'number' && tf.noiseExcludedCount > 0
                              ? ` · ${tf.noiseExcludedCount} noise (${formatCompactUsd(
                                  tf.noiseExcludedUsd ?? 0
                                )}) excluded`
                              : ''}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Detected Whale Wallets Actively Accumulating This Coin */}
              <div className="rounded-xl border border-slate-800 bg-[#0F1623]">
                <div className="space-y-3 border-b border-slate-800 px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h4 className="font-display text-sm font-semibold text-slate-100">
                        Detected Whale Wallets &amp; Entities · {activeCandidate.symbol}
                      </h4>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Includes entity labels, exchange flow direction, % of volume &amp; supply, profit history, noise filtering, and shared-owner cluster tracing.
                      </p>
                    </div>
                    <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
                      {activeCandidate.whaleBuyCount} real buys · {activeCandidate.whaleSellCount} real sells
                    </span>
                  </div>

                  {/* Noise Filter Toggle + Entity Category Filter + Direct Address Cluster Search */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setHideNoiseEvents((prev) => !prev)}
                        aria-pressed={hideNoiseEvents}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          hideNoiseEvents
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                            : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        <Filter className="h-3 w-3" />
                        <span>
                          {hideNoiseEvents
                            ? `Noise Filter Active (${
                                activeCandidate.noiseStats?.noiseEvents ?? 0
                              } Transfers/Bridges/DEX Filtered)`
                            : 'Show All (Include Noise)'}
                        </span>
                      </button>

                      {(
                        [
                          { id: 'all', label: 'All Tags' },
                          { id: 'smart_money', label: 'Smart Money' },
                          { id: 'dex_trader', label: 'DEX Trader' },
                          { id: 'bridge_user', label: 'Bridge User' },
                          { id: 'fund_mm', label: 'Fund & MM' },
                          { id: 'exchange_dev', label: 'CEX & Dev' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setEntityFilter(tab.id)}
                          className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                            entityFilter === tab.id
                              ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                              : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}

                      <button
                        type="button"
                        onClick={() => {
                          const next = !showFundingGraphPanel;
                          setShowFundingGraphPanel(next);
                          if (next && !poolFundingGraph && activeCandidate) {
                            void fetchPoolFundingClusterGraph(activeCandidate);
                          }
                        }}
                        className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                          showFundingGraphPanel
                            ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                            : 'border-slate-700 bg-[#090D16] text-slate-300 hover:text-white'
                        }`}
                      >
                        <Network className="h-3 w-3" />
                        <span>{showFundingGraphPanel ? 'Node Graph Active' : 'Open Node Graph'}</span>
                      </button>
                    </div>

                    {activeCandidate.noiseStats && activeCandidate.noiseStats.noiseEvents > 0 && (
                      <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                        Noise: {activeCandidate.noiseStats.internalTransferCount} internal transfers ·{' '}
                        {activeCandidate.noiseStats.bridgeCount} bridges ·{' '}
                        {activeCandidate.noiseStats.dexContractCount} DEX contracts
                      </p>
                    )}
                  </div>

                  {/* Manual Wallet Cluster Investigation Bar */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (manualTraceInput.trim()) {
                        void handleTraceWhaleCluster(manualTraceInput.trim(), {
                          chainId: activeCandidate.chainId,
                          mint: activeCandidate.mint,
                          appendBreadcrumb: false,
                        });
                      }
                    }}
                    className="flex flex-col gap-2 rounded-lg border border-slate-800/80 bg-[#090D16] p-2.5 sm:flex-row sm:items-center"
                  >
                    <div className="flex flex-1 items-center gap-2 min-w-0">
                      <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <input
                        type="text"
                        value={manualTraceInput}
                        onChange={(e) => setManualTraceInput(e.target.value)}
                        placeholder="Trace any Solana/EVM wallet address (check if it is a swap/bridge proxy & find the real owner)..."
                        className="w-full bg-transparent font-mono text-xs text-slate-100 placeholder:font-sans placeholder:text-slate-500 focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={!manualTraceInput.trim() || Boolean(tracingAddress)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-md border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50 shrink-0"
                    >
                      <GitBranch className="h-3 w-3" />
                      <span>{tracingAddress ? 'Tracing...' : 'Trace Owner Cluster'}</span>
                    </button>
                  </form>
                </div>

                {/* Visual Shared-Funding Cluster Detection Node Graph Panel */}
                {showFundingGraphPanel && activeCandidate.topWhales.length > 0 && (
                  <div className="border-b border-slate-800 p-4 space-y-2.5 bg-[#0B101B]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs text-slate-300">
                        <Network className="h-3.5 w-3.5 text-cyan-400" />
                        <span className="font-semibold text-slate-100">
                          Visual Cluster Detection · {activeCandidate.symbol} Pool Funding Source Correlation
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={loadingFundingGraph}
                        onClick={() => void fetchPoolFundingClusterGraph(activeCandidate)}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0F1623] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-cyan-500/45 hover:text-cyan-200 disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${loadingFundingGraph ? 'animate-spin' : ''}`} />
                        <span>{loadingFundingGraph ? 'Scanning Funding...' : 'Rescan Cluster'}</span>
                      </button>
                    </div>

                    {fundingGraphError && (
                      <div className="rounded border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                        {fundingGraphError}
                      </div>
                    )}

                    {loadingFundingGraph && !poolFundingGraph ? (
                      <div className="flex h-48 items-center justify-center rounded-xl border border-slate-800 bg-[#090D16] text-xs text-slate-400">
                        Mapping funding sources &amp; wallet connections in {activeCandidate.symbol}...
                      </div>
                    ) : (
                      poolFundingGraph && (
                        <WhaleClusterNodeGraph
                          graphData={poolFundingGraph}
                          chainId={activeCandidate.chainId}
                          followedAddresses={followedAddressSet}
                          onSelectTraceAddress={(addr, ch) =>
                            void handleTraceWhaleCluster(addr, {
                              chainId: ch,
                              mint: activeCandidate.mint,
                              appendBreadcrumb: false,
                            })
                          }
                          onFollowAddress={(payload) =>
                            void onFollowWhale({
                              ...payload,
                              autoTelegramNotify: true,
                            })
                          }
                          title={`Wallet Relationship Graph · ${activeCandidate.symbol}`}
                        />
                      )
                    )}
                  </div>
                )}

                <div className="divide-y divide-slate-800/70">
                  {visibleTopWhales.length === 0 ? (
                    <div className="px-5 py-8 text-center text-xs text-slate-400 space-y-2.5">
                      <p>
                        {smartMoneyOnly
                          ? 'No wallets in this pool meet the Win-Rate > 70% and positive 30D PNL criteria.'
                          : activeCandidate.topWhales.length > 0
                          ? 'All transactions in the current filter are classified as noise (internal transfers/bridges/DEX contracts) or outside the entity filter.'
                          : 'No aggregated large transactions detected in the latest window for this pool.'}
                      </p>
                      {activeCandidate.topWhales.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setHideNoiseEvents(false);
                            setEntityFilter('all');
                          }}
                          className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-[11px] font-medium text-slate-200 hover:text-white"
                        >
                          Show All Entities &amp; Noise ({activeCandidate.topWhales.length})
                        </button>
                      )}
                    </div>
                  ) : (
                    visibleTopWhales.map((whale) => {
                      const followedProfile = followedWhales.find(
                        (fw) => fw.walletAddress === whale.walletAddress
                      );
                      const isNoteOpen = editingNoteWallet === whale.walletAddress;
                      const whaleExplorerLabel = getChainExplorerLabel(
                        activeCandidate.chainId,
                        whale.walletAddress
                      );
                      const displayedRecentTrades = hideNoiseEvents
                        ? whale.recentTrades.filter((tr) => !tr.isNoise)
                        : whale.recentTrades;

                      return (
                      <div key={whale.walletAddress} className="p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Wallet className="h-3.5 w-3.5 text-slate-400" />
                            <span className="font-mono text-xs font-semibold text-slate-100">
                              {shortenAddress(whale.walletAddress, 6)}
                            </span>
                            <span
                              title={whale.entityBadgeReason || whale.entityLabel}
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${getEntityBadgeStyle(
                                whale.entityCategory
                              )}`}
                            >
                              {whale.entityLabel || 'Whale Pool'}
                            </span>
                            {(whale.autoBehaviorTags ?? []).map((autoTag) => (
                              <span
                                key={autoTag}
                                title={
                                  whale.onChainProfileBasis ||
                                  (whale.smartContractInteractions?.length
                                    ? whale.smartContractInteractions
                                        .map((c) => `${c.name} (${c.callCount}x)`)
                                        .join(', ')
                                    : autoTag)
                                }
                                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${getAutoBehaviorBadgeStyle(
                                  autoTag
                                )}`}
                              >
                                {autoTag}
                              </span>
                            ))}
                            <button
                              type="button"
                              onClick={() => handleCopyWallet(whale.walletAddress)}
                              className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-100"
                            >
                              {copiedWallet === whale.walletAddress ? (
                                <Check className="h-3 w-3 text-emerald-400" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              <span>{copiedWallet === whale.walletAddress ? 'Copied' : 'Copy'}</span>
                            </button>
                            <span className="text-slate-700" aria-hidden="true">·</span>
                            {whale.isRoutineAccumulator ? (
                              <span className="text-[11px] font-semibold text-emerald-400">
                                Recurring Accumulator ({whale.buyCount}x Buys)
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                {whale.buyCount}x Buys / {whale.sellCount}x Sells
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={tracingAddress === whale.walletAddress}
                              onClick={() =>
                                void handleTraceWhaleCluster(whale.walletAddress, {
                                  chainId: activeCandidate.chainId,
                                  mint: activeCandidate.mint,
                                  appendBreadcrumb: false,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-cyan-500/45 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50 transition-colors"
                            >
                              <GitBranch className="h-3 w-3" />
                              <span>
                                {tracingAddress === whale.walletAddress
                                  ? 'Tracing...'
                                  : 'Trace Cluster & Owner'}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={inspectingAddress === whale.walletAddress}
                              onClick={() =>
                                handleInspectWhalePortfolio(
                                  whale.walletAddress,
                                  activeCandidate.chainId
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors"
                            >
                              <Eye className="h-3 w-3" />
                              <span>
                                {inspectingAddress === whale.walletAddress
                                  ? 'Reading RPC...'
                                  : 'Check Portfolio'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenNoteEditor(whale.walletAddress)}
                              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                isNoteOpen ||
                                (followedProfile?.tags && followedProfile.tags.length > 0) ||
                                followedProfile?.notes
                                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                                  : 'border-slate-700 bg-slate-800 text-slate-200 hover:border-cyan-500/40 hover:text-cyan-200'
                              }`}
                            >
                              <Tag className="h-3 w-3" />
                              <span>
                                {followedProfile ? 'Edit Tag' : 'Tag'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void onFollowWhale({
                                  walletAddress: whale.walletAddress,
                                  label: `${whale.entityLabel || 'Whale'} ${activeCandidate.symbol}`,
                                  chainId: activeCandidate.chainId,
                                  autoTelegramNotify: true,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                            >
                              <span>
                                {followedProfile ? 'Following ✓' : '+ Follow'}
                              </span>
                            </button>
                            <a
                              href={buildChainExplorerAccountUrl(
                                whale.walletAddress,
                                activeCandidate.chainId,
                                activeCandidate.url
                              )}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2 py-1 text-[11px] text-slate-400 hover:text-white"
                            >
                              <span>{whaleExplorerLabel}</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </div>
                        </div>

                        {/* Wallet Context Strip: Exchange Direction, % Daily Volume, % Supply & Historical Profit Verdict */}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-[#090D16] px-3 py-1.5 text-[11px] text-slate-300">
                          {whale.flowDirection && (
                            <span
                              className={`font-medium ${
                                whale.exchangeFlowContext === 'to_exchange' ||
                                whale.exchangeFlowContext === 'dex_distribution'
                                  ? 'text-red-300'
                                  : whale.exchangeFlowContext === 'from_exchange' ||
                                    whale.exchangeFlowContext === 'dex_accumulation'
                                  ? 'text-emerald-300'
                                  : 'text-slate-300'
                              }`}
                            >
                              Flow: {whale.flowDirection}
                            </span>
                          )}
                          {typeof whale.pctOfDailyVolume === 'number' && (
                            <span className="font-mono tabular-nums text-slate-400">
                              · 24H Vol Share:{' '}
                              <strong className="text-slate-200">{whale.pctOfDailyVolume}%</strong>
                            </span>
                          )}
                          {typeof whale.pctOfSupply === 'number' && (
                            <span className="font-mono tabular-nums text-slate-400">
                              · Est. Supply/MCap:{' '}
                              <strong className="text-slate-200">{whale.pctOfSupply}%</strong>
                            </span>
                          )}
                          {whale.historicalVerdict && (
                            <span className="text-slate-400">
                              · Wallet History:{' '}
                              <strong
                                className={
                                  whale.historicalVerdict === 'Usually Profitable'
                                    ? 'text-emerald-400'
                                    : whale.historicalVerdict === 'Often Unprofitable'
                                    ? 'text-red-400'
                                    : 'text-amber-300'
                                }
                              >
                                {whale.historicalVerdict}
                              </strong>
                            </span>
                          )}
                          {typeof whale.noiseTxCount === 'number' && whale.noiseTxCount > 0 && (
                            <span className="font-mono text-[10px] text-slate-500">
                              · {whale.noiseTxCount} noise orders detected
                            </span>
                          )}
                          {whale.smartContractInteractions && whale.smartContractInteractions.length > 0 && (
                            <span className="font-mono text-[10px] text-cyan-300/90">
                              · On-Chain Contracts:{' '}
                              {whale.smartContractInteractions
                                .slice(0, 3)
                                .map((c) => `${c.name} (${c.callCount}x)`)
                                .join(', ')}
                            </span>
                          )}
                        </div>

                        {followedProfile &&
                          ((followedProfile.tags && followedProfile.tags.length > 0) ||
                            followedProfile.notes) && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {(followedProfile.tags ?? []).map((t) => (
                                <span
                                  key={t}
                                  className="rounded border border-cyan-500/40 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-cyan-200"
                                >
                                  {t}
                                </span>
                              ))}
                              {followedProfile.notes && (
                                <span className="rounded border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200/90">
                                  Notes: {followedProfile.notes}
                                </span>
                              )}
                            </div>
                          )}

                        {isNoteOpen && (
                          <div className="rounded-lg border border-cyan-500/35 bg-[#090D16] p-3 space-y-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-medium text-slate-400 mr-1">
                                Behavior Tags:
                              </span>
                              {WHALE_BEHAVIOR_TAG_PRESETS.map((preset) => {
                                const selected = draftNoteTags.some(
                                  (t) => t.toLowerCase() === preset.toLowerCase()
                                );
                                return (
                                  <button
                                    key={preset}
                                    type="button"
                                    onClick={() => handleToggleDraftTag(preset)}
                                    className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                                      selected
                                        ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                                        : 'border-slate-700 bg-[#0F1623] text-slate-400 hover:text-slate-200'
                                    }`}
                                  >
                                    {selected ? `✓ ${preset}` : `+ ${preset}`}
                                  </button>
                                );
                              })}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <input
                                type="text"
                                value={draftCustomTag}
                                onChange={(e) => setDraftCustomTag(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleToggleDraftTag(draftCustomTag);
                                    setDraftCustomTag('');
                                  }
                                }}
                                placeholder="Custom tag (Enter)..."
                                className="w-44 rounded border border-slate-700 bg-[#0F1623] px-2.5 py-1 text-[11px] text-slate-100 focus:border-cyan-500 focus:outline-none"
                              />
                              {draftNoteTags.map((t) => (
                                <span
                                  key={t}
                                  className="inline-flex items-center gap-1 rounded border border-cyan-500/45 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200"
                                >
                                  {t}
                                  <button
                                    type="button"
                                    onClick={() => handleToggleDraftTag(t)}
                                    className="text-cyan-300 hover:text-white"
                                  >
                                    <X className="h-2.5 w-2.5" />
                                  </button>
                                </span>
                              ))}
                            </div>

                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                              <input
                                type="text"
                                value={draftNoteText}
                                onChange={(e) => setDraftNoteText(e.target.value.slice(0, 280))}
                                placeholder="Custom note (e.g. Fast breakout entry, regular +30% scalper)..."
                                className="flex-1 rounded border border-slate-700 bg-[#0F1623] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                              />
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setEditingNoteWallet(null)}
                                  className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] text-slate-300 hover:text-white"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={savingNoteWallet}
                                  onClick={() =>
                                    void handleSaveWhaleNoteAndTags(
                                      whale.walletAddress,
                                      activeCandidate.symbol,
                                      activeCandidate.chainId
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded bg-emerald-500 px-3 py-1.5 text-[11px] font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                                >
                                  <Check className="h-3 w-3" />
                                  <span>
                                    {savingNoteWallet
                                      ? 'Saving...'
                                      : followedProfile
                                      ? 'Save Notes'
                                      : 'Save & Follow'}
                                  </span>
                                </button>
                              </div>
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-xs tabular-nums text-slate-300">
                          <span>
                            Total Bought:{' '}
                            <strong className="text-emerald-400">
                              {formatCompactUsd(whale.totalBuyUsd)}
                            </strong>
                          </span>
                          <span>
                            Total Sold:{' '}
                            <strong className="text-red-400">
                              {formatCompactUsd(whale.totalSellUsd)}
                            </strong>
                          </span>
                          <span>
                            Net Accumulation:{' '}
                            <strong
                              className={whale.netBuyUsd >= 0 ? 'text-emerald-400' : 'text-red-400'}
                            >
                              {whale.netBuyUsd >= 0 ? '+' : '-'}
                              {formatCompactUsd(Math.abs(whale.netBuyUsd))}
                            </strong>
                          </span>
                          <span>
                            Avg/Order:{' '}
                            <strong className="text-slate-200">
                              {formatCompactUsd(whale.avgBuyUsd)}
                            </strong>
                          </span>
                          {typeof whale.winRatePct === 'number' && (
                            <span>
                              Win-Rate:{' '}
                              <strong
                                className={
                                  whale.winRatePct > 70 ? 'text-emerald-400' : 'text-slate-200'
                                }
                              >
                                {whale.winRatePct}%
                              </strong>
                            </span>
                          )}
                          {typeof whale.pnl30dUsd === 'number' && (
                            <span>
                              30D PNL:{' '}
                              <strong
                                className={
                                  whale.pnl30dUsd > 0 ? 'text-emerald-400' : 'text-red-400'
                                }
                              >
                                {whale.pnl30dUsd >= 0 ? '+' : '-'}
                                {formatCompactUsd(Math.abs(whale.pnl30dUsd))}
                                {typeof whale.pnl30dPct === 'number'
                                  ? ` (${whale.pnl30dPct >= 0 ? '+' : ''}${whale.pnl30dPct}%)`
                                  : ''}
                              </strong>
                            </span>
                          )}
                        </div>

                        {/* Verifiable Explorer Transaction Links (Real Trades vs Noise Tagging) */}
                        {displayedRecentTrades.length > 0 && (
                          <div className="space-y-1 pt-0.5">
                            <p className="text-[11px] font-medium text-slate-400">
                              Verify On-Chain Transactions ({whaleExplorerLabel}):
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums">
                              {displayedRecentTrades.map((tr) => {
                                const txHref =
                                  tr.explorerUrl ||
                                  buildChainExplorerTxUrl(
                                    tr.txHash,
                                    activeCandidate.chainId,
                                    activeCandidate.url
                                  );
                                return (
                                  <a
                                    key={`${tr.txHash}-${tr.timestamp}`}
                                    href={txHref}
                                    target="_blank"
                                    rel="noreferrer"
                                    title={
                                      tr.noiseReason ||
                                      tr.flowDirection ||
                                      `View transaction proof on ${whaleExplorerLabel}`
                                    }
                                    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 transition-colors hover:brightness-125 ${
                                      tr.isNoise
                                        ? 'border-slate-700 bg-slate-900/70 text-slate-400'
                                        : tr.kind === 'buy'
                                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                        : 'border-red-500/30 bg-red-500/10 text-red-300'
                                    }`}
                                  >
                                    <span>
                                      {tr.isNoise
                                        ? tr.categoryLabel || 'Noise'
                                        : tr.kind === 'buy'
                                        ? 'Buy'
                                        : 'Sell'}{' '}
                                      {formatCompactUsd(tr.usdValue)}
                                    </span>
                                    {typeof tr.pctOfDailyVolume === 'number' &&
                                      tr.pctOfDailyVolume >= 0.1 && (
                                        <span className="text-[9px] opacity-75">
                                          ({tr.pctOfDailyVolume}% vol)
                                        </span>
                                      )}
                                    <span className="text-[9px] text-slate-400">
                                      · {tr.txHash.slice(0, 4)}..{tr.txHash.slice(-3)}
                                    </span>
                                    <ArrowUpRight className="h-3 w-3 shrink-0" />
                                  </a>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                      );
                    })
                  )}
                </div>

                {/* Deep Forensic Same-Owner Wallet & Cluster Investigation Drawer */}
                {clusterTraceError && (
                  <div className="border-t border-slate-800 bg-red-500/10 px-5 py-3 text-xs text-red-200">
                    {clusterTraceError}
                  </div>
                )}

                {clusterTrace && (
                  <div className="border-t border-cyan-500/35 bg-[#090D16] p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <GitBranch className="h-4 w-4 text-cyan-400" />
                          <h5 className="font-display text-sm font-bold text-slate-100">
                            Deep On-Chain Wallet &amp; Owner Cluster Investigation
                          </h5>
                          <span
                            className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                              clusterTrace.isProxyOrTransitWallet
                                ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                                : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                            }`}
                          >
                            {clusterTrace.walletRoleLabel}
                          </span>
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            Confidence {clusterTrace.confidencePct}%
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-300">
                          <span>{shortenAddress(clusterTrace.address, 6)}</span>
                          <span>· {clusterTrace.entityLabel}</span>
                          <span>
                            · Balance {clusterTrace.nativeBalance.toFixed(3)} {clusterTrace.nativeSymbol}
                          </span>
                          <span>
                            · Portfolio {formatCompactUsd(clusterTrace.portfolioValueUsd)}
                          </span>
                          <span>· {clusterTrace.historicalSummary}</span>
                          <a
                            href={clusterTrace.explorerUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-cyan-300 hover:underline"
                          >
                            <span>
                              {getChainExplorerLabel(clusterTrace.chainId, clusterTrace.address)}
                            </span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {clusterHistory.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              const prevStack = clusterHistory.slice(0, -1);
                              const prevAddr = prevStack[prevStack.length - 1];
                              setClusterHistory(prevStack);
                              if (prevAddr) {
                                void handleTraceWhaleCluster(prevAddr, {
                                  chainId: clusterTrace.chainId,
                                  mint: activeCandidate?.mint,
                                  appendBreadcrumb: false,
                                });
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:text-white"
                          >
                            <ArrowLeft className="h-3 w-3" />
                            <span>Back</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setClusterTrace(null);
                            setClusterHistory([]);
                          }}
                          className="text-xs text-slate-400 hover:text-white"
                        >
                          Close Cluster
                        </button>
                      </div>
                    </div>

                    {/* Verdict & Stats Breakdown */}
                    <div className="rounded-lg border border-slate-800 bg-[#0F1623] p-3.5 space-y-2">
                      <p className="text-xs leading-relaxed text-slate-200">
                        {clusterTrace.forensicVerdict}
                      </p>
                      <p className="text-[11px] text-slate-400">{clusterTrace.ownerClusterSummary}</p>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 font-mono text-[11px] tabular-nums text-slate-300">
                        <span>Scanned: {clusterTrace.scannedTxCount} tx</span>
                        <span className="text-emerald-400">
                          Real Buys/Sells: {clusterTrace.realBuySellTxCount} tx
                        </span>
                        <span className="text-amber-300">
                          Transit Swap / Bridge: {clusterTrace.swapOrBridgePassThroughCount} tx
                        </span>
                        <span className="text-slate-400">
                          Gas / Internal Transfers: {clusterTrace.internalTransferCount} tx
                        </span>
                        <span className="text-slate-500">Source: {clusterTrace.dataSource}</span>
                      </div>
                      {clusterTrace.autoBehaviorTags && clusterTrace.autoBehaviorTags.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[10px] text-slate-400">On-Chain Auto-Labels:</span>
                          {clusterTrace.autoBehaviorTags.map((tag) => (
                            <span
                              key={tag}
                              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${getAutoBehaviorBadgeStyle(
                                tag
                              )}`}
                            >
                              {tag}
                            </span>
                          ))}
                          {clusterTrace.onChainProfileBasis && (
                            <span className="font-mono text-[10px] text-slate-400">
                              · {clusterTrace.onChainProfileBasis}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Visual Single-Wallet Cluster Node Graph */}
                    <WhaleClusterNodeGraph
                      traceData={clusterTrace}
                      chainId={clusterTrace.chainId}
                      followedAddresses={followedAddressSet}
                      onSelectTraceAddress={(addr, ch) =>
                        void handleTraceWhaleCluster(addr, {
                          chainId: ch,
                          mint: activeCandidate?.mint,
                          appendBreadcrumb: true,
                        })
                      }
                      onFollowAddress={(payload) =>
                        void onFollowWhale({
                          ...payload,
                          autoTelegramNotify: true,
                        })
                      }
                      title={`Wallet Connection Map ${shortenAddress(clusterTrace.address, 5)}`}
                      subtitle={clusterTrace.ownerClusterSummary}
                    />

                    {/* Primary Suspected Real Owner Wallet Highlight */}
                    {clusterTrace.primaryRealOwnerWallet && (
                      <div className="flex flex-col gap-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="space-y-0.5 min-w-0">
                          <p className="text-xs font-semibold text-emerald-300">
                            Suspected Primary / Real Owner Wallet ({clusterTrace.primaryRealOwnerWallet.confidencePct}% Confidence)
                          </p>
                          <p className="font-mono text-xs text-slate-100 truncate">
                            {clusterTrace.primaryRealOwnerWallet.address}
                          </p>
                          <p className="text-[11px] text-slate-300">
                            {clusterTrace.primaryRealOwnerWallet.reason}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              void handleTraceWhaleCluster(
                                clusterTrace.primaryRealOwnerWallet!.address,
                                {
                                  chainId: clusterTrace.chainId,
                                  mint: activeCandidate?.mint,
                                  appendBreadcrumb: true,
                                }
                              )
                            }
                            className="inline-flex items-center gap-1 rounded border border-cyan-500/50 bg-[#090D16] px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-slate-800"
                          >
                            <GitBranch className="h-3 w-3" />
                            <span>Trace Real Wallet</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void onFollowWhale({
                                walletAddress: clusterTrace.primaryRealOwnerWallet!.address,
                                label: `Real Owner ${activeCandidate?.symbol || ''}`.trim(),
                                chainId: clusterTrace.chainId,
                                autoTelegramNotify: true,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-emerald-400"
                          >
                            <span>+ Follow Real Wallet</span>
                          </button>
                          <a
                            href={clusterTrace.primaryRealOwnerWallet.explorerUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#090D16] px-2.5 py-1 text-[11px] text-slate-200 hover:text-white"
                          >
                            <span>Explorer</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      </div>
                    )}

                    {/* Connected Cluster Wallets */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold text-slate-200">
                          Connected Network Wallets ({clusterTrace.linkedWallets.length})
                        </p>
                        <span className="text-[11px] text-slate-500">
                          Click &ldquo;Trace Further&rdquo; to track the next hop
                        </span>
                      </div>

                      {clusterTrace.linkedWallets.length === 0 ? (
                        <div className="rounded-lg border border-slate-800 bg-[#0F1623] p-4 text-xs text-slate-400">
                          No dominant sweep recipient, gas source, or sibling wallets found across the latest {clusterTrace.scannedTxCount} transactions.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                          {clusterTrace.linkedWallets.map((lw) => {
                            const isFollowedLw = followedWhales.some(
                              (fw) => fw.walletAddress === lw.address
                            );
                            return (
                              <div
                                key={lw.address}
                                className="rounded-lg border border-slate-800 bg-[#0F1623] p-3 space-y-2"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                    <Link2 className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                                    <span className="font-mono text-xs font-semibold text-slate-100">
                                      {shortenAddress(lw.address, 5)}
                                    </span>
                                    <span
                                      className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${getEntityBadgeStyle(
                                        lw.entityCategory
                                      )}`}
                                    >
                                      {lw.entityLabel}
                                    </span>
                                  </div>
                                  <span
                                    className={`font-mono text-[11px] font-semibold tabular-nums ${
                                      lw.confidencePct >= 80
                                        ? 'text-emerald-400'
                                        : 'text-amber-300'
                                    }`}
                                  >
                                    {lw.confidencePct}% · {lw.suspectedOwnerMatch}
                                  </span>
                                </div>

                                <div className="text-[11px] text-slate-300 space-y-0.5">
                                  <p>
                                    <strong className="text-slate-100">{lw.relationshipLabel}</strong>{' '}
                                    · Role: {lw.inferredRoleLabel}
                                  </p>
                                  <p className="text-slate-400 leading-relaxed">{lw.evidenceSummary}</p>
                                  <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                                    {lw.transferCount}x interactions · {lw.totalSolOrNativeMoved}{' '}
                                    {lw.nativeSymbol} (~{formatCompactUsd(lw.totalUsdMovedEst)})
                                    {lw.realBuySellCount > 0
                                      ? ` · ${lw.realBuySellCount}x DEX swaps`
                                      : ''}
                                    {lw.nativeBalance > 0
                                      ? ` · Balance ${lw.nativeBalance.toFixed(2)} ${lw.nativeSymbol}`
                                      : ''}
                                  </p>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                  <button
                                    type="button"
                                    disabled={tracingAddress === lw.address}
                                    onClick={() =>
                                      void handleTraceWhaleCluster(lw.address, {
                                        chainId: lw.chainId,
                                        mint: activeCandidate?.mint,
                                        appendBreadcrumb: true,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-medium text-cyan-200 hover:bg-cyan-500/20"
                                  >
                                    <GitBranch className="h-3 w-3" />
                                    <span>Trace Further ↗</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void onFollowWhale({
                                        walletAddress: lw.address,
                                        label: `${lw.relationshipLabel} ${activeCandidate?.symbol || ''}`.trim(),
                                        chainId: lw.chainId,
                                        autoTelegramNotify: true,
                                      })
                                    }
                                    className="rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                                  >
                                    {isFollowedLw ? 'Following ✓' : '+ Follow'}
                                  </button>
                                  <a
                                    href={lw.explorerUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-0.5 text-[10px] text-slate-400 hover:text-white"
                                  >
                                    <span>Wallet</span>
                                    <ExternalLink className="h-2.5 w-2.5" />
                                  </a>
                                  {lw.sampleTxExplorerUrl && (
                                    <a
                                      href={lw.sampleTxExplorerUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-0.5 text-[10px] text-slate-400 hover:text-white"
                                    >
                                      <span>Tx Proof</span>
                                      <ArrowUpRight className="h-2.5 w-2.5" />
                                    </a>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Cluster Transaction History with Noise vs Real Classification & Explorer Links */}
                    {clusterTrace.recentTransactions.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-slate-200">
                            Verified Transaction History ({clusterTrace.recentTransactions.length})
                          </p>
                          <div className="inline-flex items-center gap-1 rounded border border-slate-800 bg-[#0F1623] p-0.5 text-[10px]">
                            {(
                              [
                                { id: 'all', label: 'All' },
                                { id: 'real', label: 'Real Buys/Sells' },
                                { id: 'noise', label: 'Transfers & Bridges (Noise)' },
                              ] as const
                            ).map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => setClusterTxFilter(t.id)}
                                className={`rounded px-2 py-0.5 font-medium ${
                                  clusterTxFilter === t.id
                                    ? 'bg-slate-800 text-slate-100'
                                    : 'text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                {t.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="max-h-64 overflow-y-auto divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-[#0F1623]">
                          {clusterTrace.recentTransactions
                            .filter((tx) =>
                              clusterTxFilter === 'real'
                                ? !tx.isNoise
                                : clusterTxFilter === 'noise'
                                ? tx.isNoise
                                : true
                            )
                            .map((tx) => (
                              <div
                                key={tx.txHash}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11px]"
                              >
                                <div className="space-y-0.5 min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                                        tx.isNoise
                                          ? 'border-slate-700 bg-slate-800 text-slate-400'
                                          : tx.side === 'buy'
                                          ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                                          : 'border-red-500/35 bg-red-500/10 text-red-300'
                                      }`}
                                    >
                                      {tx.categoryLabel}
                                    </span>
                                    <span className="font-medium text-slate-200">
                                      {tx.actionSummary}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-400">
                                    <span>
                                      {new Date(tx.timestamp).toLocaleString('en-US', {
                                        day: '2-digit',
                                        month: 'short',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}
                                    </span>
                                    {tx.counterpartyAddress && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleTraceWhaleCluster(tx.counterpartyAddress!, {
                                            chainId: clusterTrace.chainId,
                                            mint: activeCandidate?.mint,
                                            appendBreadcrumb: true,
                                          })
                                        }
                                        className="text-cyan-300 hover:underline"
                                      >
                                        Counterparty: {tx.counterpartyLabel || shortenAddress(tx.counterpartyAddress, 4)}
                                      </button>
                                    )}
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                                  {tx.usdValue > 0 && (
                                    <span className="text-slate-200">
                                      {formatCompactUsd(tx.usdValue)}
                                    </span>
                                  )}
                                  <a
                                    href={tx.explorerUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-0.5 text-[10px] text-slate-300 hover:border-cyan-500/40 hover:text-cyan-200"
                                  >
                                    <span>
                                      {tx.txHash.slice(0, 5)}..{tx.txHash.slice(-4)}
                                    </span>
                                    <ExternalLink className="h-2.5 w-2.5" />
                                  </a>
                                </div>
                              </div>
                            ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Inline Whale Portfolio Inspection Drawer */}
                {inspectError && (
                  <div className="border-t border-slate-800 bg-red-500/10 px-5 py-3 text-xs text-red-200">
                    {inspectError}
                  </div>
                )}

                {inspectedWhale && (
                  <div className="border-t border-slate-700 bg-[#090D16] p-5 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <p className="text-xs font-semibold text-emerald-400">
                          On-Chain Whale Portfolio &amp; PnL (%) Inspection
                        </p>
                        <p className="font-mono text-xs text-slate-300 tabular-nums">
                          {shortenAddress(inspectedWhale.address, 6)} ·{' '}
                          {isValidEvmAddress(inspectedWhale.address)
                            ? `EVM (${getPumpFunChainMeta(activeCandidate?.chainId, inspectedWhale.address).label})`
                            : `Balance ${inspectedWhale.solBalance.toFixed(2)} SOL`}{' '}
                          · Total {formatCompactUsd(inspectedWhale.totalUsdValue)}
                          {inspectedPositions && (
                            <>
                              {' · '}
                              <span className="text-emerald-400 font-semibold">
                                {inspectedPositions.winningCount} Profit
                              </span>
                              {' / '}
                              <span className="text-red-400 font-semibold">
                                {inspectedPositions.losingCount} Loss
                              </span>
                              {' · '}
                              <span
                                className={
                                  inspectedPositions.totalUnrealizedPnlUsd >= 0
                                    ? 'text-emerald-400 font-semibold'
                                    : 'text-red-400 font-semibold'
                                }
                              >
                                Unrealized {inspectedPositions.totalUnrealizedPnlUsd >= 0 ? '+' : '-'}
                                {formatCompactUsd(Math.abs(inspectedPositions.totalUnrealizedPnlUsd))}
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setInspectedWhale(null);
                          setInspectedPositions(null);
                        }}
                        className="text-xs text-slate-400 hover:text-white"
                      >
                        Close Inspection
                      </button>
                    </div>

                    {inspectedPositions && inspectedPositions.positions.length > 0 ? (
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                        {[...inspectedPositions.positions]
                          .sort((a, b) => {
                            if (a.mint === activeCandidate?.mint) return -1;
                            if (b.mint === activeCandidate?.mint) return 1;
                            return b.currentHoldingValueUsd - a.currentHoldingValueUsd;
                          })
                          .slice(0, 9)
                          .map((pos, idx) => {
                            const pct =
                              typeof pos.unrealizedPnlPct === 'number'
                                ? pos.unrealizedPnlPct
                                : pos.totalPnlPct;
                            const pnlUsd =
                              pos.holdingStatus === 'exited'
                                ? pos.totalPnlUsd
                                : pos.unrealizedPnlUsd;
                            const isWin = pos.status === 'profit';
                            const isLoss = pos.status === 'loss';
                            const isFocused = pos.mint === activeCandidate?.mint;
                            return (
                              <div
                                key={`${pos.mint.toLowerCase()}-${idx}`}
                                className={`rounded-lg border bg-[#0F1623] px-3 py-2.5 text-xs font-mono tabular-nums space-y-1 ${
                                  isFocused
                                    ? 'border-cyan-500/50'
                                    : isWin
                                    ? 'border-emerald-500/25'
                                    : isLoss
                                    ? 'border-red-500/25'
                                    : 'border-slate-800'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-semibold text-slate-100 truncate">
                                      {pos.symbol}
                                    </span>
                                    <span className="font-sans text-[10px] text-slate-400">
                                      {pos.holdingStatus === 'holding'
                                        ? 'Hold'
                                        : pos.holdingStatus === 'partial_tp'
                                        ? 'Partial TP'
                                        : 'Exit'}
                                    </span>
                                  </div>
                                  <span
                                    className={`inline-flex items-center gap-0.5 font-bold shrink-0 ${
                                      isWin
                                        ? 'text-emerald-400'
                                        : isLoss
                                        ? 'text-red-400'
                                        : 'text-slate-300'
                                    }`}
                                  >
                                    {isWin ? (
                                      <TrendingUp className="h-3 w-3" />
                                    ) : isLoss ? (
                                      <TrendingDown className="h-3 w-3" />
                                    ) : null}
                                    <span>
                                      {isWin ? 'PROFIT ' : isLoss ? 'LOSS ' : ''}
                                      {pct !== null ? formatSignedPct(pct) : '—'}
                                    </span>
                                  </span>
                                </div>
                                <div className="flex items-center justify-between text-[11px] text-slate-400">
                                  <span>
                                    {pos.currentHoldingValueUsd > 0
                                      ? `Hold ${formatCompactUsd(pos.currentHoldingValueUsd)}`
                                      : `Sold ${formatCompactUsd(pos.totalSoldUsd)}`}
                                  </span>
                                  <span
                                    className={
                                      pnlUsd > 0
                                        ? 'text-emerald-400/90'
                                        : pnlUsd < 0
                                        ? 'text-red-400/90'
                                        : 'text-slate-500'
                                    }
                                  >
                                    {pnlUsd >= 0 ? '+' : '-'}
                                    {formatCompactUsd(Math.abs(pnlUsd))}
                                  </span>
                                </div>
                                <p className="text-[10px] text-slate-500 truncate">
                                  {pos.avgBuyPriceUsd
                                    ? `Avg ${formatPrice(pos.avgBuyPriceUsd)} -> ${formatPrice(
                                        pos.currentPriceUsd
                                      )}`
                                    : `Spot ${formatPrice(pos.currentPriceUsd)}`}{' '}
                                  · {pos.pnlBasisSource === 'onchain_cost_basis' ? 'On-Chain' : 'Est. 24h'}
                                </p>
                              </div>
                            );
                          })}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {inspectedWhale.tokens.slice(0, 9).map((t, idx) => (
                          <div
                            key={`${t.mint.toLowerCase()}-${idx}`}
                            className="rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2 text-xs font-mono tabular-nums"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-slate-100">{t.symbol}</span>
                              <span className="text-emerald-400">
                                {t.valueUsd > 0 ? formatCompactUsd(t.valueUsd) : '—'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400 mt-0.5">
                              {t.amount.toLocaleString('en-US', { maximumFractionDigits: 2 })} tokens
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-10 text-center text-xs text-slate-400">
              Select a coin from the list on the left to view the interactive chart, recurring whale accumulation wallets, and 2x upside analysis.
            </div>
          )}
        </div>
      </div>

      {/* WhaleWatcherList: Manage Followed Whale Wallets with Active Indicators & Delete Controls */}
      <WhaleWatcherList
        followedWhales={followedWhales}
        onFollowWhale={onFollowWhale}
        onPatchFollowedWhale={onPatchFollowedWhale}
        onDeleteFollowedWhale={onDeleteFollowedWhale}
        onSaveFollowedWhales={onSaveFollowedWhales}
        onImportFollowedWhales={onImportFollowedWhales}
        onInspectMint={onInspectMint}
        onNewActivitiesDetected={onNewWhaleActivities}
        ownerWalletAddress={ownerWalletAddress}
        ownerProvider={ownerProvider}
        ownerWalletChain={ownerWalletChain}
      />
    </div>
  );
};
