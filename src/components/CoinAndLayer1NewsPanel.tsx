import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AtSign,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Flame,
  Globe,
  MessageSquare,
  Newspaper,
  RefreshCw,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react';
import type {
  CoinAndLayer1NewsResponse,
  CoinNewsFeedItem,
  Layer1InterestSummary,
  NewsFeedPageResponse,
  NewsStreamEventPayload,
  NewsSyncResponse,
  XCryptoSourceAccountMeta,
} from '../types/solana';
import { formatCompactUsd, formatPrice, formatSignedPct } from '../utils/solanaWallet';
import { shouldUseRealtimeSseStream } from '../utils/staticApiFallback';

const FIVE_MIN_MS = 5 * 60_000;
const RATE_LIMIT_BACKOFF_MS = 30_000;
const ARCHIVE_PAGE_SIZE = 60;
const QUICK_COIN_PRESETS = ['BTC', 'ETH', 'SOL', 'XRP', 'SUI', 'BNB', 'HYPE', 'WIF', 'PEPE'] as const;

interface CoinAndLayer1NewsPanelProps {
  symbol: string;
  name?: string;
  mint?: string;
  chainId?: string;
  compact?: boolean;
  defaultTab?: 'coin' | 'allcoins' | 'layer1';
}

function getSentimentBadgeClass(sentiment: 'Bullish' | 'Bearish' | 'Neutral'): string {
  switch (sentiment) {
    case 'Bullish':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
    case 'Bearish':
      return 'border-red-500/40 bg-red-500/15 text-red-300';
    default:
      return 'border-amber-500/40 bg-amber-500/15 text-amber-200';
  }
}

function getPlatformBadgeClass(platform: CoinNewsFeedItem['platform']): string {
  switch (platform) {
    case 'X (Twitter)':
      return 'border-sky-500/40 bg-sky-500/15 text-sky-300';
    case 'Developer Updates':
      return 'border-violet-500/40 bg-violet-500/15 text-violet-300';
    case 'Google News':
      return 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300';
    default:
      return 'border-slate-700 bg-slate-800/80 text-slate-300';
  }
}

function getXCategoryBadgeClass(cat?: CoinNewsFeedItem['sourceCategory']): string {
  switch (cat) {
    case 'X News Wire':
      return 'border-sky-500/35 bg-sky-500/10 text-sky-200';
    case 'X On-Chain & Whale':
      return 'border-amber-500/35 bg-amber-500/10 text-amber-200';
    case 'X Community & Ecosystem':
      return 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200';
    case 'Developer Updates':
      return 'border-violet-500/35 bg-violet-500/10 text-violet-200';
    default:
      return 'border-slate-700 bg-slate-800/70 text-slate-300';
  }
}

function getInterestBarColor(score: number): string {
  if (score >= 72) return 'bg-emerald-500';
  if (score >= 52) return 'bg-sky-500';
  if (score >= 35) return 'bg-amber-500';
  return 'bg-slate-500';
}

