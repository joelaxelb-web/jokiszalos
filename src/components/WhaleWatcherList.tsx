import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart2,
  Bell,
  BellOff,
  BookmarkCheck,
  Check,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Tag,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import type {
  FollowedWhaleLiveActivityItem,
  FollowedWhaleProfile,
  WhaleCoinPositionPnl,
  WhaleLivePositionsResponse,
} from '../types/solana';
import {
  buildChainExplorerAccountUrl,
  buildChainExplorerTxUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainExplorerLabel,
  getPumpFunChainMeta,
  getSessionAuthHeaders,
  isValidEvmAddress,
  isValidSupportedAddress,
  PUMPFUN_CHAIN_LIST,
  shortenAddress,
} from '../utils/solanaWallet';

export const WHALE_BEHAVIOR_TAG_PRESETS = [
  'Aggressive Scalper',
  'Long Term Holder',
  'Early Sniper',
  'Smart Money',
  'Swing Trader',
  'Diamond Hands',
] as const;

interface WhaleWatcherListProps {
  followedWhales: FollowedWhaleProfile[];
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
  onInspectMint?: (mint: string) => void;
  onNewActivitiesDetected?: (items: FollowedWhaleLiveActivityItem[]) => void;
  ownerWalletAddress?: string | null;
  ownerProvider?: string | null;
  ownerWalletChain?: string | null;
}

function getEffectivePositionPct(pos: WhaleCoinPositionPnl): number | null {
  if (typeof pos.unrealizedPnlPct === 'number' && Number.isFinite(pos.unrealizedPnlPct)) {
    return pos.unrealizedPnlPct;
  }
  if (typeof pos.totalPnlPct === 'number' && Number.isFinite(pos.totalPnlPct)) {
    return pos.totalPnlPct;
  }
  return null;
}

function getEffectivePositionUsd(pos: WhaleCoinPositionPnl): number {
  return pos.holdingStatus === 'exited' ? pos.totalPnlUsd : pos.unrealizedPnlUsd;
}

function getWhaleBuyEntryInfo(act: FollowedWhaleLiveActivityItem): {
  buyCount: number | null;
  isEarly: boolean;
  isPastEarly: boolean;
} {
  if (act.tradeSide !== 'buy') {
    return { buyCount: null, isEarly: false, isPastEarly: false };
  }
  const count =
    typeof act.coinBuyCount === 'number' && act.coinBuyCount >= 1
      ? act.coinBuyCount
      : null;
  if (act.entryStage === 'past_early' || act.isEarlyBuy === false || (count !== null && count > 3)) {
    return { buyCount: count, isEarly: false, isPastEarly: true };
  }
  if (act.entryStage === 'early' || act.isEarlyBuy === true || (count !== null && count <= 3)) {
    return { buyCount: count ?? 1, isEarly: true, isPastEarly: false };
  }
  return { buyCount: null, isEarly: false, isPastEarly: false };
}

function annotateActivitiesEarlyStatus(
  items: FollowedWhaleLiveActivityItem[]
): FollowedWhaleLiveActivityItem[] {
  const deduped = new Map<string, FollowedWhaleLiveActivityItem>();
  for (const item of items) {
    const key = `${item.walletAddress.toLowerCase()}:${item.signature}`;
    const existing = deduped.get(key);
    if (!existing) {
      deduped.set(key, item);
    } else {
      deduped.set(key, {
        ...existing,
        ...item,
        coinName: item.coinName ?? existing.coinName,
        coinSymbol: item.coinSymbol ?? existing.coinSymbol,
        totalSupply: item.totalSupply ?? existing.totalSupply,
        supplySharePct: item.supplySharePct ?? existing.supplySharePct,
        remainingTokenAmount: item.remainingTokenAmount ?? existing.remainingTokenAmount,
        remainingSupplyPct: item.remainingSupplyPct ?? existing.remainingSupplyPct,
        preTradeTokenAmount: item.preTradeTokenAmount ?? existing.preTradeTokenAmount,
        postTradeTokenAmount: item.postTradeTokenAmount ?? existing.postTradeTokenAmount,
        soldPortionPct: item.soldPortionPct ?? existing.soldPortionPct,
        isSignificantDump: item.isSignificantDump ?? existing.isSignificantDump,
        coinBuyCount: item.coinBuyCount ?? existing.coinBuyCount,
        isEarlyBuy: item.isEarlyBuy ?? existing.isEarlyBuy,
        entryStage: item.entryStage ?? existing.entryStage,
      });
    }
  }

  const chronological = Array.from(deduped.values()).sort(
    (a, b) => (Date.parse(a.timestamp) || 0) - (Date.parse(b.timestamp) || 0)
  );
  const buyCounts = new Map<string, number>();

  const annotated = chronological.map((item) => {
    if (item.tradeSide !== 'buy') return item;
    const tokenKey = (item.coinMint || item.coinSymbol || '').trim().toLowerCase();
    if (!tokenKey) return item;
    const mapKey = `${item.walletAddress.toLowerCase()}::${tokenKey}`;
    const nextSeq = (buyCounts.get(mapKey) ?? 0) + 1;
    buyCounts.set(mapKey, nextSeq);

    const buyCount =
      typeof item.coinBuyCount === 'number' && item.coinBuyCount >= 1
        ? Math.max(item.coinBuyCount, nextSeq)
        : nextSeq;
    const isEarlyBuy = buyCount <= 3;
    return {
      ...item,
      coinBuyCount: buyCount,
      isEarlyBuy,
      entryStage: (isEarlyBuy ? 'early' : 'past_early') as 'early' | 'past_early',
    };
  });

  return annotated.sort(
    (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0)
  );
}

