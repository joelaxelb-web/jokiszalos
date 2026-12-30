import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  ExternalLink,
  Flame,
  ShieldCheck,
  Target,
  Wallet,
  X,
} from 'lucide-react';
import { AlertInboxDrawer } from './components/AlertInboxDrawer';
import {
  ALERT_INBOX_EVENT,
  countUnreadAlertInbox,
  pushAlertInboxItem,
} from './utils/alertInbox';
import type {
  AlertRuleConfig,
  AntiRugAuditCandidate,
  CoinRecentActivityItem,
  CopyTradeStrategy,
  CopyTradeWhaleToken,
  CustomPriceAlertTarget,
  DismissedEntryCoin,
  EarlyWhaleEntryCoin,
  FollowedWhaleLiveActivityItem,
  FollowedWhaleProfile,
  PumpFunChainId,
  SavedWalletLoginRecord,
  SavedWalletSessionMeta,
  SentimentAnalysisResult,
  SmartOrderRoutingConfig,
  SolanaTokenMarket,
  SwingTradeTimeframe,
  TelegramDetectedChat,
  TelegramStatusResponse,
  TrendingTickerResponse,
  VolumeAlertEvent,
  WalletProfileResponse,
  WalletProfileState,
  WalletProviderType,
  WalletSession,
  WalletTokenHolding,
  WalletTxHistoryItem,
  WeeklyPnlBarPoint,
} from './types/solana';
import {
  PUMPFUN_CHAIN_LIST,
  buildChainDexTradeUrl,
  buildChainExplorerTxUrl,
  buildMobileTradeDestinations,
  buildPumpFunTradeUrl,
  connectAndAuthenticateEvmWallet,
  connectAndAuthenticateWallet,
  connectAndAuthenticateWalletOnChain,
  disconnectWalletProvider,
  executeMobileTradeDestination,
  fetchSavedWalletsRegistry,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainExplorerLabel,
  getPumpFunChainMeta,
  getSessionAuthHeaders,
  getWalletEnvironmentDiagnostics,
  initializeNonPhantomProvidersDeferred,
  isValidEvmAddress,
  isValidSupportedAddress,
  launchDirectMobileTradeApp,
  parseTradeAppTargetFromUrl,
  readMobileTradePreferences,
  recordPrivateDeviceWallet,
  safeParseJsonResponse,
  scheduleIdleWork,
  shortenAddress,
  getInMemorySessionToken,
  setInMemorySessionToken,
  STORAGE_PRICE_ALERTS_KEY,
  trySilentReconnectProvider,
  type EvmChainKey,
  type EvmWalletType,
  type MobileTradeAppTarget,
  type MobileTradeDestinationOption,
} from './utils/solanaWallet';
import { evaluateCoinExpectancyProfile } from './utils/expectancy';
import {
  buildAdaptiveProfile,
  evaluateCoinWithAdaptiveLearning,
} from './utils/adaptiveLearning';
import { isTokenStrictlySlBanned } from './utils/systemBrain';
import { playVolumeAlertChime } from './utils/sound';
import { beginGlobalRefresh } from './utils/refreshFeedback';
import { GlobalRefreshBar } from './components/GlobalRefreshBar';
import { LiveCoinTickerBar } from './components/LiveCoinTickerBar';
import { QuenvoraHeroSection } from './components/QuenvoraHeroSection';
import {
  BackgroundThemesModal,
  FestiveAmbientBackdrop,
  HolidayCalendarModal,
} from './components/FestiveThemeDecor';
import {
  applyHolidayThemeToDocument,
  readStoredHolidayAmbientEnabled,
  readStoredHolidayPreference,
  resolveScheduledHolidayForDate,
  toLocalDateKey,
  writeStoredHolidayAmbientEnabled,
  writeStoredHolidayPreference,
  type HolidayDesignPreference,
} from './utils/festiveTheme';
import { installAutoLayoutGuard } from './utils/autoLayoutGuard';
import type { ChartFibonacciOverlayLevels } from './components/LightweightTokenChart';

function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  retries = 2,
  delayMs = 450
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await factory();
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, delayMs * (attempt + 1)));
        }
      }
    }
    throw lastError;
  });
}

const WalletAuthView = lazyWithRetry(() =>
  import('./components/WalletAuthView').then((mod) => ({ default: mod.WalletAuthView }))
);
const MarketScannerView = lazyWithRetry(() =>
  import('./components/MarketScannerView').then((mod) => ({ default: mod.MarketScannerView }))
);
const WalletPortfolioView = lazyWithRetry(() =>
  import('./components/WalletPortfolioView').then((mod) => ({ default: mod.WalletPortfolioView }))
);
const SentimentPanelView = lazyWithRetry(() =>
  import('./components/SentimentPanelView').then((mod) => ({ default: mod.SentimentPanelView }))
);
const VolumeAlertsView = lazyWithRetry(() =>
  import('./components/VolumeAlertsView').then((mod) => ({ default: mod.VolumeAlertsView }))
);
const MomentumSniperView = lazyWithRetry(() =>
  import('./components/MomentumSniperView').then((mod) => ({ default: mod.MomentumSniperView }))
);
const WhaleRadarView = lazyWithRetry(() =>
  import('./components/WhaleRadarView').then((mod) => ({ default: mod.WhaleRadarView }))
);
const WhaleActivityHeatmapView = lazyWithRetry(() =>
  import('./components/WhaleActivityHeatmapView').then((mod) => ({
    default: mod.WhaleActivityHeatmapView,
  }))
);
const AntiRugShieldView = lazyWithRetry(() =>
  import('./components/AntiRugShieldView').then((mod) => ({ default: mod.AntiRugShieldView }))
);
const CopyTradingView = lazyWithRetry(() =>
  import('./components/CopyTradingView').then((mod) => ({ default: mod.CopyTradingView }))
);
const TopWhales24hChartPanel = lazyWithRetry(() =>
  import('./components/TopWhales24hChartPanel').then((mod) => ({
    default: mod.TopWhales24hChartPanel,
  }))
);
const EarlyWhaleEntryDashboard = lazyWithRetry(() =>
  import('./components/EarlyWhaleEntryDashboard').then((mod) => ({
    default: mod.EarlyWhaleEntryDashboard,
  }))
);
const WhaleActivityLogCard = lazyWithRetry(() =>
  import('./components/WhaleActivityLogCard').then((mod) => ({
    default: mod.WhaleActivityLogCard,
  }))
);
const SwingTradeView = lazyWithRetry(() =>
  import('./components/SwingTradeView').then((mod) => ({ default: mod.SwingTradeView }))
);
const TokenChartModal = lazyWithRetry(() =>
  import('./components/TokenChartPanel').then((mod) => ({ default: mod.TokenChartModal }))
);
const MobileTradeLauncherModal = lazyWithRetry(() =>
  import('./components/MobileTradeLauncherModal').then((mod) => ({
    default: mod.MobileTradeLauncherModal,
  }))
);

const ViewLoadingFallback: React.FC<{ heightClass?: string }> = ({ heightClass = 'h-72' }) => (
  <div
    aria-hidden="true"
    className={`w-full ${heightClass} animate-pulse rounded-xl border border-white/[0.08] bg-[#10192B]/75`}
  />
);

const HERO_VIEW_COPY: Record<
  ActiveView,
  {
    upright: string;
    italic: string;
    subtitle: string;
  }
> = {
  market: {
    upright: 'Market',
    italic: 'intelligence',
    subtitle:
      'Track multi-chain altcoin movement, volume spikes, X sentiment, and real-time whale accumulation footprints.',
  },
  portfolio: {
    upright: 'Multi-chain',
    italic: 'portfolio',
    subtitle:
      'Wallet balances, on-chain transaction history, weekly PnL, and cryptographic signature verification for Solana and EVM.',
  },
  snipe: {
    upright: 'Momentum',
    italic: 'sniper',
    subtitle:
      'Precision entry scanner targeting +25% to +50% with buy ratio, liquidity depth, and risk scoring.',
  },
  copytrade: {
    upright: 'Smart money',
    italic: 'copy-trade',
    subtitle:
      'Automate copy-trading configurations based on profitable whale track records, take-profit, and stop-loss.',
  },
  antirug: {
    upright: 'Anti-rugpull',
    italic: 'audit',
    subtitle:
      'Inspect mint authority, freeze status, holder concentration, and dev dump behavior before entering a position.',
  },
  whales: {
    upright: 'Whale',
    italic: 'activity radar',
    subtitle:
      'Track high-win-rate whale wallets, recent buy/sell activity, and 24/7 real-time alert sync.',
  },
  heatmap: {
    upright: 'Whale',
    italic: 'activity heatmap',
    subtitle:
      'Cross-chain high-frequency whale transaction cluster heatmap to detect rapid accumulation or distribution.',
  },
  swing: {
    upright: 'Swing',
    italic: 'Fibonacci & Stoch',
    subtitle:
      'Isolated swing signals at the 0.618–0.786 retracement zone with Stochastic oversold confirmation.',
  },
  sentiment: {
    upright: 'Smart market',
    italic: 'sentiment',
    subtitle:
      'Evaluate X community sentiment, technical momentum, and directional conviction score per token.',
  },
  alerts: {
    upright: 'Real-time',
    italic: 'notifications',
    subtitle:
      'Configure custom price targets, volume spikes, whale dump warnings, and 24/7 Telegram push alerts.',
  },
};

const QUENVORA_X_URL = 'https://x.com/quenvora';
const QUENVORA_TIKTOK_URL = 'https://www.tiktok.com/@quenvora.chainlabs';
const QUENVORA_INSTAGRAM_URL = 'https://www.instagram.com/quenvora.chainlabs/';

const XSocialLogo: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

const TikTokSocialLogo: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z" />
  </svg>
);

const InstagramSocialLogo: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
    <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
  </svg>
);

const DeferredMarketSection: React.FC<{
  delayMs: number;
  minHeightClass?: string;
  children: React.ReactNode;
}> = React.memo(({ delayMs, minHeightClass = 'min-h-[200px]', children }) => {
  const [ready, setReady] = useState(false);
  const holderRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (ready) return;
    let triggered = false;
    let cancelIdle: (() => void) | null = null;
    const activate = () => {
      if (triggered) return;
      triggered = true;
      cancelIdle = scheduleIdleWork(() => setReady(true), {
        delayMs: 16,
        timeoutMs: 250,
      });
    };

    const node = holderRef.current;
    let observer: IntersectionObserver | null = null;
    if (node && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            observer?.disconnect();
            activate();
          }
        },
        { rootMargin: '240px 0px' }
      );
      observer.observe(node);
    }

    const fallbackTimer = window.setTimeout(() => {
      observer?.disconnect();
      activate();
    }, delayMs);

    return () => {
      observer?.disconnect();
      window.clearTimeout(fallbackTimer);
      cancelIdle?.();
    };
  }, [delayMs, ready]);

  if (!ready) {
    return (
      <div
        ref={holderRef}
        aria-hidden="true"
        className={`qv-cv-auto w-full rounded-xl border border-white/[0.08] bg-[#10192B]/60 ${minHeightClass}`}
      />
    );
  }

  return (
    <div className="qv-cv-auto">
      <Suspense fallback={<ViewLoadingFallback heightClass={minHeightClass} />}>{children}</Suspense>
    </div>
  );
});

type ActiveView =
  | 'market'
  | 'swing'
  | 'copytrade'
  | 'antirug'
  | 'whales'
  | 'heatmap'
  | 'snipe'
  | 'portfolio'
  | 'sentiment'
  | 'alerts';

interface WhaleSellDumpAlert {
  id: string;
  chainId?: string;
  mint: string;
  pairAddress?: string;
  symbol: string;
  name: string;
  priceUsd: number;
  priceChange5m: number;
  walletAddress: string;
  walletLabel: string;
  soldPortionPct?: number;
  preTradeTokenAmount?: number;
  postTradeTokenAmount?: number;
  estimatedUsd?: number;
  signature?: string;
  timestamp: string;
  note?: string;
  tradeChartUrl: string;
}

const DEFAULT_ALERT_CONFIG: AlertRuleConfig = {
  enabled: true,
  multiplierThreshold: 2.0,
  minLiquidityUsd: 25000,
  minVolume5mUsd: 5000,
  soundEnabled: true,
  browserNotifyEnabled: false,
  frequencyMode: 'all',
  minWhaleWinRatePct: 0,
  onlyOptimalEntry: true,
};

const EMPTY_PRICE_HISTORY: number[] = [];
const EMPTY_WALLET_HOLDINGS: WalletTokenHolding[] = [];

function areCustomPriceAlertsEqual(
  a: Record<string, CustomPriceAlertTarget>,
  b: Record<string, CustomPriceAlertTarget>
): boolean {
  if (a === b) return true;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    const va = a[k];
    const vb = b[k];
    if (!vb) return false;
    if (
      va.abovePrice !== vb.abovePrice ||
      va.belowPrice !== vb.belowPrice ||
      va.isRetestSupport !== vb.isRetestSupport ||
      va.retestSupportPrice !== vb.retestSupportPrice ||
      va.updatedAt !== vb.updatedAt
    ) {
      return false;
    }
  }
  return true;
}

const STORAGE_WATCHLIST_KEY = 'solscope_watchlist_mints_v1';
const STORAGE_ALERT_CONFIG_KEY = 'solscope_alert_config_v1';
const STORAGE_EARLY_WHALE_PUSH_KEY = 'solscope_early_whale_push_v1';
const STORAGE_SCOPED_WHALES_PREFIX = 'quenvora_followed_whales_v2::';
const STORAGE_GUEST_DRAFT_WHALES_KEY = 'quenvora_guest_draft_whales_v1';
const STORAGE_BROWSER_WHALES_VAULT_KEY = 'quenvora_followed_whales_vault_v2';
const STORAGE_DELETED_WHALES_KEY = 'quenvora_deleted_whales_v1';
const STORAGE_DISMISSED_COINS_KEY = 'solscope_dismissed_entry_coins_v1';
const STORAGE_PUMPFUN_CHAIN_KEY = 'solscope_pumpfun_chain_v1';
const STORAGE_REFRESH_RATE_SEC_KEY = 'solscope_refresh_rate_sec_v1';

type RefreshRatePresetSec = 3 | 5 | 10 | 20;

function normalizeClientWalletKey(raw?: string | null): string {
  const clean = typeof raw === 'string' ? raw.trim() : '';
  if (!clean || clean.toLowerCase() === 'guest') return 'guest';
  return /^0x[0-9a-fA-F]{40}$/.test(clean) ? clean.toLowerCase() : clean;
}

function normalizeClientWhaleAddrKey(addr: string): string {
  const clean = addr.trim();
  return /^0x[0-9a-fA-F]{40}$/.test(clean) ? clean.toLowerCase() : clean;
}

function isClientWhaleItemValid(item: unknown): item is FollowedWhaleProfile {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Partial<FollowedWhaleProfile>;
  return typeof candidate.walletAddress === 'string' && candidate.walletAddress.trim().length >= 32;
}

function readDeletedWhaleKeys(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_DELETED_WHALES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    const out = new Set<string>();
    for (const k of parsed) {
      if (typeof k === 'string' && k.trim()) {
        out.add(normalizeClientWhaleAddrKey(k.trim()));
      }
    }
    return out;
  } catch {
    return new Set();
  }
}

function writeDeletedWhaleKeys(keys: Set<string>): void {
  try {
    localStorage.setItem(STORAGE_DELETED_WHALES_KEY, JSON.stringify(Array.from(keys).slice(-100)));
  } catch {
    // Ignore storage quota errors
  }
}

function markWhaleDeletedKeys(keysToMark: Array<string | undefined | null>): void {
  const deleted = readDeletedWhaleKeys();
  for (const k of keysToMark) {
    if (typeof k === 'string' && k.trim()) {
      deleted.add(normalizeClientWhaleAddrKey(k.trim()));
    }
  }
  writeDeletedWhaleKeys(deleted);
}

function unmarkWhaleDeletedKeys(keysToUnmark: Array<string | undefined | null>): void {
  const deleted = readDeletedWhaleKeys();
  let changed = false;
  for (const k of keysToUnmark) {
    if (typeof k === 'string' && k.trim()) {
      const norm = normalizeClientWhaleAddrKey(k.trim());
      if (deleted.delete(norm)) {
        changed = true;
      }
    }
  }
  if (changed) {
    writeDeletedWhaleKeys(deleted);
  }
}

function filterDeletedClientWhales(list: FollowedWhaleProfile[]): FollowedWhaleProfile[] {
  const deleted = readDeletedWhaleKeys();
  if (deleted.size === 0) return list;
  return list.filter(
    (w) =>
      !deleted.has(normalizeClientWhaleAddrKey(w.walletAddress)) &&
      (!w.id || !deleted.has(normalizeClientWhaleAddrKey(w.id)))
  );
}