function formatShortTimestamp(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Just now';
  return new Date(ts).toLocaleString('en-US', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const CoinAndLayer1NewsPanel: React.FC<CoinAndLayer1NewsPanelProps> = ({
  symbol,
  name,
  mint,
  chainId,
  compact = false,
  defaultTab = 'coin',
}) => {
  const propSymbol = (symbol || 'SOL').trim().toUpperCase();
  const propName = (name || propSymbol).trim();

  const [queryTarget, setQueryTarget] = useState<{
    symbol: string;
    name: string;
    mint?: string;
    chainId?: string;
  }>({
    symbol: propSymbol,
    name: propName,
    mint,
    chainId,
  });

  useEffect(() => {
    setQueryTarget({
      symbol: propSymbol,
      name: propName,
      mint,
      chainId,
    });
  }, [propSymbol, propName, mint, chainId]);

  const [coinSearchInput, setCoinSearchInput] = useState('');
  const [articleKeyword, setArticleKeyword] = useState('');
  const [expandAllSummaries, setExpandAllSummaries] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [activeTab, setActiveTab] = useState<'coin' | 'allcoins' | 'layer1'>(defaultTab);
  const [platformFilter, setPlatformFilter] = useState<
    'ALL' | 'X (Twitter)' | 'Developer Updates' | 'Google News' | 'Crypto Media'
  >('ALL');
  const [selectedXHandle, setSelectedXHandle] = useState<string>('ALL');
  const [selectedXCategory, setSelectedXCategory] = useState<
    'ALL' | 'X News Wire' | 'X On-Chain & Whale' | 'X Community & Ecosystem'
  >('ALL');
  const [selectedAllCoinsTicker, setSelectedAllCoinsTicker] = useState<string>('ALL');
  const [selectedL1Filter, setSelectedL1Filter] = useState<string>('ALL');
  const [data, setData] = useState<CoinAndLayer1NewsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncingX, setSyncingX] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [streamConnected, setStreamConnected] = useState(false);
  const [liveDeltaStats, setLiveDeltaStats] = useState<{
    archiveSize: number;
    totalXPosts: number;
    totalDevUpdates: number;
    sourcesCount: number;
  } | null>(null);
  const [streamIncomingItems, setStreamIncomingItems] = useState<CoinNewsFeedItem[]>([]);
  const [archivedExtraItems, setArchivedExtraItems] = useState<CoinNewsFeedItem[]>([]);
  const [archiveTotalMatches, setArchiveTotalMatches] = useState<number | null>(null);
  const [archiveHasMore, setArchiveHasMore] = useState(false);
  const [archiveNextOffset, setArchiveNextOffset] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [coinVisibleCount, setCoinVisibleCount] = useState(compact ? 24 : 40);
  const [l1VisibleCount, setL1VisibleCount] = useState(compact ? 24 : 48);
  const requestSeqRef = useRef(0);
  const rateLimitUntilRef = useRef(0);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  const cleanSymbol = queryTarget.symbol;
  const cleanName = queryTarget.name;

  const fetchNews = useCallback(
    async (forceRefresh = false) => {
      if (!forceRefresh && Date.now() < rateLimitUntilRef.current) return;
      const seq = ++requestSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          symbol: cleanSymbol,
          name: cleanName,
        });
        if (queryTarget.mint) params.set('mint', queryTarget.mint);
        if (queryTarget.chainId) params.set('chainId', queryTarget.chainId);
        if (forceRefresh) params.set('refresh', '1');

        const res = await fetch(`/api/news/coin-and-l1?${params.toString()}`);
        if (res.status === 429) {
          rateLimitUntilRef.current = Date.now() + RATE_LIMIT_BACKOFF_MS;
          throw new Error('Rate limit reached briefly. Pausing auto-refresh for 30s.');
        }
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || 'Failed to load X & Google news.');
        }
        const json = (await res.json()) as CoinAndLayer1NewsResponse;
        if (seq !== requestSeqRef.current) return;
        setData(json);
        setArchivedExtraItems([]);
        setArchiveTotalMatches(json.allCoinsWire?.totalCollected ?? null);
        setArchiveHasMore(Boolean(json.allCoinsWire?.hasMore));
        setArchiveNextOffset(
          json.allCoinsWire?.nextOffset ?? json.allCoinsWire?.items?.length ?? null
        );
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load coin & X news right now.'
        );
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [cleanSymbol, cleanName, queryTarget.mint, queryTarget.chainId]
  );

  const handleLoadMoreArchive = useCallback(
    async (loadBatchSize = ARCHIVE_PAGE_SIZE, resetOffset = false) => {
      if ((!resetOffset && loadingMore) || Date.now() < rateLimitUntilRef.current) return;
      const offsetToUse = resetOffset
        ? 0
        : archiveNextOffset ??
          ((data?.allCoinsWire?.items?.length ?? 0) + archivedExtraItems.length);
      setLoadingMore(true);
      try {
        const params = new URLSearchParams({
          scope: 'all',
          offset: String(offsetToUse),
          limit: String(loadBatchSize),
        });
        if (platformFilter !== 'ALL') params.set('platform', platformFilter);
        if (selectedXCategory !== 'ALL') params.set('category', selectedXCategory);
        if (selectedXHandle !== 'ALL') params.set('handle', selectedXHandle);
        if (selectedAllCoinsTicker !== 'ALL') params.set('symbol', selectedAllCoinsTicker);
        if (articleKeyword.trim()) params.set('q', articleKeyword.trim());

        const res = await fetch(`/api/news/feed?${params.toString()}`);
        if (res.status === 429) {
          rateLimitUntilRef.current = Date.now() + RATE_LIMIT_BACKOFF_MS;
          return;
        }
        if (!res.ok) return;
        const page = (await res.json()) as NewsFeedPageResponse;
        setArchivedExtraItems((prev) => {
          const baseList = resetOffset ? [] : [...(data?.allCoinsWire?.items ?? []), ...prev];
          const seen = new Set<string>(baseList.map((i) => `${i.title}|${i.url}`));
          const next = resetOffset ? [] : [...prev];
          for (const it of page.items) {
            const k = `${it.title}|${it.url}`;
            if (!seen.has(k)) {
              seen.add(k);
              next.push(it);
            }
          }
          return next;
        });
        setArchiveTotalMatches(page.total);
        setArchiveHasMore(page.hasMore);
        setArchiveNextOffset(page.nextOffset);
      } catch {
        // Keep current loaded items intact if pagination request fails transiently
      } finally {
        setLoadingMore(false);
      }
    },
    [
      loadingMore,
      archiveNextOffset,
      data?.allCoinsWire?.items,
      archivedExtraItems.length,
      platformFilter,
      selectedXCategory,
      selectedXHandle,
      selectedAllCoinsTicker,
      articleKeyword,
    ]
  );

  // Query full archive from offset 0 whenever filters change on All-Coins X Feed
  useEffect(() => {
    if (activeTab !== 'allcoins' || !data) return;
    const hasFilter =
      platformFilter !== 'ALL' ||
      selectedXCategory !== 'ALL' ||
      selectedXHandle !== 'ALL' ||
      selectedAllCoinsTicker !== 'ALL' ||
      articleKeyword.trim().length > 0;
    if (!hasFilter) {
      setArchivedExtraItems([]);
      setArchiveTotalMatches(data.allCoinsWire?.totalCollected ?? null);
      setArchiveHasMore(Boolean(data.allCoinsWire?.hasMore));
      setArchiveNextOffset(
        data.allCoinsWire?.nextOffset ?? data.allCoinsWire?.items?.length ?? null
      );
      return;
    }
    const timer = window.setTimeout(() => {
      void handleLoadMoreArchive(120, true);
    }, 260);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeTab,
    platformFilter,
    selectedXCategory,
    selectedXHandle,
    selectedAllCoinsTicker,
    articleKeyword,
  ]);

  const handleSyncMoreX = useCallback(async () => {
    if (syncingX || loading) return;
    if (Date.now() < rateLimitUntilRef.current) {
      setSyncNotice('Cooldown active — retry in a few seconds.');
      return;
    }
    setSyncingX(true);
    setSyncNotice(null);
    setError(null);
    try {
      const res = await fetch('/api/news/sync', { method: 'POST' });
      if (res.status === 429) {
        rateLimitUntilRef.current = Date.now() + RATE_LIMIT_BACKOFF_MS;
        setSyncNotice('Rate limited briefly; pausing sync for 30s.');
        return;
      }
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || 'Failed to sync X sources.');
      }
      const syncJson = (await res.json()) as NewsSyncResponse;
      setSyncNotice(
        syncJson.addedCount > 0
          ? `+${syncJson.addedCount} new X & crypto posts added (Archive: ${syncJson.archiveSize} total)`
          : `All X sources synced · Archive: ${syncJson.archiveSize} posts`
      );
      await fetchNews(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sync X news right now.');
    } finally {
      setSyncingX(false);
    }
  }, [syncingX, loading, fetchNews]);

  useEffect(() => {
    void fetchNews(false);
    const intervalId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void fetchNews(false);
    }, FIVE_MIN_MS);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [fetchNews]);

  // Auto-load next archive page when scrolling near bottom of All-Coins X Feed
  useEffect(() => {
    if (activeTab !== 'allcoins' || !archiveHasMore || loadingMore || loading) return;
    const node = loadMoreSentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void handleLoadMoreArchive(ARCHIVE_PAGE_SIZE);
        }
      },
      { rootMargin: '240px' }
    );
    obs.observe(node);
    return () => obs.disconnect();
  }, [activeTab, archiveHasMore, loadingMore, loading, handleLoadMoreArchive]);

  // Real-time Server-Sent Events (SSE) subscription for incoming X posts & developer updates
  useEffect(() => {
    if (typeof EventSource === 'undefined' || !shouldUseRealtimeSseStream()) return;
    const params = new URLSearchParams({ scope: 'all', symbol: cleanSymbol });
    const es = new EventSource(`/api/news/stream?${params.toString()}`);

    const handleInit = (ev: MessageEvent<string>) => {
      try {
        const payload = JSON.parse(ev.data) as NewsStreamEventPayload;
        setStreamConnected(true);
        setLiveDeltaStats({
          archiveSize: payload.archiveSize,
          totalXPosts: payload.totalXPosts,
          totalDevUpdates: payload.totalDevUpdates,
          sourcesCount: payload.sourcesCount,
        });
      } catch {
        // Ignore malformed event
      }
    };

    const handleDelta = (ev: MessageEvent<string>) => {
      try {
        const payload = JSON.parse(ev.data) as NewsStreamEventPayload;
        setStreamConnected(true);
        setLiveDeltaStats({
          archiveSize: payload.archiveSize,
          totalXPosts: payload.totalXPosts,
          totalDevUpdates: payload.totalDevUpdates,
          sourcesCount: payload.sourcesCount,
        });
        if (Array.isArray(payload.items) && payload.items.length > 0) {
          setStreamIncomingItems((prev) => {
            const seen = new Set(prev.map((i) => `${i.title}|${i.url}`));
            const merged = [...payload.items!.filter((i) => {
              const k = `${i.title}|${i.url}`;
              if (seen.has(k)) return false;
              seen.add(k);
              return true;
            }), ...prev];
            return merged.slice(0, 120);
          });
        }
      } catch {
        // Ignore malformed delta
      }
    };

    es.addEventListener('stream:init', handleInit as EventListener);
    es.addEventListener('news:delta', handleDelta as EventListener);
    es.onopen = () => setStreamConnected(true);
    es.onerror = () => setStreamConnected(false);

    return () => {
      es.close();
      setStreamConnected(false);
    };
  }, [cleanSymbol]);

  const handleSelectCustomCoin = (symRaw: string, customName?: string) => {
    const clean = symRaw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!clean) return;
    setActiveTab('coin');
    setExpandedIds({});
    setQueryTarget({
      symbol: clean,
      name: customName?.trim() || clean,
      mint: clean === propSymbol ? mint : undefined,
      chainId: clean === propSymbol ? chainId : undefined,
    });
  };

  const handleSearchCoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!coinSearchInput.trim()) return;
    handleSelectCustomCoin(coinSearchInput);
    setCoinSearchInput('');
  };

  const toggleItemExpanded = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const kwLower = articleKeyword.trim().toLowerCase();

  const coinItems = useMemo(() => {
    const items = Array.isArray(data?.coin?.items) ? data.coin.items : [];
    return items.filter((item) => {
      if (platformFilter !== 'ALL' && item.platform !== platformFilter) return false;
      if (kwLower) {
        const hay = `${item.title} ${item.summary} ${item.fullSummary ?? ''} ${item.sourceName} ${
          item.sourceHandle ?? ''
        } ${item.priceImpactNote ?? ''} ${(item.matchedCoins ?? []).join(' ')}`.toLowerCase();
        if (!hay.includes(kwLower)) return false;
      }
      return true;
    });
  }, [data?.coin?.items, platformFilter, kwLower]);

  const xAccountsList = useMemo<XCryptoSourceAccountMeta[]>(
    () => (Array.isArray(data?.allCoinsWire?.xAccounts) ? data.allCoinsWire.xAccounts : []),
    [data?.allCoinsWire?.xAccounts]
  );

  const coinsCovered = useMemo(
    () => (Array.isArray(data?.allCoinsWire?.coinsCovered) ? data.allCoinsWire.coinsCovered : []),
    [data?.allCoinsWire?.coinsCovered]
  );

  const allCoinsRawItems = useMemo(() => {
    const base =
      Array.isArray(data?.allCoinsWire?.items) && data.allCoinsWire.items.length > 0
        ? data.allCoinsWire.items
        : Array.isArray(data?.layer1?.items)
        ? data.layer1.items
        : [];
    if (archivedExtraItems.length === 0 && streamIncomingItems.length === 0) return base;
    const seen = new Set<string>();
    const merged: CoinNewsFeedItem[] = [];
    for (const it of [...streamIncomingItems, ...base, ...archivedExtraItems]) {
      const k = `${it.title}|${it.url}`;
      if (seen.has(k)) continue;
      seen.add(k);
      merged.push(it);
    }
    return merged;
  }, [data?.allCoinsWire?.items, data?.layer1?.items, archivedExtraItems, streamIncomingItems]);

  const platformCounts = useMemo(() => {
    const source =
      activeTab === 'coin'
        ? data?.coin?.items ?? []
        : activeTab === 'layer1'
        ? data?.layer1?.items ?? []
        : allCoinsRawItems;
    return {
      all: source.length,
      x: source.filter((i) => i.platform === 'X (Twitter)').length,
      dev: source.filter((i) => i.platform === 'Developer Updates').length,
      media: source.filter((i) => i.platform === 'Crypto Media').length,
      google: source.filter((i) => i.platform === 'Google News').length,
    };
  }, [activeTab, data?.coin?.items, data?.layer1?.items, allCoinsRawItems]);

  const allCoinsItems = useMemo(() => {
    return allCoinsRawItems.filter((item) => {
      if (platformFilter !== 'ALL' && item.platform !== platformFilter) return false;
      if (selectedXCategory !== 'ALL' && item.sourceCategory !== selectedXCategory) return false;
      if (selectedXHandle !== 'ALL') {
        const handleMatch =
          item.sourceHandle?.toLowerCase() === selectedXHandle.toLowerCase() ||
          item.sourceName.toLowerCase().includes(selectedXHandle.toLowerCase());
        if (!handleMatch) return false;
      }
      if (selectedAllCoinsTicker !== 'ALL') {
        const hasTicker =
          item.coinSymbol.toUpperCase() === selectedAllCoinsTicker ||
          item.matchedCoins?.includes(selectedAllCoinsTicker) ||
          new RegExp(`\\b${selectedAllCoinsTicker}\\b`, 'i').test(`${item.title} ${item.summary}`);
        if (!hasTicker) return false;
      }
      if (kwLower) {
        const hay = `${item.coinSymbol} ${item.title} ${item.summary} ${
          item.fullSummary ?? ''
        } ${item.sourceName} ${item.sourceHandle ?? ''} ${(item.matchedCoins ?? []).join(
          ' '
        )}`.toLowerCase();
        if (!hay.includes(kwLower)) return false;
      }
      return true;
    });
  }, [
    allCoinsRawItems,
    platformFilter,
    selectedXCategory,
    selectedXHandle,
    selectedAllCoinsTicker,
    kwLower,
  ]);

  const layer1Coins = useMemo(
    () => (Array.isArray(data?.layer1?.coins) ? data.layer1.coins : []),
    [data?.layer1?.coins]
  );

  const layer1Items = useMemo(() => {
    const items = Array.isArray(data?.layer1?.items) ? data.layer1.items : [];
    return items.filter((item) => {
      if (
        selectedL1Filter !== 'ALL' &&
        item.coinSymbol.toUpperCase() !== selectedL1Filter &&
        !item.matchedCoins?.includes(selectedL1Filter)
      ) {
        return false;
      }
      if (platformFilter !== 'ALL' && item.platform !== platformFilter) {
        return false;
      }
      if (kwLower) {
        const hay = `${item.coinSymbol} ${item.title} ${item.summary} ${
          item.fullSummary ?? ''
        } ${item.sourceName} ${item.sourceHandle ?? ''}`.toLowerCase();
        if (!hay.includes(kwLower)) return false;
      }
      return true;
    });
  }, [data?.layer1?.items, selectedL1Filter, platformFilter, kwLower]);

  const updatedLabel = useMemo(() => {
    if (!data?.updatedAt) return 'Awaiting sync';
    const ts = Date.parse(data.updatedAt);
    return Number.isFinite(ts)
      ? new Date(ts).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
      : 'Just now';
  }, [data?.updatedAt]);

  const nextUpdateLabel = useMemo(() => {
    if (!data?.nextUpdateAt) return 'In 5m';
    const ts = Date.parse(data.nextUpdateAt);
    return Number.isFinite(ts)
      ? new Date(ts).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
      : 'In 5m';
  }, [data?.nextUpdateAt]);

  const coinData = data?.coin;
  const fearGreed = data?.layer1?.fearGreedIndex ?? null;
  const mkt = coinData?.marketContext;

  const renderNewsCard = (item: CoinNewsFeedItem, showCoinBadge: boolean) => {
    const isExpanded = expandAllSummaries || Boolean(expandedIds[item.id]);
    const displayText = isExpanded ? item.fullSummary || item.summary : item.summary;
    const hasDetails =
      Boolean(item.keyPoints && item.keyPoints.length > 0) ||
      Boolean(item.priceImpactNote) ||
      Boolean(item.fullSummary && item.fullSummary.length > item.summary.length + 20) ||
      item.summary.length > 180;
    const tagCoins = (
      item.matchedCoins && item.matchedCoins.length > 0
        ? item.matchedCoins
        : item.coinSymbol && item.coinSymbol !== 'CRYPTO' && item.coinSymbol !== 'L1'
        ? [item.coinSymbol]
        : []
    ).slice(0, 4);

    return (
      <article
        key={item.id}
        className="flex min-w-0 flex-col justify-between gap-2.5 overflow-hidden rounded-lg border border-slate-800 bg-[#090D16] p-3.5 hover:border-sky-500/40 transition-colors"
      >
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {showCoinBadge &&
                tagCoins.map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    translate="no"
                    onClick={() => handleSelectCustomCoin(sym)}
                    title={`Open full analysis & catalysts for ${sym}`}
                    className="notranslate rounded border border-slate-700 bg-slate-800/90 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-100 hover:border-sky-500/60 hover:text-sky-200 transition-colors"
                  >
                    ${sym}
                  </button>
                ))}
              {!showCoinBadge && item.coinSymbol !== cleanSymbol && (
                <span
                  translate="no"
                  className="notranslate rounded border border-slate-700 bg-slate-800/90 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-100"
                >
                  {item.coinSymbol}
                </span>
              )}
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${getPlatformBadgeClass(
                  item.platform
                )}`}
              >
                {item.platform}
              </span>
              {item.sourceCategory && item.platform === 'X (Twitter)' && (
                <span
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${getXCategoryBadgeClass(
                    item.sourceCategory
                  )}`}
                >
                  {item.sourceCategory}
                </span>
              )}
            </div>
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${getSentimentBadgeClass(
                item.sentiment
              )}`}
            >
              {item.sentiment}
            </span>
          </div>

          <h4 className="text-xs sm:text-[13px] font-semibold text-slate-100 leading-snug">
            {item.title}
          </h4>

          {displayText && (
            <p
              className={`text-[11px] sm:text-xs leading-relaxed text-slate-300 ${
                !isExpanded && compact ? 'line-clamp-4' : ''
              }`}
            >
              {displayText}
            </p>
          )}

          {!showCoinBadge && tagCoins.length > 1 && (
            <div className="flex flex-wrap items-center gap-1 pt-0.5">
              <span className="font-mono text-[10px] text-slate-500">Related coins:</span>
              {tagCoins.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => handleSelectCustomCoin(sym)}
                  className="rounded border border-slate-800 bg-[#0F1623] px-1.5 py-0.5 font-mono text-[10px] text-sky-300 hover:border-sky-500/50 transition-colors"
                >
                  ${sym}
                </button>
              ))}
            </div>
          )}

          {isExpanded && item.keyPoints && item.keyPoints.length > 0 && (
            <div className="rounded-md border border-slate-800/90 bg-[#0F1623] p-2.5 space-y-1">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-wide text-sky-300">
                Key News Takeaways
              </p>
              <ul className="list-disc pl-4 space-y-1 text-[11px] leading-relaxed text-slate-300">
                {item.keyPoints.map((kp, idx) => (
                  <li key={idx}>{kp}</li>
                ))}
              </ul>
            </div>
          )}

          {isExpanded && item.priceImpactNote && (
            <div className="rounded-md border border-emerald-500/25 bg-emerald-500/5 px-2.5 py-1.5 text-[11px] leading-relaxed text-emerald-200">
              <span className="font-semibold text-emerald-300">Price Impact: </span>
              {item.priceImpactNote}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2 font-mono text-[10px] text-slate-400 tabular-nums">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
            {item.xProfileUrl && item.sourceHandle ? (
              <a
                href={item.xProfileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="truncate max-w-[200px] font-semibold text-sky-300 hover:text-sky-200 hover:underline"
                title={`Open X profile ${item.sourceHandle}`}
              >
                {item.sourceName}
              </a>
            ) : (
              <span className="truncate max-w-[220px] font-medium text-slate-300">{item.sourceName}</span>
            )}
            <span className="shrink-0 whitespace-nowrap text-slate-500">
              {formatShortTimestamp(item.publishedAt)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasDetails && (
              <button
                type="button"
                onClick={() => toggleItemExpanded(item.id)}
                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0F1623] px-2 py-0.5 text-[10px] font-medium text-sky-300 hover:border-sky-500/50 hover:text-sky-200 transition-colors whitespace-nowrap"
              >
                {isExpanded ? (
                  <>
                    <span>Collapse</span>
                    <ChevronUp className="h-3 w-3 shrink-0" />
                  </>
                ) : (
                  <>
                    <span>Full Summary</span>
                    <ChevronDown className="h-3 w-3 shrink-0" />
                  </>
                )}
              </button>
            )}
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded border border-slate-700/80 bg-[#0F1623] px-2 py-0.5 text-[10px] font-medium text-slate-200 hover:border-sky-500/40 hover:text-sky-300 transition-colors whitespace-nowrap"
            >
              <span>
                {item.platform === 'X (Twitter)'
                  ? 'Open Post'
                  : item.platform === 'Developer Updates'
                  ? 'Release'
                  : 'Source'}
              </span>
              <ExternalLink className="h-2.5 w-2.5 shrink-0" />
            </a>
          </div>
        </div>
      </article>
    );
  };

  return (
    <section
      className={`min-w-0 overflow-hidden rounded-xl border border-slate-800 bg-[#0F1623] ${
        compact ? 'p-3.5 space-y-3' : 'p-5 space-y-4'
      }`}
    >
      {/* Header — always stacks cleanly in compact sidebars to prevent cramped vertical text */}
      <div
        className={`flex flex-col gap-2.5 border-b border-slate-800 pb-3 ${
          compact ? '' : 'lg:flex-row lg:items-start lg:justify-between'
        }`}
      >
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-start gap-2 min-w-0">
            <Newspaper className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
            <h3
              className={`font-display font-semibold text-slate-100 leading-snug text-balance min-w-0 ${
                compact ? 'text-[13px]' : 'text-sm sm:text-base'
              }`}
            >
              Full X News Wire &amp; Dev Updates · {cleanSymbol}
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] leading-snug text-slate-400 tabular-nums">
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span
                className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                  streamConnected ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
                aria-hidden="true"
              />
              <span className={streamConnected ? 'text-emerald-300' : 'text-amber-300'}>
                {streamConnected ? 'Live' : 'Syncing'}
              </span>
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <Clock className="h-3 w-3 text-emerald-400 shrink-0" />
              <span>5m cache</span>
            </span>
            <span className="whitespace-nowrap">Updated {updatedLabel}</span>
            <span className="whitespace-nowrap">Next {nextUpdateLabel}</span>
            {((liveDeltaStats?.archiveSize ?? data?.archiveMeta?.archiveSize ?? data?.allCoinsWire?.archiveSize) ?? 0) > 0 && (
              <span className="whitespace-nowrap text-emerald-300">
                Archive {liveDeltaStats?.archiveSize ?? data?.archiveMeta?.archiveSize ?? data?.allCoinsWire?.archiveSize}
              </span>
            )}
            {((liveDeltaStats?.totalXPosts ?? data?.archiveMeta?.totalXPosts ?? data?.allCoinsWire?.totalXPosts) ?? 0) > 0 && (
              <span className="whitespace-nowrap text-sky-300">
                {liveDeltaStats?.totalXPosts ?? data?.archiveMeta?.totalXPosts ?? data?.allCoinsWire?.totalXPosts} X posts
              </span>
            )}
            {((liveDeltaStats?.totalDevUpdates ?? data?.archiveMeta?.totalDevUpdates ?? data?.allCoinsWire?.totalDevUpdates) ?? 0) > 0 && (
              <span className="whitespace-nowrap text-violet-300">
                {liveDeltaStats?.totalDevUpdates ?? data?.archiveMeta?.totalDevUpdates ?? data?.allCoinsWire?.totalDevUpdates} dev updates
              </span>
            )}
            {((liveDeltaStats?.sourcesCount ?? data?.archiveMeta?.sourcesCount ?? data?.allCoinsWire?.sourcesCount) ?? 0) > 0 && (
              <span className="whitespace-nowrap text-slate-300">
                {liveDeltaStats?.sourcesCount ?? data?.archiveMeta?.sourcesCount ?? data?.allCoinsWire?.sourcesCount} sources
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={syncingX || loading}
            onClick={() => void handleSyncMoreX()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-200 hover:border-sky-400/60 hover:bg-sky-500/25 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <AtSign className={`h-3.5 w-3.5 ${syncingX ? 'animate-pulse text-sky-300' : ''}`} />
            <span>{syncingX ? 'Syncing X...' : 'Sync More X'}</span>
          </button>

          <button
            type="button"
            disabled={loading || syncingX}
            onClick={() => void fetchNews(true)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-[#090D16] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500/50 hover:text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-sky-400' : ''}`} />
            <span>{loading ? 'Loading...' : 'Refresh News'}</span>
          </button>
        </div>
      </div>

      {syncNotice && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-[11px] text-sky-200">
          <span className="min-w-0 flex-1">{syncNotice}</span>
          <button
            type="button"
            onClick={() => setSyncNotice(null)}
            className="text-sky-300 hover:text-white text-[10px] font-mono shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Quick Any-Coin Lookup Bar */}
      <div
        className={`flex flex-col gap-2 rounded-lg border border-slate-800/90 bg-[#090D16] p-2.5 ${
          compact ? '' : 'md:flex-row md:items-center md:justify-between'
        }`}
      >
        <form onSubmit={handleSearchCoinSubmit} className="flex flex-1 items-center gap-1.5 min-w-0">
          <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <input
            type="text"
            value={coinSearchInput}
            onChange={(e) => setCoinSearchInput(e.target.value)}
            placeholder="Search X news & price catalysts for any coin (BTC, ETH, SUI, HYPE, ONDO, WIF, TAO)..."
            className="w-full min-w-0 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!coinSearchInput.trim() || loading}
            className="rounded-md border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            Check Coin
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-1">
          {QUICK_COIN_PRESETS.slice(0, compact ? 5 : 9).map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => handleSelectCustomCoin(preset)}
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors whitespace-nowrap ${
                cleanSymbol === preset && activeTab === 'coin'
                  ? 'border-sky-500/60 bg-sky-500/20 text-sky-200'
                  : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:border-slate-700 hover:text-slate-200'
              }`}
            >
              {preset}
            </button>
          ))}
        </div>
      </div>

      {/* Primary View Switcher & Source Filter */}
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1">
          <button
            type="button"
            onClick={() => setActiveTab('coin')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors text-left ${
              activeTab === 'coin'
                ? 'bg-slate-800 text-slate-50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Coin <span translate="no" className="notranslate">{cleanSymbol}</span>{' '}
            <span translate="no" className="notranslate tabular-nums">({data?.coin?.items?.length ?? 0})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('allcoins')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors text-left ${
              activeTab === 'allcoins'
                ? 'bg-sky-500/20 text-sky-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <AtSign className="h-3 w-3 text-sky-400 shrink-0" />
            <span>
              All-Coins X Feed{' '}
              <span translate="no" className="notranslate tabular-nums">({allCoinsRawItems.length})</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('layer1')}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors text-left ${
              activeTab === 'layer1'
                ? 'bg-slate-800 text-slate-50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            L1 Pulse <span translate="no" className="notranslate tabular-nums">({layer1Coins.length || 12})</span>
          </button>
        </div>

        <div className="flex max-w-full flex-wrap items-center gap-2">
          <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1">
            {(
              [
                { id: 'ALL', label: 'All', count: platformCounts.all },
                { id: 'X (Twitter)', label: 'X Only', count: platformCounts.x },
                { id: 'Developer Updates', label: 'Dev Updates', count: platformCounts.dev },
                { id: 'Crypto Media', label: 'Media', count: platformCounts.media },
                { id: 'Google News', label: 'Google', count: platformCounts.google },
              ] as const
            ).map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => setPlatformFilter(src.id)}
                className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors tabular-nums whitespace-nowrap ${
                  platformFilter === src.id
                    ? src.id === 'Developer Updates'
                      ? 'bg-violet-500/25 text-violet-200'
                      : 'bg-sky-500/20 text-sky-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {src.label} ({src.count})
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setExpandAllSummaries((prev) => !prev)}
            className={`max-w-full rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors text-center ${
              expandAllSummaries
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                : 'border-slate-800 bg-[#090D16] text-slate-300 hover:border-slate-700'
            }`}
          >
            {expandAllSummaries ? 'Collapse All' : 'Expand All Summaries'}
          </button>
        </div>
      </div>

      {/* Article Topic Keyword Filter */}
      <div className="flex items-center gap-2 rounded-lg border border-slate-800/80 bg-[#090D16] px-2.5 py-1.5">
        <Search className="h-3.5 w-3.5 shrink-0 text-slate-500" />
        <input
          type="text"
          value={articleKeyword}
          onChange={(e) => setArticleKeyword(e.target.value)}
          placeholder="Filter news content & X accounts (e.g., @WatcherGuru, @Lookonchain, ETF, whale, mainnet, listing)..."
          className="w-full min-w-0 bg-transparent text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none"
        />
        {articleKeyword && (
          <button
            type="button"
            onClick={() => setArticleKeyword('')}
            className="text-[11px] text-slate-400 hover:text-slate-200 whitespace-nowrap"
          >
            Reset
          </button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchNews(true)}
            className="rounded border border-red-400/40 px-2 py-1 text-[11px] font-semibold text-red-100 hover:bg-red-500/20 whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {data?.warning && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          {data.warning}
        </div>
      )}

      {loading && !data ? (
        <div className="space-y-2.5">
          <div className="h-24 w-full rounded-lg border border-slate-800 bg-[#090D16] animate-pulse" />
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="h-32 rounded-lg border border-slate-800 bg-[#090D16] animate-pulse" />
            <div className="h-32 rounded-lg border border-slate-800 bg-[#090D16] animate-pulse" />
          </div>
        </div>
      ) : activeTab === 'coin' ? (
        <div className="space-y-3">
          {/* Why Moving / Price Catalyst Block */}
          {coinData && (
            <div className="rounded-lg border border-emerald-500/30 bg-[#090D16] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Zap className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span className="font-display text-xs sm:text-sm font-bold text-slate-100">
                    Why is {coinData.symbol} Moving? · Catalyst Summary
                  </span>
                  <span
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${getSentimentBadgeClass(
                      coinData.sentiment
                    )}`}
                  >
                    {coinData.sentiment}
                  </span>
                </div>
                <span className="font-mono text-xs font-bold text-slate-100 tabular-nums">
                  Interest {Math.round(coinData.interestScore)}/100 ({coinData.interestLabel})
                </span>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-sm bg-slate-800">
                <div
                  className={`h-full transition-all duration-300 ${getInterestBarColor(
                    coinData.interestScore
                  )}`}
                  style={{
                    width: `${Math.min(100, Math.max(4, Math.round(coinData.interestScore)))}%`,
                  }}
                />
              </div>

              {/* Live Market Snapshot Strip */}
              {mkt && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-slate-800/90 bg-[#0F1623] px-2.5 py-1.5 font-mono text-[11px] tabular-nums text-slate-300">
                  {typeof mkt.priceUsd === 'number' && mkt.priceUsd > 0 && (
                    <span>
                      Price: <strong className="text-slate-100">{formatPrice(mkt.priceUsd)}</strong>
                    </span>
                  )}
                  {typeof mkt.priceChange1h === 'number' && (
                    <span>
                      1H:{' '}
                      <strong
                        className={mkt.priceChange1h >= 0 ? 'text-emerald-400' : 'text-red-400'}
                      >
                        {formatSignedPct(mkt.priceChange1h)}
                      </strong>
                    </span>
                  )}
                  {typeof mkt.priceChange24h === 'number' && (
                    <span>
                      24H:{' '}
                      <strong
                        className={mkt.priceChange24h >= 0 ? 'text-emerald-400' : 'text-red-400'}
                      >
                        {formatSignedPct(mkt.priceChange24h)}
                      </strong>
                    </span>
                  )}
                  {typeof mkt.volume24h === 'number' && mkt.volume24h > 0 && (
                    <span>24H Vol: {formatCompactUsd(mkt.volume24h)}</span>
                  )}
                  {typeof mkt.buyRatio1h === 'number' && (
                    <span>
                      1H Buy:{' '}
                      <strong
                        className={mkt.buyRatio1h >= 55 ? 'text-emerald-300' : 'text-slate-200'}
                      >
                        {mkt.buyRatio1h}%
                      </strong>
                    </span>
                  )}
                  {mkt.chainLabel && <span className="text-sky-300">{mkt.chainLabel}</span>}
                </div>
              )}

              {coinData.whyMovingSummary && (
                <p className="text-xs leading-relaxed text-slate-200">
                  {coinData.whyMovingSummary}
                </p>
              )}

              {coinData.catalysts && coinData.catalysts.length > 0 && (
                <div className="rounded-md border border-slate-800/80 bg-[#0F1623] p-2.5 space-y-1.5">
                  <p className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-emerald-300">
                    <Sparkles className="h-3 w-3 shrink-0" />
                    <span>Primary Catalysts</span>
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-[11px] leading-relaxed text-slate-300">
                    {coinData.catalysts.map((cat, idx) => (
                      <li key={idx}>{cat}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className={`grid gap-2.5 ${compact ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2'}`}>
                <div className="rounded-md border border-slate-800/80 bg-[#0F1623] p-2.5 space-y-1">
                  <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-300">
                    <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                    <span>X (Twitter) Accounts &amp; Community Sentiment</span>
                  </p>
                  <p className="text-xs leading-relaxed text-slate-300">
                    {coinData.xBuzzSummary}
                  </p>
                </div>

                <div className="rounded-md border border-slate-800/80 bg-[#0F1623] p-2.5 space-y-1">
                  <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-indigo-300">
                    <Globe className="h-3.5 w-3.5 shrink-0" />
                    <span>Google News &amp; Media Coverage</span>
                  </p>
                  <p className="text-xs leading-relaxed text-slate-300">
                    {coinData.googleNewsSummary}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <a
                  href={coinData.xSearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-sky-500/35 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/20 transition-colors"
                >
                  <span>Live X Search</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
                <a
                  href={coinData.googleNewsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-indigo-500/35 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/20 transition-colors"
                >
                  <span>Google News</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
                {coinData.officialXUrl && (
                  <a
                    href={coinData.officialXUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20 transition-colors"
                  >
                    <span>Official X Account</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Coin Headline + Full Summary Cards */}
          {coinItems.length === 0 ? (
            <div className="rounded-lg border border-slate-800 bg-[#090D16] px-4 py-6 text-center text-xs text-slate-400">
              No news matches the current filters for {cleanSymbol}. Adjust your search keywords or open the &ldquo;All-Coins X Feed&rdquo; tab.
            </div>
          ) : (
            <div className="space-y-2.5">
              <div
                className={`grid gap-2.5 ${
                  compact
                    ? 'grid-cols-1 max-h-[34rem] overflow-y-auto pr-1'
                    : 'grid-cols-1 md:grid-cols-2'
                }`}
              >
                {coinItems.slice(0, coinVisibleCount).map((item) => renderNewsCard(item, false))}
              </div>
              {coinItems.length > coinVisibleCount && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setCoinVisibleCount((prev) => prev + 30)}
                    className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/20 transition-colors"
                  >
                    Load More ({coinItems.length - coinVisibleCount} remaining)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCoinVisibleCount(coinItems.length)}
                    className="rounded-lg border border-slate-700 bg-[#090D16] px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors"
                  >
                    Show All ({coinItems.length})
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ) : activeTab === 'allcoins' ? (
        /* Dedicated X Crypto Accounts, Communities & All-Coins Stream */
        <div className="space-y-3.5">
          {/* Curated X Crypto News Accounts & Communities Directory */}
          {xAccountsList.length > 0 && (
            <div className="rounded-lg border border-sky-500/30 bg-[#090D16] p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                  <span className="font-display text-xs font-semibold text-slate-100">
                    Crypto News Accounts &amp; Community Sources on X
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      'ALL',
                      'X News Wire',
                      'X On-Chain & Whale',
                      'X Community & Ecosystem',
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setSelectedXCategory(cat);
                        setSelectedXHandle('ALL');
                      }}
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors whitespace-nowrap ${
                        selectedXCategory === cat
                          ? 'border-sky-500/60 bg-sky-500/20 text-sky-200'
                          : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      {cat === 'ALL' ? 'All Categories' : cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedXHandle('ALL')}
                  className={`rounded-md border px-2 py-1 font-mono text-[10px] font-semibold transition-colors whitespace-nowrap ${
                    selectedXHandle === 'ALL'
                      ? 'border-sky-500/60 bg-sky-500/20 text-sky-100'
                      : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  All X Accounts
                </button>
                {xAccountsList.map((acc) => {
                  const isActive = selectedXHandle === acc.handle;
                  return (
                    <div
                      key={acc.handle}
                      className={`inline-flex items-center rounded-md border text-[10px] font-mono transition-colors ${
                        isActive
                          ? 'border-sky-500/60 bg-sky-500/20 text-sky-100'
                          : 'border-slate-800 bg-[#0F1623] text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedXHandle((prev) => (prev === acc.handle ? 'ALL' : acc.handle))
                        }
                        title={acc.description}
                        className="px-2 py-1 text-left whitespace-nowrap"
                      >
                        <span className="font-semibold text-sky-300">{acc.handle}</span>
                        {typeof acc.postCount === 'number' && acc.postCount > 0 && (
                          <span className="ml-1 text-slate-400 tabular-nums">({acc.postCount})</span>
                        )}
                      </button>
                      <a
                        href={acc.xUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Open X profile ${acc.handle}`}
                        className="border-l border-slate-800 px-1.5 py-1 text-slate-400 hover:text-sky-300"
                      >
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Dynamic Multi-Coin Ticker Bar across ALL coins covered in X Wire */}
          {coinsCovered.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wide text-slate-400 mr-1">
                Coins Mentioned on X:
              </span>
              <button
                type="button"
                onClick={() => setSelectedAllCoinsTicker('ALL')}
                className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors whitespace-nowrap ${
                  selectedAllCoinsTicker === 'ALL'
                    ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200'
                    : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                All ({allCoinsRawItems.length})
              </button>
              {coinsCovered.slice(0, compact ? 14 : 24).map((ticker) => (
                <button
                  key={ticker}
                  type="button"
                  onClick={() =>
                    setSelectedAllCoinsTicker((prev) => (prev === ticker ? 'ALL' : ticker))
                  }
                  className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors whitespace-nowrap ${
                    selectedAllCoinsTicker === ticker
                      ? 'border-sky-500/60 bg-sky-500/20 text-sky-200'
                      : 'border-slate-800 bg-[#0F1623] text-slate-300 hover:border-slate-700 hover:text-white'
                  }`}
                >
                  ${ticker}
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-300 tabular-nums">
              Showing {allCoinsItems.length}
              {typeof archiveTotalMatches === 'number' && archiveTotalMatches > allCoinsItems.length
                ? ` of ${archiveTotalMatches}`
                : ''}{' '}
              X news &amp; crypto community posts across all coins
              {selectedXHandle !== 'ALL' ? ` · Account ${selectedXHandle}` : ''}
              {selectedAllCoinsTicker !== 'ALL' ? ` · $${selectedAllCoinsTicker}` : ''}
            </p>
            {(selectedXHandle !== 'ALL' ||
              selectedXCategory !== 'ALL' ||
              selectedAllCoinsTicker !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSelectedXHandle('ALL');
                  setSelectedXCategory('ALL');
                  setSelectedAllCoinsTicker('ALL');
                }}
                className="rounded-md border border-slate-700 bg-[#090D16] px-2 py-0.5 text-[11px] text-slate-300 hover:text-white"
              >
                Reset X Filters
              </button>
            )}
          </div>

          {allCoinsItems.length === 0 ? (
            <div className="rounded-lg border border-slate-800 bg-[#090D16] px-4 py-6 text-center text-xs text-slate-400">
              No X posts match the selected account or coin filters. Click &ldquo;Reset X Filters&rdquo; or &ldquo;Sync More X&rdquo;.
            </div>
          ) : (
            <div className="space-y-2.5">
              <div
                className={`grid gap-2.5 ${
                  compact
                    ? 'grid-cols-1 max-h-[36rem] overflow-y-auto pr-1'
                    : 'grid-cols-1 md:grid-cols-2'
                }`}
              >
                {allCoinsItems.map((item) => renderNewsCard(item, true))}
              </div>
              {archiveHasMore && (
                <div
                  ref={loadMoreSentinelRef}
                  className="flex flex-wrap items-center justify-center gap-2 pt-1"
                >
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void handleLoadMoreArchive(ARCHIVE_PAGE_SIZE)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3.5 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/20 disabled:opacity-50 transition-colors"
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingMore ? 'animate-spin' : ''}`} />
                    <span>
                      {loadingMore
                        ? 'Loading archive...'
                        : `Load More from Archive (+${ARCHIVE_PAGE_SIZE})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void handleLoadMoreArchive(300)}
                    className="rounded-lg border border-slate-700 bg-[#090D16] px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-50 transition-colors"
                  >
                    Load +300
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* Layer-1 Pulse & Interest Tab */
        <div className="space-y-3.5">
          {fearGreed && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#090D16] px-3.5 py-2.5 text-xs">
              <span className="text-slate-300 font-medium">
                Global Crypto Fear &amp; Greed Index
              </span>
              <span className="font-mono font-bold text-amber-300 tabular-nums">
                {fearGreed.value} / 100 · {fearGreed.classification}
              </span>
            </div>
          )}

          {/* Ranked Layer-1 Cards with Catalyst Reason */}
          {layer1Coins.length > 0 && (
            <div
              className={`grid gap-2.5 ${
                compact
                  ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2'
                  : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
              }`}
            >
              {layer1Coins.map((l1: Layer1InterestSummary) => {
                const isSelected = selectedL1Filter === l1.symbol.toUpperCase();
                return (
                  <div
                    key={l1.symbol}
                    className={`flex min-w-0 flex-col justify-between overflow-hidden rounded-lg border p-3 space-y-2 transition-colors ${
                      isSelected
                        ? 'border-sky-500/60 bg-sky-500/10'
                        : 'border-slate-800 bg-[#090D16] hover:border-slate-700'
                    }`}
                  >
                    <div className="min-w-0 space-y-2">
                      <div className="flex items-start justify-between gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedL1Filter((prev) =>
                              prev === l1.symbol.toUpperCase() ? 'ALL' : l1.symbol.toUpperCase()
                            )
                          }
                          className="text-left min-w-0 flex-1"
                          title={`Filter Layer-1 news for ${l1.symbol}`}
                        >
                          <div className="flex flex-wrap items-center gap-1">
                            <span
                              translate="no"
                              className="notranslate font-display text-xs font-bold text-slate-100"
                            >
                              {l1.symbol}
                            </span>
                            {l1.isTrendingCoinGecko && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1 py-0.5 font-mono text-[9px] font-semibold text-amber-300">
                                <Flame className="h-2.5 w-2.5 shrink-0" />
                                <span>Trend</span>
                              </span>
                            )}
                          </div>
                          <p translate="no" className="notranslate truncate text-[10px] text-slate-400">
                            {l1.name}
                          </p>
                        </button>

                        <span
                          translate="no"
                          className={`notranslate shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${getSentimentBadgeClass(
                            l1.sentiment
                          )}`}
                        >
                          {Math.round(l1.interestScore)}
                        </span>
                      </div>

                      <div
                        translate="no"
                        className="notranslate flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums"
                      >
                        <span className="text-slate-200 font-semibold">
                          {l1.priceUsd > 0 ? formatPrice(l1.priceUsd) : '—'}
                        </span>
                        <span
                          className={`inline-flex items-center gap-0.5 font-semibold ${
                            l1.priceChange24h >= 0 ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {l1.priceChange24h >= 0 ? (
                            <TrendingUp className="h-3 w-3 shrink-0" />
                          ) : (
                            <TrendingDown className="h-3 w-3 shrink-0" />
                          )}
                          {formatSignedPct(l1.priceChange24h)}
                        </span>
                      </div>

                      {l1.whyMovingNote && (
                        <p className="text-[11px] leading-relaxed text-slate-300 line-clamp-3 break-words">
                          {l1.whyMovingNote}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-800/80 pt-2 text-[10px] min-w-0">
                      <button
                        type="button"
                        onClick={() => handleSelectCustomCoin(l1.symbol, l1.name)}
                        className="min-w-0 max-w-full rounded border border-sky-500/35 bg-sky-500/10 px-2 py-0.5 font-medium text-sky-200 hover:bg-sky-500/20 transition-colors text-left leading-tight"
                      >
                        Analyze &amp; News <span translate="no" className="notranslate">{l1.symbol}</span>
                      </button>
                      <div translate="no" className="notranslate flex items-center gap-1.5 shrink-0 font-mono">
                        <a
                          href={l1.xSearchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sky-300 hover:text-sky-200 hover:underline"
                        >
                          X
                        </a>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <a
                          href={l1.googleSearchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-indigo-300 hover:text-indigo-200 hover:underline"
                        >
                          Google
                        </a>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Filter status strip */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-300">
              Full Layer-1 News &amp; Summaries ({layer1Items.length} articles
              {selectedL1Filter !== 'ALL' ? ` · Filter ${selectedL1Filter}` : ''})
            </p>
            {selectedL1Filter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSelectedL1Filter('ALL')}
                className="rounded-md border border-slate-700 bg-[#090D16] px-2 py-0.5 text-[11px] text-slate-300 hover:text-white"
              >
                Show All L1 Coins
              </button>
            )}
          </div>

          {/* Layer-1 News Wire with Full Summaries */}
          {layer1Items.length === 0 ? (
            <div className="rounded-lg border border-slate-800 bg-[#090D16] px-4 py-6 text-center text-xs text-slate-400">
              No Layer-1 news for the current filter. Click &ldquo;Refresh News&rdquo; or adjust your keyword filter.
            </div>
          ) : (
            <div className="space-y-2.5">
              <div
                className={`grid gap-2.5 ${
                  compact
                    ? 'grid-cols-1 max-h-[34rem] overflow-y-auto pr-1'
                    : 'grid-cols-1 md:grid-cols-2'
                }`}
              >
                {layer1Items.slice(0, l1VisibleCount).map((item) => renderNewsCard(item, true))}
              </div>
              {layer1Items.length > l1VisibleCount && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setL1VisibleCount((prev) => prev + 40)}
                    className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/20 transition-colors"
                  >
                    Load More ({layer1Items.length - l1VisibleCount} remaining)
                  </button>
                  <button
                    type="button"
                    onClick={() => setL1VisibleCount(layer1Items.length)}
                    className="rounded-lg border border-slate-700 bg-[#090D16] px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors"
                  >
                    Show All ({layer1Items.length})
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