export const WhaleWatcherList: React.FC<WhaleWatcherListProps> = ({
  followedWhales,
  onFollowWhale,
  onPatchFollowedWhale,
  onDeleteFollowedWhale,
  onSaveFollowedWhales,
  onImportFollowedWhales,
  onInspectMint,
  onNewActivitiesDetected,
  ownerWalletAddress,
  ownerProvider,
  ownerWalletChain,
}) => {
  const [walletInput, setWalletInput] = useState('');
  const [chainInput, setChainInput] = useState<string>('elysium');
  const [labelInput, setLabelInput] = useState('');
  const [quickTags, setQuickTags] = useState<string[]>([]);
  const [quickNotes, setQuickNotes] = useState('');
  const [showQuickMeta, setShowQuickMeta] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [savingVault, setSavingVault] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [showImportBox, setShowImportBox] = useState(false);
  const [importRawInput, setImportRawInput] = useState('');
  const [importingVault, setImportingVault] = useState(false);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedTagFilter, setSelectedTagFilter] = useState<string>('ALL');
  const [editingWhaleId, setEditingWhaleId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editTags, setEditTags] = useState<string[]>([]);
  const [editCustomTag, setEditCustomTag] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [liveActivities, setLiveActivities] = useState<FollowedWhaleLiveActivityItem[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(false);
  const [activitySideFilter, setActivitySideFilter] = useState<'all' | 'early' | 'buy' | 'sell'>('all');
  const [lastActivitySyncedAt, setLastActivitySyncedAt] = useState<string | null>(null);

  const [positionsByWallet, setPositionsByWallet] = useState<
    Record<
      string,
      {
        loading: boolean;
        error: string | null;
        data: WhaleLivePositionsResponse | null;
      }
    >
  >({});
  const [expandedPositions, setExpandedPositions] = useState<Record<string, boolean>>({});
  const [positionFilterByWallet, setPositionFilterByWallet] = useState<
    Record<string, 'all' | 'profit' | 'loss'>
  >({});

  const inFlightRef = useRef(false);
  const positionsInFlightRef = useRef<Set<string>>(new Set());
  const autoFetchedWalletsRef = useRef<Set<string>>(new Set());
  const seenActivityIdsRef = useRef<Set<string>>(new Set());
  const initialActivityBootRef = useRef(false);
  const onNewActivitiesRef = useRef(onNewActivitiesDetected);
  onNewActivitiesRef.current = onNewActivitiesDetected;

  const fetchWhalePositions = useCallback(
    async (walletAddress: string, forceRefresh = false, chainIdHint?: string) => {
      if (!walletAddress) return;
      if (positionsInFlightRef.current.has(walletAddress) && !forceRefresh) return;
      positionsInFlightRef.current.add(walletAddress);
      setPositionsByWallet((prev) => ({
        ...prev,
        [walletAddress]: {
          loading: true,
          error: null,
          data: prev[walletAddress]?.data ?? null,
        },
      }));
      const effectiveChain =
        chainIdHint || (isValidEvmAddress(walletAddress) ? 'elysium' : 'solana');
      try {
        const params = new URLSearchParams({ chain: effectiveChain });
        if (forceRefresh) params.set('refresh', '1');
        const res = await fetch(
          `/api/solana/whale/${encodeURIComponent(walletAddress)}/live-positions?${params.toString()}`
        );
        const json = (await res.json().catch(() => ({}))) as WhaleLivePositionsResponse & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(json.error || 'Failed to read whale PnL positions.');
        }
        setPositionsByWallet((prev) => ({
          ...prev,
          [walletAddress]: {
            loading: false,
            error: null,
            data: json,
          },
        }));
      } catch (err) {
        setPositionsByWallet((prev) => ({
          ...prev,
          [walletAddress]: {
            loading: false,
            error: err instanceof Error ? err.message : 'Failed to load whale PnL positions.',
            data: prev[walletAddress]?.data ?? null,
          },
        }));
      } finally {
        positionsInFlightRef.current.delete(walletAddress);
      }
    },
    []
  );

  useEffect(() => {
    const activeWallets = followedWhales.filter((w) => w.active).slice(0, 4);
    for (const fw of activeWallets) {
      if (!autoFetchedWalletsRef.current.has(fw.walletAddress)) {
        autoFetchedWalletsRef.current.add(fw.walletAddress);
        void fetchWhalePositions(fw.walletAddress, false, fw.chainId);
      }
    }
  }, [followedWhales, fetchWhalePositions]);

  const allAssignedTags = useMemo(() => {
    const map = new Map<string, string>();
    for (const fw of followedWhales) {
      for (const t of fw.tags ?? []) {
        const clean = t.trim();
        if (clean && !map.has(clean.toLowerCase())) {
          map.set(clean.toLowerCase(), clean);
        }
      }
    }
    return Array.from(map.values());
  }, [followedWhales]);

  const filteredFollowedWhales = useMemo(() => {
    if (selectedTagFilter === 'ALL') return followedWhales;
    const target = selectedTagFilter.toLowerCase();
    return followedWhales.filter((fw) =>
      (fw.tags ?? []).some((t) => t.toLowerCase() === target)
    );
  }, [followedWhales, selectedTagFilter]);

  useEffect(() => {
    if (
      selectedTagFilter !== 'ALL' &&
      !allAssignedTags.some((t) => t.toLowerCase() === selectedTagFilter.toLowerCase())
    ) {
      setSelectedTagFilter('ALL');
    }
  }, [allAssignedTags, selectedTagFilter]);

  const lastActivitySigRef = useRef<string>('');
  const activityRateLimitUntilRef = useRef(0);

  const fetchFollowActivity = useCallback(async (forceRefresh = false, silent = false) => {
    if (inFlightRef.current && !forceRefresh) return;
    if (!forceRefresh && Date.now() < activityRateLimitUntilRef.current) return;
    inFlightRef.current = true;
    if (forceRefresh) activityRateLimitUntilRef.current = 0;
    if (!silent) setLoadingActivity(true);
    try {
      const res = await fetch(
        `/api/whales/follow/activity${forceRefresh ? '?refresh=1' : ''}`,
        { credentials: 'same-origin', headers: getSessionAuthHeaders() }
      );
      if (res.status === 429) {
        activityRateLimitUntilRef.current = Date.now() + 30_000;
        return;
      }
      if (!res.ok) return;
      activityRateLimitUntilRef.current = 0;
      const data = (await res.json()) as {
        activities?: FollowedWhaleLiveActivityItem[];
        updatedAt?: string;
      };
      const items = data.activities ?? [];
      setLastActivitySyncedAt(data.updatedAt ?? new Date().toISOString());
      const nextSig = items
        .map(
          (i) =>
            `${i.id}:${i.timestamp}:${i.coinBuyCount ?? ''}:${i.entryStage ?? ''}`
        )
        .join('|');
      if (nextSig !== lastActivitySigRef.current) {
        lastActivitySigRef.current = nextSig;
        setLiveActivities(items);
      }

      if (!initialActivityBootRef.current) {
        for (const item of items) {
          seenActivityIdsRef.current.add(item.id);
        }
        initialActivityBootRef.current = true;
      } else {
        const newlyArrived = items.filter((item) => {
          if (seenActivityIdsRef.current.has(item.id)) return false;
          seenActivityIdsRef.current.add(item.id);
          return item.tradeSide === 'buy' || item.tradeSide === 'sell';
        });
        if (newlyArrived.length > 0 && onNewActivitiesRef.current) {
          onNewActivitiesRef.current(newlyArrived);
        }
      }
    } catch {
      // Non-blocking activity fetch
    } finally {
      inFlightRef.current = false;
      if (!silent) setLoadingActivity(false);
    }
  }, []);

  const followedWhalesKey = useMemo(
    () =>
      followedWhales
        .map((w) => `${w.id}:${w.walletAddress}:${w.active ? 1 : 0}`)
        .join('|'),
    [followedWhales]
  );

  useEffect(() => {
    void fetchFollowActivity(false, true);
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchFollowActivity(false, true);
    }, 10_000);
    return () => window.clearInterval(interval);
  }, [fetchFollowActivity, followedWhalesKey]);

  const toggleTagInList = (list: string[], tag: string): string[] => {
    const clean = tag.trim().slice(0, 32);
    if (!clean) return list;
    const exists = list.some((t) => t.toLowerCase() === clean.toLowerCase());
    if (exists) {
      return list.filter((t) => t.toLowerCase() !== clean.toLowerCase());
    }
    return list.length >= 8 ? list : [...list, clean];
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const addr = walletInput.trim();
    if (!addr) return;
    setAdding(true);
    setError(null);
    try {
      await onFollowWhale({
        walletAddress: addr,
        label: labelInput.trim() || undefined,
        chainId: isValidEvmAddress(addr) ? chainInput : 'solana',
        tags: quickTags.length > 0 ? quickTags : undefined,
        notes: quickNotes.trim() || undefined,
        autoTelegramNotify: true,
      });
      setWalletInput('');
      setLabelInput('');
      setQuickTags([]);
      setQuickNotes('');
      setShowQuickMeta(false);
      await fetchFollowActivity(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add whale wallet.');
    } finally {
      setAdding(false);
    }
  };

  const handleStartEdit = (fw: FollowedWhaleProfile) => {
    if (editingWhaleId === fw.id) {
      setEditingWhaleId(null);
      return;
    }
    setEditingWhaleId(fw.id);
    setEditLabel(fw.label);
    setEditTags(fw.tags ?? []);
    setEditCustomTag('');
    setEditNotes(fw.notes ?? '');
    setError(null);
  };

  const handleAddCustomEditTag = () => {
    const clean = editCustomTag.trim().slice(0, 32);
    if (!clean) return;
    setEditTags((prev) =>
      prev.some((t) => t.toLowerCase() === clean.toLowerCase()) || prev.length >= 8
        ? prev
        : [...prev, clean]
    );
    setEditCustomTag('');
  };

  const handleSaveEdit = async (fwId: string) => {
    setSavingEdit(true);
    setError(null);
    try {
      await onPatchFollowedWhale(fwId, {
        label: editLabel.trim() || undefined,
        tags: editTags,
        notes: editNotes.trim(),
      });
      setEditingWhaleId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save whale notes & tags.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSaveVaultClick = async () => {
    setSavingVault(true);
    setError(null);
    try {
      if (onSaveFollowedWhales) {
        const result = await onSaveFollowedWhales();
        setSavedNotice(
          `Saved (${result.savedCount} Whales) · ${new Date(result.savedAt).toLocaleTimeString('en-US')}`
        );
      } else {
        const res = await fetch('/api/whales/follow/save', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            ...getSessionAuthHeaders(),
          },
          body: JSON.stringify({ whales: followedWhales }),
        });
        if (!res.ok) throw new Error('Failed to save whale list.');
        const data = (await res.json()) as { savedCount?: number; savedAt?: string };
        setSavedNotice(
          `Saved (${data.savedCount ?? followedWhales.length} Whales) · ${new Date(
            data.savedAt ?? Date.now()
          ).toLocaleTimeString('en-US')}`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save whale list.');
    } finally {
      setSavingVault(false);
    }
  };

  const handleExportWhalesJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      count: followedWhales.length,
      whales: followedWhales,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `quenvora-followed-whales-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setSavedNotice(`JSON backup exported (${followedWhales.length} Whales)`);
  };

  const parseWhaleImportPayload = (
    rawText: string
  ): Array<string | Partial<FollowedWhaleProfile>> => {
    const trimmed = rawText.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      const parsed = JSON.parse(trimmed) as
        | Array<string | Partial<FollowedWhaleProfile>>
        | { whales?: Array<string | Partial<FollowedWhaleProfile>>; followedWhales?: Array<string | Partial<FollowedWhaleProfile>> };
      if (Array.isArray(parsed)) return parsed;
      if (Array.isArray(parsed.whales)) return parsed.whales;
      if (Array.isArray(parsed.followedWhales)) return parsed.followedWhales;
      return [];
    }
    return trimmed
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter((s) => isValidSupportedAddress(s));
  };

  const runImportWhales = async (rawText: string) => {
    setImportingVault(true);
    setError(null);
    try {
      const items = parseWhaleImportPayload(rawText);
      if (items.length === 0) {
        throw new Error('No valid Solana/EVM wallet addresses or JSON backup found.');
      }
      if (onImportFollowedWhales) {
        const res = await onImportFollowedWhales(items);
        setSavedNotice(
          `Restored +${res.importedCount} Whales (Total: ${res.totalCount} Whales)`
        );
      } else {
        const res = await fetch('/api/whales/follow/import', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            ...getSessionAuthHeaders(),
          },
          body: JSON.stringify({ whales: items }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          importedCount?: number;
          totalCount?: number;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || 'Failed to restore whale list.');
        setSavedNotice(
          `Restored +${data.importedCount ?? items.length} Whales (Total: ${data.totalCount ?? items.length} Whales)`
        );
      }
      setImportRawInput('');
      setShowImportBox(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore whale list.');
    } finally {
      setImportingVault(false);
    }
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      void runImportWhales(text);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const annotatedActivities = useMemo(() => {
    const seededFromWhales: FollowedWhaleLiveActivityItem[] = [];
    for (const fw of followedWhales) {
      for (const tx of fw.recentActivities ?? []) {
        seededFromWhales.push({
          ...tx,
          id: `${fw.walletAddress}:${tx.signature}`,
          walletId: fw.id,
          walletAddress: fw.walletAddress,
          walletLabel: fw.label,
          chainId: tx.chainId ?? fw.chainId,
        });
      }
    }
    return annotateActivitiesEarlyStatus([...seededFromWhales, ...liveActivities]);
  }, [followedWhales, liveActivities]);

  const latestActivityByWallet = useMemo(() => {
    const map = new Map<string, FollowedWhaleLiveActivityItem>();
    for (const act of annotatedActivities) {
      const key = act.walletAddress.toLowerCase();
      if (!map.has(key)) {
        map.set(key, act);
      }
    }
    return map;
  }, [annotatedActivities]);

  const activityCounts = useMemo(() => {
    let early = 0;
    let buy = 0;
    let sell = 0;
    for (const act of annotatedActivities) {
      if (act.tradeSide === 'buy') {
        buy += 1;
        if (getWhaleBuyEntryInfo(act).isEarly) {
          early += 1;
        }
      } else if (act.tradeSide === 'sell') {
        sell += 1;
      }
    }
    return {
      all: annotatedActivities.length,
      early,
      buy,
      sell,
    };
  }, [annotatedActivities]);

  const filteredActivities = useMemo(
    () =>
      annotatedActivities.filter((act) => {
        if (activitySideFilter === 'early') {
          return act.tradeSide === 'buy' && getWhaleBuyEntryInfo(act).isEarly;
        }
        if (activitySideFilter === 'buy') return act.tradeSide === 'buy';
        if (activitySideFilter === 'sell') return act.tradeSide === 'sell';
        return true;
      }),
    [annotatedActivities, activitySideFilter]
  );

  return (
    <section className="rounded-xl border border-slate-800 bg-[#0F1623] overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-800 p-4 sm:p-5 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <Activity className="h-4 w-4 text-emerald-400 shrink-0" />
            <h3 className="font-display text-base font-semibold text-slate-100">
              WhaleWatcherList · Monitored Whale Wallets ({followedWhales.length})
            </h3>
            {savedNotice && (
              <span className="font-mono text-[11px] font-medium text-emerald-400">
                · {savedNotice}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Your whale list stays saved across sessions. Every <span className="text-emerald-300 font-medium">BUY</span> or <span className="text-red-300 font-medium">SELL</span> transaction is logged with behavioral tags &amp; JSON backup.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={savingVault}
            onClick={() => void handleSaveVaultClick()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <BookmarkCheck className="h-3.5 w-3.5" />
            <span>{savingVault ? 'Saving...' : 'Save Whale List'}</span>
          </button>

          {followedWhales.length > 0 && (
            <button
              type="button"
              onClick={handleExportWhalesJson}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export JSON</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowImportBox((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              showImportBox
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Restore / Import</span>
          </button>

          {followedWhales.length > 0 && (
            <button
              type="button"
              disabled={loadingActivity}
              onClick={() => void fetchFollowActivity(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingActivity ? 'animate-spin' : ''}`} />
              <span>Check Live RPC</span>
            </button>
          )}
        </div>
      </div>

      {/* Owner Attribution Confirmation Strip (Per-Wallet Isolation Proof) */}
      <div
        className={`flex flex-col gap-1.5 border-b border-slate-800/80 px-4 sm:px-5 py-2.5 text-[11px] sm:flex-row sm:items-center sm:justify-between ${
          ownerWalletAddress ? 'bg-emerald-500/[0.06]' : 'bg-amber-500/[0.05]'
        }`}
      >
        {ownerWalletAddress ? (
          <>
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span className="font-semibold text-emerald-300">
                Verified Owner (Privately Isolated):
              </span>
              <span
                title={ownerWalletAddress}
                className="font-mono font-semibold text-slate-100"
              >
                {shortenAddress(ownerWalletAddress, 6)}
              </span>
              {(ownerProvider || ownerWalletChain) && (
                <span className="font-mono text-slate-400">
                  · {ownerProvider ? ownerProvider.toUpperCase() : 'Wallet'}
                  {ownerWalletChain ? ` (${ownerWalletChain.toUpperCase()})` : ''}
                </span>
              )}
            </div>
            <span className="font-mono text-[10px] text-emerald-300/85 shrink-0">
              {followedWhales.length} whales locked exclusively to your connected wallet
            </span>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <Wallet className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              <span className="font-semibold text-amber-300">Local Draft Mode (No Wallet Connected)</span>
              <span className="text-slate-400">
                · Connect a wallet to save &amp; bind your whale list privately to your account.
              </span>
            </div>
            <span className="font-mono text-[10px] text-amber-300/80 shrink-0">
              Draft separated from logged-in wallet accounts
            </span>
          </>
        )}
      </div>

      {showImportBox && (
        <div className="border-b border-slate-800 bg-[#0B111E] px-5 py-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-200">
              Restore / Import Whale Watchlist (JSON Backup or Solana / EVM Addresses)
            </span>
            <div className="flex items-center gap-2">
              <input
                ref={importFileInputRef}
                type="file"
                accept=".json,.txt,application/json,text/plain"
                onChange={handleImportFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={importingVault}
                onClick={() => importFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50"
              >
                <Upload className="h-3 w-3" />
                <span>Choose Backup File (.json)</span>
              </button>
              <button
                type="button"
                onClick={() => setShowImportBox(false)}
                aria-label="Close import panel"
                className="rounded p-1 text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <textarea
            rows={3}
            value={importRawInput}
            onChange={(e) => setImportRawInput(e.target.value)}
            placeholder="Paste Quenvora JSON export contents or Solana/EVM wallet addresses (0x...) separated by newlines or commas..."
            className="w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
          />
          <div className="flex justify-end">
            <button
              type="button"
              disabled={importingVault || importRawInput.trim().length < 32}
              onClick={() => void runImportWhales(importRawInput)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40 transition-colors"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{importingVault ? 'Restoring...' : 'Restore Whale List'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Quick Add Wallet Bar + Optional Tags/Notes */}
      <form
        onSubmit={(e) => void handleQuickAdd(e)}
        className="border-b border-slate-800/80 bg-[#090D16] px-5 py-3.5 space-y-2.5"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center min-w-0">
          <input
            type="text"
            value={walletInput}
            onChange={(e) => setWalletInput(e.target.value)}
            placeholder="Paste whale wallet address (Solana Base58 or EVM 0x...)..."
            className="flex-1 min-w-0 max-w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          {isValidEvmAddress(walletInput) && (
            <select
              aria-label="Select EVM wallet chain"
              value={chainInput}
              onChange={(e) => setChainInput(e.target.value)}
              className="w-full sm:w-auto max-w-full min-w-0 rounded-lg border border-cyan-500/40 bg-[#0F1623] px-2.5 py-1.5 font-mono text-xs text-cyan-200 focus:border-cyan-400 focus:outline-none"
            >
              {PUMPFUN_CHAIN_LIST.filter((c) => c.id !== 'all' && c.id !== 'solana').map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          )}
          <input
            type="text"
            value={labelInput}
            onChange={(e) => setLabelInput(e.target.value)}
            placeholder="Label (optional, e.g. Smart Whale A)"
            className="sm:w-52 rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setShowQuickMeta((v) => !v)}
            className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              showQuickMeta || quickTags.length > 0 || quickNotes.trim().length > 0
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-700 bg-[#0F1623] text-slate-300 hover:text-white'
            }`}
          >
            <Tag className="h-3.5 w-3.5" />
            <span>Tags &amp; Notes</span>
          </button>
          <button
            type="submit"
            disabled={adding || !isValidSupportedAddress(walletInput)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{adding ? 'Adding...' : 'Follow Wallet'}</span>
          </button>
        </div>

        {showQuickMeta && (
          <div className="rounded-lg border border-slate-800 bg-[#0F1623] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-400 mr-1">Behavior Tags:</span>
              {WHALE_BEHAVIOR_TAG_PRESETS.map((preset) => {
                const selected = quickTags.some((t) => t.toLowerCase() === preset.toLowerCase());
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setQuickTags((prev) => toggleTagInList(prev, preset))}
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                      selected
                        ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                        : 'border-slate-700 bg-[#090D16] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {selected ? `✓ ${preset}` : `+ ${preset}`}
                  </button>
                );
              })}
            </div>
            <input
              type="text"
              value={quickNotes}
              onChange={(e) => setQuickNotes(e.target.value.slice(0, 280))}
              placeholder="Custom whale behavior notes (e.g. Often snipes low-liq coins and takes quick +40% TP)"
              className="w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>
        )}
      </form>

      {error && (
        <div role="alert" className="border-b border-slate-800 bg-red-500/10 px-5 py-2.5 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Behavioral Tag Filter Strip */}
      {followedWhales.length > 0 && allAssignedTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-800/80 bg-[#0B111E] px-5 py-2.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 mr-1">
            <Tag className="h-3 w-3 text-cyan-400" />
            Behavior Filter:
          </span>
          <button
            type="button"
            onClick={() => setSelectedTagFilter('ALL')}
            className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
              selectedTagFilter === 'ALL'
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-700 bg-[#0F1623] text-slate-400 hover:text-slate-200'
            }`}
          >
            All ({followedWhales.length})
          </button>
          {allAssignedTags.map((tag) => {
            const count = followedWhales.filter((fw) =>
              (fw.tags ?? []).some((t) => t.toLowerCase() === tag.toLowerCase())
            ).length;
            const active = selectedTagFilter.toLowerCase() === tag.toLowerCase();
            return (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedTagFilter(active ? 'ALL' : tag)}
                className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                  active
                    ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                    : 'border-slate-700 bg-[#0F1623] text-slate-300 hover:border-cyan-500/40'
                }`}
              >
                {tag} ({count})
              </button>
            );
          })}
        </div>
      )}

      {/* Watched Whale List */}
      <div className="divide-y divide-slate-800/80">
        {followedWhales.length === 0 ? (
          <div className="px-5 py-10 text-center space-y-1.5">
            <Wallet className="mx-auto h-5 w-5 text-slate-500" />
            <p className="text-xs font-medium text-slate-300">
              No Whale Wallets in Your Watchlist Yet
            </p>
            <p className="text-xs text-slate-500">
              Click &ldquo;Follow Whale&rdquo; in WhaleLeaderboard above or paste a whale wallet address in the field above to track live buys/sells and save custom tags &amp; notes.
            </p>
          </div>
        ) : filteredFollowedWhales.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-400">
            No whales have the &ldquo;{selectedTagFilter}&rdquo; tag.
          </div>
        ) : (
          filteredFollowedWhales.map((fw) => {
            const isEditing = editingWhaleId === fw.id;
            const fwChainMeta = getPumpFunChainMeta(fw.chainId, fw.walletAddress);
            const fwExplorerLabel = getChainExplorerLabel(fw.chainId, fw.walletAddress);
            return (
              <div
                key={fw.id}
                className="px-5 py-4 space-y-3 hover:bg-slate-800/20 transition-colors"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          fw.active ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                        title={fw.active ? '24/7 Monitoring Active' : 'Monitoring Paused'}
                      >
                        <Activity className="h-3.5 w-3.5 shrink-0" />
                        <span>{fw.active ? 'Active' : 'Paused'}</span>
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${fwChainMeta.badgeClass}`}
                      >
                        {fwChainMeta.shortLabel}
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="font-semibold text-slate-100">{fw.label}</span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="font-mono text-slate-300">
                        {shortenAddress(fw.walletAddress, 6)}
                      </span>
                      {fw.autoTelegramNotify && (
                        <>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] text-sky-400">
                            Telegram 24/7 Active
                          </span>
                        </>
                      )}
                      {fw.lastCheckedAt && (
                        <>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            Checked {new Date(fw.lastCheckedAt).toLocaleTimeString('en-US')}
                          </span>
                        </>
                      )}
                      {fw.ownerWalletAddress && fw.ownerWalletAddress !== 'guest' && (
                        <>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span
                            title={`Saved privately for owner ${fw.ownerWalletAddress}`}
                            className="font-mono text-[10px] text-emerald-400/90"
                          >
                            Owner {shortenAddress(fw.ownerWalletAddress, 4)}
                          </span>
                        </>
                      )}
                    </div>

                    {((fw.tags && fw.tags.length > 0) || fw.notes) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {(fw.tags ?? []).map((tag) => (
                          <span
                            key={tag}
                            className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-cyan-200"
                          >
                            {tag}
                          </span>
                        ))}
                        {fw.notes && (
                          <span className="text-[11px] text-amber-200/90 bg-amber-500/10 border border-amber-500/25 rounded px-2 py-0.5">
                            Note: {fw.notes}
                          </span>
                        )}
                      </div>
                    )}

                    {(() => {
                      const latestAct = latestActivityByWallet.get(fw.walletAddress.toLowerCase());
                      const latestEntry = latestAct ? getWhaleBuyEntryInfo(latestAct) : null;
                      return (
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <p className="font-mono text-xs text-slate-300 truncate">
                            {fw.lastActivitySummary
                              ? `Latest activity: ${fw.lastActivitySummary}`
                              : `Monitoring upcoming token buys/sells on ${fwChainMeta.label}...`}
                          </p>
                          {latestEntry?.isEarly && (
                            <span className="inline-flex items-center gap-1 rounded border border-emerald-400/60 bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-200 shrink-0">
                              <Zap className="h-2.5 w-2.5 text-emerald-300" />
                              EARLY · Buy #{latestEntry.buyCount ?? 1}/3
                            </span>
                          )}
                          {latestEntry?.isPastEarly && (
                            <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300 shrink-0">
                              <Clock className="h-2.5 w-2.5" />
                              PAST EARLY · Buy #{latestEntry.buyCount ?? 4}+ (Late)
                            </span>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const isOpen = Boolean(expandedPositions[fw.walletAddress]);
                        setExpandedPositions((prev) => ({
                          ...prev,
                          [fw.walletAddress]: !isOpen,
                        }));
                        if (!positionsByWallet[fw.walletAddress]?.data) {
                          void fetchWhalePositions(fw.walletAddress, false, fw.chainId);
                        }
                      }}
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        expandedPositions[fw.walletAddress]
                          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:border-emerald-500/40 hover:text-emerald-300'
                      }`}
                    >
                      <BarChart2 className="h-3 w-3" />
                      <span>
                        {expandedPositions[fw.walletAddress] ? 'Close PnL (%)' : 'Positions & PnL (%)'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleStartEdit(fw)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        isEditing
                          ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                          : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:border-cyan-500/40 hover:text-cyan-200'
                      }`}
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>{isEditing ? 'Close Editor' : 'Tags & Notes'}</span>
                    </button>

                    <a
                      href={buildChainExplorerAccountUrl(fw.walletAddress, fw.chainId)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-[11px] text-slate-300 hover:text-white transition-colors"
                    >
                      <span>{fwExplorerLabel}</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>

                    <button
                      type="button"
                      onClick={() =>
                        void onPatchFollowedWhale(fw.id, {
                          autoTelegramNotify: !fw.autoTelegramNotify,
                        })
                      }
                      title={
                        fw.autoTelegramNotify
                          ? 'Telegram Alerts Active (click to disable)'
                          : 'Telegram Alerts Off (click to enable)'
                      }
                      className={`rounded-md border p-1.5 transition-colors ${
                        fw.autoTelegramNotify
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-700 bg-slate-800 text-slate-400'
                      }`}
                    >
                      {fw.autoTelegramNotify ? (
                        <Bell className="h-3.5 w-3.5" />
                      ) : (
                        <BellOff className="h-3.5 w-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => void onPatchFollowedWhale(fw.id, { active: !fw.active })}
                      title={fw.active ? 'Pause Monitoring' : 'Resume Monitoring'}
                      className="rounded-md border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white transition-colors"
                    >
                      {fw.active ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => void onDeleteFollowedWhale(fw.id)}
                      title="Remove Wallet from Watchlist"
                      aria-label={`Remove ${fw.label} from watchlist`}
                      className="inline-flex items-center gap-1 rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-medium text-red-300 hover:bg-red-500/20 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>

                {/* Live Per-Coin Whale Holding & Profit/Loss (%) Summary */}
                {(() => {
                  const posState = positionsByWallet[fw.walletAddress];
                  const posData = posState?.data;
                  const isExpanded = Boolean(expandedPositions[fw.walletAddress]);
                  const posFilter = positionFilterByWallet[fw.walletAddress] ?? 'all';

                  if (!posState && !isExpanded) return null;

                  if (posState?.loading && !posData) {
                    return (
                      <div className="rounded-lg border border-slate-800 bg-[#090D16] px-3.5 py-2.5 text-[11px] font-mono text-slate-400 flex items-center gap-2">
                        <RefreshCw className="h-3 w-3 animate-spin text-emerald-400" />
                        <span>Calculating held token positions &amp; whale profit/loss %...</span>
                      </div>
                    );
                  }

                  if (posState?.error && !posData) {
                    return (
                      <div className="rounded-lg border border-red-500/25 bg-red-500/5 px-3.5 py-2 text-[11px] text-red-300 flex items-center justify-between gap-2">
                        <span>{posState.error}</span>
                        <button
                          type="button"
                          onClick={() => void fetchWhalePositions(fw.walletAddress, true, fw.chainId)}
                          className="font-medium underline hover:text-white shrink-0"
                        >
                          Retry
                        </button>
                      </div>
                    );
                  }

                  if (!posData) return null;

                  const allPositions = posData.positions ?? [];
                  const visiblePositions = allPositions.filter((p) => {
                    if (posFilter === 'profit') return p.status === 'profit';
                    if (posFilter === 'loss') return p.status === 'loss';
                    return true;
                  });
                  const previewPositions = allPositions.slice(0, 3);

                  return (
                    <div className="rounded-lg border border-slate-800/90 bg-[#090D16] p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-slate-200">
                            Whale Token Positions ({allPositions.length})
                          </span>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] text-emerald-400 tabular-nums font-semibold">
                            {posData.winningCount} Profit
                          </span>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] text-red-400 tabular-nums font-semibold">
                            {posData.losingCount} Loss
                          </span>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span
                            className={`font-mono text-[11px] tabular-nums font-semibold ${
                              posData.totalUnrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            Unrealized {posData.totalUnrealizedPnlUsd >= 0 ? '+' : '-'}
                            {formatCompactUsd(Math.abs(posData.totalUnrealizedPnlUsd))}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={posState?.loading}
                            onClick={() => void fetchWhalePositions(fw.walletAddress, true, fw.chainId)}
                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0F1623] px-2 py-1 text-[11px] text-slate-300 hover:text-white disabled:opacity-50"
                          >
                            <RefreshCw className={`h-3 w-3 ${posState?.loading ? 'animate-spin' : ''}`} />
                            <span>Refresh PnL</span>
                          </button>
                          {allPositions.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedPositions((prev) => ({
                                  ...prev,
                                  [fw.walletAddress]: !isExpanded,
                                }))
                              }
                              className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:text-white"
                            >
                              {isExpanded
                                ? 'Collapse'
                                : `All Tokens (${allPositions.length})`}
                            </button>
                          )}
                        </div>
                      </div>

                      {allPositions.length === 0 ? (
                        <p className="text-[11px] text-slate-500">
                          No active non-native token positions or recent swap history on this wallet yet.
                        </p>
                      ) : !isExpanded ? (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          {previewPositions.map((pos, idx) => {
                            const pct = getEffectivePositionPct(pos);
                            const pnlUsd = getEffectivePositionUsd(pos);
                            const isWin = pos.status === 'profit';
                            const isLoss = pos.status === 'loss';
                            return (
                              <div
                                key={`${pos.mint.toLowerCase()}-${idx}`}
                                className={`flex items-center justify-between gap-2 rounded-md border bg-[#0F1623] px-2.5 py-2 text-[11px] font-mono tabular-nums ${
                                  isWin
                                    ? 'border-emerald-500/25'
                                    : isLoss
                                    ? 'border-red-500/25'
                                    : 'border-slate-800'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-semibold text-slate-100 truncate">
                                      {pos.symbol}
                                    </span>
                                    <span className="text-[10px] text-slate-500">
                                      {pos.holdingStatus === 'exited'
                                        ? 'Exited'
                                        : pos.holdingStatus === 'partial_tp'
                                        ? 'Partial TP'
                                        : 'Holding'}
                                    </span>
                                  </div>
                                  <p className="text-[10px] text-slate-400">
                                    {pos.currentHoldingValueUsd > 0
                                      ? `Hold ${formatCompactUsd(pos.currentHoldingValueUsd)}`
                                      : `Spot ${formatPrice(pos.currentPriceUsd)}`}
                                  </p>
                                </div>

                                <div className="text-right shrink-0">
                                  <span
                                    className={`inline-flex items-center gap-0.5 font-bold ${
                                      isWin
                                        ? 'text-emerald-400'
                                        : isLoss
                                        ? 'text-red-400'
                                        : 'text-slate-300'
                                    }`}
                                  >
                                    {isWin ? (
                                      <TrendingUp className="h-3 w-3 shrink-0" />
                                    ) : isLoss ? (
                                      <TrendingDown className="h-3 w-3 shrink-0" />
                                    ) : null}
                                    <span>
                                      {isWin ? 'PROFIT ' : isLoss ? 'LOSS ' : ''}
                                      {pct !== null ? formatSignedPct(pct) : '—'}
                                    </span>
                                  </span>
                                  {Math.abs(pnlUsd) >= 0.01 && (
                                    <p
                                      className={`text-[10px] ${
                                        pnlUsd >= 0 ? 'text-emerald-400/80' : 'text-red-400/80'
                                      }`}
                                    >
                                      {pnlUsd >= 0 ? '+' : '-'}
                                      {formatCompactUsd(Math.abs(pnlUsd))}
                                    </p>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-[#0F1623] p-0.5 font-mono text-[10px]">
                              {(
                                [
                                  { id: 'all', label: `All (${allPositions.length})` },
                                  { id: 'profit', label: `Profit (${posData.winningCount})` },
                                  { id: 'loss', label: `Loss (${posData.losingCount})` },
                                ] as const
                              ).map((tab) => (
                                <button
                                  key={tab.id}
                                  type="button"
                                  onClick={() =>
                                    setPositionFilterByWallet((prev) => ({
                                      ...prev,
                                      [fw.walletAddress]: tab.id,
                                    }))
                                  }
                                  className={`rounded px-2 py-0.5 transition-colors ${
                                    posFilter === tab.id
                                      ? 'bg-slate-800 text-slate-100 font-semibold'
                                      : 'text-slate-400 hover:text-slate-200'
                                  }`}
                                >
                                  {tab.label}
                                </button>
                              ))}
                            </div>
                            <span className="font-mono text-[10px] text-slate-500">
                              Scanned {posData.scannedTxCount} recent txs ·{' '}
                              {isValidEvmAddress(fw.walletAddress)
                                ? fwChainMeta.label
                                : `Balance ${posData.solBalance.toFixed(2)} SOL`}
                            </span>
                          </div>

                          <div className="divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-[#0F1623]">
                            {visiblePositions.map((pos, idx) => {
                              const pct = getEffectivePositionPct(pos);
                              const pnlUsd = getEffectivePositionUsd(pos);
                              const isWin = pos.status === 'profit';
                              const isLoss = pos.status === 'loss';
                              return (
                                <div
                                  key={`${pos.mint.toLowerCase()}-${idx}`}
                                  className="flex flex-col gap-2 px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                                >
                                  <div className="space-y-0.5 min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-semibold text-slate-100">
                                        {pos.symbol}
                                      </span>
                                      <span className="text-[11px] text-slate-400 truncate max-w-[200px]">
                                        {pos.name}
                                      </span>
                                      <span className="text-slate-600" aria-hidden="true">·</span>
                                      <span
                                        className={`font-mono text-[10px] font-semibold ${
                                          pos.holdingStatus === 'holding'
                                            ? 'text-cyan-300'
                                            : pos.holdingStatus === 'partial_tp'
                                            ? 'text-amber-300'
                                            : 'text-slate-400'
                                        }`}
                                      >
                                        {pos.holdingStatus === 'holding'
                                          ? 'Still Holding'
                                          : pos.holdingStatus === 'partial_tp'
                                          ? 'Partial TP'
                                          : 'Exited'}
                                      </span>
                                      <span className="text-slate-600" aria-hidden="true">·</span>
                                      <span className="font-mono text-[10px] text-slate-500">
                                        {pos.pnlBasisSource === 'onchain_cost_basis'
                                          ? 'Basis: On-Chain Entry'
                                          : 'Basis: Est. 24h'}
                                      </span>
                                    </div>
                                    <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                                      {pos.avgBuyPriceUsd
                                        ? `Avg Buy ${formatPrice(pos.avgBuyPriceUsd)} -> Spot ${formatPrice(
                                            pos.currentPriceUsd
                                          )}`
                                        : `Spot Price ${formatPrice(pos.currentPriceUsd)}`}
                                      {' · '}
                                      {pos.currentHoldingTokens > 0
                                        ? `Hold ${pos.currentHoldingTokens.toLocaleString('en-US', {
                                            maximumFractionDigits: 2,
                                          })} (${formatCompactUsd(pos.currentHoldingValueUsd)})`
                                        : `Total Sold ${formatCompactUsd(pos.totalSoldUsd)}`}
                                    </p>
                                  </div>

                                  <div className="flex items-center justify-between gap-3 sm:justify-end shrink-0">
                                    <div className="text-right font-mono tabular-nums">
                                      <p
                                        className={`inline-flex items-center gap-1 text-xs font-bold ${
                                          isWin
                                            ? 'text-emerald-400'
                                            : isLoss
                                            ? 'text-red-400'
                                            : 'text-slate-300'
                                        }`}
                                      >
                                        {isWin ? (
                                          <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                                        ) : isLoss ? (
                                          <TrendingDown className="h-3.5 w-3.5 shrink-0" />
                                        ) : null}
                                        <span>
                                          {isWin ? 'PROFIT ' : isLoss ? 'LOSS ' : 'EVEN '}
                                          {pct !== null ? formatSignedPct(pct) : '—'}
                                        </span>
                                      </p>
                                      <p
                                        className={`text-[11px] ${
                                          pnlUsd > 0
                                            ? 'text-emerald-400/80'
                                            : pnlUsd < 0
                                            ? 'text-red-400/80'
                                            : 'text-slate-500'
                                        }`}
                                      >
                                        {pnlUsd >= 0 ? '+' : '-'}
                                        {formatCompactUsd(Math.abs(pnlUsd))}
                                      </p>
                                    </div>

                                    {onInspectMint && (
                                      <button
                                        type="button"
                                        onClick={() => onInspectMint(pos.mint)}
                                        className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-medium text-cyan-300 hover:border-cyan-500/50 whitespace-nowrap"
                                      >
                                        Check Token
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {isEditing && (
                  <div className="rounded-lg border border-cyan-500/30 bg-[#090D16] p-3.5 space-y-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-slate-400">
                          Wallet Name / Label
                        </label>
                        <input
                          type="text"
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          placeholder="Whale label..."
                          className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-slate-400">
                          Add Custom Behavior Tag
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={editCustomTag}
                            onChange={(e) => setEditCustomTag(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddCustomEditTag();
                              }
                            }}
                            placeholder="e.g. Pumpfun Sniper"
                            className="flex-1 rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={handleAddCustomEditTag}
                            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:text-white"
                          >
                            + Tag
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-medium text-slate-400">
                        Select Whale Behavior Presets (max 8 tags):
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {WHALE_BEHAVIOR_TAG_PRESETS.map((preset) => {
                          const selected = editTags.some(
                            (t) => t.toLowerCase() === preset.toLowerCase()
                          );
                          return (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setEditTags((prev) => toggleTagInList(prev, preset))}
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

                      {editTags.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[10px] text-slate-500">Active tags:</span>
                          {editTags.map((tag) => (
                            <span
                              key={tag}
                              className="inline-flex items-center gap-1 rounded border border-cyan-500/45 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200"
                            >
                              {tag}
                              <button
                                type="button"
                                aria-label={`Remove tag ${tag}`}
                                onClick={() =>
                                  setEditTags((prev) => prev.filter((t) => t !== tag))
                                }
                                className="text-cyan-300 hover:text-white"
                              >
                                <X className="h-2.5 w-2.5" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium text-slate-400">
                        Custom Whale Notes
                      </label>
                      <textarea
                        rows={2}
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value.slice(0, 280))}
                        placeholder="Record this whale's trading style (e.g. Always scales in at support, holds 2-4 days before taking profit)..."
                        className="w-full rounded-lg border border-slate-700 bg-[#0F1623] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingWhaleId(null)}
                        className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingEdit}
                        onClick={() => void handleSaveEdit(fw.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>{savingEdit ? 'Saving...' : 'Save Notes & Tags'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Live Followed Whale Buy / Sell Coin Activity Feed */}
      {followedWhales.length > 0 && (
        <div className="border-t border-slate-800 bg-[#090D16] p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-xs font-semibold text-slate-200">
                  Followed Whale Buy &amp; Sell Activity Log ({filteredActivities.length})
                </h4>
                <span className="inline-flex items-center gap-1.5 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>LIVE · 5s Auto-RPC</span>
                </span>
                {lastActivitySyncedAt && (
                  <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                    Synced {new Date(lastActivitySyncedAt).toLocaleTimeString('en-US')}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Real-time multi-chain RPC alerts (Solana &amp; EVM) ·{' '}
                <span className="text-emerald-300 font-semibold">EARLY ENTRY</span> = up to 3rd whale buy on that coin (#1–#3);{' '}
                <span className="text-amber-300 font-medium">4th+ buy</span> is marked <span className="text-amber-300 font-medium">PAST EARLY (Late)</span>.
              </p>
            </div>

            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#0F1623] p-1">
              {(
                [
                  { id: 'all', label: `All (${activityCounts.all})` },
                  { id: 'early', label: `Early ≤3 Buys (${activityCounts.early})` },
                  { id: 'buy', label: `All Buys (${activityCounts.buy})` },
                  { id: 'sell', label: `Sell Alerts (${activityCounts.sell})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActivitySideFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                    activitySideFilter === tab.id
                      ? tab.id === 'early'
                        ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/50'
                        : tab.id === 'sell'
                        ? 'bg-red-500/20 text-red-200 border border-red-400/40'
                        : 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredActivities.length === 0 ? (
            <p className="text-xs text-slate-500">
              {loadingActivity
                ? 'Checking latest whale wallet transactions via RPC...'
                : activitySideFilter === 'early'
                ? 'No early-stage whale buys (1st–3rd buy on a coin) detected in the current window yet.'
                : 'No token buy/sell transactions recorded for this filter yet. Click "Check Live RPC" or wait for the 5-second auto-sync.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-800/80 rounded-lg border border-slate-800/90 bg-[#0F1623]">
              {filteredActivities.slice(0, 20).map((act) => {
                const isBuy = act.tradeSide === 'buy';
                const isSell = act.tradeSide === 'sell';
                const actChain = getPumpFunChainMeta(act.chainId, act.walletAddress);
                const entryInfo = getWhaleBuyEntryInfo(act);
                return (
                  <div
                    key={act.id}
                    className={`flex flex-col gap-2 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between transition-colors ${
                      entryInfo.isEarly
                        ? 'border-l-2 border-l-emerald-400 bg-emerald-500/[0.08]'
                        : isSell
                        ? 'border-l-2 border-l-red-400 bg-red-500/5'
                        : entryInfo.isPastEarly
                        ? 'border-l-2 border-l-amber-500/60 bg-amber-500/[0.03]'
                        : ''
                    }`}
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        {isBuy ? (
                          <ArrowUpRight className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        ) : isSell ? (
                          <AlertTriangle className="h-3.5 w-3.5 text-red-400 shrink-0" />
                        ) : (
                          <Activity className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        )}
                        <span
                          className={`rounded border px-1 py-0.5 font-mono text-[9px] font-semibold ${actChain.badgeClass}`}
                        >
                          {actChain.shortLabel}
                        </span>
                        <span
                          className={`font-mono font-semibold ${
                            isBuy
                              ? 'text-emerald-400'
                              : isSell
                              ? 'text-red-400'
                              : 'text-slate-300'
                          }`}
                        >
                          {isSell ? `SELL ALERT · ${act.actionLabel}` : act.actionLabel}
                        </span>
                        {entryInfo.isEarly && (
                          <span className="inline-flex items-center gap-1 rounded border border-emerald-400/70 bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.22)]">
                            <Zap className="h-3 w-3 text-emerald-300" />
                            <span>EARLY ENTRY · Buy #{entryInfo.buyCount ?? 1}/3</span>
                          </span>
                        )}
                        {entryInfo.isPastEarly && (
                          <span className="inline-flex items-center gap-1 rounded border border-amber-500/45 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                            <Clock className="h-3 w-3" />
                            <span>PAST EARLY · Buy #{entryInfo.buyCount ?? 4} (Late)</span>
                          </span>
                        )}
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span className="font-medium text-slate-200">{act.walletLabel}</span>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span className="font-mono text-slate-400">
                          {shortenAddress(act.walletAddress, 4)}
                        </span>
                      </div>
                      {(() => {
                        const fmtPct = (v?: number) => {
                          if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return null;
                          if (v === 0) return '0%';
                          if (v < 0.0001) return '<0.0001%';
                          if (v < 0.01) return `${v.toFixed(4)}%`;
                          if (v < 1) return `${v.toFixed(3)}%`;
                          return `${v.toFixed(2)}%`;
                        };
                        const fmtExact = (v?: number) => {
                          if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return null;
                          if (v === 0) return '0';
                          return v.toLocaleString('en-US', {
                            maximumFractionDigits: v >= 1000 ? 2 : v >= 1 ? 4 : 6,
                          });
                        };
                        const cleanName =
                          act.coinName && act.coinName !== 'SPL Token' && !act.coinName.includes('...')
                            ? act.coinName
                            : null;
                        const pctBoughtOrSold = fmtPct(act.supplySharePct);
                        const remBal = act.remainingTokenAmount ?? act.postTradeTokenAmount;
                        const remPct = fmtPct(act.remainingSupplyPct);
                        const remExact = fmtExact(remBal);
                        const txExact = fmtExact(act.tokenAmount);
                        return (
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] tabular-nums">
                            {cleanName && (
                              <span className="font-sans font-medium text-slate-200 max-w-[260px] truncate inline-block align-bottom">
                                {cleanName}{' '}
                                {act.coinSymbol && cleanName.toLowerCase() !== act.coinSymbol.toLowerCase() && (
                                  <span className="font-mono text-slate-400">({act.coinSymbol})</span>
                                )}
                              </span>
                            )}
                            {pctBoughtOrSold && (
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                  isBuy
                                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                                    : isSell
                                    ? 'border-red-500/40 bg-red-500/10 text-red-300'
                                    : 'border-slate-700 bg-slate-800/60 text-slate-300'
                                }`}
                              >
                                {isBuy ? 'Bought' : isSell ? 'Sold' : 'Moved'} {pctBoughtOrSold} supply
                              </span>
                            )}
                            {txExact && act.tokenAmount && act.tokenAmount > 0 && (
                              <span className="text-[10px] text-slate-300">
                                {isBuy ? '+' : isSell ? '-' : ''}{txExact} {act.coinSymbol || ''}
                              </span>
                            )}
                            {isSell && remExact !== null && (
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                  (typeof remBal === 'number' && remBal <= 0.000001) ||
                                  (typeof act.soldPortionPct === 'number' && act.soldPortionPct >= 99.5)
                                    ? 'border-red-500/50 bg-red-500/15 text-red-200'
                                    : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                                }`}
                              >
                                {(typeof remBal === 'number' && remBal <= 0.000001) ||
                                (typeof act.soldPortionPct === 'number' && act.soldPortionPct >= 99.5)
                                  ? `100% EXIT · Sisa 0% supply (0 ${act.coinSymbol || ''})`
                                  : `Sisa: ${
                                      remPct
                                        ? `${remPct} supply`
                                        : typeof act.soldPortionPct === 'number'
                                        ? `${Math.max(0, 100 - act.soldPortionPct).toFixed(1)}% pos`
                                        : 'Held'
                                    } (${remExact} ${act.coinSymbol || ''})`}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                      {entryInfo.isEarly && (
                        <p className="text-[11px] text-emerald-300/90">
                          Early whale accumulation window — buy #{entryInfo.buyCount ?? 1} of 3 max early entries on {act.coinName || act.coinSymbol || 'this token'}.
                        </p>
                      )}
                      {entryInfo.isPastEarly && (
                        <p className="text-[11px] text-amber-300/80">
                          Whale has already bought {act.coinName || act.coinSymbol || 'this token'} {entryInfo.buyCount ?? '4+'} times (&gt;3 buys) — early entry window has passed.
                        </p>
                      )}
                      {isSell && (
                        <p className="text-[11px] text-red-300/90">
                          Whale is selling — watch for downward pressure, delay entry or evaluate taking profit to stay protected.
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums shrink-0">
                      {typeof act.estimatedUsd === 'number' && act.estimatedUsd >= 1 && (
                        <span className="text-slate-200 font-semibold">
                          ≈ ${Math.round(act.estimatedUsd).toLocaleString('en-US')}
                        </span>
                      )}
                      {(!isValidEvmAddress(act.walletAddress) || act.solDelta !== 0) && (
                        <span className={act.solDelta >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                          {act.solDelta >= 0 ? '+' : ''}
                          {act.solDelta.toFixed(4)} {actChain.nativeSymbol}
                        </span>
                      )}
                      {act.coinMint && onInspectMint && (
                        <button
                          type="button"
                          onClick={() => onInspectMint(act.coinMint as string)}
                          className="rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-500/20"
                        >
                          Scan
                        </button>
                      )}
                      <span className="text-slate-500">
                        {new Date(act.timestamp).toLocaleTimeString('en-US')}
                      </span>
                      <a
                        href={act.explorerUrl || buildChainExplorerTxUrl(act.signature, act.chainId)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
                      >
                        <span>Tx</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