function readBrowserWhalesVault(): FollowedWhaleProfile[] {
  try {
    const raw = localStorage.getItem(STORAGE_BROWSER_WHALES_VAULT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return filterDeletedClientWhales(parsed.filter(isClientWhaleItemValid));
  } catch {
    return [];
  }
}

function writeBrowserWhalesVault(list: FollowedWhaleProfile[]): void {
  try {
    const valid = filterDeletedClientWhales(list.filter(isClientWhaleItemValid)).slice(0, 50);
    localStorage.setItem(STORAGE_BROWSER_WHALES_VAULT_KEY, JSON.stringify(valid));
  } catch {
    // Ignore storage quota errors
  }
}

function readLocalDismissedCoins(): DismissedEntryCoin[] {
  try {
    const raw = localStorage.getItem(STORAGE_DISMISSED_COINS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter(
          (item): item is DismissedEntryCoin =>
            Boolean(item && typeof item.mint === 'string' && item.mint.trim().length >= 32)
        )
      : [];
  } catch {
    return [];
  }
}

function writeLocalDismissedCoins(list: DismissedEntryCoin[]): void {
  try {
    localStorage.setItem(STORAGE_DISMISSED_COINS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

function readScopedSavedWhales(walletKey: string): FollowedWhaleProfile[] {
  const normKey = normalizeClientWalletKey(walletKey);
  try {
    const storageKey =
      normKey === 'guest'
        ? STORAGE_GUEST_DRAFT_WHALES_KEY
        : `${STORAGE_SCOPED_WHALES_PREFIX}${normKey}`;
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const filtered = parsed.filter((item): item is FollowedWhaleProfile => {
      if (!isClientWhaleItemValid(item)) {
        return false;
      }
      if (item.ownerWalletAddress) {
        const itemOwner = normalizeClientWalletKey(item.ownerWalletAddress);
        if (itemOwner !== 'guest' && itemOwner !== normKey) return false;
      }
      return true;
    });
    return filterDeletedClientWhales(filtered);
  } catch {
    return [];
  }
}

function writeScopedSavedWhales(walletKey: string, list: FollowedWhaleProfile[]): void {
  const normKey = normalizeClientWalletKey(walletKey);
  const stamped = list.map((item) => ({
    ...item,
    ownerWalletAddress: normKey,
  }));
  try {
    const storageKey =
      normKey === 'guest'
        ? STORAGE_GUEST_DRAFT_WHALES_KEY
        : `${STORAGE_SCOPED_WHALES_PREFIX}${normKey}`;
    localStorage.setItem(storageKey, JSON.stringify(stamped));
  } catch {
    // Ignore storage quota errors
  }
}

function readAnyLocalBackupWhales(walletKey: string): FollowedWhaleProfile[] {
  const normKey = normalizeClientWalletKey(walletKey);
  const scoped = readScopedSavedWhales(normKey);
  const guestDrafts = readScopedSavedWhales('guest');
  const browserVault = readBrowserWhalesVault();
  if (normKey === 'guest') {
    return filterDeletedClientWhales(
      mergeClientFollowedWhales(scoped, browserVault, 'guest')
    );
  }
  return filterDeletedClientWhales(
    mergeClientFollowedWhales(
      scoped,
      mergeClientFollowedWhales(guestDrafts, browserVault, normKey),
      normKey
    )
  );
}

function getInitialHydratedFollowedWhales(): FollowedWhaleProfile[] {
  return readAnyLocalBackupWhales('guest');
}

function mergeClientFollowedWhales(
  primary: FollowedWhaleProfile[],
  secondary: FollowedWhaleProfile[],
  ownerWalletKey?: string
): FollowedWhaleProfile[] {
  const normOwner = ownerWalletKey ? normalizeClientWalletKey(ownerWalletKey) : undefined;
  const byAddr = new Map<string, FollowedWhaleProfile>();
  for (const item of [...secondary, ...primary]) {
    const cleanAddr = typeof item?.walletAddress === 'string' ? item.walletAddress.trim() : '';
    if (!cleanAddr) continue;
    if (normOwner && item.ownerWalletAddress) {
      const itemOwner = normalizeClientWalletKey(item.ownerWalletAddress);
      if (itemOwner !== 'guest' && itemOwner !== normOwner) continue;
    }
    const addrKey = normalizeClientWhaleAddrKey(cleanAddr);
    const prev = byAddr.get(addrKey);
    const stamped: FollowedWhaleProfile = {
      ...item,
      walletAddress: cleanAddr,
      ownerWalletAddress: normOwner ?? item.ownerWalletAddress,
    };
    if (!prev) {
      byAddr.set(addrKey, stamped);
    } else {
      const mergedTags = Array.from(
        new Set([...(stamped.tags ?? []), ...(prev.tags ?? [])])
      ).slice(0, 8);
      byAddr.set(addrKey, {
        ...prev,
        ...stamped,
        ownerWalletAddress: normOwner ?? stamped.ownerWalletAddress ?? prev.ownerWalletAddress,
        tags: mergedTags,
        notes: stamped.notes?.trim() ? stamped.notes : prev.notes,
        recentActivities:
          (stamped.recentActivities?.length ?? 0) >= (prev.recentActivities?.length ?? 0)
            ? item.recentActivities
            : prev.recentActivities,
      });
    }
  }
  return Array.from(byAddr.values());
}

export default function App() {
  const [walletSession, setWalletSession] = useState<WalletSession | null>(null);
  const [walletRefreshing, setWalletRefreshing] = useState(false);
  const [walletRefreshStatus, setWalletRefreshStatus] = useState<{
    attempt: number;
    maxAttempts: number;
    phase: string;
  } | null>(null);
  const [walletRefreshError, setWalletRefreshError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [savedWallets, setSavedWallets] = useState<SavedWalletLoginRecord[]>([]);
  const [nonPhantomBootReady, setNonPhantomBootReady] = useState(false);

  const [activeView, setActiveView] = useState<ActiveView>('market');
  const activeViewRef = useRef<ActiveView>(activeView);
  activeViewRef.current = activeView;
  const [mobileTradeTarget, setMobileTradeTarget] = useState<MobileTradeAppTarget | null>(null);
  const [mobileTradeToast, setMobileTradeToast] = useState<{
    target: MobileTradeAppTarget;
    optionTitle: string;
  } | null>(null);
  const walletSessionRef = useRef<WalletSession | null>(walletSession);
  walletSessionRef.current = walletSession;
  const [selectedPumpChain, setSelectedPumpChain] = useState<PumpFunChainId>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_PUMPFUN_CHAIN_KEY) as PumpFunChainId | null;
      if (
        saved &&
        (PUMPFUN_CHAIN_LIST.some((c) => c.id === saved) || /^[a-z0-9_-]{2,28}$/.test(saved))
      ) {
        return saved;
      }
    } catch {
      // Ignore storage error
    }
    return 'all';
  });
  const selectedPumpChainRef = useRef<PumpFunChainId>(selectedPumpChain);
  selectedPumpChainRef.current = selectedPumpChain;

  const handleSelectPumpChain = useCallback((nextChain: PumpFunChainId) => {
    setSelectedPumpChain(nextChain);
    selectedPumpChainRef.current = nextChain;
    try {
      localStorage.setItem(STORAGE_PUMPFUN_CHAIN_KEY, nextChain);
    } catch {
      // Ignore storage error
    }
  }, []);

  const [refreshRateSec, setRefreshRateSec] = useState<RefreshRatePresetSec>(() => {
    try {
      const saved = Number(localStorage.getItem(STORAGE_REFRESH_RATE_SEC_KEY) ?? '5');
      if (saved === 3 || saved === 5 || saved === 10 || saved === 20) return saved;
    } catch {
      // Ignore storage error
    }
    return 5;
  });
  const refreshRateSecRef = useRef<RefreshRatePresetSec>(refreshRateSec);
  refreshRateSecRef.current = refreshRateSec;

  const [isAutoRefreshPaused, setIsAutoRefreshPaused] = useState(false);
  const isAutoRefreshPausedRef = useRef(isAutoRefreshPaused);
  isAutoRefreshPausedRef.current = isAutoRefreshPaused;

  const handleChangeRefreshRateSec = useCallback((nextSec: RefreshRatePresetSec) => {
    setRefreshRateSec(nextSec);
    refreshRateSecRef.current = nextSec;
    try {
      localStorage.setItem(STORAGE_REFRESH_RATE_SEC_KEY, String(nextSec));
    } catch {
      // Ignore storage error
    }
  }, []);

  const handleToggleAutoRefreshPause = useCallback(() => {
    setIsAutoRefreshPaused((prev) => !prev);
  }, []);

  const [holidayPreference, setHolidayPreference] = useState<HolidayDesignPreference>(
    readStoredHolidayPreference
  );
  const [calendarNow, setCalendarNow] = useState<Date>(() => new Date());
  const [holidayCalendarOpen, setHolidayCalendarOpen] = useState(false);
  const [backgroundThemesOpen, setBackgroundThemesOpen] = useState(false);
  const [holidayAmbientEnabled, setHolidayAmbientEnabled] = useState<boolean>(
    readStoredHolidayAmbientEnabled
  );

  // Sinkronisasi otomatis perubahan tanggal kalender (pergantian hari / balik ke tab)
  useEffect(() => {
    const syncDateIfChanged = () => {
      const now = new Date();
      const nextKey = toLocalDateKey(now);
      setCalendarNow((prev) => (toLocalDateKey(prev) === nextKey ? prev : now));
    };
    const intervalId = window.setInterval(syncDateIfChanged, 60_000);
    const onVisChange = () => {
      if (document.visibilityState === 'visible') syncDateIfChanged();
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, []);

  const holidayResolution = useMemo(
    () => resolveScheduledHolidayForDate(calendarNow, holidayPreference),
    [calendarNow, holidayPreference]
  );
  const holidayTheme = holidayResolution.effectiveTheme;

  useEffect(() => {
    applyHolidayThemeToDocument(holidayTheme);
  }, [holidayTheme]);

  useEffect(() => installAutoLayoutGuard(), []);

  const handleToggleHolidayPreference = useCallback((nextPref: HolidayDesignPreference) => {
    setHolidayPreference(nextPref);
    writeStoredHolidayPreference(nextPref);
  }, []);

  const handleToggleHolidayAmbient = useCallback(() => {
    setHolidayAmbientEnabled((prev) => {
      const next = !prev;
      writeStoredHolidayAmbientEnabled(next);
      return next;
    });
  }, []);

  // Mobile-only interceptor: tapping any Pump.fun or Jupiter Buy/Swap link on smartphone
  // opens the direct Mobile App / Wallet DApp Browser switcher instead of an unlinked tab.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const env = getWalletEnvironmentDiagnostics();
    if (!env.isMobile) return;

    const handleMobileTradeLinkClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      const rawTarget = event.target as HTMLElement | null;
      const anchor = rawTarget?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor || anchor.dataset.directLaunch === '1') return;

      const parsedTarget = parseTradeAppTargetFromUrl(anchor.href);
      if (!parsedTarget) return;

      event.preventDefault();
      event.stopPropagation();

      const liveEnv = getWalletEnvironmentDiagnostics();
      const wantsDirectNativeApp = anchor.dataset.mobileDirectApp === '1';

      if (wantsDirectNativeApp) {
        const launched = launchDirectMobileTradeApp(parsedTarget, liveEnv);
        setMobileTradeToast({ target: parsedTarget, optionTitle: launched.appLabel });
        window.setTimeout(() => {
          setMobileTradeToast((prev) =>
            prev && prev.target.url === parsedTarget.url ? null : prev
          );
        }, 4500);
        return;
      }

      const prefs = readMobileTradePreferences();
      const savedRouteId =
        parsedTarget.platform === 'jupiter' ? prefs.jupiterDefault : prefs.pumpfunDefault;

      if (savedRouteId) {
        const options = buildMobileTradeDestinations({
          tradeUrl: parsedTarget.url,
          platform: parsedTarget.platform,
          activeProvider: walletSessionRef.current?.provider ?? null,
          env: liveEnv,
        });
        const matched = options.find((o) => o.id === savedRouteId);
        if (matched) {
          setMobileTradeToast({ target: parsedTarget, optionTitle: matched.title });
          window.setTimeout(() => {
            setMobileTradeToast((prev) =>
              prev && prev.target.url === parsedTarget.url ? null : prev
            );
          }, 4500);
          executeMobileTradeDestination(matched);
          return;
        }
      }

      const launched = launchDirectMobileTradeApp(parsedTarget, liveEnv);
      setMobileTradeToast({ target: parsedTarget, optionTitle: launched.appLabel });
      window.setTimeout(() => {
        setMobileTradeToast((prev) =>
          prev && prev.target.url === parsedTarget.url ? null : prev
        );
      }, 4500);
    };

    document.addEventListener('click', handleMobileTradeLinkClick, true);
    return () => {
      document.removeEventListener('click', handleMobileTradeLinkClick, true);
    };
  }, []);

  const [tokens, setTokens] = useState<SolanaTokenMarket[]>([]);
  const [marketLoading, setMarketLoading] = useState(false);
  const [marketError, setMarketError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [selectedMint, setSelectedMint] = useState<string | null>(null);
  const [selectedChainId, setSelectedChainId] = useState<string | null>(null);
  const [customSelectedToken, setCustomSelectedToken] = useState<SolanaTokenMarket | null>(null);

  const TRENDING_TICKER_INTERVAL_MS = 3_600_000;
  const STORAGE_TRENDING_TICKER_KEY = 'quenvora_trending_ticker_v1';
  const [trendingTickerMeta, setTrendingTickerMeta] = useState<{
    tokens: SolanaTokenMarket[];
    updatedAt: string | null;
    nextUpdateAt: string | null;
    sourceSummary: string | null;
  }>(() => {
    try {
      const raw = localStorage.getItem('quenvora_trending_ticker_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<TrendingTickerResponse>;
        if (Array.isArray(parsed.tokens) && parsed.tokens.length > 0 && parsed.updatedAt) {
          return {
            tokens: parsed.tokens,
            updatedAt: parsed.updatedAt,
            nextUpdateAt: parsed.nextUpdateAt ?? null,
            sourceSummary: parsed.sourceSummary ?? null,
          };
        }
      }
    } catch {
      // Ignore storage parse error
    }
    return {
      tokens: [],
      updatedAt: null,
      nextUpdateAt: null,
      sourceSummary: null,
    };
  });

  const [watchlistMints, setWatchlistMints] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_WATCHLIST_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [customMints, setCustomMints] = useState<string[]>([]);

  const [alertConfig, setAlertConfig] = useState<AlertRuleConfig>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_ALERT_CONFIG_KEY);
      return raw ? { ...DEFAULT_ALERT_CONFIG, ...(JSON.parse(raw) as Partial<AlertRuleConfig>) } : DEFAULT_ALERT_CONFIG;
    } catch {
      return DEFAULT_ALERT_CONFIG;
    }
  });

  const [alerts, setAlerts] = useState<VolumeAlertEvent[]>([]);
  const [toastAlert, setToastAlert] = useState<VolumeAlertEvent | null>(null);
  const lastAlertedMintAt = useRef<Map<string, number>>(new Map());

  const [customPriceAlerts, setCustomPriceAlerts] = useState<Record<string, CustomPriceAlertTarget>>(
    () => {
      try {
        const raw = localStorage.getItem(STORAGE_PRICE_ALERTS_KEY);
        return raw ? (JSON.parse(raw) as Record<string, CustomPriceAlertTarget>) : {};
      } catch {
        return {};
      }
    }
  );
  const [priceToastAlert, setPriceToastAlert] = useState<{
    mint: string;
    pairAddress: string;
    symbol: string;
    direction: 'above' | 'below' | 'retest';
    targetPrice: number;
    currentPrice: number;
  } | null>(null);
  const [whaleFollowToast, setWhaleFollowToast] = useState<{
    label: string;
    walletAddress: string;
    lastActivitySummary?: string;
    autoTelegramNotify: boolean;
  } | null>(null);
  const [earlyPushEnabled, setEarlyPushEnabled] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_EARLY_WHALE_PUSH_KEY);
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });
  const [earlyPushCount, setEarlyPushCount] = useState(0);
  const [earlyWhaleToast, setEarlyWhaleToast] = useState<{
    coin: EarlyWhaleEntryCoin;
    triggeredAt: string;
    isTest?: boolean;
  } | null>(null);
  const [whaleSellAlerts, setWhaleSellAlerts] = useState<WhaleSellDumpAlert[]>([]);
  const [swingToastAlert, setSwingToastAlert] = useState<VolumeAlertEvent | null>(null);
  const [swingJumpTarget, setSwingJumpTarget] = useState<{
    tab: 'screener' | 'backtest' | 'telegram';
    symbol?: string;
    nonce: number;
  } | null>(null);
  const lastPriceAlertAt = useRef<Map<string, number>>(new Map());
  const retestArmedClientRef = useRef<Map<string, { updatedAt: string; bouncedAbove: boolean }>>(new Map());
  const lastEarlyPushAt = useRef<Map<string, number>>(new Map());
  const seenServerEarlyAlertIds = useRef<Set<string>>(new Set());
  const seenServerFollowedAlertIds = useRef<Set<string>>(new Set());
  const seenServerSwingAlertIds = useRef<Set<string>>(new Set());
  const seenDumpAlertKeysRef = useRef<Set<string>>(new Set());

  const [sentimentResult, setSentimentResult] = useState<SentimentAnalysisResult | null>(null);
  const [analyzingSentiment, setAnalyzingSentiment] = useState(false);
  const [sentimentError, setSentimentError] = useState<string | null>(null);

  // Anti-Rug + Profitable Repeat Whale (+12% Safe Trade) State
  const [antiRugCandidates, setAntiRugCandidates] = useState<AntiRugAuditCandidate[]>([]);
  const [antiRugLoading, setAntiRugLoading] = useState(false);
  const [antiRugError, setAntiRugError] = useState<string | null>(null);
  const [antiRugUpdatedAt, setAntiRugUpdatedAt] = useState<string | null>(null);
  const lastWhaleAlertAt = useRef<Map<string, number>>(new Map());

  // Wallet On-Chain Transaction History & Weekly PNL for Portfolio & CSV Export
  const [walletTransactions, setWalletTransactions] = useState<WalletTxHistoryItem[]>([]);
  const [weeklyPnl, setWeeklyPnl] = useState<WeeklyPnlBarPoint[]>([]);
  const [txLoading, setTxLoading] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);

  // Copy-Trading Strategies, Custom Followed Whales & Dismissed Entry Coins (Synced 24/7 on Server + Local Backup)
  const [copyStrategies, setCopyStrategies] = useState<CopyTradeStrategy[]>([]);
  const [followedWhales, setFollowedWhales] = useState<FollowedWhaleProfile[]>(
    getInitialHydratedFollowedWhales
  );
  const [dismissedEntryCoins, setDismissedEntryCoins] = useState<DismissedEntryCoin[]>(
    readLocalDismissedCoins
  );

  // Recent Activity Feed for Watchlist & Portfolio Coins (including drops/consolidation)
  const [coinActivities, setCoinActivities] = useState<CoinRecentActivityItem[]>([]);
  const [activitiesLoading, setActivitiesLoading] = useState(false);

  // Telegram 24/7 Push Notification Integration State
  const [telegramStatus, setTelegramStatus] = useState<TelegramStatusResponse | null>(null);
  const [telegramLoading, setTelegramLoading] = useState(false);
  const telegramLoadedRef = useRef(false);

  const [chartModalToken, setChartModalToken] = useState<{
    chainId?: string;
    mint: string;
    pairAddress: string;
    symbol: string;
    name?: string;
    priceUsd: number;
    url?: string;
    target50Price?: number;
    target2xPrice?: number;
    fibonacciLevels?: ChartFibonacciOverlayLevels | null;
  } | null>(null);

  const [browserPermission, setBrowserPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });

  const activeProfileWalletRef = useRef<string | null>(null);
  const walletSessionAddressRef = useRef<string | null>(null);
  const walletSessionVerifiedRef = useRef<boolean>(false);
  const profileSyncReadyRef = useRef(false);
  const sessionBootDoneRef = useRef(false);
  const tokensRef = useRef<SolanaTokenMarket[]>(tokens);
  tokensRef.current = tokens;
  const alertConfigRef = useRef<AlertRuleConfig>(alertConfig);
  alertConfigRef.current = alertConfig;
  const earlyPushEnabledRef = useRef<boolean>(earlyPushEnabled);
  earlyPushEnabledRef.current = earlyPushEnabled;
  const customPriceAlertsRef = useRef<Record<string, CustomPriceAlertTarget>>(customPriceAlerts);
  customPriceAlertsRef.current = customPriceAlerts;
  const followedWhalesRef = useRef<FollowedWhaleProfile[]>(followedWhales);
  followedWhalesRef.current = followedWhales;
  const lastFollowedWhalesSigRef = useRef<string>('');
  const lastCopyStrategiesSigRef = useRef<string>('');
  const lastTelegramStatusSigRef = useRef<string>('');
  const lastCoinActivitiesSigRef = useRef<string>('');
  const lastSyncedTgPayloadRef = useRef<string>('');

  const applyWalletProfileSnapshot = useCallback(
    (
      walletKey: string,
      p: WalletProfileState,
      whalesOverride?: FollowedWhaleProfile[],
      dismissedOverride?: DismissedEntryCoin[]
    ) => {
      const normKey = normalizeClientWalletKey(walletKey);
      activeProfileWalletRef.current = normKey;
      const localBackup = readAnyLocalBackupWhales(normKey);
      const serverList = filterDeletedClientWhales(p.followedWhales ?? []);
      const effectiveWhales = filterDeletedClientWhales(
        whalesOverride ??
          (serverList.length > 0
            ? mergeClientFollowedWhales(serverList, localBackup, normKey)
            : localBackup)
      );
      setFollowedWhales(effectiveWhales);
      lastFollowedWhalesSigRef.current = JSON.stringify(
        effectiveWhales.map((fw) => ({
          id: fw.id,
          addr: fw.walletAddress,
          owner: fw.ownerWalletAddress ?? normKey,
          active: fw.active,
          tg: fw.autoTelegramNotify,
          label: fw.label,
          summary: fw.lastActivitySummary,
          act: fw.recentActivities?.[0]?.signature ?? '',
        }))
      );
      writeScopedSavedWhales(normKey, effectiveWhales);
      writeBrowserWhalesVault(effectiveWhales);
      const effectiveDismissed = dismissedOverride ?? p.dismissedEntryCoins ?? [];
      setDismissedEntryCoins(effectiveDismissed);
      writeLocalDismissedCoins(effectiveDismissed);
      setCopyStrategies(p.copyTradeStrategies ?? []);
      setWatchlistMints(p.watchlistMints ?? []);
      setCustomMints(p.customMints ?? []);
      setCustomPriceAlerts(p.customPriceAlerts ?? {});
      if (p.alertConfig) {
        setAlertConfig({ ...DEFAULT_ALERT_CONFIG, ...p.alertConfig });
      }
      setEarlyPushEnabled(p.earlyPushEnabled !== false);

      try {
        localStorage.setItem(STORAGE_WATCHLIST_KEY, JSON.stringify(p.watchlistMints ?? []));
        localStorage.setItem(STORAGE_PRICE_ALERTS_KEY, JSON.stringify(p.customPriceAlerts ?? {}));
        localStorage.setItem(
          STORAGE_EARLY_WHALE_PUSH_KEY,
          String(p.earlyPushEnabled !== false)
        );
        if (p.alertConfig) {
          localStorage.setItem(STORAGE_ALERT_CONFIG_KEY, JSON.stringify(p.alertConfig));
        }
      } catch {
        // Ignore storage quota issues
      }

      window.setTimeout(() => {
        profileSyncReadyRef.current = true;
      }, 60);
    },
    []
  );

  const loadWalletProfile = useCallback(
    async (sessionTokenOverride?: string, targetWalletHint?: string) => {
      profileSyncReadyRef.current = false;
      const fallbackKey = normalizeClientWalletKey(
        targetWalletHint ?? walletSessionAddressRef.current ?? 'guest'
      );
      const hasVerifiedSession = Boolean(
        (typeof sessionTokenOverride === 'string' && sessionTokenOverride.trim()) ||
          getInMemorySessionToken() ||
          walletSessionVerifiedRef.current
      );
      if (!hasVerifiedSession) {
        const localFallback = filterDeletedClientWhales(readAnyLocalBackupWhales(fallbackKey));
        setFollowedWhales(localFallback);
        activeProfileWalletRef.current = fallbackKey;
        profileSyncReadyRef.current = true;
        return;
      }
      try {
        const res = await fetch('/api/wallet/profile', {
          credentials: 'same-origin',
          headers: getSessionAuthHeaders(sessionTokenOverride),
        });
        if (!res.ok) {
          const localFallback = readAnyLocalBackupWhales(fallbackKey);
          if (localFallback.length > 0) {
            setFollowedWhales(localFallback);
          }
          profileSyncReadyRef.current = true;
          return;
        }
        const data = await safeParseJsonResponse<WalletProfileResponse>(
          res,
          'Failed to read wallet profile.'
        );
        const normKey = normalizeClientWalletKey(data.walletKey);
        const p = data.profile;

        const serverWhales = filterDeletedClientWhales(p.followedWhales ?? []);
        const localBackup = readAnyLocalBackupWhales(normKey);
        const mergedWhales = filterDeletedClientWhales(
          serverWhales.length > 0
            ? mergeClientFollowedWhales(serverWhales, localBackup, normKey)
            : localBackup
        );
        let effectiveWhales = mergedWhales;

        const serverAddrs = new Set(
          serverWhales.map((w) => normalizeClientWhaleAddrKey(w.walletAddress))
        );
        const missingOnServer = mergedWhales.some(
          (w) => !serverAddrs.has(normalizeClientWhaleAddrKey(w.walletAddress))
        );

        if (
          data.isAuthenticated &&
          mergedWhales.length > 0 &&
          (serverWhales.length === 0 || missingOnServer)
        ) {
          try {
            const saveRes = await fetch('/api/whales/follow/save', {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json',
                ...getSessionAuthHeaders(sessionTokenOverride),
              },
              body: JSON.stringify({ whales: mergedWhales }),
            });
            if (saveRes.ok) {
              const saveData = await safeParseJsonResponse<{
                followedWhales?: FollowedWhaleProfile[];
              }>(saveRes, 'Failed to sync followed whales list.');
              if (Array.isArray(saveData.followedWhales) && saveData.followedWhales.length > 0) {
                effectiveWhales = filterDeletedClientWhales(saveData.followedWhales);
              }
            }
          } catch {
            // Keep mergedWhales if network hiccups
          }
        }

        const serverDismissed = p.dismissedEntryCoins ?? [];
        const localDismissedBackup = readLocalDismissedCoins();
        const effectiveDismissed =
          serverDismissed.length > 0 ? serverDismissed : localDismissedBackup;

        applyWalletProfileSnapshot(normKey, p, effectiveWhales, effectiveDismissed);
      } catch {
        const localFallback = readAnyLocalBackupWhales(fallbackKey);
        if (localFallback.length > 0) {
          setFollowedWhales(localFallback);
        }
        profileSyncReadyRef.current = true;
      }
    },
    [applyWalletProfileSnapshot]
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_WATCHLIST_KEY, JSON.stringify(watchlistMints));
    } catch {
      // Ignore storage quota issues
    }
  }, [watchlistMints]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ALERT_CONFIG_KEY, JSON.stringify(alertConfig));
    } catch {
      // Ignore storage quota issues
    }
  }, [alertConfig]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_EARLY_WHALE_PUSH_KEY, String(earlyPushEnabled));
    } catch {
      // Ignore storage quota issues
    }
  }, [earlyPushEnabled]);

  useEffect(() => {
    writeLocalDismissedCoins(dismissedEntryCoins);
  }, [dismissedEntryCoins]);

  useEffect(() => {
    walletSessionAddressRef.current = walletSession?.address ?? null;
    walletSessionVerifiedRef.current = Boolean(
      walletSession?.verified && walletSession.provider !== 'manual'
    );
  }, [walletSession?.address, walletSession?.verified, walletSession?.provider]);

  useEffect(() => {
    const isVerified = Boolean(walletSession?.verified && walletSession.provider !== 'manual');
    const expectedKey = normalizeClientWalletKey(walletSession?.address ?? 'guest');
    if (!isVerified || !profileSyncReadyRef.current || activeProfileWalletRef.current !== expectedKey) {
      return;
    }
    const timer = window.setTimeout(() => {
      void fetch('/api/wallet/profile', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...getSessionAuthHeaders(),
        },
        body: JSON.stringify({
          watchlistMints,
          customMints,
          customPriceAlerts,
          alertConfig,
          earlyPushEnabled,
          dismissedEntryCoins,
        }),
      }).catch(() => {
        // Non-blocking wallet profile persistence
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    walletSession?.address,
    walletSession?.verified,
    walletSession?.provider,
    watchlistMints,
    customMints,
    customPriceAlerts,
    alertConfig,
    earlyPushEnabled,
    dismissedEntryCoins,
  ]);

  const refreshSavedWallets = useCallback(async () => {
    try {
      const list = await fetchSavedWalletsRegistry();
      setSavedWallets(list);
    } catch {
      // Non-blocking registry fetch
    }
  }, []);

  const fetchWalletOnChain = useCallback(
    async (
      meta: {
        address: string;
        provider: WalletProviderType;
        walletChain?: string;
        isEvm?: boolean;
        verified: boolean;
        authMethod?: 'onchain_tx' | 'ed25519_sig' | 'evm_typed_data_v4' | 'evm_personal_sign' | 'manual';
        onChainVerified?: boolean;
        onChainTxSignature?: string;
        signature?: string;
        verifiedAt?: string;
        lastActivityAt?: number;
      },
      options?: { timeoutMs?: number; forceRefresh?: boolean }
    ) => {
      const cleanAddress = meta.address?.trim();
      if (!cleanAddress || !isValidSupportedAddress(cleanAddress)) {
        throw new Error('Invalid Solana/EVM wallet address for RPC sync.');
      }
      const isEvm = Boolean(meta.isEvm) || isValidEvmAddress(cleanAddress);
      const resolvedChain = meta.walletChain || (isEvm ? 'base' : 'solana');
      const timeoutMs = options?.timeoutMs ?? 12_000;
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

      let res: Response;
      try {
        const params = new URLSearchParams();
        if (isEvm) params.set('chain', resolvedChain);
        if (options?.forceRefresh) params.set('refresh', '1');
        const qs = params.toString();
        res = await fetch(`/api/solana/wallet/${encodeURIComponent(cleanAddress)}${qs ? `?${qs}` : ''}`, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw new Error(
            `Connection to ${isEvm ? resolvedChain.toUpperCase() : 'Solana Mainnet'} RPC timed out (${Math.round(timeoutMs / 1000)}s).`
          );
        }
        throw new Error('Failed to reach network RPC server. Please check your connection.');
      } finally {
        window.clearTimeout(timeoutId);
      }

      const data = await safeParseJsonResponse<
        Omit<WalletSession, 'provider' | 'verified' | 'signature' | 'verifiedAt'>
      >(res, 'Failed to fetch wallet data from the RPC network.');

      setWalletSession({
        ...data,
        provider: meta.provider,
        walletChain: data.walletChain ?? resolvedChain,
        isEvm: data.isEvm ?? isEvm,
        verified: meta.verified,
        authMethod:
          meta.authMethod ??
          (meta.onChainVerified
            ? 'onchain_tx'
            : meta.verified
            ? isEvm
              ? 'evm_typed_data_v4'
              : 'ed25519_sig'
            : 'manual'),
        onChainVerified: Boolean(meta.onChainVerified),
        onChainTxSignature: meta.onChainTxSignature,
        signature: meta.signature,
        verifiedAt: meta.verifiedAt,
        lastActivityAt: meta.lastActivityAt ?? Date.now(),
        fetchedAt: data.fetchedAt ?? new Date().toISOString(),
      });

      // Automatically include user's token mints/contracts in market monitoring
      const holdingMints = (data.tokens ?? []).slice(0, 12).map((t) => t.mint);
      if (holdingMints.length > 0) {
        setCustomMints((prev) => Array.from(new Set([...prev, ...holdingMints])));
      }
    },
    []
  );

  const persistWalletSessionMeta = useCallback(
    async (
      meta: {
        address: string;
        provider: WalletProviderType;
        walletChain?: string;
        isEvm?: boolean;
        verified: boolean;
        authMethod?: 'onchain_tx' | 'ed25519_sig' | 'evm_typed_data_v4' | 'evm_personal_sign' | 'manual';
        onChainVerified?: boolean;
        onChainTxSignature?: string;
        signature?: string;
        verifiedAt?: string;
        sessionToken?: string;
      }
    ): Promise<string | undefined> => {
      if (!meta.verified || meta.provider === 'manual' || meta.authMethod === 'manual') {
        return undefined;
      }
      try {
        if (meta.sessionToken) {
          setInMemorySessionToken(meta.sessionToken);
        }
        const res = await fetch('/api/auth/session', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...getSessionAuthHeaders(meta.sessionToken),
          },
          body: JSON.stringify({
            address: meta.address,
            provider: meta.provider,
            walletChain: meta.walletChain,
            isEvm: meta.isEvm,
            verified: meta.verified,
            authMethod: meta.authMethod,
            onChainVerified: meta.onChainVerified,
            onChainTxSignature: meta.onChainTxSignature,
            signature: meta.signature,
            verifiedAt: meta.verifiedAt,
          }),
        });
        if (res.ok) {
          const data = await safeParseJsonResponse<{ sessionToken?: string }>(
            res,
            'Failed to save wallet session.'
          );
          if (data.sessionToken) {
            setInMemorySessionToken(data.sessionToken);
            return data.sessionToken;
          }
        }
      } catch {
        // Ignore session save failures so wallet UX still proceeds
      }
      return meta.sessionToken;
    },
    []
  );

  const handleWalletAuthenticated = useCallback(
    async (payload: {
      address: string;
      provider: WalletProviderType;
      walletChain?: string;
      isEvm?: boolean;
      verified: boolean;
      authMethod?: 'onchain_tx' | 'ed25519_sig' | 'evm_typed_data_v4' | 'evm_personal_sign' | 'manual';
      onChainVerified?: boolean;
      onChainTxSignature?: string;
      signature?: string;
      verifiedAt?: string;
      sessionToken?: string;
      profile?: WalletProfileState;
    }) => {
      setAuthError(null);
      setWalletRefreshError(null);

      const isEvm = Boolean(payload.isEvm) || isValidEvmAddress(payload.address);
      const resolvedChain = payload.walletChain || (isEvm ? 'base' : 'solana');
      const chainMeta = getPumpFunChainMeta(resolvedChain, payload.address);
      const resolvedAuthMethod =
        payload.authMethod ??
        (payload.onChainVerified
          ? 'onchain_tx'
          : payload.verified
          ? isEvm
            ? 'evm_typed_data_v4'
            : 'ed25519_sig'
          : 'manual');
      const isCryptographicallyVerified = Boolean(
        payload.verified && payload.provider !== 'manual' && resolvedAuthMethod !== 'manual'
      );

      let effectiveToken = payload.sessionToken;
      if (isCryptographicallyVerified) {
        if (effectiveToken) {
          setInMemorySessionToken(effectiveToken);
        } else {
          effectiveToken = await persistWalletSessionMeta({
            ...payload,
            authMethod: resolvedAuthMethod,
            walletChain: resolvedChain,
            isEvm,
          });
        }
      } else {
        setInMemorySessionToken(null);
        effectiveToken = undefined;
      }

      recordPrivateDeviceWallet({
        address: payload.address,
        provider: payload.provider,
        walletChain: resolvedChain,
        authMethod: resolvedAuthMethod,
        onChainVerified: Boolean(payload.onChainVerified),
        onChainTxSignature: payload.onChainTxSignature,
      });

      walletSessionAddressRef.current = payload.address;
      walletSessionVerifiedRef.current = isCryptographicallyVerified;
      const loginOwnerKey = normalizeClientWalletKey(payload.address);
      const guestDrafts =
        activeProfileWalletRef.current === 'guest' || !activeProfileWalletRef.current
          ? mergeClientFollowedWhales(followedWhalesRef.current, readScopedSavedWhales('guest'), 'guest')
          : [];

      if (payload.profile) {
        profileSyncReadyRef.current = false;
        applyWalletProfileSnapshot(loginOwnerKey, payload.profile);
      }

      // Immediately switch to Portfolio view without blocking on multi-call RPC sync
      setWalletSession((prev) => ({
        address: payload.address,
        solBalance: prev && prev.address === payload.address ? prev.solBalance : 0,
        solPriceUsd: prev && prev.address === payload.address ? prev.solPriceUsd : 0,
        solUsdValue: prev && prev.address === payload.address ? prev.solUsdValue : 0,
        nativeSymbol: chainMeta.nativeSymbol,
        nativeBalance: prev && prev.address === payload.address ? prev.nativeBalance : 0,
        nativePriceUsd: prev && prev.address === payload.address ? prev.nativePriceUsd : 0,
        nativeUsdValue: prev && prev.address === payload.address ? prev.nativeUsdValue : 0,
        totalUsdValue: prev && prev.address === payload.address ? prev.totalUsdValue : 0,
        tokens: prev && prev.address === payload.address ? prev.tokens : [],
        provider: payload.provider,
        walletChain: resolvedChain,
        isEvm,
        verified: isCryptographicallyVerified,
        authMethod: resolvedAuthMethod,
        onChainVerified: Boolean(payload.onChainVerified),
        onChainTxSignature: payload.onChainTxSignature,
        signature: payload.signature,
        verifiedAt: payload.verifiedAt,
        lastActivityAt: Date.now(),
      }));
      sessionBootDoneRef.current = true;
      setWalletRefreshing(true);
      setWalletRefreshStatus({
        attempt: 1,
        maxAttempts: 1,
        phase: isEvm
          ? `Syncing ${chainMeta.nativeSymbol} (${chainMeta.label}) balance via EVM RPC...`
          : 'Syncing SOL & SPL token balances via Solana RPC...',
      });
      setActiveView('portfolio');
      void refreshSavedWallets();

      void (async () => {
        try {
          const scopedForWallet = readAnyLocalBackupWhales(loginOwnerKey);
          const preLoginWhales = filterDeletedClientWhales(
            mergeClientFollowedWhales(
              guestDrafts.map((w) => ({ ...w, ownerWalletAddress: loginOwnerKey })),
              scopedForWallet,
              loginOwnerKey
            )
          );
          if (preLoginWhales.length > 0) {
            writeScopedSavedWhales(loginOwnerKey, preLoginWhales);
            writeBrowserWhalesVault(preLoginWhales);
            if (isCryptographicallyVerified) {
              try {
                const saveRes = await fetch('/api/whales/follow/save', {
                  method: 'POST',
                  credentials: 'same-origin',
                  headers: {
                    'Content-Type': 'application/json',
                    ...getSessionAuthHeaders(effectiveToken),
                  },
                  body: JSON.stringify({ whales: preLoginWhales }),
                });
                if (saveRes.ok) {
                  const saveData = (await saveRes.json()) as {
                    followedWhales?: FollowedWhaleProfile[];
                  };
                  if (Array.isArray(saveData.followedWhales)) {
                    const synced = filterDeletedClientWhales(saveData.followedWhales);
                    setFollowedWhales(synced);
                    writeScopedSavedWhales(loginOwnerKey, synced);
                    writeBrowserWhalesVault(synced);
                  }
                }
              } catch {
                // Non-blocking pre-login whale sync
              }
            }
          }
          if (!payload.profile) {
            await loadWalletProfile(isCryptographicallyVerified ? effectiveToken : undefined, payload.address);
          }
          await fetchWalletOnChain({
            ...payload,
            authMethod: resolvedAuthMethod,
            walletChain: resolvedChain,
            isEvm,
          });
        } catch (err) {
          setWalletRefreshError(
            err instanceof Error
              ? `${err.message} Click "Retry" to sync again.`
              : 'Failed to sync wallet balance from the RPC network.'
          );
        } finally {
          setWalletRefreshing(false);
          setWalletRefreshStatus(null);
        }
      })();
    },
    [
      applyWalletProfileSnapshot,
      fetchWalletOnChain,
      loadWalletProfile,
      persistWalletSessionMeta,
      refreshSavedWallets,
    ]
  );

  const handleRefreshWallet = async () => {
    if (!walletSession || walletRefreshing) return;

    const maxAttempts = 3;
    const timeoutMs = 12_000;
    const isEvm = Boolean(walletSession.isEvm) || isValidEvmAddress(walletSession.address);
    const resolvedChain = walletSession.walletChain || (isEvm ? 'base' : 'solana');
    setWalletRefreshing(true);
    setWalletRefreshError(null);

    try {
      let targetAddress = walletSession.address;

      if (walletSession.provider !== 'manual') {
        const providerNameMap: Record<WalletProviderType, string> = {
          phantom: isEvm ? 'Phantom EVM' : 'Phantom',
          solflare: 'Solflare',
          backpack: 'Backpack',
          bitget: isEvm ? 'Bitget Wallet EVM' : 'Bitget Wallet',
          metamask: 'MetaMask',
          rabby: 'Rabby Wallet',
          okx: 'OKX Wallet',
          coinbase: 'Coinbase Wallet',
          trust: isEvm ? 'Trust Wallet EVM' : 'Trust Wallet',
          evm: 'Web3 Wallet (EVM)',
          manual: 'Read-Only',
        };
        const providerName = providerNameMap[walletSession.provider] || walletSession.provider;
        setWalletRefreshStatus({
          attempt: 1,
          maxAttempts,
          phase: `Reconnecting ${providerName} session...`,
        });
        const rebind = await Promise.race([
          trySilentReconnectProvider(walletSession.provider, isEvm),
          new Promise<{ reconnected: false }>((resolve) =>
            window.setTimeout(() => resolve({ reconnected: false }), walletSession.provider === 'phantom' ? 1800 : 1200)
          ),
        ]);
        if (
          rebind.reconnected &&
          rebind.address &&
          Boolean(isValidEvmAddress(rebind.address)) === isEvm
        ) {
          targetAddress = rebind.address;
        }
      }

      let lastErr: Error | null = null;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        setWalletRefreshStatus({
          attempt,
          maxAttempts,
          phase:
            attempt === 1
              ? isEvm
                ? `Syncing balance via ${resolvedChain.toUpperCase()} RPC...`
                : 'Syncing SOL & SPL token balances via Solana RPC...'
              : `RPC slow or disconnected — retrying (${attempt}/${maxAttempts})...`,
        });

        try {
          await fetchWalletOnChain(
            {
              address: targetAddress,
              provider: walletSession.provider,
              walletChain: resolvedChain,
              isEvm,
              verified: walletSession.verified,
              authMethod: walletSession.authMethod,
              onChainVerified: walletSession.onChainVerified,
              onChainTxSignature: walletSession.onChainTxSignature,
              signature: walletSession.signature,
              verifiedAt: walletSession.verifiedAt,
              lastActivityAt: Date.now(),
            },
            { timeoutMs, forceRefresh: true }
          );
          setWalletRefreshError(null);
          return;
        } catch (err) {
          lastErr =
            err instanceof Error
              ? err
              : new Error('Failed to sync wallet balance from the RPC network.');

          if (attempt < maxAttempts) {
            const backoffMs = 700 * attempt;
            setWalletRefreshStatus({
              attempt,
              maxAttempts,
              phase: `Failed to reach RPC (${lastErr.message}). Retrying automatically...`,
            });
            await new Promise((resolve) => window.setTimeout(resolve, backoffMs));
          }
        }
      }

      const finalMsg =
        lastErr?.message ||
        'Failed to sync wallet balance after 3 RPC attempts.';
      setWalletRefreshError(
        `${finalMsg} Click "Retry" to re-sync your ${walletSession.provider} session.`
      );
    } finally {
      setWalletRefreshing(false);
      setWalletRefreshStatus(null);
    }
  };

  const walletSilentSyncInFlightRef = useRef(false);

  // Real-time 5-second automatic RPC balance & USD valuation sync for connected personal wallet
  useEffect(() => {
    const connectedAddr = walletSession?.address;
    if (!connectedAddr) return;

    const runSilentSync = async () => {
      if (walletSilentSyncInFlightRef.current || walletRefreshing) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      const cur = walletSessionRef.current;
      if (!cur || cur.address !== connectedAddr) return;

      walletSilentSyncInFlightRef.current = true;
      try {
        await fetchWalletOnChain(
          {
            address: cur.address,
            provider: cur.provider,
            walletChain: cur.walletChain,
            isEvm: cur.isEvm,
            verified: cur.verified,
            authMethod: cur.authMethod,
            onChainVerified: cur.onChainVerified,
            onChainTxSignature: cur.onChainTxSignature,
            signature: cur.signature,
            verifiedAt: cur.verifiedAt,
            lastActivityAt: cur.lastActivityAt ?? Date.now(),
          },
          { timeoutMs: 8_000, forceRefresh: false }
        );
      } catch {
        // Silent background 5s poll preserves last valid USD balance if a public RPC briefly hiccups
      } finally {
        walletSilentSyncInFlightRef.current = false;
      }
    };

    const interval = window.setInterval(() => {
      void runSilentSync();
    }, 5_000);

    return () => window.clearInterval(interval);
  }, [walletSession?.address, walletRefreshing, fetchWalletOnChain]);

  const handleUpgradeAuth = async (provider: 'phantom' | 'solflare' | 'bitget') => {
    setAuthError(null);
    setWalletRefreshError(null);
    try {
      const currentKey = normalizeClientWalletKey(walletSession?.address ?? 'guest');
      const preUpgradeWhales = mergeClientFollowedWhales(
        followedWhales,
        readScopedSavedWhales(currentKey),
        currentKey
      );
      const auth = await connectAndAuthenticateWallet(provider, {
        preLoginWhales: preUpgradeWhales,
      });
      const nextMeta = {
        address: auth.address,
        provider,
        walletChain: 'solana',
        isEvm: false,
        verified: auth.verified,
        authMethod: 'ed25519_sig' as const,
        onChainVerified: false,
        signature: auth.signature,
        verifiedAt: auth.verifiedAt,
        sessionToken: auth.sessionToken,
      };
      let effectiveToken = auth.sessionToken;
      if (effectiveToken) {
        setInMemorySessionToken(effectiveToken);
      } else {
        effectiveToken = await persistWalletSessionMeta(nextMeta);
      }
      recordPrivateDeviceWallet({
        address: auth.address,
        provider,
        walletChain: 'solana',
        authMethod: 'ed25519_sig',
        onChainVerified: false,
      });
      walletSessionAddressRef.current = auth.address;
      walletSessionVerifiedRef.current = true;
      if (auth.profile) {
        profileSyncReadyRef.current = false;
        applyWalletProfileSnapshot(auth.address, auth.profile);
      } else {
        if (preUpgradeWhales.length > 0) {
          try {
            await fetch('/api/whales/follow/save', {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json',
                ...getSessionAuthHeaders(effectiveToken),
              },
              body: JSON.stringify({ whales: preUpgradeWhales }),
            });
          } catch {
            // Non-blocking sync
          }
        }
        await loadWalletProfile(effectiveToken);
      }
      setWalletSession((prev) =>
        prev
          ? {
              ...prev,
              address: auth.address,
              provider,
              walletChain: 'solana',
              isEvm: false,
              verified: auth.verified,
              authMethod: 'ed25519_sig',
              signature: auth.signature,
              verifiedAt: auth.verifiedAt,
            }
          : prev
      );
      void refreshSavedWallets();
      await fetchWalletOnChain(nextMeta);
    } catch (err) {
      setWalletRefreshError(
        err instanceof Error ? err.message : 'Failed to verify wallet signature.'
      );
    }
  };

  const handleUpgradeEvmAuth = async (provider: EvmWalletType) => {
    setAuthError(null);
    setWalletRefreshError(null);
    const targetChain = (walletSession?.walletChain || 'base') as EvmChainKey;
    try {
      const currentKey = normalizeClientWalletKey(walletSession?.address ?? 'guest');
      const preUpgradeWhales = mergeClientFollowedWhales(
        followedWhales,
        readScopedSavedWhales(currentKey),
        currentKey
      );
      const auth = await connectAndAuthenticateEvmWallet(provider, {
        targetChain,
        preLoginWhales: preUpgradeWhales,
      });
      const nextMeta = {
        address: auth.address,
        provider: auth.provider,
        walletChain: auth.walletChain,
        isEvm: true,
        verified: auth.verified,
        authMethod: auth.authMethod,
        onChainVerified: false,
        signature: auth.signature,
        verifiedAt: auth.verifiedAt,
        sessionToken: auth.sessionToken,
      };
      if (auth.sessionToken) {
        setInMemorySessionToken(auth.sessionToken);
      }
      recordPrivateDeviceWallet({
        address: auth.address,
        provider: auth.provider,
        walletChain: auth.walletChain,
        authMethod: auth.authMethod,
        onChainVerified: false,
      });
      walletSessionAddressRef.current = auth.address;
      walletSessionVerifiedRef.current = true;
      if (auth.profile) {
        profileSyncReadyRef.current = false;
        applyWalletProfileSnapshot(auth.address, auth.profile);
      }
      setWalletSession((prev) =>
        prev
          ? {
              ...prev,
              address: auth.address,
              provider: auth.provider,
              walletChain: auth.walletChain,
              isEvm: true,
              verified: auth.verified,
              authMethod: auth.authMethod,
              signature: auth.signature,
              verifiedAt: auth.verifiedAt,
            }
          : prev
      );
      void refreshSavedWallets();
      await fetchWalletOnChain(nextMeta);
    } catch (err) {
      setWalletRefreshError(
        err instanceof Error ? err.message : 'Failed to verify EVM EIP-712 signature.'
      );
    }
  };

  const handleUpgradeOnChainAuth = async (provider: 'phantom' | 'solflare' | 'bitget') => {
    setAuthError(null);
    setWalletRefreshError(null);
    setWalletRefreshing(true);
    setWalletRefreshStatus({
      attempt: 1,
      maxAttempts: 1,
      phase: `Preparing on-chain signature transaction (${provider})...`,
    });
    try {
      const currentKey = normalizeClientWalletKey(walletSession?.address ?? 'guest');
      const preUpgradeWhales = mergeClientFollowedWhales(
        followedWhales,
        readScopedSavedWhales(currentKey),
        currentKey
      );
      const auth = await connectAndAuthenticateWalletOnChain(provider, {
        preLoginWhales: preUpgradeWhales,
        onStep: (step) =>
          setWalletRefreshStatus({
            attempt: 1,
            maxAttempts: 1,
            phase: step,
          }),
      });
      const nextMeta = {
        address: auth.address,
        provider,
        walletChain: 'solana',
        isEvm: false,
        verified: auth.verified,
        authMethod: 'onchain_tx' as const,
        onChainVerified: auth.onChainVerified,
        onChainTxSignature: auth.onChainTxSignature,
        signature: auth.onChainTxSignature,
        verifiedAt: auth.verifiedAt,
        sessionToken: auth.sessionToken,
      };
      if (auth.sessionToken) {
        setInMemorySessionToken(auth.sessionToken);
      }
      walletSessionAddressRef.current = auth.address;
      walletSessionVerifiedRef.current = true;
      if (auth.profile) {
        profileSyncReadyRef.current = false;
        applyWalletProfileSnapshot(auth.address, auth.profile);
      }
      setWalletSession((prev) =>
        prev
          ? {
              ...prev,
              address: auth.address,
              provider,
              walletChain: 'solana',
              isEvm: false,
              verified: auth.verified,
              authMethod: 'onchain_tx',
              onChainVerified: auth.onChainVerified,
              onChainTxSignature: auth.onChainTxSignature,
              signature: auth.onChainTxSignature,
              verifiedAt: auth.verifiedAt,
            }
          : prev
      );
      void refreshSavedWallets();
      await fetchWalletOnChain(nextMeta);
    } catch (err) {
      setWalletRefreshError(
        err instanceof Error
          ? err.message
          : 'Failed to complete Solana Memo on-chain signature.'
      );
    } finally {
      setWalletRefreshing(false);
      setWalletRefreshStatus(null);
    }
  };

  const handleDisconnect = useCallback(
    async (reasonNotice?: string) => {
      const disconnectingKey = normalizeClientWalletKey(walletSession?.address ?? 'guest');
      const wasVerifiedSession = Boolean(walletSession?.verified && walletSession.provider !== 'manual');
      const whalesToPreserve = filterDeletedClientWhales(
        mergeClientFollowedWhales(
          followedWhalesRef.current,
          readAnyLocalBackupWhales(disconnectingKey),
          disconnectingKey
        )
      );
      if (whalesToPreserve.length > 0) {
        writeScopedSavedWhales(disconnectingKey, whalesToPreserve);
        writeBrowserWhalesVault(whalesToPreserve);
        if (wasVerifiedSession) {
          try {
            await fetch('/api/whales/follow/save', {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json',
                ...getSessionAuthHeaders(),
              },
              body: JSON.stringify({ whales: whalesToPreserve }),
            });
          } catch {
            // Ignore network errors while preserving wallet-scoped local backup
          }
        }
      }

      if (walletSession) {
        if (walletSession.provider === 'phantom') {
          await Promise.race([
            disconnectWalletProvider(walletSession.provider),
            new Promise<void>((resolve) => window.setTimeout(resolve, 600)),
          ]);
        } else {
          // Non-blocking disconnect for non-Phantom providers so UI never stalls
          void disconnectWalletProvider(walletSession.provider);
        }
      }
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers: getSessionAuthHeaders(),
        });
      } catch {
        // Ignore network failure
      }
      setInMemorySessionToken(null);
      walletSessionAddressRef.current = null;
      walletSessionVerifiedRef.current = false;
      lastFollowedWhalesSigRef.current = '';
      setWalletSession(null);
      setWalletRefreshStatus(null);
      setWalletRefreshError(null);
      setWalletTransactions([]);
      setWeeklyPnl([]);
      setSentimentResult(null);
      setToastAlert(null);
      if (reasonNotice) {
        setAuthError(reasonNotice);
      }
      await loadWalletProfile('');
    },
    [loadWalletProfile, walletSession]
  );

  const triggerNotificationEffects = useCallback(
    (event: VolumeAlertEvent) => {
      setToastAlert(event);
      if (alertConfig.soundEnabled) {
        playVolumeAlertChime();
      }
      if (
        alertConfig.browserNotifyEnabled &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification(`Volume Spike ${event.symbol} (${event.spikeMultiplier.toFixed(1)}x)`, {
            body: `5m Vol ${formatCompactUsd(event.volume5m)} · Price ${formatPrice(event.priceUsd)} (${formatSignedPct(event.priceChange5m)})`,
          });
        } catch {
          // Ignore browser notification failure
        }
      }
    },
    [alertConfig.browserNotifyEnabled, alertConfig.soundEnabled]
  );

  const evaluateVolumeSpikes = useCallback(
    (latestTokens: SolanaTokenMarket[]) => {
      if (!alertConfig.enabled) return;
      const now = Date.now();
      const cooldownMs = 3 * 60 * 1000;
      const newlyTriggered: VolumeAlertEvent[] = [];

      const freqMode = alertConfig.frequencyMode ?? 'all';
      for (const token of latestTokens) {
        if (
          isTokenStrictlySlBanned({
            mint: token.mint,
            pairAddress: token.pairAddress,
            symbol: token.symbol,
            chainId: token.chainId,
            marketCap: token.marketCap,
          })
        ) {
          continue;
        }
        const meetsFrequencyFilter =
          freqMode === 'vol_100k'
            ? token.volume5m >= 100_000 || token.volume1h >= 100_000
            : freqMode === 'whale_70'
            ? token.volume5m >= 100_000 &&
              token.volumeSpikeRatio >= Math.max(alertConfig.multiplierThreshold, 3.0)
            : true;

        if (
          meetsFrequencyFilter &&
          token.volumeSpikeRatio >= alertConfig.multiplierThreshold &&
          token.liquidityUsd >= alertConfig.minLiquidityUsd &&
          token.volume5m >= alertConfig.minVolume5mUsd
        ) {
          const sig = token.smartEntrySignal;
          if (alertConfig.onlyOptimalEntry !== false) {
            const isLateOrOverbought =
              Boolean(sig?.isOverbought) ||
              (sig ? sig.rsi14 > 70 : false) ||
              token.priceChange1h > 45 ||
              token.priceChange5m > 18;
            if (isLateOrOverbought || !sig?.meetsSmartEntry) {
              continue;
            }
          }

          const ev =
            token.smartEntrySignal?.expectancy ??
            evaluateCoinExpectancyProfile({
              priceUsd: token.priceUsd,
              liquidityUsd: token.liquidityUsd,
              marketCap: token.marketCap,
              buyPressurePct: token.buyRatio1h,
              rugSafetyScore: token.safetyScore ?? 72,
              mintAuthorityRenounced: token.riskLevel !== 'High',
              freezeAuthorityDisabled: token.riskLevel !== 'High',
              devDumpDetected: token.riskLevel === 'High',
              top10HoldersPct: null,
              priceChange1h: token.priceChange1h,
              priceChange24h: token.priceChange24h,
              tp1PctOverride: 25,
              tp2PctOverride: 50,
              slPctOverride: 10,
            });
          if (ev.expectedPct <= 0) {
            continue;
          }

          const lastAt = lastAlertedMintAt.current.get(token.mint) ?? 0;
          if (now - lastAt >= cooldownMs) {
            lastAlertedMintAt.current.set(token.mint, now);
            const avg5mBaseline = token.volume1h > 0 ? token.volume1h / 12 : token.volume5m;
            const sig = token.smartEntrySignal;
            const coherentRsiTag = sig
              ? sig.rsi14 < 30
                ? sig.atSupportDemand
                  ? `Oversold (RSI ${sig.rsi14.toFixed(1)} <30) + At Support/Demand`
                  : `Oversold (RSI ${sig.rsi14.toFixed(1)} <30)`
                : sig.rsi14 > 70
                ? `Overbought (RSI ${sig.rsi14.toFixed(1)} >70)`
                : sig.atSupportDemand
                ? `At Support/Demand (<=2% · RSI ${sig.rsi14.toFixed(1)})`
                : `RSI ${sig.rsi14.toFixed(1)} Neutral`
              : undefined;
            const evSummary = `EV+ E=+${ev.expectedPct.toFixed(2)}% (TP +25%..+50% · PF ${ev.profitFactor.toFixed(2)}x)`;
            newlyTriggered.push({
              id: `${token.mint}-${now}`,
              mint: token.mint,
              pairAddress: token.pairAddress,
              symbol: token.symbol,
              name: token.name,
              dexId: token.dexId,
              priceUsd: token.priceUsd,
              priceChange5m: token.priceChange5m,
              volume5m: token.volume5m,
              avg5mBaseline,
              spikeMultiplier: token.volumeSpikeRatio,
              buyRatio: token.buyRatio1h,
              timestamp: new Date(now).toISOString(),
              read: false,
              alertKind: 'volume_spike',
              note: coherentRsiTag ? `${coherentRsiTag} · ${evSummary}` : evSummary,
            });
          }
        }
      }

      if (newlyTriggered.length > 0) {
        for (const ev of newlyTriggered) {
          pushAlertInboxItem({
            id: `vol:${ev.id}`,
            kind: 'volume_spike',
            symbol: ev.symbol,
            mint: ev.mint,
            chainId: ev.chainId || 'solana',
            title: `${ev.symbol} · Volume Spike ${ev.spikeMultiplier.toFixed(1)}x`,
            detail: ev.note || `5m move ${ev.priceChange5m >= 0 ? '+' : ''}${ev.priceChange5m.toFixed(1)}%`,
            priceUsd: ev.priceUsd,
          });
        }
        setAlerts((prev) => [...newlyTriggered, ...prev].slice(0, 50));
        triggerNotificationEffects(newlyTriggered[0]);
      }
    },
    [alertConfig, triggerNotificationEffects]
  );

  const evaluateCustomPriceAlerts = useCallback(
    (latestTokens: SolanaTokenMarket[]) => {
      const now = Date.now();
      const cooldownMs = 3 * 60 * 1000;

      for (const token of latestTokens) {
        const target = customPriceAlerts[token.mint];
        if (!target || token.priceUsd <= 0) continue;

        if (target.abovePrice && token.priceUsd >= target.abovePrice) {
          const aboveTarget = target.abovePrice;
          const key = `${token.mint}:above`;
          const lastAt = lastPriceAlertAt.current.get(key) ?? 0;
          if (now - lastAt >= cooldownMs) {
            lastPriceAlertAt.current.set(key, now);
            setPriceToastAlert({
              mint: token.mint,
              pairAddress: token.pairAddress,
              symbol: token.symbol,
              direction: 'above',
              targetPrice: aboveTarget,
              currentPrice: token.priceUsd,
            });
            setAlerts((prev) =>
              [
                {
                  id: `price-above-${token.mint}-${now}`,
                  mint: token.mint,
                  pairAddress: token.pairAddress,
                  symbol: token.symbol,
                  name: token.name,
                  dexId: token.dexId,
                  priceUsd: token.priceUsd,
                  priceChange5m: token.priceChange5m,
                  volume5m: token.volume5m,
                  avg5mBaseline: token.volume1h > 0 ? token.volume1h / 12 : token.volume5m,
                  spikeMultiplier: token.volumeSpikeRatio,
                  buyRatio: token.buyRatio1h,
                  timestamp: new Date(now).toISOString(),
                  read: false,
                  alertKind: 'price_target' as const,
                  note: `Upper Price Target >= ${formatPrice(aboveTarget)} reached`,
                },
                ...prev,
              ].slice(0, 60)
            );
            if (alertConfig.soundEnabled) playVolumeAlertChime();
            if (
              alertConfig.browserNotifyEnabled &&
              typeof window !== 'undefined' &&
              'Notification' in window &&
              Notification.permission === 'granted'
            ) {
              try {
                new Notification(`Upper Price Target ${token.symbol} Reached`, {
                  body: `Price ${formatPrice(token.priceUsd)} broke above target >= ${formatPrice(aboveTarget)}`,
                });
              } catch {
                // Ignore browser notification failure
              }
            }
          }
        }

        const retestZone = target.isRetestSupport
          ? target.retestSupportPrice ?? target.belowPrice ?? null
          : null;

        if (retestZone && retestZone > 0) {
          const prevArm = retestArmedClientRef.current.get(token.mint);
          const armState =
            !prevArm || prevArm.updatedAt !== target.updatedAt
              ? {
                  updatedAt: target.updatedAt,
                  bouncedAbove: token.priceUsd >= retestZone * 1.003,
                }
              : prevArm;

          if (token.priceUsd >= retestZone * 1.003) {
            armState.bouncedAbove = true;
          }
          retestArmedClientRef.current.set(token.mint, armState);

          const dippedMeaningfully = token.priceUsd <= retestZone * 0.997;
          if (token.priceUsd <= retestZone * 1.002 && (armState.bouncedAbove || dippedMeaningfully)) {
            const key = `${token.mint}:retest`;
            const lastAt = lastPriceAlertAt.current.get(key) ?? 0;
            if (now - lastAt >= cooldownMs) {
              lastPriceAlertAt.current.set(key, now);
              armState.bouncedAbove = false;
              retestArmedClientRef.current.set(token.mint, armState);

              setPriceToastAlert({
                mint: token.mint,
                pairAddress: token.pairAddress,
                symbol: token.symbol,
                direction: 'retest',
                targetPrice: retestZone,
                currentPrice: token.priceUsd,
              });
              setAlerts((prev) =>
                [
                  {
                    id: `retest-support-${token.mint}-${now}`,
                    mint: token.mint,
                    pairAddress: token.pairAddress,
                    symbol: token.symbol,
                    name: token.name,
                    dexId: token.dexId,
                    priceUsd: token.priceUsd,
                    priceChange5m: token.priceChange5m,
                    volume5m: token.volume5m,
                    avg5mBaseline: token.volume1h > 0 ? token.volume1h / 12 : token.volume5m,
                    spikeMultiplier: token.volumeSpikeRatio,
                    buyRatio: token.buyRatio1h,
                    timestamp: new Date(now).toISOString(),
                    read: false,
                    alertKind: 'price_target' as const,
                    note: `Technical Support Re-test ~ ${formatPrice(retestZone)} triggered (pullback)`,
                  },
                  ...prev,
                ].slice(0, 60)
              );
              if (alertConfig.soundEnabled) playVolumeAlertChime();
              if (
                alertConfig.browserNotifyEnabled &&
                typeof window !== 'undefined' &&
                'Notification' in window &&
                Notification.permission === 'granted'
              ) {
                try {
                  new Notification(`Support Re-test ${token.symbol} Triggered`, {
                    body: `Price ${formatPrice(token.priceUsd)} pulled back into technical support zone ${formatPrice(retestZone)}`,
                  });
                } catch {
                  // Ignore browser notification failure
                }
              }
              if (walletSessionVerifiedRef.current) {
                fetch('/api/telegram/notify', {
                  method: 'POST',
                  credentials: 'same-origin',
                  headers: {
                    'Content-Type': 'application/json',
                    ...getSessionAuthHeaders(),
                  },
                  body: JSON.stringify({
                    kind: 'price_target',
                    symbol: token.symbol,
                    mint: token.mint,
                    priceUsd: token.priceUsd,
                    note: `Technical Support Re-test ~ ${formatPrice(retestZone)} triggered (pullback to saved support zone)`,
                  }),
                }).catch(() => {});
              }
            }
          }
        } else if (target.belowPrice && token.priceUsd <= target.belowPrice) {
          const belowTarget = target.belowPrice;
          const key = `${token.mint}:below`;
          const lastAt = lastPriceAlertAt.current.get(key) ?? 0;
          if (now - lastAt >= cooldownMs) {
            lastPriceAlertAt.current.set(key, now);
            setPriceToastAlert({
              mint: token.mint,
              pairAddress: token.pairAddress,
              symbol: token.symbol,
              direction: 'below',
              targetPrice: belowTarget,
              currentPrice: token.priceUsd,
            });
            setAlerts((prev) =>
              [
                {
                  id: `price-below-${token.mint}-${now}`,
                  mint: token.mint,
                  pairAddress: token.pairAddress,
                  symbol: token.symbol,
                  name: token.name,
                  dexId: token.dexId,
                  priceUsd: token.priceUsd,
                  priceChange5m: token.priceChange5m,
                  volume5m: token.volume5m,
                  avg5mBaseline: token.volume1h > 0 ? token.volume1h / 12 : token.volume5m,
                  spikeMultiplier: token.volumeSpikeRatio,
                  buyRatio: token.buyRatio1h,
                  timestamp: new Date(now).toISOString(),
                  read: false,
                  alertKind: 'price_target' as const,
                  note: `Lower Price Floor <= ${formatPrice(belowTarget)} triggered`,
                },
                ...prev,
              ].slice(0, 60)
            );
            if (alertConfig.soundEnabled) playVolumeAlertChime();
            if (
              alertConfig.browserNotifyEnabled &&
              typeof window !== 'undefined' &&
              'Notification' in window &&
              Notification.permission === 'granted'
            ) {
              try {
                new Notification(`Lower Price Alert ${token.symbol} Triggered`, {
                  body: `Price ${formatPrice(token.priceUsd)} hit lower threshold <= ${formatPrice(belowTarget)}`,
                });
              } catch {
                // Ignore browser notification failure
              }
            }
          }
        }
      }
    },
    [customPriceAlerts, alertConfig.soundEnabled, alertConfig.browserNotifyEnabled]
  );

  const combinedCustomMints = useMemo(() => {
    const alertMints = Object.keys(customPriceAlerts);
    return Array.from(new Set([...customMints, ...watchlistMints, ...alertMints]));
  }, [customMints, watchlistMints, customPriceAlerts]);

  const combinedCustomMintsRef = useRef<string[]>(combinedCustomMints);
  combinedCustomMintsRef.current = combinedCustomMints;
  const evaluateVolumeSpikesRef = useRef(evaluateVolumeSpikes);
  evaluateVolumeSpikesRef.current = evaluateVolumeSpikes;
  const evaluateCustomPriceAlertsRef = useRef(evaluateCustomPriceAlerts);
  evaluateCustomPriceAlertsRef.current = evaluateCustomPriceAlerts;

  const pushSignificantWhaleSellAlert = useCallback(
    (payload: {
      dedupeKey: string;
      id: string;
      chainId?: string;
      mint: string;
      pairAddress?: string;
      symbol: string;
      name: string;
      priceUsd?: number;
      priceChange5m?: number;
      walletAddress: string;
      walletLabel: string;
      soldPortionPct?: number;
      preTradeTokenAmount?: number;
      postTradeTokenAmount?: number;
      estimatedUsd?: number;
      signature?: string;
      timestamp: string;
      note?: string;
    }) => {
      const cfg = alertConfigRef.current;
      if (!cfg.enabled) return;
      if (seenDumpAlertKeysRef.current.has(payload.dedupeKey)) return;
      seenDumpAlertKeysRef.current.add(payload.dedupeKey);

      const matchedToken = tokensRef.current.find((t) => t.mint === payload.mint);
      const effectiveChain = payload.chainId || matchedToken?.chainId || 'solana';
      const effectivePair = payload.pairAddress || matchedToken?.pairAddress;
      const effectivePrice =
        payload.priceUsd && payload.priceUsd > 0 ? payload.priceUsd : matchedToken?.priceUsd ?? 0;
      const effectiveChange =
        typeof payload.priceChange5m === 'number' && payload.priceChange5m !== 0
          ? payload.priceChange5m
          : matchedToken?.priceChange5m ?? 0;
      const tradeChartUrl = effectivePair
        ? `https://dexscreener.com/${encodeURIComponent(effectiveChain)}/${effectivePair}`
        : `https://dexscreener.com/${encodeURIComponent(effectiveChain)}/${payload.mint}`;

      const nextAlert: WhaleSellDumpAlert = {
        id: payload.id,
        chainId: effectiveChain,
        mint: payload.mint,
        pairAddress: effectivePair,
        symbol: payload.symbol,
        name: payload.name,
        priceUsd: effectivePrice,
        priceChange5m: effectiveChange,
        walletAddress: payload.walletAddress,
        walletLabel: payload.walletLabel,
        soldPortionPct: payload.soldPortionPct,
        preTradeTokenAmount: payload.preTradeTokenAmount,
        postTradeTokenAmount: payload.postTradeTokenAmount,
        estimatedUsd: payload.estimatedUsd,
        signature: payload.signature,
        timestamp: payload.timestamp,
        note: payload.note,
        tradeChartUrl,
      };

      setWhaleSellAlerts((prev) => [nextAlert, ...prev.filter((x) => x.id !== nextAlert.id)].slice(0, 4));
      if (cfg.soundEnabled) {
        playVolumeAlertChime();
      }
      if (
        cfg.browserNotifyEnabled &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        const dumpPctLabel =
          typeof payload.soldPortionPct === 'number'
            ? `${payload.soldPortionPct.toFixed(1)}% of position`
            : '>25% of position';
        try {
          new Notification(`Sell Alert: ${payload.walletLabel} dumped ${payload.symbol}`, {
            body: `${payload.walletLabel} sold ${dumpPctLabel}${
              typeof payload.estimatedUsd === 'number' && payload.estimatedUsd >= 1
                ? ` (~$${Math.round(payload.estimatedUsd).toLocaleString('en-US')})`
                : ''
            } in a single transaction.`,
          });
        } catch {
          // Ignore browser notification failure
        }
      }
    },
    []
  );

  const mergeServerAlerts = useCallback(
    (serverAlerts?: VolumeAlertEvent[]) => {
      if (!serverAlerts || serverAlerts.length === 0) return;
      const nowMs = Date.now();
      const freshEarlyAlerts = serverAlerts.filter((a) => {
        if (a.alertKind !== 'early_whale_entry') return false;
        if (seenServerEarlyAlertIds.current.has(a.id)) return false;
        seenServerEarlyAlertIds.current.add(a.id);
        const ts = new Date(a.timestamp).getTime();
        return Number.isFinite(ts) && nowMs - ts <= 3 * 60 * 1000;
      });

      const freshFollowedAlerts = serverAlerts.filter((a) => {
        if (a.alertKind !== 'followed_whale_activity') return false;
        if (seenServerFollowedAlertIds.current.has(a.id)) return false;
        seenServerFollowedAlertIds.current.add(a.id);
        const ts = new Date(a.timestamp).getTime();
        return Number.isFinite(ts) && nowMs - ts <= 5 * 60 * 1000;
      });

      for (const a of freshFollowedAlerts) {
        const isSellDump =
          a.tradeSide === 'sell' &&
          Boolean(
            a.isSignificantDump ||
              (typeof a.soldPortionPct === 'number' && a.soldPortionPct > 25)
          );
        if (isSellDump && a.walletAddress) {
          pushSignificantWhaleSellAlert({
            dedupeKey: `srv-${a.walletAddress}-${a.mint}-${a.timestamp.slice(0, 16)}`,
            id: `sell-alert-${a.id}`,
            mint: a.mint,
            pairAddress: a.pairAddress,
            symbol: a.symbol,
            name: a.name,
            priceUsd: a.priceUsd,
            priceChange5m: a.priceChange5m,
            walletAddress: a.walletAddress,
            walletLabel: a.walletLabel ?? shortenAddress(a.walletAddress, 4),
            soldPortionPct: a.soldPortionPct,
            preTradeTokenAmount: a.preTradeTokenAmount,
            postTradeTokenAmount: a.postTradeTokenAmount,
            estimatedUsd: a.whaleEstimatedUsd,
            timestamp: a.timestamp,
            note: a.note,
          });
        }
      }

      const cfg = alertConfigRef.current;
      const earlyEnabled = earlyPushEnabledRef.current;

      if (freshFollowedAlerts.length > 0 && cfg.enabled) {
        const priorityWhaleAlert =
          freshFollowedAlerts.find(
            (a) =>
              a.tradeSide === 'sell' ||
              (a.note ?? '').toLowerCase().includes('sell') ||
              (a.note ?? '').toLowerCase().includes('jual')
          ) ?? freshFollowedAlerts[0];
        const isSell =
          priorityWhaleAlert.tradeSide === 'sell' ||
          (priorityWhaleAlert.note ?? '').toLowerCase().includes('sell') ||
          (priorityWhaleAlert.note ?? '').toLowerCase().includes('jual');
        const isSignificantDump = Boolean(
          isSell &&
            (priorityWhaleAlert.isSignificantDump ||
              (typeof priorityWhaleAlert.soldPortionPct === 'number' &&
                priorityWhaleAlert.soldPortionPct > 25))
        );
        setToastAlert(priorityWhaleAlert);
        if (cfg.soundEnabled && !isSignificantDump) {
          playVolumeAlertChime();
        }
        if (
          !isSignificantDump &&
          cfg.browserNotifyEnabled &&
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted'
        ) {
          try {
            new Notification(
              isSell
                ? `WHALE SELL ALERT: ${priorityWhaleAlert.symbol}`
                : `Followed Whale Buy: ${priorityWhaleAlert.symbol}`,
              {
                body:
                  priorityWhaleAlert.note ||
                  `${priorityWhaleAlert.walletLabel ?? 'Whale'} ${
                    isSell ? 'sold' : 'bought'
                  } ${priorityWhaleAlert.symbol}`,
              }
            );
          } catch {
            // Ignore browser notification errors
          }
        }
      } else if (freshEarlyAlerts.length > 0 && earlyEnabled) {
        const latestEarly = freshEarlyAlerts[0];
        setEarlyPushCount((prev) => prev + freshEarlyAlerts.length);
        setToastAlert(latestEarly);
        if (cfg.soundEnabled) {
          playVolumeAlertChime();
        }
        if (
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted'
        ) {
          try {
            new Notification(`Early Whale Entry: ${latestEarly.symbol} (<$50K Liq)`, {
              body: latestEarly.note || `Price ${formatPrice(latestEarly.priceUsd)} · Followed whale accumulation`,
            });
          } catch {
            // Ignore browser notification errors
          }
        }
      }

      const freshSwingAlerts = serverAlerts.filter((a) => {
        if (a.alertKind !== 'swing_fib_oversold') return false;
        if (seenServerSwingAlertIds.current.has(a.id)) return false;
        seenServerSwingAlertIds.current.add(a.id);
        const ts = new Date(a.timestamp).getTime();
        return Number.isFinite(ts) && nowMs - ts <= 15 * 60 * 1000;
      });

      if (freshSwingAlerts.length > 0) {
        const latestSwing = freshSwingAlerts[0];
        setSwingToastAlert(latestSwing);
        if (cfg.soundEnabled) {
          playVolumeAlertChime();
        }
        if (
          cfg.browserNotifyEnabled &&
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted'
        ) {
          try {
            new Notification(`Swing Fib 0.618–0.786 + Oversold · ${latestSwing.symbol}`, {
              body: latestSwing.note || `Swing entry opportunity for ${latestSwing.symbol}`,
            });
          } catch {
            // Ignore browser notification errors
          }
        }
      }

      setAlerts((prev) => {
        const existingIds = new Set(prev.map((a) => a.id));
        const fresh = serverAlerts.filter((a) => !existingIds.has(a.id));
        if (fresh.length === 0) return prev;
        return [...fresh, ...prev]
          .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
          .slice(0, 80);
      });
    },
    [pushSignificantWhaleSellAlert]
  );

  const handleFollowedWhaleActivitiesDetected = useCallback(
    (items: FollowedWhaleLiveActivityItem[]) => {
      const cfg = alertConfigRef.current;
      if (!cfg.enabled || items.length === 0) return;
      const nowMs = Date.now();
      const freshItems = items.filter((item) => {
        const ts = Date.parse(item.timestamp);
        return (
          (item.tradeSide === 'buy' || item.tradeSide === 'sell') &&
          Number.isFinite(ts) &&
          nowMs - ts <= 5 * 60 * 1000
        );
      });
      if (freshItems.length === 0) return;

      const latestTokens = tokensRef.current;
      const actionableItems: FollowedWhaleLiveActivityItem[] = [];
      for (const item of freshItems) {
        const matchingToken = latestTokens.find((t) => t.mint === item.coinMint);
        const isSellDump =
          item.tradeSide === 'sell' &&
          Boolean(
            item.isSignificantDump ||
              (typeof item.soldPortionPct === 'number' && item.soldPortionPct > 25)
          );
        if (isSellDump) {
          pushSignificantWhaleSellAlert({
            dedupeKey: `sig-${item.signature}`,
            id: `sell-alert-${item.signature}`,
            mint: item.coinMint || matchingToken?.mint || 'So11111111111111111111111111111111111111112',
            pairAddress: matchingToken?.pairAddress,
            symbol: item.coinSymbol || matchingToken?.symbol || 'SOL',
            name: matchingToken?.name || item.walletLabel,
            priceUsd: matchingToken?.priceUsd ?? 0,
            priceChange5m: matchingToken?.priceChange5m ?? 0,
            walletAddress: item.walletAddress,
            walletLabel: item.walletLabel,
            soldPortionPct: item.soldPortionPct,
            preTradeTokenAmount: item.preTradeTokenAmount,
            postTradeTokenAmount: item.postTradeTokenAmount,
            estimatedUsd: item.estimatedUsd,
            signature: item.signature,
            timestamp: item.timestamp,
            note: `${item.walletLabel}: ${item.actionLabel}`,
          });
        }
        if (
          item.tradeSide === 'buy' &&
          cfg.onlyOptimalEntry !== false &&
          matchingToken &&
          (matchingToken.smartEntrySignal?.isOverbought ||
            (matchingToken.smartEntrySignal && matchingToken.smartEntrySignal.rsi14 > 70) ||
            matchingToken.priceChange1h > 45 ||
            matchingToken.priceChange5m > 18)
        ) {
          continue;
        }
        actionableItems.push(item);
      }

      if (actionableItems.length === 0) return;

      const converted: VolumeAlertEvent[] = actionableItems.map((item) => {
        const matchingToken = latestTokens.find((t) => t.mint === item.coinMint);
        const isSell = item.tradeSide === 'sell';
        const usdLabel =
          typeof item.estimatedUsd === 'number' && item.estimatedUsd >= 1
            ? ` (~$${Math.round(item.estimatedUsd).toLocaleString('en-US')})`
            : '';
        return {
          id: `whale-live-${item.signature}`,
          mint: item.coinMint || matchingToken?.mint || 'So11111111111111111111111111111111111111112',
          pairAddress: matchingToken?.pairAddress,
          symbol: item.coinSymbol || matchingToken?.symbol || 'SOL',
          name: matchingToken?.name || item.walletLabel,
          dexId: matchingToken?.dexId || 'solana',
          priceUsd: matchingToken?.priceUsd ?? 0,
          priceChange5m: matchingToken?.priceChange5m ?? 0,
          volume5m: item.estimatedUsd ?? matchingToken?.volume5m ?? 0,
          avg5mBaseline: matchingToken?.volume1h ? matchingToken.volume1h / 12 : 0,
          spikeMultiplier: matchingToken?.volumeSpikeRatio ?? 1,
          buyRatio: isSell ? 25 : 78,
          timestamp: item.timestamp,
          read: false,
          alertKind: 'followed_whale_activity',
          tradeSide: item.tradeSide,
          walletAddress: item.walletAddress,
          walletLabel: item.walletLabel,
          whaleEstimatedUsd: item.estimatedUsd,
          preTradeTokenAmount: item.preTradeTokenAmount,
          postTradeTokenAmount: item.postTradeTokenAmount,
          soldPortionPct: item.soldPortionPct,
          isSignificantDump: item.isSignificantDump,
          note: `${item.walletLabel}: ${item.actionLabel}${usdLabel}`,
        };
      });

      const priority =
        converted.find((a) => a.tradeSide === 'sell') ?? converted[0];
      setAlerts((prev) => {
        const existingIds = new Set(prev.map((a) => a.id));
        const unique = converted.filter((a) => !existingIds.has(a.id));
        if (unique.length === 0) return prev;
        return [...unique, ...prev].slice(0, 80);
      });
      setToastAlert(priority);
      if (cfg.soundEnabled) playVolumeAlertChime();
    },
    [pushSignificantWhaleSellAlert]
  );

  const handleEarlyWhaleDetected = useCallback(
    (entries: EarlyWhaleEntryCoin[], options?: { isTest?: boolean }) => {
      const isTest = Boolean(options?.isTest);
      if ((!earlyPushEnabled && !isTest) || entries.length === 0) return;

      const now = Date.now();
      const cooldownMs = 3 * 60 * 1000;
      const toNotify: EarlyWhaleEntryCoin[] = [];

      const liveBrainProfile = isTest ? null : buildAdaptiveProfile('std');
      for (const coin of entries) {
        if (!isTest) {
          if (liveBrainProfile && !evaluateCoinWithAdaptiveLearning(coin, liveBrainProfile).allowed) {
            continue;
          }
          if (!(coin.liquidityUsd > 0 && coin.liquidityUsd < 50_000)) {
            continue;
          }
          const whaleWinRate = coin.accumulatedByWhale.winRatePct ?? 0;
          const totalAccumUsd =
            coin.accumulatedByWhale.totalAccumulatedUsd ??
            coin.accumulatedByWhale.accumulatedUsd ??
            0;
          if (whaleWinRate < 70 || totalAccumUsd < 1_000) {
            continue;
          }
          const coinEv =
            coin.expectancy ??
            evaluateCoinExpectancyProfile({
              priceUsd: coin.priceUsd,
              liquidityUsd: coin.liquidityUsd,
              marketCap: coin.marketCap,
              buyPressurePct: coin.priceChange5m >= 0 ? 64 : 54,
              rugSafetyScore: coin.rugSafetyScore,
              mintAuthorityRenounced: coin.mintAuthorityRenounced,
              freezeAuthorityDisabled: coin.freezeAuthorityDisabled,
              devDumpDetected: coin.devDumpDetected,
              top10HoldersPct: coin.top10HoldersPct,
              priceChange1h: coin.priceChange1h,
              priceChange24h: coin.priceChange24h,
              whaleWinRatePct: whaleWinRate,
              tp1PctOverride: 25,
              tp2PctOverride: 50,
              slPctOverride: 10,
            });
          if (coinEv.expectedPct <= 0) {
            continue;
          }
          if (alertConfigRef.current.onlyOptimalEntry !== false) {
            const liveTok = tokensRef.current.find((t) => t.mint === coin.mint);
            const liveSig = liveTok?.smartEntrySignal;
            if (
              coin.priceChange1h > 45 ||
              coin.priceChange5m > 18 ||
              coin.rugSafetyScore < 65 ||
              liveSig?.isOverbought ||
              (liveSig && liveSig.rsi14 > 70)
            ) {
              continue;
            }
          }
        }
        const cooldownKey = `${coin.mint}:${coin.accumulatedByWhale.walletAddress}`;
        const lastAt = lastEarlyPushAt.current.get(cooldownKey) ?? 0;
        if (isTest || now - lastAt >= cooldownMs) {
          if (!isTest) {
            lastEarlyPushAt.current.set(cooldownKey, now);
          }
          toNotify.push(coin);
        }
      }

      if (toNotify.length === 0) return;

      const triggeredAt = new Date().toISOString();
      const newEvents: VolumeAlertEvent[] = toNotify.map((coin) => {
        const whaleWinRate = coin.accumulatedByWhale.winRatePct ?? 70;
        const totalAccumUsd =
          coin.accumulatedByWhale.totalAccumulatedUsd ??
          coin.accumulatedByWhale.accumulatedUsd;
        const coinEv =
          coin.expectancy ??
          evaluateCoinExpectancyProfile({
            priceUsd: coin.priceUsd,
            liquidityUsd: coin.liquidityUsd,
            marketCap: coin.marketCap,
            buyPressurePct: coin.priceChange5m >= 0 ? 64 : 54,
            rugSafetyScore: coin.rugSafetyScore,
            mintAuthorityRenounced: coin.mintAuthorityRenounced,
            freezeAuthorityDisabled: coin.freezeAuthorityDisabled,
            devDumpDetected: coin.devDumpDetected,
            top10HoldersPct: coin.top10HoldersPct,
            priceChange1h: coin.priceChange1h,
            priceChange24h: coin.priceChange24h,
            whaleWinRatePct: whaleWinRate,
            tp1PctOverride: 25,
            tp2PctOverride: 50,
            slPctOverride: 10,
          });
        return {
          id: `early-${coin.mint}-${now}-${Math.random().toString(36).slice(2, 6)}`,
          mint: coin.mint,
          pairAddress: coin.pairAddress,
          symbol: coin.symbol,
          name: coin.name,
          dexId: coin.dexId,
          priceUsd: coin.priceUsd,
          priceChange5m: coin.priceChange5m,
          volume5m: coin.volume5m,
          avg5mBaseline: Math.max(coin.liquidityUsd, 1),
          spikeMultiplier: Number(
            Math.max(1.5, coin.volume1h / Math.max(coin.liquidityUsd, 1)).toFixed(2)
          ),
          buyRatio: 72,
          timestamp: triggeredAt,
          read: false,
          isTest,
          alertKind: 'early_whale_entry',
          note: `Early Whale Entry (${coin.accumulatedByWhale.walletLabel} · WR ${whaleWinRate}%) · Accumulated ${formatCompactUsd(
            totalAccumUsd
          )} · Liq ${formatCompactUsd(coin.liquidityUsd)} (<$50K) · E=+${coinEv.expectedPct.toFixed(
            2
          )}% · Risk ${coin.riskLevel} (${coin.rugSafetyScore}/100)`,
        };
      });

      setAlerts((prev) => [...newEvents, ...prev].slice(0, 80));
      setEarlyPushCount((prev) => prev + toNotify.length);

      const primary = toNotify[0];
      setEarlyWhaleToast({
        coin: primary,
        triggeredAt,
        isTest,
      });

      if (alertConfig.soundEnabled) {
        playVolumeAlertChime();
      }

      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification(
            `${isTest ? '[TEST] ' : ''}Early Whale Entry: ${primary.symbol} (<$50K Liq)`,
            {
              body: `${primary.accumulatedByWhale.walletLabel} (WR ${
                primary.accumulatedByWhale.winRatePct ?? 70
              }%) accumulated ${formatCompactUsd(
                primary.accumulatedByWhale.totalAccumulatedUsd ??
                  primary.accumulatedByWhale.accumulatedUsd
              )} · Liq ${formatCompactUsd(primary.liquidityUsd)}`,
            }
          );
        } catch {
          // Ignore OS browser notification failures
        }
      }

      if (!isTest) {
        for (const coin of toNotify) {
          const whaleWinRate = coin.accumulatedByWhale.winRatePct ?? 70;
          const totalAccumUsd =
            coin.accumulatedByWhale.totalAccumulatedUsd ??
            coin.accumulatedByWhale.accumulatedUsd;
          const coinEv =
            coin.expectancy ??
            evaluateCoinExpectancyProfile({
              priceUsd: coin.priceUsd,
              liquidityUsd: coin.liquidityUsd,
              marketCap: coin.marketCap,
              buyPressurePct: coin.priceChange5m >= 0 ? 64 : 54,
              rugSafetyScore: coin.rugSafetyScore,
              mintAuthorityRenounced: coin.mintAuthorityRenounced,
              freezeAuthorityDisabled: coin.freezeAuthorityDisabled,
              devDumpDetected: coin.devDumpDetected,
              top10HoldersPct: coin.top10HoldersPct,
              priceChange1h: coin.priceChange1h,
              priceChange24h: coin.priceChange24h,
              whaleWinRatePct: whaleWinRate,
              tp1PctOverride: 25,
              tp2PctOverride: 50,
              slPctOverride: 10,
            });
          if (walletSessionVerifiedRef.current) {
            void fetch('/api/telegram/notify', {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json',
                ...getSessionAuthHeaders(),
              },
              body: JSON.stringify({
                kind: 'early_whale_entry',
                symbol: coin.symbol,
                mint: coin.mint,
                pairAddress: coin.pairAddress,
                priceUsd: coin.priceUsd,
                priceChange5m: coin.priceChange5m,
                volume5m: coin.volume5m,
                note: `Followed Whale ${coin.accumulatedByWhale.walletLabel} (${shortenAddress(
                  coin.accumulatedByWhale.walletAddress,
                  4
                )}, WR ${whaleWinRate}%) accumulated ${coin.symbol} total ${formatCompactUsd(
                  totalAccumUsd
                )} · Liquidity ${formatCompactUsd(
                  coin.liquidityUsd
                )} (<$50K) · E=+${coinEv.expectedPct.toFixed(2)}% (TP +25%..+50%) · Risk ${coin.riskLevel} (${coin.rugSafetyScore}/100).`,
              }),
            }).catch(() => {
              // Non-blocking Telegram relay
            });
          }
        }
      }
    },
    [earlyPushEnabled, alertConfig.soundEnabled]
  );

  const fetchTelegramStatus = useCallback(async (forceSpin = false) => {
    const isInitialLoad = !telegramLoadedRef.current;
    const showSpinner = isInitialLoad || forceSpin;
    if (showSpinner) {
      setTelegramLoading(true);
    }
    const endGlobal = forceSpin ? beginGlobalRefresh() : null;
    try {
      const res = await fetch('/api/telegram/status', {
        credentials: 'same-origin',
        headers: getSessionAuthHeaders(),
      });
      if (!res.ok) return;
      const data = (await res.json()) as TelegramStatusResponse;
      const nextSig = JSON.stringify({
        sub: data.subscription,
        alerts: (data.recentServerAlerts ?? []).slice(0, 10).map((a) => a.id),
      });
      if (nextSig !== lastTelegramStatusSigRef.current) {
        lastTelegramStatusSigRef.current = nextSig;
        setTelegramStatus(data);
      }
      telegramLoadedRef.current = true;
      mergeServerAlerts(data.recentServerAlerts);

      // Merge any server-stored price targets only when new or changed values exist
      const serverTargets = data.subscription?.priceTargets ?? {};
      if (Object.keys(serverTargets).length > 0) {
        setCustomPriceAlerts((prev) => {
          const merged = { ...serverTargets, ...prev };
          if (areCustomPriceAlertsEqual(prev, merged)) {
            return prev;
          }
          try {
            localStorage.setItem(STORAGE_PRICE_ALERTS_KEY, JSON.stringify(merged));
          } catch {
            // Ignore storage quota issues
          }
          return merged;
        });
      }
    } catch {
      // Ignore transient network errors during initial status check
    } finally {
      endGlobal?.();
      if (showSpinner) {
        setTelegramLoading(false);
      }
    }
  }, [mergeServerAlerts]);

  const portfolioMints = useMemo(
    () => (walletSession?.tokens ?? []).map((t) => t.mint),
    [walletSession?.tokens]
  );
  const watchlistMintsRef = useRef<string[]>(watchlistMints);
  watchlistMintsRef.current = watchlistMints;
  const portfolioMintsRef = useRef<string[]>(portfolioMints);
  portfolioMintsRef.current = portfolioMints;

  const handleSaveTelegramSettings = useCallback(
    async (payload: {
      chatId: string;
      enabled: boolean;
      notifyVolumeSpike: boolean;
      notifyPriceTarget: boolean;
      notifyWhaleRepeat: boolean;
      notifyFollowedWhales: boolean;
      notifyWatchlistPortfolio: boolean;
      notifySwingFibOversold?: boolean;
      swingTimeframe?: SwingTradeTimeframe;
      swingStochOversoldThreshold?: number;
      swingRsiOversoldThreshold?: number;
      swingWatchSymbols?: string[];
      enabledChains?: string[];
    }) => {
      const res = await fetch('/api/telegram/subscription', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...getSessionAuthHeaders(),
        },
        body: JSON.stringify({
          ...payload,
          frequencyMode: alertConfig.frequencyMode,
          onlyOptimalEntry: alertConfig.onlyOptimalEntry !== false,
          multiplierThreshold: alertConfig.multiplierThreshold,
          minLiquidityUsd: alertConfig.minLiquidityUsd,
          minVolume5mUsd: alertConfig.minVolume5mUsd,
          priceTargets: customPriceAlerts,
          trackedMints: combinedCustomMints,
          watchlistMints,
          portfolioMints,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to save Telegram configuration.');
      }
      const data = (await res.json()) as TelegramStatusResponse;
      setTelegramStatus(data);
      telegramLoadedRef.current = true;
    },
    [
      alertConfig.frequencyMode,
      alertConfig.onlyOptimalEntry,
      alertConfig.multiplierThreshold,
      alertConfig.minLiquidityUsd,
      alertConfig.minVolume5mUsd,
      customPriceAlerts,
      combinedCustomMints,
      watchlistMints,
      portfolioMints,
    ]
  );

  const handleDetectTelegramChats = useCallback(async () => {
    const res = await fetch('/api/telegram/detect-chat', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getSessionAuthHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as {
      chats?: TelegramDetectedChat[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || 'Failed to detect Telegram Chat ID.');
    }
    return data.chats ?? [];
  }, []);

  const handleTestTelegramPush = useCallback(async (chatId: string) => {
    const res = await fetch('/api/telegram/test', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...getSessionAuthHeaders(),
      },
      body: JSON.stringify({ chatId }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      subscription?: TelegramStatusResponse['subscription'];
    };
    if (!res.ok) {
      throw new Error(data.error || 'Failed to send Telegram test message.');
    }
    if (data.subscription) {
      setTelegramStatus((prev) =>
        prev ? { ...prev, subscription: data.subscription! } : prev
      );
    }
  }, []);

  const handleRemovePriceAlert = useCallback((mint: string) => {
    setCustomPriceAlerts((prev) => {
      const next = { ...prev };
      delete next[mint];
      try {
        localStorage.setItem(STORAGE_PRICE_ALERTS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  // Automatically sync alert rules, tracked mints, watchlist, portfolio & custom price targets to server for verified wallets
  useEffect(() => {
    if (!telegramLoadedRef.current || !walletSessionVerifiedRef.current) return;
    const bodyPayload = {
      frequencyMode: alertConfig.frequencyMode,
      minWhaleWinRatePct: alertConfig.minWhaleWinRatePct ?? 0,
      onlyOptimalEntry: alertConfig.onlyOptimalEntry !== false,
      multiplierThreshold: alertConfig.multiplierThreshold,
      minLiquidityUsd: alertConfig.minLiquidityUsd,
      minVolume5mUsd: alertConfig.minVolume5mUsd,
      priceTargets: customPriceAlerts,
      trackedMints: combinedCustomMints,
      watchlistMints,
      portfolioMints,
    };
    const serialized = JSON.stringify(bodyPayload);
    if (serialized === lastSyncedTgPayloadRef.current) return;

    const timer = window.setTimeout(() => {
      lastSyncedTgPayloadRef.current = serialized;
      void fetch('/api/telegram/subscription', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...getSessionAuthHeaders(),
        },
        body: serialized,
      })
        .then((res) => (res.ok ? (res.json() as Promise<TelegramStatusResponse>) : null))
        .then((data) => {
          if (data) {
            const nextSig = JSON.stringify({
              sub: data.subscription,
              alerts: (data.recentServerAlerts ?? []).slice(0, 10).map((a) => a.id),
            });
            if (nextSig !== lastTelegramStatusSigRef.current) {
              lastTelegramStatusSigRef.current = nextSig;
              setTelegramStatus(data);
            }
            mergeServerAlerts(data.recentServerAlerts);
          }
        })
        .catch(() => {
          // Non-blocking background sync
        });
    }, 450);

    return () => window.clearTimeout(timer);
  }, [
    alertConfig.frequencyMode,
    alertConfig.minWhaleWinRatePct,
    alertConfig.onlyOptimalEntry,
    alertConfig.multiplierThreshold,
    alertConfig.minLiquidityUsd,
    alertConfig.minVolume5mUsd,
    customPriceAlerts,
    combinedCustomMints,
    watchlistMints,
    portfolioMints,
    mergeServerAlerts,
  ]);

  const marketInFlightRef = useRef(false);
  const antiRugInFlightRef = useRef(false);
  const syncInFlightRef = useRef(false);
  const lastTokensSigRef = useRef<string>('');

  const fetchMarketFeed = useCallback(async (showLoader = false, forceRefresh = false) => {
    if (marketInFlightRef.current && !showLoader && !forceRefresh) return;
    marketInFlightRef.current = true;
    if (showLoader) setMarketLoading(true);
    try {
      const tracked = combinedCustomMintsRef.current;
      const params = new URLSearchParams();
      params.set('chain', selectedPumpChainRef.current || 'all');
      if (tracked.length > 0) {
        params.set('mints', tracked.join(','));
      }
      if (forceRefresh || showLoader) {
        params.set('refresh', '1');
      }
      const res = await fetch(`/api/solana/market?${params.toString()}`, {
        headers: { Accept: 'application/json' },
      });
      const data = await safeParseJsonResponse<{
        tokens: SolanaTokenMarket[];
        updatedAt: string;
      }>(res, 'Failed to load multi-chain Pump.fun market data.');

      const rawIncomingTokens = Array.isArray(data.tokens) ? data.tokens : [];
      const dedupedTokenMap = new Map<string, SolanaTokenMarket>();
      for (const tok of rawIncomingTokens) {
        if (!tok?.mint) continue;
        const k = `${(tok.chainId || 'solana').toLowerCase()}:${tok.mint.toLowerCase()}`;
        const prevTok = dedupedTokenMap.get(k);
        if (!prevTok || tok.liquidityUsd > prevTok.liquidityUsd) {
          dedupedTokenMap.set(k, tok);
        }
      }
      const incomingTokens = Array.from(dedupedTokenMap.values());
      const nextSig = incomingTokens
        .slice(0, 32)
        .map((t) => `${t.chainId || 'sol'}:${t.mint}:${t.priceUsd}:${t.priceChange5m}:${t.volume5m}:${t.marketCap}`)
        .join('|');
      const changed =
        nextSig !== lastTokensSigRef.current ||
        incomingTokens.length !== tokensRef.current.length;

      if (changed) {
        lastTokensSigRef.current = nextSig;
        setTokens(incomingTokens);
        setLastUpdated(data.updatedAt);
        setSelectedMint((prev) =>
          prev && incomingTokens.some((t) => t.mint === prev)
            ? prev
            : incomingTokens[0]?.mint ?? null
        );
        evaluateVolumeSpikesRef.current(incomingTokens);
        evaluateCustomPriceAlertsRef.current(incomingTokens);
      }
      setMarketError(null);
    } catch (err) {
      setMarketError(err instanceof Error ? err.message : 'Failed to connect to market feed.');
    } finally {
      marketInFlightRef.current = false;
      if (showLoader) setMarketLoading(false);
    }
  }, []);

  const trendingInFlightRef = useRef(false);
  const fetchTrendingTicker = useCallback(async (forceRefresh = false) => {
    if (trendingInFlightRef.current && !forceRefresh) return;
    trendingInFlightRef.current = true;
    try {
      const url = forceRefresh
        ? '/api/market/trending-ticker?refresh=1'
        : '/api/market/trending-ticker';
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) return;
      const data = await safeParseJsonResponse<TrendingTickerResponse>(
        res,
        'Failed to load multi-chain trending coins.'
      );
      if (Array.isArray(data.tokens) && data.tokens.length > 0) {
        const seenTrending = new Set<string>();
        const uniqueTrending = data.tokens.filter((t) => {
          if (!t?.mint) return false;
          const k = `${(t.chainId || 'solana').toLowerCase()}:${t.mint.toLowerCase()}`;
          if (seenTrending.has(k)) return false;
          seenTrending.add(k);
          return true;
        });
        const payload = {
          tokens: uniqueTrending,
          updatedAt: data.updatedAt ?? new Date().toISOString(),
          nextUpdateAt:
            data.nextUpdateAt ??
            new Date(Date.now() + TRENDING_TICKER_INTERVAL_MS).toISOString(),
          sourceSummary: data.sourceSummary ?? null,
        };
        setTrendingTickerMeta(payload);
        try {
          localStorage.setItem(
            STORAGE_TRENDING_TICKER_KEY,
            JSON.stringify({
              ...payload,
              intervalMs: TRENDING_TICKER_INTERVAL_MS,
            })
          );
        } catch {
          // Ignore storage quota errors
        }
      }
    } catch {
      // Non-blocking: marquee keeps cached/market fallback
    } finally {
      trendingInFlightRef.current = false;
    }
  }, []);

  const fetchWalletTransactions = useCallback(async (address: string, walletChain?: string) => {
    const cleanAddress = address?.trim();
    if (!cleanAddress || !isValidSupportedAddress(cleanAddress)) return;
    if (isValidEvmAddress(cleanAddress)) {
      setWalletTransactions([]);
      setWeeklyPnl([]);
      setTxError(null);
      return;
    }
    setTxLoading(true);
    setTxError(null);
    try {
      const query = walletChain ? `?chain=${encodeURIComponent(walletChain)}` : '';
      const res = await fetch(
        `/api/solana/wallet/${encodeURIComponent(cleanAddress)}/transactions${query}`,
        { headers: { Accept: 'application/json' } }
      );
      const data = await safeParseJsonResponse<{
        transactions: WalletTxHistoryItem[];
        weeklyPnl?: WeeklyPnlBarPoint[];
      }>(res, 'Failed to load wallet transaction history.');
      setWalletTransactions(data.transactions ?? []);
      setWeeklyPnl(data.weeklyPnl ?? []);
    } catch (err) {
      setTxError(err instanceof Error ? err.message : 'Failed to fetch wallet tx history.');
    } finally {
      setTxLoading(false);
    }
  }, []);

  const fetchCopyStrategies = useCallback(async () => {
    if (!walletSessionVerifiedRef.current) return;
    try {
      const res = await fetch('/api/copytrade/strategies', {
        credentials: 'same-origin',
        headers: getSessionAuthHeaders(),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { strategies: CopyTradeStrategy[] };
      const next = data.strategies ?? [];
      const nextSig = JSON.stringify(
        next.map((s) => `${s.id}:${s.active}:${s.allocationSol}:${s.takeProfitPct}:${s.stopLossPct}:${s.updatedAt ?? ''}`)
      );
      if (nextSig !== lastCopyStrategiesSigRef.current) {
        lastCopyStrategiesSigRef.current = nextSig;
        setCopyStrategies(next);
      }
    } catch {
      // Ignore transient copy-trade list fetch issues
    }
  }, []);

  const handleSaveCopyStrategy = useCallback(
    async (payload: {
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
    }) => {
      const res = await fetch('/api/copytrade/strategies', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...getSessionAuthHeaders(),
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        strategies?: CopyTradeStrategy[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save copy-trading strategy.');
      }
      setCopyStrategies(data.strategies ?? []);
    },
    []
  );

  const handlePatchCopyStrategy = useCallback(
    async (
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
    ) => {
      const res = await fetch(`/api/copytrade/strategies/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...getSessionAuthHeaders(),
        },
        body: JSON.stringify(patch),
      });
      const data = (await res.json().catch(() => ({}))) as {
        strategies?: CopyTradeStrategy[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update copy-trading strategy.');
      }
      setCopyStrategies(data.strategies ?? []);
    },
    []
  );

  const handleDeleteCopyStrategy = useCallback(async (id: string) => {
    const res = await fetch(`/api/copytrade/strategies/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: getSessionAuthHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as {
      strategies?: CopyTradeStrategy[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || 'Failed to delete copy-trading strategy.');
    }
    setCopyStrategies(data.strategies ?? []);
  }, []);

  const fetchFollowedWhales = useCallback(async () => {
    if (!sessionBootDoneRef.current || !profileSyncReadyRef.current) return;
    const expectedKey = normalizeClientWalletKey(walletSessionAddressRef.current ?? 'guest');
    if (!walletSessionVerifiedRef.current) {
      const localList = filterDeletedClientWhales(readAnyLocalBackupWhales(expectedKey));
      const nextSig = JSON.stringify(
        localList.map((fw) => ({
          id: fw.id,
          addr: fw.walletAddress,
          owner: fw.ownerWalletAddress ?? expectedKey,
          active: fw.active,
          tg: fw.autoTelegramNotify,
          label: fw.label,
          summary: fw.lastActivitySummary,
          act: fw.recentActivities?.[0]?.signature ?? '',
        }))
      );
      if (nextSig !== lastFollowedWhalesSigRef.current) {
        lastFollowedWhalesSigRef.current = nextSig;
        setFollowedWhales(localList);
      }
      return;
    }
    try {
      const res = await fetch('/api/whales/follow', {
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          ...getSessionAuthHeaders(),
        },
      });
      if (!res.ok) return;
      const data = await safeParseJsonResponse<{
        walletKey?: string;
        followedWhales: FollowedWhaleProfile[];
      }>(res, 'Failed to load followed whales list.');
      const responseKey = data.walletKey ? normalizeClientWalletKey(data.walletKey) : expectedKey;
      // Guard against stale async fetch overwriting another wallet's list
      if (responseKey !== expectedKey) return;

      const list = filterDeletedClientWhales(data.followedWhales ?? []);
      const localBackup = readAnyLocalBackupWhales(responseKey);

      if (list.length > 0) {
        const mergedList = mergeClientFollowedWhales(list, localBackup, responseKey);
        const nextSig = JSON.stringify(
          mergedList.map((fw) => ({
            id: fw.id,
            addr: fw.walletAddress,
            owner: fw.ownerWalletAddress ?? responseKey,
            active: fw.active,
            tg: fw.autoTelegramNotify,
            label: fw.label,
            summary: fw.lastActivitySummary,
            act: fw.recentActivities?.[0]?.signature ?? '',
          }))
        );
        if (nextSig !== lastFollowedWhalesSigRef.current) {
          lastFollowedWhalesSigRef.current = nextSig;
          setFollowedWhales(mergedList);
          writeScopedSavedWhales(responseKey, mergedList);
          writeBrowserWhalesVault(mergedList);
        }
        if (mergedList.length > list.length) {
          void fetch('/api/whales/follow/save', {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'Content-Type': 'application/json',
              ...getSessionAuthHeaders(),
            },
            body: JSON.stringify({ whales: mergedList }),
          }).catch(() => {
            // Non-blocking server heal
          });
        }
        const nowMs = Date.now();
        for (const fw of mergedList) {
          if (!fw.active) continue;
          for (const act of fw.recentActivities ?? []) {
            const ts = Date.parse(act.timestamp);
            const isRecent = Number.isFinite(ts) && nowMs - ts <= 5 * 60 * 1000;
            const isSignificantSell =
              isRecent &&
              act.tradeSide === 'sell' &&
              Boolean(
                act.isSignificantDump ||
                  (typeof act.soldPortionPct === 'number' && act.soldPortionPct > 25)
              );
            if (isSignificantSell && act.coinMint) {
              pushSignificantWhaleSellAlert({
                dedupeKey: `sig-${act.signature}`,
                id: `sell-alert-${act.signature}`,
                chainId: act.chainId ?? fw.chainId,
                mint: act.coinMint,
                symbol: act.coinSymbol || 'TOKEN',
                name: fw.label,
                walletAddress: fw.walletAddress,
                walletLabel: fw.label,
                soldPortionPct: act.soldPortionPct,
                preTradeTokenAmount: act.preTradeTokenAmount,
                postTradeTokenAmount: act.postTradeTokenAmount,
                estimatedUsd: act.estimatedUsd,
                signature: act.signature,
                timestamp: act.timestamp,
                note: `${fw.label}: ${act.actionLabel}`,
              });
            }
          }
        }
      } else if (localBackup.length > 0) {
        // Server restarted or lost in-memory/file state: preserve local backup and re-sync server
        setFollowedWhales(localBackup);
        writeScopedSavedWhales(responseKey, localBackup);
        writeBrowserWhalesVault(localBackup);
        void fetch('/api/whales/follow/save', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            ...getSessionAuthHeaders(),
          },
          body: JSON.stringify({ whales: localBackup }),
        }).catch(() => {
          // Non-blocking server heal
        });
      } else {
        if (lastFollowedWhalesSigRef.current !== '[]') {
          lastFollowedWhalesSigRef.current = '[]';
          setFollowedWhales([]);
        }
      }
    } catch {
      // Non-blocking fetch
    }
  }, [pushSignificantWhaleSellAlert]);

  const handleFollowWhale = useCallback(
    async (payload: {
      walletAddress: string;
      label?: string;
      chainId?: string;
      tags?: string[];
      notes?: string;
      autoTelegramNotify?: boolean;
    }) => {
      const cleanAddr = payload.walletAddress.trim();
      unmarkWhaleDeletedKeys([cleanAddr]);
      const activeKey = normalizeClientWalletKey(walletSessionAddressRef.current ?? 'guest');
      if (!walletSessionVerifiedRef.current) {
        const now = new Date().toISOString();
        const isEvmAddr = isValidEvmAddress(cleanAddr);
        const resolvedChain = payload.chainId?.trim().toLowerCase() || (isEvmAddr ? 'base' : 'solana');
        const entry: FollowedWhaleProfile = {
          id: `fw-${Date.now()}`,
          chainId: resolvedChain,
          ownerWalletAddress: activeKey,
          walletAddress: cleanAddr,
          label: payload.label?.trim() || `Whale ${cleanAddr.slice(0, 4)}...${cleanAddr.slice(-4)}`,
          tags: payload.tags ?? [],
          notes: payload.notes,
          active: true,
          autoTelegramNotify: payload.autoTelegramNotify ?? true,
          recentActivities: [],
          lastCheckedAt: now,
          createdAt: now,
          updatedAt: now,
        };
        const next = mergeClientFollowedWhales([entry], followedWhalesRef.current, activeKey);
        setFollowedWhales(next);
        writeScopedSavedWhales(activeKey, next);
        writeBrowserWhalesVault(next);
        setWhaleFollowToast({
          label: entry.label,
          walletAddress: entry.walletAddress,
          lastActivitySummary: 'Saved locally in browser (sign in with wallet for 24/7 server sync)',
          autoTelegramNotify: false,
        });
        return;
      }
      const res = await fetch('/api/whales/follow', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...getSessionAuthHeaders(),
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        walletKey?: string;
        followedWhales?: FollowedWhaleProfile[];
        whale?: FollowedWhaleProfile;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to add followed whale.');
      }
      const responseKey = data.walletKey ? normalizeClientWalletKey(data.walletKey) : activeKey;
      if (data.whale?.id) {
        unmarkWhaleDeletedKeys([data.whale.id, data.whale.walletAddress]);
      }
      const next = mergeClientFollowedWhales(
        data.followedWhales ?? [],
        followedWhalesRef.current,
        responseKey
      );
      lastFollowedWhalesSigRef.current = JSON.stringify(
        next.map((fw) => ({
          id: fw.id,
          addr: fw.walletAddress,
          owner: fw.ownerWalletAddress ?? responseKey,
          active: fw.active,
          tg: fw.autoTelegramNotify,
          label: fw.label,
          summary: fw.lastActivitySummary,
          act: fw.recentActivities?.[0]?.signature ?? '',
        }))
      );
      setFollowedWhales(next);
      writeScopedSavedWhales(responseKey, next);
      writeBrowserWhalesVault(next);
      if (data.whale) {
        setWhaleFollowToast({
          label: data.whale.label,
          walletAddress: data.whale.walletAddress,
          lastActivitySummary: data.whale.lastActivitySummary,
          autoTelegramNotify: data.whale.autoTelegramNotify,
        });
      }
    },
    []
  );

  const handlePatchFollowedWhale = useCallback(
    async (
      id: string,
      patch: Partial<{
        active: boolean;
        autoTelegramNotify: boolean;
        label: string;
        tags: string[];
        notes: string;
      }>
    ) => {
      const activeKey = normalizeClientWalletKey(walletSessionAddressRef.current ?? 'guest');
      if (!walletSessionVerifiedRef.current) {
        const idNorm = normalizeClientWhaleAddrKey(id);
        const next = followedWhalesRef.current.map((fw) =>
          fw.id === id || normalizeClientWhaleAddrKey(fw.walletAddress) === idNorm
            ? { ...fw, ...patch, updatedAt: new Date().toISOString() }
            : fw
        );
        setFollowedWhales(next);
        writeScopedSavedWhales(activeKey, next);
        writeBrowserWhalesVault(next);
        return;
      }
      const res = await fetch(`/api/whales/follow/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...getSessionAuthHeaders(),
        },
        body: JSON.stringify(patch),
      });
      const data = (await res.json().catch(() => ({}))) as {
        walletKey?: string;
        followedWhales?: FollowedWhaleProfile[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update followed whale status.');
      }
      const responseKey = data.walletKey ? normalizeClientWalletKey(data.walletKey) : activeKey;
      const next = data.followedWhales ?? [];
      lastFollowedWhalesSigRef.current = JSON.stringify(
        next.map((fw) => ({
          id: fw.id,
          addr: fw.walletAddress,
          owner: fw.ownerWalletAddress ?? responseKey,
          active: fw.active,
          tg: fw.autoTelegramNotify,
          label: fw.label,
          summary: fw.lastActivitySummary,
          act: fw.recentActivities?.[0]?.signature ?? '',
        }))
      );
      setFollowedWhales(next);
      writeScopedSavedWhales(responseKey, next);
      writeBrowserWhalesVault(next);
    },
    []
  );

  const handleDeleteFollowedWhale = useCallback(async (id: string) => {
    const activeKey = normalizeClientWalletKey(walletSessionAddressRef.current ?? 'guest');
    const matched = followedWhalesRef.current.find(
      (w) => w.id === id || normalizeClientWhaleAddrKey(w.walletAddress) === normalizeClientWhaleAddrKey(id)
    );
    markWhaleDeletedKeys([id, matched?.walletAddress, matched?.id]);

    if (!walletSessionVerifiedRef.current) {
      const next = filterDeletedClientWhales(followedWhalesRef.current);
      setFollowedWhales(next);
      writeScopedSavedWhales(activeKey, next);
      writeBrowserWhalesVault(next);
      writeScopedSavedWhales('guest', next);
      return;
    }

    const res = await fetch(`/api/whales/follow/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: getSessionAuthHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as {
      walletKey?: string;
      followedWhales?: FollowedWhaleProfile[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || 'Failed to remove whale from follow list.');
    }
    const responseKey = data.walletKey ? normalizeClientWalletKey(data.walletKey) : activeKey;
    const removeTargetNorm = matched
      ? normalizeClientWhaleAddrKey(matched.walletAddress)
      : normalizeClientWhaleAddrKey(id);
    const next = filterDeletedClientWhales(data.followedWhales ?? []);
    lastFollowedWhalesSigRef.current = JSON.stringify(
      next.map((fw) => ({
        id: fw.id,
        addr: fw.walletAddress,
        owner: fw.ownerWalletAddress ?? responseKey,
        active: fw.active,
        tg: fw.autoTelegramNotify,
        label: fw.label,
        summary: fw.lastActivitySummary,
        act: fw.recentActivities?.[0]?.signature ?? '',
      }))
    );
    setFollowedWhales(next);
    writeScopedSavedWhales(responseKey, next);
    writeBrowserWhalesVault(next);
    // Also clean from guest drafts so deleted whales never resurrect on session fallback
    const cleanedGuest = readScopedSavedWhales('guest').filter(
      (w) => w.id !== id && normalizeClientWhaleAddrKey(w.walletAddress) !== removeTargetNorm
    );
    writeScopedSavedWhales('guest', cleanedGuest);
  }, []);

  const handleSaveFollowedWhalesList = useCallback(async (): Promise<{
    savedCount: number;
    savedAt: string;
  }> => {
    const activeKey = normalizeClientWalletKey(walletSessionAddressRef.current ?? 'guest');
    const payloadWhales = filterDeletedClientWhales(
      mergeClientFollowedWhales(
        followedWhales,
        readAnyLocalBackupWhales(activeKey),
        activeKey
      )
    );
    if (!walletSessionVerifiedRef.current) {
      setFollowedWhales(payloadWhales);
      writeScopedSavedWhales(activeKey, payloadWhales);
      writeBrowserWhalesVault(payloadWhales);
      return {
        savedCount: payloadWhales.length,
        savedAt: new Date().toISOString(),
      };
    }
    const res = await fetch('/api/whales/follow/save', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...getSessionAuthHeaders(),
      },
      body: JSON.stringify({ whales: payloadWhales }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      walletKey?: string;
      savedCount?: number;
      savedAt?: string;
      followedWhales?: FollowedWhaleProfile[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || 'Failed to save whale wallet list.');
    }
    const responseKey = data.walletKey ? normalizeClientWalletKey(data.walletKey) : activeKey;
    const next = data.followedWhales ?? payloadWhales;
    setFollowedWhales(next);
    writeScopedSavedWhales(responseKey, next);
    writeBrowserWhalesVault(next);
    return {
      savedCount: data.savedCount ?? next.length,
      savedAt: data.savedAt ?? new Date().toISOString(),
    };
  }, [followedWhales]);

  const handleImportFollowedWhales = useCallback(
    async (
      whalesToImport: Array<string | Partial<FollowedWhaleProfile>>
    ): Promise<{ importedCount: number; totalCount: number }> => {
      unmarkWhaleDeletedKeys(
        whalesToImport.map((item) =>
          typeof item === 'string' ? item : item?.walletAddress ?? ''
        )
      );
      const activeKey = normalizeClientWalletKey(walletSessionAddressRef.current ?? 'guest');
      if (!walletSessionVerifiedRef.current) {
        const now = new Date().toISOString();
        const converted: FollowedWhaleProfile[] = [];
        for (const item of whalesToImport) {
          const addr = typeof item === 'string' ? item.trim() : item?.walletAddress?.trim() ?? '';
          if (!addr || !isValidSupportedAddress(addr)) continue;
          const isEvmAddr = isValidEvmAddress(addr);
          converted.push({
            id: typeof item === 'object' && item?.id ? item.id : `fw-${Date.now()}-${addr.slice(0, 4)}`,
            chainId:
              (typeof item === 'object' && item?.chainId) || (isEvmAddr ? 'base' : 'solana'),
            ownerWalletAddress: activeKey,
            walletAddress: addr,
            label:
              (typeof item === 'object' && item?.label?.trim()) ||
              `Whale ${addr.slice(0, 4)}...${addr.slice(-4)}`,
            tags: typeof item === 'object' ? item?.tags ?? [] : [],
            notes: typeof item === 'object' ? item?.notes : undefined,
            active: typeof item === 'object' && typeof item?.active === 'boolean' ? item.active : true,
            autoTelegramNotify:
              typeof item === 'object' && typeof item?.autoTelegramNotify === 'boolean'
                ? item.autoTelegramNotify
                : true,
            recentActivities: typeof item === 'object' ? item?.recentActivities ?? [] : [],
            createdAt: now,
            updatedAt: now,
          });
        }
        const next = mergeClientFollowedWhales(converted, followedWhalesRef.current, activeKey);
        setFollowedWhales(next);
        writeScopedSavedWhales(activeKey, next);
        writeBrowserWhalesVault(next);
        return { importedCount: converted.length, totalCount: next.length };
      }
      const res = await fetch('/api/whales/follow/import', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...getSessionAuthHeaders(),
        },
        body: JSON.stringify({ whales: whalesToImport }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        walletKey?: string;
        importedCount?: number;
        totalCount?: number;
        followedWhales?: FollowedWhaleProfile[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to restore whale wallet list.');
      }
      const responseKey = data.walletKey ? normalizeClientWalletKey(data.walletKey) : activeKey;
      const next = data.followedWhales ?? [];
      setFollowedWhales(next);
      writeScopedSavedWhales(responseKey, next);
      writeBrowserWhalesVault(next);
      return {
        importedCount: data.importedCount ?? 0,
        totalCount: data.totalCount ?? next.length,
      };
    },
    []
  );

  const fetchCoinActivities = useCallback(async (showSpin = false, forceRefresh = false) => {
    const wl = watchlistMintsRef.current;
    const pf = portfolioMintsRef.current;
    if (wl.length === 0 && pf.length === 0) {
      if (lastCoinActivitiesSigRef.current !== '[]') {
        lastCoinActivitiesSigRef.current = '[]';
        setCoinActivities([]);
      }
      return;
    }
    if (showSpin) setActivitiesLoading(true);
    try {
      const params = new URLSearchParams();
      if (wl.length > 0) params.set('watchlist', wl.join(','));
      if (pf.length > 0) params.set('portfolio', pf.join(','));
      if (showSpin || forceRefresh) params.set('refresh', '1');
      const res = await fetch(`/api/solana/coins/recent-activity?${params.toString()}`);
      if (!res.ok) return;
      const data = (await res.json()) as { activities: CoinRecentActivityItem[] };
      const next = data.activities ?? [];
      const nextSig = JSON.stringify(
        next
          .slice(0, 15)
          .map((a) => `${a.mint}:${a.pairAddress}:${a.latestAction}:${a.latestTradeAt}:${a.priceUsd}`)
      );
      if (nextSig !== lastCoinActivitiesSigRef.current) {
        lastCoinActivitiesSigRef.current = nextSig;
        setCoinActivities(next);
      }
    } catch {
      // Non-blocking coin activity refresh
    } finally {
      if (showSpin) setActivitiesLoading(false);
    }
  }, []);

  const fetchAntiRugScan = useCallback(async (showLoader = false, forceRefresh = false) => {
    if (antiRugInFlightRef.current && !forceRefresh) return;
    antiRugInFlightRef.current = true;
    if (showLoader) setAntiRugLoading(true);
    try {
      const res = await fetch(
        `/api/solana/antirug-scan?minLiquidity=20000${
          forceRefresh || showLoader ? '&refresh=1' : ''
        }`
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to run anti-rugpull scan.');
      }
      const data = (await res.json()) as {
        candidates: AntiRugAuditCandidate[];
        updatedAt: string;
      };
      const list = data.candidates ?? [];
      setAntiRugCandidates(list);
      setAntiRugUpdatedAt(data.updatedAt);
      setAntiRugError(null);

      // Auto-notify when a verified safe coin has profitable repeat-buying whales
      const cfg = alertConfigRef.current;
      if (cfg.enabled) {
        const now = Date.now();
        const cooldownMs = 5 * 60 * 1000;
        const newlyDetected: VolumeAlertEvent[] = [];
        const freqMode = cfg.frequencyMode ?? 'all';

        const minWinRateThreshold = Math.max(
          cfg.minWhaleWinRatePct ?? 0,
          freqMode === 'whale_70' ? 70 : 0
        );

          for (const c of list) {
            const topW = c.qualifiedWhales[0];
            if (minWinRateThreshold > 0 && (!topW || (topW.winRatePct ?? 0) < minWinRateThreshold)) {
              continue;
            }
            if (freqMode === 'whale_70' && (!topW || topW.trackRecordScore < 70)) {
              continue;
            }
            if (freqMode === 'vol_100k' && c.volume5m < 100_000 && c.volume1h < 100_000) {
              continue;
            }

            if (
              isTokenStrictlySlBanned({
                mint: c.mint,
                pairAddress: c.pairAddress,
                symbol: c.symbol,
                chainId: c.chainId,
                marketCap: c.marketCap,
              })
            ) {
              continue;
            }
            if (
              c.rugRiskLevel === 'Safe / Low' &&
              !c.devDumpDetected &&
              c.mintAuthorityRenounced &&
              c.repeatProfitWhaleCount >= 1
            ) {
              if (cfg.onlyOptimalEntry !== false) {
                const liveTok = tokensRef.current.find((t) => t.mint === c.mint);
                const liveSig = liveTok?.smartEntrySignal;
                if (
                  c.priceChange5m > 18 ||
                  (c.expectancy && c.expectancy.expectedPct <= 0) ||
                  liveSig?.isOverbought ||
                  (liveSig && liveSig.rsi14 > 65) ||
                  (liveTok && liveTok.priceChange1h > 45)
                ) {
                  continue;
                }
              }
              const lastAt = lastWhaleAlertAt.current.get(c.mint) ?? 0;
              if (now - lastAt >= cooldownMs) {
                lastWhaleAlertAt.current.set(c.mint, now);
                const evNote = c.expectancy
                  ? ` · EV ${c.expectancy.expectedPct >= 0 ? '+' : ''}${c.expectancy.expectedPct.toFixed(1)}%`
                  : '';
                const note = topW
                  ? `Whale ${shortenAddress(topW.walletAddress, 4)} (${topW.trackRecordLabel}, ${topW.buyCount}x buys) · Buy Pressure ${c.buyPressurePct.toFixed(0)}% · Target +25%..+50%${evNote}`
                  : `${c.repeatProfitWhaleCount} repeat-buying whales · Buy Pressure ${c.buyPressurePct.toFixed(0)}% · Target +25%..+50%${evNote}`;

                newlyDetected.push({
                  id: `whale-${c.mint}-${now}`,
                  mint: c.mint,
                  pairAddress: c.pairAddress,
                  symbol: c.symbol,
                  name: c.name,
                  dexId: c.dexId,
                  priceUsd: c.priceUsd,
                  priceChange5m: c.priceChange5m,
                  volume5m: c.volume5m,
                  avg5mBaseline: c.volume1h > 0 ? c.volume1h / 12 : c.volume5m,
                  spikeMultiplier: Math.max(c.volumeSpikeRatio, 1.5),
                  buyRatio: c.buyPressurePct,
                  timestamp: new Date(now).toISOString(),
                  read: false,
                  alertKind: 'whale_repeat_buy',
                  note,
                });
              }
            }
          }

          if (newlyDetected.length > 0) {
            for (const ev of newlyDetected) {
              pushAlertInboxItem({
                id: `whale:${ev.id}`,
                kind: 'whale_repeat',
                symbol: ev.symbol,
                mint: ev.mint,
                chainId: ev.chainId || 'solana',
                title: `${ev.symbol} · Whale Repeat Buy`,
                detail: ev.note || 'Repeated whale accumulation detected',
                priceUsd: ev.priceUsd,
              });
            }
            setAlerts((prev) => [...newlyDetected, ...prev].slice(0, 60));
            const first = newlyDetected[0];
            setToastAlert(first);
            if (cfg.soundEnabled) playVolumeAlertChime();
            if (
              cfg.browserNotifyEnabled &&
              typeof window !== 'undefined' &&
              'Notification' in window &&
              Notification.permission === 'granted'
            ) {
              try {
                new Notification(`Repeat Whale Buy · ${first.symbol} (Anti-Rug Safe)`, {
                  body: first.note || `Target +25%..+50% (${formatPrice(first.priceUsd * 1.25)})`,
                });
              } catch {
                // Ignore browser notification failure
              }
            }

            // Relay whale repeat-buy alert to Telegram if configured & authenticated
            if (walletSessionVerifiedRef.current) {
              const matchingCandidate = list.find((item) => item.mint === first.mint);
              void fetch('/api/telegram/notify', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                  'Content-Type': 'application/json',
                  ...getSessionAuthHeaders(),
                },
                body: JSON.stringify({
                  kind: 'whale_repeat_buy',
                  mint: first.mint,
                  symbol: first.symbol,
                  name: first.name,
                  priceUsd: first.priceUsd,
                  note: first.note,
                  url: matchingCandidate?.url,
                }),
              }).catch(() => {
                // Non-blocking Telegram relay
              });
            }
          }
        }
      } catch (err) {
        if (showLoader) {
          setAntiRugError(err instanceof Error ? err.message : 'Failed to load anti-rugpull audit.');
        }
      } finally {
        antiRugInFlightRef.current = false;
        if (showLoader) setAntiRugLoading(false);
      }
    },
    []
  );

  // Deferred, non-blocking initialization for non-Phantom wallet providers, auth view & chart modal chunks after initial boot paint
  useEffect(() => {
    let cancelProviderInit: (() => void) | null = null;
    const cancelBootWarmup = scheduleIdleWork(
      () => {
        import('./components/WalletAuthView').catch(() => {
          // Non-fatal background preload; lazyWithRetry handles actual navigation
        });
        cancelProviderInit = initializeNonPhantomProvidersDeferred(
          () => {
            setNonPhantomBootReady(true);
          },
          { initialDelayMs: 120 }
        );
      },
      { delayMs: 1400, timeoutMs: 2500 }
    );
    const cancelChartWarmup = scheduleIdleWork(
      () => {
        import('./components/TokenChartPanel').catch(() => {
          // Non-fatal background preload; lazyWithRetry handles actual modal open
        });
      },
      { delayMs: 2800, timeoutMs: 4000 }
    );
    return () => {
      cancelBootWarmup();
      cancelChartWarmup();
      cancelProviderInit?.();
    };
  }, []);

  // Zero Dummy Auto-Connect on Entry: only restore if explicit client session token exists (stays active until manual disconnect)
  useEffect(() => {
    let active = true;
    let cancelDeferredHydration: (() => void) | null = null;
    const cancelDeferredRegistry = scheduleIdleWork(
      () => {
        if (active) void refreshSavedWallets();
      },
      { delayMs: 260, timeoutMs: 700 }
    );

    const restoreSession = async () => {
      try {
        // Restore via HttpOnly session cookie (and clean up any legacy localStorage token)
        const res = await fetch('/api/auth/session', {
          credentials: 'same-origin',
          headers: {
            Accept: 'application/json',
            ...getSessionAuthHeaders(),
          },
        });
        if (!res.ok || !active) {
          setInMemorySessionToken(null);
          await loadWalletProfile('');
          sessionBootDoneRef.current = true;
          return;
        }
        const data = await safeParseJsonResponse<{
          session: SavedWalletSessionMeta | null;
          sessionToken: string | null;
        }>(res, 'Failed to read saved wallet session.');
        if (
          data.session &&
          data.session.address &&
          data.session.verified === true &&
          data.session.provider !== 'manual' &&
          data.session.authMethod !== 'manual' &&
          active
        ) {
          const restoredSession = data.session;
          const isEvm = Boolean(restoredSession.isEvm) || isValidEvmAddress(restoredSession.address);
          const resolvedChain = restoredSession.walletChain || (isEvm ? 'base' : 'solana');
          const chainMeta = getPumpFunChainMeta(resolvedChain, restoredSession.address);

          if (data.sessionToken) {
            setInMemorySessionToken(data.sessionToken);
          }

          // Immediately bind address ref and optimistic session before RPC resolves so profile/whales never mismatch
          walletSessionAddressRef.current = restoredSession.address;
          walletSessionVerifiedRef.current = true;
          setWalletSession((prev) =>
            prev && prev.address === restoredSession.address
              ? prev
              : {
                  address: restoredSession.address,
                  solBalance: 0,
                  solPriceUsd: 0,
                  solUsdValue: 0,
                  nativeSymbol: chainMeta.nativeSymbol,
                  nativeBalance: 0,
                  nativePriceUsd: 0,
                  nativeUsdValue: 0,
                  totalUsdValue: 0,
                  tokens: [],
                  provider: restoredSession.provider,
                  walletChain: resolvedChain,
                  isEvm,
                  verified: restoredSession.verified,
                  authMethod: restoredSession.authMethod,
                  onChainVerified: Boolean(restoredSession.onChainVerified),
                  onChainTxSignature: restoredSession.onChainTxSignature,
                  signature: restoredSession.signature,
                  verifiedAt: restoredSession.verifiedAt,
                  lastActivityAt: restoredSession.lastActivityAt ?? Date.now(),
                }
          );

          await loadWalletProfile(data.sessionToken ?? undefined, restoredSession.address);
          sessionBootDoneRef.current = true;
          void fetchFollowedWhales();

          // Non-Phantom providers yield to an idle slice so UI boot stays responsive without blocking frames
          if (restoredSession.provider !== 'phantom') {
            cancelDeferredHydration = scheduleIdleWork(
              () => {
                if (active) {
                  void fetchWalletOnChain(restoredSession);
                }
              },
              { delayMs: 120, timeoutMs: 500 }
            );
          } else {
            await fetchWalletOnChain(restoredSession);
          }
        } else if (active) {
          setInMemorySessionToken(null);
          walletSessionVerifiedRef.current = false;
          await loadWalletProfile('');
          sessionBootDoneRef.current = true;
          void fetchFollowedWhales();
        }
      } catch {
        // Non-blocking: fall back to guest profile cleanly
        if (active) {
          setInMemorySessionToken(null);
          walletSessionVerifiedRef.current = false;
          await loadWalletProfile('');
          sessionBootDoneRef.current = true;
        }
      } finally {
        if (active) {
          sessionBootDoneRef.current = true;
        }
      }
    };

    void restoreSession();
    return () => {
      active = false;
      cancelDeferredRegistry();
      cancelDeferredHydration?.();
    };
  }, [fetchFollowedWhales, fetchWalletOnChain, loadWalletProfile, refreshSavedWallets]);

  const isWalletLoginScreen = activeView === 'portfolio' && !walletSession;

  // Run all real-time market, anti-rug whale, copy-trading, followed whales, coin activities & 24/7 Telegram status sync with adaptive rate & tab-visibility awareness
  useEffect(() => {
    if (isWalletLoginScreen) {
      if (tokensRef.current.length === 0) {
        const cancelLoginTickerWarmup = scheduleIdleWork(
          () => {
            void fetchMarketFeed(false, false);
          },
          { delayMs: 250, timeoutMs: 800 }
        );
        return () => cancelLoginTickerWarmup();
      }
      return;
    }

    let cancelled = false;
    void fetchMarketFeed(true, true);
    if (activeViewRef.current === 'antirug') {
      void fetchAntiRugScan(true, false);
    }

    const cancelSlice1 = scheduleIdleWork(
      () => {
        if (cancelled) return;
        void fetchFollowedWhales();
        void fetchCopyStrategies();
      },
      { delayMs: 260, timeoutMs: 850 }
    );

    const cancelSlice2 = scheduleIdleWork(
      () => {
        if (cancelled) return;
        if (activeViewRef.current !== 'antirug') {
          void fetchAntiRugScan(false, false);
        }
        void fetchTelegramStatus();
        void fetchCoinActivities(false, false);
      },
      { delayMs: 900, timeoutMs: 1800 }
    );

    if (isAutoRefreshPaused) {
      return () => {
        cancelled = true;
        cancelSlice1();
        cancelSlice2();
      };
    }

    const marketMs = refreshRateSec * 1000;
    const antiRugMs = Math.max(12, refreshRateSec * 3) * 1000;
    const telegramSyncMs = Math.max(8, refreshRateSec + 3) * 1000;

    const marketInterval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchMarketFeed(false, false);
    }, marketMs);

    const antiRugInterval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const view = activeViewRef.current;
      if (view !== 'antirug' && view !== 'market' && view !== 'snipe') return;
      void fetchAntiRugScan(false, false);
    }, antiRugMs);

    const telegramSyncInterval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (syncInFlightRef.current) return;
      syncInFlightRef.current = true;
      void Promise.allSettled([
        fetchTelegramStatus(),
        fetchFollowedWhales(),
        fetchCoinActivities(false, false),
        fetchCopyStrategies(),
      ]).finally(() => {
        syncInFlightRef.current = false;
      });
    }, telegramSyncMs);

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined' || document.hidden || isAutoRefreshPausedRef.current) {
        return;
      }
      void fetchMarketFeed(false, true);
      void fetchAntiRugScan(false, false);
      void fetchFollowedWhales();
      void fetchCoinActivities(false, true);
      void fetchTelegramStatus();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      cancelSlice1();
      cancelSlice2();
      window.clearInterval(marketInterval);
      window.clearInterval(antiRugInterval);
      window.clearInterval(telegramSyncInterval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [
    isWalletLoginScreen,
    selectedPumpChain,
    refreshRateSec,
    isAutoRefreshPaused,
    fetchMarketFeed,
    fetchAntiRugScan,
    fetchTelegramStatus,
    fetchCopyStrategies,
    fetchFollowedWhales,
    fetchCoinActivities,
  ]);

  // Dedicated 1-hour (3,600,000ms) automatic update loop for the top trending coins marquee
  useEffect(() => {
    const updatedMs = trendingTickerMeta.updatedAt
      ? Date.parse(trendingTickerMeta.updatedAt)
      : NaN;
    const isStale =
      !Number.isFinite(updatedMs) ||
      Date.now() - updatedMs >= TRENDING_TICKER_INTERVAL_MS ||
      trendingTickerMeta.tokens.length === 0;

    let cancelInitial: (() => void) | null = null;
    if (isStale) {
      cancelInitial = scheduleIdleWork(
        () => {
          void fetchTrendingTicker(false);
        },
        { delayMs: 120, timeoutMs: 750 }
      );
    }

    const hourlyTimer = window.setInterval(() => {
      void fetchTrendingTicker(true);
    }, TRENDING_TICKER_INTERVAL_MS);

    const onVisibilityResume = () => {
      if (typeof document === 'undefined' || document.hidden) return;
      const lastMs = trendingTickerMeta.updatedAt
        ? Date.parse(trendingTickerMeta.updatedAt)
        : NaN;
      if (!Number.isFinite(lastMs) || Date.now() - lastMs >= TRENDING_TICKER_INTERVAL_MS) {
        void fetchTrendingTicker(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityResume);

    return () => {
      cancelInitial?.();
      window.clearInterval(hourlyTimer);
      document.removeEventListener('visibilitychange', onVisibilityResume);
    };
  }, [fetchTrendingTicker, trendingTickerMeta.updatedAt, trendingTickerMeta.tokens.length]);

  // Fetch wallet transaction history & weekly PNL whenever a wallet session is active
  const activeWalletAddress = walletSession?.address;
  const activeWalletChain = walletSession?.walletChain;
  useEffect(() => {
    if (!activeWalletAddress) return;
    void fetchWalletTransactions(activeWalletAddress, activeWalletChain);
  }, [activeWalletAddress, activeWalletChain, fetchWalletTransactions]);

  // Auto-dismiss toast notification after 7s
  useEffect(() => {
    if (!toastAlert) return;
    const timer = window.setTimeout(() => setToastAlert(null), 7000);
    return () => window.clearTimeout(timer);
  }, [toastAlert]);

  useEffect(() => {
    if (!priceToastAlert) return;
    const timer = window.setTimeout(() => setPriceToastAlert(null), 8000);
    return () => window.clearTimeout(timer);
  }, [priceToastAlert]);

  useEffect(() => {
    if (!whaleFollowToast) return;
    const timer = window.setTimeout(() => setWhaleFollowToast(null), 8000);
    return () => window.clearTimeout(timer);
  }, [whaleFollowToast]);

  useEffect(() => {
    if (!swingToastAlert) return;
    const timer = window.setTimeout(() => setSwingToastAlert(null), 9000);
    return () => window.clearTimeout(timer);
  }, [swingToastAlert]);

  const handleToggleWatchlist = useCallback((mint: string) => {
    setWatchlistMints((prev) =>
      prev.includes(mint) ? prev.filter((m) => m !== mint) : [...prev, mint]
    );
  }, []);

  const handleAddCustomMint = useCallback((token: SolanaTokenMarket) => {
    setCustomMints((prev) => (prev.includes(token.mint) ? prev : [...prev, token.mint]));
    setWatchlistMints((prev) => (prev.includes(token.mint) ? prev : [...prev, token.mint]));
    setTokens((prev) => {
      const targetChain = (token.chainId || 'solana').toLowerCase();
      const targetMint = token.mint.toLowerCase();
      const exists = prev.some(
        (t) => (t.chainId || 'solana').toLowerCase() === targetChain && t.mint.toLowerCase() === targetMint
      );
      return exists ? prev : [token, ...prev];
    });
    setSelectedMint(token.mint);
    setSelectedChainId(token.chainId || null);
    setCustomSelectedToken(token);
  }, []);

  const handleDismissEntryCoin = useCallback(
    (coin: { mint: string; symbol?: string; name?: string; reason?: string }) => {
      const mint = coin.mint.trim();
      if (!mint) return;
      const matched = tokensRef.current.find((t) => t.mint === mint);
      const nextEntry: DismissedEntryCoin = {
        mint,
        symbol: (coin.symbol ?? matched?.symbol ?? mint.slice(0, 6)).trim().slice(0, 24),
        name: (coin.name ?? matched?.name)?.trim().slice(0, 60) || undefined,
        dismissedAt: new Date().toISOString(),
        reason: coin.reason?.trim().slice(0, 120) || undefined,
      };
      setDismissedEntryCoins((prev) => {
        const filtered = prev.filter((item) => item.mint !== mint);
        return [nextEntry, ...filtered].slice(0, 150);
      });
    },
    []
  );

  const handleRestoreEntryCoin = useCallback((mint: string) => {
    setDismissedEntryCoins((prev) => prev.filter((item) => item.mint !== mint));
  }, []);

  const handleClearDismissedEntryCoins = useCallback(() => {
    setDismissedEntryCoins([]);
  }, []);

  const handleRunSentiment = useCallback(async (token: SolanaTokenMarket) => {
    setSelectedMint(token.mint);
    setSelectedChainId(token.chainId || null);
    setCustomSelectedToken(token);
    setActiveView('sentiment');
    setAnalyzingSentiment(true);
    setSentimentError(null);

    try {
      const res = await fetch('/api/sentiment/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to process AI sentiment analysis.');
      }
      const result = (await res.json()) as SentimentAnalysisResult;
      setSentimentResult(result);
    } catch (err) {
      setSentimentError(
        err instanceof Error ? err.message : 'Failed to run market sentiment analysis.'
      );
    } finally {
      setAnalyzingSentiment(false);
    }
  }, []);

  const handleInspectMint = useCallback(async (mint: string) => {
    const existing = tokensRef.current.find((t) => t.mint === mint);
    if (existing) {
      setSelectedMint(existing.mint);
      setSelectedChainId(existing.chainId || null);
      setCustomSelectedToken(existing);
      setActiveView('market');
      return;
    }

    setCustomMints((prev) => (prev.includes(mint) ? prev : [...prev, mint]));
    setSelectedMint(mint);
    setSelectedChainId(null);
    setActiveView('market');
  }, []);

  const handleRequestBrowserPermission = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setBrowserPermission('unsupported');
      return;
    }
    const perm = await Notification.requestPermission();
    setBrowserPermission(perm);
    if (perm === 'granted') {
      setAlertConfig((prev) => ({ ...prev, browserNotifyEnabled: true }));
    }
  }, []);

  const handleTriggerTestAlert = () => {
    const sample = tokens[0];
    const testEvent: VolumeAlertEvent = {
      id: `test-${Date.now()}`,
      mint: sample?.mint ?? 'So11111111111111111111111111111111111111112',
      symbol: sample?.symbol ?? 'SOL',
      name: sample?.name ?? 'Solana',
      dexId: sample?.dexId ?? 'raydium',
      priceUsd: sample?.priceUsd ?? 180,
      priceChange5m: sample?.priceChange5m ?? 2.45,
      volume5m: (sample?.volume5m ?? 125000) || 125000,
      avg5mBaseline: 40000,
      spikeMultiplier: Math.max(alertConfig.multiplierThreshold + 0.8, 2.8),
      buyRatio: sample?.buyRatio1h ?? 64,
      timestamp: new Date().toISOString(),
      read: false,
      isTest: true,
    };
    setAlerts((prev) => [testEvent, ...prev].slice(0, 50));
    triggerNotificationEffects(testEvent);
  };

  const [alertInboxOpen, setAlertInboxOpen] = useState(false);
  const [inboxUnreadCount, setInboxUnreadCount] = useState<number>(() => countUnreadAlertInbox());

  useEffect(() => {
    const syncInbox = () => setInboxUnreadCount(countUnreadAlertInbox());
    syncInbox();
    window.addEventListener(ALERT_INBOX_EVENT, syncInbox);
    return () => window.removeEventListener(ALERT_INBOX_EVENT, syncInbox);
  }, []);

  const unreadAlertsCount = useMemo(
    () => alerts.filter((a) => !a.read).length,
    [alerts]
  );

  const selectedToken = useMemo(() => {
    const targetMint = selectedMint?.toLowerCase();
    const targetChain = selectedChainId?.toLowerCase();
    if (targetMint) {
      const exact = tokens.find(
        (t) =>
          t.mint.toLowerCase() === targetMint &&
          (!targetChain || (t.chainId || 'solana').toLowerCase() === targetChain)
      );
      if (exact) return exact;
      if (
        customSelectedToken &&
        customSelectedToken.mint.toLowerCase() === targetMint &&
        (!targetChain || (customSelectedToken.chainId || 'solana').toLowerCase() === targetChain)
      ) {
        return customSelectedToken;
      }
    }
    return tokens[0] ?? customSelectedToken ?? null;
  }, [tokens, selectedMint, selectedChainId, customSelectedToken]);

  const antiRugRiskByMint = useMemo(() => {
    const map: Record<
      string,
      {
        score: number;
        riskLevel: AntiRugAuditCandidate['rugRiskLevel'];
        reasons: string[];
      }
    > = {};
    for (const c of antiRugCandidates) {
      map[c.mint] = {
        score: c.rugSafetyScore,
        riskLevel: c.rugRiskLevel,
        reasons: c.safetyChecks ?? [],
      };
    }
    return map;
  }, [antiRugCandidates]);

  const followedWhaleAddresses = useMemo(
    () => followedWhales.map((w) => w.walletAddress),
    [followedWhales]
  );

  const modalWalletHoldings: WalletTokenHolding[] = useMemo(
    () => walletSession?.tokens ?? EMPTY_WALLET_HOLDINGS,
    [walletSession?.tokens]
  );

  const modalWalletSolPriceUsd = useMemo(
    () =>
      walletSession?.solPriceUsd ||
      tokens.find((t) => t.symbol === 'SOL')?.priceUsd ||
      0,
    [walletSession?.solPriceUsd, tokens]
  );

  const handleCloseChartModal = useCallback(() => {
    setChartModalToken(null);
  }, []);

  const handleConnectWalletFromModal = useCallback(() => {
    setChartModalToken(null);
    setActiveView('portfolio');
  }, []);

  const handleRefreshMarket = useCallback(() => {
    void fetchMarketFeed(true, true);
  }, [fetchMarketFeed]);

  const handleRefreshCoinActivities = useCallback(() => {
    void fetchCoinActivities(true, true);
  }, [fetchCoinActivities]);

  const handleSelectMarketToken = useCallback((token: SolanaTokenMarket) => {
    setSelectedMint(token.mint);
    setSelectedChainId(token.chainId || null);
    setCustomSelectedToken(token);
    setChartModalToken((prev) =>
      prev
        ? {
            chainId: token.chainId,
            mint: token.mint,
            pairAddress: token.pairAddress,
            symbol: token.symbol,
            name: token.name,
            priceUsd: token.priceUsd,
            url: token.url,
            target50Price: token.priceUsd * 1.5,
            target2xPrice: token.priceUsd * 2,
          }
        : prev
    );
  }, []);

  const handleOpenMarketChart = useCallback(
    (token: {
      chainId?: string;
      mint: string;
      pairAddress: string;
      symbol: string;
      name?: string;
      priceUsd: number;
      url?: string;
    }) => {
      setChartModalToken({
        chainId: token.chainId,
        mint: token.mint,
        pairAddress: token.pairAddress,
        symbol: token.symbol,
        name: token.name,
        priceUsd: token.priceUsd,
        url: token.url,
        target50Price: token.priceUsd * 1.5,
        target2xPrice: token.priceUsd * 2,
      });
    },
    []
  );

  const handleOpenWhaleRadar = useCallback(() => {
    setActiveView('whales');
  }, []);

  const handleOpenCopyTrade = useCallback(() => {
    setActiveView('copytrade');
  }, []);

  const handleToggleEarlyPush = useCallback(() => {
    setEarlyPushEnabled((prev) => !prev);
  }, []);

  const handleAddWatchlistAndCustomMint = useCallback(
    (mint: string) => {
      handleToggleWatchlist(mint);
      setCustomMints((prev) => (prev.includes(mint) ? prev : [...prev, mint]));
    },
    [handleToggleWatchlist]
  );

  const handleToggleFollowWhaleFromModal = useCallback(
    async (whaleWallet: string) => {
      const existing = followedWhalesRef.current.find((w) => w.walletAddress === whaleWallet);
      if (existing) {
        await handleDeleteFollowedWhale(existing.id);
      } else {
        await handleFollowWhale({
          walletAddress: whaleWallet,
          autoTelegramNotify: true,
        });
      }
    },
    [handleDeleteFollowedWhale, handleFollowWhale]
  );

  const dailyUnreadCount = useMemo(
    () => alerts.filter((a) => !a.read && a.alertKind !== 'swing_fib_oversold').length,
    [alerts]
  );

  const isSwingWorkspace = activeView === 'swing';
  const customPriceAlertsCount = useMemo(
    () => Object.keys(customPriceAlerts).length,
    [customPriceAlerts]
  );
  const heroCopy = HERO_VIEW_COPY[activeView];
  const handleSelectDailyTradeFromHero = useCallback(() => {
    if (activeViewRef.current === 'swing') setActiveView('market');
  }, []);
  const handleSelectSwingTradeFromHero = useCallback(() => {
    setActiveView('swing');
  }, []);
  const handleToggleSentimentFromHero = useCallback(() => {
    setActiveView((prev) => (prev === 'sentiment' ? 'market' : 'sentiment'));
  }, []);

  const showDailyToastStack =
    !isSwingWorkspace &&
    (whaleSellAlerts.length > 0 ||
      toastAlert !== null ||
      priceToastAlert !== null ||
      whaleFollowToast !== null ||
      earlyWhaleToast !== null);

  const rootBgClass =
    holidayTheme === 'natal'
      ? 'bg-[#081311]'
      : holidayTheme === 'tahun_baru'
      ? 'bg-[#070C18]'
      : holidayTheme === 'imlek'
      ? 'bg-[#130709]'
      : holidayTheme === 'idul_fitri'
      ? 'bg-[#06120E]'
      : holidayTheme === 'moonlit_night'
      ? 'bg-transparent'
      : 'bg-[#0B1220]';

  const headerThemeClass =
    holidayTheme === 'natal'
      ? 'border-emerald-400/20 bg-[#081311]/92'
      : holidayTheme === 'tahun_baru'
      ? 'border-amber-400/20 bg-[#070C18]/92'
      : holidayTheme === 'imlek'
      ? 'border-amber-400/20 bg-[#130709]/92'
      : holidayTheme === 'idul_fitri'
      ? 'border-emerald-400/20 bg-[#06120E]/92'
      : holidayTheme === 'moonlit_night'
      ? 'border-indigo-200/20 bg-[#131936]/78'
      : 'border-white/[0.08] bg-[#0B1220]/95';

  const navUnderlineClass =
    holidayTheme === 'natal'
      ? 'bg-red-500'
      : holidayTheme === 'tahun_baru'
      ? 'bg-amber-400'
      : holidayTheme === 'imlek'
      ? 'bg-amber-400'
      : holidayTheme === 'idul_fitri'
      ? 'bg-emerald-400'
      : holidayTheme === 'moonlit_night'
      ? 'bg-indigo-300'
      : 'bg-[#2DE2B1]';

  return (
    <div
      id="top"
      className={`relative min-h-screen text-[#F2F6FC] flex flex-col transition-colors duration-300 ${rootBgClass}`}
    >
      <FestiveAmbientBackdrop theme={holidayTheme} ambientEnabled={holidayAmbientEnabled} />
      <GlobalRefreshBar />
      {/* Montra-Inspired Clean 3-Zone Header with Quenvora Logo */}
      <header className={`sticky top-0 z-30 border-b backdrop-blur-sm transition-colors duration-300 ${headerThemeClass}`}>
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-2.5 sm:gap-4 xl:gap-6 px-3 sm:px-6 py-2 sm:py-2.5 min-w-0">
          {/* Zone 1: Theme-Adaptive Icon + QUENVORA Wordmark + Centered Tagline Lockup */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveView('market');
            }}
            translate="no"
            className="notranslate group inline-flex flex-col items-center bg-transparent whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2DE2B1] rounded"
            aria-label="Quenvora Home"
          >
            <span className="inline-flex items-center gap-1.5 sm:gap-2.5">
              {(() => {
                const logoColors =
                  holidayTheme === 'moonlit_night'
                    ? { start: '#E0E7FF', mid: '#A5B4FC', end: '#818CF8', dot: '#FDE68A' }
                    : holidayTheme === 'natal'
                    ? { start: '#34D399', mid: '#FBBF24', end: '#EF4444', dot: '#FDE047' }
                    : holidayTheme === 'tahun_baru'
                    ? { start: '#38BDF8', mid: '#FBBF24', end: '#F59E0B', dot: '#FDE047' }
                    : holidayTheme === 'imlek'
                    ? { start: '#FACC15', mid: '#FB7185', end: '#DC2626', dot: '#FEF08A' }
                    : holidayTheme === 'idul_fitri'
                    ? { start: '#10B981', mid: '#34D399', end: '#EAB308', dot: '#FDE047' }
                    : { start: '#2DE2B1', mid: '#4CA8F0', end: '#7C5CFF', dot: '#2DE2B1' };
                return (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 38 36"
                    className="h-5 sm:h-7 w-auto shrink-0 select-none transition-transform duration-200 group-hover:scale-[1.03]"
                    fill="none"
                  >
                    <defs>
                      <linearGradient id="qvHeaderArcGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor={logoColors.start} />
                        <stop offset="55%" stopColor={logoColors.mid} />
                        <stop offset="100%" stopColor={logoColors.end} />
                      </linearGradient>
                      <linearGradient id="qvHeaderTailGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor={logoColors.end} />
                        <stop offset="65%" stopColor={logoColors.mid} />
                        <stop offset="100%" stopColor={logoColors.dot} />
                      </linearGradient>
                    </defs>
                    <path
                      d="M24.6 19.5 A10.2 10.2 0 1 0 17.5 25.9"
                      stroke="url(#qvHeaderArcGrad)"
                      strokeWidth="3.8"
                      strokeLinecap="round"
                    />
                    <path
                      d="M17.6 25.8 L19.8 30.2 L23.2 24.4 L25.8 27.8 L31.8 17.8"
                      stroke="url(#qvHeaderTailGrad)"
                      strokeWidth="2.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle cx="32" cy="17.3" r="2.7" fill={logoColors.dot} />
                  </svg>
                );
              })()}
              <span
                className={`block h-[15px] sm:h-[21px] aspect-[1006/148] overflow-hidden shrink-0 transition-transform duration-200 group-hover:scale-[1.01] ${
                  holidayTheme === 'moonlit_night'
                    ? 'drop-shadow-[0_1px_10px_rgba(199,210,254,0.32)]'
                    : 'drop-shadow-[0_1px_8px_rgba(45,226,177,0.14)]'
                }`}
              >
                <img
                  src="/assets/aistudio/quenvora-name-tagline-for-dark_d65c2d95.png"
                  alt="Quenvora"
                  className="block w-full h-auto max-w-none -mt-[3.5%] select-none"
                />
              </span>
            </span>
            <span
              className={`mt-0.5 text-center text-[7.5px] sm:text-[9.5px] font-medium tracking-[0.015em] leading-none select-none ${
                holidayTheme === 'moonlit_night' ? 'text-indigo-100/90' : 'text-[#B4CFC7]'
              }`}
            >
              Hear the whales before the chart does.
            </span>
          </a>

          {/* Zone 2: Responsive Wrapping Navigation Links (Laptop/Desktop + Chrome Translate Safe) */}
          <nav
            aria-label="Quenvora Main Navigation"
            className="hidden lg:flex min-w-0 flex-1 flex-wrap items-center justify-center gap-x-3 gap-y-1 xl:gap-x-5 text-xs xl:text-[13px] font-medium"
          >
            {(
              [
                { id: 'market', label: 'Market', isActive: activeView === 'market' || activeView === 'sentiment' },
                { id: 'snipe', label: 'Snipe 25–50%', isActive: activeView === 'snipe' },
                {
                  id: 'copytrade',
                  label: copyStrategies.length > 0 ? `Copy-Trade (${copyStrategies.length})` : 'Copy-Trade',
                  isActive: activeView === 'copytrade',
                },
                { id: 'antirug', label: 'Anti-Rug', isActive: activeView === 'antirug' },
                { id: 'whales', label: 'Whales', isActive: activeView === 'whales' },
                { id: 'heatmap', label: 'Whale Heatmap', isActive: activeView === 'heatmap' },
                { id: 'swing', label: 'Swing Fib', isActive: activeView === 'swing' },
                {
                  id: 'alerts',
                  label:
                    dailyUnreadCount > 0
                      ? `Alerts (${dailyUnreadCount})`
                      : unreadAlertsCount > 0
                      ? `Alerts (${unreadAlertsCount})`
                      : 'Alerts',
                  isActive: activeView === 'alerts',
                },
              ] as Array<{ id: ActiveView; label: string; isActive: boolean }>
            ).map((navItem) => (
              <button
                key={navItem.id}
                type="button"
                onClick={() => setActiveView(navItem.id)}
                className={`relative px-1 py-1.5 leading-tight text-center transition-colors ${
                  navItem.isActive
                    ? 'text-[#F2F6FC] font-semibold'
                    : 'text-slate-400 hover:text-[#F2F6FC]'
                }`}
              >
                <span>{navItem.label}</span>
                {navItem.isActive && (
                  <span
                    aria-hidden="true"
                    className={`absolute inset-x-0 bottom-0 h-[2px] ${navUnderlineClass}`}
                  />
                )}
              </button>
            ))}
          </nav>

          {/* Zone 3: Alert Inbox + Official X Link + Primary Wallet Action (Top-Right Corner) */}
          <div className="shrink-0 flex items-center gap-2 sm:gap-2.5 max-w-full">
            <button
              type="button"
              onClick={() => setAlertInboxOpen(true)}
              aria-label={`Open Alert Inbox${inboxUnreadCount > 0 ? ` (${inboxUnreadCount} unread)` : ''}`}
              title="Alert Inbox (TP/SL, Signals & Market Alerts)"
              className={`relative inline-flex h-9 w-9 items-center justify-center rounded-md border transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DE2B1] ${
                holidayTheme === 'moonlit_night'
                  ? 'border-indigo-200/30 bg-[#1C2454]/85 text-indigo-100 hover:border-amber-200/60 hover:bg-[#27316E] hover:text-white'
                  : 'border-white/15 bg-[#10192B] text-slate-200 hover:border-[#2DE2B1]/60 hover:bg-[#15223B] hover:text-white'
              }`}
            >
              <Bell className="h-4 w-4" />
              {inboxUnreadCount > 0 && (
                <span className="absolute -right-1 -top-1 inline-flex min-w-[16px] h-4 items-center justify-center rounded-full bg-cyan-400 px-1 font-mono text-[9px] font-bold text-[#090D16] tabular-nums">
                  {inboxUnreadCount > 99 ? '99' : inboxUnreadCount}
                </span>
              )}
            </button>
            <a
              href={QUENVORA_X_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Official Quenvora X Account (@quenvora)"
              title="Follow Quenvora on X (@quenvora)"
              className={`inline-flex h-9 w-9 items-center justify-center rounded-md border transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DE2B1] ${
                holidayTheme === 'moonlit_night'
                  ? 'border-indigo-200/30 bg-[#1C2454]/85 text-indigo-100 hover:border-amber-200/60 hover:bg-[#27316E] hover:text-white'
                  : 'border-white/15 bg-[#10192B] text-slate-200 hover:border-[#2DE2B1]/60 hover:bg-[#15223B] hover:text-white'
              }`}
            >
              <XSocialLogo className="h-4 w-4" />
            </a>
            {walletSession ? (
              <button
                type="button"
                onClick={() => setActiveView('portfolio')}
                translate="no"
                className={`notranslate inline-flex min-h-[36px] sm:min-h-0 items-center gap-1.5 sm:gap-2 rounded-md border px-2.5 sm:px-3.5 py-1.5 sm:py-2 font-mono text-xs font-medium transition-colors shrink-0 ${
                  holidayTheme === 'natal'
                    ? 'qv-snow-cap border-amber-300/50 bg-gradient-to-r from-emerald-900/90 to-red-900/80 text-white hover:brightness-110'
                    : holidayTheme === 'moonlit_night'
                    ? 'qv-moon-cap border-amber-200/50 bg-gradient-to-r from-[#2D356B]/95 via-[#434B8C]/90 to-[#5E4B9E]/90 text-amber-50 hover:brightness-110'
                    : activeView === 'portfolio'
                    ? 'border-[#2DE2B1]/70 bg-[#111D33] text-[#F2F6FC]'
                    : 'border-white/15 bg-[#10192B] text-[#F2F6FC] hover:border-[#2DE2B1]/50'
                }`}
              >
                {walletSession.verified ? (
                  <ShieldCheck className="h-3.5 w-3.5 text-[#2DE2B1] shrink-0" />
                ) : (
                  <Wallet className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                )}
                <span>{shortenAddress(walletSession.address, 4)}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveView('portfolio')}
                className="btn-primary inline-flex min-h-[36px] sm:min-h-0 items-center gap-1.5 sm:gap-2 rounded-md px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-[11.5px] sm:text-xs leading-tight shrink-0"
              >
                <Wallet className="h-3.5 w-3.5 shrink-0" />
                <span>Connect Wallet</span>
              </button>
            )}
          </div>
        </div>

        {/* Tablet/Mobile Single-Line Horizontal Scroll Navigation */}
        <div className="flex lg:hidden items-center gap-1.5 sm:gap-3 overflow-x-auto border-t border-white/[0.06] px-3 sm:px-6 py-1 text-xs font-medium">
          {(
            [
              { id: 'market', label: 'Market' },
              { id: 'snipe', label: 'Snipe' },
              {
                id: 'copytrade',
                label: copyStrategies.length > 0 ? `Copy-Trade (${copyStrategies.length})` : 'Copy-Trade',
              },
              { id: 'antirug', label: 'Anti-Rug' },
              { id: 'whales', label: 'Whales' },
              { id: 'heatmap', label: 'Heatmap' },
              { id: 'swing', label: 'Swing' },
              { id: 'sentiment', label: 'Sentiment' },
              { id: 'portfolio', label: 'Portfolio' },
              {
                id: 'alerts',
                label: unreadAlertsCount > 0 ? `Alerts (${unreadAlertsCount})` : 'Alerts',
              },
            ] as Array<{ id: ActiveView; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveView(item.id)}
              className={`relative inline-flex min-h-[38px] items-center px-2.5 py-1.5 text-[12.5px] whitespace-nowrap shrink-0 rounded-md transition-colors ${
                activeView === item.id
                  ? holidayTheme === 'natal'
                    ? 'text-amber-300 font-semibold'
                    : holidayTheme === 'moonlit_night'
                    ? 'text-amber-200 font-semibold'
                    : 'text-[#2DE2B1] font-semibold'
                  : 'text-slate-400 hover:text-[#F2F6FC]'
              }`}
            >
              {item.label}
              {activeView === item.id && (
                <span aria-hidden="true" className={`absolute inset-x-1.5 -bottom-[4px] h-[2px] ${navUnderlineClass}`} />
              )}
            </button>
          ))}
        </div>
      </header>

      {/* Auto-Running Trending Coin Marquee Bar (1-Hour Auto-Update) + Context Strip Directly Below Menu */}
      <LiveCoinTickerBar
        tokens={trendingTickerMeta.tokens.length > 0 ? trendingTickerMeta.tokens : tokens}
        loading={marketLoading}
        isSwingWorkspace={isSwingWorkspace}
        totalTokensCount={tokens.length}
        watchlistCount={watchlistMints.length}
        lastUpdated={lastUpdated}
        trendingUpdatedAt={trendingTickerMeta.updatedAt}
        trendingNextUpdateAt={trendingTickerMeta.nextUpdateAt}
        trendingSourceSummary={trendingTickerMeta.sourceSummary}
        isTrendingFeed={trendingTickerMeta.tokens.length > 0}
        isAutoRefreshPaused={isAutoRefreshPaused}
        holidayTheme={holidayTheme}
        onSelectToken={handleOpenMarketChart}
      />

      {/* Unified Non-Overlapping Notification Stack (Cleanly Separated: Daily DEX Alerts vs Swing Trade Alerts) */}
      {(showDailyToastStack || swingToastAlert !== null) && (
        <div className="pointer-events-none fixed right-3 sm:right-5 top-16 sm:top-20 z-[60] flex max-h-[calc(100vh-5rem)] w-[calc(100%-1.5rem)] sm:w-[calc(100%-2.5rem)] max-w-sm flex-col gap-2.5 overflow-y-auto pr-0.5">
          {swingToastAlert && (
            <div
              role="status"
              className="pointer-events-auto rounded-xl border border-cyan-500/60 bg-[#0F1623] p-4 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
                    <Target className="h-4 w-4 shrink-0" />
                    <span>[SWING TRADE · FIB 0.618–0.786 + OVERSOLD]</span>
                  </div>
                  <p className="text-sm font-semibold text-slate-100">
                    {swingToastAlert.symbol} ·{' '}
                    <span className="font-mono tabular-nums">
                      ${swingToastAlert.priceUsd >= 1 ? swingToastAlert.priceUsd.toFixed(3) : formatPrice(swingToastAlert.priceUsd)}
                    </span>
                  </p>
                  {swingToastAlert.note && (
                    <p className="font-mono text-xs text-slate-300 tabular-nums">
                      {swingToastAlert.note}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  aria-label="Dismiss swing notification"
                  onClick={() => setSwingToastAlert(null)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSwingJumpTarget({
                      tab: 'screener',
                      symbol: swingToastAlert.symbol,
                      nonce: Date.now(),
                    });
                    setActiveView('swing');
                    setSwingToastAlert(null);
                  }}
                  className="rounded-md bg-cyan-500/20 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/30 transition-colors"
                >
                  Open Swing Chart
                </button>
                <button
                  type="button"
                  onClick={() => setSwingToastAlert(null)}
                  className="rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {showDailyToastStack && (
            <>
          {/* High-Priority Sell Alert Stack (>25% Whale Single-Transaction Dump) */}
          {whaleSellAlerts.length > 0 && (
            <section
              role="alert"
              aria-live="assertive"
              aria-label="Significant Whale Dump Sell Alert"
              className="pointer-events-auto space-y-2.5"
            >
              {whaleSellAlerts.map((sellAlert) => {
                const liveTok = tokens.find((t) => t.mint === sellAlert.mint);
                const livePrice = liveTok?.priceUsd ?? sellAlert.priceUsd;
                const liveChange = liveTok?.priceChange5m ?? sellAlert.priceChange5m;
                const dumpPctDisplay =
                  typeof sellAlert.soldPortionPct === 'number'
                    ? `${sellAlert.soldPortionPct.toFixed(1)}%`
                    : '>25%';

                return (
                  <div
                    key={sellAlert.id}
                    className="rounded-xl border border-red-500/70 bg-[#140B0E] p-4 shadow-2xl"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 rounded-md border border-red-500/50 bg-red-500/20 px-2 py-0.5 text-[11px] font-bold tracking-wide text-red-200 whitespace-nowrap">
                            <AlertTriangle className="h-3.5 w-3.5 text-red-400 shrink-0" />
                            <span>Sell Alert</span>
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-red-300 tabular-nums whitespace-nowrap">
                            Whale Dump -{dumpPctDisplay} Position
                          </span>
                        </div>

                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="font-display text-sm font-bold text-slate-50">
                            {sellAlert.symbol}
                          </span>
                          {livePrice > 0 && (
                            <span className="font-mono text-xs text-slate-200 tabular-nums">
                              {formatPrice(livePrice)}
                            </span>
                          )}
                          {livePrice > 0 && (
                            <span
                              className={`font-mono text-xs tabular-nums ${
                                liveChange >= 0 ? 'text-emerald-400' : 'text-red-400'
                              }`}
                            >
                              ({formatSignedPct(liveChange)} 5m)
                            </span>
                          )}
                        </div>

                        <p className="font-mono text-xs text-slate-300 tabular-nums">
                          <strong className="text-slate-100">{sellAlert.walletLabel}</strong> (
                          {shortenAddress(sellAlert.walletAddress, 4)}) sold{' '}
                          <strong className="text-red-300">{dumpPctDisplay}</strong> of holdings
                          {typeof sellAlert.estimatedUsd === 'number' && sellAlert.estimatedUsd >= 1
                            ? ` · ~$${Math.round(sellAlert.estimatedUsd).toLocaleString('en-US')}`
                            : ''}
                        </p>

                        {typeof sellAlert.preTradeTokenAmount === 'number' &&
                          typeof sellAlert.postTradeTokenAmount === 'number' && (
                            <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                              Position:{' '}
                              {sellAlert.preTradeTokenAmount.toLocaleString('en-US', {
                                maximumFractionDigits: 2,
                              })}{' '}
                              -&gt;{' '}
                              {sellAlert.postTradeTokenAmount.toLocaleString('en-US', {
                                maximumFractionDigits: 2,
                              })}{' '}
                              {sellAlert.symbol}
                            </p>
                          )}
                      </div>

                      <button
                        type="button"
                        aria-label="Dismiss Sell Alert"
                        onClick={() =>
                          setWhaleSellAlerts((prev) =>
                            prev.filter((item) => item.id !== sellAlert.id)
                          )
                        }
                        className="rounded p-1 text-slate-400 hover:bg-red-500/20 hover:text-slate-100 shrink-0"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const pairAddr =
                            sellAlert.pairAddress || liveTok?.pairAddress || sellAlert.mint;
                          setChartModalToken({
                            chainId: sellAlert.chainId ?? liveTok?.chainId,
                            mint: sellAlert.mint,
                            pairAddress: pairAddr,
                            symbol: sellAlert.symbol,
                            name: liveTok?.name || sellAlert.name,
                            priceUsd: livePrice,
                            url: liveTok?.url || sellAlert.tradeChartUrl,
                            target50Price: livePrice > 0 ? livePrice * 1.5 : undefined,
                            target2xPrice: livePrice > 0 ? livePrice * 2 : undefined,
                          });
                        }}
                        className="inline-flex items-center gap-1.5 rounded-md bg-red-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-red-400 transition-colors whitespace-nowrap"
                      >
                        Open Trade Chart
                      </button>
                      <a
                        href={sellAlert.tradeChartUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-200 hover:bg-red-500/20 transition-colors whitespace-nowrap"
                      >
                        <span>Trade Chart DEX</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      {sellAlert.signature && (
                        <a
                          href={buildChainExplorerTxUrl(
                            sellAlert.signature,
                            sellAlert.chainId,
                            sellAlert.tradeChartUrl
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap"
                        >
                          <span>{getChainExplorerLabel(sellAlert.chainId, sellAlert.mint)} TX</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {/* Live Floating Volume Spike / Whale Repeat-Buy / Followed Whale Sell & Buy Notification Toast */}
          {toastAlert &&
            (() => {
              const isFollowedWhale = toastAlert.alertKind === 'followed_whale_activity';
              const isWhaleSell =
                isFollowedWhale &&
                (toastAlert.tradeSide === 'sell' ||
                  (toastAlert.note ?? '').toLowerCase().includes('sell') ||
                  (toastAlert.note ?? '').toLowerCase().includes('jual'));
              const isWhaleBuy =
                isFollowedWhale &&
                !isWhaleSell &&
                (toastAlert.tradeSide === 'buy' ||
                  (toastAlert.note ?? '').toLowerCase().includes('buy') ||
                  (toastAlert.note ?? '').toLowerCase().includes('beli'));

              return (
                <div
                  role="status"
                  className={`pointer-events-auto rounded-xl border bg-[#0F1623] p-4 shadow-2xl ${
                    isWhaleSell
                      ? 'border-red-500/60'
                      : toastAlert.alertKind === 'whale_repeat_buy' || isWhaleBuy
                      ? 'border-emerald-500/50'
                      : isFollowedWhale
                      ? 'border-sky-500/50'
                      : 'border-amber-500/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      {toastAlert.alertKind === 'whale_repeat_buy' ? (
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                          <ShieldCheck className="h-4 w-4 shrink-0" />
                          <span>[Whale Activity] Repeat Buy · Passed Anti-Rug</span>
                        </div>
                      ) : toastAlert.alertKind === 'early_whale_entry' ? (
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
                          <Bell className="h-4 w-4 shrink-0" />
                          <span>[Early Whale Entry] Liquidity &lt;$50K USD</span>
                        </div>
                      ) : isWhaleSell ? (
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-red-400">
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          <span>[WHALE SELL ALERT · PROTECT POSITION]</span>
                        </div>
                      ) : isWhaleBuy ? (
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                          <ShieldCheck className="h-4 w-4 shrink-0" />
                          <span>[FOLLOWED WHALE BUYING]</span>
                        </div>
                      ) : isFollowedWhale ? (
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-400">
                          <ShieldCheck className="h-4 w-4 shrink-0" />
                          <span>[Whale Activity] Followed Wallet Detected</span>
                        </div>
                      ) : toastAlert.alertKind === 'watchlist_activity' ||
                        toastAlert.alertKind === 'portfolio_activity' ? (
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                          <Bell className="h-4 w-4 shrink-0" />
                          <span>
                            {toastAlert.alertKind === 'portfolio_activity'
                              ? '[Portfolio Coin] Activity Update'
                              : '[Watchlist Coin] Activity Update'}
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                          <Flame className="h-4 w-4 shrink-0" />
                          <span>[Optimal Entry] {toastAlert.spikeMultiplier.toFixed(1)}x Volume Spike</span>
                        </div>
                      )}
                      <p className="text-sm font-semibold text-slate-100">
                        {toastAlert.symbol}
                        {toastAlert.priceUsd > 0 ? ` · ${formatPrice(toastAlert.priceUsd)}` : ''}{' '}
                        {toastAlert.priceUsd > 0 && (
                          <span
                            className={`font-mono text-xs ${
                              toastAlert.priceChange5m >= 0 ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            ({formatSignedPct(toastAlert.priceChange5m)} 5m)
                          </span>
                        )}
                      </p>
                      <p className="font-mono text-xs text-slate-300 tabular-nums">
                        {toastAlert.note
                          ? toastAlert.note
                          : `5m Vol: ${formatCompactUsd(toastAlert.volume5m)} · Buy Ratio ${toastAlert.buyRatio.toFixed(0)}%`}
                      </p>
                      {isWhaleSell && (
                        <p className="text-[11px] leading-snug text-red-300">
                          A whale is unloading this asset — avoid FOMO entries or review your exit to stay safe.
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label="Dismiss notification"
                      onClick={() => setToastAlert(null)}
                      className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          (toastAlert.alertKind === 'whale_repeat_buy' || isFollowedWhale) &&
                          toastAlert.pairAddress &&
                          toastAlert.priceUsd > 0
                        ) {
                          setChartModalToken({
                            chainId: toastAlert.chainId,
                            mint: toastAlert.mint,
                            pairAddress: toastAlert.pairAddress,
                            symbol: toastAlert.symbol,
                            name: toastAlert.name,
                            priceUsd: toastAlert.priceUsd,
                            target50Price: toastAlert.priceUsd * 1.5,
                            target2xPrice: toastAlert.priceUsd * 2,
                          });
                        } else {
                          handleInspectMint(toastAlert.mint);
                        }
                        setToastAlert(null);
                      }}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                        isWhaleSell
                          ? 'bg-red-500/20 text-red-200 hover:bg-red-500/30'
                          : 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                      }`}
                    >
                      {isWhaleSell ? 'Check Chart & Risk' : 'Open Chart & Follow'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveView('alerts');
                        setToastAlert(null);
                      }}
                      className="rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors"
                    >
                      View History
                    </button>
                  </div>
                </div>
              );
            })()}

          {/* Custom Price Alert Trigger Toast */}
          {priceToastAlert && (
            <div
              role="status"
              className={`pointer-events-auto rounded-xl border bg-[#0F1623] p-4 shadow-2xl ${
                priceToastAlert.direction === 'above'
                  ? 'border-purple-500/50'
                  : priceToastAlert.direction === 'retest'
                  ? 'border-sky-500/50'
                  : 'border-rose-500/50'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div
                    className={`flex items-center gap-1.5 text-xs font-semibold ${
                      priceToastAlert.direction === 'above'
                        ? 'text-purple-300'
                        : priceToastAlert.direction === 'retest'
                        ? 'text-sky-300'
                        : 'text-rose-300'
                    }`}
                  >
                    <Bell className="h-4 w-4 shrink-0" />
                    <span>
                      {priceToastAlert.direction === 'above'
                        ? 'Upper Price Target Reached'
                        : priceToastAlert.direction === 'retest'
                        ? 'Technical Support Re-test Triggered'
                        : 'Lower Price Floor Triggered'}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-slate-100">
                    {priceToastAlert.symbol} ·{' '}
                    <span className="font-mono tabular-nums">
                      {formatPrice(priceToastAlert.currentPrice)}
                    </span>
                  </p>
                  <p className="font-mono text-xs text-slate-400 tabular-nums">
                    {priceToastAlert.direction === 'retest'
                      ? `Support Re-test ~ ${formatPrice(priceToastAlert.targetPrice)}`
                      : `Target ${priceToastAlert.direction === 'above' ? '>=' : '<='} ${formatPrice(
                          priceToastAlert.targetPrice
                        )}`}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss price alert"
                  onClick={() => setPriceToastAlert(null)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setChartModalToken({
                      mint: priceToastAlert.mint,
                      pairAddress: priceToastAlert.pairAddress,
                      symbol: priceToastAlert.symbol,
                      priceUsd: priceToastAlert.currentPrice,
                      target50Price: priceToastAlert.currentPrice * 1.5,
                      target2xPrice: priceToastAlert.currentPrice * 2,
                    });
                    setPriceToastAlert(null);
                  }}
                  className="rounded-md bg-purple-500/20 px-3 py-1.5 text-xs font-medium text-purple-200 hover:bg-purple-500/30 transition-colors"
                >
                  Open Chart &amp; Targets
                </button>
              </div>
            </div>
          )}

          {/* Whale Follow Confirmation Toast */}
          {whaleFollowToast && (
            <div
              role="status"
              className="pointer-events-auto rounded-xl border border-cyan-500/50 bg-[#0F1623] p-4 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
                    <Bell className="h-4 w-4 shrink-0" />
                    <span>Whale Follow Active (Web &amp; Telegram)</span>
                  </div>
                  <p className="text-sm font-semibold text-slate-100">
                    {whaleFollowToast.label} ·{' '}
                    <span className="font-mono text-xs text-slate-400">
                      {whaleFollowToast.walletAddress.slice(0, 6)}...
                      {whaleFollowToast.walletAddress.slice(-4)}
                    </span>
                  </p>
                  <p className="font-mono text-xs text-slate-300">
                    {whaleFollowToast.lastActivitySummary ||
                      'Monitoring latest token buy/sell transactions in real time.'}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss follow whale notification"
                  onClick={() => setWhaleFollowToast(null)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveView('whales');
                    setWhaleFollowToast(null);
                  }}
                  className="rounded-md bg-cyan-500/20 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/30 transition-colors"
                >
                  View Whale Buy/Sell Log
                </button>
                <button
                  type="button"
                  onClick={() => setWhaleFollowToast(null)}
                  className="rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Real-Time Early Whale Entry (<$50K Liquidity) Push Notification Toast */}
          {earlyWhaleToast && (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-auto rounded-xl border border-cyan-500/50 bg-[#0F1623] p-4 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
                    <Bell className="h-4 w-4 shrink-0" />
                    <span>
                      Early Whale Entry · Liquidity &lt;$50K
                      {earlyWhaleToast.isTest ? ' (Test Push)' : ''}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-slate-100 truncate">
                    {earlyWhaleToast.coin.symbol} ·{' '}
                    <span className="font-mono tabular-nums">
                      {formatPrice(earlyWhaleToast.coin.priceUsd)}
                    </span>{' '}
                    <span
                      className={`font-mono text-xs tabular-nums ${
                        earlyWhaleToast.coin.priceChange1h >= 0
                          ? 'text-emerald-400'
                          : 'text-red-400'
                      }`}
                    >
                      ({formatSignedPct(earlyWhaleToast.coin.priceChange1h)} 1h)
                    </span>
                  </p>
                  <p className="font-mono text-xs text-slate-300 tabular-nums">
                    Liq:{' '}
                    <strong className="text-cyan-300">
                      {formatCompactUsd(earlyWhaleToast.coin.liquidityUsd)}
                    </strong>{' '}
                    · Risk {earlyWhaleToast.coin.riskLevel} ({earlyWhaleToast.coin.rugSafetyScore}/100)
                  </p>
                  <p className="font-mono text-[11px] text-slate-400 truncate">
                    {earlyWhaleToast.coin.accumulatedByWhale.walletLabel} (
                    {shortenAddress(earlyWhaleToast.coin.accumulatedByWhale.walletAddress, 4)}) ·{' '}
                    {earlyWhaleToast.coin.accumulatedByWhale.actionLabel}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss early whale entry notification"
                  onClick={() => setEarlyWhaleToast(null)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setChartModalToken({
                      chainId: earlyWhaleToast.coin.chainId,
                      mint: earlyWhaleToast.coin.mint,
                      pairAddress: earlyWhaleToast.coin.pairAddress,
                      symbol: earlyWhaleToast.coin.symbol,
                      name: earlyWhaleToast.coin.name,
                      priceUsd: earlyWhaleToast.coin.priceUsd,
                      url: earlyWhaleToast.coin.url,
                      target50Price: earlyWhaleToast.coin.priceUsd * 1.5,
                      target2xPrice: earlyWhaleToast.coin.priceUsd * 2,
                    });
                    setEarlyWhaleToast(null);
                  }}
                  className="rounded-md bg-cyan-500/20 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/30 transition-colors"
                >
                  Open Chart &amp; AI Entry
                </button>
                <a
                  href={buildChainDexTradeUrl({
                    action: 'buy',
                    mint: earlyWhaleToast.coin.mint,
                    pairAddress: earlyWhaleToast.coin.pairAddress,
                    chainId: earlyWhaleToast.coin.chainId,
                    dexUrl: earlyWhaleToast.coin.url,
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-mobile-direct-app="1"
                  className="rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors max-w-full min-w-0 text-center"
                >
                  {!earlyWhaleToast.coin.chainId || earlyWhaleToast.coin.chainId === 'solana'
                    ? 'Buy 0.01 SOL'
                    : `Trade ${getPumpFunChainMeta(earlyWhaleToast.coin.chainId, earlyWhaleToast.coin.mint).shortLabel}`}
                </a>
                <a
                  href={buildPumpFunTradeUrl(earlyWhaleToast.coin.mint, earlyWhaleToast.coin.chainId)}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-mobile-direct-app="1"
                  className="rounded-md border border-emerald-500/45 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors max-w-full min-w-0 text-center"
                >
                  Trade Pump.fun
                </a>
                <button
                  type="button"
                  onClick={() => setEarlyWhaleToast(null)}
                  className="rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
            </>
          )}
        </div>
      )}

      {/* Main Content Viewport (Full Access Without Mandatory Login Wall) */}
      <main className="relative z-10 flex-1 min-w-0">
        <QuenvoraHeroSection
          heroUpright={heroCopy.upright}
          heroItalic={heroCopy.italic}
          heroSubtitle={heroCopy.subtitle}
          isSwingWorkspace={isSwingWorkspace}
          isSentimentActive={activeView === 'sentiment'}
          tokensCount={tokens.length}
          watchlistCount={watchlistMints.length}
          followedWhalesCount={followedWhales.length}
          copyStrategiesCount={copyStrategies.length}
          alertsCount={alerts.length}
          customPriceAlertsCount={customPriceAlertsCount}
          walletSession={walletSession}
          holidayResolution={holidayResolution}
          onOpenHolidayCalendar={() => setHolidayCalendarOpen(true)}
          onOpenBackgroundThemes={() => setBackgroundThemesOpen(true)}
          onSelectDailyTrade={handleSelectDailyTradeFromHero}
          onSelectSwingTrade={handleSelectSwingTradeFromHero}
          onToggleSentiment={handleToggleSentimentFromHero}
        />

        <div className="mx-auto w-full max-w-[1440px] px-3 sm:px-6 py-4 sm:py-6 space-y-5 sm:space-y-6">
          {marketError && (
            <div
              role="alert"
              className="flex items-center justify-between gap-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-200"
            >
              <span>{marketError}</span>
              <button
                type="button"
                onClick={() => setMarketError(null)}
                className="text-red-300 hover:text-white"
              >
                Dismiss
              </button>
            </div>
          )}

          {(activeView === 'market' || activeView === 'sentiment') && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                className={`grid w-full grid-cols-2 sm:inline-flex sm:w-auto items-center gap-1 rounded-lg border p-1 ${
                  holidayTheme === 'moonlit_night'
                    ? 'border-indigo-200/25 bg-[#18204A]/80 backdrop-blur-sm'
                    : 'border-white/[0.10] bg-[#10192B]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveView('market')}
                  className={`inline-flex min-h-[38px] sm:min-h-0 items-center justify-center rounded-md px-2.5 sm:px-3 py-1.5 text-xs font-medium text-center leading-snug transition-colors ${
                    activeView === 'market'
                      ? holidayTheme === 'natal'
                        ? 'qv-snow-cap-sm bg-gradient-to-r from-red-600/90 to-emerald-700/90 text-white'
                        : holidayTheme === 'moonlit_night'
                        ? 'qv-moon-cap-sm bg-gradient-to-r from-[#434B8C]/95 to-[#6D56B8]/95 text-amber-100 border border-amber-200/35'
                        : 'bg-[#1A2640] text-[#F2F6FC]'
                      : 'text-slate-400 hover:text-[#F2F6FC]'
                  }`}
                >
                  <span className="sm:hidden">Market Scanner</span>
                  <span className="hidden sm:inline">Real-Time Market Scanner</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('sentiment')}
                  className={`inline-flex min-h-[38px] sm:min-h-0 items-center justify-center rounded-md px-2.5 sm:px-3 py-1.5 text-xs font-medium text-center leading-snug transition-colors ${
                    activeView === 'sentiment'
                      ? holidayTheme === 'natal'
                        ? 'qv-snow-cap-sm bg-gradient-to-r from-emerald-700/90 to-red-600/90 text-white'
                        : holidayTheme === 'moonlit_night'
                        ? 'qv-moon-cap-sm bg-gradient-to-r from-[#5B49A8]/95 to-[#3B4685]/95 text-amber-100 border border-amber-200/35'
                        : 'bg-[#1A2640] text-[#F2F6FC]'
                      : 'text-slate-400 hover:text-[#F2F6FC]'
                  }`}
                >
                  <span className="sm:hidden">Market Sentiment</span>
                  <span className="hidden sm:inline">Market Sentiment Analysis</span>
                </button>
              </div>
            </div>
          )}

          <div key={activeView} className="space-y-6">
              {activeView === 'market' && (
            <>
              <Suspense fallback={<ViewLoadingFallback heightClass="h-[520px]" />}>
                <MarketScannerView
                  tokens={tokens}
                  loading={marketLoading}
                  lastUpdated={lastUpdated}
                  selectedMint={selectedMint}
                  selectedChain={selectedPumpChain}
                  onSelectChain={handleSelectPumpChain}
                  watchlistMints={watchlistMints}
                  spikeMultiplierThreshold={alertConfig.multiplierThreshold}
                  coinActivities={coinActivities}
                  activitiesLoading={activitiesLoading}
                  antiRugRiskByMint={antiRugRiskByMint}
                  dismissedCoins={dismissedEntryCoins}
                  onDismissCoin={handleDismissEntryCoin}
                  onRestoreCoin={handleRestoreEntryCoin}
                  onClearDismissedCoins={handleClearDismissedEntryCoins}
                  onRefreshActivities={handleRefreshCoinActivities}
                  onSelectToken={handleSelectMarketToken}
                  onToggleWatchlist={handleToggleWatchlist}
                  onAddCustomMint={handleAddCustomMint}
                  onAnalyzeSentiment={handleRunSentiment}
                  onOpenChart={handleOpenMarketChart}
                  onRefresh={handleRefreshMarket}
                  refreshRateSec={refreshRateSec}
                  onChangeRefreshRateSec={handleChangeRefreshRateSec}
                  isAutoRefreshPaused={isAutoRefreshPaused}
                  onToggleAutoRefreshPause={handleToggleAutoRefreshPause}
                />
              </Suspense>
              <DeferredMarketSection delayMs={320} minHeightClass="min-h-[260px]">
                <EarlyWhaleEntryDashboard
                  selectedChain={selectedPumpChain}
                  followedWhales={followedWhales}
                  onFollowWhale={handleFollowWhale}
                  onOpenWhaleRadar={handleOpenWhaleRadar}
                  pushNotifyEnabled={earlyPushEnabled}
                  onTogglePushNotify={handleToggleEarlyPush}
                  browserPermission={browserPermission}
                  onRequestBrowserPermission={handleRequestBrowserPermission}
                  recentPushCount={earlyPushCount}
                  onEarlyWhaleDetected={handleEarlyWhaleDetected}
                  dismissedCoins={dismissedEntryCoins}
                  onDismissCoin={handleDismissEntryCoin}
                  onRestoreCoin={handleRestoreEntryCoin}
                  onClearDismissedCoins={handleClearDismissedEntryCoins}
                  refreshRateSec={refreshRateSec}
                  isAutoRefreshPaused={isAutoRefreshPaused}
                  onAddWatchlist={handleAddWatchlistAndCustomMint}
                  onOpenChart={handleOpenMarketChart}
                />
              </DeferredMarketSection>
              <DeferredMarketSection delayMs={540} minHeightClass="min-h-[180px]">
                <WhaleActivityLogCard
                  followedWhales={followedWhales}
                  onOpenWhaleRadar={handleOpenWhaleRadar}
                  onInspectMint={handleInspectMint}
                />
              </DeferredMarketSection>
              <DeferredMarketSection delayMs={760} minHeightClass="min-h-[320px]">
                <TopWhales24hChartPanel
                  selectedChain={selectedPumpChain}
                  onSelectChain={handleSelectPumpChain}
                  followedWhales={followedWhales}
                  copyStrategies={copyStrategies}
                  walletSolBalance={walletSession?.solBalance ?? 0}
                  onFollowWhale={handleFollowWhale}
                  onSaveCopyStrategy={handleSaveCopyStrategy}
                  onOpenWhaleRadar={handleOpenWhaleRadar}
                  onOpenCopyTrade={handleOpenCopyTrade}
                  refreshRateSec={refreshRateSec}
                  isAutoRefreshPaused={isAutoRefreshPaused}
                />
              </DeferredMarketSection>
            </>
          )}

          {activeView === 'swing' && (
            <Suspense fallback={<ViewLoadingFallback heightClass="h-[520px]" />}>
              <SwingTradeView
                refreshRateSec={refreshRateSec}
                isAutoRefreshPaused={isAutoRefreshPaused}
                telegramStatus={telegramStatus}
                onSaveSwingTelegramSettings={handleSaveTelegramSettings}
                onDetectTelegramChats={handleDetectTelegramChats}
                onRefreshTelegramStatus={() => fetchTelegramStatus(true)}
                requestedSubTab={swingJumpTarget?.tab}
                requestedSymbol={swingJumpTarget?.symbol}
                onOpenTokenChartModal={(candidate) => {
                  if (!candidate.mintAddress || !candidate.pairAddress) return;
                  setChartModalToken({
                    chainId: candidate.chainId,
                    mint: candidate.mintAddress,
                    pairAddress: candidate.pairAddress,
                    symbol: candidate.symbol,
                    name: candidate.name,
                    priceUsd: candidate.priceUsd,
                    url: candidate.dexUrl,
                    target50Price: candidate.target1Price,
                    target2xPrice: candidate.target2Price,
                    fibonacciLevels: {
                      swingHigh: candidate.fib.swingHigh,
                      swingLow: candidate.fib.swingLow,
                      fib382: candidate.fib.fib382,
                      fib500: candidate.fib.fib500,
                      fib618: candidate.fib.fib618,
                      fib786: candidate.fib.fib786,
                    },
                  });
                }}
              />
            </Suspense>
          )}

          {activeView === 'copytrade' && (
            <Suspense fallback={<ViewLoadingFallback heightClass="h-[460px]" />}>
              <CopyTradingView
                walletSolBalance={walletSession?.solBalance ?? 0}
                strategies={copyStrategies}
                followedWhales={followedWhales}
                onFollowWhale={handleFollowWhale}
                onPatchFollowedWhale={handlePatchFollowedWhale}
                onDeleteFollowedWhale={handleDeleteFollowedWhale}
                onSaveStrategy={handleSaveCopyStrategy}
                onPatchStrategy={handlePatchCopyStrategy}
                onDeleteStrategy={handleDeleteCopyStrategy}
                onOpenChart={(tok) => setChartModalToken(tok)}
                onAddWatchlist={(mint) => {
                  setWatchlistMints((prev) => Array.from(new Set([...prev, mint])));
                  setCustomMints((prev) => Array.from(new Set([...prev, mint])));
                }}
              />
            </Suspense>
          )}

          {activeView === 'antirug' && (
            <Suspense fallback={<ViewLoadingFallback heightClass="h-[460px]" />}>
              <AntiRugShieldView
                candidates={antiRugCandidates}
                loading={antiRugLoading}
                error={antiRugError}
                updatedAt={antiRugUpdatedAt}
                walletSolBalance={walletSession?.solBalance ?? 1}
                solPriceUsd={
                  walletSession?.solPriceUsd ||
                  tokens.find((t) => t.symbol === 'SOL')?.priceUsd ||
                  0
                }
                watchlistMints={watchlistMints}
                dismissedCoins={dismissedEntryCoins}
                onDismissCoin={handleDismissEntryCoin}
                onRestoreCoin={handleRestoreEntryCoin}
                onClearDismissedCoins={handleClearDismissedEntryCoins}
                onRefresh={() => fetchAntiRugScan(true, true)}
                onAddWatchlist={handleAddWatchlistAndCustomMint}
                onOpenChart={(candidate) =>
                  setChartModalToken({
                    mint: candidate.mint,
                    pairAddress: candidate.pairAddress,
                    symbol: candidate.symbol,
                    name: candidate.name,
                    priceUsd: candidate.priceUsd,
                    url: candidate.url,
                    target50Price: candidate.target50PriceUsd ?? candidate.priceUsd * 1.5,
                    target2xPrice: candidate.priceUsd * 2,
                  })
                }
                onInspectedCandidate={(candidate) => {
                  setAntiRugCandidates((prev) => {
                    const filtered = prev.filter((item) => item.mint !== candidate.mint);
                    return [candidate, ...filtered];
                  });
                }}
              />
            </Suspense>
          )}

          {activeView === 'whales' && (
            <Suspense fallback={<ViewLoadingFallback heightClass="h-[480px]" />}>
              <WhaleRadarView
                selectedChain={selectedPumpChain}
                onSelectChain={handleSelectPumpChain}
                followedWhales={followedWhales}
                ownerWalletAddress={walletSession?.address ?? null}
                ownerProvider={walletSession?.provider ?? null}
                ownerWalletChain={walletSession?.walletChain ?? null}
                copyStrategies={copyStrategies}
                onSaveCopyStrategy={handleSaveCopyStrategy}
                onPatchCopyStrategy={handlePatchCopyStrategy}
                onFollowWhale={handleFollowWhale}
                onPatchFollowedWhale={handlePatchFollowedWhale}
                onDeleteFollowedWhale={handleDeleteFollowedWhale}
                onSaveFollowedWhales={handleSaveFollowedWhalesList}
                onImportFollowedWhales={handleImportFollowedWhales}
                onInspectMint={handleInspectMint}
                onNewWhaleActivities={handleFollowedWhaleActivitiesDetected}
                dismissedCoins={dismissedEntryCoins}
                onDismissCoin={handleDismissEntryCoin}
                onRestoreCoin={handleRestoreEntryCoin}
                onClearDismissedCoins={handleClearDismissedEntryCoins}
                refreshRateSec={refreshRateSec}
                isAutoRefreshPaused={isAutoRefreshPaused}
                onAddWatchlist={handleAddWatchlistAndCustomMint}
                onOpenFullChart={(candidate) =>
                  setChartModalToken({
                    chainId: candidate.chainId,
                    mint: candidate.mint,
                    pairAddress: candidate.pairAddress,
                    symbol: candidate.symbol,
                    name: candidate.name,
                    priceUsd: candidate.priceUsd,
                    url: candidate.url,
                    target50Price: candidate.priceUsd * 1.5,
                    target2xPrice: candidate.target2xPriceUsd ?? candidate.priceUsd * 2,
                  })
                }
              />
            </Suspense>
          )}

          {activeView === 'heatmap' && (
            <Suspense fallback={<ViewLoadingFallback heightClass="h-[520px]" />}>
              <WhaleActivityHeatmapView
                selectedChain={selectedPumpChain}
                onSelectChain={handleSelectPumpChain}
                followedWhales={followedWhales}
                ownerWalletAddress={walletSession?.address ?? null}
                onFollowWhale={handleFollowWhale}
                onInspectMint={handleInspectMint}
                onOpenChart={handleOpenMarketChart}
                refreshRateSec={refreshRateSec}
                isAutoRefreshPaused={isAutoRefreshPaused}
              />
            </Suspense>
          )}

          {activeView === 'snipe' && (
            <Suspense fallback={<ViewLoadingFallback heightClass="h-[480px]" />}>
              <MomentumSniperView
                selectedChain={selectedPumpChain}
                onSelectChain={handleSelectPumpChain}
                walletSolBalance={walletSession?.solBalance ?? 1}
                solPriceUsd={
                  walletSession?.solPriceUsd ||
                  tokens.find((t) => t.symbol === 'SOL')?.priceUsd ||
                  0
                }
                watchlistMints={watchlistMints}
                dismissedCoins={dismissedEntryCoins}
                onDismissCoin={handleDismissEntryCoin}
                onRestoreCoin={handleRestoreEntryCoin}
                onClearDismissedCoins={handleClearDismissedEntryCoins}
                refreshRateSec={refreshRateSec}
                isAutoRefreshPaused={isAutoRefreshPaused}
                onSyncToWatchlist={handleAddWatchlistAndCustomMint}
                onOpenChart={(candidate) =>
                  setChartModalToken({
                    chainId: candidate.chainId,
                    mint: candidate.mint,
                    pairAddress: candidate.pairAddress,
                    symbol: candidate.symbol,
                    name: candidate.name,
                    priceUsd: candidate.priceUsd,
                    url: candidate.url,
                    target50Price: candidate.target50PriceUsd,
                    target2xPrice: candidate.priceUsd * 2,
                  })
                }
              />
            </Suspense>
          )}

          {activeView === 'portfolio' &&
            (walletSession ? (
              <Suspense fallback={<ViewLoadingFallback heightClass="h-[480px]" />}>
                <WalletPortfolioView
                  session={walletSession}
                  refreshing={walletRefreshing}
                  refreshStatus={walletRefreshStatus}
                  refreshError={walletRefreshError}
                  savedWallets={savedWallets}
                  onRefreshSavedWallets={() => void refreshSavedWallets()}
                  weeklyPnl={weeklyPnl}
                  walletTransactions={walletTransactions}
                  coinActivities={coinActivities}
                  txLoading={txLoading}
                  txError={txError}
                  onRefreshWallet={handleRefreshWallet}
                  onDismissRefreshError={() => setWalletRefreshError(null)}
                  onRefreshTransactions={() =>
                    fetchWalletTransactions(walletSession.address, walletSession.walletChain)
                  }
                  onDisconnect={() => void handleDisconnect()}
                  onUpgradeAuth={handleUpgradeAuth}
                  onUpgradeEvmAuth={handleUpgradeEvmAuth}
                  onUpgradeOnChainAuth={handleUpgradeOnChainAuth}
                  onInspectMint={handleInspectMint}
                />
              </Suspense>
            ) : (
              <Suspense
                fallback={
                  <div className="mx-auto w-full max-w-[1160px] px-4 sm:px-6 py-10">
                    <div className="h-64 animate-pulse rounded-xl border border-slate-800 bg-[#0F1623]" />
                  </div>
                }
              >
                <WalletAuthView
                  onAuthenticated={handleWalletAuthenticated}
                  preLoginWhales={followedWhales}
                  initialError={authError}
                  nonPhantomReady={nonPhantomBootReady}
                />
              </Suspense>
            ))}

          {activeView === 'sentiment' && (
            <Suspense fallback={<ViewLoadingFallback heightClass="h-[480px]" />}>
              <SentimentPanelView
                tokens={tokens}
                selectedToken={selectedToken}
                analysis={sentimentResult}
                analyzing={analyzingSentiment}
                error={sentimentError}
                onSelectToken={(token) => {
                  setSelectedMint(token.mint);
                  setSelectedChainId(token.chainId || null);
                  setCustomSelectedToken(token);
                  setSentimentError(null);
                  setSentimentResult((prev) => {
                    if (!prev) return prev;
                    const sameMint = prev.mint.toLowerCase() === token.mint.toLowerCase();
                    const sameChain =
                      !prev.chainId ||
                      !token.chainId ||
                      prev.chainId.toLowerCase() === token.chainId.toLowerCase();
                    return sameMint && sameChain ? prev : null;
                  });
                }}
                onRunAnalysis={handleRunSentiment}
              />
            </Suspense>
          )}

          {activeView === 'alerts' && (
            <Suspense fallback={<ViewLoadingFallback heightClass="h-[460px]" />}>
              <VolumeAlertsView
                config={alertConfig}
                alerts={alerts}
                walletAddress={walletSession?.address}
                walletTransactions={walletTransactions}
                txLoading={txLoading}
                txError={txError}
                browserPermission={browserPermission}
                customPriceAlerts={customPriceAlerts}
                telegramStatus={telegramStatus}
                telegramLoading={telegramLoading}
                onUpdateConfig={setAlertConfig}
                onRequestBrowserPermission={handleRequestBrowserPermission}
                onMarkAllRead={() =>
                  setAlerts((prev) => prev.map((a) => ({ ...a, read: true })))
                }
                onClearAlerts={() => setAlerts([])}
                onTriggerTestAlert={handleTriggerTestAlert}
                onInspectMint={handleInspectMint}
                onRefreshTransactions={() => {
                  if (walletSession?.address) {
                    void fetchWalletTransactions(walletSession.address);
                  }
                }}
                onSaveTelegramSettings={handleSaveTelegramSettings}
                onDetectTelegramChats={handleDetectTelegramChats}
                onTestTelegramPush={handleTestTelegramPush}
                onRefreshTelegramStatus={() => fetchTelegramStatus(true)}
                onRemovePriceAlert={handleRemovePriceAlert}
                onInspectSwing={(symbol) => {
                  setSwingJumpTarget({ tab: 'screener', symbol, nonce: Date.now() });
                  setActiveView('swing');
                }}
                dismissedEntryCoins={dismissedEntryCoins}
                onRestoreDismissedCoin={handleRestoreEntryCoin}
                onClearDismissedCoins={handleClearDismissedEntryCoins}
              />
            </Suspense>
          )}
          </div>
        </div>
      </main>

      {/* Dedicated Website Official Social Media Footer */}
      <footer
        className={`relative z-10 border-t backdrop-blur-md transition-colors duration-300 ${
          holidayTheme === 'moonlit_night'
            ? 'border-indigo-200/20 bg-[#121730]/82'
            : 'border-white/[0.08] bg-[#080E1A]/90'
        }`}
      >
        <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-3 px-3.5 sm:px-6 py-3.5 sm:py-4 lg:flex-row lg:items-center lg:justify-between lg:gap-6 min-w-0">
          <div className="space-y-1.5 min-w-0 lg:flex-1 lg:max-w-md">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 sm:gap-x-3">
              <div translate="no" className="notranslate inline-flex flex-col items-start shrink-0">
                <span className="inline-flex items-center gap-1.5 sm:gap-2">
                  <svg aria-hidden="true" viewBox="0 0 38 36" className="h-[18px] sm:h-5 w-auto shrink-0" fill="none">
                    <path
                      d="M24.6 19.5 A10.2 10.2 0 1 0 17.5 25.9"
                      stroke={
                        holidayTheme === 'moonlit_night'
                          ? '#A5B4FC'
                          : holidayTheme === 'natal'
                          ? '#34D399'
                          : holidayTheme === 'tahun_baru'
                          ? '#38BDF8'
                          : holidayTheme === 'imlek'
                          ? '#FACC15'
                          : '#2DE2B1'
                      }
                      strokeWidth="4"
                      strokeLinecap="round"
                    />
                    <path
                      d="M17.6 25.8 L19.8 30.2 L23.2 24.4 L25.8 27.8 L31.8 17.8"
                      stroke={
                        holidayTheme === 'moonlit_night'
                          ? '#C4B5FD'
                          : holidayTheme === 'natal'
                          ? '#EF4444'
                          : holidayTheme === 'tahun_baru'
                          ? '#F59E0B'
                          : holidayTheme === 'imlek'
                          ? '#DC2626'
                          : '#7C5CFF'
                      }
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle
                      cx="32"
                      cy="17.3"
                      r="2.7"
                      fill={
                        holidayTheme === 'moonlit_night' || holidayTheme === 'natal' || holidayTheme === 'tahun_baru' || holidayTheme === 'imlek' || holidayTheme === 'idul_fitri'
                          ? '#FDE047'
                          : '#2DE2B1'
                      }
                    />
                  </svg>
                  <span
                    className={`block h-[14px] sm:h-[16px] aspect-[1006/148] overflow-hidden shrink-0 ${
                      holidayTheme === 'moonlit_night'
                        ? 'drop-shadow-[0_1px_8px_rgba(199,210,254,0.28)]'
                        : ''
                    }`}
                  >
                    <img
                      src="/assets/aistudio/quenvora-name-tagline-for-dark_d65c2d95.png"
                      alt="Quenvora"
                      className="block w-full h-auto max-w-none -mt-[3.5%] select-none"
                    />
                  </span>
                </span>
                <span
                  className={`mt-0.5 text-[7.5px] sm:text-[8px] font-medium tracking-[0.015em] leading-none select-none ${
                    holidayTheme === 'moonlit_night' ? 'text-indigo-100/90' : 'text-[#B4CFC7]'
                  }`}
                >
                  Hear the whales before the chart does.
                </span>
              </div>
              <span className="hidden sm:inline text-slate-600" aria-hidden="true">·</span>
              <span className="text-[11px] sm:text-xs text-slate-400 leading-snug">
                Multi-Chain On-Chain Intelligence &amp; Whale Radar
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-400/90">
              Quenvora (quenvora.web.id) is read-only multi-chain altcoin analytics and real-time whale radar software — not a broker, exchange, or custodial service. Official social channels for feature updates, market research, and community news.
            </p>
          </div>

          <div className="flex flex-nowrap sm:flex-wrap items-center gap-2 sm:gap-2.5 max-w-full min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden pb-0.5 lg:pb-0">
            <span className="text-[10.5px] sm:text-[11px] font-medium uppercase tracking-wider text-slate-400 shrink-0 whitespace-nowrap">
              Official Socials
            </span>
            <a
              href={QUENVORA_X_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Visit official Quenvora X account at https://x.com/quenvora"
              className={`group inline-flex min-h-[34px] sm:min-h-0 items-center gap-1.5 rounded-lg border px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-slate-100 hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                holidayTheme === 'moonlit_night'
                  ? 'border-indigo-200/25 bg-[#1B224D]/90 hover:border-amber-200/55 hover:bg-[#242D64]'
                  : 'border-white/15 bg-[#10192B] hover:border-[#2DE2B1]/60 hover:bg-[#15223B]'
              }`}
            >
              <XSocialLogo
                className={`h-3.5 w-3.5 text-white transition-colors shrink-0 ${
                  holidayTheme === 'moonlit_night' ? 'group-hover:text-amber-200' : 'group-hover:text-[#2DE2B1]'
                }`}
              />
              <span translate="no" className="notranslate font-mono">@quenvora</span>
              <ExternalLink
                className={`h-3 w-3 text-slate-400 transition-colors shrink-0 ${
                  holidayTheme === 'moonlit_night' ? 'group-hover:text-amber-200' : 'group-hover:text-[#2DE2B1]'
                }`}
              />
            </a>
            <a
              href={QUENVORA_TIKTOK_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Visit official Quenvora TikTok account at https://www.tiktok.com/@quenvora.chainlabs"
              className={`group inline-flex min-h-[34px] sm:min-h-0 items-center gap-1.5 rounded-lg border px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-slate-100 hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                holidayTheme === 'moonlit_night'
                  ? 'border-indigo-200/25 bg-[#1B224D]/90 hover:border-amber-200/55 hover:bg-[#242D64]'
                  : 'border-white/15 bg-[#10192B] hover:border-[#2DE2B1]/60 hover:bg-[#15223B]'
              }`}
            >
              <TikTokSocialLogo
                className={`h-3.5 w-3.5 text-white transition-colors shrink-0 ${
                  holidayTheme === 'moonlit_night' ? 'group-hover:text-amber-200' : 'group-hover:text-[#2DE2B1]'
                }`}
              />
              <span translate="no" className="notranslate font-mono">@quenvora.chainlabs</span>
              <ExternalLink
                className={`h-3 w-3 text-slate-400 transition-colors shrink-0 ${
                  holidayTheme === 'moonlit_night' ? 'group-hover:text-amber-200' : 'group-hover:text-[#2DE2B1]'
                }`}
              />
            </a>
            <a
              href={QUENVORA_INSTAGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Visit official Quenvora Instagram account at https://www.instagram.com/quenvora.chainlabs/"
              className={`group inline-flex min-h-[34px] sm:min-h-0 items-center gap-1.5 rounded-lg border px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold text-slate-100 hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                holidayTheme === 'moonlit_night'
                  ? 'border-indigo-200/25 bg-[#1B224D]/90 hover:border-amber-200/55 hover:bg-[#242D64]'
                  : 'border-white/15 bg-[#10192B] hover:border-[#2DE2B1]/60 hover:bg-[#15223B]'
              }`}
            >
              <InstagramSocialLogo
                className={`h-3.5 w-3.5 text-white transition-colors shrink-0 ${
                  holidayTheme === 'moonlit_night' ? 'group-hover:text-amber-200' : 'group-hover:text-[#2DE2B1]'
                }`}
              />
              <span translate="no" className="notranslate font-mono">@quenvora.chainlabs</span>
              <ExternalLink
                className={`h-3 w-3 text-slate-400 transition-colors shrink-0 ${
                  holidayTheme === 'moonlit_night' ? 'group-hover:text-amber-200' : 'group-hover:text-[#2DE2B1]'
                }`}
              />
            </a>
          </div>
        </div>
        <div
          className={`border-t transition-colors duration-300 ${
            holidayTheme === 'moonlit_night' ? 'border-indigo-200/15' : 'border-white/[0.06]'
          }`}
        >
          <nav
            aria-label="Analytics Guides & Comparisons"
            className="mx-auto flex w-full max-w-[1440px] flex-nowrap sm:flex-wrap items-center gap-x-4 sm:gap-x-5 gap-y-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden px-3.5 sm:px-6 py-2.5 text-[11px] text-slate-400"
          >
            <span className="font-medium uppercase tracking-wider text-slate-500 shrink-0 whitespace-nowrap">
              Resources
            </span>
            <a
              href="/alternatives/nansen"
              className="hover:text-[#2DE2B1] transition-colors whitespace-nowrap shrink-0"
            >
              Nansen Alternative
            </a>
            <a
              href="/alternatives/arkham"
              className="hover:text-[#2DE2B1] transition-colors whitespace-nowrap shrink-0"
            >
              Arkham Alternative
            </a>
            <a
              href="/whale-radar"
              className="hover:text-[#2DE2B1] transition-colors whitespace-nowrap shrink-0"
            >
              Whale Radar
            </a>
            <a
              href="/disclaimer"
              className="hover:text-[#2DE2B1] transition-colors whitespace-nowrap shrink-0"
            >
              Disclaimer
            </a>
          </nav>
        </div>
      </footer>

      {/* Global Specific Coin Candlestick Chart Modal */}
      {chartModalToken && (() => {
        const liveMarketTok = tokens.find(
          (t) =>
            t.mint === chartModalToken.mint ||
            (chartModalToken.pairAddress && t.pairAddress === chartModalToken.pairAddress)
        );
        return (
          <Suspense
            fallback={
              <div
                role="dialog"
                aria-modal="true"
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
              >
                <div className="w-full max-w-md rounded-xl border border-slate-700 bg-[#0F1623] p-6 text-center shadow-2xl space-y-2">
                  <div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-[#2DE2B1] border-t-transparent" />
                  <p className="text-xs font-mono text-slate-300">
                    Loading {chartModalToken.symbol} live chart...
                  </p>
                </div>
              </div>
            }
          >
            <TokenChartModal
              key={`${chartModalToken.mint}::${chartModalToken.pairAddress}::${chartModalToken.symbol}`}
              open={true}
              onClose={handleCloseChartModal}
              chainId={chartModalToken.chainId ?? liveMarketTok?.chainId}
              mint={chartModalToken.mint}
              pairAddress={chartModalToken.pairAddress}
              symbol={liveMarketTok?.symbol ?? chartModalToken.symbol}
              name={liveMarketTok?.name ?? chartModalToken.name}
              currentPrice={liveMarketTok?.priceUsd ?? chartModalToken.priceUsd}
              priceHistory={liveMarketTok?.priceHistory ?? EMPTY_PRICE_HISTORY}
              priceChange1h={liveMarketTok?.priceChange1h ?? 0}
              dexUrl={liveMarketTok?.url ?? chartModalToken.url}
              target50Price={chartModalToken.target50Price}
              target2xPrice={chartModalToken.target2xPrice}
              smartEntrySignal={liveMarketTok?.smartEntrySignal ?? null}
              fibonacciLevels={chartModalToken.fibonacciLevels ?? null}
              defaultShowFibonacci={true}
              activeWalletAddress={walletSession?.address ?? null}
              walletTransactions={walletTransactions}
              walletHoldings={modalWalletHoldings}
              walletSolPriceUsd={modalWalletSolPriceUsd}
              onConnectWallet={handleConnectWalletFromModal}
              followedWhaleAddresses={followedWhaleAddresses}
              onToggleFollowWhale={handleToggleFollowWhaleFromModal}
              savedAlertsMap={customPriceAlerts}
              onPriceAlertChange={setCustomPriceAlerts}
            />
          </Suspense>
        );
      })()}

      <HolidayCalendarModal
        open={holidayCalendarOpen}
        onClose={() => setHolidayCalendarOpen(false)}
        resolution={holidayResolution}
        onOpenBackgroundThemes={() => setBackgroundThemesOpen(true)}
      />

      <BackgroundThemesModal
        open={backgroundThemesOpen}
        onClose={() => setBackgroundThemesOpen(false)}
        resolution={holidayResolution}
        ambientEnabled={holidayAmbientEnabled}
        onTogglePreference={handleToggleHolidayPreference}
        onToggleAmbient={handleToggleHolidayAmbient}
      />

      {mobileTradeTarget && (
        <Suspense fallback={null}>
          <MobileTradeLauncherModal
            open={true}
            target={mobileTradeTarget}
            activeProvider={walletSession?.provider ?? null}
            onClose={() => setMobileTradeTarget(null)}
            onLaunchOption={(opt: MobileTradeDestinationOption) => {
              const currentTarget = mobileTradeTarget;
              setMobileTradeTarget(null);
              if (currentTarget) {
                setMobileTradeToast({ target: currentTarget, optionTitle: opt.title });
                window.setTimeout(() => {
                  setMobileTradeToast((prev) =>
                    prev && prev.target.url === currentTarget.url ? null : prev
                  );
                }, 4500);
              }
              executeMobileTradeDestination(opt);
            }}
          />
        </Suspense>
      )}

      {mobileTradeToast && (
        <div
          role="status"
          className="fixed inset-x-4 bottom-4 z-[85] mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-[#2DE2B1]/45 bg-[#0E131D]/95 px-4 py-3 text-xs text-slate-100 shadow-2xl backdrop-blur-md"
        >
          <span className="truncate">
            Opening via <strong className="text-[#2DE2B1]">{mobileTradeToast.optionTitle}</strong>
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const targetToEdit = mobileTradeToast.target;
                setMobileTradeToast(null);
                setMobileTradeTarget(targetToEdit);
              }}
              className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-white"
            >
              Switch App
            </button>
            <button
              type="button"
              aria-label="Dismiss app redirect notification"
              onClick={() => setMobileTradeToast(null)}
              className="rounded p-1 text-slate-400 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
      <AlertInboxDrawer
        open={alertInboxOpen}
        onClose={() => setAlertInboxOpen(false)}
        onOpenAlertsPage={() => setActiveView('alerts')}
      />
    </div>
  );
}
